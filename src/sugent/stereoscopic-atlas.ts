import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { looksDuoSecret as looksSecret } from "./policy-and-preflight-kernel.js";
import {
  ensureTranscriptTurnsSchema,
  streamMigrateWebTurnsJsonlToSqlite,
} from "./chat-transcript-recall.js";
import type { EntityKind, KGDelta, SkillGateStatus, SugentKnowledgeGraph } from "./knowledge-graph.js";
import type { ExecutionCompartment } from "./scoped-capability-ifc.js";

export type GraphPlaneId =
  | "self_core"
  | "owner_life"
  | `relational:${string}`
  | `domain_work:${string}`
  | "meta_evolution";

export type EpistemicStratum =
  | "raw_episodic"
  | "verified_fact"
  | "digested_state"
  | "crystallized_wisdom";

export type PrincipalId =
  | "sugent_self"
  | "owner:M"
  | `partner:${string}`
  | `co_owned:${string}`
  | `peer:${string}`
  | "public";

export type SourceTrust =
  | "owner_confirmed"
  | "mutual_endorsed"
  | "deterministic_gate"
  | "llm_inferred"
  | "legacy_import"
  | (string & {});

export type AtlasNodeKind = EntityKind | "commitment" | "guardrail" | "hypothesis" | "capsule" | "tombstone" | "canon" | (string & {});

export type AtlasErrorCode =
  | "ATLAS_SECRET_REJECTED"
  | "ATLAS_RAW_MEMBRANE_FORBIDDEN"
  | "ATLAS_WRITE_AUTHORITY_VIOLATION"
  | "COMPARTMENT_ORTHOGONAL_DENY";

export type AtlasWriteAuthority =
  | "kernel_trusted"
  | "owner_direct"
  | "membrane_bridge"
  | "digester_inferred"
  | "external_ingested";

export type AtlasDecayPolicy = "default" | "never" | "episodic_14d" | "belief_60d";

export const DEFAULT_EMBEDDING_LRU_LIMIT = 2_000;

export const ALLOWED_MEMBRANE_POLICIES: ReadonlySet<string> = new Set([
  "M1_delexicalized",
  "M1_delexicalized_strict",
  "M1_partner_weather_capsule",
  "M2_symmetric_pocket_resonance",
  "M3_consensus_anchor",
  "M3_duo_consensus_anchor",
  "M3_duo_consensus_backlink",
  "M4_deidentified_wisdom",
  "M4_deidentified_self_wisdom",
  "M5_concierge_envoy_capsule",
  "EnumCapsule",
  "SymmetricPocket",
  "DeidentifiedHeuristic",
  "WhitelistStyleCapsule",
  "provenance_owner_only",
]);

const HIGH_TRUST_SOURCES: ReadonlySet<string> = new Set([
  "owner_confirmed",
  "deterministic_gate",
  "mutual_endorsed",
]);

export interface PendingGateRecord<TPayload = unknown> {
  gateId: string;
  gateKind: string;
  payload: TPayload;
  expiresAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PendingGateStorePort {
  upsertPendingGate(
    gateId: string,
    gateKind: string,
    payload: unknown,
    expiresAtMs?: number,
    nowMs?: number,
  ): void;
  getPendingGate<TPayload = unknown>(gateId: string): PendingGateRecord<TPayload> | undefined;
  listPendingGates<TPayload = unknown>(gateKind?: string): PendingGateRecord<TPayload>[];
  deletePendingGate(gateId: string): boolean;
}

export interface AtlasKvRecord<TPayload = unknown> {
  namespace: string;
  key: string;
  payload: TPayload;
  updatedAt: string;
  lamportClock: number;
}

export interface AtlasKvStorePort {
  readonly dbFilePath?: string;
  getKvRecord<TPayload = unknown>(namespace: string, key: string): AtlasKvRecord<TPayload> | undefined;
  upsertKvRecord(
    namespace: string,
    key: string,
    payload: unknown,
    nowIso?: string,
    recordChangelog?: boolean,
  ): AtlasKvRecord;
  listKvRecords<TPayload = unknown>(namespace: string): AtlasKvRecord<TPayload>[];
  deleteKvRecord(namespace: string, key: string): boolean;
}

export interface AtlasSyncChangelogEntry {
  seq: number;
  entityKind: "atlas_node" | "atlas_edge" | "kv_record";
  entityId: string;
  plane: string;
  op: "upsert" | "supersede" | "archive" | "delete";
  payload: unknown;
  lamportClock: number;
  updatedAt: string;
}

export interface LegacyJsonMigrationSummary {
  migratedFiles: Array<{ sourcePath: string; backupPath: string; namespace: string; key: string }>;
  skippedMissingCount: number;
  alreadyMigratedCount: number;
  importedLegacyKgNodes: number;
  migratedTranscriptTurns?: number;
  backfilledNeverDecayNodes?: number;
}

export class AtlasError extends Error {
  constructor(
    readonly code: AtlasErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "AtlasError";
  }
}

export interface AtlasNode {
  id: string;
  plane: GraphPlaneId;
  stratum: EpistemicStratum;
  kind: AtlasNodeKind;
  name: string;
  summary: string;
  tags: string[];
  principalAcl: PrincipalId[];
  reinforcements: number;
  confidence: number;
  sourceTrust: SourceTrust;
  packId?: string;
  properties?: Record<string, unknown>;
  decayPolicy?: AtlasDecayPolicy;
  steps?: string[];
  skillGateStatus?: SkillGateStatus;
  updatedAt: string;
  supersededAt?: string;
  supersededBy?: string;
  archivedAt?: string;
}

export interface AtlasEdge {
  id: string;
  plane: GraphPlaneId;
  from: string;
  relation: string;
  to: string;
  weight: number;
  source: string;
  packId?: string;
  properties?: Record<string, unknown>;
  isMembraneEdge?: boolean;
  membranePolicy?: string;
  principalAcl?: PrincipalId[];
  validFrom: string;
  updatedAt: string;
  supersededAt?: string;
}

export interface AtlasNodeInput {
  id: string;
  plane: GraphPlaneId;
  stratum?: EpistemicStratum;
  kind: AtlasNodeKind;
  name: string;
  summary: string;
  tags?: string[];
  principalAcl?: PrincipalId[];
  reinforcements?: number;
  confidence?: number;
  sourceTrust?: SourceTrust;
  packId?: string;
  properties?: Record<string, unknown>;
  decayPolicy?: AtlasDecayPolicy;
  steps?: string[];
  skillGateStatus?: SkillGateStatus;
  archivedAt?: string;
  compartment?: ExecutionCompartment;
  originChannel?: string;
}

export interface AtlasEdgeInput {
  plane?: GraphPlaneId;
  from: string;
  relation: string;
  to: string;
  weight?: number;
  source: string;
  packId?: string;
  properties?: Record<string, unknown>;
  exclusive?: boolean;
  supersedeNodeId?: string;
  isMembraneEdge?: boolean;
  membranePolicy?: string;
  principalAcl?: PrincipalId[];
}

export interface AtlasApplyDeltaOptions {
  writeAuthority?: AtlasWriteAuthority;
  compartment?: ExecutionCompartment;
  originChannel?: string;
}

export interface AtlasDelta {
  nodes?: AtlasNodeInput[];
  edges?: AtlasEdgeInput[];
  writeAuthority?: AtlasWriteAuthority;
  compartment?: ExecutionCompartment;
  originChannel?: string;
}

export interface AtlasEmbeddingPort {
  modelId?: string;
  embedSync?: (text: string) => ArrayLike<number> | undefined;
  embedBatch?: (texts: string[]) => Promise<Array<ArrayLike<number>>>;
}

export interface AtlasRecallOptions {
  planes?: GraphPlaneId[];
  minStratum?: EpistemicStratum;
  callerPrincipals?: PrincipalId[];
  maxHops?: number;
  maxNodes?: number;
  includeSuperseded?: boolean;
  queryVector?: ArrayLike<number>;
  nowIso?: string;
  rrfK?: number;
}

export interface AtlasRecallResult {
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  crossPlaneBridges: AtlasEdge[];
  markdown: string;
}

export interface EpisodeTranscriptSnippet {
  atIso: string;
  channel: string;
  role: string;
  snippet: string;
  episodeId?: string;
}

export interface EpisodeProvenanceLookupHint {
  episodeNodeId: string;
  episodeId?: string;
  channel?: string;
  atIso?: string;
  summary: string;
}

export type EpisodeProvenanceResult =
  | {
      allowed: false;
      errorCode: "PROVENANCE_OWNER_ONLY";
      chain: AtlasNode[];
      episodeNodes: AtlasNode[];
      transcriptSnippets: EpisodeTranscriptSnippet[];
    }
  | {
      allowed: true;
      chain: AtlasNode[];
      episodeNodes: AtlasNode[];
      transcriptSnippets: EpisodeTranscriptSnippet[];
    };

export interface AtlasPlaneSummary {
  totalNodes: number;
  activeNodes: number;
  supersededNodes: number;
  archivedNodes: number;
  totalEdges: number;
  activeEdges: number;
  supersededEdges: number;
  membraneBridgeCount: number;
  byPlane: Record<
    string,
    { totalNodes: number; activeNodes: number; supersededNodes: number; activeEdges: number }
  >;
  byStratum: Record<EpistemicStratum, number>;
}

const STRATUM_RANK: Record<EpistemicStratum, number> = {
  raw_episodic: 0,
  verified_fact: 1,
  digested_state: 2,
  crystallized_wisdom: 3,
};

const STRATUM_WEIGHT: Record<EpistemicStratum, number> = {
  raw_episodic: 0.6,
  verified_fact: 1.0,
  digested_state: 1.15,
  crystallized_wisdom: 1.35,
};

export const STRATUM_HALF_LIFE_DAYS: Record<EpistemicStratum, number> = {
  raw_episodic: 14,
  digested_state: 60,
  verified_fact: 90,
  crystallized_wisdom: 3650,
};

export const SOURCE_TRUST_WEIGHT: Record<string, number> = {
  owner_confirmed: 1.15,
  mutual_endorsed: 1.12,
  deterministic_gate: 1.08,
  legacy_import: 0.95,
  llm_inferred: 0.92,
};

export function resolveDefaultDecayPolicy(
  stratum: EpistemicStratum,
  kind: AtlasNodeKind,
): AtlasDecayPolicy {
  if (
    stratum === "verified_fact" ||
    stratum === "crystallized_wisdom" ||
    kind === "guardrail" ||
    kind === "tombstone" ||
    kind === "canon"
  ) {
    return "never";
  }
  if (stratum === "raw_episodic") return "episodic_14d";
  if (stratum === "digested_state") return "belief_60d";
  return "default";
}

export function computeTemporalTrustMultiplier(
  node: Pick<AtlasNode, "stratum" | "kind" | "sourceTrust" | "reinforcements" | "updatedAt"> & {
    decayPolicy?: AtlasDecayPolicy;
  },
  refTimeMs: number,
): number {
  const stratumWeight = STRATUM_WEIGHT[node.stratum] ?? 1.0;
  const trustWeight = SOURCE_TRUST_WEIGHT[node.sourceTrust] ?? 1.0;
  const effectivePolicy =
    node.decayPolicy ?? resolveDefaultDecayPolicy(node.stratum, node.kind);

  let decay = 1.0;
  if (effectivePolicy !== "never" && node.kind !== "tombstone" && node.kind !== "guardrail") {
    const halfLifeDays =
      effectivePolicy === "episodic_14d"
        ? 14
        : effectivePolicy === "belief_60d"
          ? 60
          : (STRATUM_HALF_LIFE_DAYS[node.stratum] ?? 90);
    const lambda = Math.LN2 / halfLifeDays;
    const nodeMs = Date.parse(node.updatedAt);
    const deltaDays =
      Number.isFinite(nodeMs) && Number.isFinite(refTimeMs)
        ? Math.max(0, (refTimeMs - nodeMs) / 86_400_000)
        : 0;
    decay = Math.exp(-lambda * deltaDays);
  }
  const reinforcementBoost = 1 + 0.15 * Math.log1p(Math.max(0, node.reinforcements));
  return stratumWeight * trustWeight * decay * reinforcementBoost;
}

export function encodeFloat32Blob(vec: ArrayLike<number>): Uint8Array {
  const f32 = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    const val = Number(vec[i]);
    f32[i] = Number.isFinite(val) ? val : 0;
  }
  return new Uint8Array(f32.buffer.slice(0));
}

export function decodeFloat32Blob(blob: Uint8Array): Float32Array {
  const byteLen = Math.floor(blob.byteLength / 4) * 4;
  if (byteLen === 0) return new Float32Array(0);
  const aligned = new Uint8Array(byteLen);
  aligned.set(blob.subarray(0, byteLen));
  return new Float32Array(aligned.buffer);
}

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = a.length;
  if (len === 0 || len !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  if (a instanceof Float32Array && b instanceof Float32Array) {
    for (let i = 0; i < len; i++) {
      const va = a[i]!;
      const vb = b[i]!;
      dot += va * vb;
      normA += va * va;
      normB += vb * vb;
    }
  } else {
    for (let i = 0; i < len; i++) {
      const va = Number(a[i]) || 0;
      const vb = Number(b[i]) || 0;
      dot += va * vb;
      normA += va * va;
      normB += vb * vb;
    }
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 1e-12) return 0;
  return dot / denom;
}

export function computeReciprocalRankFusion(
  rankedLists: ReadonlyArray<ReadonlyArray<string>>,
  k = 60,
): Map<string, number> {
  const safeK = Number.isFinite(k) && k > 0 ? k : 60;
  const fused = new Map<string, number>();
  for (const list of rankedLists) {
    const seenInList = new Set<string>();
    let rank = 0;
    for (const id of list) {
      if (!id || seenInList.has(id)) continue;
      seenInList.add(id);
      rank += 1;
      fused.set(id, (fused.get(id) ?? 0) + 1 / (safeK + rank));
    }
  }
  return fused;
}

export const SYNONYM_CLUSTERS: readonly (readonly string[])[] = [
  // Commercial / Contract
  ["账期", "净账期", "信用期", "付款周期", "结算期", "月结", "net", "net30", "net60", "net90", "payment-term"],
  ["红线", "底线", "底价", "禁忌", "雷区", "护栏", "redline", "guardrail", "floor"],
  ["报价", "单价", "总价", "顾问费", "价格", "预算", "quote", "pricing"],
  ["违约", "赔付", "罚则", "连带责任", "无限连带", "毒丸条款", "penalty", "liability"],
  ["首付", "预付款", "启动款", "零首付", "0首付", "downpayment"],
  // Engineering / Ops
  ["联调", "集成验证", "集成测试", "端到端验证", "integration", "e2e"],
  ["部署", "上线", "发布", "热更新", "热更", "热重启", "滚动升级", "deploy", "release", "rollout", "hot-reload"],
  ["门禁", "自检", "校验", "回归检查", "gate", "verify", "typecheck"],
  ["沙盒", "工作树", "隔离环境", "worktree", "sandbox"],
  ["金库", "跨链金库", "双链金库", "资金库", "vault", "treasury"],
  ["边车", "无头守护", "辅助容器", "sidecar", "envoy"],
  ["周报", "周度同步", "进展汇总", "weekly", "weekly-sync"],
  // Personal / Duo / Epistemic
  ["高负荷", "过载", "高压", "赶工", "熬夜", "精力透支", "压缩期", "overloaded", "crunch", "burnout"],
  ["伴侣", "双人", "另一半", "爱人", "共处", "留白", "duo", "partner"],
  ["墓碑", "避坑", "踩坑", "翻车", "教训", "证伪", "tombstone", "postmortem"],
  ["沟通", "交流", "汇报", "对谈", "话术", "先给结论", "communication"],
];

let dynamicSynonymProvider: (() => readonly (readonly string[])[]) | undefined;

export function registerDynamicSynonymProvider(
  provider: (() => readonly (readonly string[])[]) | undefined,
): void {
  dynamicSynonymProvider = provider;
}

const ASCII_ONLY_RE = /^[a-z0-9_.:/-]+$/;

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeCompoundShorthands(text: string): string {
  return text
    .toLowerCase()
    .replace(/(^|[^a-z0-9])net\s*(30|60|90)(?=$|[^a-z0-9])/gi, "$1net$2")
    .replace(/0\s*首付/g, "0首付");
}

