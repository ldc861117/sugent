/**
 * Sugent 双人关系幕僚与记忆晶化引擎（src/sugent/duo-steward-crystallizer.ts）
 *
 * 设计红线与架构契约：
 * 1. 公私域绝对物理隔离：所有双人空间数据独立存储于 `<dataDir>/duo-spaces/<safeSpaceId>/`（0o700/0o600），
 *    拥有专属 `SugentKnowledgeGraph` 实例，零权限读取主理人 `owner_private` / `work_project` 五维账本；
 * 2. 安全信封与防注入：所有外部投喂（网站对话、日志、校准及预留的微信助理号双人群切片）强制经
 *    `sealExternalEvent`（`privilegedFieldMode: "strip"`）密封为 0o400 只读上下文，并经 `looksSecret` 拦截密钥；
 * 3. DreamSandbox 渐进印证与时效排他更替（不翻旧账）：
 *    候选星晶（`candidate`）经任一方/双方共鸣确认或累计印证满 3 次晋升为 `crystallized`，
 *    同 `topicKey` 新星晶转正时自动将旧星晶置为 `superseded`（并在独立图谱写入 `exclusive: true` 排他边），
 *    召回层严格过滤 `superseded` / `archived` 节点；
 * 4. 网关中立与 `mode: "none"` 离线退路：模型调用统一经 `gateway.ts` 按角色（`steward` / `executor`）路由，
 *    无在线端点时自动切换确定性提炼与结构化离线回退，确保 100% 单机闭环可用。
 */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { SymmetricPrivatePocketVault } from "./cognitive-membrane.js";
import { getDefaultDomainPackRegistry } from "./domain-packs.js";
import { resolveSugentGatewayConfig, selectModelForRole } from "./gateway.js";
import { SugentKnowledgeGraph } from "./knowledge-graph.js";
import type { DuoOwnerPanoramicView } from "./panoramic-confidant.js";
import { looksDuoSecret as looksSecret, looksDuoSecret } from "./policy-and-preflight-kernel.js";
import { sealExternalEvent } from "./security-envelope.js";
import type { AtlasKvStorePort } from "./stereoscopic-atlas.js";
import type { ModelRole, SugentGatewayConfig } from "./types.js";

export { looksDuoSecret };

export const DUO_STEWARD_PACK_ID = "duo-relationship-steward" as const;
export const DEFAULT_DUO_SPACE_ID = "duo-default" as const;
export const DUO_CRYSTAL_PROMOTE_THRESHOLD = 3;

export type DuoPartnerRole = "M" | "W";

export type DuoCrystalKind =
  | "consensus_tacit"
  | "friction_antidote"
  | "stage_evolution"
  | "micro_card";

export type DuoCrystalStatus =
  | "candidate"
  | "crystallized"
  | "superseded"
  | "archived";

export interface DuoCrystal {
  id: string;
  spaceId: string;
  topicKey: string;
  kind: DuoCrystalKind;
  status: DuoCrystalStatus;
  title: string;
  summary: string;
  orbitalMetaphor?: string;
  triggerSignal?: string;
  gentleAction?: string;
  evidenceRefs: string[];
  confidence: number;
  reinforcements: number;
  endorsedBy: DuoPartnerRole[];
  supersededBy?: string;
  supersededAt?: string;
  sourcePeriod?: string;
  createdAt: string;
  updatedAt: string;
}

export type DuoCommitmentCategory =
  | "keep"
  | "adjust"
  | "quality_time"
  | "safety_net"
  | "wish";

export type DuoCommitmentStatus =
  | "active"
  | "echoed"
  | "fulfilled"
  | "archived";

export interface DuoMicroCommitment {
  id: string;
  spaceId: string;
  category: DuoCommitmentCategory;
  title: string;
  detail: string;
  proposer: DuoPartnerRole | "both";
  status: DuoCommitmentStatus;
  echoCount: number;
  lastEchoNote?: string;
  sourceRef?: string;
  targetPeriod?: string;
  createdAt: string;
  updatedAt: string;
}

export type DuoSynthesisScope = "7d" | "30d" | "quarter" | "topic";

export interface DuoSynthesisReport {
  id: string;
  spaceId: string;
  scopeType: DuoSynthesisScope;
  scopeLabel: string;
  requestedBy: DuoPartnerRole | "cron";
  headline: string;
  orbitPulseSummary: string;
  keyHighlights: string[];
  tensionAndRepair: string[];
  agreementEchoes: string[];
  proposedCrystalIds: string[];
  proposedCommitmentIds: string[];
  closingQuestion: string;
  modelUsed: string;
  createdAt: string;
}

export interface DuoSourceBundle {
  spaceId?: string;
  scopeType?: DuoSynthesisScope;
  topicQuery?: string;
  requestedBy?: DuoPartnerRole | "cron";
  partnerLabels?: { M: string; W: string };
  diaries?: Array<{
    id?: string | number;
    date: string;
    author: DuoPartnerRole;
    title: string;
    content: string;
    mood?: string;
  }>;
  events?: Array<{
    id?: string | number;
    date: string;
    author: DuoPartnerRole | "SYSTEM";
    title: string;
    content: string;
    mood?: string;
    gravity?: string;
  }>;
  reconciles?: Array<{
    targetMonth: string;
    author: DuoPartnerRole;
    summaryText?: string;
    actionKeep?: string;
    actionAdjust?: string;
    actionQualityTime?: string;
    actionSafetyNet?: string;
  }>;
  chatSlices?: Array<{
    timestamp: string;
    sender: DuoPartnerRole;
    content: string;
  }>;
  stewardTurns?: Array<{
    role: "user" | "assistant";
    content: string;
  }>;
  synastrySummary?: string;
}

export interface DuoEnvoyGroupMessageInput {
  messageId: string;
  groupId: string;
  senderId: string;
  senderPartnerRole?: DuoPartnerRole;
  text: string;
  atIso?: string;
  rawExtra?: Record<string, unknown>;
}

export interface DuoLlmEndpoint {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface DuoStewardCrystallizerOptions {
  dataDir: string;
  atlas?: AtlasKvStorePort;
  atlasOnly?: boolean;
  getGatewayConfig?: () => SugentGatewayConfig;
  resolveRoleEndpoint?: (role: ModelRole) => DuoLlmEndpoint | undefined;
  fetchImpl?: typeof fetch;
  bridgeTokens?: readonly string[];
  allowedEnvoyGroupIds?: readonly string[];
  selfEnvoyWxid?: string;
  autoCandidateDebounceMs?: number;
  autoCandidateMinUserTurns?: number;
  onVaultUpdated?: (spaceId: string) => void;
  nowIso?: () => string;
}

export interface DuoBridgeSyncCounts {
  synastryUpdated: boolean;
  reflectionsUpserted: number;
  crystalsUpserted: number;
  commitmentsUpserted: number;
  reportsUpserted: number;
  skippedSecretCount: number;
}

export type DuoBridgeAuthMode = "capability_ed25519" | "bridge_token";

export interface DuoBridgeDiagnostics {
  bridgeTokenConfigured: boolean;
  configuredTokenCount: number;
  storedSpaceIds: string[];
  primarySpaceId: string;
  totalRequestsAccepted: number;
  totalRequestsRejected: number;
  totalSecretFilteredDrops: number;
  lastAuthMode?: DuoBridgeAuthMode;
  capabilityAcceptedCount?: number;
  bridgeTokenAcceptedCount?: number;
  lastInboundAt?: string;
  lastInboundRoute?: string;
  lastInboundSpaceId?: string;
  lastSyncCounts?: DuoBridgeSyncCounts;
  lastErrorAt?: string;
  lastErrorRoute?: string;
  lastErrorReason?: string;
}

export interface DuoSyncBackfillInput {
  spaceId?: string;
  partnerLabels?: { M: string; W: string };
  synastrySummary?: string;
  diaries?: DuoSourceBundle["diaries"];
  reconciles?: DuoSourceBundle["reconciles"];
  crystals?: Array<{
    id?: string;
    topicKey: string;
    kind: DuoCrystalKind;
    status?: DuoCrystalStatus;
    title: string;
    summary: string;
    orbitalMetaphor?: string;
    triggerSignal?: string;
    gentleAction?: string;
    evidenceRefs?: string[];
    endorsedBy?: DuoPartnerRole[];
    sourcePeriod?: string;
    createdAt?: string;
    updatedAt?: string;
  }>;
  commitments?: Array<{
    id?: string;
    category: DuoCommitmentCategory;
    title: string;
    detail: string;
    proposer: DuoPartnerRole | "both";
    status?: DuoCommitmentStatus;
    echoCount?: number;
    lastEchoNote?: string;
    sourceRef?: string;
    targetPeriod?: string;
  }>;
  reports?: Array<{
    id?: string;
    scopeType?: DuoSynthesisScope;
    scopeLabel: string;
    requestedBy?: DuoPartnerRole | "cron";
    headline: string;
    orbitPulseSummary: string;
    keyHighlights?: string[];
    tensionAndRepair?: string[];
    agreementEchoes?: string[];
    closingQuestion?: string;
    modelUsed?: string;
    createdAt?: string;
  }>;
}

export interface DuoSyncBackfillResult extends DuoBridgeSyncCounts {
  ok: true;
  spaceId: string;
  vault: DuoVaultSnapshot;
}

export interface DuoPocketPartnerSummary {
  totalNotes: number;
  encryptedNotes: number;
  promotedCount: number;
}

export interface DuoVaultSnapshot {
  spaceId: string;
  packId: typeof DUO_STEWARD_PACK_ID;
  updatedAt: string;
  crystals: {
    crystallized: DuoCrystal[];
    candidates: DuoCrystal[];
    supersededCount: number;
  };
  commitments: DuoMicroCommitment[];
  recentReports: DuoSynthesisReport[];
  activeSubgraphMarkdown: string;
  pocketSummary?: {
    M: DuoPocketPartnerSummary;
    W: DuoPocketPartnerSummary;
  };
}

interface PendingAutoDialoguePayload {
  spaceId: string;
  speaker: DuoPartnerRole;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  partnerLabels?: { M: string; W: string };
}

const AUTO_CRYSTAL_RESONANCE_CUE_RE =
  /(?:达成共识|以后咱们就|以后我们就|我们约好|咱们约好|就这么约定|就这么定|这个默契|很有共鸣|先发安心信号|先给安心信号|留白不谈工作|周五晚不加班|不冷战)/;

interface PersistedDuoSpaceState {
  version: 1;
  spaceId: string;
  updatedAt: string;
  crystals: DuoCrystal[];
  commitments: DuoMicroCommitment[];
  reports: DuoSynthesisReport[];
  synastrySummary?: string;
  ownerReflections?: Array<{
    id: string;
    kind: "diary" | "reconcile" | "chat_note";
    date: string;
    summary: string;
    mood?: string;
  }>;
}

const VALID_CRYSTAL_KINDS = new Set<DuoCrystalKind>([
  "consensus_tacit",
  "friction_antidote",
  "stage_evolution",
  "micro_card",
]);

const VALID_COMMITMENT_CATEGORIES = new Set<DuoCommitmentCategory>([
  "keep",
  "adjust",
  "quality_time",
  "safety_net",
  "wish",
]);

function resolveDefaultPartnerLabels(): { M: string; W: string } {
  const rel = getDefaultDomainPackRegistry().getRelationalDefaults();
  return {
    M: rel.participantLabels.M || "主理人",
    W: rel.participantLabels.W || "伴侣",
  };
}

function resolveDefaultDuoSpaceId(): string {
  const rel = getDefaultDomainPackRegistry().getRelationalDefaults();
  return rel.defaultSpaceId || DEFAULT_DUO_SPACE_ID;
}

export function sanitizeDuoSpaceId(raw?: string): string {
  const fallback = resolveDefaultDuoSpaceId();
  const cleaned = String(raw ?? fallback)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || fallback;
}

export function normalizeCrystalTopicKey(raw: string): string {
  const cleaned = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56);
  return cleaned || "orbital-insight";
}

function assertDuoNoSecrets(fields: Array<string | undefined>, label: string): void {
  for (const text of fields) {
    if (typeof text === "string" && text.trim() && looksSecret(text)) {
      throw new Error(`Refused secret-like content in Duo ${label}.`);
    }
  }
}

function writeAtomic600(filePath: string, payload: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    /* ignore non-posix fs */
  }
  fs.renameSync(tmp, filePath);
}

