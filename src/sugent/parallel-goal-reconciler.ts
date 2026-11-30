/**
 * Wave P10.2 — Silicon Multi-Goal Persistent Scheduler, Deterministic Single-Writer
 * Bitemporal Fan-In Reconciler & Anti-Echo-Chamber Derived Write-Back Coordinator.
 *
 * Architectural invariants:
 * 1. Zero new runtime dependencies: built purely on Node 22 `node:sqlite` + `node:crypto`.
 * 2. Low-memory single-node SQLite WAL discipline (32 MB page cache, 128 MB mmap, 4 MB checkpoint).
 * 3. Workers NEVER write directly to the main graph; they only append immutable batches into
 *    `staged_delta_batches` keyed by deterministic `idempotency_key`.
 * 4. Single-writer `BEGIN IMMEDIATE` reconciler drains in strict canonical total order
 *    `(source_event_ts_ms ASC, source_trust_rank DESC, canonical_subject_id ASC, predicate ASC, delta_sha256 ASC)`
 *    guaranteeing 100% permutation-invariant canonical graph hashes across any concurrency schedule.
 * 5. Full-chain cooperative `AbortSignal` preemption aborts all active background workers in < 25ms.
 * 6. Four-layer Anti-Echo-Chamber write-back loop strips `ai_*` and timestamps before hashing,
 *    short-circuits identical human revisions at 0 LLM / 0 PATCH calls, and embeds provenance watermarks.
 */
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export const CONFLICT_TIME_WINDOW_MS = 3_600_000;
export const DEFAULT_MAX_CONCURRENCY = 3;
export const MAX_ALLOWED_CONCURRENCY = 4;
export const DEFAULT_LEASE_DURATION_MS = 15_000;
export const DEFAULT_MORNING_DIGEST_LIMIT = 5;
export const DERIVED_WATERMARK_REGEX = /<!--\s*sugent:derived:sha256=([0-9a-f]{16})\s*-->/i;

export type GoalState =
  | "PENDING"
  | "ACTIVE"
  | "PREEMPTED"
  | "CONVERGED"
  | "BUDGET_EXCEEDED"
  | "FAILED";

export type StagedBatchStatus =
  | "STAGED"
  | "APPLIED"
  | "NOOP_IDEMPOTENT"
  | "QUARANTINED_CONFLICT";

export type EdgeConflictStatus = "ACTIVE" | "SUPERSEDED" | "QUARANTINED_CONFLICT";

export type AuthorKind = "human_authored" | "ai_derived" | "system_generated" | (string & {});

export type ExecutionCompartment =
  | "personal_memory"
  | "life_steward"
  | "domain_work"
  | "dev_ops"
  | "public_envoy"
  | (string & {});

export interface AppliedPragmaSummary {
  isMemory: boolean;
  journalMode: string;
  synchronous: string;
  busyTimeout: number;
  foreignKeys: number;
  cacheSize: number;
  mmapSize: number | null;
  tempStore: string;
  walAutocheckpoint: number | null;
}

export interface DeltaProvenance {
  authorKind: AuthorKind;
  compartment: ExecutionCompartment;
  originChannel: string;
  sourceId: string;
  recordId: string;
  sourceContentHash: string;
  extractorSemver: string;
  episodeId?: string;
}

export interface ReconciledNodeDelta {
  nodeId?: string;
  plane: string;
  kind: string;
  canonicalName: string;
  summary: string;
  compartment?: ExecutionCompartment;
  originChannel?: string;
  sourceContentHash?: string;
  evidenceEpisodes?: string[];
  properties?: Record<string, unknown>;
}

export interface ReconciledEdgeDelta {
  edgeId?: string;
  fromNodeId: string;
  relation: string;
  toNodeId: string;
  exclusive?: boolean;
  tValidMs?: number;
  sourceTrustRank?: number;
  evidenceEpisodes?: string[];
}

export interface StagedDeltaPayload {
  nodes?: ReconciledNodeDelta[];
  edges?: ReconciledEdgeDelta[];
}

export interface StageDeltaBatchInput {
  batchId?: string;
  goalId: string;
  idempotencyKey?: string;
  sourceEventTsMs: number;
  sourceTrustRank: number;
  canonicalSubjectId: string;
  predicate: string;
  provenance: DeltaProvenance;
  deltaPayload: StagedDeltaPayload;
  createdAtMs?: number;
}

export type StageDeltaBatchResult =
  | { status: "STAGED"; batchId: string; idempotencyKey: string; deltaSha256: string }
  | { status: "NOOP_IDEMPOTENT"; idempotencyKey: string; deltaSha256: string }
  | { status: "SKIPPED_NON_HUMAN"; reason: string }
  | {
      status: "COMPARTMENT_WRITE_BARRIER_DENY";
      errorCode: "COMPARTMENT_WRITE_BARRIER_DENY";
      reason: string;
    };

export interface ReconcileBatchSummary {
  drainedCount: number;
  appliedCount: number;
  noopCount: number;
  supersededCount: number;
  conflictCardsEmitted: number;
  graphHash: string;
}

export interface ReconciledNodeRecord {
  nodeId: string;
  plane: string;
  kind: string;
  canonicalName: string;
  summary: string;
  compartment: string;
  originChannel: string;
  sourceContentHash: string;
  evidenceEpisodes: string[];
  properties: Record<string, unknown>;
  updatedAtMs: number;
}

export interface ReconciledEdgeRecord {
  edgeId: string;
  fromNodeId: string;
  relation: string;
  toNodeId: string;
  exclusive: boolean;
  tValidMs: number;
  tInvalidMs: number | null;
  tCreatedMs: number;
  tExpiredMs: number | null;
  sourceTrustRank: number;
  evidenceEpisodes: string[];
  conflictStatus: EdgeConflictStatus;
}

export interface DisambiguationCardCandidate {
  edgeId: string;
  toNodeId: string;
  toNodeLabel: string;
  tValidMs: number;
  sourceTrustRank: number;
  evidenceEpisodes: string[];
}

export interface DisambiguationCardRecord {
  cardId: string;
  goalId: string;
  fromNodeId: string;
  relation: string;
  candidates: DisambiguationCardCandidate[];
  renderedCard: string;
  status: string;
  createdAtMs: number;
}

export interface AutonomousGoalRecord {
  goalId: string;
  title: string;
  compartment: string;
  sourceId: string;
  state: GoalState;
  priority: number;
  stalenessBudgetSec: number;
  tokenBudgetRemaining: number;
  usdMicrosRemaining: number;
  emptySweepStreak: number;
  processedItems: number;
  totalEstimatedItems: number;
  firstInventoryNotified: number;
  updatedAtMs: number;
}

export interface UpsertGoalInput {
  goalId: string;
  title: string;
  compartment: ExecutionCompartment;
  sourceId?: string;
  state?: GoalState;
  priority?: number;
  stalenessBudgetSec?: number;
  tokenBudgetRemaining?: number;
  usdMicrosRemaining?: number;
  emptySweepStreak?: number;
  processedItems?: number;
  totalEstimatedItems?: number;
  firstInventoryNotified?: number;
  updatedAtMs?: number;
}

export interface WorkerLeaseRecord {
  goalId: string;
  workerId: string;
  leaseExpiresAtMs: number;
  heartbeatAtMs: number;
}

export type SchedulerNotificationKind =
  | "FIRST_INVENTORY_COMPLETE"
  | "BUDGET_EXCEEDED"
  | "CONFLICT_DISAMBIGUATION"
  | "PERMISSION_BLOCKED";

export interface SchedulerNotificationCard {
  kind: SchedulerNotificationKind;
  goalId: string;
  title: string;
  summary: string;
  renderedCard: string;
  createdAtMs: number;
}

export interface MorningDigestEntry {
  goalId: string;
  title: string;
  note: string;
  recordedAtMs: number;
}

export interface GoalWorkerContext {
  goal: AutonomousGoalRecord;
  workerId: string;
  signal: AbortSignal;
  stageDeltaBatch: (
    input: Omit<StageDeltaBatchInput, "goalId"> & { goalId?: string },
  ) => StageDeltaBatchResult;
  renewLease: () => boolean;
  remainingBudget: {
    tokens: number;
    usdMicros: number;
  };
}

export interface GoalWorkerExecutionResult {
  deltas?: Array<Omit<StageDeltaBatchInput, "goalId"> & { goalId?: string }>;
  processedItemsDelta?: number;
  totalEstimatedItems?: number;
  tokensSpent?: number;
  usdSpentMicros?: number;
  newItemsFound?: number;
  caughtUp?: boolean;
  budgetExhausted?: boolean;
  permissionBlocked?: boolean;
  blockedReason?: string;
  digestNote?: string;
}

export type GoalExecutorFn = (ctx: GoalWorkerContext) => Promise<GoalWorkerExecutionResult>;

export interface ParallelTickResult {
  reclaimedGoalIds: string[];
  dispatchedGoalIds: string[];
  preemptedGoalIds: string[];
  completedGoalIds: string[];
  failedGoalIds: string[];
  notificationsEmitted: SchedulerNotificationCard[];
  reconcile: ReconcileBatchSummary;
}

export interface PreemptInteractiveTurnResult {
  preemptedGoalIds: string[];
  elapsedMs: number;
}

export interface GoalPersistentSchedulerOptions {
  db: DatabaseSync;
  reconciler?: DeterministicFanInReconciler;
  maxConcurrency?: number;
  leaseDurationMs?: number;
  convergenceEmptyThreshold?: number;
  clockMs?: () => number;
  onNotification?: (card: SchedulerNotificationCard) => void;
  workerIdPrefix?: string;
}