export function expandSearchSynonyms(tokens: readonly string[], rawText?: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (tok: string) => {
    const clean = tok.trim().toLowerCase();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };

  const normalizedTokens: string[] = [];
  for (const t of tokens) {
    const norm = normalizeCompoundShorthands(String(t ?? "").trim());
    if (!norm) continue;
    normalizedTokens.push(norm);
    add(norm);
  }
  const tokenSet = new Set<string>(out);
  const rawNorm = rawText ? normalizeCompoundShorthands(rawText) : "";
  const extraClusters = dynamicSynonymProvider ? dynamicSynonymProvider() : [];
  const allClusters = extraClusters.length > 0 ? [...SYNONYM_CLUSTERS, ...extraClusters] : SYNONYM_CLUSTERS;

  for (const cluster of allClusters) {
    let matched = false;
    for (const syn of cluster) {
      const synLower = syn.toLowerCase();
      if (tokenSet.has(synLower)) {
        matched = true;
        break;
      }
      if (ASCII_ONLY_RE.test(synLower)) {
        if (rawNorm) {
          const boundaryRe = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(synLower)}(?:$|[^a-z0-9])`, "i");
          if (boundaryRe.test(rawNorm)) {
            matched = true;
            break;
          }
        }
      } else {
        if (rawNorm && rawNorm.includes(synLower)) {
          matched = true;
          break;
        }
        if (normalizedTokens.some((tok) => tok.length >= synLower.length && tok.includes(synLower))) {
          matched = true;
          break;
        }
      }
    }
    if (matched) {
      for (const syn of cluster) {
        add(syn);
      }
    }
  }
  return out;
}

const DEFAULT_CALLER_PRINCIPALS: PrincipalId[] = ["sugent_self", "owner:M"];

interface CachedNodeMeta {
  updatedAt: string;
  reinforcements: number;
  updatedMs: number;
  hay: string;
  baseTrustFactor: number;
  decayLambdaPerDay: number;
}

const NODE_LOWER_HAYSTACK_CACHE = new WeakMap<AtlasNode, CachedNodeMeta>();

function getCachedNodeMeta(node: AtlasNode): CachedNodeMeta {
  const hit = NODE_LOWER_HAYSTACK_CACHE.get(node);
  if (hit && hit.updatedAt === node.updatedAt && hit.reinforcements === node.reinforcements) {
    return hit;
  }
  const hay = `${node.id} ${node.name} ${node.summary} ${node.tags.join(" ")} ${(node.steps ?? []).join(" ")}`.toLowerCase();
  const stratumWeight = STRATUM_WEIGHT[node.stratum] ?? 1.0;
  const trustWeight = SOURCE_TRUST_WEIGHT[node.sourceTrust] ?? 1.0;
  const reinforcementBoost = 1 + 0.15 * Math.log1p(Math.max(0, node.reinforcements));
  const baseTrustFactor = stratumWeight * trustWeight * reinforcementBoost;
  const effectivePolicy =
    node.decayPolicy ?? resolveDefaultDecayPolicy(node.stratum, node.kind);
  let decayLambdaPerDay = 0;
  if (effectivePolicy !== "never" && node.kind !== "tombstone" && node.kind !== "guardrail") {
    const halfLifeDays =
      effectivePolicy === "episodic_14d"
        ? 14
        : effectivePolicy === "belief_60d"
          ? 60
          : (STRATUM_HALF_LIFE_DAYS[node.stratum] ?? 90);
    decayLambdaPerDay = Math.LN2 / halfLifeDays;
  }
  const entry: CachedNodeMeta = {
    updatedAt: node.updatedAt,
    reinforcements: node.reinforcements,
    updatedMs: Date.parse(node.updatedAt),
    hay,
    baseTrustFactor,
    decayLambdaPerDay,
  };
  NODE_LOWER_HAYSTACK_CACHE.set(node, entry);
  return entry;
}

function computeFastNodeTemporalTrust(node: AtlasNode, refTimeMs: number): number {
  const meta = getCachedNodeMeta(node);
  if (
    meta.decayLambdaPerDay === 0 ||
    !Number.isFinite(meta.updatedMs) ||
    !Number.isFinite(refTimeMs)
  ) {
    return meta.baseTrustFactor;
  }
  const deltaDays = Math.max(0, (refTimeMs - meta.updatedMs) / 86_400_000);
  return deltaDays === 0
    ? meta.baseTrustFactor
    : meta.baseTrustFactor * Math.exp(-meta.decayLambdaPerDay * deltaDays);
}

function getCachedNodeLowerHaystack(node: AtlasNode): string {
  return getCachedNodeMeta(node).hay;
}

function computeFloat32Norm(vec: Float32Array): number {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i]!;
    sumSq += v * v;
  }
  return Math.sqrt(sumSq);
}

function dotProductFloat32(a: Float32Array, b: Float32Array): number {
  const len = a.length;
  let dot = 0;
  let i = 0;
  for (; i + 3 < len; i += 4) {
    dot +=
      a[i]! * b[i]! +
      a[i + 1]! * b[i + 1]! +
      a[i + 2]! * b[i + 2]! +
      a[i + 3]! * b[i + 3]!;
  }
  for (; i < len; i++) {
    dot += a[i]! * b[i]!;
  }
  return dot;
}

function fastCmpStr(a: string, b: string): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

const CJK_STOP_RE =
  /(请问|一下|什么情况|是什么|怎么|情况|目前|现在|关于|能不能|可以|帮我|的|了|吗|呢|啊|吧)/g;

function tokenizeBaseForSearch(text: string): string[] {
  const lower = String(text ?? "").toLowerCase().trim();
  if (!lower) return [];
  const tokens: string[] = [];
  const seen = new Set<string>();
  const pushTok = (tok: string) => {
    if (!tok || seen.has(tok)) return;
    seen.add(tok);
    tokens.push(tok);
  };

  for (const m of lower.matchAll(/(?:^|[^a-z0-9])net\s*(30|60|90)(?=$|[^a-z0-9])/g)) {
    if (m[1]) {
      pushTok(`net${m[1]}`);
      pushTok("net");
    }
  }
  if (/0\s*首付/.test(lower)) {
    pushTok("0首付");
  }

  for (const seg of lower.split(/[\s,.;:!?，。；：！？、()（）【】\[\]"'“”‘’]+/).filter(Boolean)) {
    const asciiMatches = seg.match(/[a-z0-9_.:/-]{2,}/g) ?? [];
    for (const tok of asciiMatches) {
      pushTok(tok);
      const subParts = tok.split(/[.:/_-]+/).filter((p) => p.length >= 2);
      if (subParts.length > 1) {
        for (const sp of subParts) pushTok(sp);
      }
    }
    const cjkClean = seg.replace(CJK_STOP_RE, " ");
    for (const cjkSeg of cjkClean.split(/\s+/).filter(Boolean)) {
      const chars = Array.from(cjkSeg).filter((ch) => /\p{Script=Han}/u.test(ch));
      if (chars.length === 1) {
        pushTok(chars[0]!);
      } else if (chars.length >= 2) {
        for (let i = 0; i + 1 < chars.length; i++) {
          pushTok(chars[i]! + chars[i + 1]!);
        }
        for (let i = 0; i + 2 < chars.length; i++) {
          pushTok(chars[i]! + chars[i + 1]! + chars[i + 2]!);
        }
      }
    }
  }
  return tokens;
}

export function tokenizeForSearch(text: string): string[] {
  const raw = String(text ?? "").trim();
  if (!raw) return [];
  const baseTokens = tokenizeBaseForSearch(raw);
  return expandSearchSynonyms(baseTokens, raw);
}

function buildSearchText(node: AtlasNode): string {
  const raw = `${node.id} ${node.plane} ${node.kind} ${node.name} ${node.summary} ${node.tags.join(" ")} ${(node.steps ?? []).join(" ")}`;
  return tokenizeForSearch(raw).join(" ");
}

function isOwnerOnlyProvenanceEdge(edge: {
  relation: string;
  isMembraneEdge?: boolean;
  principalAcl?: readonly PrincipalId[];
}): boolean {
  if (edge.relation !== "derived_from_episode" || edge.isMembraneEdge === true) return false;
  if (!edge.principalAcl || edge.principalAcl.length === 0) return false;
  const unique = Array.from(new Set(edge.principalAcl));
  return unique.length === 1 && unique[0] === "owner:M";
}

function defaultPrincipalsForPlane(plane: GraphPlaneId): PrincipalId[] {
  if (plane === "owner_life") return ["owner:M"];
  return ["sugent_self", "owner:M"];
}

function hasPrincipalAccessSet(
  acl: readonly PrincipalId[] | undefined,
  callerSet: ReadonlySet<string>,
): boolean {
  if (!acl || acl.length === 0) return false;
  for (let i = 0; i < acl.length; i++) {
    const p = acl[i]!;
    if (p === "public" || callerSet.has(p)) return true;
  }
  return false;
}

function hasPrincipalAccess(
  acl: readonly PrincipalId[] | undefined,
  callerPrincipals: readonly PrincipalId[],
): boolean {
  if (!acl || acl.length === 0) return false;
  const callerSet = new Set<string>(callerPrincipals);
  return hasPrincipalAccessSet(acl, callerSet);
}

function classifyLegacyNode(
  id: string,
  kind: string,
  reinforcements: number,
  defaultPlane: GraphPlaneId,
): { plane: GraphPlaneId; stratum: EpistemicStratum; principalAcl: PrincipalId[] } {
  if (id.startsWith("self:")) {
    return {
      plane: "self_core",
      stratum: kind === "workflow" ? "crystallized_wisdom" : "digested_state",
      principalAcl: ["sugent_self", "owner:M"],
    };
  }
  if (/^(?:goal|commit|guard|res|mem|user|scope):/.test(id)) {
    return {
      plane: "owner_life",
      stratum: id.startsWith("guard:") ? "crystallized_wisdom" : "verified_fact",
      principalAcl: ["owner:M"],
    };
  }
  if (/^(?:rel|duo|crystal|peer):/.test(id)) {
    const parts = id.split(":");
    const sub = parts[1] || "default";
    const plane: GraphPlaneId = id.startsWith("peer:")
      ? `relational:peer:${sub}`
      : id.startsWith("rel:")
        ? `relational:${sub}`
        : `relational:duo:${sub}`;
    const principalAcl: PrincipalId[] = id.startsWith("peer:")
      ? ["owner:M", `peer:${sub}`]
      : ["sugent_self", "owner:M"];
    return {
      plane,
      stratum: id.startsWith("crystal:") ? "crystallized_wisdom" : "verified_fact",
      principalAcl,
    };
  }
  if (/^(?:proj|repo|cap|fde):/.test(id)) {
    const key = id.split(":")[1] || "default";
    return {
      plane: `domain_work:${key}`,
      stratum: kind === "workflow" ? "crystallized_wisdom" : "verified_fact",
      principalAcl: ["sugent_self", "owner:M"],
    };
  }
  if (/^(?:wf|sim):/.test(id)) {
    return {
      plane: "meta_evolution",
      stratum:
        id.startsWith("wf:") && reinforcements >= 3
          ? "crystallized_wisdom"
          : id.startsWith("sim:")
            ? "digested_state"
            : "verified_fact",
      principalAcl: ["sugent_self", "owner:M"],
    };
  }
  return {
    plane: defaultPlane,
    stratum: kind === "workflow" ? "crystallized_wisdom" : "verified_fact",
    principalAcl: defaultPrincipalsForPlane(defaultPlane),
  };
}

class InProcessBM25Index {
  private postings = new Map<string, Map<string, number>>();
  private docLengths = new Map<string, number>();
  private totalLength = 0;

  upsert(docId: string, tokens: string[]): void {
    this.remove(docId);
    if (tokens.length === 0) return;
    this.docLengths.set(docId, tokens.length);
    this.totalLength += tokens.length;
    const tfMap = new Map<string, number>();
    for (const tok of tokens) {
      tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
    }
    for (const [tok, tf] of tfMap.entries()) {
      let docs = this.postings.get(tok);
      if (!docs) {
        docs = new Map<string, number>();
        this.postings.set(tok, docs);
      }
      docs.set(docId, tf);
    }
  }

  remove(docId: string): void {
    const prevLen = this.docLengths.get(docId);
    if (prevLen === undefined) return;
    this.docLengths.delete(docId);
    this.totalLength -= prevLen;
    for (const [tok, docs] of this.postings.entries()) {
      docs.delete(docId);
      if (docs.size === 0) this.postings.delete(tok);
    }
  }

  score(queryTokens: string[]): Map<string, number> {
    const scores = new Map<string, number>();
    const N = this.docLengths.size;
    if (N === 0 || queryTokens.length === 0) return scores;
    const avgdl = Math.max(1, this.totalLength / N);
    const k1 = 1.5;
    const b = 0.75;
    const uniqueTerms = Array.from(new Set(queryTokens));
    for (const term of uniqueTerms) {
      const docs = this.postings.get(term);
      if (!docs) continue;
      const df = docs.size;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      for (const [docId, tf] of docs.entries()) {
        const dl = this.docLengths.get(docId) ?? avgdl;
        const denom = tf + k1 * (1 - b + b * (dl / avgdl));
        const bm25 = idf * ((tf * (k1 + 1)) / denom);
        scores.set(docId, (scores.get(docId) ?? 0) + bm25);
      }
    }
    return scores;
  }
}

function defaultConfidence(stratum: EpistemicStratum): number {
  if (stratum === "crystallized_wisdom") return 0.95;
  if (stratum === "digested_state") return 0.8;
  if (stratum === "verified_fact") return 0.9;
  return 0.6;
}

export class StereoscopicAtlas implements PendingGateStorePort, AtlasKvStorePort {
  readonly rootDir: string;
  readonly isMemory: boolean;
  readonly fts5Enabled: boolean;
  private readonly dbPath: string;
  private readonly snapshotPath: string;
  private readonly db: DatabaseSync;
  private readonly bm25 = new InProcessBM25Index();
  private readonly maxEmbeddingCacheEntries: number;
  private embeddingPort: AtlasEmbeddingPort | undefined;
  private embeddings = new Map<
    string,
    { dim: number; vector: Float32Array; norm: number; modelId: string; updatedAt: string }
  >();
  private stmtBm25: ReturnType<DatabaseSync["prepare"]> | undefined;
  private persistedEmbeddingCount = 0;
  private localLamportClock = 0;
  private snapshotDirty = false;
  private snapshotWriteCount = 0;
  private maxNodeUpdatedMs = -Infinity;
  private nodes = new Map<string, AtlasNode>();
  private edges = new Map<string, AtlasEdge>();
  private closed = false;

  get dbFilePath(): string {
    return this.dbPath;
  }

  constructor(
    rootDirOrMemory: string,
    opts?: { embeddingPort?: AtlasEmbeddingPort; maxEmbeddingCacheEntries?: number },
  ) {
    this.isMemory = rootDirOrMemory === ":memory:";
    this.rootDir = this.isMemory ? ":memory:" : path.resolve(rootDirOrMemory);
    this.dbPath = this.isMemory ? ":memory:" : path.join(this.rootDir, "atlas.db");
    this.snapshotPath = this.isMemory ? "" : path.join(this.rootDir, "atlas-snapshot.json");
    this.embeddingPort = opts?.embeddingPort;
    this.maxEmbeddingCacheEntries = Math.max(
      16,
      Math.trunc(opts?.maxEmbeddingCacheEntries ?? DEFAULT_EMBEDDING_LRU_LIMIT),
    );
    if (!this.isMemory) {
      fs.mkdirSync(this.rootDir, { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(this.dbPath);
    if (!this.isMemory) {
      this.db.exec("PRAGMA journal_mode = WAL;");
      try {
        fs.chmodSync(this.dbPath, 0o600);
      } catch {
        /* ignore */
      }
    }
    this.fts5Enabled = this.initSchema();
    this.loadFromDb();
  }

  getDatabaseHandle(): DatabaseSync {
    return this.db;
  }

  getDatabasePath(): string {
    return this.dbPath;
  }

  attachEmbeddingPort(port: AtlasEmbeddingPort | undefined): void {
    this.embeddingPort = port;
  }

  /**
   * 幂等回填免衰减策略：修复早于 `P9.0c` 几分钟落盘的存量 `gemini:takeout:*` 节点
   * 以及历史 `verified_fact` / `crystallized_wisdom` / 主理人确认节点的 `decay_policy = 'default'` 缺省值。
   */
  backfillNeverDecayNodes(): number {
    const res = this.db
      .prepare(
        `UPDATE atlas_nodes
         SET decay_policy = 'never'
         WHERE decay_policy = 'default'
           AND (
             id LIKE 'gemini:takeout:%'
             OR stratum IN ('verified_fact', 'crystallized_wisdom')
             OR source_trust IN ('owner_confirmed', 'mutual_endorsed')
           )`,
      )
      .run();
    const changed = Number(res.changes ?? 0);
    if (changed > 0 && this.nodes.size > 0) {
      for (const node of this.nodes.values()) {
        if (
          (!node.decayPolicy || node.decayPolicy === "default") &&
          (node.id.startsWith("gemini:takeout:") ||
            node.stratum === "verified_fact" ||
            node.stratum === "crystallized_wisdom" ||
            node.sourceTrust === "owner_confirmed" ||
            node.sourceTrust === "mutual_endorsed")
        ) {
          node.decayPolicy = "never";
        }
      }
    }
    return changed;
  }

  private ensureColumnExists(table: string, column: string, ddlSpec: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddlSpec}`);
    }
  }

  private initSchema(): boolean {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS atlas_nodes (
        id TEXT PRIMARY KEY,
        plane TEXT NOT NULL,
        stratum TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        summary TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        principal_acl_json TEXT NOT NULL,
        reinforcements INTEGER NOT NULL,
        confidence REAL NOT NULL,
        source_trust TEXT NOT NULL,
        pack_id TEXT NOT NULL DEFAULT 'core',
        properties_json TEXT NOT NULL DEFAULT '{}',
        decay_policy TEXT NOT NULL DEFAULT 'default',
        steps_json TEXT,
        skill_gate_status TEXT,
        updated_at TEXT NOT NULL,
        superseded_at TEXT,
        superseded_by TEXT,
        archived_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_atlas_nodes_plane ON atlas_nodes(plane);
      CREATE INDEX IF NOT EXISTS idx_atlas_nodes_stratum ON atlas_nodes(stratum);
      CREATE TABLE IF NOT EXISTS atlas_edges (
        id TEXT PRIMARY KEY,
        plane TEXT NOT NULL,
        from_id TEXT NOT NULL,
        relation TEXT NOT NULL,
        to_id TEXT NOT NULL,
        weight REAL NOT NULL,
        source TEXT NOT NULL,
        pack_id TEXT NOT NULL DEFAULT 'core',
        properties_json TEXT NOT NULL DEFAULT '{}',
        is_membrane_edge INTEGER NOT NULL DEFAULT 0,
        membrane_policy TEXT,
        principal_acl_json TEXT,
        valid_from TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        superseded_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_atlas_edges_from ON atlas_edges(from_id);
      CREATE INDEX IF NOT EXISTS idx_atlas_edges_to ON atlas_edges(to_id);
      CREATE TABLE IF NOT EXISTS atlas_embeddings (
        node_id TEXT PRIMARY KEY,
        dim INTEGER NOT NULL,
        vector_blob BLOB NOT NULL,
        model_id TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS steward_pending_gates (
        gate_id TEXT PRIMARY KEY,
        gate_kind TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        expires_at_ms INTEGER,
        created_at_ms INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_steward_pending_gates_kind ON steward_pending_gates(gate_kind);
      CREATE TABLE IF NOT EXISTS atlas_kv_store (
        namespace TEXT NOT NULL,
        record_key TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        lamport_clock INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (namespace, record_key)
      );
      CREATE TABLE IF NOT EXISTS atlas_sync_changelog (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_kind TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        plane TEXT NOT NULL,
        op TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        lamport_clock INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_atlas_sync_changelog_entity ON atlas_sync_changelog(entity_kind, entity_id);
    `);
    this.ensureColumnExists("atlas_nodes", "pack_id", "TEXT NOT NULL DEFAULT 'core'");
    this.ensureColumnExists("atlas_nodes", "properties_json", "TEXT NOT NULL DEFAULT '{}'");
    this.ensureColumnExists("atlas_nodes", "decay_policy", "TEXT NOT NULL DEFAULT 'default'");
    this.ensureColumnExists("atlas_edges", "pack_id", "TEXT NOT NULL DEFAULT 'core'");
    this.ensureColumnExists("atlas_edges", "properties_json", "TEXT NOT NULL DEFAULT '{}'");
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_atlas_nodes_pack_kind ON atlas_nodes(pack_id, kind);`);
    this.backfillNeverDecayNodes();
    ensureTranscriptTurnsSchema(this.db);
    const maxClockRow = this.db
      .prepare("SELECT COALESCE(MAX(lamport_clock), 0) AS max_clock FROM atlas_sync_changelog")
      .get() as { max_clock?: number } | undefined;
    this.localLamportClock = Number(maxClockRow?.max_clock ?? 0);
    try {
      this.db.exec(
        `CREATE VIRTUAL TABLE IF NOT EXISTS atlas_fts USING fts5(node_id UNINDEXED, search_text, tokenize='unicode61');`,
      );
      return true;
    } catch {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS atlas_search_index (
          node_id TEXT PRIMARY KEY,
          search_text TEXT NOT NULL,
          tokens_json TEXT NOT NULL,
          doc_len INTEGER NOT NULL
        );
      `);
      return false;
    }
  }

  private putEmbeddingLru(
    nodeId: string,
    entry: { dim: number; vector: Float32Array; norm?: number; modelId: string; updatedAt: string },
  ): void {
    if (this.embeddings.has(nodeId)) {
      this.embeddings.delete(nodeId);
    }
    this.embeddings.set(nodeId, {
      dim: entry.dim,
      vector: entry.vector,
      norm: entry.norm ?? computeFloat32Norm(entry.vector),
      modelId: entry.modelId,
      updatedAt: entry.updatedAt,
    });
    while (this.embeddings.size > this.maxEmbeddingCacheEntries) {
      const oldestKey = this.embeddings.keys().next().value;
      if (oldestKey === undefined) break;
      this.embeddings.delete(oldestKey);
    }
  }

  private touchEmbeddingLru(
    nodeId: string,
  ): { dim: number; vector: Float32Array; norm: number; modelId: string; updatedAt: string } | undefined {
    const entry = this.embeddings.get(nodeId);
    if (!entry) return undefined;
    this.embeddings.delete(nodeId);
    this.embeddings.set(nodeId, entry);
    return entry;
  }

  private refreshPersistedEmbeddingCount(): void {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM atlas_embeddings")
      .get() as { cnt?: number } | undefined;
    this.persistedEmbeddingCount = Number(row?.cnt ?? 0);
  }

  getEmbeddingCacheStats(): {
    cachedEntries: number;
    maxEntries: number;
    persistedEntries: number;
  } {
    return {
      cachedEntries: this.embeddings.size,
      maxEntries: this.maxEmbeddingCacheEntries,
      persistedEntries: this.persistedEmbeddingCount,
    };
  }

  getSnapshotWriteCount(): number {
    return this.snapshotWriteCount;
  }

  private loadFromDb(): void {
    const nodeRows = this.db.prepare("SELECT * FROM atlas_nodes").all() as Record<string, unknown>[];
    const edgeRows = this.db.prepare("SELECT * FROM atlas_edges").all() as Record<string, unknown>[];
    for (const row of nodeRows) {
      const node = this.rowToNode(row);
      this.nodes.set(node.id, node);
      if (!node.supersededAt && !node.archivedAt) {
        const meta = getCachedNodeMeta(node);
        if (Number.isFinite(meta.updatedMs) && meta.updatedMs > this.maxNodeUpdatedMs) {
          this.maxNodeUpdatedMs = meta.updatedMs;
        }
        if (!this.fts5Enabled) {
          const searchText = buildSearchText(node);
          this.bm25.upsert(node.id, searchText ? searchText.split(/\s+/).filter(Boolean) : []);
        }
      }
    }
    for (const row of edgeRows) {
      const edge = this.rowToEdge(row);
      this.edges.set(edge.id, edge);
    }
    this.db
      .prepare(
        `DELETE FROM atlas_embeddings
         WHERE node_id NOT IN (
           SELECT id FROM atlas_nodes WHERE superseded_at IS NULL AND archived_at IS NULL
         )`,
      )
      .run();
    this.refreshPersistedEmbeddingCount();
    const embRows = this.db
      .prepare(
        `SELECT node_id, dim, vector_blob, model_id, updated_at
         FROM atlas_embeddings
         ORDER BY updated_at ASC
         LIMIT ?`,
      )
      .all(this.maxEmbeddingCacheEntries) as Record<string, unknown>[];
    for (const row of embRows) {
      const nodeId = String(row.node_id);
      const rawBlob = row.vector_blob;
      if (rawBlob instanceof Uint8Array) {
        const vec = decodeFloat32Blob(rawBlob);
        if (vec.length > 0) {
          this.putEmbeddingLru(nodeId, {
            dim: Number(row.dim) || vec.length,
            vector: vec,
            modelId: String(row.model_id),
            updatedAt: String(row.updated_at),
          });
        }
      }
    }
    if (this.nodes.size === 0 && !this.isMemory && fs.existsSync(this.snapshotPath)) {
      this.hydrateFromSnapshot();
    }
  }

  private hydrateFromSnapshot(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(this.snapshotPath, "utf8")) as {
        nodes?: AtlasNode[];
        edges?: AtlasEdge[];
      };
      this.db.exec("BEGIN");
      try {
        for (const n of raw.nodes ?? []) {
          this.nodes.set(n.id, n);
          this.persistNode(n);
          this.syncSearchIndex(n);
        }
        for (const e of raw.edges ?? []) {
          this.edges.set(e.id, e);
          this.persistEdge(e);
        }
        this.db.exec("COMMIT");
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      }
    } catch {
      /* ignore corrupted snapshot */
    }
  }

  private parsePropertiesJson(raw: unknown): Record<string, unknown> | undefined {
    if (!raw || typeof raw !== "string") return undefined;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      /* ignore invalid properties_json */
    }
    return undefined;
  }

  private rowToNode(row: Record<string, unknown>): AtlasNode {
    const steps = row.steps_json ? (JSON.parse(String(row.steps_json)) as string[]) : undefined;
    const properties = this.parsePropertiesJson(row.properties_json);
    const rawPackId = row.pack_id ? String(row.pack_id) : undefined;
    const rawDecay = row.decay_policy ? String(row.decay_policy) : undefined;
    const decayPolicy: AtlasDecayPolicy | undefined =
      rawDecay === "never" || rawDecay === "episodic_14d" || rawDecay === "belief_60d"
        ? rawDecay
        : undefined;
    return {
      id: String(row.id),
      plane: String(row.plane) as GraphPlaneId,
      stratum: String(row.stratum) as EpistemicStratum,
      kind: String(row.kind) as AtlasNodeKind,
      name: String(row.name),
      summary: String(row.summary),
      tags: JSON.parse(String(row.tags_json)) as string[],
      principalAcl: JSON.parse(String(row.principal_acl_json)) as PrincipalId[],
      reinforcements: Number(row.reinforcements),
      confidence: Number(row.confidence),
      sourceTrust: String(row.source_trust) as SourceTrust,
      ...(rawPackId && rawPackId !== "core" ? { packId: rawPackId } : {}),
      ...(properties ? { properties } : {}),
      ...(decayPolicy ? { decayPolicy } : {}),
      ...(steps?.length ? { steps } : {}),
      ...(row.skill_gate_status ? { skillGateStatus: String(row.skill_gate_status) as SkillGateStatus } : {}),
      updatedAt: String(row.updated_at),
      ...(row.superseded_at ? { supersededAt: String(row.superseded_at) } : {}),
      ...(row.superseded_by ? { supersededBy: String(row.superseded_by) } : {}),
      ...(row.archived_at ? { archivedAt: String(row.archived_at) } : {}),
    };
  }

  private rowToEdge(row: Record<string, unknown>): AtlasEdge {
    const acl = row.principal_acl_json
      ? (JSON.parse(String(row.principal_acl_json)) as PrincipalId[])
      : undefined;
    const properties = this.parsePropertiesJson(row.properties_json);
    const rawPackId = row.pack_id ? String(row.pack_id) : undefined;
    return {
      id: String(row.id),
      plane: String(row.plane) as GraphPlaneId,
      from: String(row.from_id),
      relation: String(row.relation),
      to: String(row.to_id),
      weight: Number(row.weight),
      source: String(row.source),
      ...(rawPackId && rawPackId !== "core" ? { packId: rawPackId } : {}),
      ...(properties ? { properties } : {}),
      ...(Number(row.is_membrane_edge) === 1 ? { isMembraneEdge: true } : {}),
      ...(row.membrane_policy ? { membranePolicy: String(row.membrane_policy) } : {}),
      ...(acl?.length ? { principalAcl: acl } : {}),
      validFrom: String(row.valid_from),
      updatedAt: String(row.updated_at),
      ...(row.superseded_at ? { supersededAt: String(row.superseded_at) } : {}),
    };
  }

  private persistNode(node: AtlasNode): void {
    const meta = getCachedNodeMeta(node);
    if (!node.supersededAt && !node.archivedAt && Number.isFinite(meta.updatedMs) && meta.updatedMs > this.maxNodeUpdatedMs) {
      this.maxNodeUpdatedMs = meta.updatedMs;
    }
    const effectiveDecay =
      node.decayPolicy ?? resolveDefaultDecayPolicy(node.stratum, node.kind);
    this.db
      .prepare(
        `INSERT INTO atlas_nodes (
          id, plane, stratum, kind, name, summary, tags_json, principal_acl_json,
          reinforcements, confidence, source_trust, pack_id, properties_json, decay_policy,
          steps_json, skill_gate_status, updated_at, superseded_at, superseded_by, archived_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          plane=excluded.plane, stratum=excluded.stratum, kind=excluded.kind,
          name=excluded.name, summary=excluded.summary, tags_json=excluded.tags_json,
          principal_acl_json=excluded.principal_acl_json, reinforcements=excluded.reinforcements,
          confidence=excluded.confidence, source_trust=excluded.source_trust,
          pack_id=excluded.pack_id, properties_json=excluded.properties_json,
          decay_policy=excluded.decay_policy,
          steps_json=excluded.steps_json, skill_gate_status=excluded.skill_gate_status,
          updated_at=excluded.updated_at, superseded_at=excluded.superseded_at,
          superseded_by=excluded.superseded_by, archived_at=excluded.archived_at`,
      )
      .run(
        node.id,
        node.plane,
        node.stratum,
        node.kind,
        node.name,
        node.summary,
        JSON.stringify(node.tags),
        JSON.stringify(node.principalAcl),
        node.reinforcements,
        node.confidence,
        node.sourceTrust,
        node.packId || "core",
        node.properties && Object.keys(node.properties).length > 0
          ? JSON.stringify(node.properties)
          : "{}",
        effectiveDecay,
        node.steps?.length ? JSON.stringify(node.steps) : null,
        node.skillGateStatus ?? null,
        node.updatedAt,
        node.supersededAt ?? null,
        node.supersededBy ?? null,
        node.archivedAt ?? null,
      );
    this.appendSyncChangelogInternal(
      "atlas_node",
      node.id,
      node.plane,
      node.supersededAt ? "supersede" : node.archivedAt ? "archive" : "upsert",
      node,
      node.updatedAt,
    );
  }

  private persistEdge(edge: AtlasEdge): void {
    this.db
      .prepare(
        `INSERT INTO atlas_edges (
          id, plane, from_id, relation, to_id, weight, source, pack_id, properties_json,
          is_membrane_edge, membrane_policy, principal_acl_json,
          valid_from, updated_at, superseded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          plane=excluded.plane, from_id=excluded.from_id, relation=excluded.relation,
          to_id=excluded.to_id, weight=excluded.weight, source=excluded.source,
          pack_id=excluded.pack_id, properties_json=excluded.properties_json,
          is_membrane_edge=excluded.is_membrane_edge, membrane_policy=excluded.membrane_policy,
          principal_acl_json=excluded.principal_acl_json, valid_from=excluded.valid_from,
          updated_at=excluded.updated_at, superseded_at=excluded.superseded_at`,
      )
      .run(
        edge.id,
        edge.plane,
        edge.from,
        edge.relation,
        edge.to,
        edge.weight,
        edge.source,
        edge.packId || "core",
        edge.properties && Object.keys(edge.properties).length > 0
          ? JSON.stringify(edge.properties)
          : "{}",
        edge.isMembraneEdge ? 1 : 0,
        edge.membranePolicy ?? null,
        edge.principalAcl?.length ? JSON.stringify(edge.principalAcl) : null,
        edge.validFrom,
        edge.updatedAt,
        edge.supersededAt ?? null,
      );
    this.appendSyncChangelogInternal(
      "atlas_edge",
      edge.id,
      edge.plane,
      edge.supersededAt ? "supersede" : "upsert",
      edge,
      edge.updatedAt,
    );
  }

  private appendSyncChangelogInternal(
    entityKind: AtlasSyncChangelogEntry["entityKind"],
    entityId: string,
    plane: string,
    op: AtlasSyncChangelogEntry["op"],
    payload: unknown,
    updatedAt: string,
    explicitClock?: number,
  ): void {
    this.localLamportClock = Math.max(this.localLamportClock + 1, explicitClock ?? 0);
    this.db
      .prepare(
        `INSERT INTO atlas_sync_changelog (
          entity_kind, entity_id, plane, op, payload_json, lamport_clock, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entityKind,
        entityId,
        plane,
        op,
        JSON.stringify(payload),
        this.localLamportClock,
        updatedAt,
      );
  }

  private removeNodeEmbedding(nodeId: string): void {
    const res = this.db.prepare("DELETE FROM atlas_embeddings WHERE node_id = ?").run(nodeId);
    if (Number(res.changes ?? 0) > 0) {
      this.persistedEmbeddingCount = Math.max(0, this.persistedEmbeddingCount - Number(res.changes));
    }
    this.embeddings.delete(nodeId);
  }

  private buildEmbeddingText(node: AtlasNode): string {
    return `${node.name}\n${node.summary}\n${node.tags.join(" ")}`.trim();
  }

  upsertNodeEmbedding(
    nodeId: string,
    vector: ArrayLike<number>,
    modelId = "byok-embedding",
    nowIso = new Date().toISOString(),
  ): void {
    if (!nodeId || vector.length === 0) return;
    const blob = encodeFloat32Blob(vector);
    const decoded = decodeFloat32Blob(blob);
    const dim = decoded.length;
    if (dim === 0) return;
    const existed = Boolean(
      this.embeddings.has(nodeId) ||
        this.db.prepare("SELECT 1 FROM atlas_embeddings WHERE node_id = ?").get(nodeId),
    );
    this.db
      .prepare(
        `INSERT INTO atlas_embeddings (node_id, dim, vector_blob, model_id, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(node_id) DO UPDATE SET
           dim=excluded.dim, vector_blob=excluded.vector_blob,
           model_id=excluded.model_id, updated_at=excluded.updated_at`,
      )
      .run(nodeId, dim, blob, modelId, nowIso);
    if (!existed) {
      this.persistedEmbeddingCount += 1;
    }
    this.putEmbeddingLru(nodeId, {
      dim,
      vector: decoded,
      modelId,
      updatedAt: nowIso,
    });
  }

  getNodeEmbedding(
    nodeId: string,
  ): { dim: number; vector: Float32Array; modelId: string; updatedAt: string } | undefined {
    const cached = this.touchEmbeddingLru(nodeId);
    if (cached) {
      return {
        dim: cached.dim,
        vector: cached.vector.slice(),
        modelId: cached.modelId,
        updatedAt: cached.updatedAt,
      };
    }
    const row = this.db
      .prepare("SELECT dim, vector_blob, model_id, updated_at FROM atlas_embeddings WHERE node_id = ?")
      .get(nodeId) as Record<string, unknown> | undefined;
    if (!row || !(row.vector_blob instanceof Uint8Array)) return undefined;
    const vec = decodeFloat32Blob(row.vector_blob);
    if (vec.length === 0) return undefined;
    const hydrated = {
      dim: Number(row.dim) || vec.length,
      vector: vec,
      modelId: String(row.model_id),
      updatedAt: String(row.updated_at),
    };
    this.putEmbeddingLru(nodeId, hydrated);
    return {
      dim: hydrated.dim,
      vector: hydrated.vector.slice(),
      modelId: hydrated.modelId,
      updatedAt: hydrated.updatedAt,
    };
  }

  private hasPersistedEmbedding(nodeId: string, requiredModelId?: string): boolean {
    const inMem = this.embeddings.get(nodeId);
    if (inMem) {
      return !requiredModelId || inMem.modelId === requiredModelId;
    }
    const row = this.db
      .prepare("SELECT model_id FROM atlas_embeddings WHERE node_id = ?")
      .get(nodeId) as { model_id?: string } | undefined;
    if (!row) return false;
    return !requiredModelId || row.model_id === requiredModelId;
  }

  async indexMissingEmbeddings(opts?: { limit?: number; modelId?: string }): Promise<{ indexed: number }> {
    const port = this.embeddingPort;
    if (!port || (!port.embedBatch && !port.embedSync)) {
      return { indexed: 0 };
    }
    const limit = Math.max(0, opts?.limit ?? 100);
    if (limit === 0) return { indexed: 0 };
    const targetModelId = opts?.modelId ?? port.modelId ?? "byok-embedding";
    const missing: AtlasNode[] = [];
    for (const node of this.nodes.values()) {
      if (node.supersededAt || node.archivedAt) continue;
      if (this.hasPersistedEmbedding(node.id, opts?.modelId)) {
        continue;
      }
      missing.push(node);
      if (missing.length >= limit) break;
    }
    if (missing.length === 0) return { indexed: 0 };

    const nowIso = new Date().toISOString();
    let indexed = 0;
    if (port.embedBatch) {
      try {
        const texts = missing.map((n) => this.buildEmbeddingText(n));
        const vectors = await port.embedBatch(texts);
        this.db.exec("BEGIN");
        try {
          for (let i = 0; i < missing.length; i++) {
            const vec = vectors[i];
            if (vec && vec.length > 0) {
              this.upsertNodeEmbedding(missing[i]!.id, vec, targetModelId, nowIso);
              indexed += 1;
            }
          }
          this.db.exec("COMMIT");
        } catch (err) {
          this.db.exec("ROLLBACK");
          throw err;
        }
        return { indexed };
      } catch {
        if (!port.embedSync) return { indexed: 0 };
      }
    }

    if (port.embedSync) {
      this.db.exec("BEGIN");
      try {
        for (const node of missing) {
          try {
            const vec = port.embedSync(this.buildEmbeddingText(node));
            if (vec && vec.length > 0) {
              this.upsertNodeEmbedding(node.id, vec, targetModelId, nowIso);
              indexed += 1;
            }
          } catch {
            /* graceful skip on offline / transient embedding error */
          }
        }
        this.db.exec("COMMIT");
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      }
    }
    return { indexed };
  }

  private removeFromSearchIndex(nodeId: string): void {
    if (this.fts5Enabled) {
      this.db.prepare("DELETE FROM atlas_fts WHERE node_id = ?").run(nodeId);
    } else {
      this.db.prepare("DELETE FROM atlas_search_index WHERE node_id = ?").run(nodeId);
      this.bm25.remove(nodeId);
    }
    this.removeNodeEmbedding(nodeId);
  }

  private syncSearchIndex(node: AtlasNode, isUpdate = true): void {
    if (node.supersededAt || node.archivedAt) {
      if (isUpdate) {
        this.removeFromSearchIndex(node.id);
      }
      return;
    }
    getCachedNodeMeta(node);
    const searchText = buildSearchText(node);
    const tokens = searchText ? searchText.split(/\s+/).filter(Boolean) : [];
    if (this.fts5Enabled) {
      if (isUpdate) {
        this.db.prepare("DELETE FROM atlas_fts WHERE node_id = ?").run(node.id);
      }
      this.db.prepare("INSERT INTO atlas_fts (node_id, search_text) VALUES (?, ?)").run(node.id, searchText);
    } else {
      this.db
        .prepare(
          `INSERT INTO atlas_search_index (node_id, search_text, tokens_json, doc_len)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(node_id) DO UPDATE SET
             search_text=excluded.search_text, tokens_json=excluded.tokens_json, doc_len=excluded.doc_len`,
        )
        .run(node.id, searchText, JSON.stringify(tokens), tokens.length);
      this.bm25.upsert(node.id, tokens);
    }
    if (this.embeddingPort?.embedSync) {
      try {
        const vec = this.embeddingPort.embedSync(this.buildEmbeddingText(node));
        if (vec && vec.length > 0) {
          this.upsertNodeEmbedding(
            node.id,
            vec,
            this.embeddingPort.modelId ?? "byok-embedding",
            node.updatedAt,
          );
        }
      } catch {
        /* graceful offline fallback */
      }
    }
  }

  exportSnapshotToDisk(): string | undefined {
    if (this.isMemory) return undefined;
    fs.mkdirSync(this.rootDir, { recursive: true, mode: 0o700 });
    const payload = this.snapshot();
    const tmp = `${this.snapshotPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload) + "\n", { mode: 0o600 });
    fs.renameSync(tmp, this.snapshotPath);
    this.snapshotDirty = false;
    this.snapshotWriteCount += 1;
    try {
      fs.chmodSync(this.dbPath, 0o600);
      fs.chmodSync(this.snapshotPath, 0o600);
    } catch {
      /* ignore */
    }
    return this.snapshotPath;
  }

  upsertPendingGate(
    gateId: string,
    gateKind: string,
    payload: unknown,
    expiresAtMs?: number,
    nowMs = Date.now(),
  ): void {
    const existing = this.db
      .prepare("SELECT created_at_ms FROM steward_pending_gates WHERE gate_id = ?")
      .get(gateId) as { created_at_ms?: number } | undefined;
    const createdAtMs = Number(existing?.created_at_ms ?? nowMs);
    this.db
      .prepare(
        `INSERT INTO steward_pending_gates (
          gate_id, gate_kind, payload_json, expires_at_ms, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(gate_id) DO UPDATE SET
          gate_kind=excluded.gate_kind,
          payload_json=excluded.payload_json,
          expires_at_ms=excluded.expires_at_ms,
          updated_at_ms=excluded.updated_at_ms`,
      )
      .run(
        gateId,
        gateKind,
        JSON.stringify(payload ?? {}),
        expiresAtMs !== undefined ? Math.trunc(expiresAtMs) : null,
        Math.trunc(createdAtMs),
        Math.trunc(nowMs),
      );
  }

  getPendingGate<TPayload = unknown>(gateId: string): PendingGateRecord<TPayload> | undefined {
    const row = this.db
      .prepare(
        `SELECT gate_id, gate_kind, payload_json, expires_at_ms, created_at_ms, updated_at_ms
         FROM steward_pending_gates WHERE gate_id = ?`,
      )
      .get(gateId) as Record<string, unknown> | undefined;
    if (!row) return undefined;
    return {
      gateId: String(row.gate_id),
      gateKind: String(row.gate_kind),
      payload: JSON.parse(String(row.payload_json)) as TPayload,
      ...(row.expires_at_ms !== null && row.expires_at_ms !== undefined
        ? { expiresAtMs: Number(row.expires_at_ms) }
        : {}),
      createdAtMs: Number(row.created_at_ms),
      updatedAtMs: Number(row.updated_at_ms),
    };
  }

  listPendingGates<TPayload = unknown>(gateKind?: string): PendingGateRecord<TPayload>[] {
    const rows = (gateKind
      ? this.db
          .prepare(
            `SELECT gate_id, gate_kind, payload_json, expires_at_ms, created_at_ms, updated_at_ms
             FROM steward_pending_gates WHERE gate_kind = ? ORDER BY created_at_ms ASC`,
          )
          .all(gateKind)
      : this.db
          .prepare(
            `SELECT gate_id, gate_kind, payload_json, expires_at_ms, created_at_ms, updated_at_ms
             FROM steward_pending_gates ORDER BY created_at_ms ASC`,
          )
          .all()) as Record<string, unknown>[];
    return rows.map((row) => ({
      gateId: String(row.gate_id),
      gateKind: String(row.gate_kind),
      payload: JSON.parse(String(row.payload_json)) as TPayload,
      ...(row.expires_at_ms !== null && row.expires_at_ms !== undefined
        ? { expiresAtMs: Number(row.expires_at_ms) }
        : {}),
      createdAtMs: Number(row.created_at_ms),
      updatedAtMs: Number(row.updated_at_ms),
    }));
  }

  deletePendingGate(gateId: string): boolean {
    const res = this.db.prepare("DELETE FROM steward_pending_gates WHERE gate_id = ?").run(gateId);
    return Number(res.changes ?? 0) > 0;
  }

  close(): void {
    if (this.closed) return;
    if (this.snapshotDirty) {
      try {
        this.exportSnapshotToDisk();
      } catch {
        /* ignore snapshot flush failure on close */
      }
    }
    this.closed = true;
    this.db.close();
  }

  getNode(id: string): AtlasNode | undefined {
    return this.nodes.get(id);
  }

  getEdge(id: string): AtlasEdge | undefined {
    return this.edges.get(id);
  }

  allNodes(opts?: { includeSuperseded?: boolean; plane?: GraphPlaneId }): AtlasNode[] {
    const includeSuperseded = Boolean(opts?.includeSuperseded);
    return Array.from(this.nodes.values()).filter((n) => {
      if (!includeSuperseded && (n.supersededAt || n.archivedAt)) return false;
      if (opts?.plane && n.plane !== opts.plane) return false;
      return true;
    });
  }

  /** 按平面前缀与认知阶直接取最近若干活跃节点，避免大库每轮全量拷贝数组。 */
  listRecentNodes(opts?: {
    planePrefix?: string;
    strata?: readonly EpistemicStratum[];
    limit?: number;
    includeSuperseded?: boolean;
  }): AtlasNode[] {
    const includeSuperseded = Boolean(opts?.includeSuperseded);
    const planePrefix = opts?.planePrefix;
    const strataSet = opts?.strata?.length ? new Set<EpistemicStratum>(opts.strata) : null;
    const limit = Math.max(0, Math.trunc(opts?.limit ?? 16));
    if (limit === 0) return [];
    const matched: AtlasNode[] = [];
    for (const n of this.nodes.values()) {
      if (!includeSuperseded && (n.supersededAt || n.archivedAt)) continue;
      if (planePrefix && !n.plane.startsWith(planePrefix)) continue;
      if (strataSet && !strataSet.has(n.stratum)) continue;
      matched.push(n);
    }
    return matched.length <= limit ? matched : matched.slice(-limit);
  }

  activeEdges(plane?: GraphPlaneId): AtlasEdge[] {
    return Array.from(this.edges.values()).filter(
      (e) => !e.supersededAt && (!plane || e.plane === plane),
    );
  }

  allEdges(): AtlasEdge[] {
    return Array.from(this.edges.values());
  }

  snapshot(): { version: 2; updatedAt: string; nodes: AtlasNode[]; edges: AtlasEdge[] } {
    return {
      version: 2,
      updatedAt: new Date().toISOString(),
      nodes: Array.from(this.nodes.values()),
      edges: Array.from(this.edges.values()),
    };
  }

  private buildMergedNode(
    input: AtlasNodeInput,
    now: string,
    writeAuthority: AtlasWriteAuthority = "kernel_trusted",
    compartment?: ExecutionCompartment,
    originChannel?: string,
  ): AtlasNode {
    const existing = this.nodes.get(input.id.trim());
    const isLowTrustWriter =
      writeAuthority === "external_ingested" || writeAuthority === "digester_inferred";
    const defaultSourceTrust: SourceTrust =
      writeAuthority === "external_ingested"
        ? "external_untrusted"
        : writeAuthority === "digester_inferred"
          ? "llm_inferred"
          : "owner_confirmed";
    const stratum: EpistemicStratum = input.stratum ?? existing?.stratum ?? "verified_fact";
    const principalAcl: PrincipalId[] =
      input.principalAcl && input.principalAcl.length > 0
        ? Array.from(new Set(input.principalAcl))
        : existing?.principalAcl && existing.principalAcl.length > 0
          ? existing.principalAcl
          : isLowTrustWriter && input.plane === "owner_life"
            ? ["owner:M"]
            : defaultPrincipalsForPlane(input.plane);
    const gateStatus = input.skillGateStatus ?? existing?.skillGateStatus;
    const steps = input.steps ?? existing?.steps;
    const packId = input.packId ?? existing?.packId;
    const existingOrigin =
      typeof existing?.properties?.originChannel === "string" && existing.properties.originChannel.trim()
        ? existing.properties.originChannel.trim()
        : undefined;
    const boundOrigin = existingOrigin ?? input.originChannel?.trim() ?? originChannel?.trim();
    const boundCompartment =
      input.compartment ??
      (typeof existing?.properties?.compartment === "string" ? existing.properties.compartment : undefined) ??
      compartment;
    const mergedProps: Record<string, unknown> = {
      ...(existing?.properties ?? {}),
      ...(input.properties ?? {}),
      ...(boundCompartment ? { compartment: boundCompartment } : {}),
      ...(boundOrigin ? { originChannel: boundOrigin } : {}),
    };
    const properties = Object.keys(mergedProps).length > 0 ? mergedProps : undefined;
    const decayPolicy = input.decayPolicy ?? existing?.decayPolicy;
    return {
      id: input.id.trim(),
      plane: input.plane,
      stratum,
      kind: input.kind,
      name: input.name.trim(),
      summary: input.summary.trim(),
      tags: Array.from(new Set([...(existing?.tags ?? []), ...(input.tags ?? [])])),
      principalAcl,
      reinforcements: (existing?.reinforcements ?? 0) + (input.reinforcements ?? 1),
      confidence: input.confidence ?? existing?.confidence ?? defaultConfidence(stratum),
      sourceTrust: input.sourceTrust ?? existing?.sourceTrust ?? defaultSourceTrust,
      ...(packId && packId !== "core" ? { packId } : {}),
      ...(properties && Object.keys(properties).length > 0 ? { properties } : {}),
      ...(decayPolicy && decayPolicy !== "default" ? { decayPolicy } : {}),
      ...(steps?.length ? { steps } : {}),
      ...(gateStatus ? { skillGateStatus: gateStatus } : {}),
      updatedAt: now,
      ...(input.archivedAt ? { archivedAt: input.archivedAt } : {}),
    };
  }

  private static isProtectedPersonalPlane(plane: string | undefined): boolean {
    if (!plane) return false;
    return (
      plane === "owner_life" ||
      plane === "self_core" ||
      plane === "relational" ||
      plane.startsWith("relational:")
    );
  }

  private validateDelta(
    delta: AtlasDelta,
    now: string,
    writeAuthority: AtlasWriteAuthority,
    compartment?: ExecutionCompartment,
    originChannel?: string,
  ): Map<string, AtlasNode> {
    const isLowTrustWriter =
      writeAuthority === "external_ingested" || writeAuthority === "digester_inferred";
    const projectedNodes = new Map<string, AtlasNode>(this.nodes);
    const deltaCompartment = compartment ?? delta.compartment;
    const deltaOriginChannel = originChannel ?? delta.originChannel;

    for (const input of delta.nodes ?? []) {
      const nodeCompartment =
        input.compartment ??
        (typeof input.properties?.compartment === "string"
          ? (input.properties.compartment as ExecutionCompartment)
          : undefined) ??
        deltaCompartment;
      if (nodeCompartment === "dev_ops" && StereoscopicAtlas.isProtectedPersonalPlane(input.plane)) {
        throw new AtlasError(
          "COMPARTMENT_ORTHOGONAL_DENY",
          `Compartment 'dev_ops' is strictly orthogonal and cannot write to plane '${input.plane}' (node ${input.id})`,
        );
      }
      const propText = input.properties ? JSON.stringify(input.properties) : "";
      const secretText = `${input.name}\n${input.summary}\n${(input.tags ?? []).join(" ")}\n${(input.steps ?? []).join(" ")}\n${propText}`;
      if (looksSecret(secretText)) {
        throw new AtlasError("ATLAS_SECRET_REJECTED", `Refused secret-like content in node ${input.id}`);
      }

      const trimmedId = input.id.trim();
      const existing = this.nodes.get(trimmedId);
      if (isLowTrustWriter) {
        if (input.sourceTrust && HIGH_TRUST_SOURCES.has(input.sourceTrust)) {
          throw new AtlasError(
            "ATLAS_WRITE_AUTHORITY_VIOLATION",
            `Low-trust writer (${writeAuthority}) cannot claim high sourceTrust '${input.sourceTrust}' on node ${trimmedId}`,
          );
        }
        if (
          writeAuthority === "external_ingested" &&
          (input.plane === "self_core" ||
            input.plane === "meta_evolution" ||
            input.stratum === "verified_fact" ||
            input.stratum === "crystallized_wisdom" ||
            input.kind === "guardrail" ||
            input.kind === "tombstone")
        ) {
          throw new AtlasError(
            "ATLAS_WRITE_AUTHORITY_VIOLATION",
            `External writer cannot directly create ${input.plane}/${input.kind}/${input.stratum} node ${trimmedId}`,
          );
        }
        if (
          writeAuthority === "external_ingested" &&
          input.principalAcl?.some(
            (p) => p === "public" || p.startsWith("partner:") || p.startsWith("peer:"),
          )
        ) {
          throw new AtlasError(
            "ATLAS_WRITE_AUTHORITY_VIOLATION",
            `External writer cannot widen principalAcl to external/partner/public on node ${trimmedId}`,
          );
        }
        if (existing) {
          if (
            HIGH_TRUST_SOURCES.has(existing.sourceTrust) ||
            existing.stratum === "crystallized_wisdom" ||
            existing.kind === "guardrail" ||
            existing.kind === "tombstone"
          ) {
            throw new AtlasError(
              "ATLAS_WRITE_AUTHORITY_VIOLATION",
              `Low-trust writer (${writeAuthority}) cannot overwrite protected node ${trimmedId}`,
            );
          }
          if (input.principalAcl && input.principalAcl.length > 0) {
            const existingAclSet = new Set<string>(existing.principalAcl);
            if (input.principalAcl.some((p) => !existingAclSet.has(p))) {
              throw new AtlasError(
                "ATLAS_WRITE_AUTHORITY_VIOLATION",
                `Low-trust writer (${writeAuthority}) cannot widen principalAcl on existing node ${trimmedId}`,
              );
            }
          }
        }
      }

      projectedNodes.set(
        trimmedId,
        this.buildMergedNode(input, now, writeAuthority, deltaCompartment, deltaOriginChannel),
      );
    }

    for (const edge of delta.edges ?? []) {
      const edgePropText = edge.properties ? JSON.stringify(edge.properties) : "";
      if (looksSecret(`${edge.relation} ${edge.source} ${edge.membranePolicy ?? ""} ${edgePropText}`)) {
        throw new AtlasError("ATLAS_SECRET_REJECTED", `Refused secret-like content in edge ${edge.from}->${edge.to}`);
      }
      if (edge.membranePolicy && !ALLOWED_MEMBRANE_POLICIES.has(edge.membranePolicy)) {
        throw new AtlasError(
          "ATLAS_WRITE_AUTHORITY_VIOLATION",
          `Disallowed membranePolicy '${edge.membranePolicy}' on edge ${edge.from}->${edge.to}`,
        );
      }
      const fromNode = projectedNodes.get(edge.from);
      const toNode = projectedNodes.get(edge.to);
      if (
        deltaCompartment === "dev_ops" &&
        (StereoscopicAtlas.isProtectedPersonalPlane(edge.plane) ||
          StereoscopicAtlas.isProtectedPersonalPlane(fromNode?.plane) ||
          StereoscopicAtlas.isProtectedPersonalPlane(toNode?.plane))
      ) {
        throw new AtlasError(
          "COMPARTMENT_ORTHOGONAL_DENY",
          `Compartment 'dev_ops' is strictly orthogonal and cannot write edge touching protected plane (${edge.from} -> ${edge.to})`,
        );
      }
      const isCrossPlane =
        Boolean(edge.isMembraneEdge) || Boolean(fromNode && toNode && fromNode.plane !== toNode.plane);
      if (
        isLowTrustWriter &&
        (Boolean(edge.membranePolicy) || (isCrossPlane && !isOwnerOnlyProvenanceEdge(edge)))
      ) {
        throw new AtlasError(
          "ATLAS_WRITE_AUTHORITY_VIOLATION",
          `Low-trust writer (${writeAuthority}) cannot create cross-plane or membrane edge (${edge.from} -> ${edge.to})`,
        );
      }
      if (
        isCrossPlane &&
        !isOwnerOnlyProvenanceEdge(edge) &&
        (fromNode?.stratum === "raw_episodic" || toNode?.stratum === "raw_episodic")
      ) {
        throw new AtlasError(
          "ATLAS_RAW_MEMBRANE_FORBIDDEN",
          `Cannot create cross-plane or membrane edge involving raw_episodic node (${edge.from} -> ${edge.to})`,
        );
      }
    }
    for (const input of delta.nodes ?? []) {
      const merged = projectedNodes.get(input.id.trim())!;
      if (merged.stratum !== "raw_episodic" || !this.nodes.has(merged.id)) continue;
      for (const edge of this.edges.values()) {
        if (edge.supersededAt || (edge.from !== merged.id && edge.to !== merged.id)) continue;
        const fromN = projectedNodes.get(edge.from);
        const toN = projectedNodes.get(edge.to);
        if (
          (edge.isMembraneEdge || (fromN && toN && fromN.plane !== toN.plane)) &&
          !isOwnerOnlyProvenanceEdge(edge)
        ) {
          throw new AtlasError("ATLAS_RAW_MEMBRANE_FORBIDDEN", `Node ${merged.id} has active membrane edge`);
        }
      }
    }
    return projectedNodes;
  }

  private markNodeSuperseded(nodeId: string, supersededBy: string | undefined, now: string): boolean {
    const node = this.nodes.get(nodeId);
    if (!node || node.supersededAt) return false;
    node.supersededAt = now;
    if (supersededBy) node.supersededBy = supersededBy;
    node.updatedAt = now;
    this.persistNode(node);
    this.removeFromSearchIndex(node.id);
    return true;
  }

  private hasActiveEdges(nodeId: string): boolean {
    for (const e of this.edges.values()) {
      if (!e.supersededAt && (e.from === nodeId || e.to === nodeId)) return true;
    }
    return false;
  }

  applyDelta(
    delta: AtlasDelta,
    nowOrOpts: string | AtlasApplyDeltaOptions = new Date().toISOString(),
    maybeOpts?: AtlasApplyDeltaOptions,
  ): { upsertedNodes: number; upsertedEdges: number; supersededNodes: number; supersededEdges: number } {
    const now = typeof nowOrOpts === "string" ? nowOrOpts : new Date().toISOString();
    const opts = typeof nowOrOpts === "string" ? maybeOpts : nowOrOpts;
    const writeAuthority = opts?.writeAuthority ?? delta.writeAuthority ?? "kernel_trusted";
    const compartment = opts?.compartment ?? delta.compartment;
    const originChannel = opts?.originChannel ?? delta.originChannel;
    const projectedNodes = this.validateDelta(delta, now, writeAuthority, compartment, originChannel);
    let upsertedNodes = 0;
    let upsertedEdges = 0;
    let supersededNodes = 0;
    let supersededEdges = 0;
    const orphanCandidates = new Map<string, string>();
    const explicitSupersedes = new Map<string, string>();

    this.db.exec("BEGIN");
    try {
      for (const input of delta.nodes ?? []) {
        const merged = projectedNodes.get(input.id.trim())!;
        const hadExisting = this.nodes.has(merged.id);
        this.nodes.set(merged.id, merged);
        this.persistNode(merged);
        this.syncSearchIndex(merged, hadExisting);
        upsertedNodes++;
      }
      for (const edgeInput of delta.edges ?? []) {
        if (edgeInput.exclusive) {
          for (const existingEdge of this.edges.values()) {
            if (
              !existingEdge.supersededAt &&
              existingEdge.from === edgeInput.from &&
              existingEdge.relation === edgeInput.relation &&
              existingEdge.to !== edgeInput.to
            ) {
              existingEdge.supersededAt = now;
              existingEdge.updatedAt = now;
              this.persistEdge(existingEdge);
              supersededEdges++;
              orphanCandidates.set(existingEdge.to, edgeInput.to);
            }
          }
        }
        if (edgeInput.supersedeNodeId) {
          explicitSupersedes.set(edgeInput.supersedeNodeId, edgeInput.to);
        }
        const fromNode = this.nodes.get(edgeInput.from);
        const toNode = this.nodes.get(edgeInput.to);
        const crossPlane = Boolean(fromNode && toNode && fromNode.plane !== toNode.plane);
        const isMembrane = Boolean(edgeInput.isMembraneEdge) || (crossPlane && !isOwnerOnlyProvenanceEdge(edgeInput));
        const plane: GraphPlaneId = edgeInput.plane ?? fromNode?.plane ?? toNode?.plane ?? "owner_life";
        const edgeId = `${edgeInput.from}--${edgeInput.relation}-->${edgeInput.to}`;
        const existing = this.edges.get(edgeId);
        const packId = edgeInput.packId ?? existing?.packId;
        const properties =
          edgeInput.properties || existing?.properties
            ? { ...(existing?.properties ?? {}), ...(edgeInput.properties ?? {}) }
            : undefined;
        const edge: AtlasEdge = {
          id: edgeId,
          plane,
          from: edgeInput.from,
          relation: edgeInput.relation,
          to: edgeInput.to,
          weight: edgeInput.weight ?? (existing ? existing.weight + 1 : 1),
          source: edgeInput.source,
          ...(packId && packId !== "core" ? { packId } : {}),
          ...(properties && Object.keys(properties).length > 0 ? { properties } : {}),
          ...(isMembrane ? { isMembraneEdge: true } : {}),
          ...(edgeInput.membranePolicy ? { membranePolicy: edgeInput.membranePolicy } : {}),
          ...(edgeInput.principalAcl?.length ? { principalAcl: Array.from(new Set(edgeInput.principalAcl)) } : {}),
          validFrom: existing?.validFrom ?? now,
          updatedAt: now,
        };
        this.edges.set(edgeId, edge);
        this.persistEdge(edge);
        upsertedEdges++;
      }
      for (const [nodeId, newTo] of explicitSupersedes.entries()) {
        if (this.markNodeSuperseded(nodeId, newTo, now)) supersededNodes++;
      }
      for (const [oldTo, newTo] of orphanCandidates.entries()) {
        if (!explicitSupersedes.has(oldTo) && !this.hasActiveEdges(oldTo)) {
          if (this.markNodeSuperseded(oldTo, newTo, now)) supersededNodes++;
        }
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    if (upsertedNodes > 0 || upsertedEdges > 0 || supersededNodes > 0 || supersededEdges > 0) {
      this.snapshotDirty = true;
    }
    return { upsertedNodes, upsertedEdges, supersededNodes, supersededEdges };
  }

  removeEdge(edgeId: string, now = new Date().toISOString()): boolean {
    const existing = this.edges.get(edgeId);
    if (!existing || existing.supersededAt) return false;
    this.db.exec("BEGIN");
    try {
      existing.supersededAt = now;
      existing.updatedAt = now;
      this.persistEdge(existing);
      if (!this.hasActiveEdges(existing.to)) {
        this.markNodeSuperseded(existing.to, undefined, now);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    this.snapshotDirty = true;
    return true;
  }

  supersedeNode(nodeId: string, supersededBy?: string, now = new Date().toISOString()): boolean {
    const existing = this.nodes.get(nodeId);
    if (!existing || existing.supersededAt) return false;
    this.db.exec("BEGIN");
    try {
      this.markNodeSuperseded(nodeId, supersededBy, now);
      for (const e of this.edges.values()) {
        if (!e.supersededAt && (e.from === nodeId || e.to === nodeId)) {
          e.supersededAt = now;
          e.updatedAt = now;
          this.persistEdge(e);
        }
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    this.snapshotDirty = true;
    return true;
  }

  archiveNode(nodeId: string, now = new Date().toISOString()): boolean {
    const node = this.nodes.get(nodeId);
    if (!node || node.archivedAt) return false;
    this.db.exec("BEGIN");
    try {
      node.archivedAt = now;
      node.updatedAt = now;
      this.persistNode(node);
      this.removeFromSearchIndex(node.id);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    this.snapshotDirty = true;
    return true;
  }

  promoteNodeStratum(
    nodeId: string,
    stratum: EpistemicStratum,
    opts?: { sourceTrust?: SourceTrust; confidence?: number; nowIso?: string },
  ): AtlasNode | undefined {
    const existing = this.nodes.get(nodeId);
    if (!existing || existing.supersededAt || existing.archivedAt) return undefined;
    const now = opts?.nowIso ?? new Date().toISOString();
    const updated: AtlasNode = {
      ...existing,
      stratum,
      confidence: Math.max(existing.confidence, opts?.confidence ?? defaultConfidence(stratum)),
      ...(opts?.sourceTrust ? { sourceTrust: opts.sourceTrust } : {}),
      updatedAt: now,
    };
    this.db.exec("BEGIN");
    try {
      this.nodes.set(updated.id, updated);
      this.persistNode(updated);
      this.syncSearchIndex(updated);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    this.snapshotDirty = true;
    return updated;
  }

  importLosslessSnapshot(snapshot: {
    nodes: readonly AtlasNode[];
    edges: readonly AtlasEdge[];
  }): { importedNodes: number; importedEdges: number } {
    const projectedNodes = new Map<string, AtlasNode>(this.nodes);
    const preparedNodes: AtlasNode[] = [];
    for (const n of snapshot.nodes ?? []) {
      const secretText = `${n.name}\n${n.summary}\n${(n.tags ?? []).join(" ")}\n${(n.steps ?? []).join(" ")}`;
      if (looksSecret(secretText)) {
        throw new AtlasError("ATLAS_SECRET_REJECTED", `Refused secret-like content in snapshot node ${n.id}`);
      }
      const existing = this.nodes.get(n.id);
      const keepLocalTombstone =
        Boolean(existing && (existing.supersededAt || existing.archivedAt)) &&
        Boolean(existing && existing.updatedAt > n.updatedAt);
      const cloned: AtlasNode = {
        id: n.id,
        plane: n.plane,
        stratum: n.stratum,
        kind: n.kind,
        name: n.name,
        summary: n.summary,
        tags: Array.from(new Set(n.tags ?? [])),
        principalAcl:
          n.principalAcl && n.principalAcl.length > 0
            ? Array.from(new Set(n.principalAcl))
            : defaultPrincipalsForPlane(n.plane),
        reinforcements: n.reinforcements,
        confidence: n.confidence,
        sourceTrust: n.sourceTrust,
        ...(n.packId && n.packId !== "core" ? { packId: n.packId } : {}),
        ...(n.properties && Object.keys(n.properties).length > 0 ? { properties: { ...n.properties } } : {}),
        ...(n.decayPolicy && n.decayPolicy !== "default" ? { decayPolicy: n.decayPolicy } : {}),
        ...(n.steps?.length ? { steps: [...n.steps] } : {}),
        ...(n.skillGateStatus ? { skillGateStatus: n.skillGateStatus } : {}),
        updatedAt: keepLocalTombstone && existing ? existing.updatedAt : n.updatedAt,
        ...(n.supersededAt
          ? { supersededAt: n.supersededAt }
          : keepLocalTombstone && existing?.supersededAt
            ? { supersededAt: existing.supersededAt }
            : {}),
        ...(n.supersededBy
          ? { supersededBy: n.supersededBy }
          : keepLocalTombstone && existing?.supersededBy
            ? { supersededBy: existing.supersededBy }
            : {}),
        ...(n.archivedAt
          ? { archivedAt: n.archivedAt }
          : keepLocalTombstone && existing?.archivedAt
            ? { archivedAt: existing.archivedAt }
            : {}),
      };
      preparedNodes.push(cloned);
      projectedNodes.set(cloned.id, cloned);
    }

    const preparedEdges: AtlasEdge[] = [];
    for (const e of snapshot.edges ?? []) {
      if (looksSecret(`${e.relation} ${e.source} ${e.membranePolicy ?? ""}`)) {
        throw new AtlasError("ATLAS_SECRET_REJECTED", `Refused secret-like content in snapshot edge ${e.from}->${e.to}`);
      }
      if (e.membranePolicy && !ALLOWED_MEMBRANE_POLICIES.has(e.membranePolicy)) {
        throw new AtlasError(
          "ATLAS_WRITE_AUTHORITY_VIOLATION",
          `Disallowed membranePolicy '${e.membranePolicy}' in snapshot edge ${e.from}->${e.to}`,
        );
      }
      const fromNode = projectedNodes.get(e.from);
      const toNode = projectedNodes.get(e.to);
      const isCrossPlane =
        Boolean(e.isMembraneEdge) || Boolean(fromNode && toNode && fromNode.plane !== toNode.plane);
      if (
        !e.supersededAt &&
        isCrossPlane &&
        !isOwnerOnlyProvenanceEdge(e) &&
        (fromNode?.stratum === "raw_episodic" || toNode?.stratum === "raw_episodic")
      ) {
        throw new AtlasError(
          "ATLAS_RAW_MEMBRANE_FORBIDDEN",
          `Cannot import cross-plane or membrane edge involving raw_episodic node (${e.from} -> ${e.to})`,
        );
      }
      const edgeId = e.id || `${e.from}--${e.relation}-->${e.to}`;
      const existingEdge = this.edges.get(edgeId);
      const keepEdgeTombstone =
        Boolean(existingEdge?.supersededAt) && Boolean(existingEdge && existingEdge.updatedAt > e.updatedAt);
      const clonedEdge: AtlasEdge = {
        id: edgeId,
        plane: e.plane ?? fromNode?.plane ?? toNode?.plane ?? "owner_life",
        from: e.from,
        relation: e.relation,
        to: e.to,
        weight: e.weight,
        source: e.source,
        ...(e.packId && e.packId !== "core" ? { packId: e.packId } : {}),
        ...(e.properties && Object.keys(e.properties).length > 0 ? { properties: { ...e.properties } } : {}),
        ...(e.isMembraneEdge ? { isMembraneEdge: true } : {}),
        ...(e.membranePolicy ? { membranePolicy: e.membranePolicy } : {}),
        ...(e.principalAcl?.length ? { principalAcl: Array.from(new Set(e.principalAcl)) } : {}),
        validFrom: e.validFrom,
        updatedAt: keepEdgeTombstone && existingEdge ? existingEdge.updatedAt : e.updatedAt,
        ...(e.supersededAt
          ? { supersededAt: e.supersededAt }
          : keepEdgeTombstone && existingEdge?.supersededAt
            ? { supersededAt: existingEdge.supersededAt }
            : {}),
      };
      preparedEdges.push(clonedEdge);
    }

    let importedNodes = 0;
    let importedEdges = 0;
    this.db.exec("BEGIN");
    try {
      for (const node of preparedNodes) {
        this.nodes.set(node.id, node);
        this.persistNode(node);
        this.syncSearchIndex(node);
        importedNodes += 1;
      }
      for (const edge of preparedEdges) {
        this.edges.set(edge.id, edge);
        this.persistEdge(edge);
        importedEdges += 1;
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    if (importedNodes > 0 || importedEdges > 0) {
      this.snapshotDirty = true;
    }
    return { importedNodes, importedEdges };
  }

  traceEpisodeProvenance(
    nodeId: string,
    opts?: {
      callerPrincipals?: readonly PrincipalId[];
      maxDepth?: number;
      lookupTranscript?: (
        hint: EpisodeProvenanceLookupHint,
      ) => Array<{ atIso: string; channel: string; role: string; snippet: string; episodeId?: string }>;
    },
  ): EpisodeProvenanceResult {
    const callerPrincipals = opts?.callerPrincipals ?? DEFAULT_CALLER_PRINCIPALS;
    if (!callerPrincipals.includes("owner:M")) {
      return {
        allowed: false,
        errorCode: "PROVENANCE_OWNER_ONLY",
        chain: [],
        episodeNodes: [],
        transcriptSnippets: [],
      };
    }

    const startNode = this.nodes.get(nodeId);
    if (!startNode || !hasPrincipalAccess(startNode.principalAcl, callerPrincipals)) {
      return {
        allowed: true,
        chain: [],
        episodeNodes: [],
        transcriptSnippets: [],
      };
    }

    const maxDepth = Math.max(0, opts?.maxDepth ?? 4);
    const provenanceRelations = new Set(["derived_from_episode", "synthesized_from", "supersedes"]);
    const visitedIds = new Set<string>([startNode.id]);
    const chain: AtlasNode[] = [startNode];
    let queue: string[] = [startNode.id];

    for (let depth = 0; depth < maxDepth && queue.length > 0; depth++) {
      const nextQueue: string[] = [];
      for (const curId of queue) {
        for (const edge of this.edges.values()) {
          if (!provenanceRelations.has(edge.relation)) continue;
          if (edge.principalAcl?.length && !hasPrincipalAccess(edge.principalAcl, callerPrincipals)) continue;

          let targetId: string | undefined;
          if (edge.from === curId) {
            targetId = edge.to;
          } else if (edge.to === curId && edge.relation === "derived_from_episode") {
            const candidateFrom = this.nodes.get(edge.from);
            if (candidateFrom?.stratum === "raw_episodic") {
              targetId = edge.from;
            }
          }
          if (!targetId || visitedIds.has(targetId)) continue;
          const targetNode = this.nodes.get(targetId);
          if (!targetNode || !hasPrincipalAccess(targetNode.principalAcl, callerPrincipals)) continue;
          visitedIds.add(targetNode.id);
          chain.push(targetNode);
          nextQueue.push(targetNode.id);
        }

        for (const candidatePredecessor of this.nodes.values()) {
          if (candidatePredecessor.supersededBy !== curId) continue;
          if (visitedIds.has(candidatePredecessor.id)) continue;
          if (!hasPrincipalAccess(candidatePredecessor.principalAcl, callerPrincipals)) continue;
          visitedIds.add(candidatePredecessor.id);
          chain.push(candidatePredecessor);
          nextQueue.push(candidatePredecessor.id);
        }
      }
      queue = nextQueue;
    }

    const episodeNodes = chain.filter(
      (n) =>
        n.stratum === "raw_episodic" ||
        n.kind === "episode_anchor" ||
        n.id.startsWith("ep:") ||
        n.tags.some((t) => t === "episode_anchor" || t.startsWith("ep:") || t.startsWith("episode:")),
    );

    const transcriptSnippets: EpisodeTranscriptSnippet[] = [];
    if (opts?.lookupTranscript && episodeNodes.length > 0) {
      const seenSnippets = new Set<string>();
      for (const epNode of episodeNodes) {
        const hint = this.extractEpisodeLookupHint(epNode);
        const found = opts.lookupTranscript(hint) ?? [];
        for (const item of found) {
          const dedupKey = `${item.atIso}|${item.channel}|${item.role}|${item.snippet}`;
          if (seenSnippets.has(dedupKey)) continue;
          seenSnippets.add(dedupKey);
          transcriptSnippets.push({
            atIso: item.atIso,
            channel: item.channel,
            role: item.role,
            snippet: item.snippet,
            ...(item.episodeId ? { episodeId: item.episodeId } : hint.episodeId ? { episodeId: hint.episodeId } : {}),
          });
        }
      }
    }

    return {
      allowed: true,
      chain,
      episodeNodes,
      transcriptSnippets,
    };
  }

  private extractEpisodeLookupHint(epNode: AtlasNode): EpisodeProvenanceLookupHint {
    let episodeId: string | undefined;
    if (epNode.id.startsWith("ep:")) {
      episodeId = epNode.id;
    } else {
      for (const tag of epNode.tags) {
        if (tag.startsWith("ep:")) {
          episodeId = tag;
          break;
        }
        if (tag.startsWith("episode:")) {
          episodeId = tag.slice("episode:".length);
          break;
        }
      }
    }

    let channel: string | undefined;
    let atIso: string | undefined;
    for (const tag of epNode.tags) {
      if (!channel && tag.startsWith("channel:")) {
        channel = tag.slice("channel:".length).trim();
      } else if (!atIso && tag.startsWith("at:")) {
        const candidateIso = tag.slice("at:".length).trim();
        if (Number.isFinite(Date.parse(candidateIso))) {
          atIso = candidateIso;
        }
      }
    }

    if (episodeId) {
      const epParts = episodeId.match(/^ep:([^:]+):(\d{10,15}):/);
      if (epParts) {
        if (!channel && epParts[1]) channel = epParts[1];
        if (!atIso && epParts[2]) {
          const ts = Number(epParts[2]);
          if (Number.isFinite(ts)) atIso = new Date(ts).toISOString();
        }
      }
    }

    if (!channel) {
      const summaryCh = epNode.summary.match(/\[(weixin|feishu|web_ui|web)\]/i);
      if (summaryCh?.[1]) channel = summaryCh[1].toLowerCase();
    }
    if (!atIso && Number.isFinite(Date.parse(epNode.updatedAt))) {
      atIso = epNode.updatedAt;
    }

    return {
      episodeNodeId: epNode.id,
      ...(episodeId ? { episodeId } : {}),
      ...(channel ? { channel } : {}),
      ...(atIso ? { atIso } : {}),
      summary: epNode.summary,
    };
  }

  ingestLegacyDelta(
    delta: KGDelta,
    defaultPlane: GraphPlaneId = "owner_life",
    nowIso = new Date().toISOString(),
  ): { upsertedNodes: number; upsertedEdges: number; supersededNodes: number; supersededEdges: number } {
    const atlasNodes: AtlasNodeInput[] = (delta.nodes ?? []).map((n) => {
      const cls = classifyLegacyNode(n.id, n.kind, n.reinforcements ?? 1, defaultPlane);
      return {
        id: n.id,
        plane: cls.plane,
        stratum: cls.stratum,
        kind: n.kind,
        name: n.name,
        summary: n.summary,
        tags: n.tags,
        principalAcl: cls.principalAcl,
        reinforcements: n.reinforcements,
        sourceTrust: "legacy_import",
        ...(n.steps?.length ? { steps: n.steps } : {}),
        ...(n.skillGateStatus ? { skillGateStatus: n.skillGateStatus } : {}),
      };
    });
    const atlasEdges: AtlasEdgeInput[] = (delta.edges ?? []).map((e) => ({
      from: e.from,
      relation: e.relation,
      to: e.to,
      weight: e.weight,
      source: e.source,
      exclusive: e.exclusive,
    }));
    return this.applyDelta({ nodes: atlasNodes, edges: atlasEdges }, nowIso);
  }

  importFromLegacyKnowledgeGraph(
    kg: SugentKnowledgeGraph,
    nowIso = new Date().toISOString(),
  ): { importedNodes: number; importedEdges: number } {
    const legacyNodes = kg.allNodes();
    const legacyEdges = kg.allEdges();
    let importedNodes = 0;
    let importedEdges = 0;
    const supersededTargets = new Set<string>();
    this.db.exec("BEGIN");
    try {
      for (const n of legacyNodes) {
        const secretText = `${n.name}\n${n.summary}\n${n.tags.join(" ")}\n${(n.steps ?? []).join(" ")}`;
        if (looksSecret(secretText)) {
          throw new AtlasError("ATLAS_SECRET_REJECTED", `Refused secret-like content in legacy node ${n.id}`);
        }
        const existing = this.nodes.get(n.id);
        if (existing?.supersededAt || existing?.archivedAt) {
          continue;
        }
        const cls = classifyLegacyNode(n.id, n.kind, n.reinforcements, "owner_life");
        const nextReinforcements = existing
          ? Math.max(existing.reinforcements, n.reinforcements)
          : n.reinforcements;
        const merged: AtlasNode = {
          id: n.id,
          plane: existing?.plane ?? cls.plane,
          stratum: existing?.stratum ?? cls.stratum,
          kind: n.kind,
          name: n.name.trim(),
          summary: n.summary.trim(),
          tags: Array.from(new Set([...(existing?.tags ?? []), ...n.tags])),
          principalAcl: existing?.principalAcl ?? cls.principalAcl,
          reinforcements: nextReinforcements,
          confidence: existing?.confidence ?? defaultConfidence(cls.stratum),
          sourceTrust: existing?.sourceTrust ?? "legacy_import",
          ...(n.steps?.length ? { steps: n.steps } : existing?.steps?.length ? { steps: existing.steps } : {}),
          ...(n.skillGateStatus ? { skillGateStatus: n.skillGateStatus } : existing?.skillGateStatus ? { skillGateStatus: existing.skillGateStatus } : {}),
          updatedAt: n.updatedAt || existing?.updatedAt || nowIso,
          ...(n.supersededAt ? { supersededAt: n.supersededAt } : {}),
        };
        this.nodes.set(merged.id, merged);
        this.persistNode(merged);
        this.syncSearchIndex(merged);
        importedNodes++;
      }
      for (const e of legacyEdges) {
        const fromN = this.nodes.get(e.from);
        const toN = this.nodes.get(e.to);
        const crossPlane = Boolean(fromN && toN && fromN.plane !== toN.plane);
        const edge: AtlasEdge = {
          id: e.id,
          plane: fromN?.plane ?? toN?.plane ?? "owner_life",
          from: e.from,
          relation: e.relation,
          to: e.to,
          weight: e.weight,
          source: e.source,
          ...(crossPlane ? { isMembraneEdge: true } : {}),
          validFrom: e.validFrom || nowIso,
          updatedAt: e.supersededAt || e.validFrom || nowIso,
          ...(e.supersededAt ? { supersededAt: e.supersededAt } : {}),
        };
        this.edges.set(edge.id, edge);
        this.persistEdge(edge);
        if (edge.supersededAt) supersededTargets.add(edge.to);
        importedEdges++;
      }
      for (const targetId of supersededTargets) {
        if (!this.hasActiveEdges(targetId)) this.markNodeSuperseded(targetId, undefined, nowIso);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    if (importedNodes > 0 || importedEdges > 0) {
      this.snapshotDirty = true;
    }
    return { importedNodes, importedEdges };
  }

  private computeBm25Scores(queryTokens: string[]): Map<string, number> {
    if (!this.fts5Enabled) {
      return this.bm25.score(queryTokens);
    }
    const scores = new Map<string, number>();
    const unique = Array.from(new Set(queryTokens)).filter(Boolean);
    if (unique.length === 0) return scores;
    const matchExpr = unique.map((t) => `"${t.replace(/"/g, '""')}"`).join(" OR ");
    try {
      this.stmtBm25 ??= this.db.prepare(
        "SELECT node_id, bm25(atlas_fts) AS raw_score FROM atlas_fts WHERE atlas_fts MATCH ? ORDER BY raw_score ASC LIMIT 128",
      );
      const rows = this.stmtBm25.all(matchExpr) as Array<{ node_id: string; raw_score: number }>;
      for (const row of rows) {
        scores.set(String(row.node_id), Math.max(0.01, -Number(row.raw_score)));
      }
    } catch {
      /* fallback to substring matching if FTS expression rejected */
    }
    return scores;
  }

  private resolveReferenceTimeMs(eligibleNodes: Iterable<AtlasNode>, nowIso?: string): number {
    if (nowIso) {
      const parsed = Date.parse(nowIso);
      if (Number.isFinite(parsed)) return parsed;
    }
    let maxUpdatedMs = -Infinity;
    for (const node of eligibleNodes) {
      const parsed = getCachedNodeMeta(node).updatedMs;
      if (Number.isFinite(parsed) && parsed > maxUpdatedMs) {
        maxUpdatedMs = parsed;
      }
    }
    return Number.isFinite(maxUpdatedMs) ? maxUpdatedMs : Date.now();
  }

  private recallEmptyLargeFastPath(
    maxNodes: number,
    opts: AtlasRecallOptions | undefined,
    isEligibleNode: (node: AtlasNode) => boolean,
    isEligibleEdge: (e: AtlasEdge) => boolean,
  ): AtlasRecallResult {
    const parsedNow = opts?.nowIso ? Date.parse(opts.nowIso) : NaN;
    const refTimeMs = Number.isFinite(parsedNow)
      ? parsedNow
      : Number.isFinite(this.maxNodeUpdatedMs)
        ? this.maxNodeUpdatedMs
        : Date.now();
    const topK: Array<{ node: AtlasNode; score: number }> = [];
    const cmpRank = (a: { node: AtlasNode; score: number }, b: { node: AtlasNode; score: number }): number =>
      b.score - a.score ||
      fastCmpStr(b.node.updatedAt, a.node.updatedAt) ||
      fastCmpStr(a.node.id, b.node.id);
    for (const node of this.nodes.values()) {
      if (!isEligibleNode(node)) continue;
      const entry = { node, score: computeFastNodeTemporalTrust(node, refTimeMs) };
      if (topK.length < maxNodes) {
        topK.push(entry);
        if (topK.length === maxNodes) topK.sort(cmpRank);
      } else if (cmpRank(entry, topK[maxNodes - 1]!) < 0) {
        topK[maxNodes - 1] = entry;
        for (let i = maxNodes - 1; i > 0 && cmpRank(topK[i]!, topK[i - 1]!) < 0; i--) {
          const tmp = topK[i - 1]!;
          topK[i - 1] = topK[i]!;
          topK[i] = tmp;
        }
      }
    }
    if (topK.length === 0) {
      return { nodes: [], edges: [], crossPlaneBridges: [], markdown: "" };
    }
    if (topK.length < maxNodes) topK.sort(cmpRank);
    const scoreMap = new Map<string, number>();
    const selectedIds = new Set<string>();
    const selectedNodes: AtlasNode[] = [];
    for (const item of topK) {
      scoreMap.set(item.node.id, item.score);
      selectedIds.add(item.node.id);
      selectedNodes.push(item.node);
    }
    const matchedEdges: AtlasEdge[] = [];
    for (const e of this.edges.values()) {
      if (!selectedIds.has(e.from) || !selectedIds.has(e.to)) continue;
      if (!isEligibleEdge(e)) continue;
      matchedEdges.push(e);
    }
    return this.finalizeRecall(selectedNodes, matchedEdges, scoreMap);
  }

  private recallFtsDirectFastPath(
    trimmed: string,
    maxNodes: number,
    maxHops: number,
    opts: AtlasRecallOptions | undefined,
    isEligibleNode: (node: AtlasNode) => boolean,
    isEligibleEdge: (e: AtlasEdge) => boolean,
  ): AtlasRecallResult | undefined {
    const queryLower = trimmed.toLowerCase();
    const rawBaseTokens = tokenizeBaseForSearch(trimmed);
    const baseTokens = rawBaseTokens.length > 0 ? rawBaseTokens : [queryLower];
    const baseTokenSet = new Set<string>(baseTokens);
    const expandedTokens = tokenizeForSearch(trimmed);
    const synOnlyTokens = expandedTokens.filter((t) => !baseTokenSet.has(t));
    const bm25Base = this.computeBm25Scores(baseTokens);
    const bm25Syn =
      synOnlyTokens.length > 0 ? this.computeBm25Scores(synOnlyTokens) : new Map<string, number>();
    if (bm25Base.size === 0 && bm25Syn.size === 0) return undefined;

    const candidateNodes = new Map<string, AtlasNode>();
    for (const id of bm25Base.keys()) {
      const n = this.nodes.get(id);
      if (n && isEligibleNode(n)) candidateNodes.set(id, n);
    }
    for (const id of bm25Syn.keys()) {
      if (candidateNodes.has(id)) continue;
      const n = this.nodes.get(id);
      if (n && isEligibleNode(n)) candidateNodes.set(id, n);
    }
    if (candidateNodes.size === 0) return undefined;

    const parsedNow = opts?.nowIso ? Date.parse(opts.nowIso) : NaN;
    const refTimeMs = Number.isFinite(parsedNow)
      ? parsedNow
      : Number.isFinite(this.maxNodeUpdatedMs)
        ? this.maxNodeUpdatedMs
        : Date.now();
    const temporalTrustMap = new Map<string, number>();
    const lexicalScoreMap = new Map<string, number>();
    for (const node of candidateNodes.values()) {
      temporalTrustMap.set(node.id, computeFastNodeTemporalTrust(node, refTimeMs));
      const bm25Raw = (bm25Base.get(node.id) ?? 0) + (bm25Syn.get(node.id) ?? 0) * 0.55;
      const hay = getCachedNodeLowerHaystack(node);
      const hasPhrase = hay.includes(queryLower);
      let directHits = 0;
      for (let i = 0; i < baseTokens.length; i++) {
        if (hay.includes(baseTokens[i]!)) directHits += 1;
      }
      let synHits = 0;
      for (let i = 0; i < synOnlyTokens.length; i++) {
        if (hay.includes(synOnlyTokens[i]!)) synHits += 1;
      }
      const phraseBoost = hasPhrase ? 1.5 : 0;
      const baseCoverage = baseTokens.length > 0 ? directHits / baseTokens.length : 0;
      const synBoost = synHits > 0 ? Math.min(1.0, synHits * 0.35) : 0;
      const lexicalScore = bm25Raw + baseCoverage * 1.2 + synBoost + phraseBoost;
      if (lexicalScore > 0) lexicalScoreMap.set(node.id, lexicalScore);
    }
    const rrfPoolLimit = Math.max(128, maxNodes * 8);
    const lexicalRankedIds = Array.from(lexicalScoreMap.entries())
      .sort((a, b) => {
        const diff = b[1] - a[1];
        if (Math.abs(diff) > 1e-9) return diff;
        const multDiff = (temporalTrustMap.get(b[0]) ?? 1) - (temporalTrustMap.get(a[0]) ?? 1);
        if (Math.abs(multDiff) > 1e-9) return multDiff;
        const nodeA = candidateNodes.get(a[0])!;
        const nodeB = candidateNodes.get(b[0])!;
        return fastCmpStr(nodeB.updatedAt, nodeA.updatedAt) || fastCmpStr(nodeA.id, nodeB.id);
      })
      .slice(0, rrfPoolLimit)
      .map(([id]) => id);
    const rrfK = opts?.rrfK && Number.isFinite(opts.rrfK) && opts.rrfK > 0 ? opts.rrfK : 60;
    const rrfMap = computeReciprocalRankFusion(lexicalRankedIds.length ? [lexicalRankedIds] : [], rrfK);
    let maxLex = 1;
    for (const val of lexicalScoreMap.values()) {
      if (val > maxLex) maxLex = val;
    }
    const seedList: Array<{ node: AtlasNode; score: number }> = [];
    for (const [nodeId, rrfScore] of rrfMap.entries()) {
      const node = candidateNodes.get(nodeId);
      if (!node) continue;
      const scaledRrf = rrfScore * (rrfK + 1);
      const normLex = (lexicalScoreMap.get(nodeId) ?? 0) / maxLex;
      const fusedRelevance = scaledRrf * (0.2 + 0.8 * normLex);
      const totalScore = fusedRelevance * (temporalTrustMap.get(nodeId) ?? 1);
      seedList.push({ node, score: totalScore });
    }
    seedList.sort(
      (a, b) =>
        b.score - a.score ||
        fastCmpStr(b.node.updatedAt, a.node.updatedAt) ||
        fastCmpStr(a.node.id, b.node.id),
    );
    const topSeedScore = seedList[0]?.score ?? 0;
    const visited = new Map<string, number>();
    let frontier: string[] = [];
    for (const seed of seedList.slice(0, maxNodes)) {
      visited.set(seed.node.id, seed.score);
      if (seed.score >= topSeedScore * 0.35) frontier.push(seed.node.id);
    }
    if (maxHops > 0 && frontier.length > 0 && this.edges.size > 0) {
      for (let hop = 0; hop < maxHops && frontier.length > 0; hop++) {
        const frontierSet = new Set(frontier);
        const hopCandidates: Array<{ neighborId: string; score: number }> = [];
        for (const edge of this.edges.values()) {
          if (!isEligibleEdge(edge)) continue;
          let neighborId: string | undefined;
          let parentScore = 0;
          if (frontierSet.has(edge.from)) {
            neighborId = edge.to;
            parentScore = visited.get(edge.from) ?? 0;
          } else if (frontierSet.has(edge.to)) {
            neighborId = edge.from;
            parentScore = visited.get(edge.to) ?? 0;
          }
          if (!neighborId || parentScore <= 0) continue;
          const neighbor = this.nodes.get(neighborId);
          if (!neighbor || !isEligibleNode(neighbor)) continue;
          const baseDecay = edge.relation === "derived_from_episode" ? 0.35 : 0.65;
          const edgeFactor = Math.min(1.0, Math.max(0.5, edge.weight));
          const rawHopScore = parentScore * baseDecay * (STRATUM_WEIGHT[neighbor.stratum] ?? 1.0) * edgeFactor;
          const hopScore = Math.min(parentScore * 0.92, rawHopScore);
          if (hopScore > (visited.get(neighborId) ?? 0)) {
            hopCandidates.push({ neighborId, score: hopScore });
          }
        }
        hopCandidates.sort((a, b) => b.score - a.score);
        const nextFrontier: string[] = [];
        for (const cand of hopCandidates) {
          if (nextFrontier.length >= maxNodes) break;
          if (cand.score <= (visited.get(cand.neighborId) ?? 0)) continue;
          visited.set(cand.neighborId, cand.score);
          nextFrontier.push(cand.neighborId);
        }
        frontier = nextFrontier;
      }
    }
    const selectedNodes = Array.from(visited.keys())
      .map((id) => this.nodes.get(id)!)
      .filter(Boolean)
      .sort(
        (a, b) =>
          (visited.get(b.id) ?? 0) - (visited.get(a.id) ?? 0) ||
          b.reinforcements - a.reinforcements ||
          fastCmpStr(b.updatedAt, a.updatedAt) ||
          fastCmpStr(a.id, b.id),
      )
      .slice(0, maxNodes);
    const selectedIds = new Set(selectedNodes.map((n) => n.id));
    const matchedEdges: AtlasEdge[] = [];
    for (const e of this.edges.values()) {
      if (!selectedIds.has(e.from) || !selectedIds.has(e.to)) continue;
      if (!isEligibleEdge(e)) continue;
      matchedEdges.push(e);
    }
    return this.finalizeRecall(selectedNodes, matchedEdges, visited);
  }

  recallStereoscopic(query: string, opts?: AtlasRecallOptions): AtlasRecallResult {
    const callerPrincipals = opts?.callerPrincipals ?? DEFAULT_CALLER_PRINCIPALS;
    const callerSet = new Set<string>(callerPrincipals);
    const maxHops = opts?.maxHops ?? 2;
    const maxNodes = Math.max(0, opts?.maxNodes ?? 20);
    const minRank = opts?.minStratum ? STRATUM_RANK[opts.minStratum] : 0;
    const includeSuperseded = Boolean(opts?.includeSuperseded);
    const planesSet = opts?.planes?.length ? new Set<string>(opts.planes) : null;

    if (maxNodes === 0 || this.nodes.size === 0) {
      return { nodes: [], edges: [], crossPlaneBridges: [], markdown: "" };
    }

    const isEligibleNode = (node: AtlasNode): boolean => {
      if (!includeSuperseded && (node.supersededAt || node.archivedAt)) return false;
      if (planesSet && !planesSet.has(node.plane)) return false;
      if (STRATUM_RANK[node.stratum] < minRank) return false;
      return hasPrincipalAccessSet(node.principalAcl, callerSet);
    };

    const isEligibleEdge = (e: AtlasEdge): boolean => {
      if (!includeSuperseded && e.supersededAt) return false;
      if (e.principalAcl?.length && !hasPrincipalAccessSet(e.principalAcl, callerSet)) return false;
      return true;
    };

    const trimmed = query.trim();

    if (!trimmed && !opts?.queryVector && this.nodes.size > 256) {
      return this.recallEmptyLargeFastPath(maxNodes, opts, isEligibleNode, isEligibleEdge);
    }

    if (
      trimmed &&
      !opts?.queryVector &&
      !this.embeddingPort?.embedSync &&
      this.fts5Enabled &&
      this.nodes.size > 256 &&
      !includeSuperseded &&
      !planesSet &&
      minRank === 0
    ) {
      const fast = this.recallFtsDirectFastPath(trimmed, maxNodes, maxHops, opts, isEligibleNode, isEligibleEdge);
      if (fast) return fast;
    }

    const eligibleNodes = new Map<string, AtlasNode>();
    for (const node of this.nodes.values()) {
      if (!isEligibleNode(node)) continue;
      eligibleNodes.set(node.id, node);
    }

    if (eligibleNodes.size === 0) {
      return { nodes: [], edges: [], crossPlaneBridges: [], markdown: "" };
    }

    const eligibleEdges: AtlasEdge[] = [];
    for (const e of this.edges.values()) {
      if (!isEligibleEdge(e)) continue;
      if (!eligibleNodes.has(e.from) || !eligibleNodes.has(e.to)) continue;
      eligibleEdges.push(e);
    }

    const refTimeMs =
      opts?.nowIso && Number.isFinite(Date.parse(opts.nowIso))
        ? Date.parse(opts.nowIso)
        : Number.isFinite(this.maxNodeUpdatedMs)
          ? this.maxNodeUpdatedMs
          : this.resolveReferenceTimeMs(eligibleNodes.values(), opts?.nowIso);
    const temporalTrustMap = new Map<string, number>();
    const getTemporalTrust = (nodeId: string): number => {
      const cached = temporalTrustMap.get(nodeId);
      if (cached !== undefined) return cached;
      const node = eligibleNodes.get(nodeId);
      const val = node ? computeFastNodeTemporalTrust(node, refTimeMs) : 1;
      temporalTrustMap.set(nodeId, val);
      return val;
    };

    const scoreMap = new Map<string, number>();
    if (!trimmed && !opts?.queryVector) {
      const ranked = Array.from(eligibleNodes.values())
        .map((n) => ({
          node: n,
          score: getTemporalTrust(n.id),
        }))
        .sort(
          (a, b) =>
            b.score - a.score ||
            fastCmpStr(b.node.updatedAt, a.node.updatedAt) ||
            fastCmpStr(a.node.id, b.node.id),
        )
        .slice(0, maxNodes);
      for (const item of ranked) scoreMap.set(item.node.id, item.score);
      return this.finalizeRecall(
        ranked.map((r) => r.node),
        eligibleEdges,
        scoreMap,
      );
    }

    const lexicalScoreMap = new Map<string, number>();
    if (trimmed) {
      const queryLower = trimmed.toLowerCase();
      const rawBaseTokens = tokenizeBaseForSearch(trimmed);
      const baseTokens = rawBaseTokens.length > 0 ? rawBaseTokens : [queryLower];
      const baseTokenSet = new Set<string>(baseTokens);
      const synOnlyTokens = tokenizeForSearch(trimmed).filter((t) => !baseTokenSet.has(t));

      const bm25Base = this.computeBm25Scores(baseTokens);
      const bm25Syn =
        synOnlyTokens.length > 0 ? this.computeBm25Scores(synOnlyTokens) : new Map<string, number>();

      const useFtsCandidateFilter =
        this.fts5Enabled &&
        eligibleNodes.size > 256 &&
        (bm25Base.size > 0 || bm25Syn.size > 0);

      const scoreLexicalNode = (node: AtlasNode): void => {
        const bm25Raw = (bm25Base.get(node.id) ?? 0) + (bm25Syn.get(node.id) ?? 0) * 0.55;
        const hay = getCachedNodeLowerHaystack(node);
        const hasPhrase = hay.includes(queryLower);
        let directHits = 0;
        for (let i = 0; i < baseTokens.length; i++) {
          if (hay.includes(baseTokens[i]!)) directHits += 1;
        }
        let synHits = 0;
        for (let i = 0; i < synOnlyTokens.length; i++) {
          if (hay.includes(synOnlyTokens[i]!)) synHits += 1;
        }
        const phraseBoost = hasPhrase ? 1.5 : 0;
        const baseCoverage = baseTokens.length > 0 ? directHits / baseTokens.length : 0;
        const synBoost = synHits > 0 ? Math.min(1.0, synHits * 0.35) : 0;
        const lexicalScore = bm25Raw + baseCoverage * 1.2 + synBoost + phraseBoost;
        if (lexicalScore > 0) {
          lexicalScoreMap.set(node.id, lexicalScore);
        }
      };

      if (useFtsCandidateFilter) {
        const ftsIds = new Set<string>();
        for (const id of bm25Base.keys()) ftsIds.add(id);
        for (const id of bm25Syn.keys()) ftsIds.add(id);
        for (const id of ftsIds) {
          const node = eligibleNodes.get(id);
          if (node) scoreLexicalNode(node);
        }
      } else {
        for (const node of eligibleNodes.values()) {
          scoreLexicalNode(node);
        }
      }
    }

    const rrfPoolLimit = Math.max(128, maxNodes * 8);
    const lexicalRankedIds = Array.from(lexicalScoreMap.entries())
      .sort((a, b) => {
        const diff = b[1] - a[1];
        if (Math.abs(diff) > 1e-9) return diff;
        const multDiff = getTemporalTrust(b[0]) - getTemporalTrust(a[0]);
        if (Math.abs(multDiff) > 1e-9) return multDiff;
        const nodeA = eligibleNodes.get(a[0])!;
        const nodeB = eligibleNodes.get(b[0])!;
        return fastCmpStr(nodeB.updatedAt, nodeA.updatedAt) || fastCmpStr(nodeA.id, nodeB.id);
      })
      .slice(0, rrfPoolLimit)
      .map(([id]) => id);

    let resolvedQueryVec: ArrayLike<number> | undefined = opts?.queryVector;
    if (!resolvedQueryVec && trimmed && this.embeddingPort?.embedSync) {
      try {
        resolvedQueryVec = this.embeddingPort.embedSync(trimmed);
      } catch {
        resolvedQueryVec = undefined;
      }
    }

    const vectorSimMap = new Map<string, number>();
    if (resolvedQueryVec && resolvedQueryVec.length > 0) {
      const qVec =
        resolvedQueryVec instanceof Float32Array
          ? resolvedQueryVec
          : Float32Array.from(resolvedQueryVec);
      const qDim = qVec.length;
      const qNorm = computeFloat32Norm(qVec);
      if (qNorm > 1e-12) {
        if (this.persistedEmbeddingCount <= this.embeddings.size) {
          for (const node of eligibleNodes.values()) {
            const emb = this.embeddings.get(node.id);
            if (!emb || emb.dim !== qDim || emb.norm <= 1e-12) continue;
            const sim = dotProductFloat32(qVec, emb.vector) / (qNorm * emb.norm);
            if (sim > 0.15) {
              vectorSimMap.set(node.id, sim);
            }
          }
        } else {
          const missingFromRam: string[] = [];
          for (const node of eligibleNodes.values()) {
            const cached = this.embeddings.get(node.id);
            if (cached) {
              if (cached.dim === qDim && cached.norm > 1e-12) {
                const sim = dotProductFloat32(qVec, cached.vector) / (qNorm * cached.norm);
                if (sim > 0.15) vectorSimMap.set(node.id, sim);
              }
            } else {
              missingFromRam.push(node.id);
            }
          }
          if (missingFromRam.length > 0) {
            const rows = (
              missingFromRam.length <= 256
                ? this.db
                    .prepare(
                      `SELECT node_id, dim, vector_blob, model_id, updated_at
                       FROM atlas_embeddings
                       WHERE dim = ? AND node_id IN (${missingFromRam.map(() => "?").join(", ")})`,
                    )
                    .all(qDim, ...missingFromRam)
                : planesSet && planesSet.size > 0
                  ? this.db
                      .prepare(
                        `SELECT e.node_id, e.dim, e.vector_blob, e.model_id, e.updated_at
                         FROM atlas_embeddings e
                         JOIN atlas_nodes n ON n.id = e.node_id
                         WHERE e.dim = ? AND n.plane IN (${Array.from(planesSet).map(() => "?").join(", ")})`,
                      )
                      .all(qDim, ...Array.from(planesSet))
                  : this.db
                      .prepare(
                        `SELECT node_id, dim, vector_blob, model_id, updated_at
                         FROM atlas_embeddings WHERE dim = ?`,
                      )
                      .all(qDim)
            ) as Record<string, unknown>[];
            const missingSet = new Set<string>(missingFromRam);
            for (const row of rows) {
              const nodeId = String(row.node_id);
              if (!missingSet.has(nodeId)) continue;
              if (!(row.vector_blob instanceof Uint8Array)) continue;
              const vec = decodeFloat32Blob(row.vector_blob);
              if (vec.length !== qDim) continue;
              const vecNorm = computeFloat32Norm(vec);
              if (vecNorm <= 1e-12) continue;
              const sim = dotProductFloat32(qVec, vec) / (qNorm * vecNorm);
              if (sim > 0.15) {
                vectorSimMap.set(nodeId, sim);
                this.putEmbeddingLru(nodeId, {
                  dim: qDim,
                  vector: vec,
                  norm: vecNorm,
                  modelId: String(row.model_id),
                  updatedAt: String(row.updated_at),
                });
              }
            }
          }
        }
      }
    }

    const vectorRankedIds = Array.from(vectorSimMap.entries())
      .sort((a, b) => {
        const diff = b[1] - a[1];
        if (Math.abs(diff) > 1e-9) return diff;
        const multDiff = getTemporalTrust(b[0]) - getTemporalTrust(a[0]);
        if (Math.abs(multDiff) > 1e-9) return multDiff;
        const nodeA = eligibleNodes.get(a[0])!;
        const nodeB = eligibleNodes.get(b[0])!;
        return fastCmpStr(nodeB.updatedAt, nodeA.updatedAt) || fastCmpStr(nodeA.id, nodeB.id);
      })
      .slice(0, rrfPoolLimit)
      .map(([id]) => id);

    const rrfK = opts?.rrfK && Number.isFinite(opts.rrfK) && opts.rrfK > 0 ? opts.rrfK : 60;
    const rankedLists: string[][] = [];
    if (lexicalRankedIds.length > 0) rankedLists.push(lexicalRankedIds);
    if (vectorRankedIds.length > 0) rankedLists.push(vectorRankedIds);

    const rrfMap = computeReciprocalRankFusion(rankedLists, rrfK);
    let maxLex = 1;
    for (const val of lexicalScoreMap.values()) {
      if (val > maxLex) maxLex = val;
    }

    const seedList: Array<{ node: AtlasNode; score: number }> = [];
    for (const [nodeId, rrfScore] of rrfMap.entries()) {
      const node = eligibleNodes.get(nodeId);
      if (!node) continue;
      const scaledRrf = rrfScore * (rrfK + 1);
      const normLex = (lexicalScoreMap.get(nodeId) ?? 0) / maxLex;
      const vecSim = vectorSimMap.get(nodeId) ?? 0;
      const signalStrength = Math.max(normLex, vecSim);
      const fusedRelevance = scaledRrf * (0.2 + 0.8 * signalStrength);
      const totalScore = fusedRelevance * getTemporalTrust(nodeId);
      seedList.push({ node, score: totalScore });
    }
    seedList.sort(
      (a, b) =>
        b.score - a.score ||
        fastCmpStr(b.node.updatedAt, a.node.updatedAt) ||
        fastCmpStr(a.node.id, b.node.id),
    );

    const topSeedScore = seedList[0]?.score ?? 0;
    const visited = new Map<string, number>();
    let frontier: string[] = [];
    for (const seed of seedList.slice(0, maxNodes)) {
      visited.set(seed.node.id, seed.score);
      if (seed.score >= topSeedScore * 0.35) {
        frontier.push(seed.node.id);
      }
    }

    for (let hop = 0; hop < maxHops && frontier.length > 0; hop++) {
      const frontierSet = new Set(frontier);
      const candidates: Array<{ neighborId: string; score: number }> = [];
      for (const edge of eligibleEdges) {
        let neighborId: string | undefined;
        let parentScore = 0;
        if (frontierSet.has(edge.from)) {
          neighborId = edge.to;
          parentScore = visited.get(edge.from) ?? 0;
        } else if (frontierSet.has(edge.to)) {
          neighborId = edge.from;
          parentScore = visited.get(edge.to) ?? 0;
        }
        if (!neighborId || parentScore <= 0) continue;
        const neighbor = eligibleNodes.get(neighborId);
        if (!neighbor) continue;
        const baseDecay = edge.relation === "derived_from_episode" ? 0.35 : 0.65;
        const edgeFactor = Math.min(1.0, Math.max(0.5, edge.weight));
        const rawHopScore = parentScore * baseDecay * (STRATUM_WEIGHT[neighbor.stratum] ?? 1.0) * edgeFactor;
        const hopScore = Math.min(parentScore * 0.92, rawHopScore);
        if (hopScore > (visited.get(neighborId) ?? 0)) {
          candidates.push({ neighborId, score: hopScore });
        }
      }
      candidates.sort((a, b) => b.score - a.score);
      const nextFrontier: string[] = [];
      for (const cand of candidates) {
        if (nextFrontier.length >= maxNodes) break;
        if (cand.score <= (visited.get(cand.neighborId) ?? 0)) continue;
        visited.set(cand.neighborId, cand.score);
        nextFrontier.push(cand.neighborId);
      }
      frontier = nextFrontier;
    }

    const selectedNodes = Array.from(visited.keys())
      .map((id) => eligibleNodes.get(id)!)
      .filter(Boolean)
      .sort(
        (a, b) =>
          (visited.get(b.id) ?? 0) - (visited.get(a.id) ?? 0) ||
          b.reinforcements - a.reinforcements ||
          fastCmpStr(b.updatedAt, a.updatedAt) ||
          fastCmpStr(a.id, b.id),
      )
      .slice(0, maxNodes);
    return this.finalizeRecall(selectedNodes, eligibleEdges, visited);
  }

  private finalizeRecall(
    nodes: AtlasNode[],
    eligibleEdges: AtlasEdge[],
    _scores: Map<string, number>,
  ): AtlasRecallResult {
    const selectedIds = new Set(nodes.map((n) => n.id));
    const edges = eligibleEdges.filter((e) => selectedIds.has(e.from) && selectedIds.has(e.to));
    const crossPlaneBridges = edges.filter(
      (e) =>
        !isOwnerOnlyProvenanceEdge(e) &&
        (Boolean(e.isMembraneEdge) || this.nodes.get(e.from)?.plane !== this.nodes.get(e.to)?.plane),
    );
    const lines: string[] = [];
    if (nodes.length > 0) {
      lines.push("## 立体记忆图谱关联实体 (Stereoscopic Atlas Entities)");
      for (const n of nodes) {
        lines.push(`- **[${n.plane} | ${n.stratum}] ${n.name}** (\`${n.id}\`, 巩固度:${n.reinforcements}): ${n.summary}`);
      }
    }
    if (edges.length > 0) {
      lines.push("", "## 活跃语义与半透膜关系 (Active Semantic & Membrane Relations)");
      for (const e of edges) {
        const fromName = this.nodes.get(e.from)?.name ?? e.from;
        const toName = this.nodes.get(e.to)?.name ?? e.to;
        const bridgeTag = e.isMembraneEdge ? ` [membrane${e.membranePolicy ? `:${e.membranePolicy}` : ""}]` : "";
        lines.push(`- ${fromName} —[\`${e.relation}\`]→ ${toName}${bridgeTag} *(source: ${e.source})*`);
      }
    }
    return { nodes, edges, crossPlaneBridges, markdown: lines.join("\n") };
  }

  /**
   * 亚毫秒级决策上下文快查：仅走 FTS5 BM25（或内存倒排），绝不触发全图扫描与向量余弦计算。
   */
  searchOwnerLexicalPreview(
    query: string,
    maxNodes = 3,
  ): Array<{ id: string; plane: string; name: string; summary: string }> {
    const trimmed = String(query ?? "").trim();
    if (!trimmed || maxNodes <= 0 || this.nodes.size === 0) return [];
    const tokens = tokenizeBaseForSearch(trimmed).slice(0, 8);
    const effective = tokens.length > 0 ? tokens : [trimmed.toLowerCase()];
    const scores = this.computeBm25Scores(effective);
    const ownerSet = new Set<string>(["public", "sugent_self", "owner:M"]);
    const ranked: Array<{ score: number; node: AtlasNode }> = [];
    for (const [id, score] of scores.entries()) {
      const node = this.nodes.get(id);
      if (!node || node.supersededAt || node.archivedAt) continue;
      if (!hasPrincipalAccessSet(node.principalAcl, ownerSet)) continue;
      ranked.push({ score, node });
    }
    if (ranked.length === 0 && !this.fts5Enabled) {
      const lower = trimmed.toLowerCase();
      let scanned = 0;
      for (const node of this.nodes.values()) {
        if (scanned++ >= 120) break;
        if (node.supersededAt || node.archivedAt) continue;
        if (!hasPrincipalAccessSet(node.principalAcl, ownerSet)) continue;
        const hay = getCachedNodeLowerHaystack(node);
        if (hay.includes(lower) || effective.some((tok) => tok.length >= 2 && hay.includes(tok))) {
          ranked.push({ score: 1, node });
          if (ranked.length >= maxNodes * 3) break;
        }
      }
    }
    ranked.sort((a, b) => b.score - a.score);
    return ranked.slice(0, maxNodes).map(({ node }) => ({
      id: node.id,
      plane: node.plane,
      name: node.name,
      summary: node.summary,
    }));
  }

  getPlaneSummary(): AtlasPlaneSummary {
    const byPlane: AtlasPlaneSummary["byPlane"] = {};
    const byStratum: Record<EpistemicStratum, number> = {
      raw_episodic: 0,
      verified_fact: 0,
      digested_state: 0,
      crystallized_wisdom: 0,
    };
    let activeNodes = 0;
    let supersededNodes = 0;
    let archivedNodes = 0;
    for (const n of this.nodes.values()) {
      const bucket = (byPlane[n.plane] ??= { totalNodes: 0, activeNodes: 0, supersededNodes: 0, activeEdges: 0 });
      bucket.totalNodes++;
      if (n.supersededAt) {
        supersededNodes++;
        bucket.supersededNodes++;
      } else if (n.archivedAt) {
        archivedNodes++;
      } else {
        activeNodes++;
        bucket.activeNodes++;
        byStratum[n.stratum] = (byStratum[n.stratum] ?? 0) + 1;
      }
    }
    let activeEdges = 0;
    let supersededEdges = 0;
    let membraneBridgeCount = 0;
    for (const e of this.edges.values()) {
      if (e.supersededAt) {
        supersededEdges++;
      } else {
        activeEdges++;
        const bucket = (byPlane[e.plane] ??= { totalNodes: 0, activeNodes: 0, supersededNodes: 0, activeEdges: 0 });
        bucket.activeEdges++;
        const fromN = this.nodes.get(e.from);
        const toN = this.nodes.get(e.to);
        if (
          !isOwnerOnlyProvenanceEdge(e) &&
          (e.isMembraneEdge || (fromN && toN && fromN.plane !== toN.plane))
        ) {
          membraneBridgeCount++;
        }
      }
    }
    return {
      totalNodes: this.nodes.size,
      activeNodes,
      supersededNodes,
      archivedNodes,
      totalEdges: this.edges.size,
      activeEdges,
      supersededEdges,
      membraneBridgeCount,
      byPlane,
      byStratum,
    };
  }

  getKvRecord<TPayload = unknown>(namespace: string, key: string): AtlasKvRecord<TPayload> | undefined {
    const row = this.db
      .prepare(
        "SELECT namespace, record_key, payload_json, updated_at, lamport_clock FROM atlas_kv_store WHERE namespace = ? AND record_key = ?",
      )
      .get(namespace, key) as
      | { namespace: string; record_key: string; payload_json: string; updated_at: string; lamport_clock: number }
      | undefined;
    if (!row) return undefined;
    return {
      namespace: row.namespace,
      key: row.record_key,
      payload: JSON.parse(row.payload_json) as TPayload,
      updatedAt: row.updated_at,
      lamportClock: Number(row.lamport_clock),
    };
  }

  upsertKvRecord(
    namespace: string,
    key: string,
    payload: unknown,
    nowIso = new Date().toISOString(),
    recordChangelog = false,
  ): AtlasKvRecord {
    const prev = this.getKvRecord(namespace, key);
    const nextClock = Math.max(this.localLamportClock + 1, (prev?.lamportClock ?? 0) + 1);
    this.localLamportClock = nextClock;
    this.db
      .prepare(
        `INSERT INTO atlas_kv_store (namespace, record_key, payload_json, updated_at, lamport_clock)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(namespace, record_key) DO UPDATE SET
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at,
           lamport_clock = excluded.lamport_clock`,
      )
      .run(namespace, key, JSON.stringify(payload), nowIso, nextClock);

    if (recordChangelog) {
      this.appendSyncChangelogInternal(
        "kv_record",
        `${namespace}:${key}`,
        namespace === "mind_journal" ? "self_core" : "owner_life",
        "upsert",
        payload,
        nowIso,
        nextClock,
      );
    }
    return {
      namespace,
      key,
      payload,
      updatedAt: nowIso,
      lamportClock: nextClock,
    };
  }

  listKvRecords<TPayload = unknown>(namespace: string): AtlasKvRecord<TPayload>[] {
    const rows = this.db
      .prepare(
        "SELECT namespace, record_key, payload_json, updated_at, lamport_clock FROM atlas_kv_store WHERE namespace = ? ORDER BY record_key ASC",
      )
      .all(namespace) as Array<{
      namespace: string;
      record_key: string;
      payload_json: string;
      updated_at: string;
      lamport_clock: number;
    }>;
    return rows.map((row) => ({
      namespace: row.namespace,
      key: row.record_key,
      payload: JSON.parse(row.payload_json) as TPayload,
      updatedAt: row.updated_at,
      lamportClock: Number(row.lamport_clock),
    }));
  }

  deleteKvRecord(namespace: string, key: string): boolean {
    const res = this.db
      .prepare("DELETE FROM atlas_kv_store WHERE namespace = ? AND record_key = ?")
      .run(namespace, key);
    return Number(res.changes ?? 0) > 0;
  }

  getLatestSyncSeq(): number {
    const row = this.db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM atlas_sync_changelog")
      .get() as { max_seq?: number } | undefined;
    return Number(row?.max_seq ?? 0);
  }

  listSyncChangelogSince(sinceSeq = 0, limit = 500): AtlasSyncChangelogEntry[] {
    const safeLimit = Math.max(1, Math.min(5_000, Math.trunc(limit)));
    const rows = this.db
      .prepare(
        `SELECT seq, entity_kind, entity_id, plane, op, payload_json, lamport_clock, updated_at
         FROM atlas_sync_changelog
         WHERE seq > ?
         ORDER BY seq ASC
         LIMIT ?`,
      )
      .all(Math.max(0, Math.trunc(sinceSeq)), safeLimit) as Array<{
      seq: number;
      entity_kind: AtlasSyncChangelogEntry["entityKind"];
      entity_id: string;
      plane: string;
      op: AtlasSyncChangelogEntry["op"];
      payload_json: string;
      lamport_clock: number;
      updated_at: string;
    }>;
    return rows.map((r) => ({
      seq: Number(r.seq),
      entityKind: r.entity_kind,
      entityId: r.entity_id,
      plane: r.plane,
      op: r.op,
      payload: JSON.parse(r.payload_json),
      lamportClock: Number(r.lamport_clock),
      updatedAt: r.updated_at,
    }));
  }

  applySyncChangelogDelta(
    entries: readonly Omit<AtlasSyncChangelogEntry, "seq">[],
    nowIso = new Date().toISOString(),
  ): { appliedNodes: number; appliedEdges: number; appliedKv: number } {
    let appliedNodes = 0;
    let appliedEdges = 0;
    let appliedKv = 0;
    this.db.exec("BEGIN");
    try {
      for (const entry of entries) {
        this.localLamportClock = Math.max(this.localLamportClock, entry.lamportClock ?? 0);
        if (entry.entityKind === "atlas_node" && entry.payload && typeof entry.payload === "object") {
          const incoming = entry.payload as AtlasNode;
          const existing = this.nodes.get(incoming.id);
          if (existing) {
            const loserAcl = new Set<string>(existing.principalAcl);
            const meetAcl = (incoming.principalAcl ?? []).filter((p) => loserAcl.has(p));
            const safeAcl: PrincipalId[] =
              incoming.principalAcl?.length && existing.principalAcl?.length
                ? meetAcl.length > 0
                  ? Array.from(new Set(meetAcl))
                  : ["owner:M"]
                : incoming.principalAcl?.length
                  ? incoming.principalAcl
                  : existing.principalAcl;
            const isGuard =
              incoming.id.startsWith("guard:") ||
              incoming.kind === "guardrail" ||
              incoming.kind === "tombstone" ||
              existing.kind === "guardrail" ||
              existing.kind === "tombstone";
            if (existing.updatedAt > incoming.updatedAt && !incoming.supersededAt && !incoming.archivedAt) {
              existing.principalAcl = safeAcl;
              if (isGuard) existing.stratum = "crystallized_wisdom";
              this.persistNode(existing);
              appliedNodes++;
              continue;
            }
            const mergedNode: AtlasNode = {
              ...incoming,
              stratum: isGuard ? "crystallized_wisdom" : incoming.stratum,
              principalAcl: safeAcl,
              reinforcements: Math.max(existing.reinforcements, incoming.reinforcements ?? 1),
              tags: Array.from(new Set([...(existing.tags ?? []), ...(incoming.tags ?? [])])),
              ...(existing.supersededAt || incoming.supersededAt
                ? {
                    supersededAt:
                      existing.supersededAt && incoming.supersededAt
                        ? existing.supersededAt <= incoming.supersededAt
                          ? existing.supersededAt
                          : incoming.supersededAt
                        : (existing.supersededAt ?? incoming.supersededAt),
                  }
                : {}),
              ...(existing.archivedAt || incoming.archivedAt
                ? { archivedAt: existing.archivedAt ?? incoming.archivedAt }
                : {}),
            };
            this.nodes.set(mergedNode.id, mergedNode);
            this.persistNode(mergedNode);
            this.syncSearchIndex(mergedNode);
          } else {
            const isGuard =
              incoming.id.startsWith("guard:") ||
              incoming.kind === "guardrail" ||
              incoming.kind === "tombstone";
            const cleanNode: AtlasNode = {
              ...incoming,
              stratum: isGuard ? "crystallized_wisdom" : incoming.stratum,
              updatedAt: incoming.updatedAt || nowIso,
            };
            this.nodes.set(cleanNode.id, cleanNode);
            this.persistNode(cleanNode);
            this.syncSearchIndex(cleanNode);
          }
          appliedNodes++;
        } else if (entry.entityKind === "atlas_edge" && entry.payload && typeof entry.payload === "object") {
          const incoming = entry.payload as AtlasEdge;
          const existing = this.edges.get(incoming.id);
          const mergedEdge: AtlasEdge = existing
            ? {
                ...(incoming.updatedAt >= existing.updatedAt ? incoming : existing),
                weight: Math.max(existing.weight, incoming.weight ?? 1),
                ...(existing.supersededAt || incoming.supersededAt
                  ? { supersededAt: existing.supersededAt ?? incoming.supersededAt }
                  : {}),
              }
            : { ...incoming, updatedAt: incoming.updatedAt || nowIso };
          this.edges.set(mergedEdge.id, mergedEdge);
          this.persistEdge(mergedEdge);
          appliedEdges++;
        } else if (entry.entityKind === "kv_record") {
          const sepIdx = entry.entityId.indexOf(":");
          if (sepIdx > 0) {
            const ns = entry.entityId.slice(0, sepIdx);
            const k = entry.entityId.slice(sepIdx + 1);
            const cur = this.getKvRecord(ns, k);
            if (!cur || entry.lamportClock >= cur.lamportClock) {
              this.upsertKvRecord(ns, k, entry.payload, entry.updatedAt || nowIso, false);
              appliedKv++;
            }
          }
        }
      }
      this.snapshotDirty = true;
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return { appliedNodes, appliedEdges, appliedKv };
  }

  /**
   * Wave P9.1a: 单事务幂等迁移器（10 -> 4 存储合一）：
   * 将存量活跃 JSON 主存（`ledger.json`、`mind-journal.json`、`duo-vault.json`、`gardener-sandbox.json`、
   * `self-evolution-sim.json`、`group-scribe-state.json`）在单个 SQLite 事务内无损合入 `atlas.db`，
   * 提交成功后将原文件原子重命名为 `*.migrated.bak`（`0o400` 只读保留 14 天备查）。
   */
  migrateLegacyJsonStoresToAtlas(params: {
    dataDir: string;
    stewardDir?: string;
    legacyKnowledgeGraph?: SugentKnowledgeGraph;
    nowIso?: string;
    retentionDays?: number;
  }): LegacyJsonMigrationSummary {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
    const retentionMs = Math.max(1, params.retentionDays ?? 14) * 86_400_000;
    const baseDataDir = path.resolve(params.dataDir);
    const stewardDir = params.stewardDir ? path.resolve(params.stewardDir) : path.join(baseDataDir, "sugent-stewardship");

    const fileSpecs: Array<{ filePath: string; namespace: string; key: string; companionPaths?: string[] }> = [
      {
        filePath: path.join(stewardDir, "ledger.json"),
        namespace: "stewardship_ledger",
        key: "snapshot",
        companionPaths: [path.join(stewardDir, "ledger-journal.jsonl")],
      },
      {
        filePath: path.join(stewardDir, "mind-journal.json"),
        namespace: "mind_journal",
        key: "snapshot",
      },
      {
        filePath: path.join(stewardDir, "gardener-sandbox.json"),
        namespace: "gardener_state",
        key: "default",
      },
      {
        filePath: path.join(baseDataDir, "self-evolution-sim.json"),
        namespace: "sim_store",
        key: "default",
      },
      {
        filePath: path.join(stewardDir, "group-scribe-state.json"),
        namespace: "group_scribe",
        key: "default",
      },
    ];

    const duoSpacesRoots = Array.from(
      new Set([path.join(baseDataDir, "duo-spaces"), path.join(stewardDir, "duo-spaces")]),
    );
    const duoKgPayloads: Array<{ spaceId: string; parsed: { nodes?: Array<Record<string, unknown>>; edges?: Array<Record<string, unknown>> } }> = [];
    for (const duoSpacesRoot of duoSpacesRoots) {
      if (!fs.existsSync(duoSpacesRoot)) continue;
      try {
        for (const entry of fs.readdirSync(duoSpacesRoot, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const spaceId = entry.name;
          const spacePath = path.join(duoSpacesRoot, spaceId);
          const kgJsonPath = path.join(spacePath, "duo-kg", "knowledge-graph.json");
          const altKgJsonPath = path.join(spacePath, "duo-kg", "graph.json");
          for (const candidateKg of [kgJsonPath, altKgJsonPath]) {
            if (fs.existsSync(candidateKg)) {
              try {
                const parsedKg = JSON.parse(fs.readFileSync(candidateKg, "utf8")) as {
                  nodes?: Array<Record<string, unknown>>;
                  edges?: Array<Record<string, unknown>>;
                };
                duoKgPayloads.push({ spaceId, parsed: parsedKg });
              } catch {
                /* ignore malformed duo kg */
              }
            }
          }
          fileSpecs.push({
            filePath: path.join(spacePath, "duo-vault.json"),
            namespace: "duo_vault",
            key: spaceId,
            companionPaths: [
              kgJsonPath,
              altKgJsonPath,
              path.join(spacePath, "duo-kg", "kg-journal.jsonl"),
            ],
          });
        }
      } catch {
        /* ignore unreadable duo-spaces dir */
      }
    }

    const stagedImports: Array<{
      spec: (typeof fileSpecs)[number];
      parsed: unknown;
    }> = [];
    let skippedMissingCount = 0;
    let alreadyMigratedCount = 0;

    for (const spec of fileSpecs) {
      if (!fs.existsSync(spec.filePath)) {
        if (fs.existsSync(`${spec.filePath}.migrated.bak`)) {
          alreadyMigratedCount++;
        } else {
          skippedMissingCount++;
        }
        continue;
      }
      const raw = fs.readFileSync(spec.filePath, "utf8").trim();
      if (!raw) {
        skippedMissingCount++;
        continue;
      }
      const parsed = JSON.parse(raw) as unknown;
      stagedImports.push({ spec, parsed });
    }

    const backfilledNeverDecayNodes = this.backfillNeverDecayNodes();

    let importedLegacyKgNodes = 0;
    const kgOnceFlag = this.getKvRecord<{ importedAt: string }>("migration_ledger", "legacy_kg_v1");
    if (!kgOnceFlag && params.legacyKnowledgeGraph && params.legacyKnowledgeGraph.allNodes().length > 0) {
      const imp = this.importFromLegacyKnowledgeGraph(params.legacyKnowledgeGraph, nowIso);
      importedLegacyKgNodes = imp.importedNodes;
      this.upsertKvRecord("migration_ledger", "legacy_kg_v1", { importedAt: nowIso }, nowIso, false);
    }

    const migratedFiles: LegacyJsonMigrationSummary["migratedFiles"] = [];
    let migratedTranscriptTurns = 0;
    const webTurnsJsonlPath = path.join(stewardDir, "steward-web-turns.jsonl");
    if (fs.existsSync(webTurnsJsonlPath)) {
      const streamed = streamMigrateWebTurnsJsonlToSqlite({
        db: this.db,
        jsonlPath: webTurnsJsonlPath,
      });
      migratedTranscriptTurns = streamed.migratedTurns;
      if (streamed.migratedFile) {
        this.upsertKvRecord(
          "migration_ledger",
          "transcript_turns:default",
          {
            sourcePath: streamed.migratedFile.sourcePath,
            backupPath: streamed.migratedFile.backupPath,
            migratedAtIso: nowIso,
            migratedAtMs: nowMs,
            retainUntilMs: nowMs + retentionMs,
          },
          nowIso,
          false,
        );
        migratedFiles.push({
          sourcePath: streamed.migratedFile.sourcePath,
          backupPath: streamed.migratedFile.backupPath,
          namespace: "transcript_turns",
          key: "default",
        });
      }
    } else if (fs.existsSync(`${webTurnsJsonlPath}.migrated.bak`)) {
      alreadyMigratedCount++;
    } else {
      skippedMissingCount++;
    }

    if (stagedImports.length === 0 && duoKgPayloads.length === 0) {
      return {
        migratedFiles,
        skippedMissingCount,
        alreadyMigratedCount,
        importedLegacyKgNodes,
        migratedTranscriptTurns,
        backfilledNeverDecayNodes,
      };
    }

    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const item of stagedImports) {
        const existingKv = this.getKvRecord(item.spec.namespace, item.spec.key);
        if (!existingKv) {
          this.upsertKvRecord(
            item.spec.namespace,
            item.spec.key,
            item.parsed,
            nowIso,
            item.spec.namespace === "stewardship_ledger" || item.spec.namespace === "mind_journal",
          );
        }
        this.upsertKvRecord(
          "migration_ledger",
          `${item.spec.namespace}:${item.spec.key}`,
          {
            sourcePath: item.spec.filePath,
            backupPath: `${item.spec.filePath}.migrated.bak`,
            migratedAtIso: nowIso,
            migratedAtMs: nowMs,
            retainUntilMs: nowMs + retentionMs,
          },
          nowIso,
          false,
        );
      }
      for (const dkg of duoKgPayloads) {
        const plane: GraphPlaneId = `relational:duo:${dkg.spaceId}`;
        for (const rawNode of dkg.parsed.nodes ?? []) {
          const nid = String(rawNode.id ?? "").trim();
          const name = String(rawNode.name ?? "").trim();
          const summary = String(rawNode.summary ?? "").trim();
          if (!nid || !name || this.nodes.has(nid) || looksSecret(`${name}\n${summary}`)) continue;
          const merged: AtlasNode = {
            id: nid,
            plane,
            stratum: Number(rawNode.reinforcements ?? 1) >= 3 ? "crystallized_wisdom" : "verified_fact",
            kind: (typeof rawNode.kind === "string" ? rawNode.kind : "concept") as AtlasNode["kind"],
            name,
            summary,
            tags: Array.isArray(rawNode.tags) ? rawNode.tags.map(String) : ["duo"],
            principalAcl: ["owner:M", "partner:W"],
            reinforcements: Math.max(1, Number(rawNode.reinforcements ?? 1)),
            confidence: 0.88,
            sourceTrust: "mutual_endorsed",
            decayPolicy: "never",
            updatedAt: typeof rawNode.updatedAt === "string" ? rawNode.updatedAt : nowIso,
          };
          this.nodes.set(merged.id, merged);
          this.persistNode(merged);
          this.syncSearchIndex(merged);
          importedLegacyKgNodes++;
        }
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    for (const item of stagedImports) {
      const bakPath = `${item.spec.filePath}.migrated.bak`;
      try {
        if (fs.existsSync(bakPath)) {
          fs.chmodSync(bakPath, 0o600);
        }
        fs.renameSync(item.spec.filePath, bakPath);
        try {
          fs.chmodSync(bakPath, 0o400);
        } catch {
          /* ignore non-posix fs */
        }
        for (const comp of item.spec.companionPaths ?? []) {
          if (fs.existsSync(comp)) {
            const compBak = `${comp}.migrated.bak`;
            if (fs.existsSync(compBak)) fs.chmodSync(compBak, 0o600);
            fs.renameSync(comp, compBak);
            try {
              fs.chmodSync(compBak, 0o400);
            } catch {
              /* ignore */
            }
          }
        }
        migratedFiles.push({
          sourcePath: item.spec.filePath,
          backupPath: bakPath,
          namespace: item.spec.namespace,
          key: item.spec.key,
        });
      } catch {
        /* if file was concurrently moved, SQLite already holds authoritative state */
      }
    }

    return {
      migratedFiles,
      skippedMissingCount,
      alreadyMigratedCount,
      importedLegacyKgNodes,
      migratedTranscriptTurns,
      backfilledNeverDecayNodes,
    };
  }

  pruneExpiredMigrationBackups(nowMs = Date.now()): string[] {
    const purged: string[] = [];
    for (const rec of this.listKvRecords<{ backupPath?: string; retainUntilMs?: number }>("migration_ledger")) {
      const bak = rec.payload?.backupPath;
      const retainUntil = rec.payload?.retainUntilMs;
      if (!bak || typeof retainUntil !== "number" || nowMs < retainUntil) continue;
      if (fs.existsSync(bak)) {
        try {
          fs.chmodSync(bak, 0o600);
          fs.rmSync(bak, { force: true });
          purged.push(bak);
        } catch {
          /* ignore */
        }
      }
      this.deleteKvRecord("migration_ledger", rec.key);
    }
    return purged;
  }
}