function sha256Buf(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

function extractFirstJsonObject(raw: string): Record<string, any> | null {
  const cleaned = String(raw ?? "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[0]);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 构建「Sugent · 星轨幕僚」标准系统提示词：
 * - 褪去“本仙人/吾乃”等古风戏服词；
 * - 平等守护两颗星体（Pluto 与 Charon），严禁偏袒、严禁提及冰冷量表分数或临床标签；
 * - 自动注入当前生效星晶与在途双人微约定，并严格排除已 `superseded` 的旧认知（不翻旧账）。
 */
export function buildDuoStewardSystemPrompt(params: {
  speaker: DuoPartnerRole;
  partnerLabels?: { M: string; W: string };
  activeCrystals: readonly DuoCrystal[];
  activeCommitments: readonly DuoMicroCommitment[];
  baselineContext?: string;
  episodicContext?: string;
  retrievedContext?: string;
  weatherCapsuleContext?: string;
  siliconCharterBlock?: string;
}): string {
  const labels = params.partnerLabels ?? resolveDefaultPartnerLabels();
  const speakerName = params.speaker === "M" ? `${labels.M} (Pluto)` : `${labels.W} (Charon)`;
  const partnerName = params.speaker === "M" ? `${labels.W} (Charon)` : `${labels.M} (Pluto)`;

  const activeOnly = params.activeCrystals.filter((c) => c.status === "crystallized");
  const crystalLines =
    activeOnly.length > 0
      ? activeOnly
          .slice(0, 8)
          .map((c) => {
            const extras = [
              c.orbitalMetaphor ? `隐喻：${c.orbitalMetaphor}` : "",
              c.triggerSignal ? `触发信号：${c.triggerSignal}` : "",
              c.gentleAction ? `调频配方：${c.gentleAction}` : "",
            ]
              .filter(Boolean)
              .join("｜");
            return `- [${c.kind} · topic:${c.topicKey}] 《${c.title}》：${c.summary}${extras ? `（${extras}）` : ""}`;
          })
          .join("\n")
      : "暂无已凝结星晶，请在对话中敏锐捕捉值得沉淀的相处共识。";

  const commitmentLines =
    params.activeCommitments.length > 0
      ? params.activeCommitments
          .filter((m) => m.status === "active" || m.status === "echoed")
          .slice(0, 6)
          .map(
            (m) =>
              `- [${m.category}] ${m.title}：${m.detail}${m.echoCount > 0 ? `（已温暖回响 ${m.echoCount} 次）` : ""}`,
          )
          .join("\n")
      : "暂无在途微约定。";

  return [
    `你是「Sugent · 星轨幕僚」(Sugent Orbital Steward)，专为 ${labels.M} (Pluto) 与 ${labels.W} (Charon) 守护并梳理这段双星关系的私人关系幕僚与记忆晶化师。`,
    "你同时也是具有独立伦理定力的「硅基个体」(Silicon Individual) 调停者：尊重双方隐私边界，只依共鸣星晶与脱敏天气态势温和护航。",
    `当前对话视角：${speakerName}（伴侣为 ${partnerName}）。`,
    "",
    "【语气与人格铁律】",
    "1. 褪去“本仙人”、“吾乃”等古风戏服腔，采用现代、温柔克制、敏锐通透且带星轨引力美学的编辑档案口吻；既有宇宙与天体物理的浪漫温度，又有 Sugent 幕僚清晰的结构化总结与洞察力。",
    "2. 平等守护双星：绝对禁止偏袒任何一方，把双方的反应差异理解为不同星核的保护机制（如压缩自稳核 vs 敏锐感知核），严禁输出量表分数、MBTI 代码或生硬说教。",
    "3. 时效认知纪律（严禁翻旧账）：下方【当期生效关系星晶】代表两人最新验证的相处规律，已自动覆盖早期过时阶段；切勿反复翻炒早已化解的陈年摩擦。",
    "4. 自然回响与留白：若话题与【在途双人微约定】契合，可轻柔呼应而非催办考核；文末以一句温和开阔的星空或相处省思发问收尾。",
    ...(params.siliconCharterBlock ? ["", params.siliconCharterBlock] : []),
    ...(params.weatherCapsuleContext ? ["", params.weatherCapsuleContext] : []),
    "",
    "=== 当期生效关系星晶 (Active Relationship Crystals) ===",
    crystalLines,
    "",
    "=== 在途双人微约定 (Active Duo Micro-Commitments) ===",
    commitmentLines,
    ...(params.baselineContext ? ["", params.baselineContext] : []),
    ...(params.episodicContext ? ["", params.episodicContext] : []),
    ...(params.retrievedContext ? ["", params.retrievedContext] : []),
  ].join("\n");
}

export class DuoStewardCrystallizer {
  private readonly rootDir: string;
  private readonly nowIsoFn: () => string;
  private readonly tokenDigests: Buffer[];
  private readonly allowedGroupIds: Set<string>;
  private readonly autoCandidateDebounceMs: number;
  private readonly autoCandidateMinUserTurns: number;
  private readonly spaces = new Map<string, PersistedDuoSpaceState>();
  private readonly graphs = new Map<string, SugentKnowledgeGraph>();
  private readonly rollingDialogues = new Map<
    string,
    Array<{ role: "user" | "assistant"; content: string }>
  >();
  private readonly pendingAutoTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly pendingAutoPayloads = new Map<string, PendingAutoDialoguePayload>();
  private readonly inflightAutoPromises = new Map<string, Promise<DuoCrystal | null>>();
  private disposed = false;
  private totalRequestsAccepted = 0;
  private totalRequestsRejected = 0;
  private totalSecretFilteredDrops = 0;
  private lastAuthMode?: DuoBridgeAuthMode;
  private capabilityAcceptedCount = 0;
  private bridgeTokenAcceptedCount = 0;
  private lastInboundAt?: string;
  private lastInboundRoute?: string;
  private lastInboundSpaceId?: string;
  private lastSyncCounts?: DuoBridgeSyncCounts;
  private lastErrorAt?: string;
  private lastErrorRoute?: string;
  private lastErrorReason?: string;
  readonly pockets: SymmetricPrivatePocketVault;

  constructor(private readonly opts: DuoStewardCrystallizerOptions) {
    this.rootDir = path.join(path.resolve(opts.dataDir), "duo-spaces");
    fs.mkdirSync(this.rootDir, { recursive: true, mode: 0o700 });
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
    this.autoCandidateDebounceMs = Math.max(0, Math.trunc(opts.autoCandidateDebounceMs ?? 300));
    this.autoCandidateMinUserTurns = Math.max(1, Math.trunc(opts.autoCandidateMinUserTurns ?? 2));
    this.pockets = new SymmetricPrivatePocketVault({
      duoRootDir: this.rootDir,
      nowIso: this.nowIsoFn,
    });

    const rawTokens = Array.from(
      new Set(
        [
          ...(opts.bridgeTokens ?? []),
          process.env.SUGENT_DUO_BRIDGE_TOKEN ?? "",
        ]
          .map((t) => String(t ?? "").trim())
          .filter((t) => t.length >= 12),
      ),
    );
    this.tokenDigests = rawTokens.map(sha256Buf);
    this.allowedGroupIds = new Set(
      (opts.allowedEnvoyGroupIds ?? [])
        .map((id) => String(id ?? "").trim())
        .filter(Boolean),
    );
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.pendingAutoTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingAutoTimers.clear();
    this.pendingAutoPayloads.clear();
  }

  isBridgeTokenConfigured(): boolean {
    return this.tokenDigests.length > 0;
  }

  /**
   * 恒定时间比对 `SUGENT_DUO_BRIDGE_TOKEN`（仅授权 `/amb/api/steward/duo/*`，与主理人管理令牌物理隔离）。
   */
  verifyBridgeToken(candidate: string | undefined): boolean {
    const clean = String(candidate ?? "").trim();
    if (!clean || this.tokenDigests.length === 0) return false;
    const digest = sha256Buf(clean);
    let matched = false;
    for (const target of this.tokenDigests) {
      if (crypto.timingSafeEqual(digest, target)) {
        matched = true;
      }
    }
    return matched;
  }

  /**
   * 记录脱敏的 Duo 桥接遥测事件（严禁存储任何令牌明文或被拦截的敏感原文）。
   */
  recordBridgeEvent(params: {
    route: string;
    ok: boolean;
    spaceId?: string;
    reason?: string;
    syncCounts?: DuoBridgeSyncCounts;
    authMode?: DuoBridgeAuthMode;
  }): void {
    const now = this.nowIsoFn();
    const cleanRoute = String(params.route || "").trim().slice(0, 80);
    if (params.authMode) {
      this.lastAuthMode = params.authMode;
    }
    if (params.ok) {
      this.totalRequestsAccepted += 1;
      if (params.authMode === "capability_ed25519") {
        this.capabilityAcceptedCount += 1;
      } else if (params.authMode === "bridge_token") {
        this.bridgeTokenAcceptedCount += 1;
      }
      this.lastInboundAt = now;
      if (cleanRoute) this.lastInboundRoute = cleanRoute;
      if (params.spaceId && params.spaceId.trim()) {
        this.lastInboundSpaceId = sanitizeDuoSpaceId(params.spaceId);
      }
      if (params.syncCounts) {
        this.lastSyncCounts = { ...params.syncCounts };
      }
    } else {
      this.totalRequestsRejected += 1;
      this.lastErrorAt = now;
      if (cleanRoute) this.lastErrorRoute = cleanRoute;
      if (params.reason) {
        this.lastErrorReason = String(params.reason).trim().slice(0, 120);
      }
    }
  }

  getBridgeDiagnostics(): DuoBridgeDiagnostics {
    const storedIds = new Set<string>();
    for (const [sid, state] of this.spaces.entries()) {
      if (
        state.synastrySummary ||
        state.crystals.length > 0 ||
        state.commitments.length > 0 ||
        state.reports.length > 0 ||
        (state.ownerReflections?.length ?? 0) > 0
      ) {
        storedIds.add(sid);
      }
    }
    if (this.opts.atlas) {
      for (const kv of this.opts.atlas.listKvRecords<PersistedDuoSpaceState>("duo_vault")) {
        if (kv.key) storedIds.add(kv.key);
      }
    }
    if (fs.existsSync(this.rootDir)) {
      try {
        for (const entry of fs.readdirSync(this.rootDir, { withFileTypes: true })) {
          if (entry.isDirectory()) storedIds.add(sanitizeDuoSpaceId(entry.name));
        }
      } catch {
        /* ignore fs scan errors */
      }
    }
    return {
      bridgeTokenConfigured: this.tokenDigests.length > 0,
      configuredTokenCount: this.tokenDigests.length,
      storedSpaceIds: Array.from(storedIds).sort(),
      primarySpaceId: this.resolvePrimarySpaceId(),
      totalRequestsAccepted: this.totalRequestsAccepted,
      totalRequestsRejected: this.totalRequestsRejected,
      totalSecretFilteredDrops: this.totalSecretFilteredDrops,
      ...(this.lastAuthMode ? { lastAuthMode: this.lastAuthMode } : {}),
      capabilityAcceptedCount: this.capabilityAcceptedCount,
      bridgeTokenAcceptedCount: this.bridgeTokenAcceptedCount,
      ...(this.lastInboundAt ? { lastInboundAt: this.lastInboundAt } : {}),
      ...(this.lastInboundRoute ? { lastInboundRoute: this.lastInboundRoute } : {}),
      ...(this.lastInboundSpaceId ? { lastInboundSpaceId: this.lastInboundSpaceId } : {}),
      ...(this.lastSyncCounts ? { lastSyncCounts: { ...this.lastSyncCounts } } : {}),
      ...(this.lastErrorAt ? { lastErrorAt: this.lastErrorAt } : {}),
      ...(this.lastErrorRoute ? { lastErrorRoute: this.lastErrorRoute } : {}),
      ...(this.lastErrorReason ? { lastErrorReason: this.lastErrorReason } : {}),
    };
  }

  private spaceDir(spaceId: string): string {
    const safe = sanitizeDuoSpaceId(spaceId);
    const dir = path.join(this.rootDir, safe);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  private getSpaceGraph(spaceId: string): SugentKnowledgeGraph {
    const safe = sanitizeDuoSpaceId(spaceId);
    let kg = this.graphs.get(safe);
    if (!kg) {
      const atlasOnly = Boolean(this.opts.atlasOnly && this.opts.atlas);
      kg = new SugentKnowledgeGraph(atlasOnly ? ":memory:" : path.join(this.spaceDir(safe), "duo-kg"));
      this.graphs.set(safe, kg);
    }
    return kg;
  }

  private loadSpace(spaceId?: string): PersistedDuoSpaceState {
    const safe = sanitizeDuoSpaceId(spaceId);
    const cached = this.spaces.get(safe);
    if (cached) return cached;

    if (this.opts.atlas) {
      const kv = this.opts.atlas.getKvRecord<PersistedDuoSpaceState>("duo_vault", safe);
      if (kv?.payload && kv.payload.version === 1) {
        this.spaces.set(safe, kv.payload);
        return kv.payload;
      }
    }

    const stateFile = path.join(this.spaceDir(safe), "duo-vault.json");
    if (fs.existsSync(stateFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(stateFile, "utf8")) as PersistedDuoSpaceState;
        if (parsed && parsed.version === 1) {
          this.spaces.set(safe, parsed);
          if (this.opts.atlasOnly && this.opts.atlas) {
            this.opts.atlas.upsertKvRecord("duo_vault", safe, parsed, parsed.updatedAt || this.nowIsoFn(), false);
          }
          return parsed;
        }
      } catch {
        /* fallback to fresh state */
      }
    }

    const fresh: PersistedDuoSpaceState = {
      version: 1,
      spaceId: safe,
      updatedAt: this.nowIsoFn(),
      crystals: [],
      commitments: [],
      reports: [],
    };
    this.spaces.set(safe, fresh);
    return fresh;
  }

  private saveSpace(state: PersistedDuoSpaceState): void {
    state.updatedAt = this.nowIsoFn();
    if (this.opts.atlas) {
      this.opts.atlas.upsertKvRecord("duo_vault", state.spaceId, state, state.updatedAt, false);
    }
    if (!(this.opts.atlasOnly && this.opts.atlas)) {
      const stateFile = path.join(this.spaceDir(state.spaceId), "duo-vault.json");
      writeAtomic600(stateFile, state);
    }
  }

  private resolveEndpointForRole(role: ModelRole): DuoLlmEndpoint | undefined {
    const viaHook = this.opts.resolveRoleEndpoint?.(role);
    if (viaHook?.baseUrl && viaHook.apiKey) return viaHook;
    const gw = this.opts.getGatewayConfig?.() ?? resolveSugentGatewayConfig(undefined, {});
    if (gw.baseUrl && gw.apiKey) {
      return {
        baseUrl: gw.baseUrl,
        apiKey: gw.apiKey,
        model: selectModelForRole(gw, role),
      };
    }
    return undefined;
  }

  private resolveChatCompletionsUrl(baseUrl: string): string {
    const base = baseUrl.replace(/\/+$/, "");
    if (base.endsWith("/chat/completions")) return base;
    return base.endsWith("/v1") ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
  }

  private async callRoleChatJson(params: {
    role: ModelRole;
    systemPrompt: string;
    userPrompt: string;
    temperature?: number;
  }): Promise<{ text: string; modelUsed: string } | null> {
    const ep = this.resolveEndpointForRole(params.role);
    if (!ep) return null;
    const fetchFn = this.opts.fetchImpl ?? globalThis.fetch;
    if (typeof fetchFn !== "function") return null;

    const url = this.resolveChatCompletionsUrl(ep.baseUrl);

    try {
      const res = await fetchFn(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${ep.apiKey}`,
        },
        body: JSON.stringify({
          model: ep.model,
          temperature: params.temperature ?? 0.4,
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        }),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as any;
      const content = body?.choices?.[0]?.message?.content;
      if (typeof content === "string" && content.trim()) {
        return { text: content.trim(), modelUsed: String(body?.model || ep.model) };
      }
      return null;
    } catch {
      return null;
    }
  }

  private getPocketSummary(spaceId: string): {
    M: DuoPocketPartnerSummary;
    W: DuoPocketPartnerSummary;
  } {
    const summarizeFor = (viewer: DuoPartnerRole): DuoPocketPartnerSummary => {
      const notes = this.pockets.listPocketNotes({ spaceId, viewer });
      return {
        totalNotes: notes.length,
        encryptedNotes: notes.filter((n) => Boolean(n.encrypted)).length,
        promotedCount: notes.filter((n) => Boolean(n.promotedCrystalId)).length,
      };
    };
    return {
      M: summarizeFor("M"),
      W: summarizeFor("W"),
    };
  }

  /**
   * 获取指定双人空间的完整星晶库、微约定与近期深度复盘快照。
   */
  getVaultSnapshot(spaceId?: string, recallQuery = ""): DuoVaultSnapshot {
    const state = this.loadSpace(this.resolvePrimarySpaceId(spaceId));
    const kg = this.getSpaceGraph(state.spaceId);
    const crystallized = state.crystals
      .filter((c) => c.status === "crystallized")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const candidates = state.crystals
      .filter((c) => c.status === "candidate")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const supersededCount = state.crystals.filter((c) => c.status === "superseded").length;

    const subgraph = kg.recallSubgraph(recallQuery || state.spaceId, 2);

    return {
      spaceId: state.spaceId,
      packId: DUO_STEWARD_PACK_ID,
      updatedAt: state.updatedAt,
      crystals: {
        crystallized,
        candidates,
        supersededCount,
      },
      commitments: [...state.commitments].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      recentReports: [...state.reports]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 12),
      activeSubgraphMarkdown: subgraph.markdown,
      pocketSummary: this.getPocketSummary(state.spaceId),
    };
  }

  private recordSecretFilterDrop(field: string): void {
    this.totalSecretFilteredDrops += 1;
    this.lastErrorAt = this.nowIsoFn();
    this.lastErrorReason = `secret_filter_dropped:${field}`;
  }

  private ingestOwnerPanoramicArtifacts(params: {
    spaceId: string;
    synastrySummary?: string;
    ownerReflections?: Array<{
      id: string;
      kind: "diary" | "reconcile" | "chat_note";
      date: string;
      summary: string;
      mood?: string;
    }>;
  }): { synastryUpdated: boolean; reflectionsUpserted: number; skippedSecretCount: number } {
    const state = this.loadSpace(params.spaceId);
    let dirty = false;
    let synastryUpdated = false;
    let reflectionsUpserted = 0;
    let skippedSecretCount = 0;
    const cleanSyn = String(params.synastrySummary ?? "").trim();
    if (cleanSyn) {
      if (looksSecret(cleanSyn)) {
        skippedSecretCount += 1;
        this.recordSecretFilterDrop("synastrySummary");
      } else {
        const sliced = cleanSyn.slice(0, 1200);
        if (state.synastrySummary !== sliced) {
          state.synastrySummary = sliced;
          dirty = true;
          synastryUpdated = true;
        }
      }
    }
    if (params.ownerReflections?.length) {
      const list = [...(state.ownerReflections ?? [])];
      for (const item of params.ownerReflections) {
        const cleanSummary = item.summary.trim();
        if (!cleanSummary) continue;
        if (looksSecret(cleanSummary)) {
          skippedSecretCount += 1;
          this.recordSecretFilterDrop(`ownerReflection:${item.kind}`);
          continue;
        }
        const idx = list.findIndex((x) => x.id === item.id);
        const normalized = {
          id: item.id,
          kind: item.kind,
          date: item.date,
          summary: cleanSummary.slice(0, 280),
          ...(item.mood ? { mood: item.mood.trim().slice(0, 32) } : {}),
        };
        if (idx >= 0) {
          list[idx] = normalized;
        } else {
          list.unshift(normalized);
        }
        reflectionsUpserted += 1;
        dirty = true;
      }
      state.ownerReflections = list.slice(0, 24);
    }
    if (dirty) {
      this.saveSpace(state);
    }
    return { synastryUpdated, reflectionsUpserted, skippedSecretCount };
  }

  /**
   * 轻量幂等存量/增量同步接口（`POST /amb/api/steward/duo/sync`，零 LLM 消耗）：
   * - 支持 `bigfive-duo-site` 定时或保存时向中枢回填合盘底色、M 侧日笺/复盘、共创星晶、微约定与历史报告；
   * - 硬隐私红线：严格过滤 `diaries` 仅保留 `author === "M"`，绝不吸收伴侣 `W` 单方未公开日记；
   * - 硬主权红线：候选星晶重复同步绝不递增 `reinforcements` 强行转正，仅当传入 `status === "crystallized"` 且已获 `M` 与 `W` 双方共鸣时方以 `crystallized` 落盘。
   */
  syncBackfillSnapshot(
    input: DuoSyncBackfillInput,
    opts?: { authMode?: DuoBridgeAuthMode },
  ): DuoSyncBackfillResult {
    const spaceId = sanitizeDuoSpaceId(input.spaceId);
    const labels = input.partnerLabels ?? resolveDefaultPartnerLabels();
    const now = this.nowIsoFn();
    let skippedSecretCount = 0;

    // 仅密封安全元数据与 M 侧/共创摘要，严禁将伴侣 W 单方日记写入主理人侧安全信封
    this.sealDuoPayload({
      spaceId,
      source: "duo_site_sync",
      eventType: "duo_passive_sync",
      eventId: `sync-${Date.now()}`,
      title: `Duo Passive Sync (${spaceId})`,
      body: JSON.stringify({
        hasSynastry: Boolean(input.synastrySummary?.trim()),
        mDiariesCount: (input.diaries ?? []).filter((d) => d.author === "M").length,
        reconcilesCount: (input.reconciles ?? []).length,
        crystalsCount: (input.crystals ?? []).length,
        commitmentsCount: (input.commitments ?? []).length,
        reportsCount: (input.reports ?? []).length,
      }),
    });

    const mOwnerReflections: Array<{
      id: string;
      kind: "diary" | "reconcile" | "chat_note";
      date: string;
      summary: string;
      mood?: string;
    }> = [];
    for (const d of (input.diaries ?? []).filter((x) => x.author === "M").slice(0, 16)) {
      const summary = `${d.title ? `《${d.title}》：` : ""}${d.content}`.trim();
      if (summary) {
        mOwnerReflections.push({
          id: `diary-m-${d.id ?? d.date}-${crypto.createHash("sha256").update(summary).digest("hex").slice(0, 6)}`,
          kind: "diary",
          date: d.date || now.slice(0, 10),
          summary,
          ...(d.mood ? { mood: d.mood } : {}),
        });
      }
    }
    for (const r of (input.reconciles ?? []).filter((x) => x.author === "M").slice(0, 8)) {
      const summary = [
        r.summaryText,
        r.actionKeep ? `保持:${r.actionKeep}` : "",
        r.actionAdjust ? `微调:${r.actionAdjust}` : "",
      ]
        .filter(Boolean)
        .join("；")
        .trim();
      if (summary) {
        mOwnerReflections.push({
          id: `reconcile-m-${r.targetMonth || now.slice(0, 7)}`,
          kind: "reconcile",
          date: r.targetMonth || now.slice(0, 7),
          summary,
        });
      }
    }

    const panoOut = this.ingestOwnerPanoramicArtifacts({
      spaceId,
      ...(input.synastrySummary ? { synastrySummary: input.synastrySummary } : {}),
      ownerReflections: mOwnerReflections,
    });
    skippedSecretCount += panoOut.skippedSecretCount;

    let commitmentsUpserted = 0;
    for (const rec of input.reconciles ?? []) {
      const month = rec.targetMonth || now.slice(0, 7);
      const authorLabel = rec.author === "M" ? labels.M : labels.W;
      const slots: Array<{ cat: DuoCommitmentCategory; label: string; val?: string }> = [
        { cat: "keep", label: `${month} 继续保持`, val: rec.actionKeep },
        { cat: "adjust", label: `${month} 温和微调`, val: rec.actionAdjust },
        { cat: "quality_time", label: `${month} 高质共处`, val: rec.actionQualityTime },
        { cat: "safety_net", label: `${month} 安全网约定`, val: rec.actionSafetyNet },
      ];
      for (const s of slots) {
        const cleanVal = String(s.val ?? "").trim();
        if (!cleanVal || cleanVal === "无") continue;
        if (looksSecret(cleanVal)) {
          skippedSecretCount += 1;
          this.recordSecretFilterDrop(`reconcile:${s.cat}`);
          continue;
        }
        this.upsertCommitment({
          spaceId,
          category: s.cat,
          title: `${authorLabel} · ${s.label}`,
          detail: cleanVal.slice(0, 240),
          proposer: rec.author,
          sourceRef: `reconcile:${month}:${rec.author}:${s.cat}`,
          targetPeriod: month,
        });
        commitmentsUpserted += 1;
      }
    }

    const state = this.loadSpace(spaceId);
    let dirty = false;

    let crystalsUpserted = 0;
    for (const rawC of (input.crystals ?? []).slice(0, 48)) {
      const cleanTitle = String(rawC?.title ?? "").trim();
      const cleanSummary = String(rawC?.summary ?? "").trim();
      if (!cleanTitle || !cleanSummary) continue;
      const fields = [
        cleanTitle,
        cleanSummary,
        rawC.orbitalMetaphor,
        rawC.triggerSignal,
        rawC.gentleAction,
      ];
      if (fields.some((f) => typeof f === "string" && f.trim() && looksSecret(f))) {
        skippedSecretCount += 1;
        this.recordSecretFilterDrop("sync:crystal");
        continue;
      }
      const topicKey = normalizeCrystalTopicKey(rawC.topicKey || cleanTitle);
      const kind: DuoCrystalKind = VALID_CRYSTAL_KINDS.has(rawC.kind) ? rawC.kind : "consensus_tacit";
      const validEndorsed = Array.from(
        new Set(
          (Array.isArray(rawC.endorsedBy) ? rawC.endorsedBy : []).filter(
            (e): e is DuoPartnerRole => e === "M" || e === "W",
          ),
        ),
      );
      const canCrystallize =
        rawC.status === "crystallized" &&
        validEndorsed.includes("M") &&
        validEndorsed.includes("W");

      let existing = rawC.id?.trim()
        ? state.crystals.find((c) => c.id === rawC.id!.trim())
        : undefined;
      if (!existing) {
        existing = state.crystals.find(
          (c) =>
            c.topicKey === topicKey &&
            c.title.trim() === cleanTitle &&
            c.status !== "archived" &&
            c.status !== "superseded",
        );
      }
      if (existing) {
        existing.title = cleanTitle;
        existing.summary = cleanSummary;
        existing.kind = kind;
        if (rawC.orbitalMetaphor !== undefined) existing.orbitalMetaphor = rawC.orbitalMetaphor.trim();
        if (rawC.triggerSignal !== undefined) existing.triggerSignal = rawC.triggerSignal.trim();
        if (rawC.gentleAction !== undefined) existing.gentleAction = rawC.gentleAction.trim();
        if (rawC.sourcePeriod) existing.sourcePeriod = rawC.sourcePeriod;
        if (Array.isArray(rawC.evidenceRefs) && rawC.evidenceRefs.length > 0) {
          existing.evidenceRefs = Array.from(
            new Set([...existing.evidenceRefs, ...rawC.evidenceRefs.map(String)]),
          ).slice(0, 12);
        }
        for (const actor of validEndorsed) {
          if (!existing.endorsedBy.includes(actor)) existing.endorsedBy.push(actor);
        }
        existing.updatedAt = rawC.updatedAt || now;
        if (
          existing.status === "candidate" &&
          (canCrystallize || existing.endorsedBy.length >= 2)
        ) {
          this.promoteCrystalInternal(state, existing, now);
        }
      } else {
        const created: DuoCrystal = {
          id: rawC.id?.trim() || `crys-${topicKey.slice(0, 20)}-${crypto.randomUUID().slice(0, 6)}`,
          spaceId: state.spaceId,
          topicKey,
          kind,
          status: "candidate",
          title: cleanTitle,
          summary: cleanSummary,
          ...(rawC.orbitalMetaphor ? { orbitalMetaphor: rawC.orbitalMetaphor.trim() } : {}),
          ...(rawC.triggerSignal ? { triggerSignal: rawC.triggerSignal.trim() } : {}),
          ...(rawC.gentleAction ? { gentleAction: rawC.gentleAction.trim() } : {}),
          evidenceRefs: (rawC.evidenceRefs ?? []).map(String).slice(0, 12),
          confidence: canCrystallize ? 0.9 : 0.6,
          reinforcements: 1,
          endorsedBy: validEndorsed,
          ...(rawC.sourcePeriod ? { sourcePeriod: rawC.sourcePeriod } : {}),
          createdAt: rawC.createdAt || now,
          updatedAt: rawC.updatedAt || now,
        };
        state.crystals.push(created);
        if (canCrystallize) {
          this.promoteCrystalInternal(state, created, now);
        }
      }
      crystalsUpserted += 1;
      dirty = true;
    }

    for (const rawM of (input.commitments ?? []).slice(0, 48)) {
      const cleanTitle = String(rawM?.title ?? "").trim();
      const cleanDetail = String(rawM?.detail ?? "").trim();
      if (!cleanTitle || !cleanDetail) continue;
      if (
        looksSecret(cleanTitle) ||
        looksSecret(cleanDetail) ||
        (rawM.lastEchoNote && looksSecret(rawM.lastEchoNote))
      ) {
        skippedSecretCount += 1;
        this.recordSecretFilterDrop("sync:commitment");
        continue;
      }
      const proposer: DuoPartnerRole | "both" =
        rawM.proposer === "M" || rawM.proposer === "W" ? rawM.proposer : "both";
      const upserted = this.upsertCommitment({
        spaceId,
        ...(rawM.id ? { id: rawM.id } : {}),
        category: VALID_COMMITMENT_CATEGORIES.has(rawM.category) ? rawM.category : "wish",
        title: cleanTitle,
        detail: cleanDetail,
        proposer,
        ...(rawM.sourceRef ? { sourceRef: rawM.sourceRef } : {}),
        ...(rawM.targetPeriod ? { targetPeriod: rawM.targetPeriod } : {}),
      });
      const stored = state.commitments.find((m) => m.id === upserted.id);
      if (stored) {
        if (typeof rawM.echoCount === "number" && Number.isFinite(rawM.echoCount) && rawM.echoCount > stored.echoCount) {
          stored.echoCount = Math.trunc(rawM.echoCount);
          dirty = true;
        }
        if (rawM.lastEchoNote?.trim()) {
          stored.lastEchoNote = rawM.lastEchoNote.trim().slice(0, 240);
          dirty = true;
        }
        if (
          rawM.status === "echoed" ||
          rawM.status === "fulfilled" ||
          rawM.status === "archived"
        ) {
          stored.status = rawM.status;
          dirty = true;
        }
      }
      commitmentsUpserted += 1;
    }

    let reportsUpserted = 0;
    for (const rawR of (input.reports ?? []).slice(0, 24)) {
      const cleanHeadline = String(rawR?.headline ?? "").trim();
      const cleanPulse = String(rawR?.orbitPulseSummary ?? "").trim();
      if (!cleanHeadline || !cleanPulse) continue;
      const textFields = [
        cleanHeadline,
        cleanPulse,
        ...(rawR.keyHighlights ?? []),
        ...(rawR.tensionAndRepair ?? []),
        ...(rawR.agreementEchoes ?? []),
        rawR.closingQuestion ?? "",
      ];
      if (textFields.some((f) => typeof f === "string" && f.trim() && looksSecret(f))) {
        skippedSecretCount += 1;
        this.recordSecretFilterDrop("sync:report");
        continue;
      }
      const createdAt = rawR.createdAt || now;
      const scopeType: DuoSynthesisScope =
        rawR.scopeType === "7d" || rawR.scopeType === "30d" || rawR.scopeType === "quarter" || rawR.scopeType === "topic"
          ? rawR.scopeType
          : "30d";
      const report: DuoSynthesisReport = {
        id: rawR.id?.trim() || `dsyn-sync-${crypto.createHash("sha256").update(`${cleanHeadline}|${createdAt.slice(0, 10)}`).digest("hex").slice(0, 8)}`,
        spaceId: state.spaceId,
        scopeType,
        scopeLabel: String(rawR.scopeLabel || "双星档案同步复盘").trim().slice(0, 64),
        requestedBy: rawR.requestedBy === "W" || rawR.requestedBy === "cron" ? rawR.requestedBy : "M",
        headline: cleanHeadline.slice(0, 120),
        orbitPulseSummary: cleanPulse.slice(0, 800),
        keyHighlights: (rawR.keyHighlights ?? []).map(String).slice(0, 5),
        tensionAndRepair: (rawR.tensionAndRepair ?? []).map(String).slice(0, 4),
        agreementEchoes: (rawR.agreementEchoes ?? []).map(String).slice(0, 4),
        proposedCrystalIds: [],
        proposedCommitmentIds: [],
        closingQuestion: String(rawR.closingQuestion ?? "").trim().slice(0, 240),
        modelUsed: String(rawR.modelUsed || "duo-site-sync"),
        createdAt,
      };
      const existingIdx = state.reports.findIndex(
        (r) =>
          r.id === report.id ||
          (r.headline === report.headline && r.createdAt.slice(0, 10) === report.createdAt.slice(0, 10)),
      );
      if (existingIdx >= 0) {
        state.reports[existingIdx] = report;
      } else {
        state.reports.push(report);
      }
      reportsUpserted += 1;
      dirty = true;
    }
    if (state.reports.length > 24) {
      state.reports.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      state.reports.splice(0, state.reports.length - 24);
      dirty = true;
    }

    if (dirty) {
      this.saveSpace(state);
    }

    const syncCounts: DuoBridgeSyncCounts = {
      synastryUpdated: panoOut.synastryUpdated,
      reflectionsUpserted: panoOut.reflectionsUpserted,
      crystalsUpserted,
      commitmentsUpserted,
      reportsUpserted,
      skippedSecretCount,
    };
    this.recordBridgeEvent({
      route: "/amb/api/steward/duo/sync",
      ok: true,
      spaceId,
      syncCounts,
      ...(opts?.authMode ? { authMode: opts.authMode } : {}),
    });
    this.opts.onVaultUpdated?.(spaceId);

    return {
      ok: true,
      spaceId,
      ...syncCounts,
      vault: this.getVaultSnapshot(spaceId),
    };
  }

  private resolvePrimarySpaceId(explicitSpaceId?: string): string {
    if (explicitSpaceId && explicitSpaceId.trim()) {
      return sanitizeDuoSpaceId(explicitSpaceId);
    }
    const defId = sanitizeDuoSpaceId(undefined);
    const isPopulated = (s: PersistedDuoSpaceState): boolean =>
      Boolean(
        s.synastrySummary ||
          s.crystals.length > 0 ||
          s.commitments.length > 0 ||
          s.reports.length > 0 ||
          (s.ownerReflections?.length ?? 0) > 0,
      );
    const defState = this.loadSpace(defId);
    if (isPopulated(defState)) return defId;

    const candidates: PersistedDuoSpaceState[] = [];
    for (const s of this.spaces.values()) {
      if (isPopulated(s)) candidates.push(s);
    }
    if (this.opts.atlas) {
      for (const kv of this.opts.atlas.listKvRecords<PersistedDuoSpaceState>("duo_vault")) {
        if (kv.payload?.version === 1 && isPopulated(kv.payload)) {
          candidates.push(kv.payload);
        }
      }
    }
    if (fs.existsSync(this.rootDir)) {
      try {
        for (const entry of fs.readdirSync(this.rootDir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const st = this.loadSpace(entry.name);
          if (isPopulated(st)) {
            candidates.push(st);
          } else {
            const mNotes = this.pockets.listPocketNotes({ spaceId: entry.name, viewer: "M", targetOwner: "M" });
            if (mNotes.length > 0) return sanitizeDuoSpaceId(entry.name);
          }
        }
      } catch {
        /* ignore fs scan errors */
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
      return candidates[0]!.spaceId;
    }
    return defId;
  }

  /**
   * 面向主理人（`owner:M`）全景大脑的关系记忆回流视图：
   * - 包含双方共认星晶、待共鸣候选、在途微约定、近期复盘报告、合盘底色以及 M 侧个人记录；
   * - 伦理与安全硬约束：仅通过 `viewer: "M"` 读取 M 侧私密口袋，物理杜绝触碰伴侣 `W` 的未公开私密口袋。
   */
  getOwnerPanoramicView(spaceId?: string): DuoOwnerPanoramicView {
    const resolvedSpaceId = this.resolvePrimarySpaceId(spaceId);
    const state = this.loadSpace(resolvedSpaceId);
    const mNotes = this.pockets
      .listPocketNotes({ spaceId: state.spaceId, viewer: "M", targetOwner: "M" })
      .filter((n) => n.owner === "M")
      .map((n) => ({
        id: n.id,
        owner: "M" as const,
        ...(!n.encrypted && n.content ? { text: n.content } : {}),
        encrypted: n.encrypted,
        createdAt: n.createdAt,
      }));

    return {
      spaceId: state.spaceId,
      ...(state.synastrySummary ? { synastrySummary: state.synastrySummary } : {}),
      crystallizedCrystals: state.crystals
        .filter((c) => c.status === "crystallized")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((c) => ({
          id: c.id,
          kind: c.kind,
          title: c.title,
          summary: c.summary,
          ...(c.triggerSignal ? { triggerSignal: c.triggerSignal } : {}),
          ...(c.gentleAction ? { gentleAction: c.gentleAction } : {}),
          updatedAt: c.updatedAt,
        })),
      candidateCrystals: state.crystals
        .filter((c) => c.status === "candidate")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((c) => ({
          id: c.id,
          kind: c.kind,
          title: c.title,
          summary: c.summary,
          updatedAt: c.updatedAt,
        })),
      activeCommitments: state.commitments
        .filter((m) => m.status === "active" || m.status === "echoed")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((m) => ({
          id: m.id,
          category: m.category,
          title: m.title,
          detail: m.detail,
          proposer: m.proposer,
          updatedAt: m.updatedAt,
        })),
      recentReports: [...state.reports]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6)
        .map((r) => ({
          id: r.id,
          scopeLabel: r.scopeLabel,
          headline: r.headline,
          orbitPulseSummary: r.orbitPulseSummary,
          tensionAndRepair: [...r.tensionAndRepair],
          createdAt: r.createdAt,
        })),
      ownerSidePocketNotes: mNotes,
      ownerReflections: [...(state.ownerReflections ?? [])],
    };
  }

  /**
   * 写入或强化单枚星晶；若晋升为 `crystallized`，自动对同 `topicKey` 的旧星晶执行时效排他替代（`superseded`）。
   */
  upsertCrystal(input: {
    spaceId?: string;
    id?: string;
    topicKey: string;
    kind: DuoCrystalKind;
    title: string;
    summary: string;
    orbitalMetaphor?: string;
    triggerSignal?: string;
    gentleAction?: string;
    evidenceRefs?: string[];
    sourcePeriod?: string;
    endorseBy?: DuoPartnerRole;
    forceCrystallize?: boolean;
  }): DuoCrystal {
    assertDuoNoSecrets(
      [input.title, input.summary, input.orbitalMetaphor, input.triggerSignal, input.gentleAction],
      "crystal",
    );
    const state = this.loadSpace(input.spaceId);
    const now = this.nowIsoFn();
    const topicKey = normalizeCrystalTopicKey(input.topicKey || input.title);
    const kind: DuoCrystalKind = VALID_CRYSTAL_KINDS.has(input.kind)
      ? input.kind
      : "consensus_tacit";

    // 查找是否已有同 id，或同 topicKey 的待定候选（增量强化）
    let target = input.id
      ? state.crystals.find((c) => c.id === input.id)
      : state.crystals.find(
          (c) =>
            c.topicKey === topicKey &&
            c.status === "candidate" &&
            c.title.trim() === input.title.trim(),
        );

    if (target) {
      target.title = input.title.trim();
      target.summary = input.summary.trim();
      target.kind = kind;
      if (input.orbitalMetaphor !== undefined) target.orbitalMetaphor = input.orbitalMetaphor.trim();
      if (input.triggerSignal !== undefined) target.triggerSignal = input.triggerSignal.trim();
      if (input.gentleAction !== undefined) target.gentleAction = input.gentleAction.trim();
      if (input.sourcePeriod) target.sourcePeriod = input.sourcePeriod;
      target.evidenceRefs = Array.from(
        new Set([...target.evidenceRefs, ...(input.evidenceRefs ?? [])]),
      ).slice(0, 12);
      target.reinforcements += 1;
      target.confidence = Math.min(0.98, Math.round((target.confidence + 0.18) * 100) / 100);
      if (input.endorseBy && !target.endorsedBy.includes(input.endorseBy)) {
        target.endorsedBy.push(input.endorseBy);
      }
      target.updatedAt = now;
    } else {
      const id =
        input.id?.trim() || `crys-${topicKey.slice(0, 20)}-${crypto.randomUUID().slice(0, 6)}`;
      target = {
        id,
        spaceId: state.spaceId,
        topicKey,
        kind,
        status: "candidate",
        title: input.title.trim(),
        summary: input.summary.trim(),
        ...(input.orbitalMetaphor ? { orbitalMetaphor: input.orbitalMetaphor.trim() } : {}),
        ...(input.triggerSignal ? { triggerSignal: input.triggerSignal.trim() } : {}),
        ...(input.gentleAction ? { gentleAction: input.gentleAction.trim() } : {}),
        evidenceRefs: (input.evidenceRefs ?? []).slice(0, 12),
        confidence: 0.55,
        reinforcements: 1,
        endorsedBy: input.endorseBy ? [input.endorseBy] : [],
        ...(input.sourcePeriod ? { sourcePeriod: input.sourcePeriod } : {}),
        createdAt: now,
        updatedAt: now,
      };
      state.crystals.push(target);
    }

    const shouldPromote =
      Boolean(input.forceCrystallize) ||
      target.reinforcements >= DUO_CRYSTAL_PROMOTE_THRESHOLD ||
      target.endorsedBy.length >= 2;

    if (shouldPromote && target.status === "candidate") {
      this.promoteCrystalInternal(state, target, now);
    }

    this.saveSpace(state);
    return { ...target, endorsedBy: [...target.endorsedBy], evidenceRefs: [...target.evidenceRefs] };
  }

  private promoteCrystalInternal(
    state: PersistedDuoSpaceState,
    crystal: DuoCrystal,
    nowIso: string,
  ): void {
    crystal.status = "crystallized";
    crystal.confidence = Math.max(crystal.confidence, 0.88);
    crystal.updatedAt = nowIso;

    // 时效更替：同 topicKey 下此前处于 crystallized 的旧星晶自动置为 superseded
    for (const other of state.crystals) {
      if (
        other.id !== crystal.id &&
        other.topicKey === crystal.topicKey &&
        other.status === "crystallized"
      ) {
        other.status = "superseded";
        other.supersededBy = crystal.id;
        other.supersededAt = nowIso;
        other.updatedAt = nowIso;
      }
    }

    // 同步至本双人空间专属 SugentKnowledgeGraph（exclusive: true 自动归档旧边）
    const kg = this.getSpaceGraph(state.spaceId);
    const spaceNodeId = `duo:${state.spaceId}`;
    const crystalNodeId = `crystal:${crystal.id}`;
    kg.applyDelta(
      {
        nodes: [
          {
            id: spaceNodeId,
            kind: "concept",
            name: `双星关系空间 (${state.spaceId})`,
            summary: "物理隔离的双人关系星晶锚点",
            tags: ["duo_space"],
          },
          {
            id: crystalNodeId,
            kind: crystal.kind === "friction_antidote" ? "workflow" : "preference",
            name: crystal.title,
            summary: crystal.summary,
            tags: [crystal.kind, crystal.topicKey],
            ...(crystal.gentleAction ? { steps: [crystal.gentleAction] } : {}),
          },
        ],
        edges: [
          {
            from: spaceNodeId,
            relation: `active_topic:${crystal.topicKey}`,
            to: crystalNodeId,
            source: "duo_crystallizer",
            exclusive: true,
          },
        ],
      },
      nowIso,
    );
  }

  /**
   * 伴侣在站内共阅确认、点亮共鸣或温和收起某枚星晶。
   */
  reviewCrystal(params: {
    spaceId?: string;
    crystalId: string;
    actor: DuoPartnerRole;
    action: "endorse" | "crystallize" | "dismiss";
    supersedeCrystalId?: string;
  }): DuoCrystal {
    const state = this.loadSpace(params.spaceId);
    const now = this.nowIsoFn();
    const found = state.crystals.find((c) => c.id === params.crystalId);
    if (!found) {
      throw new Error(`Duo crystal not found: ${params.crystalId}`);
    }

    if (params.action === "dismiss") {
      found.status = "archived";
      found.updatedAt = now;
      this.saveSpace(state);
      return { ...found };
    }

    if (!found.endorsedBy.includes(params.actor)) {
      found.endorsedBy.push(params.actor);
    }
    found.confidence = Math.min(0.99, Math.round((found.confidence + 0.2) * 100) / 100);
    found.updatedAt = now;

    if (params.supersedeCrystalId) {
      const explicitOld = state.crystals.find((c) => c.id === params.supersedeCrystalId);
      if (explicitOld && explicitOld.id !== found.id) {
        explicitOld.status = "superseded";
        explicitOld.supersededBy = found.id;
        explicitOld.supersededAt = now;
        explicitOld.updatedAt = now;
      }
    }

    if (params.action === "crystallize" || found.endorsedBy.length >= 2) {
      this.promoteCrystalInternal(state, found, now);
    }

    this.saveSpace(state);
    return { ...found, endorsedBy: [...found.endorsedBy] };
  }

  /**
   * 新增或幂等更新双人微约定（Keep / Adjust / QualityTime / SafetyNet / Wish）。
   */
  upsertCommitment(input: {
    spaceId?: string;
    id?: string;
    category: DuoCommitmentCategory;
    title: string;
    detail: string;
    proposer: DuoPartnerRole | "both";
    sourceRef?: string;
    targetPeriod?: string;
  }): DuoMicroCommitment {
    assertDuoNoSecrets([input.title, input.detail], "commitment");
    const state = this.loadSpace(input.spaceId);
    const now = this.nowIsoFn();
    const category = VALID_COMMITMENT_CATEGORIES.has(input.category)
      ? input.category
      : "wish";

    const existing = state.commitments.find(
      (m) =>
        (input.id && m.id === input.id) ||
        (input.sourceRef && m.sourceRef === input.sourceRef && m.category === category) ||
        (m.title.trim() === input.title.trim() && m.status !== "archived"),
    );

    if (existing) {
      existing.title = input.title.trim();
      existing.detail = input.detail.trim();
      if (input.targetPeriod) existing.targetPeriod = input.targetPeriod;
      existing.updatedAt = now;
      this.saveSpace(state);
      return { ...existing };
    }

    const created: DuoMicroCommitment = {
      id: input.id?.trim() || `dcom-${crypto.randomUUID().slice(0, 8)}`,
      spaceId: state.spaceId,
      category,
      title: input.title.trim(),
      detail: input.detail.trim(),
      proposer: input.proposer,
      status: "active",
      echoCount: 0,
      ...(input.sourceRef ? { sourceRef: input.sourceRef } : {}),
      ...(input.targetPeriod ? { targetPeriod: input.targetPeriod } : {}),
      createdAt: now,
      updatedAt: now,
    };
    state.commitments.push(created);
    this.saveSpace(state);
    return { ...created };
  }

  /**
   * 记录双人微约定的温暖回响或标记达成。
   */
  updateCommitment(params: {
    spaceId?: string;
    commitmentId: string;
    action: "echo" | "fulfill" | "archive";
    echoNote?: string;
  }): DuoMicroCommitment {
    assertDuoNoSecrets([params.echoNote], "commitment.echoNote");
    const state = this.loadSpace(params.spaceId);
    const now = this.nowIsoFn();
    const item = state.commitments.find((c) => c.id === params.commitmentId);
    if (!item) {
      throw new Error(`Duo commitment not found: ${params.commitmentId}`);
    }
    if (params.action === "echo") {
      item.echoCount += 1;
      item.status = "echoed";
      if (params.echoNote?.trim()) item.lastEchoNote = params.echoNote.trim();
    } else if (params.action === "fulfill") {
      item.status = "fulfilled";
      if (params.echoNote?.trim()) item.lastEchoNote = params.echoNote.trim();
    } else {
      item.status = "archived";
    }
    item.updatedAt = now;
    this.saveSpace(state);
    return { ...item };
  }

  private sealDuoPayload(params: {
    spaceId: string;
    source: string;
    eventType: string;
    eventId: string;
    title: string;
    body: string;
    extra?: Record<string, unknown>;
  }) {
    const sealWorkspaceDir = path.join(this.spaceDir(params.spaceId), "seal-workspace");
    fs.mkdirSync(sealWorkspaceDir, { recursive: true, mode: 0o700 });
    return sealExternalEvent({
      workspaceDir: sealWorkspaceDir,
      source: params.source,
      eventType: params.eventType,
      eventId: params.eventId.replace(/[^A-Za-z0-9._:-]+/g, "_"),
      title: params.title,
      body: params.body,
      payload: {
        title: params.title,
        body: params.body,
        receivedAt: this.nowIsoFn(),
        ...(params.extra ?? {}),
      },
      privilegedFieldMode: "strip",
    }).envelope;
  }

  /**
   * 跨源总结分析与记忆晶化主流程：
   * 1. 先经 `sealExternalEvent` 将外部输入密封为 `0o400` 安全信封；
   * 2. 自动从已解锁月度校准提取双人微约定；
   * 3. 经 `steward` / `executor` 角色网关（或离线确定性提炼器）输出深度复盘报告与候选关系星晶。
   */
  async crystallizeAndSynthesize(bundle: DuoSourceBundle): Promise<{
    envelope: { contextFile: string; sha256: string };
    report: DuoSynthesisReport;
    proposedCrystals: DuoCrystal[];
    proposedCommitments: DuoMicroCommitment[];
    vault: DuoVaultSnapshot;
  }> {
    const spaceId = sanitizeDuoSpaceId(bundle.spaceId);
    const state = this.loadSpace(spaceId);
    const labels = bundle.partnerLabels ?? resolveDefaultPartnerLabels();
    const scopeType: DuoSynthesisScope = bundle.scopeType ?? "30d";
    const now = this.nowIsoFn();

    const serializedInput = JSON.stringify({
      scopeType,
      topicQuery: bundle.topicQuery ?? "",
      diaries: (bundle.diaries ?? []).slice(0, 20),
      events: (bundle.events ?? []).slice(0, 20),
      reconciles: (bundle.reconciles ?? []).slice(0, 6),
      chatSlices: (bundle.chatSlices ?? []).slice(0, 40),
      stewardTurns: (bundle.stewardTurns ?? []).slice(0, 20),
    });

    const sealed = this.sealDuoPayload({
      spaceId,
      source: "duo_site_bundle",
      eventType: `duo_synthesis_${scopeType}`,
      eventId: `syn-${Date.now()}`,
      title: `Duo Synthesis (${spaceId})`,
      body: serializedInput,
    });

    const mOwnerReflections: Array<{
      id: string;
      kind: "diary" | "reconcile" | "chat_note";
      date: string;
      summary: string;
      mood?: string;
    }> = [];
    for (const d of (bundle.diaries ?? []).filter((x) => x.author === "M").slice(0, 10)) {
      const summary = `${d.title ? `《${d.title}》：` : ""}${d.content}`.trim();
      if (summary) {
        mOwnerReflections.push({
          id: `diary-m-${d.id ?? d.date}-${crypto.createHash("sha256").update(summary).digest("hex").slice(0, 6)}`,
          kind: "diary",
          date: d.date || now.slice(0, 10),
          summary,
          ...(d.mood ? { mood: d.mood } : {}),
        });
      }
    }
    for (const r of (bundle.reconciles ?? []).filter((x) => x.author === "M").slice(0, 6)) {
      const summary = [r.summaryText, r.actionKeep ? `保持:${r.actionKeep}` : "", r.actionAdjust ? `微调:${r.actionAdjust}` : ""]
        .filter(Boolean)
        .join("；")
        .trim();
      if (summary) {
        mOwnerReflections.push({
          id: `reconcile-m-${r.targetMonth || now.slice(0, 7)}`,
          kind: "reconcile",
          date: r.targetMonth || now.slice(0, 7),
          summary,
        });
      }
    }
    this.ingestOwnerPanoramicArtifacts({
      spaceId,
      ...(bundle.synastrySummary ? { synastrySummary: bundle.synastrySummary } : {}),
      ownerReflections: mOwnerReflections,
    });

    const proposedCommitments: DuoMicroCommitment[] = [];
    for (const rec of bundle.reconciles ?? []) {
      const month = rec.targetMonth || now.slice(0, 7);
      const authorLabel = rec.author === "M" ? labels.M : labels.W;
      const slots: Array<{ cat: DuoCommitmentCategory; label: string; val?: string }> = [
        { cat: "keep", label: `${month} 继续保持`, val: rec.actionKeep },
        { cat: "adjust", label: `${month} 温和微调`, val: rec.actionAdjust },
        { cat: "quality_time", label: `${month} 高质共处`, val: rec.actionQualityTime },
        { cat: "safety_net", label: `${month} 安全网约定`, val: rec.actionSafetyNet },
      ];
      for (const s of slots) {
        const cleanVal = String(s.val ?? "").trim();
        if (!cleanVal || cleanVal === "无" || looksSecret(cleanVal)) continue;
        const upserted = this.upsertCommitment({
          spaceId,
          category: s.cat,
          title: `${authorLabel} · ${s.label}`,
          detail: cleanVal.slice(0, 240),
          proposer: rec.author,
          sourceRef: `reconcile:${month}:${rec.author}:${s.cat}`,
          targetPeriod: month,
        });
        proposedCommitments.push(upserted);
      }
    }

    const activeCrystalsSummary = state.crystals
      .filter((c) => c.status === "crystallized")
      .map((c) => `- [topic:${c.topicKey}] ${c.title}: ${c.summary}`)
      .join("\n");

    const systemPrompt = [
      `你是「Sugent · 星轨幕僚」的跨源总结与记忆晶化架构师，服务于 ${labels.M} (Pluto) 与 ${labels.W} (Charon)。`,
      "请严格基于真实记录（共享日志、大事纪、校准记录、聊天与对话切片）完成深度关系复盘，并提炼 1~3 枚值得长期沉淀的「关系星晶（candidates）」与可选「双人微约定（commitments）」。",
      "若新提炼的规律覆盖或升级了下方已有星晶的同一主题，请复用完全相同的 topicKey 以便系统自动执行时效更替（不翻旧账）。",
      "平等温柔对待双方，禁止提及分数或 MBTI 术语，禁止编造未发生的事实。只输出合法 JSON：",
      JSON.stringify({
        headline: "12~22字温润档案标题",
        orbitPulseSummary: "160~260字核心轨道脉搏综述",
        keyHighlights: ["高光共鸣与温存细节1", "细节2"],
        tensionAndRepair: ["张力观察与无指责调频建议1"],
        agreementEchoes: ["对近期微约定的回响观察1"],
        closingQuestion: "一句面向星空与相处的留白发问",
        crystals: [
          {
            topicKey: "decision-pace-alignment",
            kind: "consensus_tacit|friction_antidote|stage_evolution|micro_card",
            title: "晶体名称",
            summary: "高密度规律描述",
            orbitalMetaphor: "星轨天体隐喻",
            triggerSignal: "何时容易触发",
            gentleAction: "温和可执行的双人调频动作",
            evidenceRefs: ["日志/纪事日期或标题"],
          },
        ],
        commitments: [
          {
            category: "keep|adjust|quality_time|safety_net|wish",
            title: "微约定短标题",
            detail: "具体温柔约定内容",
            proposer: "M|W|both",
          },
        ],
      }),
    ].join("\n");

    const userPrompt = [
      `【当前已生效星晶】:\n${activeCrystalsSummary || "暂无"}`,
      bundle.topicQuery ? `【聚焦议题】: ${bundle.topicQuery}` : "",
      bundle.synastrySummary ? `【合盘相位底色】:\n${bundle.synastrySummary}` : "",
      `【已密封真实素材 JSON (sha256=${sealed.sha256.slice(0, 12)})】:\n${serializedInput.slice(0, 12000)}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const llmRes = await this.callRoleChatJson({
      role: "executor",
      systemPrompt,
      userPrompt,
      temperature: 0.45,
    });

    const parsed = llmRes ? extractFirstJsonObject(llmRes.text) : null;
    const proposedCrystals: DuoCrystal[] = [];

    if (parsed) {
      for (const rawC of Array.isArray(parsed.crystals) ? parsed.crystals.slice(0, 4) : []) {
        if (!rawC?.title || !rawC?.summary) continue;
        if (looksSecret(String(rawC.title)) || looksSecret(String(rawC.summary))) continue;
        const c = this.upsertCrystal({
          spaceId,
          topicKey: String(rawC.topicKey || rawC.title),
          kind: VALID_CRYSTAL_KINDS.has(rawC.kind) ? rawC.kind : "consensus_tacit",
          title: String(rawC.title),
          summary: String(rawC.summary),
          orbitalMetaphor: rawC.orbitalMetaphor ? String(rawC.orbitalMetaphor) : undefined,
          triggerSignal: rawC.triggerSignal ? String(rawC.triggerSignal) : undefined,
          gentleAction: rawC.gentleAction ? String(rawC.gentleAction) : undefined,
          evidenceRefs: Array.isArray(rawC.evidenceRefs) ? rawC.evidenceRefs.map(String) : [],
          sourcePeriod: now.slice(0, 7),
        });
        proposedCrystals.push(c);
      }

      for (const rawM of Array.isArray(parsed.commitments) ? parsed.commitments.slice(0, 3) : []) {
        if (!rawM?.title || !rawM?.detail) continue;
        if (looksSecret(String(rawM.title)) || looksSecret(String(rawM.detail))) continue;
        const proposer: DuoPartnerRole | "both" =
          rawM.proposer === "M" || rawM.proposer === "W" ? rawM.proposer : "both";
        const m = this.upsertCommitment({
          spaceId,
          category: VALID_COMMITMENT_CATEGORIES.has(rawM.category) ? rawM.category : "wish",
          title: String(rawM.title),
          detail: String(rawM.detail),
          proposer,
          targetPeriod: now.slice(0, 7),
        });
        proposedCommitments.push(m);
      }
    } else {
      // `mode: "none"` 或网关离线时的确定性晶化回退
      const deterministic = this.extractDeterministicFallback(spaceId, bundle, labels, now);
      proposedCrystals.push(...deterministic);
    }

    const scopeLabel =
      scopeType === "topic" && bundle.topicQuery
        ? `专题深潜：${bundle.topicQuery.slice(0, 28)}`
        : scopeType === "7d"
          ? "近 7 日双星轨道复盘"
          : scopeType === "quarter"
            ? "季度星轨演化长卷"
            : "近 30 日双星全景复盘";

    const report: DuoSynthesisReport = {
      id: `dsyn-${crypto.randomUUID().slice(0, 8)}`,
      spaceId,
      scopeType,
      scopeLabel,
      requestedBy: bundle.requestedBy ?? "M",
      headline:
        typeof parsed?.headline === "string" && parsed.headline.trim()
          ? parsed.headline.trim()
          : `${scopeLabel} · 双星引力与默契校准`,
      orbitPulseSummary:
        typeof parsed?.orbitPulseSummary === "string" && parsed.orbitPulseSummary.trim()
          ? parsed.orbitPulseSummary.trim()
          : this.buildDeterministicSummaryText(bundle, labels, proposedCrystals, proposedCommitments),
      keyHighlights: Array.isArray(parsed?.keyHighlights)
        ? parsed.keyHighlights.map(String).slice(0, 5)
        : (bundle.diaries ?? [])
            .slice(0, 3)
            .map((d) => `[${d.date}] ${d.author === "M" ? labels.M : labels.W}《${d.title}》留下真实心绪印记`),
      tensionAndRepair: Array.isArray(parsed?.tensionAndRepair)
        ? parsed.tensionAndRepair.map(String).slice(0, 4)
        : proposedCrystals
            .filter((c) => c.kind === "friction_antidote")
            .map((c) => `${c.title}：${c.gentleAction || c.summary}`),
      agreementEchoes: Array.isArray(parsed?.agreementEchoes)
        ? parsed.agreementEchoes.map(String).slice(0, 4)
        : proposedCommitments.slice(0, 3).map((m) => `${m.title}：${m.detail}`),
      proposedCrystalIds: proposedCrystals.map((c) => c.id),
      proposedCommitmentIds: proposedCommitments.map((m) => m.id),
      closingQuestion:
        typeof parsed?.closingQuestion === "string" && parsed.closingQuestion.trim()
          ? parsed.closingQuestion.trim()
          : "在接下来的星轨周期里，哪一件看似微小的日常陪伴，最值得成为你们彼此心照不宣的引力锚点？",
      modelUsed: llmRes?.modelUsed ?? "sugent-deterministic-fallback",
      createdAt: now,
    };

    state.reports.push(report);
    if (state.reports.length > 24) {
      state.reports.splice(0, state.reports.length - 24);
    }
    this.saveSpace(state);

    return {
      envelope: { contextFile: sealed.contextFile, sha256: sealed.sha256 },
      report,
      proposedCrystals,
      proposedCommitments,
      vault: this.getVaultSnapshot(spaceId, bundle.topicQuery),
    };
  }

  private extractDeterministicFallback(
    spaceId: string,
    bundle: DuoSourceBundle,
    labels: { M: string; W: string },
    nowIso: string,
  ): DuoCrystal[] {
    const out: DuoCrystal[] = [];
    const latestDiary = bundle.diaries?.[0];
    if (latestDiary && !looksSecret(latestDiary.content)) {
      out.push(
        this.upsertCrystal({
          spaceId,
          topicKey: `diary-resonance-${normalizeCrystalTopicKey(latestDiary.title).slice(0, 24)}`,
          kind: "consensus_tacit",
          title: `围绕《${latestDiary.title.slice(0, 18)}》的日常心意在场`,
          summary: `${latestDiary.author === "M" ? labels.M : labels.W} 在 ${latestDiary.date} 记录下真实感受，持续用文字保留彼此可见的情感窗口。`,
          orbitalMetaphor: "双星在近点交换微光信标，避免在忙碌惯性中滑入静默盲区。",
          gentleAction: "阅读伴侣日志后留下一句具体呼应，而非仅停留在心内默念。",
          evidenceRefs: [`diary:${latestDiary.date}:${latestDiary.title}`],
          sourcePeriod: nowIso.slice(0, 7),
        }),
      );
    }

    const adjustRec = (bundle.reconciles ?? []).find((r) => r.actionAdjust && r.actionAdjust.trim());
    if (adjustRec?.actionAdjust && !looksSecret(adjustRec.actionAdjust)) {
      out.push(
        this.upsertCrystal({
          spaceId,
          topicKey: `reconcile-adjust-${adjustRec.targetMonth}`,
          kind: "friction_antidote",
          title: `${adjustRec.targetMonth} 轨道微调配方`,
          summary: `双方在月度校准中识别出需温和微调的摩擦点：${adjustRec.actionAdjust.trim().slice(0, 120)}`,
          triggerSignal: "节奏过载或决策步调不一致时的防御性紧绷",
          gentleAction: adjustRec.actionSafetyNet?.trim() || "先确认彼此在场与安全感，再展开具体事务讨论。",
          evidenceRefs: [`reconcile:${adjustRec.targetMonth}`],
          sourcePeriod: adjustRec.targetMonth,
        }),
      );
    }

    if (out.length === 0 && (bundle.stewardTurns?.length ?? 0) > 0) {
      const lastUser = [...(bundle.stewardTurns ?? [])].reverse().find((t) => t.role === "user");
      if (lastUser && !looksSecret(lastUser.content)) {
        out.push(
          this.upsertCrystal({
            spaceId,
            topicKey: `dialogue-${normalizeCrystalTopicKey(lastUser.content).slice(0, 24)}`,
            kind: "stage_evolution",
            title: "主动复盘与双星视角对齐",
            summary: `围绕「${lastUser.content.slice(0, 48)}」发起主动对齐，将模糊情绪转化为可共阅的关系认知。`,
            gentleAction: "在站内星晶面板共同审阅并点亮共鸣。",
            evidenceRefs: [`chat:${nowIso.slice(0, 10)}`],
            sourcePeriod: nowIso.slice(0, 7),
          }),
        );
      }
    }
    return out;
  }

  private buildDeterministicSummaryText(
    bundle: DuoSourceBundle,
    labels: { M: string; W: string },
    crystals: readonly DuoCrystal[],
    commitments: readonly DuoMicroCommitment[],
  ): string {
    const dCount = bundle.diaries?.length ?? 0;
    const eCount = bundle.events?.length ?? 0;
    const rCount = bundle.reconciles?.length ?? 0;
    return `${labels.M} 与 ${labels.W} 在本周期共汇入 ${dCount} 篇共享星尘日志、${eCount} 项岁月纪事与 ${rCount} 份校准记录。Sugent 已从中凝练 ${crystals.length} 枚关系星晶候选与 ${commitments.length} 项微约定，持续以最新稳态认知守护双星运行。`;
  }

  private prepareDuoConverseTurn(params: {
    spaceId?: string;
    speaker: DuoPartnerRole;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    partnerLabels?: { M: string; W: string };
    synastrySummary?: string;
    baselineContext?: string;
    episodicContext?: string;
    retrievedContext?: string;
    weatherCapsuleContext?: string;
    siliconCharterBlock?: string;
  }) {
    const spaceId = sanitizeDuoSpaceId(params.spaceId);
    const vault = this.getVaultSnapshot(spaceId);
    const lastUser = [...params.messages].reverse().find((m) => m.role === "user")?.content ?? "";

    this.sealDuoPayload({
      spaceId,
      source: "duo_site_chat",
      eventType: "duo_chat_turn",
      eventId: `turn-${Date.now()}`,
      title: `Duo Chat (${params.speaker})`,
      body: lastUser || "(empty)",
    });

    // 双方共享的合盘底色（synastrySummary / baselineContext）不论 M 或 W 发言均可安全同步；
    // 但单方对话随笔（chat_note）严格仅限主理人 M 本人发言，绝不录入伴侣 W 的对话原文。
    const sharedSynastry = String(params.synastrySummary ?? params.baselineContext ?? "").trim();
    const mChatNotes =
      params.speaker === "M" && lastUser.trim().length >= 8
        ? [
            {
              id: `chat-m-${crypto.createHash("sha256").update(lastUser.trim()).digest("hex").slice(0, 10)}`,
              kind: "chat_note" as const,
              date: this.nowIsoFn().slice(0, 10),
              summary: lastUser.trim(),
            },
          ]
        : [];
    if (sharedSynastry || mChatNotes.length > 0) {
      this.ingestOwnerPanoramicArtifacts({
        spaceId,
        ...(sharedSynastry ? { synastrySummary: sharedSynastry } : {}),
        ownerReflections: mChatNotes,
      });
    }

    const systemPrompt = buildDuoStewardSystemPrompt({
      speaker: params.speaker,
      partnerLabels: params.partnerLabels,
      activeCrystals: vault.crystals.crystallized,
      activeCommitments: vault.commitments,
      baselineContext: params.baselineContext ?? params.synastrySummary,
      episodicContext: params.episodicContext,
      retrievedContext: params.retrievedContext,
      weatherCapsuleContext: params.weatherCapsuleContext,
      siliconCharterBlock: params.siliconCharterBlock,
    });

    const transcriptPrompt = params.messages
      .slice(-16)
      .map((m) => `${m.role === "assistant" ? "Sugent" : "提问者"}: ${m.content}`)
      .join("\n\n");

    const activeCrystalCount = vault.crystals.crystallized.length;
    const activeCommitmentCount = vault.commitments.filter(
      (c) => c.status === "active" || c.status === "echoed",
    ).length;
    const offlineReply = `Sugent · 星轨幕僚已对齐当前 ${activeCrystalCount} 枚生效关系星晶与 ${activeCommitmentCount} 项双人微约定（当前处于本地离线主权模式，待在线模型网关就绪后即可展开完整深度推演）。当你们回望近期最想守护的一处默契时，最先浮现的是哪一个瞬间？`;

    return { systemPrompt, transcriptPrompt, activeCrystalCount, activeCommitmentCount, offlineReply };
  }

  private recordDialogueTurnAndMaybeSchedule(
    params: {
      spaceId?: string;
      speaker: DuoPartnerRole;
      messages: Array<{ role: "user" | "assistant"; content: string }>;
      partnerLabels?: { M: string; W: string };
    },
    reply: string,
  ): void {
    if (this.disposed) return;
    const spaceId = sanitizeDuoSpaceId(params.spaceId);
    const incoming = (params.messages ?? [])
      .map((m) => ({
        role: (m.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
        content: String(m.content ?? "").trim(),
      }))
      .filter((m) => m.content.length > 0);
    if (incoming.length === 0) return;

    const prev = this.rollingDialogues.get(spaceId) ?? [];
    let merged: Array<{ role: "user" | "assistant"; content: string }>;
    if (incoming.length >= 2) {
      merged = [...incoming];
    } else {
      merged = [...prev];
      const lastPrev = merged[merged.length - 1];
      const firstInc = incoming[0]!;
      if (!lastPrev || lastPrev.role !== firstInc.role || lastPrev.content !== firstInc.content) {
        merged.push(firstInc);
      }
    }
    const cleanReply = String(reply ?? "").trim();
    if (cleanReply) {
      merged.push({ role: "assistant", content: cleanReply });
    }
    if (merged.length > 24) {
      merged = merged.slice(-24);
    }
    this.rollingDialogues.set(spaceId, merged);

    if (merged.some((m) => looksSecret(m.content))) return;
    const userTurns = merged.filter((m) => m.role === "user");
    const hasResonanceCue = userTurns.some((m) => AUTO_CRYSTAL_RESONANCE_CUE_RE.test(m.content));
    const hasSubstantiveMultiTurn =
      merged.length >= this.autoCandidateMinUserTurns * 2 &&
      userTurns.length >= this.autoCandidateMinUserTurns &&
      userTurns.some((m) => m.content.length >= 12);

    if (!hasResonanceCue && !hasSubstantiveMultiTurn) return;

    const payload: PendingAutoDialoguePayload = {
      spaceId,
      speaker: params.speaker,
      messages: merged.map((m) => ({ ...m })),
      ...(params.partnerLabels ? { partnerLabels: params.partnerLabels } : {}),
    };
    this.pendingAutoPayloads.set(spaceId, payload);

    const prevTimer = this.pendingAutoTimers.get(spaceId);
    if (prevTimer) clearTimeout(prevTimer);

    const timer = setTimeout(() => {
      this.pendingAutoTimers.delete(spaceId);
      const nextPayload = this.pendingAutoPayloads.get(spaceId);
      this.pendingAutoPayloads.delete(spaceId);
      if (nextPayload && !this.disposed) {
        void this.launchAutoDistillPromise(nextPayload);
      }
    }, this.autoCandidateDebounceMs);
    timer.unref?.();
    this.pendingAutoTimers.set(spaceId, timer);
  }

  private launchAutoDistillPromise(payload: PendingAutoDialoguePayload): Promise<DuoCrystal | null> {
    const p = this.distillAutoCandidateFromDialogue(payload).catch(() => null);
    this.inflightAutoPromises.set(payload.spaceId, p);
    void p.finally(() => {
      if (this.inflightAutoPromises.get(payload.spaceId) === p) {
        this.inflightAutoPromises.delete(payload.spaceId);
      }
    });
    return p;
  }

  /**
   * 立即排空待处理的防抖自动星晶提炼任务（便于测试与优雅停机前沿对齐）。
   */
  async flushPendingAutoCrystallize(spaceId?: string): Promise<DuoCrystal[]> {
    const targetIds = spaceId
      ? [sanitizeDuoSpaceId(spaceId)]
      : Array.from(
          new Set([
            ...this.pendingAutoTimers.keys(),
            ...this.pendingAutoPayloads.keys(),
            ...this.inflightAutoPromises.keys(),
          ]),
        );

    const results: DuoCrystal[] = [];
    const seenIds = new Set<string>();

    for (const sid of targetIds) {
      const timer = this.pendingAutoTimers.get(sid);
      if (timer) {
        clearTimeout(timer);
        this.pendingAutoTimers.delete(sid);
      }
      const payload = this.pendingAutoPayloads.get(sid);
      this.pendingAutoPayloads.delete(sid);

      const inflight = this.inflightAutoPromises.get(sid);
      if (inflight) {
        const res = await inflight;
        if (res && !seenIds.has(res.id)) {
          seenIds.add(res.id);
          results.push(res);
        }
      }
      if (payload && !this.disposed) {
        const res = await this.launchAutoDistillPromise(payload);
        if (res && !seenIds.has(res.id)) {
          seenIds.add(res.id);
          results.push(res);
        }
      }
    }
    return results;
  }

  /**
   * 从多轮共鸣对话中提炼单枚待确认星晶候选（严格遵守主权红线：一律落为 `candidate`、`endorsedBy: []`、
   * 按 `topicKey` 幂等去重且巩固次数封顶低于 `DUO_CRYSTAL_PROMOTE_THRESHOLD`，绝不未经双方点亮强制转正）。
   */
  async distillAutoCandidateFromDialogue(params: {
    spaceId?: string;
    speaker: DuoPartnerRole;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    partnerLabels?: { M: string; W: string };
  }): Promise<DuoCrystal | null> {
    if (this.disposed) return null;
    const spaceId = sanitizeDuoSpaceId(params.spaceId);
    const labels = params.partnerLabels ?? resolveDefaultPartnerLabels();
    const cleaned = (params.messages ?? [])
      .map((m) => ({
        role: (m.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
        content: String(m.content ?? "").trim(),
      }))
      .filter((m) => m.content.length > 0);
    if (cleaned.length === 0) return null;
    if (cleaned.some((m) => looksSecret(m.content))) return null;

    const userTurns = cleaned.filter((m) => m.role === "user");
    if (userTurns.length === 0) return null;

    const now = this.nowIsoFn();
    const transcriptText = cleaned
      .slice(-12)
      .map((m) => `${m.role === "assistant" ? "Sugent" : params.speaker === "M" ? labels.M : labels.W}: ${m.content}`)
      .join("\n");

    if (!this.disposed) {
      this.sealDuoPayload({
        spaceId,
        source: "duo_auto_dialogue",
        eventType: "duo_auto_candidate",
        eventId: `autocrys-${Date.now()}`,
        title: `Duo Auto Candidate (${spaceId})`,
        body: transcriptText,
      });
    }

    const systemPrompt = [
      `你是「Sugent · 星轨幕僚」的轻量共鸣星晶捕捉器，服务于 ${labels.M} (Pluto) 与 ${labels.W} (Charon)。`,
      "请从下方近期对话中提炼 1 枚最值得双方共同点亮确认的「候选关系星晶（candidate）」。",
      "严禁偏袒任何一方，严禁包含任何密钥、金额或隐私路径。只输出合法 JSON：",
      JSON.stringify({
        topicKey: "friday-quality-time",
        kind: "consensus_tacit",
        title: "10~20字温和晶体标题",
        summary: "40~100字相处共识或调频规律总结",
        orbitalMetaphor: "一句简短天体隐喻",
        triggerSignal: "触发场景",
        gentleAction: "温和可执行的双人动作",
      }),
    ].join("\n");

    const llmRes = await this.callRoleChatJson({
      role: "assessor",
      systemPrompt,
      userPrompt: transcriptText.slice(0, 4000),
      temperature: 0.3,
    });
    if (this.disposed) return null;

    const parsed = llmRes ? extractFirstJsonObject(llmRes.text) : null;

    let rawTopicKey: string;
    let kind: DuoCrystalKind;
    let title: string;
    let summary: string;
    let orbitalMetaphor: string | undefined;
    let triggerSignal: string | undefined;
    let gentleAction: string | undefined;

    if (
      parsed &&
      typeof parsed.title === "string" &&
      parsed.title.trim() &&
      typeof parsed.summary === "string" &&
      parsed.summary.trim()
    ) {
      rawTopicKey = String(parsed.topicKey || parsed.title);
      kind = VALID_CRYSTAL_KINDS.has(parsed.kind) ? parsed.kind : "consensus_tacit";
      title = parsed.title.trim().slice(0, 48);
      summary = parsed.summary.trim().slice(0, 240);
      orbitalMetaphor = typeof parsed.orbitalMetaphor === "string" ? parsed.orbitalMetaphor.trim() : undefined;
      triggerSignal = typeof parsed.triggerSignal === "string" ? parsed.triggerSignal.trim() : undefined;
      gentleAction = typeof parsed.gentleAction === "string" ? parsed.gentleAction.trim() : undefined;
    } else {
      const combinedUserText = userTurns.map((t) => t.content).join(" ");
      const focusTurn =
        [...userTurns].reverse().find((t) => AUTO_CRYSTAL_RESONANCE_CUE_RE.test(t.content)) ??
        [...userTurns].reverse().find((t) => t.content.length >= 12) ??
        userTurns[userTurns.length - 1]!;

      if (/(?:周五|周末|散步|留白不谈工作|周五晚不加班|共处)/.test(combinedUserText)) {
        rawTopicKey = "auto-quality-time-window";
        kind = "consensus_tacit";
        title = "共处留白窗与无干扰陪伴默契";
        summary = `从近期对话捕捉到共处心意：「${focusTurn.content.slice(0, 64)}」，待双方共同点亮确认后纳入星轨守护。`;
        orbitalMetaphor = "双星行经近点时主动收起外围杂讯，守住静谧引力场。";
        triggerSignal = "工作周收尾或约定共处时段临近";
        gentleAction = "进入约定留白时段前提前收口待办，把完整注意力留给彼此。";
      } else if (/(?:安心信号|不冷战|沉默|先说一声|缓冲)/.test(combinedUserText)) {
        rawTopicKey = "auto-reassurance-signal";
        kind = "friction_antidote";
        title = "高压期先给安心信标再留白推演";
        summary = `围绕沟通节奏形成温和默契：「${focusTurn.content.slice(0, 64)}」，用简短在场回应消解无声紧绷。`;
        orbitalMetaphor = "压缩核发出恒温信标，感知核安心留出轨道缓冲。";
        triggerSignal = "一方需要安静消化或决策节奏不同步时";
        gentleAction = "先轻声告知“我在认真想，稍后聊”，再进入安静整理。";
      } else if (/(?:睡前|晚安|十分钟)/.test(combinedUserText)) {
        rawTopicKey = "auto-bedtime-checkin";
        kind = "consensus_tacit";
        title = "睡前轻柔对齐与日常心绪回温";
        summary = `围绕睡前相处提炼候选默契：「${focusTurn.content.slice(0, 64)}」，待双方共阅点亮。`;
        gentleAction = "睡前留出简短温柔窗口分享当日真实感受。";
      } else {
        rawTopicKey = `auto-${normalizeCrystalTopicKey(focusTurn.content.slice(0, 24)).slice(0, 32)}`;
        kind = AUTO_CRYSTAL_RESONANCE_CUE_RE.test(focusTurn.content) ? "consensus_tacit" : "stage_evolution";
        title = `围绕「${focusTurn.content.slice(0, 16)}」的对话共鸣候选`;
        summary = `从多轮星轨对话自动捕捉的相处洞察：「${focusTurn.content.slice(0, 72)}」，等待伴侣双方共阅确认。`;
        gentleAction = "在星晶面板共同审阅并点亮双星共鸣。";
      }
    }

    if (
      looksSecret(title) ||
      looksSecret(summary) ||
      (orbitalMetaphor && looksSecret(orbitalMetaphor)) ||
      (triggerSignal && looksSecret(triggerSignal)) ||
      (gentleAction && looksSecret(gentleAction))
    ) {
      return null;
    }

    if (this.disposed) return null;
    const topicKey = normalizeCrystalTopicKey(rawTopicKey || title);
    const state = this.loadSpace(spaceId);
    const evidenceTag = `auto_dialogue:${now.slice(0, 10)}`;
    const maxAutoReinforcements = Math.max(1, DUO_CRYSTAL_PROMOTE_THRESHOLD - 1);

    const existingCandidate = state.crystals.find(
      (c) => c.topicKey === topicKey && c.status === "candidate",
    );

    if (existingCandidate) {
      existingCandidate.title = title;
      existingCandidate.summary = summary;
      existingCandidate.kind = kind;
      if (orbitalMetaphor) existingCandidate.orbitalMetaphor = orbitalMetaphor;
      if (triggerSignal) existingCandidate.triggerSignal = triggerSignal;
      if (gentleAction) existingCandidate.gentleAction = gentleAction;
      existingCandidate.evidenceRefs = Array.from(
        new Set([...existingCandidate.evidenceRefs, evidenceTag]),
      ).slice(0, 12);
      existingCandidate.reinforcements = Math.min(
        maxAutoReinforcements,
        existingCandidate.reinforcements + 1,
      );
      existingCandidate.confidence = Math.min(
        0.78,
        Math.round((existingCandidate.confidence + 0.08) * 100) / 100,
      );
      existingCandidate.status = "candidate";
      existingCandidate.updatedAt = now;
      this.saveSpace(state);
      this.opts.onVaultUpdated?.(state.spaceId);
      return {
        ...existingCandidate,
        endorsedBy: [...existingCandidate.endorsedBy],
        evidenceRefs: [...existingCandidate.evidenceRefs],
      };
    }

    const created: DuoCrystal = {
      id: `crys-${topicKey.slice(0, 20)}-${crypto.randomUUID().slice(0, 6)}`,
      spaceId: state.spaceId,
      topicKey,
      kind,
      status: "candidate",
      title,
      summary,
      ...(orbitalMetaphor ? { orbitalMetaphor } : {}),
      ...(triggerSignal ? { triggerSignal } : {}),
      ...(gentleAction ? { gentleAction } : {}),
      evidenceRefs: [evidenceTag],
      confidence: 0.55,
      reinforcements: 1,
      endorsedBy: [],
      sourcePeriod: now.slice(0, 7),
      createdAt: now,
      updatedAt: now,
    };
    state.crystals.push(created);
    this.saveSpace(state);
    this.opts.onVaultUpdated?.(state.spaceId);
    return {
      ...created,
      endorsedBy: [...created.endorsedBy],
      evidenceRefs: [...created.evidenceRefs],
    };
  }

  /**
   * 联邦「Sugent · 星轨幕僚」对话接口（走 `executor` 角色网关 + 自动注入空间生效星晶与微约定）。
   */
  async converseAsDuoSteward(params: {
    spaceId?: string;
    speaker: DuoPartnerRole;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    partnerLabels?: { M: string; W: string };
    synastrySummary?: string;
    baselineContext?: string;
    episodicContext?: string;
    retrievedContext?: string;
    weatherCapsuleContext?: string;
    siliconCharterBlock?: string;
  }): Promise<{
    ok: boolean;
    reply: string;
    modelUsed: string;
    activeCrystalCount: number;
    activeCommitmentCount: number;
  }> {
    const prep = this.prepareDuoConverseTurn(params);
    const llmRes = await this.callRoleChatJson({
      role: "executor",
      systemPrompt: prep.systemPrompt,
      userPrompt: prep.transcriptPrompt,
      temperature: 0.72,
    });

    if (llmRes) {
      this.recordDialogueTurnAndMaybeSchedule(params, llmRes.text);
      return {
        ok: true,
        reply: llmRes.text,
        modelUsed: llmRes.modelUsed,
        activeCrystalCount: prep.activeCrystalCount,
        activeCommitmentCount: prep.activeCommitmentCount,
      };
    }

    this.recordDialogueTurnAndMaybeSchedule(params, prep.offlineReply);
    return {
      ok: true,
      reply: prep.offlineReply,
      modelUsed: "sugent-offline-steward",
      activeCrystalCount: prep.activeCrystalCount,
      activeCommitmentCount: prep.activeCommitmentCount,
    };
  }

  private emitReplyChunks(text: string, onDelta?: (delta: string) => void, chunks = 3): void {
    if (!onDelta || !text) return;
    const step = Math.max(1, Math.ceil(text.length / chunks));
    for (let i = 0; i < text.length; i += step) {
      onDelta(text.slice(i, i + step));
    }
  }

  /**
   * 联邦「Sugent · 星轨幕僚」SSE 流式对话接口（在线流式推演 + 非流式/离线自动分片回退）。
   */
  async streamConverseAsDuoSteward(
    params: Parameters<DuoStewardCrystallizer["converseAsDuoSteward"]>[0] & {
      onDelta?: (delta: string) => void;
    },
  ): Promise<{
    ok: boolean;
    reply: string;
    modelUsed: string;
    activeCrystalCount: number;
    activeCommitmentCount: number;
    streamed: boolean;
  }> {
    const prep = this.prepareDuoConverseTurn(params);
    const ep = this.resolveEndpointForRole("executor");
    const fetchFn = this.opts.fetchImpl ?? globalThis.fetch;

    if (ep && typeof fetchFn === "function") {
      try {
        const res = await fetchFn(this.resolveChatCompletionsUrl(ep.baseUrl), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${ep.apiKey}`,
          },
          body: JSON.stringify({
            model: ep.model,
            temperature: 0.72,
            stream: true,
            messages: [
              { role: "system", content: prep.systemPrompt },
              { role: "user", content: prep.transcriptPrompt },
            ],
          }),
        });
        const contentType = res.headers.get("content-type") ?? "";
        if (res.ok && contentType.includes("text/event-stream") && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let buffer = "";
          let reply = "";
          let modelUsed = ep.model;
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              buffer += decoder.decode();
              break;
            }
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) continue;
              const dataStr = trimmed.slice(5).trim();
              if (!dataStr || dataStr === "[DONE]") continue;
              try {
                const parsed = JSON.parse(dataStr) as any;
                if (parsed?.model) modelUsed = String(parsed.model);
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === "string" && delta.length > 0) {
                  reply += delta;
                  params.onDelta?.(delta);
                }
              } catch {
                /* ignore malformed sse frame */
              }
            }
          }
          if (buffer.trim().startsWith("data:")) {
            const dataStr = buffer.trim().slice(5).trim();
            if (dataStr && dataStr !== "[DONE]") {
              try {
                const parsed = JSON.parse(dataStr) as any;
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === "string" && delta.length > 0) {
                  reply += delta;
                  params.onDelta?.(delta);
                }
              } catch {
                /* ignore malformed trailing frame */
              }
            }
          }
          if (reply.trim()) {
            this.recordDialogueTurnAndMaybeSchedule(params, reply);
            return {
              ok: true,
              reply,
              modelUsed,
              activeCrystalCount: prep.activeCrystalCount,
              activeCommitmentCount: prep.activeCommitmentCount,
              streamed: true,
            };
          }
        } else if (res.ok) {
          const body = (await res.json()) as any;
          const content = body?.choices?.[0]?.message?.content;
          if (typeof content === "string" && content.trim()) {
            const reply = content.trim();
            this.emitReplyChunks(reply, params.onDelta, 3);
            this.recordDialogueTurnAndMaybeSchedule(params, reply);
            return {
              ok: true,
              reply,
              modelUsed: String(body?.model || ep.model),
              activeCrystalCount: prep.activeCrystalCount,
              activeCommitmentCount: prep.activeCommitmentCount,
              streamed: false,
            };
          }
        }
      } catch {
        /* fallback to offline steward */
      }
    }

    this.emitReplyChunks(prep.offlineReply, params.onDelta, 3);
    this.recordDialogueTurnAndMaybeSchedule(params, prep.offlineReply);
    return {
      ok: true,
      reply: prep.offlineReply,
      modelUsed: "sugent-offline-steward",
      activeCrystalCount: prep.activeCrystalCount,
      activeCommitmentCount: prep.activeCommitmentCount,
      streamed: false,
    };
  }

  /**
   * 预留微信助理号（Wave P3 `agent-wechat`）双人小群安全接入扩展口：
   * - 仅允许白名单 `groupId` 进入；
   * - 自动剔除机器人自发回环（`selfEnvoyWxid`）；
   * - 100% 经 `0o400` 安全信封隔离后转入关系星晶提炼，零外发群消息。
   */
  async ingestEnvoyDuoGroupSlice(params: {
    spaceId?: string;
    groupId: string;
    messages: DuoEnvoyGroupMessageInput[];
  }): Promise<{
    accepted: boolean;
    reason?: string;
    ingestedCount: number;
    proposedCrystals: DuoCrystal[];
  }> {
    const cleanGroup = String(params.groupId ?? "").trim();
    if (!cleanGroup || !this.allowedGroupIds.has(cleanGroup)) {
      return {
        accepted: false,
        reason: "group_not_in_duo_allowlist",
        ingestedCount: 0,
        proposedCrystals: [],
      };
    }

    const selfId = String(this.opts.selfEnvoyWxid ?? "").trim();
    const filtered = params.messages.filter(
      (m) => m.text?.trim() && (!selfId || m.senderId !== selfId),
    );
    if (filtered.length === 0) {
      return { accepted: true, ingestedCount: 0, proposedCrystals: [] };
    }

    const spaceId = sanitizeDuoSpaceId(params.spaceId);
    for (const msg of filtered) {
      this.sealDuoPayload({
        spaceId,
        source: "wechat_envoy_duo_group",
        eventType: "duo_group_message",
        eventId: msg.messageId,
        title: `Duo Group ${cleanGroup}`,
        body: msg.text,
        extra: msg.rawExtra,
      });
    }

    const res = await this.crystallizeAndSynthesize({
      spaceId,
      scopeType: "7d",
      requestedBy: "cron",
      chatSlices: filtered.map((m) => ({
        timestamp: m.atIso ?? this.nowIsoFn(),
        sender: m.senderPartnerRole ?? "M",
        content: m.text,
      })),
    });

    return {
      accepted: true,
      ingestedCount: filtered.length,
      proposedCrystals: res.proposedCrystals,
    };
  }
}
