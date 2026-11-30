import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type SourceCompartment =
  | "personal_memory"
  | "life_steward"
  | "domain_work"
  | "dev_ops"
  | "public_egress";

export type SourceAuthorKind = "human_authored" | "agent_derived" | "external_system";

export type SyncMode =
  | "delta_token"
  | "incremental_watermark"
  | "full_snapshot"
  | "watch_push";

export type WriteBackMode = "none" | "derived_columns_only" | "draft_queue_only";

export type CollectionModality =
  | "text"
  | "markdown"
  | "code"
  | "chat"
  | "image"
  | "audio"
  | "pdf"
  | "structured";

export type SourceKind =
  | "first_party_web"
  | "mcp_adapter"
  | "saas_api"
  | "git_repo"
  | "local_fs"
  | "chat_archive";

export type CursorStatus =
  | "idle"
  | "backfilling"
  | "caught_up"
  | "reset_required_410"
  | "error";

export interface BlobRef {
  sha256: string;
  mimeType: string;
  byteSize: number;
  fetchUri: string;
  perceptualHash64?: string;
  exifOrMeta?: Record<string, string | number>;
}

export interface CollectionDescriptor {
  collectionId: string;
  title: string;
  modalities: CollectionModality[];
  syncMode: SyncMode;
  cursorField?: string;
  highWatermark: string | null;
  approxTotalCount?: number;
  approxUnreadCount: number;
  supportsTombstones: boolean;
  estimatedAvgTokens: number;
  estimatedLatencyMs?: number;
  tags?: string[];
}

export interface SourceManifest {
  schemaVersion: "1.0";
  sourceId: string;
  sourceKind: SourceKind;
  manifestEtag: string;
  generatedAtIso: string;
  ttlMs: number;
  capabilities: {
    supportsChangesCursor: boolean;
    supportsWebhookOrSsePush: boolean;
    supportsRangeBlobFetch: boolean;
  };
  rbac: {
    delegatorSub: `owner:${string}`;
    compartment: SourceCompartment;
    grantedScopes: string[];
    writeBack: WriteBackMode;
    requiresThirdPartyPiiScrub: boolean;
  };
  collections: CollectionDescriptor[];
}

export interface ChangeRecordItem {
  recordId: string;
  op: "upsert" | "delete";
  eventTimestampMs: number;
  authorKind: SourceAuthorKind;
  sourceContentHash: string;
  inlineText?: string;
  blobRefs?: BlobRef[];
  originChannel?: string;
  metadata?: Record<string, unknown>;
}

export interface ExplorationCursor {
  sourceId: string;
  collectionId: string;
  syncMode: SyncMode;
  cursorToken: string | null;
  lastRecordTieBreakerId?: string;
  status: CursorStatus;
  processedCount: number;
  oldestBackfillWatermark?: string;
  lastProbedAtIso: string;
  lastSyncedAtIso: string | null;
  consecutiveErrors: number;
}

export interface DerivedWriteBackPatch {
  aiSummary?: string;
  aiTags?: string[];
  aiMoodTag?: string;
  aiCrystallizedInsights?: string[];
  derivedFields?: Record<string, unknown>;
  sourceContentHash: string;
  provenance: {
    authorKind: "agent_derived";
    generatorId: string;
    generatedAtIso: string;
    modelRole?: string;
  };
}

export interface ChangesPageResponse {
  sourceId?: string;
  collectionId: string;
  syncMode?: SyncMode;
  items: ChangeRecordItem[];
  nextCursor: string | null;
  hasMore: boolean;
  highWatermark?: string | null;
  lastRecordTieBreakerId?: string;
  oldestBackfillWatermark?: string;
  generatedAtIso?: string;
}

export interface ProbeManifestResult {
  status: 200 | 304;
  notModified: boolean;
  manifest: SourceManifest;
  etag: string;
  bytesRead: number;
  llmTokensUsed: 0;
}

export interface PullNextPageResult {
  status: 200 | 410;
  resetRequired: boolean;
  collectionId: string;
  ingestedCount: number;
  insertedCount: number;
  updatedCount: number;
  skippedUnchangedCount: number;
  deletedCount: number;
  nextCursor: string | null;
  hasMore: boolean;
  cursor: ExplorationCursor | null;
}

export interface WriteDerivedBackResult {
  ok: boolean;
  status: number;
  errorCode?: string;
  strippedHumanFields?: string[];
  responseBody?: unknown;
}

export interface SourceAdapter {
  readonly sourceId: string;
  readonly sourceKind: SourceKind;
  readonly compartment: SourceCompartment;
  probeManifest(params: {
    store: EnvironmentSourceStore;
    signal?: AbortSignal;
    nowIso?: string;
  }): Promise<ProbeManifestResult>;
  pullNextPage(params: {
    store: EnvironmentSourceStore;
    collectionId: string;
    limit?: number;
    signal?: AbortSignal;
    nowIso?: string;
  }): Promise<PullNextPageResult>;
  writeDerivedBack?(params: {
    collectionId: string;
    recordId: string;
    patch: DerivedWriteBackPatch;
    signal?: AbortSignal;
  }): Promise<WriteDerivedBackResult>;
}

export class CompartmentBoundaryError extends Error {
  readonly code = "CROSS_COMPARTMENT_TAINT_BLOCKED" as const;
  readonly sourceCompartment: SourceCompartment;
  readonly targetCompartment: SourceCompartment;

  constructor(
    sourceCompartment: SourceCompartment,
    targetCompartment: SourceCompartment,
    detail?: string,
  ) {
    super(
      detail ??
        `Cross-compartment write blocked: ${sourceCompartment} -> ${targetCompartment}`,
    );
    this.name = "CompartmentBoundaryError";
    this.sourceCompartment = sourceCompartment;
    this.targetCompartment = targetCompartment;
  }
}

const PRIVATE_COMPARTMENTS: ReadonlySet<SourceCompartment> = new Set([
  "personal_memory",
  "life_steward",
]);

const FORBIDDEN_HUMAN_WRITEBACK_FIELDS: ReadonlySet<string> = new Set([
  "content",
  "body",
  "text",
  "rawtext",
  "raw_text",
  "humantext",
  "human_text",
  "humancontent",
  "human_content",
  "originalcontent",
  "original_content",
  "title",
  "markdown",
  "html",
  "diarytext",
  "diary_text",
  "message",
  "messages",
  "author",
  "createdat",
  "created_at",
]);

const ALLOWED_DERIVED_TOP_KEYS: ReadonlySet<string> = new Set([
  "aiSummary",
  "aiTags",
  "aiMoodTag",
  "aiCrystallizedInsights",
  "derivedFields",
  "sourceContentHash",
  "provenance",
]);

function sha256Hex(data: string | Uint8Array): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function assertColdIndexCompartmentFlowAllowed(
  sourceCompartment: SourceCompartment,
  targetCompartment: SourceCompartment,
): void {
  if (sourceCompartment === targetCompartment) return;
  if (sourceCompartment === "dev_ops" && PRIVATE_COMPARTMENTS.has(targetCompartment)) {
    throw new CompartmentBoundaryError(
      sourceCompartment,
      targetCompartment,
      `IFC barrier blocked dev_ops taint into ${targetCompartment}`,
    );
  }
  if (PRIVATE_COMPARTMENTS.has(sourceCompartment) && targetCompartment === "dev_ops") {
    throw new CompartmentBoundaryError(
      sourceCompartment,
      targetCompartment,
      `IFC barrier blocked ${sourceCompartment} write into dev_ops`,
    );
  }
  if (PRIVATE_COMPARTMENTS.has(sourceCompartment) && targetCompartment === "public_egress") {
    throw new CompartmentBoundaryError(
      sourceCompartment,
      targetCompartment,
      `IFC barrier blocked ${sourceCompartment} leakage into public_egress`,
    );
  }
}

export function sanitizeDerivedWriteBackPatch(
  patch: DerivedWriteBackPatch | Record<string, unknown>,
): { sanitized: DerivedWriteBackPatch; strippedHumanFields: string[] } {
  const strippedHumanFields: string[] = [];
  const raw = patch as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    const lowerKey = key.toLowerCase();
    if (FORBIDDEN_HUMAN_WRITEBACK_FIELDS.has(lowerKey) || !ALLOWED_DERIVED_TOP_KEYS.has(key)) {
      strippedHumanFields.push(key);
      continue;
    }
    if (key === "derivedFields" && value && typeof value === "object" && !Array.isArray(value)) {
      const cleanDerived: Record<string, unknown> = {};
      for (const [dk, dv] of Object.entries(value as Record<string, unknown>)) {
        if (FORBIDDEN_HUMAN_WRITEBACK_FIELDS.has(dk.toLowerCase())) {
          strippedHumanFields.push(`derivedFields.${dk}`);
        } else {
          cleanDerived[dk] = dv;
        }
      }
      cleaned.derivedFields = cleanDerived;
    } else {
      cleaned[key] = value;
    }
  }

  return {
    sanitized: cleaned as unknown as DerivedWriteBackPatch,
    strippedHumanFields,
  };
}

export function computePerceptualHash64(bytes: Uint8Array): string {
  if (!bytes || bytes.length === 0) {
    return "0000000000000000";
  }
  const cols = 9;
  const rows = 8;
  const totalBuckets = cols * rows;
  const grid = new Float64Array(totalBuckets);

  for (let b = 0; b < totalBuckets; b += 1) {
    const start = Math.floor((b * bytes.length) / totalBuckets);
    const end = Math.max(start + 1, Math.floor(((b + 1) * bytes.length) / totalBuckets));
    const clampedEnd = Math.min(bytes.length, end);
    let sum = 0;
    let count = 0;
    for (let i = start; i < clampedEnd; i += 1) {
      sum += bytes[i]!;
      count += 1;
    }
    grid[b] = count > 0 ? sum / count : bytes[Math.min(start, bytes.length - 1)]!;
  }

  let hash = 0n;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const bitIndex = r * 8 + c;
      const left = grid[r * cols + c]!;
      const right = grid[r * cols + c + 1]!;
      const bit =
        Math.abs(left - right) > 1e-6
          ? left > right
            ? 1n
            : 0n
          : left >= bitIndex * 4
            ? 1n
            : 0n;
      hash = (hash << 1n) | bit;
    }
  }
  return hash.toString(16).padStart(16, "0");
}

export function hammingDistanceHex64(a: string, b: string): number {
  const normA = a.trim().toLowerCase().replace(/^0x/, "");
  const normB = b.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{1,16}$/.test(normA) || !/^[0-9a-f]{1,16}$/.test(normB)) {
    throw new Error(`Invalid 64-bit hex hash: "${a}" vs "${b}"`);
  }
  let x = BigInt(`0x${normA.padStart(16, "0")}`) ^ BigInt(`0x${normB.padStart(16, "0")}`);
  let dist = 0;
  while (x > 0n) {
    x &= x - 1n;
    dist += 1;
  }
  return dist;
}

export interface PerceptualDedupResult {
  kept: BlobRef[];
  collapsed: Array<{
    dropped: BlobRef;
    matchedSha256: string;
    hammingDistance: number;
  }>;
}