export interface DerivedWriteBackRecordInput {
  recordId: string;
  authorKind: AuthorKind;
  humanFields?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CleanHumanWriteBackRecord {
  sourceId: string;
  collectionId: string;
  recordId: string;
  sourceContentHash: string;
  humanFields: Record<string, unknown>;
}

export interface SynthesizedDerivedPayload {
  aiSummary: string;
  aiTags?: string[];
  aiCrystallization?: Record<string, unknown>;
  extraDerivedFields?: Record<string, unknown>;
}

export interface WriteDerivedPatchPayload {
  sourceId: string;
  collectionId: string;
  recordId: string;
  sourceContentHash: string;
  extractorSemver: string;
  derivedSha256: string;
  watermark: string;
  ai_summary: string;
  ai_tags: string[];
  ai_crystallization?: Record<string, unknown>;
  extraDerivedFields?: Record<string, unknown>;
}

export interface RunIdempotentDerivedWriteBackInput {
  db: DatabaseSync;
  sourceId: string;
  collectionId: string;
  records: readonly DerivedWriteBackRecordInput[];
  extractorSemver: string;
  synthesizeDerivedFn: (
    cleanHumanRecord: CleanHumanWriteBackRecord,
    signal?: AbortSignal,
  ) => Promise<SynthesizedDerivedPayload>;
  writeDerivedFn: (
    patch: WriteDerivedPatchPayload,
    signal?: AbortSignal,
  ) => Promise<void>;
  signal?: AbortSignal;
  clockMs?: () => number;
}

export interface DerivedWriteBackResult {
  totalRecords: number;
  writtenCount: number;
  skippedNonHuman: number;
  skippedIdempotent: number;
  skippedWatermarked: number;
  aborted: boolean;
  writtenRecordIds: string[];
}

function sha256Hex(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function compareAscii(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean" || typeof value === "number") {
    return Number.isFinite(value as number) || typeof value === "boolean"
      ? JSON.stringify(value)
      : "null";
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort(compareAscii);
    const parts = keys.map(
      (k) => `${JSON.stringify(k)}:${canonicalJsonStringify(record[k])}`,
    );
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(String(value));
}

export function normalizeCanonicalName(canonicalName: string): string {
  return String(canonicalName ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function computeContentAddressedNodeId(
  plane: string,
  kind: string,
  canonicalName: string,
): string {
  const norm = normalizeCanonicalName(canonicalName);
  const hash16 = sha256Hex(norm).slice(0, 16);
  return `${plane}:${kind}:${hash16}`;
}

export function computeContentAddressedEdgeId(
  fromId: string,
  relation: string,
  toId: string,
  tValidMs?: number | null,
): string {
  const tsPart = tValidMs === undefined || tValidMs === null ? "" : String(tValidMs);
  return sha256Hex(`${fromId}|${relation}|${toId}|${tsPart}`).slice(0, 24);
}

const IGNORED_CHURN_AND_DERIVED_KEYS = new Set([
  "updated_at",
  "updatedat",
  "updated_at_ms",
  "updatedatms",
  "synced_at",
  "syncedat",
  "etag",
  "version_etag",
  "derived",
  "derived_fields",
  "derivedfields",
  "watermark",
  "ai_watermark",
]);

function isDerivedOrChurnKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (IGNORED_CHURN_AND_DERIVED_KEYS.has(lower)) return true;
  if (lower.startsWith("ai_")) return true;
  if (/^ai[A-Z]/.test(key)) return true;
  if (lower.startsWith("derived_")) return true;
  return false;
}

function stripDerivedRecursive(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripDerivedRecursive(item));
  }
  if (value !== null && typeof value === "object") {
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(src).sort(compareAscii)) {
      if (isDerivedOrChurnKey(key)) continue;
      if (src[key] === undefined) continue;
      out[key] = stripDerivedRecursive(src[key]);
    }
    return out;
  }
  return value;
}

export function stripAiDerivedFields(
  fields: Record<string, unknown>,
): Record<string, unknown> {
  return stripDerivedRecursive(fields) as Record<string, unknown>;
}

const META_ENVELOPE_KEYS = new Set([
  "recordId",
  "record_id",
  "authorKind",
  "author_kind",
  "sourceContentHash",
  "source_content_hash",
  "humanFields",
]);

export function extractPureHumanFields(
  record: DerivedWriteBackRecordInput,
): Record<string, unknown> {
  if (record.humanFields && typeof record.humanFields === "object") {
    return stripAiDerivedFields(record.humanFields);
  }
  const raw: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(record)) {
    if (META_ENVELOPE_KEYS.has(key)) continue;
    if (isDerivedOrChurnKey(key)) continue;
    if (val === undefined) continue;
    raw[key] = val;
  }
  return stripAiDerivedFields(raw);
}

export function computeHumanContentHash(
  record: DerivedWriteBackRecordInput | Record<string, unknown>,
): string {
  const clean =
    "recordId" in record && "authorKind" in record
      ? extractPureHumanFields(record as DerivedWriteBackRecordInput)
      : stripAiDerivedFields(record);
  return sha256Hex(canonicalJsonStringify(clean));
}

export function computeWritebackKey(
  sourceId: string,
  collectionId: string,
  recordId: string,
  sourceContentHash: string,
  extractorSemver: string,
): string {
  return sha256Hex(
    `${sourceId}|${collectionId}|${recordId}|${sourceContentHash}|${extractorSemver}`,
  );
}

export function computeDeltaIdempotencyKey(
  sourceId: string,
  recordId: string,
  sourceContentHash: string,
  extractorSemver: string,
  canonicalSubjectId?: string,
  predicate?: string,
): string {
  const suffix =
    canonicalSubjectId || predicate
      ? `|${canonicalSubjectId ?? ""}|${predicate ?? ""}`
      : "";
  return sha256Hex(
    `${sourceId}|${recordId}|${sourceContentHash}|${extractorSemver}${suffix}`,
  );
}

export function containsDerivedWatermark(text: string): boolean {
  return DERIVED_WATERMARK_REGEX.test(String(text ?? ""));
}

export function embedDerivedWatermark(summary: string, derivedSha256: string): string {
  const cleaned = String(summary ?? "")
    .replace(new RegExp(`\\s*${DERIVED_WATERMARK_REGEX.source}`, "gi"), "")
    .trimEnd();
  const shortHash = sha256Hex(derivedSha256).length === 64 && /^[0-9a-f]{16,}$/i.test(derivedSha256)
    ? derivedSha256.toLowerCase().slice(0, 16)
    : sha256Hex(derivedSha256).slice(0, 16);
  const watermark = `<!-- sugent:derived:sha256=${shortHash} -->`;
  return cleaned ? `${cleaned}\n${watermark}` : watermark;
}

function containsDerivedWatermarkInValue(value: unknown): boolean {
  if (typeof value === "string") return containsDerivedWatermark(value);
  if (Array.isArray(value)) return value.some((v) => containsDerivedWatermarkInValue(v));
  if (value !== null && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some((v) =>
      containsDerivedWatermarkInValue(v),
    );
  }
  return false;
}

function isInMemoryDatabase(db: DatabaseSync): boolean {
  try {
    const rows = db.prepare("PRAGMA database_list").all() as Array<{
      name?: string;
      file?: string;
    }>;
    const main = rows.find((r) => r.name === "main");
    return !main || !main.file || main.file.trim() === "" || main.file === ":memory:";
  } catch {
    return true;
  }
}

export function applyLowMemoryWalPragmas(db: DatabaseSync): AppliedPragmaSummary {
  const isMemory = isInMemoryDatabase(db);
  db.exec(`
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    PRAGMA cache_size = -32000;
    PRAGMA temp_store = MEMORY;
  `);

  let journalMode = "memory";
  let mmapSize: number | null = null;
  let walAutocheckpoint: number | null = null;

  if (!isMemory) {
    try {
      const jm = db.prepare("PRAGMA journal_mode = WAL").get() as
        | { journal_mode?: string }
        | undefined;
      journalMode = String(jm?.journal_mode ?? "wal");
    } catch {
      journalMode = "unknown";
    }
    try {
      db.exec("PRAGMA mmap_size = 134217728;");
      const mm = db.prepare("PRAGMA mmap_size").get() as { mmap_size?: number } | undefined;
      mmapSize = mm?.mmap_size !== undefined ? Number(mm.mmap_size) : 134217728;
    } catch {
      mmapSize = null;
    }
    try {
      db.exec("PRAGMA wal_autocheckpoint = 1000;");
      const wac = db.prepare("PRAGMA wal_autocheckpoint").get() as
        | { wal_autocheckpoint?: number }
        | undefined;
      walAutocheckpoint =
        wac?.wal_autocheckpoint !== undefined ? Number(wac.wal_autocheckpoint) : 1000;
    } catch {
      walAutocheckpoint = null;
    }
  }

  return {
    isMemory,
    journalMode,
    synchronous: "NORMAL",
    busyTimeout: 5000,
    foreignKeys: 1,
    cacheSize: -32000,
    mmapSize,
    tempStore: "MEMORY",
    walAutocheckpoint,
  };
}