export function deduplicateBlobRefsByPerceptualHash(
  blobs: readonly BlobRef[],
  maxHamming = 5,
): PerceptualDedupResult {
  const kept: BlobRef[] = [];
  const collapsed: PerceptualDedupResult["collapsed"] = [];
  const keptBySha = new Set<string>();

  for (const blob of blobs) {
    if (keptBySha.has(blob.sha256)) {
      collapsed.push({ dropped: blob, matchedSha256: blob.sha256, hammingDistance: 0 });
      continue;
    }

    let matched: { sha256: string; dist: number } | undefined;
    if (blob.perceptualHash64) {
      const majorMime = blob.mimeType.split("/")[0]?.toLowerCase() ?? "";
      for (const existing of kept) {
        if (!existing.perceptualHash64) continue;
        const existingMajor = existing.mimeType.split("/")[0]?.toLowerCase() ?? "";
        if (majorMime && existingMajor && majorMime !== existingMajor) continue;
        try {
          const dist = hammingDistanceHex64(blob.perceptualHash64, existing.perceptualHash64);
          if (dist <= maxHamming) {
            matched = { sha256: existing.sha256, dist };
            break;
          }
        } catch {
          // Ignore malformed perceptual hash
        }
      }
    }

    if (matched) {
      collapsed.push({
        dropped: blob,
        matchedSha256: matched.sha256,
        hammingDistance: matched.dist,
      });
    } else {
      kept.push(blob);
      keptBySha.add(blob.sha256);
    }
  }

  return { kept, collapsed };
}

export interface StripInlineBase64Result {
  text: string;
  blobRefs: BlobRef[];
  strippedCount: number;
}

export function containsInlineBase64(text: string): boolean {
  return /data:[a-z0-9.+-]+\/[a-z0-9.+_-]+(?:;[^;,\s]+)*;base64,[A-Za-z0-9+/=\s]+/i.test(text);
}

function isBase64BodyChar(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 43 ||
    code === 47 ||
    code === 61 ||
    code === 10 ||
    code === 13
  );
}

export function stripInlineBase64ToBlobRefs(
  text: string,
  existingBlobs?: readonly BlobRef[],
  options?: { fetchUriPrefix?: string },
): StripInlineBase64Result {
  const fetchPrefix = (options?.fetchUriPrefix ?? "blob://sha256").replace(/\/+$/, "");
  const blobsBySha = new Map<string, BlobRef>();
  for (const b of existingBlobs ?? []) {
    if (b?.sha256 && !blobsBySha.has(b.sha256)) {
      blobsBySha.set(b.sha256, { ...b });
    }
  }

  if (!text || !text.includes(";base64,")) {
    return { text: text ?? "", blobRefs: Array.from(blobsBySha.values()), strippedCount: 0 };
  }

  const parts: string[] = [];
  let cursor = 0;
  let strippedCount = 0;
  let idx = text.indexOf(";base64,");

  while (idx >= 0) {
    const dataStart = text.lastIndexOf("data:", idx);
    if (dataStart < cursor || idx - dataStart > 120) {
      parts.push(text.slice(cursor, idx + 8));
      cursor = idx + 8;
      idx = text.indexOf(";base64,", cursor);
      continue;
    }
    const header = text.slice(dataStart + 5, idx);
    const mimeType = (header.split(";")[0]?.trim().toLowerCase() || "application/octet-stream");
    let end = idx + 8;
    while (end < text.length && isBase64BodyChar(text.charCodeAt(end))) {
      end += 1;
    }
    const rawB64 = text.slice(idx + 8, end).replace(/[\r\n]/g, "");
    const decoded = Buffer.from(rawB64, "base64");
    const sha256 = sha256Hex(decoded);
    const shortHash = sha256.slice(0, 12);
    parts.push(text.slice(cursor, dataStart), `[blob_ref:sha256:${shortHash}]`);
    strippedCount += 1;

    if (!blobsBySha.has(sha256)) {
      const ref: BlobRef = {
        sha256,
        mimeType,
        byteSize: decoded.byteLength,
        fetchUri: `${fetchPrefix}/${sha256}`,
      };
      if (mimeType.startsWith("image/") && decoded.byteLength > 0) {
        ref.perceptualHash64 = computePerceptualHash64(decoded);
      }
      blobsBySha.set(sha256, ref);
    }

    cursor = end;
    idx = text.indexOf(";base64,", cursor);
  }

  parts.push(text.slice(cursor));
  return {
    text: parts.join(""),
    blobRefs: Array.from(blobsBySha.values()),
    strippedCount,
  };
}

function scrubMetadataValue(
  value: unknown,
  blobs: BlobRef[],
  fetchPrefix?: string,
): unknown {
  if (typeof value === "string") {
    if (!value.includes(";base64,")) return value;
    const stripped = stripInlineBase64ToBlobRefs(value, blobs, { fetchUriPrefix: fetchPrefix });
    blobs.length = 0;
    blobs.push(...stripped.blobRefs);
    return stripped.text;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubMetadataValue(item, blobs, fetchPrefix));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = scrubMetadataValue(v, blobs, fetchPrefix);
    }
    return out;
  }
  return value;
}

export function tokenizeColdIndexTextForFts(text: string): string {
  if (!text) return "";
  const lower = text.toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (tok: string) => {
    if (tok && !seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  };

  const latinRuns = lower.match(/[a-z0-9_]+/g);
  if (latinRuns) {
    for (const w of latinRuns) {
      push(w);
      if (w.includes("_")) {
        for (const sub of w.split("_")) {
          if (sub) push(sub);
        }
      }
    }
  }

  const cjkRuns = lower.match(/[\u4e00-\u9fff]+/g);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        push(run);
      } else {
        for (let i = 0; i < run.length - 1; i += 1) {
          push(run.slice(i, i + 2));
        }
      }
    }
  }

  return out.join(" ");
}

function extractSearchableMetadataText(metadataJson: string): string {
  if (!metadataJson || metadataJson === "{}") return "";
  try {
    const meta = JSON.parse(metadataJson) as Record<string, unknown>;
    const parts: string[] = [];
    for (const key of ["title", "subject", "relPath", "notebookTitle", "tags", "author"]) {
      const val = meta[key];
      if (typeof val === "string" && val.trim()) {
        parts.push(val.trim());
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === "string" && item.trim()) parts.push(item.trim());
        }
      }
    }
    return parts.join(" ");
  } catch {
    return "";
  }
}

function buildEpisodeSearchTokens(inlineText: string, metadataJson: string): string {
  const metaText = extractSearchableMetadataText(metadataJson);
  const combined = metaText ? `${metaText}\n${inlineText}` : inlineText;
  return tokenizeColdIndexTextForFts(combined);
}

function extractColdIndexQueryTerms(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/[？?！!。，,、；;：:“”"‘’'（）()【】[\]《》<>—…·~～/\\|]+/g, " ")
    .trim();
  if (!cleaned) return [];
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const part of cleaned.split(/\s+/)) {
    const t = part.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      terms.push(t);
    }
  }
  return terms;
}

function buildColdIndexFtsMatchExpr(terms: readonly string[]): {
  ftsExpr: string | undefined;
  needsLikeFallback: boolean;
} {
  const clauses: string[] = [];
  let needsLikeFallback = false;

  for (const rawTerm of terms) {
    const subParts: string[] = [];
    const latinRuns = rawTerm.match(/[a-z0-9_]+/g);
    if (latinRuns) {
      for (const w of latinRuns) {
        const esc = w.replace(/"/g, '""');
        subParts.push(w.length >= 3 ? `"${esc}"*` : `"${esc}"`);
      }
    }
    const cjkRuns = rawTerm.match(/[\u4e00-\u9fff]+/g);
    if (cjkRuns) {
      for (const run of cjkRuns) {
        if (run.length === 1) {
          needsLikeFallback = true;
          subParts.push(`"${run}"`);
        } else {
          const bgs: string[] = [];
          for (let i = 0; i < run.length - 1; i += 1) {
            bgs.push(`"${run.slice(i, i + 2)}"`);
          }
          subParts.push(bgs.length === 1 ? bgs[0]! : `(${bgs.join(" AND ")})`);
        }
      }
    }
    if (subParts.length > 0) {
      clauses.push(subParts.length === 1 ? subParts[0]! : `(${subParts.join(" AND ")})`);
    } else {
      needsLikeFallback = true;
    }
  }
  return {
    ftsExpr: clauses.length > 0 ? clauses.join(" OR ") : undefined,
    needsLikeFallback,
  };
}

function clipMatchSnippet(text: string, terms: readonly string[], maxChars = 280): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;
  const lower = normalized.toLowerCase();
  let matchPos = -1;
  for (const t of terms) {
    const pos = lower.indexOf(t.toLowerCase());
    if (pos >= 0 && (matchPos < 0 || pos < matchPos)) matchPos = pos;
  }
  if (matchPos < 0) return `${normalized.slice(0, Math.max(16, maxChars - 3))}...`;
  const half = Math.floor(maxChars / 2);
  const start = Math.max(0, matchPos - Math.floor(half * 0.6));
  const end = Math.min(normalized.length, start + maxChars);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < normalized.length ? "..." : "";
  return `${prefix}${normalized.slice(start, end)}${suffix}`;
}

export interface EnvironmentSourceStoreOptions {
  db?: DatabaseSync;
  dbPath?: string;
  nowMs?: () => number;
}

export interface IngestChangeBatchInput {
  sourceId: string;
  collectionId: string;
  compartment: SourceCompartment;
  sourceCompartment?: SourceCompartment;
  syncMode: SyncMode;
  originChannel?: string;
  items: readonly ChangeRecordItem[];
  nextCursor: string | null;
  lastRecordTieBreakerId?: string;
  oldestBackfillWatermark?: string;
  hasMore?: boolean;
  nowIso?: string;
  perceptualDedupMaxHamming?: number;
  beforeCursorCommitHook?: () => void;
}

export interface IngestChangeBatchResult {
  sourceId: string;
  collectionId: string;
  insertedCount: number;
  updatedCount: number;
  skippedUnchangedCount: number;
  deletedCount: number;
  strippedBase64Count: number;
  collapsedNearDupBlobCount: number;
  cursor: ExplorationCursor;
}

export interface SearchColdIndexOptions {
  allowedCompartments: readonly SourceCompartment[];
  sourceId?: string;
  collectionId?: string;
  authorKind?: SourceAuthorKind;
  limit?: number;
  snippetMaxChars?: number;
}

export interface ColdIndexSearchHit {
  episodeKey: string;
  sourceId: string;
  collectionId: string;
  recordId: string;
  compartment: SourceCompartment;
  originChannel: string;
  authorKind: SourceAuthorKind;
  eventTimestampMs: number;
  sourceContentHash: string;
  snippet: string;
  inlineText: string;
  blobRefs: BlobRef[];
  metadata: Record<string, unknown>;
  score: number;
}

export interface EnvironmentSourceSummaryItem {
  sourceId: string;
  sourceKind: SourceKind;
  compartment: SourceCompartment;
  manifestEtag: string;
  collectionCount: number;
  unreadCount: number;
  indexedEpisodeCount: number;
  status: CursorStatus | "unprobed";
  lastProbedAtIso: string | null;
  lastSyncedAtIso: string | null;
  collections: Array<{
    collectionId: string;
    title: string;
    approxUnreadCount: number;
    highWatermark: string | null;
    cursorToken: string | null;
    status: CursorStatus | "unprobed";
    processedCount: number;
  }>;
}

export interface EnvironmentSummary {
  connectedSources: number;
  totalCollections: number;
  totalUnreadDelta: number;
  totalIndexedEpisodes: number;
  sources: EnvironmentSourceSummaryItem[];
}

interface RawCursorRow {
  source_id: string;
  collection_id: string;
  sync_mode: SyncMode;
  cursor_token: string | null;
  last_record_tie_breaker_id: string | null;
  status: CursorStatus;
  processed_count: number;
  oldest_backfill_watermark: string | null;
  last_probed_at_iso: string;
  last_synced_at_iso: string | null;
  consecutive_errors: number;
}