export function ensureParallelGoalReconcilerSchema(db: DatabaseSync): void {
  applyLowMemoryWalPragmas(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS autonomous_goals (
      goal_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      compartment TEXT NOT NULL,
      source_id TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL CHECK (state IN ('PENDING','ACTIVE','PREEMPTED','CONVERGED','BUDGET_EXCEEDED','FAILED')),
      priority REAL NOT NULL DEFAULT 0.5,
      staleness_budget_sec INTEGER NOT NULL DEFAULT 86400,
      token_budget_remaining INTEGER NOT NULL DEFAULT 50000,
      usd_micros_remaining INTEGER NOT NULL DEFAULT 250000,
      empty_sweep_streak INTEGER NOT NULL DEFAULT 0,
      processed_items INTEGER NOT NULL DEFAULT 0,
      total_estimated_items INTEGER NOT NULL DEFAULT 0,
      first_inventory_notified INTEGER NOT NULL DEFAULT 0,
      updated_at_ms INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS autonomous_worker_leases (
      goal_id TEXT PRIMARY KEY REFERENCES autonomous_goals(goal_id) ON DELETE CASCADE,
      worker_id TEXT NOT NULL,
      lease_expires_at_ms INTEGER NOT NULL,
      heartbeat_at_ms INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS staged_delta_batches (
      batch_id TEXT PRIMARY KEY,
      goal_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      source_event_ts_ms INTEGER NOT NULL,
      source_trust_rank INTEGER NOT NULL,
      canonical_subject_id TEXT NOT NULL,
      predicate TEXT NOT NULL,
      delta_sha256 TEXT NOT NULL,
      provenance_json TEXT NOT NULL,
      delta_payload_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('STAGED','APPLIED','NOOP_IDEMPOTENT','QUARANTINED_CONFLICT')),
      created_at_ms INTEGER NOT NULL,
      applied_at_ms INTEGER
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_staged_deltas_status
      ON staged_delta_batches(status, source_event_ts_ms ASC);

    CREATE TABLE IF NOT EXISTS reconciled_bitemporal_nodes (
      node_id TEXT PRIMARY KEY,
      plane TEXT NOT NULL,
      kind TEXT NOT NULL,
      canonical_name TEXT NOT NULL,
      summary TEXT NOT NULL,
      compartment TEXT NOT NULL,
      origin_channel TEXT NOT NULL,
      source_content_hash TEXT NOT NULL,
      evidence_episodes_json TEXT NOT NULL,
      properties_json TEXT NOT NULL,
      updated_at_ms INTEGER NOT NULL
    ) STRICT;
  `);
  ensureSecondaryReconcilerTables(db);
}

function ensureSecondaryReconcilerTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS reconciled_node_revisions (
      node_id TEXT PRIMARY KEY REFERENCES reconciled_bitemporal_nodes(node_id) ON DELETE CASCADE,
      source_event_ts_ms INTEGER NOT NULL,
      source_trust_rank INTEGER NOT NULL,
      delta_sha256 TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS reconciled_bitemporal_edges (
      edge_id TEXT PRIMARY KEY,
      from_node_id TEXT NOT NULL,
      relation TEXT NOT NULL,
      to_node_id TEXT NOT NULL,
      exclusive INTEGER NOT NULL DEFAULT 0,
      t_valid_ms INTEGER NOT NULL,
      t_invalid_ms INTEGER,
      t_created_ms INTEGER NOT NULL,
      t_expired_ms INTEGER,
      source_trust_rank INTEGER NOT NULL,
      evidence_episodes_json TEXT NOT NULL,
      conflict_status TEXT NOT NULL CHECK (conflict_status IN ('ACTIVE','SUPERSEDED','QUARANTINED_CONFLICT'))
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_reconciled_edges_lookup
      ON reconciled_bitemporal_edges(from_node_id, relation, conflict_status);

    CREATE TABLE IF NOT EXISTS reconciled_disambiguation_cards (
      card_id TEXT PRIMARY KEY,
      goal_id TEXT NOT NULL,
      from_node_id TEXT NOT NULL,
      relation TEXT NOT NULL,
      candidates_json TEXT NOT NULL,
      rendered_card TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS derived_writeback_ledger (
      writeback_key TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      collection_id TEXT NOT NULL,
      record_id TEXT NOT NULL,
      source_content_hash TEXT NOT NULL,
      extractor_semver TEXT NOT NULL,
      derived_sha256 TEXT NOT NULL,
      written_at_ms INTEGER NOT NULL
    ) STRICT;
  `);
}

export function createInMemoryReconcilerDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  ensureParallelGoalReconcilerSchema(db);
  return db;
}

function parseSortedStringArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map((item) => String(item)))].sort(compareAscii);
  } catch {
    return [];
  }
}

function parseJsonObjectSafe(json: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

export function computeCanonicalReconciledGraphHash(db: DatabaseSync): string {
  const nodeRows = db
    .prepare(
      `SELECT node_id, plane, kind, canonical_name, summary, compartment,
              origin_channel, source_content_hash, evidence_episodes_json, properties_json
       FROM reconciled_bitemporal_nodes
       ORDER BY node_id ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  const nodes = nodeRows
    .map((row) => ({
      node_id: String(row.node_id),
      plane: String(row.plane),
      kind: String(row.kind),
      canonical_name: String(row.canonical_name),
      summary: String(row.summary),
      compartment: String(row.compartment),
      origin_channel: String(row.origin_channel),
      source_content_hash: String(row.source_content_hash),
      evidence_episodes: parseSortedStringArray(String(row.evidence_episodes_json)),
      properties: parseJsonObjectSafe(String(row.properties_json)),
    }))
    .sort((a, b) => compareAscii(a.node_id, b.node_id));

  const edgeRows = db
    .prepare(
      `SELECT edge_id, from_node_id, relation, to_node_id, exclusive,
              t_valid_ms, t_invalid_ms, source_trust_rank,
              evidence_episodes_json, conflict_status
       FROM reconciled_bitemporal_edges
       ORDER BY edge_id ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  const edges = edgeRows
    .map((row) => ({
      edge_id: String(row.edge_id),
      from_node_id: String(row.from_node_id),
      relation: String(row.relation),
      to_node_id: String(row.to_node_id),
      exclusive: Number(row.exclusive) === 1,
      t_valid_ms: Number(row.t_valid_ms),
      t_invalid_ms: row.t_invalid_ms === null || row.t_invalid_ms === undefined ? null : Number(row.t_invalid_ms),
      source_trust_rank: Number(row.source_trust_rank),
      evidence_episodes: parseSortedStringArray(String(row.evidence_episodes_json)),
      conflict_status: String(row.conflict_status),
    }))
    .sort((a, b) => compareAscii(a.edge_id, b.edge_id));

  return sha256Hex(canonicalJsonStringify({ nodes, edges }));
}

function isProtectedPersonalPlane(plane: string): boolean {
  const norm = String(plane ?? "").trim();
  return (
    norm === "owner_life" ||
    norm === "self_core" ||
    norm === "relational" ||
    norm.startsWith("relational:")
  );
}

function isProtectedPersonalNodeId(nodeId: string): boolean {
  const norm = String(nodeId ?? "").trim();
  return (
    norm.startsWith("owner_life:") ||
    norm.startsWith("self_core:") ||
    norm.startsWith("relational:")
  );
}

function mergeSortedUnique(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b].filter((s) => s.length > 0))].sort(compareAscii);
}

interface NodeRevisionTuple {
  sourceEventTsMs: number;
  sourceTrustRank: number;
  deltaSha256: string;
}

function compareNodeRevisionAuthority(a: NodeRevisionTuple, b: NodeRevisionTuple): number {
  if (a.sourceEventTsMs !== b.sourceEventTsMs) {
    return a.sourceEventTsMs - b.sourceEventTsMs;
  }
  if (a.sourceTrustRank !== b.sourceTrustRank) {
    return a.sourceTrustRank - b.sourceTrustRank;
  }
  return compareAscii(a.deltaSha256, b.deltaSha256);
}

function formatThreeLineDisambiguationCard(
  fromLabel: string,
  relation: string,
  candidates: readonly DisambiguationCardCandidate[],
): string {
  const line1 = `⚠️ 事实冲突待确认：${fromLabel} · ${relation} 出现 ${candidates.length} 个同可信度候选值`;
  const options = candidates
    .map((c, idx) => `${idx + 1}) ${c.toNodeLabel} (trust=${c.sourceTrustRank})`)
    .join(" / ");
  const line2 = `候选：${options}`;
  const line3 = `请回复序号 1-${candidates.length} 确认生效版本，或回复 0 暂存待查。`;
  return `${line1}\n${line2}\n${line3}`;
}

interface RawStagedBatchRow {
  batch_id: string;
  goal_id: string;
  idempotency_key: string;
  source_event_ts_ms: number;
  source_trust_rank: number;
  canonical_subject_id: string;
  predicate: string;
  delta_sha256: string;
  provenance_json: string;
  delta_payload_json: string;
  status: StagedBatchStatus;
  created_at_ms: number;
  applied_at_ms: number | null;
}

interface RawEdgeRow {
  edge_id: string;
  from_node_id: string;
  relation: string;
  to_node_id: string;
  exclusive: number;
  t_valid_ms: number;
  t_invalid_ms: number | null;
  t_created_ms: number;
  t_expired_ms: number | null;
  source_trust_rank: number;
  evidence_episodes_json: string;
  conflict_status: EdgeConflictStatus;
}

export class DeterministicFanInReconciler {
  readonly db: DatabaseSync;
  private readonly clockMs: () => number;

  constructor(db: DatabaseSync, options?: { clockMs?: () => number }) {
    this.db = db;
    this.clockMs = options?.clockMs ?? (() => Date.now());
    ensureParallelGoalReconcilerSchema(this.db);
  }

  private checkCompartmentBarrier(
    provenance: DeltaProvenance,
    deltaPayload: StagedDeltaPayload,
  ): string | null {
    if (provenance.compartment !== "dev_ops") return null;
    for (const node of deltaPayload.nodes ?? []) {
      if (isProtectedPersonalPlane(node.plane)) {
        return `dev_ops compartment cannot write to protected personal plane "${node.plane}"`;
      }
    }
    for (const edge of deltaPayload.edges ?? []) {
      if (
        isProtectedPersonalNodeId(edge.fromNodeId) ||
        isProtectedPersonalNodeId(edge.toNodeId)
      ) {
        return `dev_ops compartment cannot write edge touching protected personal plane (${edge.fromNodeId} -> ${edge.toNodeId})`;
      }
    }
    return null;
  }

  stageDeltaBatch(input: StageDeltaBatchInput): StageDeltaBatchResult {
    const provenance = input.provenance;
    if (provenance.authorKind !== "human_authored") {
      return {
        status: "SKIPPED_NON_HUMAN",
        reason: `Anti-echo-chamber filter skipped non-human authorKind="${provenance.authorKind}"`,
      };
    }

    if (containsDerivedWatermarkInValue(input.deltaPayload)) {
      return {
        status: "SKIPPED_NON_HUMAN",
        reason: "Anti-echo-chamber filter rejected payload containing Sugent derived watermark",
      };
    }

    const barrierViolation = this.checkCompartmentBarrier(provenance, input.deltaPayload);
    if (barrierViolation) {
      return {
        status: "COMPARTMENT_WRITE_BARRIER_DENY",
        errorCode: "COMPARTMENT_WRITE_BARRIER_DENY",
        reason: barrierViolation,
      };
    }

    const payloadJson = canonicalJsonStringify(input.deltaPayload);
    const provenanceJson = canonicalJsonStringify(provenance);
    const deltaSha256 = sha256Hex(payloadJson);
    const idempotencyKey =
      input.idempotencyKey ??
      computeDeltaIdempotencyKey(
        provenance.sourceId,
        provenance.recordId,
        provenance.sourceContentHash,
        provenance.extractorSemver,
        input.canonicalSubjectId,
        input.predicate,
      );
    const batchId =
      input.batchId ?? `batch_${sha256Hex(`${idempotencyKey}|${deltaSha256}`).slice(0, 20)}`;
    const createdAtMs = input.createdAtMs ?? this.clockMs();

    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO staged_delta_batches (
          batch_id, goal_id, idempotency_key, source_event_ts_ms, source_trust_rank,
          canonical_subject_id, predicate, delta_sha256, provenance_json,
          delta_payload_json, status, created_at_ms, applied_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'STAGED', ?, NULL)`,
      )
      .run(
        batchId,
        input.goalId,
        idempotencyKey,
        Math.floor(input.sourceEventTsMs),
        Math.floor(input.sourceTrustRank),
        input.canonicalSubjectId,
        input.predicate,
        deltaSha256,
        provenanceJson,
        payloadJson,
        createdAtMs,
      );

    if (Number(res.changes ?? 0) === 0) {
      return { status: "NOOP_IDEMPOTENT", idempotencyKey, deltaSha256 };
    }
    return { status: "STAGED", batchId, idempotencyKey, deltaSha256 };
  }

  reconcileStagedBatches(nowMs?: number): ReconcileBatchSummary {
    const now = nowMs ?? this.clockMs();
    let drainedCount = 0;
    let appliedCount = 0;
    let noopCount = 0;
    let supersededCount = 0;
    let conflictCardsEmitted = 0;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rawStaged = this.db
        .prepare(
          `SELECT batch_id, goal_id, idempotency_key, source_event_ts_ms, source_trust_rank,
                  canonical_subject_id, predicate, delta_sha256, provenance_json,
                  delta_payload_json, status, created_at_ms, applied_at_ms
           FROM staged_delta_batches
           WHERE status = 'STAGED'`,
        )
        .all() as unknown as RawStagedBatchRow[];

      const sortedBatches = [...rawStaged].sort((a, b) => {
        if (a.source_event_ts_ms !== b.source_event_ts_ms) {
          return a.source_event_ts_ms - b.source_event_ts_ms;
        }
        if (a.source_trust_rank !== b.source_trust_rank) {
          return b.source_trust_rank - a.source_trust_rank;
        }
        const subjCmp = compareAscii(a.canonical_subject_id, b.canonical_subject_id);
        if (subjCmp !== 0) return subjCmp;
        const predCmp = compareAscii(a.predicate, b.predicate);
        if (predCmp !== 0) return predCmp;
        return compareAscii(a.delta_sha256, b.delta_sha256);
      });

      const updateBatchStmt = this.db.prepare(
        `UPDATE staged_delta_batches
         SET status = ?, applied_at_ms = ?
         WHERE batch_id = ?`,
      );

      for (const batch of sortedBatches) {
        drainedCount += 1;
        const provenance = parseJsonObjectSafe(batch.provenance_json) as unknown as DeltaProvenance;
        const payload = parseJsonObjectSafe(batch.delta_payload_json) as StagedDeltaPayload;

        if (
          provenance.authorKind !== "human_authored" ||
          this.checkCompartmentBarrier(provenance, payload) !== null
        ) {
          updateBatchStmt.run("NOOP_IDEMPOTENT", now, batch.batch_id);
          noopCount += 1;
          continue;
        }

        let batchMutated = false;
        let batchConflict = false;
        const defaultEpisodes = provenance.episodeId ? [provenance.episodeId] : [];

        for (const node of payload.nodes ?? []) {
          const changed = this.upsertReconciledNode(batch, provenance, node, defaultEpisodes, now);
          if (changed) batchMutated = true;
        }

        for (const edge of payload.edges ?? []) {
          const edgeRes = this.upsertAndResolveEdge(batch, edge, defaultEpisodes, now);
          if (edgeRes.mutated) batchMutated = true;
          supersededCount += edgeRes.newlySuperseded;
          if (edgeRes.quarantined) batchConflict = true;
          if (edgeRes.cardEmitted) conflictCardsEmitted += 1;
        }

        const finalStatus: StagedBatchStatus = batchConflict
          ? "QUARANTINED_CONFLICT"
          : batchMutated
            ? "APPLIED"
            : "NOOP_IDEMPOTENT";
        updateBatchStmt.run(finalStatus, now, batch.batch_id);
        if (finalStatus === "APPLIED") appliedCount += 1;
        else if (finalStatus === "NOOP_IDEMPOTENT") noopCount += 1;
      }

      this.db.exec("COMMIT");
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    }

    return {
      drainedCount,
      appliedCount,
      noopCount,
      supersededCount,
      conflictCardsEmitted,
      graphHash: computeCanonicalReconciledGraphHash(this.db),
    };
  }

  private upsertReconciledNode(
    batch: RawStagedBatchRow,
    provenance: DeltaProvenance,
    node: ReconciledNodeDelta,
    defaultEpisodes: readonly string[],
    nowMs: number,
  ): boolean {
    const nodeId =
      node.nodeId ?? computeContentAddressedNodeId(node.plane, node.kind, node.canonicalName);
    const incomingEpisodes = mergeSortedUnique(node.evidenceEpisodes ?? [], defaultEpisodes);
    const incomingPropsJson = canonicalJsonStringify(stripAiDerivedFields(node.properties ?? {}));
    const compartment = String(node.compartment ?? provenance.compartment);
    const originChannel = String(node.originChannel ?? provenance.originChannel);
    const sourceContentHash = String(node.sourceContentHash ?? provenance.sourceContentHash);
    const incomingRev: NodeRevisionTuple = {
      sourceEventTsMs: batch.source_event_ts_ms,
      sourceTrustRank: batch.source_trust_rank,
      deltaSha256: batch.delta_sha256,
    };

    const existing = this.db
      .prepare(
        `SELECT n.canonical_name, n.summary, n.compartment, n.origin_channel,
                n.source_content_hash, n.evidence_episodes_json, n.properties_json,
                r.source_event_ts_ms AS rev_ts, r.source_trust_rank AS rev_trust,
                r.delta_sha256 AS rev_sha
         FROM reconciled_bitemporal_nodes n
         LEFT JOIN reconciled_node_revisions r ON r.node_id = n.node_id
         WHERE n.node_id = ?`,
      )
      .get(nodeId) as Record<string, unknown> | undefined;

    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO reconciled_bitemporal_nodes (
            node_id, plane, kind, canonical_name, summary, compartment,
            origin_channel, source_content_hash, evidence_episodes_json,
            properties_json, updated_at_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          nodeId,
          node.plane,
          node.kind,
          node.canonicalName,
          node.summary,
          compartment,
          originChannel,
          sourceContentHash,
          JSON.stringify(incomingEpisodes),
          incomingPropsJson,
          nowMs,
        );
      this.db
        .prepare(
          `INSERT OR REPLACE INTO reconciled_node_revisions (
            node_id, source_event_ts_ms, source_trust_rank, delta_sha256
          ) VALUES (?, ?, ?, ?)`,
        )
        .run(nodeId, incomingRev.sourceEventTsMs, incomingRev.sourceTrustRank, incomingRev.deltaSha256);
      return true;
    }

    const prevEpisodes = parseSortedStringArray(String(existing.evidence_episodes_json));
    const mergedEpisodes = mergeSortedUnique(prevEpisodes, incomingEpisodes);
    const mergedEpisodesJson = JSON.stringify(mergedEpisodes);
    const existingRev: NodeRevisionTuple = {
      sourceEventTsMs: Number(existing.rev_ts ?? 0),
      sourceTrustRank: Number(existing.rev_trust ?? 0),
      deltaSha256: String(existing.rev_sha ?? ""),
    };
    const incomingWins = compareNodeRevisionAuthority(incomingRev, existingRev) > 0;
    const nextSummary = incomingWins ? node.summary : String(existing.summary);
    const nextName = incomingWins ? node.canonicalName : String(existing.canonical_name);
    const nextCompartment = incomingWins ? compartment : String(existing.compartment);
    const nextOrigin = incomingWins ? originChannel : String(existing.origin_channel);
    const nextHash = incomingWins ? sourceContentHash : String(existing.source_content_hash);
    const nextPropsJson = incomingWins ? incomingPropsJson : String(existing.properties_json);

    const changed =
      mergedEpisodesJson !== String(existing.evidence_episodes_json) ||
      nextSummary !== String(existing.summary) ||
      nextName !== String(existing.canonical_name) ||
      nextPropsJson !== String(existing.properties_json) ||
      nextHash !== String(existing.source_content_hash);

    if (!changed) return false;
    this.db
      .prepare(
        `UPDATE reconciled_bitemporal_nodes
         SET canonical_name = ?, summary = ?, compartment = ?, origin_channel = ?,
             source_content_hash = ?, evidence_episodes_json = ?, properties_json = ?,
             updated_at_ms = ?
         WHERE node_id = ?`,
      )
      .run(nextName, nextSummary, nextCompartment, nextOrigin, nextHash, mergedEpisodesJson, nextPropsJson, nowMs, nodeId);
    if (incomingWins) {
      this.db
        .prepare(
          `INSERT OR REPLACE INTO reconciled_node_revisions (
            node_id, source_event_ts_ms, source_trust_rank, delta_sha256
          ) VALUES (?, ?, ?, ?)`,
        )
        .run(nodeId, incomingRev.sourceEventTsMs, incomingRev.sourceTrustRank, incomingRev.deltaSha256);
    }
    return true;
  }

  private upsertAndResolveEdge(
    batch: RawStagedBatchRow,
    edge: ReconciledEdgeDelta,
    defaultEpisodes: readonly string[],
    nowMs: number,
  ): { mutated: boolean; newlySuperseded: number; quarantined: boolean; cardEmitted: boolean } {
    const tValidMs = Math.floor(edge.tValidMs ?? batch.source_event_ts_ms);
    const trustRank = Math.floor(edge.sourceTrustRank ?? batch.source_trust_rank);
    const exclusive = edge.exclusive ? 1 : 0;
    const edgeId =
      edge.edgeId ??
      computeContentAddressedEdgeId(edge.fromNodeId, edge.relation, edge.toNodeId, tValidMs);
    const incomingEpisodes = mergeSortedUnique(edge.evidenceEpisodes ?? [], defaultEpisodes);

    const existing = this.db
      .prepare(
        `SELECT edge_id, exclusive, source_trust_rank, evidence_episodes_json, conflict_status
         FROM reconciled_bitemporal_edges WHERE edge_id = ?`,
      )
      .get(edgeId) as Record<string, unknown> | undefined;

    let mutated = false;
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO reconciled_bitemporal_edges (
            edge_id, from_node_id, relation, to_node_id, exclusive,
            t_valid_ms, t_invalid_ms, t_created_ms, t_expired_ms,
            source_trust_rank, evidence_episodes_json, conflict_status
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, 'ACTIVE')`,
        )
        .run(
          edgeId, edge.fromNodeId, edge.relation, edge.toNodeId, exclusive,
          tValidMs, nowMs, trustRank, JSON.stringify(incomingEpisodes),
        );
      mutated = true;
    } else {
      const prevEpisodes = parseSortedStringArray(String(existing.evidence_episodes_json));
      const merged = mergeSortedUnique(prevEpisodes, incomingEpisodes);
      const mergedJson = JSON.stringify(merged);
      const nextTrust = Math.max(Number(existing.source_trust_rank), trustRank);
      const nextExclusive = Number(existing.exclusive) === 1 || exclusive === 1 ? 1 : 0;
      if (
        mergedJson !== String(existing.evidence_episodes_json) ||
        nextTrust !== Number(existing.source_trust_rank) ||
        nextExclusive !== Number(existing.exclusive)
      ) {
        this.db
          .prepare(
            `UPDATE reconciled_bitemporal_edges
             SET exclusive = ?, source_trust_rank = ?, evidence_episodes_json = ?
             WHERE edge_id = ?`,
          )
          .run(nextExclusive, nextTrust, mergedJson, edgeId);
        mutated = true;
      }
    }

    if (exclusive === 0 && (!existing || Number(existing.exclusive) === 0)) {
      return { mutated, newlySuperseded: 0, quarantined: false, cardEmitted: false };
    }
    return this.resolveExclusiveEdgeChain(
      batch.goal_id, edge.fromNodeId, edge.relation, edgeId, mutated, nowMs,
    );
  }

  private resolveExclusiveEdgeChain(
    goalId: string,
    fromNodeId: string,
    relation: string,
    incomingEdgeId: string,
    alreadyMutated: boolean,
    nowMs: number,
  ): { mutated: boolean; newlySuperseded: number; quarantined: boolean; cardEmitted: boolean } {
    const rows = this.db
      .prepare(
        `SELECT edge_id, from_node_id, relation, to_node_id, exclusive,
                t_valid_ms, t_invalid_ms, t_created_ms, t_expired_ms,
                source_trust_rank, evidence_episodes_json, conflict_status
         FROM reconciled_bitemporal_edges
         WHERE from_node_id = ? AND relation = ? AND exclusive = 1`,
      )
      .all(fromNodeId, relation) as unknown as RawEdgeRow[];

    const sorted = [...rows]
      .map((r) => ({ ...r, nextStatus: "ACTIVE" as EdgeConflictStatus, nextInvalidMs: null as number | null }))
      .sort((a, b) => {
        if (a.t_valid_ms !== b.t_valid_ms) return a.t_valid_ms - b.t_valid_ms;
        if (a.source_trust_rank !== b.source_trust_rank) return b.source_trust_rank - a.source_trust_rank;
        return compareAscii(a.edge_id, b.edge_id);
      });

    let frontier: typeof sorted = [];
    for (const cur of sorted) {
      if (frontier.length === 0) {
        frontier = [cur];
        continue;
      }
      const maxTrust = Math.max(...frontier.map((f) => f.source_trust_rank));
      const maxValid = Math.max(...frontier.map((f) => f.t_valid_ms));
      const allSameTarget = frontier.every((f) => f.to_node_id === cur.to_node_id);

      if (allSameTarget && frontier.every((f) => f.nextStatus === "ACTIVE")) {
        frontier.push(cur);
      } else if (cur.source_trust_rank > maxTrust) {
        for (const f of frontier) {
          f.nextStatus = "SUPERSEDED";
          f.nextInvalidMs = Math.max(f.t_valid_ms, cur.t_valid_ms);
        }
        frontier = [cur];
      } else if (cur.t_valid_ms - maxValid > CONFLICT_TIME_WINDOW_MS) {
        for (const f of frontier) {
          f.nextStatus = "SUPERSEDED";
          f.nextInvalidMs = cur.t_valid_ms;
        }
        frontier = [cur];
      } else if (cur.source_trust_rank === maxTrust) {
        for (const f of frontier) {
          f.nextStatus = "QUARANTINED_CONFLICT";
          f.nextInvalidMs = null;
        }
        cur.nextStatus = "QUARANTINED_CONFLICT";
        cur.nextInvalidMs = null;
        frontier.push(cur);
      } else {
        cur.nextStatus = "SUPERSEDED";
        cur.nextInvalidMs = Math.max(cur.t_valid_ms, maxValid);
      }
    }

    return this.commitExclusiveChainUpdates(
      goalId, fromNodeId, relation, incomingEdgeId, sorted, frontier, alreadyMutated, nowMs,
    );
  }

  private commitExclusiveChainUpdates(
    goalId: string,
    fromNodeId: string,
    relation: string,
    incomingEdgeId: string,
    sorted: Array<RawEdgeRow & { nextStatus: EdgeConflictStatus; nextInvalidMs: number | null }>,
    frontier: Array<RawEdgeRow & { nextStatus: EdgeConflictStatus; nextInvalidMs: number | null }>,
    alreadyMutated: boolean,
    nowMs: number,
  ): { mutated: boolean; newlySuperseded: number; quarantined: boolean; cardEmitted: boolean } {
    let mutated = alreadyMutated;
    let newlySuperseded = 0;
    const updateStmt = this.db.prepare(
      `UPDATE reconciled_bitemporal_edges
       SET conflict_status = ?, t_invalid_ms = ?, t_expired_ms = ?
       WHERE edge_id = ?`,
    );

    for (const row of sorted) {
      const prevInvalid = row.t_invalid_ms ?? null;
      if (row.conflict_status !== row.nextStatus || prevInvalid !== row.nextInvalidMs) {
        if (row.conflict_status !== "SUPERSEDED" && row.nextStatus === "SUPERSEDED") {
          newlySuperseded += 1;
        }
        const expiredMs = row.nextStatus === "SUPERSEDED" ? (row.t_expired_ms ?? nowMs) : null;
        updateStmt.run(row.nextStatus, row.nextInvalidMs, expiredMs, row.edge_id);
        mutated = true;
      }
    }

    const quarantinedFrontier = frontier.filter((f) => f.nextStatus === "QUARANTINED_CONFLICT");
    const incomingQuarantined = quarantinedFrontier.some((f) => f.edge_id === incomingEdgeId);
    let cardEmitted = false;
    if (quarantinedFrontier.length >= 2) {
      cardEmitted = this.emitDisambiguationCard(
        goalId, fromNodeId, relation, quarantinedFrontier, nowMs,
      );
    }

    return { mutated, newlySuperseded, quarantined: incomingQuarantined, cardEmitted };
  }

  private lookupNodeLabel(nodeId: string): string {
    const row = this.db
      .prepare(`SELECT canonical_name FROM reconciled_bitemporal_nodes WHERE node_id = ?`)
      .get(nodeId) as { canonical_name?: string } | undefined;
    return row?.canonical_name ? String(row.canonical_name) : nodeId;
  }

  private emitDisambiguationCard(
    goalId: string,
    fromNodeId: string,
    relation: string,
    quarantinedEdges: readonly RawEdgeRow[],
    nowMs: number,
  ): boolean {
    const candidates: DisambiguationCardCandidate[] = [...quarantinedEdges]
      .sort((a, b) => compareAscii(a.edge_id, b.edge_id))
      .map((e) => ({
        edgeId: e.edge_id,
        toNodeId: e.to_node_id,
        toNodeLabel: this.lookupNodeLabel(e.to_node_id),
        tValidMs: e.t_valid_ms,
        sourceTrustRank: e.source_trust_rank,
        evidenceEpisodes: parseSortedStringArray(e.evidence_episodes_json),
      }));
    const edgeKey = candidates.map((c) => c.edgeId).join("|");
    const cardId = `card_${sha256Hex(`${fromNodeId}|${relation}|${edgeKey}`).slice(0, 20)}`;
    const renderedCard = formatThreeLineDisambiguationCard(
      this.lookupNodeLabel(fromNodeId),
      relation,
      candidates,
    );
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO reconciled_disambiguation_cards (
          card_id, goal_id, from_node_id, relation, candidates_json,
          rendered_card, status, created_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
      )
      .run(cardId, goalId, fromNodeId, relation, canonicalJsonStringify(candidates), renderedCard, nowMs);
    return Number(res.changes ?? 0) > 0;
  }

  computeGraphHash(): string {
    return computeCanonicalReconciledGraphHash(this.db);
  }

  listNodes(): ReconciledNodeRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM reconciled_bitemporal_nodes ORDER BY node_id ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      nodeId: String(r.node_id),
      plane: String(r.plane),
      kind: String(r.kind),
      canonicalName: String(r.canonical_name),
      summary: String(r.summary),
      compartment: String(r.compartment),
      originChannel: String(r.origin_channel),
      sourceContentHash: String(r.source_content_hash),
      evidenceEpisodes: parseSortedStringArray(String(r.evidence_episodes_json)),
      properties: parseJsonObjectSafe(String(r.properties_json)),
      updatedAtMs: Number(r.updated_at_ms),
    }));
  }

  listEdges(filter?: { fromNodeId?: string; relation?: string; status?: EdgeConflictStatus }): ReconciledEdgeRecord[] {
    const clauses: string[] = [];
    const params: Array<string> = [];
    if (filter?.fromNodeId) {
      clauses.push("from_node_id = ?");
      params.push(filter.fromNodeId);
    }
    if (filter?.relation) {
      clauses.push("relation = ?");
      params.push(filter.relation);
    }
    if (filter?.status) {
      clauses.push("conflict_status = ?");
      params.push(filter.status);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(`SELECT * FROM reconciled_bitemporal_edges ${where} ORDER BY t_valid_ms ASC, edge_id ASC`)
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      edgeId: String(r.edge_id),
      fromNodeId: String(r.from_node_id),
      relation: String(r.relation),
      toNodeId: String(r.to_node_id),
      exclusive: Number(r.exclusive) === 1,
      tValidMs: Number(r.t_valid_ms),
      tInvalidMs: r.t_invalid_ms === null || r.t_invalid_ms === undefined ? null : Number(r.t_invalid_ms),
      tCreatedMs: Number(r.t_created_ms),
      tExpiredMs: r.t_expired_ms === null || r.t_expired_ms === undefined ? null : Number(r.t_expired_ms),
      sourceTrustRank: Number(r.source_trust_rank),
      evidenceEpisodes: parseSortedStringArray(String(r.evidence_episodes_json)),
      conflictStatus: String(r.conflict_status) as EdgeConflictStatus,
    }));
  }

  listDisambiguationCards(): DisambiguationCardRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM reconciled_disambiguation_cards ORDER BY created_at_ms ASC, card_id ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      cardId: String(r.card_id),
      goalId: String(r.goal_id),
      fromNodeId: String(r.from_node_id),
      relation: String(r.relation),
      candidates: JSON.parse(String(r.candidates_json)) as DisambiguationCardCandidate[],
      renderedCard: String(r.rendered_card),
      status: String(r.status),
      createdAtMs: Number(r.created_at_ms),
    }));
  }

  countOrphanEdges(): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM reconciled_bitemporal_edges e
         WHERE NOT EXISTS (SELECT 1 FROM reconciled_bitemporal_nodes n WHERE n.node_id = e.from_node_id)
            OR NOT EXISTS (SELECT 1 FROM reconciled_bitemporal_nodes n WHERE n.node_id = e.to_node_id)`,
      )
      .get() as { cnt?: number } | undefined;
    return Number(row?.cnt ?? 0);
  }
}

function mapGoalRow(row: Record<string, unknown>): AutonomousGoalRecord {
  return {
    goalId: String(row.goal_id),
    title: String(row.title),
    compartment: String(row.compartment),
    sourceId: String(row.source_id),
    state: String(row.state) as GoalState,
    priority: Number(row.priority),
    stalenessBudgetSec: Number(row.staleness_budget_sec),
    tokenBudgetRemaining: Number(row.token_budget_remaining),
    usdMicrosRemaining: Number(row.usd_micros_remaining),
    emptySweepStreak: Number(row.empty_sweep_streak),
    processedItems: Number(row.processed_items),
    totalEstimatedItems: Number(row.total_estimated_items),
    firstInventoryNotified: Number(row.first_inventory_notified),
    updatedAtMs: Number(row.updated_at_ms),
  };
}

interface ActiveWorkerHandle {
  goalId: string;
  workerId: string;
  controller: AbortController;
  startedAtMs: number;
}

export class GoalPersistentScheduler {
  readonly db: DatabaseSync;
  readonly reconciler: DeterministicFanInReconciler;
  readonly maxConcurrency: number;
  readonly leaseDurationMs: number;
  readonly convergenceEmptyThreshold: number;
  private readonly clockMs: () => number;
  private readonly onNotification?: (card: SchedulerNotificationCard) => void;
  private readonly workerIdPrefix: string;
  private readonly activeWorkers = new Map<string, ActiveWorkerHandle>();
  private readonly morningDigestQueue: MorningDigestEntry[] = [];
  private workerSeq = 0;

  constructor(options: GoalPersistentSchedulerOptions) {
    this.db = options.db;
    this.clockMs = options.clockMs ?? (() => Date.now());
    this.reconciler =
      options.reconciler ?? new DeterministicFanInReconciler(this.db, { clockMs: this.clockMs });
    const rawConc = options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY;
    this.maxConcurrency = Math.max(1, Math.min(MAX_ALLOWED_CONCURRENCY, Math.floor(rawConc)));
    this.leaseDurationMs = Math.max(100, Math.floor(options.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS));
    this.convergenceEmptyThreshold = Math.max(1, Math.floor(options.convergenceEmptyThreshold ?? 1));
    this.onNotification = options.onNotification;
    this.workerIdPrefix = options.workerIdPrefix ?? "p10-worker";
  }

  getActiveWorkerCount(): number {
    return this.activeWorkers.size;
  }

  getMorningDigestQueue(): MorningDigestEntry[] {
    return [...this.morningDigestQueue];
  }

  flushMorningDigest(limit = DEFAULT_MORNING_DIGEST_LIMIT): MorningDigestEntry[] {
    const safeLimit = Math.max(1, Math.min(DEFAULT_MORNING_DIGEST_LIMIT, Math.floor(limit)));
    return this.morningDigestQueue.splice(0, safeLimit);
  }

  upsertGoal(input: UpsertGoalInput): AutonomousGoalRecord {
    const now = input.updatedAtMs ?? this.clockMs();
    const existing = this.getGoal(input.goalId);
    const state: GoalState = input.state ?? existing?.state ?? "PENDING";
    const sourceId = input.sourceId ?? existing?.sourceId ?? "";
    const priority = input.priority ?? existing?.priority ?? 0.5;
    const stalenessBudgetSec = input.stalenessBudgetSec ?? existing?.stalenessBudgetSec ?? 86_400;
    const tokenBudgetRemaining = input.tokenBudgetRemaining ?? existing?.tokenBudgetRemaining ?? 50_000;
    const usdMicrosRemaining = input.usdMicrosRemaining ?? existing?.usdMicrosRemaining ?? 250_000;
    const emptySweepStreak = input.emptySweepStreak ?? existing?.emptySweepStreak ?? 0;
    const processedItems = input.processedItems ?? existing?.processedItems ?? 0;
    const totalEstimatedItems = input.totalEstimatedItems ?? existing?.totalEstimatedItems ?? 0;
    const firstInventoryNotified =
      input.firstInventoryNotified ?? existing?.firstInventoryNotified ?? 0;

    this.db
      .prepare(
        `INSERT INTO autonomous_goals (
          goal_id, title, compartment, source_id, state, priority,
          staleness_budget_sec, token_budget_remaining, usd_micros_remaining,
          empty_sweep_streak, processed_items, total_estimated_items,
          first_inventory_notified, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(goal_id) DO UPDATE SET
          title = excluded.title,
          compartment = excluded.compartment,
          source_id = excluded.source_id,
          state = excluded.state,
          priority = excluded.priority,
          staleness_budget_sec = excluded.staleness_budget_sec,
          token_budget_remaining = excluded.token_budget_remaining,
          usd_micros_remaining = excluded.usd_micros_remaining,
          empty_sweep_streak = excluded.empty_sweep_streak,
          processed_items = excluded.processed_items,
          total_estimated_items = excluded.total_estimated_items,
          first_inventory_notified = excluded.first_inventory_notified,
          updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        input.goalId, input.title, input.compartment, sourceId, state, priority,
        stalenessBudgetSec, tokenBudgetRemaining, usdMicrosRemaining,
        emptySweepStreak, processedItems, totalEstimatedItems,
        firstInventoryNotified, now,
      );
    return this.getGoal(input.goalId)!;
  }

  getGoal(goalId: string): AutonomousGoalRecord | undefined {
    const row = this.db
      .prepare(`SELECT * FROM autonomous_goals WHERE goal_id = ?`)
      .get(goalId) as Record<string, unknown> | undefined;
    return row ? mapGoalRow(row) : undefined;
  }

  listGoals(filter?: { state?: GoalState; compartment?: string }): AutonomousGoalRecord[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (filter?.state) {
      clauses.push("state = ?");
      params.push(filter.state);
    }
    if (filter?.compartment) {
      clauses.push("compartment = ?");
      params.push(filter.compartment);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(
        `SELECT * FROM autonomous_goals ${where} ORDER BY priority DESC, updated_at_ms ASC, goal_id ASC`,
      )
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map(mapGoalRow);
  }

  reclaimExpiredLeases(nowMs?: number): string[] {
    const now = nowMs ?? this.clockMs();
    const reclaimed: string[] = [];
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const expiredRows = this.db
        .prepare(`SELECT goal_id FROM autonomous_worker_leases WHERE lease_expires_at_ms <= ?`)
        .all(now) as Array<{ goal_id?: string }>;
      const delStmt = this.db.prepare(`DELETE FROM autonomous_worker_leases WHERE goal_id = ?`);
      const updStmt = this.db.prepare(
        `UPDATE autonomous_goals SET state = 'PREEMPTED', updated_at_ms = ?
         WHERE goal_id = ? AND state = 'ACTIVE'`,
      );
      for (const r of expiredRows) {
        if (!r.goal_id) continue;
        delStmt.run(r.goal_id);
        updStmt.run(now, r.goal_id);
        reclaimed.push(r.goal_id);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    }
    return reclaimed;
  }

  acquireLease(goalId: string, workerId: string, nowMs?: number): WorkerLeaseRecord | null {
    const now = nowMs ?? this.clockMs();
    const expiresAt = now + this.leaseDurationMs;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(`DELETE FROM autonomous_worker_leases WHERE goal_id = ? AND lease_expires_at_ms <= ?`)
        .run(goalId, now);
      const existingLease = this.db
        .prepare(`SELECT worker_id FROM autonomous_worker_leases WHERE goal_id = ?`)
        .get(goalId) as { worker_id?: string } | undefined;
      if (existingLease && existingLease.worker_id !== workerId) {
        this.db.exec("COMMIT");
        return null;
      }
      const goal = this.db
        .prepare(`SELECT state FROM autonomous_goals WHERE goal_id = ?`)
        .get(goalId) as { state?: string } | undefined;
      if (!goal || (goal.state !== "PENDING" && goal.state !== "PREEMPTED" && !existingLease)) {
        this.db.exec("COMMIT");
        return null;
      }
      this.db
        .prepare(
          `INSERT OR REPLACE INTO autonomous_worker_leases (
            goal_id, worker_id, lease_expires_at_ms, heartbeat_at_ms
          ) VALUES (?, ?, ?, ?)`,
        )
        .run(goalId, workerId, expiresAt, now);
      this.db
        .prepare(`UPDATE autonomous_goals SET state = 'ACTIVE', updated_at_ms = ? WHERE goal_id = ?`)
        .run(now, goalId);
      this.db.exec("COMMIT");
      return { goalId, workerId, leaseExpiresAtMs: expiresAt, heartbeatAtMs: now };
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    }
  }

  renewLease(goalId: string, workerId: string, nowMs?: number): boolean {
    const now = nowMs ?? this.clockMs();
    const expiresAt = now + this.leaseDurationMs;
    const res = this.db
      .prepare(
        `UPDATE autonomous_worker_leases
         SET lease_expires_at_ms = ?, heartbeat_at_ms = ?
         WHERE goal_id = ? AND worker_id = ?`,
      )
      .run(expiresAt, now, goalId, workerId);
    return Number(res.changes ?? 0) > 0;
  }

  releaseLease(goalId: string, workerId?: string): boolean {
    const res = workerId
      ? this.db
          .prepare(`DELETE FROM autonomous_worker_leases WHERE goal_id = ? AND worker_id = ?`)
          .run(goalId, workerId)
      : this.db.prepare(`DELETE FROM autonomous_worker_leases WHERE goal_id = ?`).run(goalId);
    return Number(res.changes ?? 0) > 0;
  }

  preemptForInteractiveTurn(): PreemptInteractiveTurnResult {
    const startedNs = process.hrtime.bigint();
    const now = this.clockMs();
    const entries = [...this.activeWorkers.values()];
    const preemptedGoalIds: string[] = [];

    for (const entry of entries) {
      if (!entry.controller.signal.aborted) {
        entry.controller.abort("interactive_preempt");
      }
      preemptedGoalIds.push(entry.goalId);
      this.activeWorkers.delete(entry.goalId);
    }

    if (preemptedGoalIds.length > 0) {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const updGoal = this.db.prepare(
          `UPDATE autonomous_goals
           SET state = 'PREEMPTED', updated_at_ms = ?
           WHERE goal_id = ? AND state = 'ACTIVE'`,
        );
        const delLease = this.db.prepare(`DELETE FROM autonomous_worker_leases WHERE goal_id = ?`);
        for (const goalId of preemptedGoalIds) {
          updGoal.run(now, goalId);
          delLease.run(goalId);
        }
        this.db.exec("COMMIT");
      } catch (err) {
        try {
          this.db.exec("ROLLBACK");
        } catch {
          /* ignore rollback failure */
        }
        throw err;
      }
    }

    const elapsedMs = Number(process.hrtime.bigint() - startedNs) / 1_000_000;
    return { preemptedGoalIds, elapsedMs };
  }

  private emitCard(
    notifications: SchedulerNotificationCard[],
    card: SchedulerNotificationCard,
  ): void {
    notifications.push(card);
    this.onNotification?.(card);
  }

  async runParallelTick(executorFn: GoalExecutorFn): Promise<ParallelTickResult> {
    const now = this.clockMs();
    const reclaimedGoalIds = this.reclaimExpiredLeases(now);
    const availableSlots = Math.max(0, this.maxConcurrency - this.activeWorkers.size);
    const notificationsEmitted: SchedulerNotificationCard[] = [];
    const dispatchedGoalIds: string[] = [];
    const preemptedGoalIds: string[] = [];
    const completedGoalIds: string[] = [];
    const failedGoalIds: string[] = [];

    const existingCardIds = new Set(
      this.reconciler.listDisambiguationCards().map((c) => c.cardId),
    );

    if (availableSlots > 0) {
      const candidateRows = this.db
        .prepare(
          `SELECT * FROM autonomous_goals
           WHERE state IN ('PENDING', 'PREEMPTED')
             AND usd_micros_remaining > 0
             AND token_budget_remaining > 0
           ORDER BY priority DESC, updated_at_ms ASC, goal_id ASC
           LIMIT ?`,
        )
        .all(availableSlots) as Array<Record<string, unknown>>;

      const tasks: Array<Promise<{ goalId: string; outcome: "completed" | "preempted" | "failed" }>> = [];

      for (const row of candidateRows) {
        const goal = mapGoalRow(row);
        if (this.activeWorkers.has(goal.goalId)) continue;
        const workerId = `${this.workerIdPrefix}-${++this.workerSeq}`;
        const lease = this.acquireLease(goal.goalId, workerId, now);
        if (!lease) continue;
        const controller = new AbortController();
        this.activeWorkers.set(goal.goalId, {
          goalId: goal.goalId,
          workerId,
          controller,
          startedAtMs: now,
        });
        dispatchedGoalIds.push(goal.goalId);
        tasks.push(
          this.executeSingleWorker(goal, workerId, controller, executorFn, notificationsEmitted),
        );
      }

      const settled = await Promise.allSettled(tasks);
      for (const item of settled) {
        if (item.status !== "fulfilled") continue;
        if (item.value.outcome === "preempted") preemptedGoalIds.push(item.value.goalId);
        else if (item.value.outcome === "failed") failedGoalIds.push(item.value.goalId);
        else completedGoalIds.push(item.value.goalId);
      }
    }

    const reconcile = this.reconciler.reconcileStagedBatches(this.clockMs());
    if (reconcile.conflictCardsEmitted > 0) {
      for (const card of this.reconciler.listDisambiguationCards()) {
        if (existingCardIds.has(card.cardId)) continue;
        this.emitCard(notificationsEmitted, {
          kind: "CONFLICT_DISAMBIGUATION",
          goalId: card.goalId,
          title: `冲突消歧 · ${card.relation}`,
          summary: `${card.candidates.length} 个高可信候选存在冲突`,
          renderedCard: card.renderedCard,
          createdAtMs: card.createdAtMs,
        });
      }
    }

    return {
      reclaimedGoalIds,
      dispatchedGoalIds,
      preemptedGoalIds,
      completedGoalIds,
      failedGoalIds,
      notificationsEmitted,
      reconcile,
    };
  }

  private async executeSingleWorker(
    goal: AutonomousGoalRecord,
    workerId: string,
    controller: AbortController,
    executorFn: GoalExecutorFn,
    notifications: SchedulerNotificationCard[],
  ): Promise<{ goalId: string; outcome: "completed" | "preempted" | "failed" }> {
    const ctx: GoalWorkerContext = {
      goal,
      workerId,
      signal: controller.signal,
      stageDeltaBatch: (input) =>
        this.reconciler.stageDeltaBatch({ ...input, goalId: input.goalId ?? goal.goalId }),
      renewLease: () => this.renewLease(goal.goalId, workerId),
      remainingBudget: {
        tokens: goal.tokenBudgetRemaining,
        usdMicros: goal.usdMicrosRemaining,
      },
    };

    try {
      const result = await executorFn(ctx);
      if (controller.signal.aborted) {
        this.persistPreemptedProgress(goal, result);
        return { goalId: goal.goalId, outcome: "preempted" };
      }
      this.finalizeWorkerSuccess(goal, workerId, result, notifications);
      return { goalId: goal.goalId, outcome: "completed" };
    } catch {
      if (controller.signal.aborted) {
        return { goalId: goal.goalId, outcome: "preempted" };
      }
      const now = this.clockMs();
      this.db.exec("BEGIN IMMEDIATE");
      try {
        this.db
          .prepare(`UPDATE autonomous_goals SET state = 'FAILED', updated_at_ms = ? WHERE goal_id = ?`)
          .run(now, goal.goalId);
        this.db
          .prepare(`DELETE FROM autonomous_worker_leases WHERE goal_id = ? AND worker_id = ?`)
          .run(goal.goalId, workerId);
        this.db.exec("COMMIT");
      } catch (err) {
        try {
          this.db.exec("ROLLBACK");
        } catch {
          /* ignore rollback failure */
        }
        throw err;
      }
      return { goalId: goal.goalId, outcome: "failed" };
    } finally {
      if (this.activeWorkers.get(goal.goalId)?.workerId === workerId) {
        this.activeWorkers.delete(goal.goalId);
      }
    }
  }

  private persistPreemptedProgress(
    goal: AutonomousGoalRecord,
    result: GoalWorkerExecutionResult,
  ): void {
    for (const delta of result.deltas ?? []) {
      this.reconciler.stageDeltaBatch({ ...delta, goalId: delta.goalId ?? goal.goalId });
    }
    const processedDelta = Math.max(0, Math.floor(result.processedItemsDelta ?? 0));
    const tokensSpent = Math.max(0, Math.floor(result.tokensSpent ?? 0));
    const usdSpent = Math.max(0, Math.floor(result.usdSpentMicros ?? 0));
    if (processedDelta === 0 && tokensSpent === 0 && usdSpent === 0) return;

    const now = this.clockMs();
    this.db
      .prepare(
        `UPDATE autonomous_goals
         SET processed_items = processed_items + ?,
             token_budget_remaining = MAX(0, token_budget_remaining - ?),
             usd_micros_remaining = MAX(0, usd_micros_remaining - ?),
             updated_at_ms = ?
         WHERE goal_id = ?`,
      )
      .run(processedDelta, tokensSpent, usdSpent, now, goal.goalId);
  }

  private buildNotificationCard(
    kind: SchedulerNotificationKind,
    goal: AutonomousGoalRecord,
    summary: string,
    nowMs: number,
  ): SchedulerNotificationCard {
    const prefix =
      kind === "FIRST_INVENTORY_COMPLETE"
        ? "✅ 首次全量盘点完成"
        : kind === "BUDGET_EXCEEDED"
          ? "⛔ 自主探索触及预算上限"
          : kind === "PERMISSION_BLOCKED"
            ? "🔒 探索权限受阻"
            : "⚠️ 事实冲突待确认";
    return {
      kind,
      goalId: goal.goalId,
      title: `${prefix} · ${goal.title}`,
      summary,
      renderedCard: `${prefix}：${goal.title}\n${summary}\n可在 #/steward 查看进度水位与明细。`,
      createdAtMs: nowMs,
    };
  }

  private finalizeWorkerSuccess(
    goal: AutonomousGoalRecord,
    workerId: string,
    result: GoalWorkerExecutionResult,
    notifications: SchedulerNotificationCard[],
  ): void {
    for (const delta of result.deltas ?? []) {
      this.reconciler.stageDeltaBatch({ ...delta, goalId: delta.goalId ?? goal.goalId });
    }

    const now = this.clockMs();
    const tokensSpent = Math.max(0, Math.floor(result.tokensSpent ?? 0));
    const usdSpent = Math.max(0, Math.floor(result.usdSpentMicros ?? 0));
    const nextTokens = Math.max(0, goal.tokenBudgetRemaining - tokensSpent);
    const nextUsd = Math.max(0, goal.usdMicrosRemaining - usdSpent);
    const hitBudgetCap =
      Boolean(result.budgetExhausted) ||
      usdSpent >= goal.usdMicrosRemaining ||
      tokensSpent >= goal.tokenBudgetRemaining ||
      nextUsd <= 0 ||
      nextTokens <= 0;

    const nextProcessed = goal.processedItems + Math.max(0, Math.floor(result.processedItemsDelta ?? 0));
    const nextTotal =
      result.totalEstimatedItems !== undefined
        ? Math.max(nextProcessed, Math.floor(result.totalEstimatedItems))
        : Math.max(goal.totalEstimatedItems, nextProcessed);

    const isEmptySweep =
      result.caughtUp === true || (result.newItemsFound !== undefined && result.newItemsFound === 0);
    let nextEmptyStreak = isEmptySweep ? goal.emptySweepStreak + 1 : 0;
    let nextState: GoalState = "PENDING";
    let nextFirstNotified = goal.firstInventoryNotified;
    let cardToEmit: SchedulerNotificationCard | null = null;

    if (result.permissionBlocked) {
      nextState = "FAILED";
      cardToEmit = this.buildNotificationCard(
        "PERMISSION_BLOCKED",
        goal,
        result.blockedReason ?? "目标源权限不足，已安全暂停等待授权。",
        now,
      );
    } else if (hitBudgetCap) {
      nextState = "BUDGET_EXCEEDED";
      cardToEmit = this.buildNotificationCard(
        "BUDGET_EXCEEDED",
        goal,
        `已安全提交阶段性增量（已处理 ${nextProcessed} 条），触及预算上限并暂停。`,
        now,
      );
    } else if (nextEmptyStreak >= this.convergenceEmptyThreshold) {
      nextState = "CONVERGED";
      if (goal.firstInventoryNotified === 0) {
        nextFirstNotified = 1;
        cardToEmit = this.buildNotificationCard(
          "FIRST_INVENTORY_COMPLETE",
          goal,
          `首次全量盘点已收敛（共处理 ${nextProcessed} 条），后续增量将静默汇总至次日晨报。`,
          now,
        );
      } else if (result.digestNote) {
        this.morningDigestQueue.push({
          goalId: goal.goalId,
          title: goal.title,
          note: result.digestNote,
          recordedAtMs: now,
        });
      }
    }

    this.commitGoalFinalState(
      goal.goalId, workerId, nextState, nextTokens, nextUsd,
      nextEmptyStreak, nextProcessed, nextTotal, nextFirstNotified, now,
    );
    if (cardToEmit) this.emitCard(notifications, cardToEmit);
  }

  private commitGoalFinalState(
    goalId: string,
    workerId: string,
    state: GoalState,
    tokenBudgetRemaining: number,
    usdMicrosRemaining: number,
    emptySweepStreak: number,
    processedItems: number,
    totalEstimatedItems: number,
    firstInventoryNotified: number,
    nowMs: number,
  ): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `UPDATE autonomous_goals
           SET state = ?, token_budget_remaining = ?, usd_micros_remaining = ?,
               empty_sweep_streak = ?, processed_items = ?, total_estimated_items = ?,
               first_inventory_notified = ?, updated_at_ms = ?
           WHERE goal_id = ?`,
        )
        .run(
          state, tokenBudgetRemaining, usdMicrosRemaining,
          emptySweepStreak, processedItems, totalEstimatedItems,
          firstInventoryNotified, nowMs, goalId,
        );
      this.db
        .prepare(`DELETE FROM autonomous_worker_leases WHERE goal_id = ? AND worker_id = ?`)
        .run(goalId, workerId);
      this.db.exec("COMMIT");
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    }
  }
}