interface RawEpisodeRow {
  rowid?: number;
  episode_key: string;
  source_id: string;
  collection_id: string;
  record_id: string;
  compartment: SourceCompartment;
  origin_channel: string;
  author_kind: SourceAuthorKind;
  event_timestamp_ms: number;
  source_content_hash: string;
  inline_text: string;
  metadata_json: string;
  blob_refs_json: string;
  deleted_at_ms: number | null;
  ingested_at_ms: number;
  bm25_rank?: number;
}

function mapCursorRow(row: RawCursorRow): ExplorationCursor {
  return {
    sourceId: row.source_id,
    collectionId: row.collection_id,
    syncMode: row.sync_mode,
    cursorToken: row.cursor_token,
    ...(row.last_record_tie_breaker_id
      ? { lastRecordTieBreakerId: row.last_record_tie_breaker_id }
      : {}),
    status: row.status,
    processedCount: row.processed_count,
    ...(row.oldest_backfill_watermark
      ? { oldestBackfillWatermark: row.oldest_backfill_watermark }
      : {}),
    lastProbedAtIso: row.last_probed_at_iso,
    lastSyncedAtIso: row.last_synced_at_iso,
    consecutiveErrors: row.consecutive_errors,
  };
}

export class EnvironmentSourceStore {
  private readonly db: DatabaseSync;
  private readonly ownsDb: boolean;
  private readonly nowMsFn: () => number;
  private ftsEnabled = false;

  constructor(options: EnvironmentSourceStoreOptions) {
    if (!options.db && !options.dbPath) {
      throw new Error("EnvironmentSourceStore requires either `db` or `dbPath`.");
    }
    this.nowMsFn = options.nowMs ?? (() => Date.now());
    if (options.db) {
      this.db = options.db;
      this.ownsDb = false;
    } else {
      const dbPath = options.dbPath!;
      if (dbPath !== ":memory:") {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
      }
      this.db = new DatabaseSync(dbPath);
      this.db.exec(
        "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;",
      );
      this.ownsDb = true;
    }
    this.initSchema();
  }

  getDatabaseHandle(): DatabaseSync {
    return this.db;
  }

  isFtsEnabled(): boolean {
    return this.ftsEnabled;
  }

  close(): void {
    if (this.ownsDb) {
      this.db.close();
    }
  }

  initSchema(): { ftsEnabled: boolean } {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS source_manifests (
        source_id TEXT PRIMARY KEY,
        source_kind TEXT NOT NULL,
        manifest_etag TEXT NOT NULL,
        compartment TEXT NOT NULL,
        manifest_json TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_source_manifests_compartment
        ON source_manifests(compartment);

      CREATE TABLE IF NOT EXISTS exploration_cursors (
        source_id TEXT NOT NULL,
        collection_id TEXT NOT NULL,
        sync_mode TEXT NOT NULL,
        cursor_token TEXT,
        last_record_tie_breaker_id TEXT,
        status TEXT NOT NULL,
        processed_count INTEGER NOT NULL DEFAULT 0,
        oldest_backfill_watermark TEXT,
        last_probed_at_iso TEXT NOT NULL,
        last_synced_at_iso TEXT,
        consecutive_errors INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (source_id, collection_id)
      );
      CREATE INDEX IF NOT EXISTS idx_exploration_cursors_status
        ON exploration_cursors(status);

      CREATE TABLE IF NOT EXISTS source_episodes (
        episode_key TEXT PRIMARY KEY,
        source_id TEXT NOT NULL,
        collection_id TEXT NOT NULL,
        record_id TEXT NOT NULL,
        compartment TEXT NOT NULL,
        origin_channel TEXT NOT NULL,
        author_kind TEXT NOT NULL,
        event_timestamp_ms INTEGER NOT NULL,
        source_content_hash TEXT NOT NULL,
        inline_text TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        blob_refs_json TEXT NOT NULL,
        deleted_at_ms INTEGER,
        ingested_at_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_source_episodes_scope
        ON source_episodes(compartment, deleted_at_ms, event_timestamp_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_source_episodes_source_col
        ON source_episodes(source_id, collection_id, deleted_at_ms, event_timestamp_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_source_episodes_record
        ON source_episodes(source_id, collection_id, record_id);
    `);

    try {
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS source_episodes_fts USING fts5(
          search_tokens,
          content='',
          tokenize='unicode61'
        );
      `);
      this.ftsEnabled = true;
    } catch {
      this.ftsEnabled = false;
    }
    return { ftsEnabled: this.ftsEnabled };
  }

  upsertManifest(manifest: SourceManifest, nowMs?: number): void {
    const existing = this.getManifest(manifest.sourceId);
    if (existing) {
      assertColdIndexCompartmentFlowAllowed(existing.rbac.compartment, manifest.rbac.compartment);
    }
    const ts = Math.trunc(nowMs ?? this.nowMsFn());
    this.db
      .prepare(
        `INSERT INTO source_manifests
          (source_id, source_kind, manifest_etag, compartment, manifest_json, updated_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_id) DO UPDATE SET
           source_kind = excluded.source_kind,
           manifest_etag = excluded.manifest_etag,
           compartment = excluded.compartment,
           manifest_json = excluded.manifest_json,
           updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        manifest.sourceId,
        manifest.sourceKind,
        manifest.manifestEtag,
        manifest.rbac.compartment,
        JSON.stringify(manifest),
        ts,
      );
  }

  getManifest(sourceId: string): SourceManifest | null {
    const row = this.db
      .prepare("SELECT manifest_json FROM source_manifests WHERE source_id = ?")
      .get(sourceId) as { manifest_json?: string } | undefined;
    if (!row?.manifest_json) return null;
    return JSON.parse(row.manifest_json) as SourceManifest;
  }

  listManifests(filter?: {
    allowedCompartments?: readonly SourceCompartment[];
    sourceKind?: SourceKind;
  }): SourceManifest[] {
    if (filter?.allowedCompartments && filter.allowedCompartments.length === 0) {
      return [];
    }
    const clauses: string[] = [];
    const args: Array<string> = [];
    if (filter?.allowedCompartments && filter.allowedCompartments.length > 0) {
      const unique = Array.from(new Set(filter.allowedCompartments));
      clauses.push(`compartment IN (${unique.map(() => "?").join(", ")})`);
      args.push(...unique);
    }
    if (filter?.sourceKind) {
      clauses.push("source_kind = ?");
      args.push(filter.sourceKind);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(`SELECT manifest_json FROM source_manifests ${whereSql} ORDER BY source_id ASC`)
      .all(...args) as Array<{ manifest_json: string }>;
    return rows.map((r) => JSON.parse(r.manifest_json) as SourceManifest);
  }

  getCursor(sourceId: string, collectionId: string): ExplorationCursor | null {
    const row = this.db
      .prepare(
        `SELECT * FROM exploration_cursors WHERE source_id = ? AND collection_id = ?`,
      )
      .get(sourceId, collectionId) as RawCursorRow | undefined;
    return row ? mapCursorRow(row) : null;
  }

  listCursors(sourceId?: string): ExplorationCursor[] {
    const rows = (
      sourceId
        ? this.db
            .prepare(
              `SELECT * FROM exploration_cursors WHERE source_id = ?
               ORDER BY source_id ASC, collection_id ASC`,
            )
            .all(sourceId)
        : this.db
            .prepare(
              `SELECT * FROM exploration_cursors ORDER BY source_id ASC, collection_id ASC`,
            )
            .all()
    ) as unknown as RawCursorRow[];
    return rows.map(mapCursorRow);
  }

  markCursorResetRequired(
    sourceId: string,
    collectionId: string,
    nowIso?: string,
  ): ExplorationCursor {
    const iso = nowIso ?? new Date(this.nowMsFn()).toISOString();
    const existing = this.getCursor(sourceId, collectionId);
    const syncMode = existing?.syncMode ?? "delta_token";
    this.db
      .prepare(
        `INSERT INTO exploration_cursors
          (source_id, collection_id, sync_mode, cursor_token, last_record_tie_breaker_id,
           status, processed_count, oldest_backfill_watermark, last_probed_at_iso,
           last_synced_at_iso, consecutive_errors)
         VALUES (?, ?, ?, NULL, NULL, 'reset_required_410', ?, ?, ?, ?, ?)
         ON CONFLICT(source_id, collection_id) DO UPDATE SET
           cursor_token = NULL,
           last_record_tie_breaker_id = NULL,
           status = 'reset_required_410',
           last_probed_at_iso = excluded.last_probed_at_iso,
           consecutive_errors = exploration_cursors.consecutive_errors + 1`,
      )
      .run(
        sourceId,
        collectionId,
        syncMode,
        existing?.processedCount ?? 0,
        existing?.oldestBackfillWatermark ?? null,
        iso,
        existing?.lastSyncedAtIso ?? null,
        (existing?.consecutiveErrors ?? 0) + 1,
      );
    return this.getCursor(sourceId, collectionId)!;
  }

  touchManifestProbed(manifest: SourceManifest, nowIso?: string): void {
    const iso = nowIso ?? new Date(this.nowMsFn()).toISOString();
    const ts = Date.parse(iso) || this.nowMsFn();
    const stmt = this.db.prepare(
      `INSERT INTO exploration_cursors
        (source_id, collection_id, sync_mode, cursor_token, last_record_tie_breaker_id,
         status, processed_count, oldest_backfill_watermark, last_probed_at_iso,
         last_synced_at_iso, consecutive_errors)
       VALUES (?, ?, ?, NULL, NULL, 'idle', 0, NULL, ?, NULL, 0)
       ON CONFLICT(source_id, collection_id) DO UPDATE SET
         last_probed_at_iso = excluded.last_probed_at_iso`,
    );
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("UPDATE source_manifests SET updated_at_ms = ? WHERE source_id = ?")
        .run(Math.trunc(ts), manifest.sourceId);
      for (const col of manifest.collections) {
        stmt.run(manifest.sourceId, col.collectionId, col.syncMode, iso);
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

  recordCursorError(
    sourceId: string,
    collectionId: string,
    syncMode: SyncMode,
    nowIso?: string,
  ): ExplorationCursor {
    const iso = nowIso ?? new Date(this.nowMsFn()).toISOString();
    this.db
      .prepare(
        `INSERT INTO exploration_cursors
          (source_id, collection_id, sync_mode, cursor_token, last_record_tie_breaker_id,
           status, processed_count, oldest_backfill_watermark, last_probed_at_iso,
           last_synced_at_iso, consecutive_errors)
         VALUES (?, ?, ?, NULL, NULL, 'error', 0, NULL, ?, NULL, 1)
         ON CONFLICT(source_id, collection_id) DO UPDATE SET
           status = 'error',
           last_probed_at_iso = excluded.last_probed_at_iso,
           consecutive_errors = exploration_cursors.consecutive_errors + 1`,
      )
      .run(sourceId, collectionId, syncMode, iso);
    return this.getCursor(sourceId, collectionId)!;
  }

  private validateBatchCompartmentBoundary(input: IngestChangeBatchInput): void {
    if (input.sourceCompartment) {
      assertColdIndexCompartmentFlowAllowed(input.sourceCompartment, input.compartment);
    }
    const manifest = this.getManifest(input.sourceId);
    if (manifest) {
      assertColdIndexCompartmentFlowAllowed(manifest.rbac.compartment, input.compartment);
    }
    const checkOriginChannel = (ch: string | undefined) => {
      if (!ch) return;
      const lower = ch.trim().toLowerCase();
      if (lower === "dev_ops" || lower.startsWith("dev_ops:") || lower.startsWith("dev_ops/")) {
        assertColdIndexCompartmentFlowAllowed("dev_ops", input.compartment);
      }
    };
    checkOriginChannel(input.originChannel);
    for (const item of input.items) {
      checkOriginChannel(item.originChannel);
      const meta = item.metadata;
      if (!meta) continue;
      for (const k of ["sourceCompartment", "taintCompartment", "compartment"] as const) {
        const v = meta[k];
        if (typeof v === "string" && v) {
          assertColdIndexCompartmentFlowAllowed(v as SourceCompartment, input.compartment);
        }
      }
    }
  }

  private deleteFtsEntry(rowid: number | bigint, inlineText: string, metadataJson: string): void {
    if (!this.ftsEnabled) return;
    const oldTokens = buildEpisodeSearchTokens(inlineText, metadataJson);
    if (!oldTokens) return;
    this.db
      .prepare(
        `INSERT INTO source_episodes_fts (source_episodes_fts, rowid, search_tokens)
         VALUES ('delete', ?, ?)`,
      )
      .run(rowid, oldTokens);
  }

  private insertFtsEntry(rowid: number | bigint, inlineText: string, metadataJson: string): void {
    if (!this.ftsEnabled) return;
    const newTokens = buildEpisodeSearchTokens(inlineText, metadataJson);
    if (!newTokens) return;
    this.db
      .prepare("INSERT INTO source_episodes_fts (rowid, search_tokens) VALUES (?, ?)")
      .run(rowid, newTokens);
  }

  ingestChangeBatchAtomic(input: IngestChangeBatchInput): IngestChangeBatchResult {
    this.validateBatchCompartmentBoundary(input);

    const nowMs = Math.trunc(this.nowMsFn());
    const nowIso = input.nowIso ?? new Date(nowMs).toISOString();
    const maxHamming = input.perceptualDedupMaxHamming ?? 5;
    const defaultOrigin = input.originChannel ?? input.sourceId;

    const selectExistingStmt = this.db.prepare(
      `SELECT rowid, source_content_hash, inline_text, metadata_json, deleted_at_ms
       FROM source_episodes WHERE episode_key = ?`,
    );
    const insertEpisodeStmt = this.db.prepare(
      `INSERT INTO source_episodes
        (episode_key, source_id, collection_id, record_id, compartment, origin_channel,
         author_kind, event_timestamp_ms, source_content_hash, inline_text,
         metadata_json, blob_refs_json, deleted_at_ms, ingested_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updateEpisodeStmt = this.db.prepare(
      `UPDATE source_episodes
       SET compartment = ?, origin_channel = ?, author_kind = ?, event_timestamp_ms = ?,
           source_content_hash = ?, inline_text = ?, metadata_json = ?, blob_refs_json = ?,
           deleted_at_ms = NULL, ingested_at_ms = ?
       WHERE episode_key = ?`,
    );
    const markDeletedStmt = this.db.prepare(
      `UPDATE source_episodes SET deleted_at_ms = ?, ingested_at_ms = ? WHERE episode_key = ?`,
    );

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedUnchangedCount = 0;
    let deletedCount = 0;
    let strippedBase64Count = 0;
    let collapsedNearDupBlobCount = 0;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const item of input.items) {
        const episodeKey = `${input.sourceId}::${input.collectionId}::${item.recordId}`;
        const existing = selectExistingStmt.get(episodeKey) as
          | {
              rowid: number;
              source_content_hash: string;
              inline_text: string;
              metadata_json: string;
              deleted_at_ms: number | null;
            }
          | undefined;

        if (item.op === "delete") {
          if (existing && existing.deleted_at_ms === null) {
            this.deleteFtsEntry(existing.rowid, existing.inline_text, existing.metadata_json);
            markDeletedStmt.run(nowMs, nowMs, episodeKey);
            deletedCount += 1;
          } else if (!existing) {
            insertEpisodeStmt.run(
              episodeKey,
              input.sourceId,
              input.collectionId,
              item.recordId,
              input.compartment,
              item.originChannel ?? defaultOrigin,
              item.authorKind,
              Math.trunc(item.eventTimestampMs),
              item.sourceContentHash || "",
              "",
              "{}",
              "[]",
              nowMs,
              nowMs,
            );
            deletedCount += 1;
          } else {
            skippedUnchangedCount += 1;
          }
          continue;
        }

        const stripped = stripInlineBase64ToBlobRefs(item.inlineText ?? "", item.blobRefs);
        strippedBase64Count += stripped.strippedCount;
        const collectedBlobs = [...stripped.blobRefs];
        const cleanedMeta = (scrubMetadataValue(item.metadata ?? {}, collectedBlobs) ??
          {}) as Record<string, unknown>;
        const dedupedBlobs = deduplicateBlobRefsByPerceptualHash(collectedBlobs, maxHamming);
        collapsedNearDupBlobCount += dedupedBlobs.collapsed.length;

        const cleanedText = stripped.text;
        const contentHash = item.sourceContentHash || sha256Hex(cleanedText);
        const metadataJson = JSON.stringify(cleanedMeta);
        const blobRefsJson = JSON.stringify(dedupedBlobs.kept);
        const originChannel = item.originChannel ?? defaultOrigin;

        if (
          existing &&
          existing.deleted_at_ms === null &&
          existing.source_content_hash === contentHash
        ) {
          skippedUnchangedCount += 1;
          continue;
        }

        if (existing) {
          if (existing.deleted_at_ms === null) {
            this.deleteFtsEntry(existing.rowid, existing.inline_text, existing.metadata_json);
          }
          updateEpisodeStmt.run(
            input.compartment,
            originChannel,
            item.authorKind,
            Math.trunc(item.eventTimestampMs),
            contentHash,
            cleanedText,
            metadataJson,
            blobRefsJson,
            nowMs,
            episodeKey,
          );
          this.insertFtsEntry(existing.rowid, cleanedText, metadataJson);
          updatedCount += 1;
        } else {
          const res = insertEpisodeStmt.run(
            episodeKey,
            input.sourceId,
            input.collectionId,
            item.recordId,
            input.compartment,
            originChannel,
            item.authorKind,
            Math.trunc(item.eventTimestampMs),
            contentHash,
            cleanedText,
            metadataJson,
            blobRefsJson,
            null,
            nowMs,
          );
          this.insertFtsEntry(res.lastInsertRowid, cleanedText, metadataJson);
          insertedCount += 1;
        }
      }

      input.beforeCursorCommitHook?.();

      const prevCursor = this.getCursor(input.sourceId, input.collectionId);
      const nextProcessed =
        (prevCursor?.processedCount ?? 0) + insertedCount + updatedCount + deletedCount;
      const nextStatus: CursorStatus = input.hasMore ? "backfilling" : "caught_up";
      const nextOldestWatermark =
        input.oldestBackfillWatermark ?? prevCursor?.oldestBackfillWatermark ?? null;
      const nextTieBreaker =
        input.lastRecordTieBreakerId ?? prevCursor?.lastRecordTieBreakerId ?? null;

      this.db
        .prepare(
          `INSERT INTO exploration_cursors
            (source_id, collection_id, sync_mode, cursor_token, last_record_tie_breaker_id,
             status, processed_count, oldest_backfill_watermark, last_probed_at_iso,
             last_synced_at_iso, consecutive_errors)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
           ON CONFLICT(source_id, collection_id) DO UPDATE SET
             sync_mode = excluded.sync_mode,
             cursor_token = excluded.cursor_token,
             last_record_tie_breaker_id = excluded.last_record_tie_breaker_id,
             status = excluded.status,
             processed_count = excluded.processed_count,
             oldest_backfill_watermark = excluded.oldest_backfill_watermark,
             last_probed_at_iso = excluded.last_probed_at_iso,
             last_synced_at_iso = excluded.last_synced_at_iso,
             consecutive_errors = 0`,
        )
        .run(
          input.sourceId,
          input.collectionId,
          input.syncMode,
          input.nextCursor,
          nextTieBreaker,
          nextStatus,
          nextProcessed,
          nextOldestWatermark,
          nowIso,
          nowIso,
        );

      this.db.exec("COMMIT");
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    }

    const cursor = this.getCursor(input.sourceId, input.collectionId)!;
    return {
      sourceId: input.sourceId,
      collectionId: input.collectionId,
      insertedCount,
      updatedCount,
      skippedUnchangedCount,
      deletedCount,
      strippedBase64Count,
      collapsedNearDupBlobCount,
      cursor,
    };
  }

  listActiveRecordIds(sourceId: string, collectionId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT record_id FROM source_episodes
         WHERE source_id = ? AND collection_id = ? AND deleted_at_ms IS NULL
         ORDER BY record_id ASC`,
      )
      .all(sourceId, collectionId) as Array<{ record_id: string }>;
    return rows.map((r) => r.record_id);
  }

  searchColdIndex(query: string, options: SearchColdIndexOptions): ColdIndexSearchHit[] {
    const compartments = Array.from(new Set(options.allowedCompartments));
    if (compartments.length === 0) return [];

    const limit = Math.max(1, Math.min(200, options.limit ?? 20));
    const snippetMaxChars = Math.max(40, options.snippetMaxChars ?? 280);
    const terms = extractColdIndexQueryTerms(query);

    const filterClauses: string[] = [
      "e.deleted_at_ms IS NULL",
      `e.compartment IN (${compartments.map(() => "?").join(", ")})`,
    ];
    const filterArgs: Array<string | number> = [...compartments];
    if (options.sourceId) {
      filterClauses.push("e.source_id = ?");
      filterArgs.push(options.sourceId);
    }
    if (options.collectionId) {
      filterClauses.push("e.collection_id = ?");
      filterArgs.push(options.collectionId);
    }
    if (options.authorKind) {
      filterClauses.push("e.author_kind = ?");
      filterArgs.push(options.authorKind);
    }
    const whereFilters = filterClauses.join(" AND ");

    if (terms.length === 0) {
      const rows = this.db
        .prepare(
          `SELECT e.* FROM source_episodes e
           WHERE ${whereFilters}
           ORDER BY e.event_timestamp_ms DESC
           LIMIT ?`,
        )
        .all(...filterArgs, limit) as unknown as RawEpisodeRow[];
      return rows.map((r) => this.mapEpisodeRowToHit(r, [], 1, snippetMaxChars));
    }

    const byKey = new Map<string, { row: RawEpisodeRow; score: number }>();
    const { ftsExpr, needsLikeFallback } = buildColdIndexFtsMatchExpr(terms);

    if (this.ftsEnabled && ftsExpr) {
      try {
        const ftsRows = this.db
          .prepare(
            `SELECT e.*, bm25(source_episodes_fts) AS bm25_rank
             FROM source_episodes_fts f
             JOIN source_episodes e ON e.rowid = f.rowid
             WHERE source_episodes_fts MATCH ?
               AND ${whereFilters}
             ORDER BY bm25(source_episodes_fts) ASC, e.event_timestamp_ms DESC
             LIMIT ?`,
          )
          .all(ftsExpr, ...filterArgs, Math.max(limit * 4, 80)) as unknown as RawEpisodeRow[];
        for (const row of ftsRows) {
          const rank = typeof row.bm25_rank === "number" ? row.bm25_rank : 0;
          const score = 1 + Math.max(0, -rank);
          byKey.set(row.episode_key, { row, score });
        }
      } catch {
        // Fall through to LIKE fallback
      }
    }

    if (!this.ftsEnabled || needsLikeFallback || byKey.size === 0) {
      const searchTokens = new Set<string>(terms);
      for (const t of terms) {
        const cjkRuns = t.match(/[\u4e00-\u9fff]{4,}/g);
        if (cjkRuns) {
          for (const run of cjkRuns) {
            for (let i = 0; i < run.length - 1; i += 1) {
              searchTokens.add(run.slice(i, i + 2));
            }
          }
        }
      }
      const fallbackTerms = Array.from(searchTokens);
      const likeParts = fallbackTerms.map(
        () => "(lower(e.inline_text) LIKE ? OR lower(e.metadata_json) LIKE ?)",
      );
      const likeArgs: string[] = [];
      for (const t of fallbackTerms) {
        const pat = `%${t.toLowerCase()}%`;
        likeArgs.push(pat, pat);
      }
      const fallbackRows = this.db
        .prepare(
          `SELECT e.* FROM source_episodes e
           WHERE ${whereFilters} AND (${likeParts.join(" OR ")})
           ORDER BY e.event_timestamp_ms DESC
           LIMIT ?`,
        )
        .all(...filterArgs, ...likeArgs, Math.max(limit * 4, 80)) as unknown as RawEpisodeRow[];
      for (const row of fallbackRows) {
        if (byKey.has(row.episode_key)) continue;
        const hay = `${row.inline_text}\n${row.metadata_json}`.toLowerCase();
        let score = 0;
        for (const t of terms) {
          if (hay.includes(t.toLowerCase())) {
            score += 1.2;
          } else {
            const cjkRuns = t.match(/[\u4e00-\u9fff]{4,}/g);
            if (cjkRuns) {
              let bgHits = 0;
              for (const run of cjkRuns) {
                for (let i = 0; i < run.length - 1; i += 1) {
                  if (hay.includes(run.slice(i, i + 2))) bgHits += 1;
                }
              }
              if (bgHits >= 2) score += bgHits * 0.45;
            }
          }
        }
        if (score > 0) {
          byKey.set(row.episode_key, { row, score });
        }
      }
    }

    return Array.from(byKey.values())
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.row.event_timestamp_ms - a.row.event_timestamp_ms ||
          a.row.episode_key.localeCompare(b.row.episode_key),
      )
      .slice(0, limit)
      .map(({ row, score }) => this.mapEpisodeRowToHit(row, terms, score, snippetMaxChars));
  }

  private mapEpisodeRowToHit(
    row: RawEpisodeRow,
    terms: readonly string[],
    score: number,
    snippetMaxChars: number,
  ): ColdIndexSearchHit {
    let blobRefs: BlobRef[] = [];
    let metadata: Record<string, unknown> = {};
    try {
      blobRefs = JSON.parse(row.blob_refs_json) as BlobRef[];
    } catch {
      blobRefs = [];
    }
    try {
      metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
    } catch {
      metadata = {};
    }
    return {
      episodeKey: row.episode_key,
      sourceId: row.source_id,
      collectionId: row.collection_id,
      recordId: row.record_id,
      compartment: row.compartment,
      originChannel: row.origin_channel,
      authorKind: row.author_kind,
      eventTimestampMs: row.event_timestamp_ms,
      sourceContentHash: row.source_content_hash,
      snippet: clipMatchSnippet(row.inline_text, terms, snippetMaxChars),
      inlineText: row.inline_text,
      blobRefs,
      metadata,
      score,
    };
  }

  getEnvironmentSummary(allowedCompartments?: readonly SourceCompartment[]): EnvironmentSummary {
    const manifests = this.listManifests(
      allowedCompartments ? { allowedCompartments } : undefined,
    );
    const countStmt = this.db.prepare(
      `SELECT COUNT(*) AS cnt FROM source_episodes WHERE source_id = ? AND deleted_at_ms IS NULL`,
    );

    const statusPriority: Record<CursorStatus | "unprobed", number> = {
      error: 5,
      reset_required_410: 4,
      backfilling: 3,
      caught_up: 2,
      idle: 1,
      unprobed: 0,
    };

    const sources: EnvironmentSourceSummaryItem[] = [];
    let totalCollections = 0;
    let totalUnreadDelta = 0;
    let totalIndexedEpisodes = 0;

    for (const manifest of manifests) {
      const cursors = this.listCursors(manifest.sourceId);
      const cursorByCol = new Map(cursors.map((c) => [c.collectionId, c]));
      const epCountRow = countStmt.get(manifest.sourceId) as { cnt?: number } | undefined;
      const indexedEpisodeCount = Number(epCountRow?.cnt ?? 0);

      let sourceUnread = 0;
      let aggStatus: CursorStatus | "unprobed" = "unprobed";
      let lastProbedAtIso: string | null = null;
      let lastSyncedAtIso: string | null = null;

      const collections = manifest.collections.map((col) => {
        const cur = cursorByCol.get(col.collectionId);
        const colStatus: CursorStatus | "unprobed" = cur?.status ?? "unprobed";
        if (statusPriority[colStatus] > statusPriority[aggStatus]) {
          aggStatus = colStatus;
        }
        if (cur?.lastProbedAtIso && (!lastProbedAtIso || cur.lastProbedAtIso > lastProbedAtIso)) {
          lastProbedAtIso = cur.lastProbedAtIso;
        }
        if (cur?.lastSyncedAtIso && (!lastSyncedAtIso || cur.lastSyncedAtIso > lastSyncedAtIso)) {
          lastSyncedAtIso = cur.lastSyncedAtIso;
        }
        const effectiveUnread =
          cur?.status === "caught_up" && cur.cursorToken && cur.cursorToken === col.highWatermark
            ? 0
            : Math.max(0, col.approxUnreadCount);
        sourceUnread += effectiveUnread;
        return {
          collectionId: col.collectionId,
          title: col.title,
          approxUnreadCount: effectiveUnread,
          highWatermark: col.highWatermark,
          cursorToken: cur?.cursorToken ?? null,
          status: colStatus,
          processedCount: cur?.processedCount ?? 0,
        };
      });

      totalCollections += collections.length;
      totalUnreadDelta += sourceUnread;
      totalIndexedEpisodes += indexedEpisodeCount;
      sources.push({
        sourceId: manifest.sourceId,
        sourceKind: manifest.sourceKind,
        compartment: manifest.rbac.compartment,
        manifestEtag: manifest.manifestEtag,
        collectionCount: collections.length,
        unreadCount: sourceUnread,
        indexedEpisodeCount,
        status: aggStatus,
        lastProbedAtIso,
        lastSyncedAtIso,
        collections,
      });
    }

    return {
      connectedSources: sources.length,
      totalCollections,
      totalUnreadDelta,
      totalIndexedEpisodes,
      sources,
    };
  }
}

export interface FirstPartyWebSourceAdapterOptions {
  sourceId: string;
  baseUrl: string;
  compartment: SourceCompartment;
  authHeaderName?: "X-Sugent-Capability" | "X-Sugent-Duo-Token" | string;
  authToken?: string;
  getAuthHeader?: () => Promise<Record<string, string>> | Record<string, string>;
  fetchImpl?: typeof fetch;
  defaultPageLimit?: number;
}

export class FirstPartyWebSourceAdapter implements SourceAdapter {
  readonly sourceId: string;
  readonly sourceKind = "first_party_web" as const;
  readonly compartment: SourceCompartment;
  private readonly baseUrl: string;
  private readonly authHeaderName: string;
  private readonly authToken?: string;
  private readonly getAuthHeader?: () => Promise<Record<string, string>> | Record<string, string>;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultPageLimit: number;

  constructor(options: FirstPartyWebSourceAdapterOptions) {
    this.sourceId = options.sourceId;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.compartment = options.compartment;
    this.authHeaderName = options.authHeaderName ?? "X-Sugent-Capability";
    this.authToken = options.authToken;
    this.getAuthHeader = options.getAuthHeader;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.defaultPageLimit = Math.max(1, options.defaultPageLimit ?? 50);
  }

  private async buildHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
    const headers: Record<string, string> = { Accept: "application/json", ...(extra ?? {}) };
    if (this.getAuthHeader) {
      Object.assign(headers, await this.getAuthHeader());
    } else if (this.authToken) {
      headers[this.authHeaderName] = this.authToken;
    }
    return headers;
  }

  async probeManifest(params: {
    store: EnvironmentSourceStore;
    signal?: AbortSignal;
    nowIso?: string;
  }): Promise<ProbeManifestResult> {
    const cached = params.store.getManifest(this.sourceId);
    const extra: Record<string, string> = {};
    if (cached?.manifestEtag) {
      extra["If-None-Match"] = cached.manifestEtag;
    }
    const headers = await this.buildHeaders(extra);
    const res = await this.fetchImpl(`${this.baseUrl}/api/agent/v1/manifest`, {
      method: "GET",
      headers,
      signal: params.signal,
    });
    const nowIso = params.nowIso ?? new Date().toISOString();

    if (res.status === 304) {
      if (!cached) {
        throw new Error(`Received 304 Not Modified for ${this.sourceId} with no cached manifest.`);
      }
      params.store.touchManifestProbed(cached, nowIso);
      const etag = res.headers.get("etag") ?? cached.manifestEtag;
      return {
        status: 304,
        notModified: true,
        manifest: cached,
        etag,
        bytesRead: 0,
        llmTokensUsed: 0,
      };
    }

    if (!res.ok) {
      throw new Error(`Manifest probe failed for ${this.sourceId}: HTTP ${res.status}`);
    }

    const rawText = await res.text();
    const bytesRead = Buffer.byteLength(rawText, "utf8");
    const parsed = JSON.parse(rawText) as SourceManifest;
    const headerEtag = res.headers.get("etag");
    const manifest: SourceManifest = {
      ...parsed,
      sourceId: parsed.sourceId || this.sourceId,
      manifestEtag: parsed.manifestEtag || headerEtag || sha256Hex(rawText),
    };
    assertColdIndexCompartmentFlowAllowed(manifest.rbac.compartment, this.compartment);
    params.store.upsertManifest(manifest, Date.parse(nowIso) || undefined);
    params.store.touchManifestProbed(manifest, nowIso);
    return {
      status: 200,
      notModified: false,
      manifest,
      etag: manifest.manifestEtag,
      bytesRead,
      llmTokensUsed: 0,
    };
  }

  async pullNextPage(params: {
    store: EnvironmentSourceStore;
    collectionId: string;
    limit?: number;
    signal?: AbortSignal;
    nowIso?: string;
  }): Promise<PullNextPageResult> {
    const { store, collectionId, signal } = params;
    const nowIso = params.nowIso ?? new Date().toISOString();
    const existingCursor = store.getCursor(this.sourceId, collectionId);
    const limit = Math.max(1, params.limit ?? this.defaultPageLimit);
    const qs = new URLSearchParams({ collection: collectionId, limit: String(limit) });
    if (existingCursor?.cursorToken) {
      qs.set("cursor", existingCursor.cursorToken);
    }

    const headers = await this.buildHeaders();
    const res = await this.fetchImpl(`${this.baseUrl}/api/agent/v1/changes?${qs.toString()}`, {
      method: "GET",
      headers,
      signal,
    });

    if (res.status === 410) {
      const resetCursor = store.markCursorResetRequired(this.sourceId, collectionId, nowIso);
      return {
        status: 410,
        resetRequired: true,
        collectionId,
        ingestedCount: 0,
        insertedCount: 0,
        updatedCount: 0,
        skippedUnchangedCount: 0,
        deletedCount: 0,
        nextCursor: null,
        hasMore: false,
        cursor: resetCursor,
      };
    }

    const manifest = store.getManifest(this.sourceId);
    const colDesc = manifest?.collections.find((c) => c.collectionId === collectionId);
    const defaultSyncMode: SyncMode = colDesc?.syncMode ?? existingCursor?.syncMode ?? "delta_token";

    if (!res.ok) {
      store.recordCursorError(this.sourceId, collectionId, defaultSyncMode, nowIso);
      throw new Error(
        `Changes pull failed for ${this.sourceId}/${collectionId}: HTTP ${res.status}`,
      );
    }

    const page = (await res.json()) as ChangesPageResponse;
    const ingested = store.ingestChangeBatchAtomic({
      sourceId: this.sourceId,
      collectionId,
      compartment: manifest?.rbac.compartment ?? this.compartment,
      sourceCompartment: this.compartment,
      syncMode: page.syncMode ?? defaultSyncMode,
      originChannel: this.sourceId,
      items: page.items ?? [],
      nextCursor: page.nextCursor ?? null,
      lastRecordTieBreakerId: page.lastRecordTieBreakerId,
      oldestBackfillWatermark: page.oldestBackfillWatermark,
      hasMore: Boolean(page.hasMore),
      nowIso,
    });

    return {
      status: 200,
      resetRequired: false,
      collectionId,
      ingestedCount:
        ingested.insertedCount + ingested.updatedCount + ingested.deletedCount,
      insertedCount: ingested.insertedCount,
      updatedCount: ingested.updatedCount,
      skippedUnchangedCount: ingested.skippedUnchangedCount,
      deletedCount: ingested.deletedCount,
      nextCursor: ingested.cursor.cursorToken,
      hasMore: Boolean(page.hasMore),
      cursor: ingested.cursor,
    };
  }

  async writeDerivedBack(params: {
    collectionId: string;
    recordId: string;
    patch: DerivedWriteBackPatch;
    signal?: AbortSignal;
  }): Promise<WriteDerivedBackResult> {
    const { sanitized, strippedHumanFields } = sanitizeDerivedWriteBackPatch(params.patch);
    const headers = await this.buildHeaders({ "Content-Type": "application/json" });
    const colSeg = encodeURIComponent(params.collectionId);
    const recSeg = encodeURIComponent(params.recordId);
    const url = `${this.baseUrl}/api/agent/v1/collections/${colSeg}/records/${recSeg}/derived`;
    const res = await this.fetchImpl(url, {
      method: "PATCH",
      headers,
      body: JSON.stringify(sanitized),
      signal: params.signal,
    });

    let responseBody: unknown;
    try {
      const text = await res.text();
      responseBody = text ? JSON.parse(text) : undefined;
    } catch {
      responseBody = undefined;
    }
    const bodyObj = responseBody as Record<string, unknown> | undefined;
    const errorCode = !res.ok
      ? String(bodyObj?.errorCode ?? bodyObj?.error ?? `HTTP_${res.status}`)
      : undefined;
    return {
      ok: res.ok,
      status: res.status,
      ...(errorCode ? { errorCode } : {}),
      ...(strippedHumanFields.length > 0 ? { strippedHumanFields } : {}),
      ...(responseBody !== undefined ? { responseBody } : {}),
    };
  }
}

export interface LocalGitFleetSourceAdapterOptions {
  sourceId?: string;
  repoPath: string;
  compartment?: SourceCompartment;
  delegatorSub?: `owner:${string}`;
  maxCommitsPerPage?: number;
  maxDocBytes?: number;
  docsSubdir?: string;
}

interface ScannedWorkspaceDoc {
  relPath: string;
  content: string;
  sha256: string;
  mtimeMs: number;
  byteSize: number;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error("Operation aborted");
    err.name = "AbortError";
    throw err;
  }
}

function readBoundedUtf8(filePath: string, maxBytes: number): { text: string; byteSize: number } {
  const st = fs.statSync(filePath);
  const toRead = Math.min(st.size, maxBytes);
  const buf = Buffer.allocUnsafe(toRead);
  const fd = fs.openSync(filePath, "r");
  try {
    const n = toRead > 0 ? fs.readSync(fd, buf, 0, toRead, 0) : 0;
    const raw = buf.subarray(0, n).toString("utf8");
    const text =
      st.size > maxBytes ? `${raw}\n...[truncated ${st.size - maxBytes} bytes]` : raw;
    return { text, byteSize: st.size };
  } finally {
    fs.closeSync(fd);
  }
}

export class LocalGitFleetSourceAdapter implements SourceAdapter {
  readonly sourceId: string;
  readonly sourceKind = "git_repo" as const;
  readonly compartment: SourceCompartment;
  private readonly repoPath: string;
  private readonly delegatorSub: `owner:${string}`;
  private readonly maxCommitsPerPage: number;
  private readonly maxDocBytes: number;
  private readonly docsSubdir: string;

  constructor(options: LocalGitFleetSourceAdapterOptions) {
    this.repoPath = path.resolve(options.repoPath);
    this.sourceId = options.sourceId ?? `git:${path.basename(this.repoPath)}`;
    this.compartment = options.compartment ?? "domain_work";
    this.delegatorSub = options.delegatorSub ?? "owner:M";
    this.maxCommitsPerPage = Math.max(1, options.maxCommitsPerPage ?? 50);
    this.maxDocBytes = Math.max(1024, options.maxDocBytes ?? 16_384);
    this.docsSubdir = options.docsSubdir ?? "docs";
  }

  private runGit(args: readonly string[]): string {
    return execFileSync("git", args, {
      cwd: this.repoPath,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    });
  }

  private getHeadSha(): string | null {
    try {
      const sha = this.runGit(["rev-parse", "HEAD"]).trim();
      return sha || null;
    } catch {
      return null;
    }
  }

  private commitExists(sha: string): boolean {
    try {
      this.runGit(["cat-file", "-e", `${sha}^{commit}`]);
      return true;
    } catch {
      return false;
    }
  }

  private countCommitsSince(cursorSha: string | null): { total: number; unread: number } {
    const head = this.getHeadSha();
    if (!head) return { total: 0, unread: 0 };
    const total = Number.parseInt(this.runGit(["rev-list", "--count", "HEAD"]).trim(), 10) || 0;
    if (!cursorSha) return { total, unread: total };
    if (!this.commitExists(cursorSha)) return { total, unread: total };
    const unread =
      Number.parseInt(this.runGit(["rev-list", "--count", `${cursorSha}..HEAD`]).trim(), 10) || 0;
    return { total, unread };
  }

  private scanWorkspaceDocs(): { docs: ScannedWorkspaceDoc[]; digest: string } {
    const relPaths: string[] = [];
    for (const rootFile of ["STATUS.md", "TASKS.md"]) {
      const full = path.join(this.repoPath, rootFile);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        relPaths.push(rootFile);
      }
    }
    const docsRoot = path.join(this.repoPath, this.docsSubdir);
    const walk = (dir: string, depth: number) => {
      if (depth > 5 || !fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(abs, depth + 1);
        } else if (entry.isFile() && /\.(?:md|markdown|txt)$/i.test(entry.name)) {
          relPaths.push(path.relative(this.repoPath, abs).split(path.sep).join("/"));
        }
      }
    };
    walk(docsRoot, 0);
    relPaths.sort();

    const docs: ScannedWorkspaceDoc[] = [];
    for (const relPath of relPaths) {
      const abs = path.join(this.repoPath, relPath);
      const st = fs.statSync(abs);
      const { text, byteSize } = readBoundedUtf8(abs, this.maxDocBytes);
      docs.push({ relPath, content: text, sha256: sha256Hex(text), mtimeMs: st.mtimeMs, byteSize });
    }
    const digest = sha256Hex(docs.map((d) => `${d.relPath}:${d.sha256}`).join("\n"));
    return { docs, digest };
  }

  async probeManifest(params: {
    store: EnvironmentSourceStore;
    signal?: AbortSignal;
    nowIso?: string;
  }): Promise<ProbeManifestResult> {
    throwIfAborted(params.signal);
    const nowIso = params.nowIso ?? new Date().toISOString();
    const headSha = this.getHeadSha();
    const commitCursor = params.store.getCursor(this.sourceId, "commits");
    const docCursor = params.store.getCursor(this.sourceId, "workspace_docs");
    const commitCounts = this.countCommitsSince(commitCursor?.cursorToken ?? null);
    const { docs, digest: docsDigest } = this.scanWorkspaceDocs();

    const etag = `"git-${sha256Hex(`${headSha ?? "empty"}|${docsDigest}`).slice(0, 24)}"`;
    const cached = params.store.getManifest(this.sourceId);
    if (cached && cached.manifestEtag === etag) {
      params.store.touchManifestProbed(cached, nowIso);
      return {
        status: 304,
        notModified: true,
        manifest: cached,
        etag,
        bytesRead: 0,
        llmTokensUsed: 0,
      };
    }

    const docsUnread = docCursor?.cursorToken === docsDigest ? 0 : docs.length;
    const manifest: SourceManifest = {
      schemaVersion: "1.0",
      sourceId: this.sourceId,
      sourceKind: "git_repo",
      manifestEtag: etag,
      generatedAtIso: nowIso,
      ttlMs: 30_000,
      capabilities: {
        supportsChangesCursor: true,
        supportsWebhookOrSsePush: false,
        supportsRangeBlobFetch: false,
      },
      rbac: {
        delegatorSub: this.delegatorSub,
        compartment: this.compartment,
        grantedScopes: ["git:read", "docs:read"],
        writeBack: "none",
        requiresThirdPartyPiiScrub: false,
      },
      collections: [
        {
          collectionId: "commits",
          title: `${path.basename(this.repoPath)} Git Commits`,
          modalities: ["code", "text"],
          syncMode: "incremental_watermark",
          cursorField: "commit_sha",
          highWatermark: headSha,
          approxTotalCount: commitCounts.total,
          approxUnreadCount: commitCounts.unread,
          supportsTombstones: false,
          estimatedAvgTokens: 280,
          estimatedLatencyMs: 60,
          tags: ["git", "commits", "code"],
        },
        {
          collectionId: "workspace_docs",
          title: `${path.basename(this.repoPath)} Workspace Docs`,
          modalities: ["markdown", "text"],
          syncMode: "incremental_watermark",
          cursorField: "doc_watermark",
          highWatermark: docsDigest,
          approxTotalCount: docs.length,
          approxUnreadCount: docsUnread,
          supportsTombstones: true,
          estimatedAvgTokens: 650,
          estimatedLatencyMs: 35,
          tags: ["docs", "status", "tasks", "markdown"],
        },
      ],
    };
    params.store.upsertManifest(manifest, Date.parse(nowIso) || undefined);
    params.store.touchManifestProbed(manifest, nowIso);
    return {
      status: 200,
      notModified: false,
      manifest,
      etag,
      bytesRead: Buffer.byteLength(JSON.stringify(manifest), "utf8"),
      llmTokensUsed: 0,
    };
  }

  async pullNextPage(params: {
    store: EnvironmentSourceStore;
    collectionId: string;
    limit?: number;
    signal?: AbortSignal;
    nowIso?: string;
  }): Promise<PullNextPageResult> {
    throwIfAborted(params.signal);
    const nowIso = params.nowIso ?? new Date().toISOString();
    const limit = Math.max(1, params.limit ?? this.maxCommitsPerPage);
    if (params.collectionId === "commits") {
      return this.pullCommitsPage(params.store, limit, nowIso);
    }
    if (params.collectionId === "workspace_docs") {
      return this.pullWorkspaceDocsPage(params.store, nowIso);
    }
    throw new Error(`Unknown LocalGitFleetSourceAdapter collection: ${params.collectionId}`);
  }

  private pullCommitsPage(
    store: EnvironmentSourceStore,
    limit: number,
    nowIso: string,
  ): PullNextPageResult {
    const existingCursor = store.getCursor(this.sourceId, "commits");
    const headSha = this.getHeadSha();
    if (existingCursor?.cursorToken && !this.commitExists(existingCursor.cursorToken)) {
      const resetCursor = store.markCursorResetRequired(this.sourceId, "commits", nowIso);
      return {
        status: 410,
        resetRequired: true,
        collectionId: "commits",
        ingestedCount: 0,
        insertedCount: 0,
        updatedCount: 0,
        skippedUnchangedCount: 0,
        deletedCount: 0,
        nextCursor: null,
        hasMore: false,
        cursor: resetCursor,
      };
    }

    const items: ChangeRecordItem[] = [];
    let hasMore = false;
    let nextCursor = existingCursor?.cursorToken ?? null;

    if (headSha && existingCursor?.cursorToken !== headSha) {
      const range = existingCursor?.cursorToken ? `${existingCursor.cursorToken}..HEAD` : "HEAD";
      const rawLog = this.runGit([
        "log",
        "--reverse",
        "--format=%H%x1f%ct%x1f%an%x1f%s%x1f%b%x1e",
        range,
      ]);
      const records = rawLog.split("\x1e").filter((r) => r.trim().length > 0);
      hasMore = records.length > limit;
      const slice = records.slice(0, limit);
      for (const rec of slice) {
        const [sha = "", tsSec = "0", author = "", subject = "", body = ""] = rec.split("\x1f");
        const cleanSha = sha.trim();
        if (!cleanSha) continue;
        const inlineText = [subject.trim(), body.trim()].filter(Boolean).join("\n\n");
        items.push({
          recordId: cleanSha,
          op: "upsert",
          eventTimestampMs: (Number.parseInt(tsSec, 10) || 0) * 1000,
          authorKind: "human_authored",
          sourceContentHash: sha256Hex(`${cleanSha}:${inlineText}`),
          inlineText,
          originChannel: this.sourceId,
          metadata: { commitSha: cleanSha, author: author.trim(), subject: subject.trim() },
        });
        nextCursor = cleanSha;
      }
    }

    const ingested = store.ingestChangeBatchAtomic({
      sourceId: this.sourceId,
      collectionId: "commits",
      compartment: this.compartment,
      syncMode: "incremental_watermark",
      originChannel: this.sourceId,
      items,
      nextCursor,
      lastRecordTieBreakerId: nextCursor ?? undefined,
      hasMore,
      nowIso,
    });
    return {
      status: 200,
      resetRequired: false,
      collectionId: "commits",
      ingestedCount: ingested.insertedCount + ingested.updatedCount + ingested.deletedCount,
      insertedCount: ingested.insertedCount,
      updatedCount: ingested.updatedCount,
      skippedUnchangedCount: ingested.skippedUnchangedCount,
      deletedCount: ingested.deletedCount,
      nextCursor: ingested.cursor.cursorToken,
      hasMore,
      cursor: ingested.cursor,
    };
  }

  private pullWorkspaceDocsPage(
    store: EnvironmentSourceStore,
    nowIso: string,
  ): PullNextPageResult {
    const { docs, digest } = this.scanWorkspaceDocs();
    const presentIds = new Set(docs.map((d) => d.relPath));
    const activeIds = store.listActiveRecordIds(this.sourceId, "workspace_docs");
    const items: ChangeRecordItem[] = docs.map((d) => ({
      recordId: d.relPath,
      op: "upsert",
      eventTimestampMs: Math.trunc(d.mtimeMs),
      authorKind: "human_authored",
      sourceContentHash: d.sha256,
      inlineText: d.content,
      originChannel: this.sourceId,
      metadata: { relPath: d.relPath, title: d.relPath, byteSize: d.byteSize },
    }));
    const nowMs = Date.parse(nowIso) || Date.now();
    for (const prevId of activeIds) {
      if (!presentIds.has(prevId)) {
        items.push({
          recordId: prevId,
          op: "delete",
          eventTimestampMs: nowMs,
          authorKind: "human_authored",
          sourceContentHash: "",
          originChannel: this.sourceId,
        });
      }
    }
    const ingested = store.ingestChangeBatchAtomic({
      sourceId: this.sourceId,
      collectionId: "workspace_docs",
      compartment: this.compartment,
      syncMode: "incremental_watermark",
      originChannel: this.sourceId,
      items,
      nextCursor: digest,
      hasMore: false,
      nowIso,
    });
    return {
      status: 200,
      resetRequired: false,
      collectionId: "workspace_docs",
      ingestedCount: ingested.insertedCount + ingested.updatedCount + ingested.deletedCount,
      insertedCount: ingested.insertedCount,
      updatedCount: ingested.updatedCount,
      skippedUnchangedCount: ingested.skippedUnchangedCount,
      deletedCount: ingested.deletedCount,
      nextCursor: ingested.cursor.cursorToken,
      hasMore: false,
      cursor: ingested.cursor,
    };
  }
}

export interface NotebookLmNotebookItem {
  notebookId: string;
  title: string;
  updatedAtIso: string;
  description?: string;
  sourceCount?: number;
  noteCount?: number;
}

export interface NotebookLmSourceItem {
  sourceId: string;
  notebookId: string;
  title: string;
  updatedAtIso: string;
  textContent?: string;
  mimeType?: string;
  sourceUri?: string;
  deleted?: boolean;
}

export interface NotebookLmNoteItem {
  noteId: string;
  notebookId: string;
  title: string;
  updatedAtIso: string;
  content: string;
  authorKind?: SourceAuthorKind;
  deleted?: boolean;
}

export interface NotebookLmMcpClient {
  listNotebooks(params?: { signal?: AbortSignal }): Promise<NotebookLmNotebookItem[]>;
  listSources(params?: {
    notebookId?: string;
    updatedAfter?: string;
    signal?: AbortSignal;
  }): Promise<NotebookLmSourceItem[]>;
  listNotes(params?: {
    notebookId?: string;
    updatedAfter?: string;
    signal?: AbortSignal;
  }): Promise<NotebookLmNoteItem[]>;
}

export interface NotebookLmMcpSourceAdapterOptions {
  sourceId?: string;
  client: NotebookLmMcpClient;
  compartment?: SourceCompartment;
  delegatorSub?: `owner:${string}`;
  defaultPageLimit?: number;
}

function makeCompositeWatermark(updatedAtIso: string, id: string): string {
  return `${updatedAtIso}|${id}`;
}

function parseWatermarkTimestamp(cursorToken: string | null): string | undefined {
  if (!cursorToken) return undefined;
  const sep = cursorToken.indexOf("|");
  return sep > 0 ? cursorToken.slice(0, sep) : cursorToken;
}

export class NotebookLmMcpSourceAdapter implements SourceAdapter {
  readonly sourceId: string;
  readonly sourceKind = "mcp_adapter" as const;
  readonly compartment: SourceCompartment;
  private readonly client: NotebookLmMcpClient;
  private readonly delegatorSub: `owner:${string}`;
  private readonly defaultPageLimit: number;

  constructor(options: NotebookLmMcpSourceAdapterOptions) {
    this.sourceId = options.sourceId ?? "mcp:notebooklm";
    this.client = options.client;
    this.compartment = options.compartment ?? "domain_work";
    this.delegatorSub = options.delegatorSub ?? "owner:M";
    this.defaultPageLimit = Math.max(1, options.defaultPageLimit ?? 50);
  }

  private summarizeCollection(
    watermarks: string[],
    cursorToken: string | null,
  ): { highWatermark: string | null; unread: number } {
    const sorted = [...watermarks].sort();
    const highWatermark = sorted.length > 0 ? sorted[sorted.length - 1]! : null;
    const unread = cursorToken
      ? sorted.filter((wm) => wm > cursorToken).length
      : sorted.length;
    return { highWatermark, unread };
  }

  async probeManifest(params: {
    store: EnvironmentSourceStore;
    signal?: AbortSignal;
    nowIso?: string;
  }): Promise<ProbeManifestResult> {
    throwIfAborted(params.signal);
    const nowIso = params.nowIso ?? new Date().toISOString();
    const [notebooks, sources, notes] = await Promise.all([
      this.client.listNotebooks({ signal: params.signal }),
      this.client.listSources({ signal: params.signal }),
      this.client.listNotes({ signal: params.signal }),
    ]);

    const nbWms = notebooks.map((n) => makeCompositeWatermark(n.updatedAtIso, n.notebookId));
    const srcWms = sources.map((s) => makeCompositeWatermark(s.updatedAtIso, s.sourceId));
    const noteWms = notes.map((n) => makeCompositeWatermark(n.updatedAtIso, n.noteId));
    const etagPayload = [nbWms.sort().join(","), srcWms.sort().join(","), noteWms.sort().join(",")].join("||");
    const etag = `"nlm-${sha256Hex(etagPayload).slice(0, 24)}"`;

    const cached = params.store.getManifest(this.sourceId);
    if (cached && cached.manifestEtag === etag) {
      params.store.touchManifestProbed(cached, nowIso);
      return {
        status: 304,
        notModified: true,
        manifest: cached,
        etag,
        bytesRead: 0,
        llmTokensUsed: 0,
      };
    }

    const nbSum = this.summarizeCollection(nbWms, params.store.getCursor(this.sourceId, "notebooks")?.cursorToken ?? null);
    const srcSum = this.summarizeCollection(srcWms, params.store.getCursor(this.sourceId, "sources")?.cursorToken ?? null);
    const noteSum = this.summarizeCollection(noteWms, params.store.getCursor(this.sourceId, "notes")?.cursorToken ?? null);

    const manifest: SourceManifest = {
      schemaVersion: "1.0",
      sourceId: this.sourceId,
      sourceKind: "mcp_adapter",
      manifestEtag: etag,
      generatedAtIso: nowIso,
      ttlMs: 60_000,
      capabilities: {
        supportsChangesCursor: true,
        supportsWebhookOrSsePush: false,
        supportsRangeBlobFetch: false,
      },
      rbac: {
        delegatorSub: this.delegatorSub,
        compartment: this.compartment,
        grantedScopes: ["notebooklm:read"],
        writeBack: "none",
        requiresThirdPartyPiiScrub: false,
      },
      collections: [
        {
          collectionId: "notebooks",
          title: "NotebookLM Notebooks",
          modalities: ["structured", "text"],
          syncMode: "incremental_watermark",
          cursorField: "source_id_updated_at",
          highWatermark: nbSum.highWatermark,
          approxTotalCount: notebooks.length,
          approxUnreadCount: nbSum.unread,
          supportsTombstones: false,
          estimatedAvgTokens: 220,
          estimatedLatencyMs: 320,
          tags: ["notebooklm", "notebooks", "research"],
        },
        {
          collectionId: "sources",
          title: "NotebookLM Sources",
          modalities: ["text", "pdf", "markdown"],
          syncMode: "incremental_watermark",
          cursorField: "source_id_updated_at",
          highWatermark: srcSum.highWatermark,
          approxTotalCount: sources.length,
          approxUnreadCount: srcSum.unread,
          supportsTombstones: true,
          estimatedAvgTokens: 900,
          estimatedLatencyMs: 450,
          tags: ["notebooklm", "sources", "research"],
        },
        {
          collectionId: "notes",
          title: "NotebookLM Notes",
          modalities: ["markdown", "text"],
          syncMode: "incremental_watermark",
          cursorField: "source_id_updated_at",
          highWatermark: noteSum.highWatermark,
          approxTotalCount: notes.length,
          approxUnreadCount: noteSum.unread,
          supportsTombstones: true,
          estimatedAvgTokens: 480,
          estimatedLatencyMs: 360,
          tags: ["notebooklm", "notes", "research"],
        },
      ],
    };
    params.store.upsertManifest(manifest, Date.parse(nowIso) || undefined);
    params.store.touchManifestProbed(manifest, nowIso);
    return {
      status: 200,
      notModified: false,
      manifest,
      etag,
      bytesRead: Buffer.byteLength(JSON.stringify(manifest), "utf8"),
      llmTokensUsed: 0,
    };
  }

  async pullNextPage(params: {
    store: EnvironmentSourceStore;
    collectionId: string;
    limit?: number;
    signal?: AbortSignal;
    nowIso?: string;
  }): Promise<PullNextPageResult> {
    throwIfAborted(params.signal);
    const { store, collectionId, signal } = params;
    const nowIso = params.nowIso ?? new Date().toISOString();
    const limit = Math.max(1, params.limit ?? this.defaultPageLimit);
    const prevCursor = store.getCursor(this.sourceId, collectionId);
    const cursorToken = prevCursor?.cursorToken ?? null;
    const updatedAfter = parseWatermarkTimestamp(cursorToken);

    let candidates: Array<{ wm: string; item: ChangeRecordItem }> = [];

    if (collectionId === "notebooks") {
      const notebooks = await this.client.listNotebooks({ signal });
      candidates = notebooks.map((n) => {
        const inlineText = [n.title, n.description ?? ""].filter(Boolean).join("\n");
        return {
          wm: makeCompositeWatermark(n.updatedAtIso, n.notebookId),
          item: {
            recordId: n.notebookId,
            op: "upsert" as const,
            eventTimestampMs: Date.parse(n.updatedAtIso) || Date.now(),
            authorKind: "human_authored" as const,
            sourceContentHash: sha256Hex(`${n.notebookId}:${n.updatedAtIso}:${inlineText}`),
            inlineText,
            originChannel: this.sourceId,
            metadata: {
              title: n.title,
              notebookId: n.notebookId,
              sourceCount: n.sourceCount ?? 0,
              noteCount: n.noteCount ?? 0,
            },
          },
        };
      });
    } else if (collectionId === "sources") {
      const sources = await this.client.listSources({ updatedAfter, signal });
      candidates = sources.map((s) => {
        const inlineText = [s.title, s.textContent ?? ""].filter(Boolean).join("\n\n");
        return {
          wm: makeCompositeWatermark(s.updatedAtIso, s.sourceId),
          item: {
            recordId: s.sourceId,
            op: s.deleted ? ("delete" as const) : ("upsert" as const),
            eventTimestampMs: Date.parse(s.updatedAtIso) || Date.now(),
            authorKind: "external_system" as const,
            sourceContentHash: sha256Hex(`${s.sourceId}:${s.updatedAtIso}:${inlineText}`),
            inlineText,
            originChannel: this.sourceId,
            metadata: {
              title: s.title,
              notebookId: s.notebookId,
              mimeType: s.mimeType,
              sourceUri: s.sourceUri,
            },
          },
        };
      });
    } else if (collectionId === "notes") {
      const notes = await this.client.listNotes({ updatedAfter, signal });
      candidates = notes.map((n) => {
        const inlineText = [n.title, n.content].filter(Boolean).join("\n\n");
        return {
          wm: makeCompositeWatermark(n.updatedAtIso, n.noteId),
          item: {
            recordId: n.noteId,
            op: n.deleted ? ("delete" as const) : ("upsert" as const),
            eventTimestampMs: Date.parse(n.updatedAtIso) || Date.now(),
            authorKind: n.authorKind ?? ("human_authored" as const),
            sourceContentHash: sha256Hex(`${n.noteId}:${n.updatedAtIso}:${inlineText}`),
            inlineText,
            originChannel: this.sourceId,
            metadata: { title: n.title, notebookId: n.notebookId },
          },
        };
      });
    } else {
      throw new Error(`Unknown NotebookLmMcpSourceAdapter collection: ${collectionId}`);
    }

    candidates.sort((a, b) => a.wm.localeCompare(b.wm));
    const fresh = cursorToken
      ? candidates.filter((c) => c.wm > cursorToken)
      : candidates;
    const hasMore = fresh.length > limit;
    const slice = fresh.slice(0, limit);
    const nextCursor =
      slice.length > 0 ? slice[slice.length - 1]!.wm : cursorToken;
    const lastId =
      slice.length > 0 ? slice[slice.length - 1]!.item.recordId : undefined;

    const ingested = store.ingestChangeBatchAtomic({
      sourceId: this.sourceId,
      collectionId,
      compartment: this.compartment,
      syncMode: "incremental_watermark",
      originChannel: this.sourceId,
      items: slice.map((c) => c.item),
      nextCursor,
      lastRecordTieBreakerId: lastId,
      hasMore,
      nowIso,
    });

    return {
      status: 200,
      resetRequired: false,
      collectionId,
      ingestedCount: ingested.insertedCount + ingested.updatedCount + ingested.deletedCount,
      insertedCount: ingested.insertedCount,
      updatedCount: ingested.updatedCount,
      skippedUnchangedCount: ingested.skippedUnchangedCount,
      deletedCount: ingested.deletedCount,
      nextCursor: ingested.cursor.cursorToken,
      hasMore,
      cursor: ingested.cursor,
    };
  }
}

export interface PlanEpistemicExplorationInput {
  store: EnvironmentSourceStore;
  goalQuery: string;
  allowedCompartments: readonly SourceCompartment[];
  gapConfidence: number;
  stopThreshold?: number;
  latencyWeightAlpha?: number;
  minLocalHitsToSatisfy?: number;
  minLocalScoreToSatisfy?: number;
  collectionHints?: Record<
    string,
    {
      estimatedEig?: number;
      estimatedLatencyMs?: number;
    }
  >;
}

export interface RemoteExplorationCandidate {
  sourceId: string;
  sourceKind: SourceKind;
  compartment: SourceCompartment;
  collectionId: string;
  title: string;
  approxUnreadCount: number;
  estimatedEig: number;
  estimatedAvgTokens: number;
  estimatedLatencyMs: number;
  costDenominator: number;
  score: number;
}

export type EpistemicExplorationPlan =
  | {
      action: "satisfied_locally";
      goalQuery: string;
      localHits: ColdIndexSearchHit[];
      candidatesEvaluated: number;
      llmTokensUsed: 0;
    }
  | {
      action: "pull_remote_collection";
      goalQuery: string;
      localHits: ColdIndexSearchHit[];
      selected: RemoteExplorationCandidate;
      rankedCandidates: RemoteExplorationCandidate[];
      stopThreshold: number;
      llmTokensUsed: 0;
    }
  | {
      action: "stop_below_threshold";
      goalQuery: string;
      localHits: ColdIndexSearchHit[];
      rankedCandidates: RemoteExplorationCandidate[];
      stopThreshold: number;
      reason: string;
      llmTokensUsed: 0;
    };

function defaultLatencyMsForSourceKind(kind: SourceKind): number {
  switch (kind) {
    case "local_fs":
      return 25;
    case "chat_archive":
      return 40;
    case "git_repo":
      return 80;
    case "first_party_web":
      return 250;
    case "mcp_adapter":
      return 450;
    case "saas_api":
      return 600;
  }
}

function estimateCollectionEig(params: {
  goalTerms: readonly string[];
  gapConfidence: number;
  manifest: SourceManifest;
  collection: CollectionDescriptor;
  cursor: ExplorationCursor | null;
}): number {
  const gap = Math.max(0, Math.min(1, params.gapConfidence));
  if (gap === 0) return 0;

  const { collection, cursor, manifest, goalTerms } = params;
  const caughtUp =
    cursor?.status === "caught_up" &&
    cursor.cursorToken !== null &&
    cursor.cursorToken === collection.highWatermark &&
    collection.approxUnreadCount <= 0;
  if (caughtUp) return 0;

  const unread = Math.max(0, collection.approxUnreadCount);
  const novelty =
    unread > 0
      ? Math.min(1, 0.55 + (0.45 * Math.log10(1 + unread)) / 2)
      : cursor?.status === "reset_required_410" || !cursor
        ? 0.5
        : 0.15;

  const metaHaystack = [
    manifest.sourceId,
    collection.collectionId,
    collection.title,
    ...(collection.tags ?? []),
    ...collection.modalities,
  ]
    .join(" ")
    .toLowerCase();

  let matchedTerms = 0;
  for (const term of goalTerms) {
    if (metaHaystack.includes(term)) matchedTerms += 1;
  }
  const lexicalMatch = goalTerms.length > 0 ? matchedTerms / goalTerms.length : 0;
  const relevance = 0.35 + 0.65 * lexicalMatch;

  return Math.max(0, Math.min(1, gap * relevance * novelty));
}

export function planEpistemicExploration(
  input: PlanEpistemicExplorationInput,
): EpistemicExplorationPlan {
  const stopThreshold = input.stopThreshold ?? 0.25;
  const alpha = input.latencyWeightAlpha ?? 0.5;
  const minLocalHits = Math.max(1, input.minLocalHitsToSatisfy ?? 1);
  const minLocalScore = input.minLocalScoreToSatisfy ?? 0.5;

  const localHits = input.store.searchColdIndex(input.goalQuery, {
    allowedCompartments: input.allowedCompartments,
    limit: 10,
  });
  if (localHits.length >= minLocalHits && (localHits[0]?.score ?? 0) >= minLocalScore) {
    return {
      action: "satisfied_locally",
      goalQuery: input.goalQuery,
      localHits,
      candidatesEvaluated: 0,
      llmTokensUsed: 0,
    };
  }

  const goalTerms = extractColdIndexQueryTerms(input.goalQuery);
  const manifests = input.store.listManifests({
    allowedCompartments: input.allowedCompartments,
  });
  const rankedCandidates: RemoteExplorationCandidate[] = [];

  for (const manifest of manifests) {
    for (const col of manifest.collections) {
      const hint =
        input.collectionHints?.[`${manifest.sourceId}::${col.collectionId}`] ??
        input.collectionHints?.[`${manifest.sourceId}/${col.collectionId}`] ??
        input.collectionHints?.[col.collectionId];
      const cursor = input.store.getCursor(manifest.sourceId, col.collectionId);
      const estimatedEig =
        hint?.estimatedEig !== undefined
          ? Math.max(0, Math.min(1, hint.estimatedEig))
          : estimateCollectionEig({
              goalTerms,
              gapConfidence: input.gapConfidence,
              manifest,
              collection: col,
              cursor,
            });
      const estimatedLatencyMs =
        hint?.estimatedLatencyMs ??
        col.estimatedLatencyMs ??
        defaultLatencyMsForSourceKind(manifest.sourceKind);
      const costDenominator =
        Math.max(1, col.estimatedAvgTokens / 1000) + alpha * (estimatedLatencyMs / 1000);
      const score = costDenominator > 0 ? estimatedEig / costDenominator : 0;

      rankedCandidates.push({
        sourceId: manifest.sourceId,
        sourceKind: manifest.sourceKind,
        compartment: manifest.rbac.compartment,
        collectionId: col.collectionId,
        title: col.title,
        approxUnreadCount: col.approxUnreadCount,
        estimatedEig,
        estimatedAvgTokens: col.estimatedAvgTokens,
        estimatedLatencyMs,
        costDenominator,
        score,
      });
    }
  }

  rankedCandidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.sourceId.localeCompare(b.sourceId) ||
      a.collectionId.localeCompare(b.collectionId),
  );

  const top = rankedCandidates[0];
  if (top && top.score > stopThreshold) {
    return {
      action: "pull_remote_collection",
      goalQuery: input.goalQuery,
      localHits,
      selected: top,
      rankedCandidates,
      stopThreshold,
      llmTokensUsed: 0,
    };
  }

  return {
    action: "stop_below_threshold",
    goalQuery: input.goalQuery,
    localHits,
    rankedCandidates,
    stopThreshold,
    reason: top
      ? `Top candidate ${top.sourceId}/${top.collectionId} scored ${top.score.toFixed(4)} <= stopThreshold ${stopThreshold}`
      : "No remote collections available within allowed compartments",
    llmTokensUsed: 0,
  };
}