export async function runIdempotentDerivedWriteBack(
  input: RunIdempotentDerivedWriteBackInput,
): Promise<DerivedWriteBackResult> {
  const { db, sourceId, collectionId, records, extractorSemver, synthesizeDerivedFn, writeDerivedFn, signal } =
    input;
  const clockMs = input.clockMs ?? (() => Date.now());
  ensureParallelGoalReconcilerSchema(db);

  const lookupStmt = db.prepare(
    `SELECT writeback_key FROM derived_writeback_ledger WHERE writeback_key = ?`,
  );
  const insertStmt = db.prepare(
    `INSERT OR REPLACE INTO derived_writeback_ledger (
      writeback_key, source_id, collection_id, record_id,
      source_content_hash, extractor_semver, derived_sha256, written_at_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  let writtenCount = 0;
  let skippedNonHuman = 0;
  let skippedIdempotent = 0;
  let skippedWatermarked = 0;
  let aborted = false;
  const writtenRecordIds: string[] = [];

  for (const record of records) {
    if (signal?.aborted) {
      aborted = true;
      break;
    }
    if (record.authorKind !== "human_authored") {
      skippedNonHuman += 1;
      continue;
    }

    const cleanHumanFields = extractPureHumanFields(record);
    if (containsDerivedWatermarkInValue(cleanHumanFields)) {
      skippedWatermarked += 1;
      continue;
    }

    const sourceContentHash = sha256Hex(canonicalJsonStringify(cleanHumanFields));
    const writebackKey = computeWritebackKey(
      sourceId, collectionId, record.recordId, sourceContentHash, extractorSemver,
    );

    if (lookupStmt.get(writebackKey)) {
      skippedIdempotent += 1;
      continue;
    }

    let synthesized: SynthesizedDerivedPayload;
    try {
      synthesized = await synthesizeDerivedFn(
        { sourceId, collectionId, recordId: record.recordId, sourceContentHash, humanFields: cleanHumanFields },
        signal,
      );
    } catch (err) {
      if (signal?.aborted) {
        aborted = true;
        break;
      }
      throw err;
    }
    if (signal?.aborted) {
      aborted = true;
      break;
    }

    const derivedSha256 = sha256Hex(canonicalJsonStringify(synthesized));
    const watermark = `<!-- sugent:derived:sha256=${derivedSha256.slice(0, 16)} -->`;
    const watermarkedSummary = embedDerivedWatermark(synthesized.aiSummary, derivedSha256);

    await writeDerivedFn(
      {
        sourceId,
        collectionId,
        recordId: record.recordId,
        sourceContentHash,
        extractorSemver,
        derivedSha256,
        watermark,
        ai_summary: watermarkedSummary,
        ai_tags: [...(synthesized.aiTags ?? [])],
        ai_crystallization: synthesized.aiCrystallization,
        extraDerivedFields: synthesized.extraDerivedFields,
      },
      signal,
    );

    insertStmt.run(
      writebackKey, sourceId, collectionId, record.recordId,
      sourceContentHash, extractorSemver, derivedSha256, clockMs(),
    );
    writtenCount += 1;
    writtenRecordIds.push(record.recordId);
  }

  return {
    totalRecords: records.length,
    writtenCount,
    skippedNonHuman,
    skippedIdempotent,
    skippedWatermarked,
    aborted,
    writtenRecordIds,
  };
}
