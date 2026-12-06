/**
 * 单槽 BDI 内生自驱编排器、安全信封轻量直搜与「轻探引子制」闭环（src/sugent/autonomous-initiative-loop.ts）
 *
 * 核心工程护栏（Wave P9.2 Invariants）：
 * 1. 严禁比例凑单器（Zero Quota-Stuffer）：无真实务实欠账或高显著好奇信号时 100% 静默（0 Token、0 打扰）；
 * 2. 单并发自主 Intention 槽位：主理人活跃交互、免打扰期或 `rel-duo` 留白护窗期间立即让路；
 * 3. 全链路过 `policy-and-preflight-kernel.ts`：`L · Macro` 云端改代码硬性要求 `confirmed + 明确 AC + 本地零脏改动`，
 *    缺一不可，否则必先落盘 `steward_pending_gates` 并推 3 行微信单选请缨卡；
 * 4. 好奇轻探引子制（Whisper-Before-Deep-Dive）：闲聊好奇词仅做 `S · Micro`（`<= $0.03`）微探，存入 `atlas.db`
 *    7 天 TTL 短期引子表（绝不直写 `atlas_nodes` 主图谱），次日晨报（整份硬限 `<= 5` 条）末尾附 1 行引子，
 *    主理人回「深挖」才升格 `M · Meso` 产出带信源简报入图，7 天未翻牌自动无痕销毁；
 * 5. 遇阻/分叉/连败 2 次立即熔断推 3 行微信单选卡（回 `1/2/3` 秒级续跑，采纳/叫停后验信号回流 `Promotable`）。
 */
import crypto from "node:crypto";
import path from "node:path";
import type { PrivacySovereigntyTier } from "./antigravity-dispatcher.js";
import { redactTranscriptSecrets } from "./chat-transcript-recall.js";
import type { OpsStewardProjectItem } from "./ops-bridge-client.js";
import {
  containsHighCoverageSecret,
  evaluateCapabilityAndPolicyPreflight,
  type InitiativeHorizon,
  type RuntimeCapabilitySnapshot,
  type UnifiedPreflightVerdict,
} from "./policy-and-preflight-kernel.js";
import {
  toVoiceAndSheetPayload,
  type DualTrackVoiceAndSheetPayload,
  type ProactiveCandidate,
} from "./proactive-cadence.js";
export { toVoiceAndSheetPayload };
import { computeEventDelta, scoreEventSalience } from "./salience-gate.js";
import { sealExternalEvent } from "./security-envelope.js";
import type { EpistemicDigestionLoop } from "./silicon-identity-core.js";
import type {
  AtlasKvStorePort,
  GraphPlaneId,
  PendingGateStorePort,
  StereoscopicAtlas,
} from "./stereoscopic-atlas.js";
import type { CallerAccessDomain, CommitmentItem, LedgerSnapshot, TrustTier } from "./stewardship-ledger.js";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

export const DEFAULT_AUTONOMOUS_DAILY_BUDGET_USD = 0.6;
export const MICRO_PROBE_MAX_COST_USD = 0.03;
export const MESO_DEEP_DIVE_MAX_COST_USD = 0.25;
export const MACRO_SANDBOX_EST_COST_USD = 0.45;
export const CURIOSITY_WHISPER_TTL_MS = 7 * DAY_MS;
export const TOPIC_COOLDOWN_MS = 7 * DAY_MS;
export const MAX_MORNING_DIGEST_ITEMS = 5;
export const DEFAULT_OWNER_IDLE_GRACE_MS = 5 * 60_000;
export const AUTONOMOUS_ESCALATION_GATE_KIND = "autonomous_escalation";

export interface WebSearchSourceItem {
  url: string;
  title?: string;
  snippet?: string;
  publishedAt?: string;
}

export interface HostWebSearchPort {
  search(
    query: string,
    maxResults?: number,
    signal?: AbortSignal,
  ): Promise<{ sources: WebSearchSourceItem[]; backend: string }>;
}

export interface SearchWebBriefInput {
  query: string;
  maxResults?: number;
  callerDomain?: CallerAccessDomain;
  sealWorkspaceDir: string;
  searchPort?: HostWebSearchPort;
  signal?: AbortSignal;
}

export interface SearchWebBriefResult {
  ok: boolean;
  errorCode?:
    | "OWNER_ONLY_TOOL"
    | "EMPTY_QUERY"
    | "SEARCH_QUERY_SECRET_BLOCKED"
    | "SEARCH_UNAVAILABLE";
  degradedOffline?: boolean;
  reason?: string;
  query: string;
  backend?: string;
  untrustedExternalData: true;
  sealedContextPath?: string;
  sources: Array<{
    url: string;
    title: string;
    snippet: string;
    publishedAt?: string;
  }>;
  summaryMarkdown: string;
}

function sha12(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);
}

function clipClean(raw: string, maxLen: number): string {
  const cleaned = redactTranscriptSecrets(String(raw ?? ""))
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/**
 * `P9.2a`：以 `0o400` 安全信封物理隔离外部搜索摘要的轻量只读直搜执行器。
 */
export async function executeEnvelopedWebSearchBrief(
  input: SearchWebBriefInput,
): Promise<SearchWebBriefResult> {
  const rawQuery = String(input.query ?? "").trim();
  if (input.callerDomain && input.callerDomain !== "owner_private") {
    return {
      ok: false,
      errorCode: "OWNER_ONLY_TOOL",
      reason: "联网微查证工具仅对主理人私域与受控幕僚开放",
      query: "",
      untrustedExternalData: true,
      sources: [],
      summaryMarkdown: "",
    };
  }
  if (!rawQuery) {
    return {
      ok: false,
      errorCode: "EMPTY_QUERY",
      reason: "搜索关键词不能为空",
      query: "",
      untrustedExternalData: true,
      sources: [],
      summaryMarkdown: "",
    };
  }
  if (containsHighCoverageSecret(rawQuery)) {
    return {
      ok: false,
      errorCode: "SEARCH_QUERY_SECRET_BLOCKED",
      reason: "检测到查询词疑似包含密钥或凭证字面量，已物理阻断外发检索",
      query: "[REDACTED_SECRET_QUERY]",
      untrustedExternalData: true,
      sources: [],
      summaryMarkdown: "",
    };
  }

  const cleanQuery = clipClean(rawQuery, 200);
  const maxResults = Math.min(8, Math.max(1, Math.trunc(Number(input.maxResults ?? 5) || 5)));

  if (!input.searchPort) {
    return {
      ok: false,
      errorCode: "SEARCH_UNAVAILABLE",
      degradedOffline: true,
      reason: "当前处于离线主权模式或未挂载搜索后端，已优雅降级为本地记忆库检索",
      query: cleanQuery,
      untrustedExternalData: true,
      sources: [],
      summaryMarkdown: "",
    };
  }

  let outcome: { sources: WebSearchSourceItem[]; backend: string };
  try {
    outcome = await input.searchPort.search(cleanQuery, maxResults, input.signal);
  } catch (err) {
    return {
      ok: false,
      errorCode: "SEARCH_UNAVAILABLE",
      degradedOffline: true,
      reason: clipClean(err instanceof Error ? err.message : String(err), 160),
      query: cleanQuery,
      untrustedExternalData: true,
      sources: [],
      summaryMarkdown: "",
    };
  }

  const sanitizedSources = (outcome.sources ?? []).slice(0, maxResults).map((s, idx) => ({
    url: String(s.url ?? "").trim(),
    title: clipClean(s.title || `来源 #${idx + 1}`, 120),
    snippet: clipClean(s.snippet || "", 280),
    ...(s.publishedAt ? { publishedAt: clipClean(s.publishedAt, 32) } : {}),
  }));

  const markdownLines =
    sanitizedSources.length > 0
      ? sanitizedSources.map(
          (s, idx) =>
            `${idx + 1}. [${s.title}](${s.url})${s.publishedAt ? ` (${s.publishedAt})` : ""}${s.snippet ? ` — ${s.snippet}` : ""}`,
        )
      : ["（未检索到相关公开网页结果）"];
  const summaryMarkdown = markdownLines.join("\n");

  const sealed = sealExternalEvent({
    workspaceDir: input.sealWorkspaceDir,
    source: "web_search_brief",
    eventType: "search.results",
    eventId: `wsb_${Date.now()}_${sha12(cleanQuery)}`,
    title: cleanQuery,
    body: summaryMarkdown,
    payload: {
      backend: outcome.backend,
      query: cleanQuery,
      resultCount: sanitizedSources.length,
      sources: sanitizedSources,
    },
    privilegedFieldMode: "strip",
  });

  return {
    ok: true,
    query: cleanQuery,
    backend: outcome.backend,
    untrustedExternalData: true,
    sealedContextPath: sealed.envelope.contextFile,
    sources: sanitizedSources,
    summaryMarkdown,
  };
}

// ============================================================================
// 单槽 BDI 内生自驱状态模型与编排核
// ============================================================================

export type CuriosityWhisperStatus =
  | "queued_for_micro_probe"
  | "ready_for_morning"
  | "whispered_waiting_reply"
  | "deep_dived"
  | "dismissed";

export interface CuriosityWhisperRecord {
  whisperId: string;
  topicKey: string;
  topicTitle: string;
  rawCueText: string;
  status: CuriosityWhisperStatus;
  oneLineHook?: string;
  sources: Array<{ url: string; title: string; snippet: string }>;
  sealedContextPath?: string;
  deepDiveMarkdown?: string;
  atlasNodeId?: string;
  createdAtIso: string;
  updatedAtIso: string;
  expiresAtMs: number;
}

export interface AutonomousPrepDossier {
  dossierId: string;
  sourceKind: "commitment_due_72h" | "fleet_spec_prep";
  targetRefId: string;
  topicKey: string;
  title: string;
  horizonUsed: InitiativeHorizon;
  checklist: string[];
  localContextSummary: string;
  webBriefSummary?: string;
  sealedContextPath?: string;
  adoptedByOwner?: boolean;
  createdAtIso: string;
}

export interface AutonomousMacroRunRecord {
  runKey: string;
  projectKey: string;
  projectDisplayName: string;
  taskSlug: string;
  title: string;
  isolatedBranch: string;
  status: "dispatched" | "circuit_broken" | "completed" | "halted_by_owner";
  consecutiveGateFailures: number;
  commandId?: string;
  conversationId?: string;
  lastErrorSummary?: string;
  updatedAtIso: string;
}

export type EscalationOptionAction =
  | { kind: "prep_spec" }
  | { kind: "dispatch_isolated_branch" }
  | { kind: "resume_with_choice"; choiceLabel: string }
  | { kind: "defer_short"; hours: number }
  | { kind: "halt_cooldown_7d" };

export interface AutonomousEscalationGatePayload {
  gateId: string;
  reasonCode: string;
  topicKey: string;
  projectKey?: string;
  projectDisplayName?: string;
  taskTitle: string;
  taskAc?: string;
  conversationId?: string;
  question: string;
  options: [string, string, string];
  optionActions: [EscalationOptionAction, EscalationOptionAction, EscalationOptionAction];
  renderedWeChatCard: string;
  voiceAndSheet?: DualTrackVoiceAndSheetPayload;
  createdAtIso: string;
}

export interface AutonomousTelemetryCounters {
  proactivePreppedCount: number;
  proactiveAdoptedCount: number;
  proactiveHaltedOrIgnoredCount: number;
  curiosityWhispersCreated: number;
  curiosityDeepDivesTriggered: number;
  curiosityWhispersExpiredCleanly: number;
  macroSandboxesAutoDispatched: number;
  escalationsEmitted: number;
}

interface PersistedAutonomousStateV1 {
  version: 1;
  updatedAtIso: string;
  budgetByDate: Record<string, number>;
  prepDossiers: Record<string, AutonomousPrepDossier>;
  curiosityWhispers: Record<string, CuriosityWhisperRecord>;
  macroRuns: Record<string, AutonomousMacroRunRecord>;
  topicCooldownUntilMs: Record<string, number>;
  telemetry: AutonomousTelemetryCounters;
}

export interface AutonomousInitiativeSnapshot {
  activeIntentionId: string | null;
  dailyBudgetLimitUsd: number;
  todaySpentUsd: number;
  todayRemainingUsd: number;
  effectiveProactiveShare: number;
  telemetry: AutonomousTelemetryCounters;
  activeWhispers: CuriosityWhisperRecord[];
  recentPrepDossiers: AutonomousPrepDossier[];
  macroRuns: AutonomousMacroRunRecord[];
  pendingEscalations: AutonomousEscalationGatePayload[];
  activeCooldownTopics: Array<{ topicKey: string; cooldownUntilIso: string }>;
}

export interface AutonomousTickResult {
  executed: boolean;
  skippedReason?:
    | "SINGLE_SLOT_BUSY"
    | "QUIET_HOURS_ACTIVE"
    | "DUO_PROTECTED_WINDOW"
    | "OWNER_ACTIVE_PREEMPTED"
    | "AUTONOMY_DAILY_BUDGET_EXHAUSTED"
    | "NO_ACTIONABLE_INTENTION";
  kind?:
    | "commitment_prep_80pct"
    | "macro_remote_branch_dispatched"
    | "macro_volunteer_escalated"
    | "curiosity_micro_whisper_ready";
  targetId?: string;
  preflight?: UnifiedPreflightVerdict;
  expiredWhispersPurged: number;
}

export interface DeepDiveOutcome {
  ok: boolean;
  errorCode?: "NO_MATCHING_WHISPER" | "PREFLIGHT_BLOCKED";
  whisper?: CuriosityWhisperRecord;
  atlasNodeId?: string;
  delegatedTaskId?: string;
  replyMarkdown: string;
}

export interface EscalationResolutionOutcome {
  ok: boolean;
  handled: boolean;
  gateId?: string;
  chosenIndex?: 1 | 2 | 3;
  actionTaken?: EscalationOptionAction["kind"];
  dispatchedCommandId?: string;
  dossierId?: string;
  replyText: string;
}

export interface AutonomousInitiativeLoopOptions {
  dataDir: string;
  atlas: StereoscopicAtlas & AtlasKvStorePort & PendingGateStorePort;
  mindLoop: EpistemicDigestionLoop;
  enableFleetAutoCoding?: boolean;
  dailyBudgetUsd?: number;
  ownerIdleGraceMs?: number;
  nowIso?: () => string;
  getLedgerSnapshot: () => LedgerSnapshot;
  getFleetProjects: () => OpsStewardProjectItem[];
  getProjectPrivacyTier?: (projectKey: string) => PrivacySovereigntyTier;
  getRuntimeCapabilities: (project?: OpsStewardProjectItem) => Omit<
    RuntimeCapabilitySnapshot,
    "autonomyDailyBudgetRemainingUsd" | "estimatedTaskCostUsd"
  >;
  isProtectedWindowOrQuiet: (nowIso: string) => { quietHoursActive: boolean; inDuoProtectedWindow: boolean };
  getLastOwnerActivityMs: () => number;
  searchWebBrief: (query: string, maxResults?: number) => Promise<SearchWebBriefResult>;
  recordAutonomousSpendUsd?: (usd: number) => void;
  dispatchRemoteBranchCoding: (input: {
    projectKey: string;
    projectDisplayName: string;
    isolatedBranch: string;
    title: string;
    prompt: string;
    conversationId?: string;
  }) => Promise<{ ok: boolean; commandId?: string; conversationId?: string; reason?: string }>;
  delegateDeepDiveTask?: (input: { title: string; instruction: string }) => Promise<{ ok: boolean; taskId?: string }>;
  synthesizeWithStewardLlm?: (system: string, user: string) => Promise<string>;
  notifyOwner?: (text: string, opts?: { urgency?: "normal" | "high" | "urgent"; title?: string }) => Promise<unknown> | unknown;
  notifyOwnerSheet?: (payload: DualTrackVoiceAndSheetPayload) => Promise<unknown> | unknown;
}

const CURIOSITY_PATTERNS: readonly RegExp[] = [
  /(?:有空|改天|回头|抽空|顺便|找时间)\s*(?:了解|研究|看看|查查|调研|关注|摸一下|深究)(?:一下|下)?\s*([^\n。！？!?]{3,64})/i,
  /(?:挺好奇|有点好奇|好奇|想搞清楚|想弄明白|不知道)\s*([^\n。！？!?]{4,64}?)(?:是怎么|为什么|现在什么进展|到底怎么|如何实现|靠不靠谱|$)/i,
  /\b(?:curious\s+(?:about|how)|need\s+to\s+look\s+into|worth\s+researching|someday\s+explore)\s+([^\n.!?]{4,72})/i,
];

const EXPLICIT_AC_RE =
  /(?:\bAC\s*[:：]|验收(?:标准|条件|门禁)|npm\s+run\s+(?:test|verify|typecheck)|vitest|通过.*单测|零冲突|100%\s*全绿)/i;

const NON_AI_ACTOR_TAG_RE = /^\s*\[(?:我|等外部|观察窗)[^\]]*\]/;
const AI_ACTOR_TAG_RE = /\[AI\]/i;

function normalizeTopicKey(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return clean || `topic-${sha12(raw)}`;
}

/**
 * @deprecated Wave S1 起改用 {@link toVoiceAndSheetPayload} 分离自然人声与结构化轻便签；保留此函数仅兼容历史单测与离线文本兜底。
 */
export function renderThreeLineWeChatEscalationCard(input: {
  headerTag: string;
  question: string;
  options: [string, string, string];
}): string {
  const line1 = `【${clipClean(input.headerTag, 28)}】${clipClean(input.question, 68)}`;
  const line2 = `1. ${clipClean(input.options[0], 34)}  2. ${clipClean(input.options[1], 32)}`;
  const line3 = `3. ${clipClean(input.options[2], 28)} ｜直接回 1/2/3`;
  return [line1, line2, line3].join("\n");
}

export function extractCuriosityCue(rawText: string): { topicKey: string; topicTitle: string } | undefined {
  const trimmed = String(rawText ?? "").trim();
  if (!trimmed || trimmed.length < 6 || trimmed.length > 600) return undefined;
  // Direct imperative commands ("帮我现在查一下...") belong to live turn tool-calling, not deferred idle curiosity
  if (/^(?:现在|立刻|马上|帮我查|请查一下)/.test(trimmed)) return undefined;

  for (const re of CURIOSITY_PATTERNS) {
    const m = re.exec(trimmed);
    const candidate = m?.[1]?.replace(/[，,、；;：:的呢吗吧啊呀]+$/g, "").trim();
    if (candidate && candidate.length >= 3) {
      return {
        topicKey: `curiosity:${normalizeTopicKey(candidate)}`,
        topicTitle: clipClean(candidate, 56),
      };
    }
  }
  return undefined;
}

export class AutonomousInitiativeLoop {
  private readonly opts: AutonomousInitiativeLoopOptions;
  private readonly dailyBudgetUsd: number;
  private readonly ownerIdleGraceMs: number;
  private activeIntentionId: string | null = null;
  private state: PersistedAutonomousStateV1;

  constructor(opts: AutonomousInitiativeLoopOptions) {
    this.opts = opts;
    this.dailyBudgetUsd = Math.max(0.05, opts.dailyBudgetUsd ?? DEFAULT_AUTONOMOUS_DAILY_BUDGET_USD);
    this.ownerIdleGraceMs = Math.max(0, opts.ownerIdleGraceMs ?? DEFAULT_OWNER_IDLE_GRACE_MS);
    this.state = this.loadState();
  }

  private nowIso(): string {
    return this.opts.nowIso ? this.opts.nowIso() : new Date().toISOString();
  }

  private loadState(): PersistedAutonomousStateV1 {
    const rec = this.opts.atlas.getKvRecord<PersistedAutonomousStateV1>("autonomous_initiative", "state_v1");
    if (rec?.payload && rec.payload.version === 1) {
      return {
        version: 1,
        updatedAtIso: rec.payload.updatedAtIso || this.nowIso(),
        budgetByDate: { ...(rec.payload.budgetByDate ?? {}) },
        prepDossiers: { ...(rec.payload.prepDossiers ?? {}) },
        curiosityWhispers: { ...(rec.payload.curiosityWhispers ?? {}) },
        macroRuns: { ...(rec.payload.macroRuns ?? {}) },
        topicCooldownUntilMs: { ...(rec.payload.topicCooldownUntilMs ?? {}) },
        telemetry: {
          proactivePreppedCount: Number(rec.payload.telemetry?.proactivePreppedCount ?? 0),
          proactiveAdoptedCount: Number(rec.payload.telemetry?.proactiveAdoptedCount ?? 0),
          proactiveHaltedOrIgnoredCount: Number(rec.payload.telemetry?.proactiveHaltedOrIgnoredCount ?? 0),
          curiosityWhispersCreated: Number(rec.payload.telemetry?.curiosityWhispersCreated ?? 0),
          curiosityDeepDivesTriggered: Number(rec.payload.telemetry?.curiosityDeepDivesTriggered ?? 0),
          curiosityWhispersExpiredCleanly: Number(rec.payload.telemetry?.curiosityWhispersExpiredCleanly ?? 0),
          macroSandboxesAutoDispatched: Number(rec.payload.telemetry?.macroSandboxesAutoDispatched ?? 0),
          escalationsEmitted: Number(rec.payload.telemetry?.escalationsEmitted ?? 0),
        },
      };
    }
    return {
      version: 1,
      updatedAtIso: this.nowIso(),
      budgetByDate: {},
      prepDossiers: {},
      curiosityWhispers: {},
      macroRuns: {},
      topicCooldownUntilMs: {},
      telemetry: {
        proactivePreppedCount: 0,
        proactiveAdoptedCount: 0,
        proactiveHaltedOrIgnoredCount: 0,
        curiosityWhispersCreated: 0,
        curiosityDeepDivesTriggered: 0,
        curiosityWhispersExpiredCleanly: 0,
        macroSandboxesAutoDispatched: 0,
        escalationsEmitted: 0,
      },
    };
  }

  private saveState(nowIso = this.nowIso()): void {
    this.state.updatedAtIso = nowIso;
    const dateKeys = Object.keys(this.state.budgetByDate).sort();
    while (dateKeys.length > 14) {
      const drop = dateKeys.shift();
      if (drop) delete this.state.budgetByDate[drop];
    }
    this.opts.atlas.upsertKvRecord("autonomous_initiative", "state_v1", this.state, nowIso, false);
  }

  private getTodaySpentUsd(dateKey: string): number {
    return Number(this.state.budgetByDate[dateKey] ?? 0);
  }

  private chargeAutonomousBudget(dateKey: string, usd: number, nowIso: string): void {
    if (usd <= 0) return;
    this.state.budgetByDate[dateKey] = Number(((this.state.budgetByDate[dateKey] ?? 0) + usd).toFixed(4));
    this.opts.recordAutonomousSpendUsd?.(usd);
    this.saveState(nowIso);
  }

  private isTopicCoolingDown(topicKey: string, nowMs: number): boolean {
    const until = this.state.topicCooldownUntilMs[topicKey];
    if (!until) return false;
    if (nowMs >= until) {
      delete this.state.topicCooldownUntilMs[topicKey];
      return false;
    }
    return true;
  }

  private setTopicCooldown(topicKey: string, untilMs: number): void {
    this.state.topicCooldownUntilMs[topicKey] = untilMs;
  }

  /**
   * 清理满 7 天未点「深挖」的好奇引子：零主图谱残留、零追问打扰，并写入 7 天同题静默期。
   */
  pruneExpiredWhispers(nowMs = Date.parse(this.nowIso()) || Date.now()): number {
    let purged = 0;
    const nowIso = new Date(nowMs).toISOString();
    for (const [id, w] of Object.entries(this.state.curiosityWhispers)) {
      if (w.status === "deep_dived") continue;
      if (nowMs >= w.expiresAtMs) {
        delete this.state.curiosityWhispers[id];
        this.setTopicCooldown(w.topicKey, nowMs + TOPIC_COOLDOWN_MS);
        this.state.telemetry.curiosityWhispersExpiredCleanly += 1;
        purged += 1;
      }
    }
    if (purged > 0) {
      this.saveState(nowIso);
    }
    return purged;
  }

  /**
   * 从日常对话回合静默捕捞高显著度未展开好奇词（零阻塞，仅入短期候选池等待空闲 `S · Micro` 轻探）。
   */
  ingestTurnForCuriosity(input: { userText: string; channel?: string; nowIso?: string }): CuriosityWhisperRecord | undefined {
    const nowIso = input.nowIso ?? this.nowIso();
    const nowMs = Date.parse(nowIso) || Date.now();
    this.pruneExpiredWhispers(nowMs);

    const cue = extractCuriosityCue(input.userText);
    if (!cue) return undefined;
    if (containsHighCoverageSecret(cue.topicTitle)) return undefined;
    if (this.isTopicCoolingDown(cue.topicKey, nowMs)) return undefined;

    const existing = Object.values(this.state.curiosityWhispers).find((w) => w.topicKey === cue.topicKey);
    if (existing) return existing;

    // Skip if already crystallized in S3 wisdom
    const s3Hit = this.opts.atlas.recallStereoscopic(cue.topicTitle, {
      minStratum: "crystallized_wisdom",
      callerPrincipals: ["owner:M", "sugent_self"],
      maxNodes: 3,
      nowIso,
    });
    if (s3Hit.nodes.some((n) => n.name.toLowerCase().includes(cue.topicTitle.toLowerCase()))) {
      return undefined;
    }

    const ledger = this.opts.getLedgerSnapshot();
    const trigger = {
      id: `cur_${sha12(cue.topicKey)}`,
      sourceKind: "im_channel" as const,
      text: cue.topicTitle,
      threadKey: cue.topicKey,
      createdAt: nowIso,
      meta: {},
    };
    const delta = computeEventDelta(undefined, { text: cue.topicTitle }, cue.topicKey, 0);
    const salience = scoreEventSalience({
      trigger,
      delta,
      ledger,
      budgetStatus: { enabled: true, lowReserve: false, exhausted: false },
      cadenceState: { quietHoursActive: false },
      expectedOutcomeMatch: 0.72,
      nowIso,
    });
    if (salience.route === "drop_noise") return undefined;

    const whisper: CuriosityWhisperRecord = {
      whisperId: `whisp_${sha12(`${cue.topicKey}:${nowIso}`)}`,
      topicKey: cue.topicKey,
      topicTitle: cue.topicTitle,
      rawCueText: clipClean(input.userText, 240),
      status: "queued_for_micro_probe",
      sources: [],
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      expiresAtMs: nowMs + CURIOSITY_WHISPER_TTL_MS,
    };
    this.state.curiosityWhispers[whisper.whisperId] = whisper;
    this.state.telemetry.curiosityWhispersCreated += 1;
    this.saveState(nowIso);
    return whisper;
  }

  /**
   * 标记某待办承诺已被主理人采纳销账：若该待办存在主动前置档案（`prepDossiers`），计入有效主动前置率。
   */
  recordCommitmentCompleted(commitmentId: string, nowIso = this.nowIso()): void {
    const dossier = this.state.prepDossiers[commitmentId];
    if (dossier && !dossier.adoptedByOwner) {
      dossier.adoptedByOwner = true;
      this.state.telemetry.proactiveAdoptedCount += 1;
      this.recordPosteriorSignalToPromotable({
        topicKey: dossier.topicKey,
        hypothesis: `针对待办「${clipClean(dossier.title, 40)}」类事项提前齐套前 80% 资料获主理人采纳`,
        signal: "confirm",
        sessionKey: `auto_adopt:${commitmentId}`,
        nowIso,
      });
      this.saveState(nowIso);
    }
  }

  private recordPosteriorSignalToPromotable(params: {
    topicKey: string;
    hypothesis: string;
    signal: "confirm" | "contradict";
    sessionKey: string;
    nowIso: string;
  }): void {
    const existing = this.opts.mindLoop.listEntries().find((e) => e.topicKey === params.topicKey);
    const entry =
      existing ??
      this.opts.mindLoop.recordJudgment(
        {
          topicKey: params.topicKey,
          surface: "steward_hub",
          hypothesis: params.hypothesis,
          rationale: "AutonomousInitiativeLoop 后验动机反馈闭环",
          sessionKey: `seed:${params.topicKey}`,
        },
        params.nowIso,
      );
    this.opts.mindLoop.reconcileOutcome(
      {
        idOrTopic: entry.id,
        outcome: params.signal === "confirm" ? "confirmed" : "falsified",
        evidenceNote:
          params.signal === "confirm"
            ? `主理人正向采纳/深挖 (${params.sessionKey})`
            : `主理人叫停/搁置并触发 7 天静默冷却 (${params.sessionKey})`,
        sessionKey: params.sessionKey,
      },
      params.nowIso,
    );
  }

  private listPendingEscalations(): AutonomousEscalationGatePayload[] {
    return this.opts.atlas
      .listPendingGates<AutonomousEscalationGatePayload>(AUTONOMOUS_ESCALATION_GATE_KIND)
      .map((g) => g.payload)
      .filter((p): p is AutonomousEscalationGatePayload => Boolean(p && p.gateId));
  }

  private emitEscalationGate(params: {
    reasonCode: string;
    topicKey: string;
    headerTag: string;
    projectKey?: string;
    projectDisplayName?: string;
    taskTitle: string;
    taskAc?: string;
    conversationId?: string;
    question: string;
    options: [string, string, string];
    optionActions: [EscalationOptionAction, EscalationOptionAction, EscalationOptionAction];
    nowIso: string;
  }): AutonomousEscalationGatePayload {
    const existing = this.listPendingEscalations().find((g) => g.topicKey === params.topicKey);
    if (existing) return existing;

    const nowMs = Date.parse(params.nowIso) || Date.now();
    const gateId = `aesc_${sha12(`${params.topicKey}:${params.nowIso}`)}`;
    const renderedWeChatCard = renderThreeLineWeChatEscalationCard({
      headerTag: params.headerTag,
      question: params.question,
      options: params.options,
    });
    const voiceAndSheet = toVoiceAndSheetPayload({
      gateId,
      headerTag: params.headerTag,
      taskTitle: params.taskTitle,
      question: params.question,
      options: params.options,
      optionActions: params.optionActions,
    });
    const payload: AutonomousEscalationGatePayload = {
      gateId,
      reasonCode: params.reasonCode,
      topicKey: params.topicKey,
      ...(params.projectKey ? { projectKey: params.projectKey } : {}),
      ...(params.projectDisplayName ? { projectDisplayName: params.projectDisplayName } : {}),
      taskTitle: params.taskTitle,
      ...(params.taskAc ? { taskAc: params.taskAc } : {}),
      ...(params.conversationId ? { conversationId: params.conversationId } : {}),
      question: params.question,
      options: params.options,
      optionActions: params.optionActions,
      renderedWeChatCard,
      voiceAndSheet,
      createdAtIso: params.nowIso,
    };
    this.opts.atlas.upsertPendingGate(
      gateId,
      AUTONOMOUS_ESCALATION_GATE_KIND,
      payload,
      nowMs + 7 * DAY_MS,
      nowMs,
    );
    this.state.telemetry.escalationsEmitted += 1;
    this.saveState(params.nowIso);
    if (this.opts.notifyOwnerSheet) {
      void Promise.resolve(this.opts.notifyOwnerSheet(voiceAndSheet)).catch(() => undefined);
    } else {
      void Promise.resolve(
        this.opts.notifyOwner?.(renderedWeChatCard, {
          urgency: "normal",
          title: `自驱请示 · ${params.headerTag}`,
        }),
      ).catch(() => undefined);
    }
    return payload;
  }

  private resolveOwnerTrustTier(ledger: LedgerSnapshot): TrustTier {
    const selfRel = ledger.relationships.find((r) => r.subjectType === "owner_trust");
    return selfRel?.trustTier ?? "L3_shadow_autonomous";
  }

  private async prepareCommitmentDossier(
    commitment: CommitmentItem,
    nowIso: string,
    dateKey: string,
    allowWebSearch: boolean,
  ): Promise<AutonomousPrepDossier> {
    const topicKey = `commit_prep:${commitment.id}`;
    const atlasRecall = this.opts.atlas.recallStereoscopic(commitment.summary, {
      callerPrincipals: ["owner:M", "sugent_self"],
      maxNodes: 6,
      nowIso,
    });
    const localContextSummary =
      atlasRecall.nodes.length > 0
        ? atlasRecall.nodes.map((n) => `· [${n.plane}] ${n.name}: ${clipClean(n.summary, 100)}`).join("\n")
        : "· 本地星图暂无关联历史，已按待办要素生成标准核对清单";

    let webBriefSummary: string | undefined;
    let sealedContextPath: string | undefined;
    const isExternalLookupTopic =
      /(?:调研|检索|核实|查清|对比|公开|行情|政策|法规|标准|规范|文档|发布|选型|参数|benchmark|spec|rfc|release)/i.test(
        commitment.summary,
      ) && !containsHighCoverageSecret(commitment.summary);
    if (allowWebSearch && isExternalLookupTopic && commitment.summary.length >= 4) {
      const searchRes = await this.opts.searchWebBrief(commitment.summary, 3);
      if (searchRes.ok && searchRes.sources.length > 0) {
        webBriefSummary = searchRes.sources
          .slice(0, 3)
          .map((s) => `· ${s.title} (${s.url})`)
          .join("\n");
        sealedContextPath = searchRes.sealedContextPath;
        this.chargeAutonomousBudget(dateKey, 0.02, nowIso);
      }
    }

    const checklist = [
      `核对「${clipClean(commitment.summary, 48)}」关键交付物与截止时间（${commitment.dueAt ?? "近 72h"}）`,
      commitment.counterpartyOrRef
        ? `对齐干系方「${commitment.counterpartyOrRef}」历史约定与禁忌红线`
        : "准备单页结果确认摘要以便一键销账",
      webBriefSummary ? "审阅安全信封内的外部参考来源摘要" : "基于本地五维账本草拟执行话术与动作顺序",
    ];

    const dossier: AutonomousPrepDossier = {
      dossierId: `prep_${sha12(commitment.id)}`,
      sourceKind: "commitment_due_72h",
      targetRefId: commitment.id,
      topicKey,
      title: commitment.summary,
      horizonUsed: "S",
      checklist,
      localContextSummary,
      ...(webBriefSummary ? { webBriefSummary } : {}),
      ...(sealedContextPath ? { sealedContextPath } : {}),
      createdAtIso: nowIso,
    };
    this.state.prepDossiers[commitment.id] = dossier;
    this.state.telemetry.proactivePreppedCount += 1;
    this.saveState(nowIso);
    return dossier;
  }

  private async prepareProjectSpecDossier(params: {
    projectKey: string;
    projectDisplayName: string;
    taskTitle: string;
    topicKey: string;
    nowIso: string;
  }): Promise<AutonomousPrepDossier> {
    const atlasRecall = this.opts.atlas.recallStereoscopic(`${params.projectDisplayName} ${params.taskTitle}`, {
      callerPrincipals: ["owner:M", "sugent_self"],
      maxNodes: 6,
      nowIso: params.nowIso,
    });
    const localContextSummary =
      atlasRecall.nodes.length > 0
        ? atlasRecall.nodes.map((n) => `· [${n.plane}] ${n.name}: ${clipClean(n.summary, 100)}`).join("\n")
        : `· 已汇总项目「${params.projectDisplayName}」当前阶段上下文`;

    const dossierId = `prep_${sha12(params.topicKey)}`;
    const dossier: AutonomousPrepDossier = {
      dossierId,
      sourceKind: "fleet_spec_prep",
      targetRefId: params.topicKey,
      topicKey: params.topicKey,
      title: `[${params.projectDisplayName}] ${params.taskTitle}`,
      horizonUsed: "S",
      checklist: [
        `补齐「${clipClean(params.taskTitle, 44)}」明确 AC 验收断言与边界条件`,
        "确认 STATUS.md review_state 置为 confirmed 且本地工作区干净零脏改动",
        "确认后一键拉起云端隔离分支 sugent/auto-* 跑通 typecheck + 单测交干净 Diff",
      ],
      localContextSummary,
      createdAtIso: params.nowIso,
    };
    this.state.prepDossiers[params.topicKey] = dossier;
    this.state.telemetry.proactivePreppedCount += 1;
    this.saveState(params.nowIso);
    return dossier;
  }

  private findCandidateFleetAiItem(nowMs: number):
    | {
        project: OpsStewardProjectItem;
        projectDisplayName: string;
        topicKey: string;
        taskSlug: string;
        taskTitle: string;
        taskAc?: string;
        hasExplicitAc: boolean;
      }
    | undefined {
    for (const proj of this.opts.getFleetProjects()) {
      if (!proj?.projectKey || proj.status === "running") continue;
      const displayName =
        proj.displayName ||
        proj.projectKey.replace(/^repo:[^/]+\//, "").replace(/^local:[^:]+:/, "");

      // 1. Check TASKS.md active todo items first
      for (const item of proj.tasksSummary?.activeItems ?? []) {
        if (item.status !== "todo") continue;
        if (NON_AI_ACTOR_TAG_RE.test(item.title)) continue;
        const slug = item.slug || normalizeTopicKey(item.title);
        const topicKey = `fleet:${proj.projectKey}:${slug}`;
        if (this.isTopicCoolingDown(topicKey, nowMs)) continue;
        if (this.state.macroRuns[topicKey]) continue;
        if (this.listPendingEscalations().some((g) => g.topicKey === topicKey)) continue;
        const hasExplicitAc = Boolean(
          (item.ac && item.ac.trim().length >= 4) || EXPLICIT_AC_RE.test(item.title),
        );
        return {
          project: proj,
          projectDisplayName: displayName,
          topicKey,
          taskSlug: slug,
          taskTitle: item.title.replace(/^\s*\[AI\]\s*/i, "").trim(),
          ...(item.ac ? { taskAc: item.ac } : {}),
          hasExplicitAc,
        };
      }

      // 2. Check STATUS.md nextActions explicitly tagged with [AI]
      for (const rawNext of proj.statusCard?.nextActions ?? []) {
        if (NON_AI_ACTOR_TAG_RE.test(rawNext) || !AI_ACTOR_TAG_RE.test(rawNext)) continue;
        const cleaned = rawNext.replace(/^\s*\d+\.\s*/, "").replace(/^\s*\[AI\]\s*/i, "").trim();
        if (!cleaned) continue;
        const slug = normalizeTopicKey(cleaned);
        const topicKey = `fleet:${proj.projectKey}:${slug}`;
        if (this.isTopicCoolingDown(topicKey, nowMs)) continue;
        if (this.state.macroRuns[topicKey]) continue;
        if (this.listPendingEscalations().some((g) => g.topicKey === topicKey)) continue;
        const hasExplicitAc = EXPLICIT_AC_RE.test(cleaned);
        return {
          project: proj,
          projectDisplayName: displayName,
          topicKey,
          taskSlug: slug,
          taskTitle: cleaned,
          hasExplicitAc,
        };
      }
    }
    return undefined;
  }

  /**
   * `P9.2b`：单槽 BDI 空闲自驱脉冲（严格遵循无凑单器、单槽互斥、主理人抢占与微内核预检门禁）。
   */
  async runIdleTick(opts?: {
    nowIso?: string;
    forceIgnoreIdleGrace?: boolean;
  }): Promise<AutonomousTickResult> {
    const nowIso = opts?.nowIso ?? this.nowIso();
    const nowMs = Date.parse(nowIso) || Date.now();
    const dateKey = nowIso.slice(0, 10);
    const expiredWhispersPurged = this.pruneExpiredWhispers(nowMs);

    if (this.activeIntentionId !== null) {
      return { executed: false, skippedReason: "SINGLE_SLOT_BUSY", expiredWhispersPurged };
    }

    const win = this.opts.isProtectedWindowOrQuiet(nowIso);
    if (win.quietHoursActive) {
      return { executed: false, skippedReason: "QUIET_HOURS_ACTIVE", expiredWhispersPurged };
    }
    if (win.inDuoProtectedWindow) {
      return { executed: false, skippedReason: "DUO_PROTECTED_WINDOW", expiredWhispersPurged };
    }

    if (!opts?.forceIgnoreIdleGrace) {
      const lastAct = this.opts.getLastOwnerActivityMs();
      if (lastAct > 0 && nowMs - lastAct < this.ownerIdleGraceMs) {
        return { executed: false, skippedReason: "OWNER_ACTIVE_PREEMPTED", expiredWhispersPurged };
      }
    }

    const todaySpent = this.getTodaySpentUsd(dateKey);
    const remainingUsd = Math.max(0, Number((this.dailyBudgetUsd - todaySpent).toFixed(4)));
    if (remainingUsd < 0.01) {
      return { executed: false, skippedReason: "AUTONOMY_DAILY_BUDGET_EXHAUSTED", expiredWhispersPurged };
    }

    const ledger = this.opts.getLedgerSnapshot();
    const trustTier = this.resolveOwnerTrustTier(ledger);

    this.activeIntentionId = `intent_${nowMs}`;
    try {
      // ------------------------------------------------------------------
      // 轨 1A：务实欠账轨 — 72h 内临期承诺静默齐套前 80% 资料（S · Micro）
      // ------------------------------------------------------------------
      const due72h = ledger.commitments.find((c) => {
        if (c.status !== "open") return false;
        if (c.direction === "waiting_for") return false;
        if (this.state.prepDossiers[c.id]) return false;
        if (this.isTopicCoolingDown(`commit_prep:${c.id}`, nowMs)) return false;
        if (!c.dueAt) return false;
        const dueMs = Date.parse(c.dueAt);
        return Number.isFinite(dueMs) && dueMs - nowMs <= 72 * HOUR_MS && dueMs >= nowMs - 7 * DAY_MS;
      });

      if (due72h) {
        const baseCaps = this.opts.getRuntimeCapabilities();
        const preflight = evaluateCapabilityAndPolicyPreflight({
          horizon: "S",
          action: "write_candidate",
          actor: { kind: "owner" },
          resourcePlane: due72h.partition === "personal_life" ? "owner_life" : "domain_work:default",
          classification: due72h.partition === "personal_life" ? "owner_private" : "domain_scoped",
          requiresWebSearch: due72h.partition !== "personal_life",
          trustTier,
          riskLevel: "autonomous",
          budgetStatus: { enabled: true, lowReserve: remainingUsd < 0.08, exhausted: false },
          cadenceState: { quietHoursActive: false },
          capabilities: {
            ...baseCaps,
            autonomyDailyBudgetRemainingUsd: remainingUsd,
            estimatedTaskCostUsd: 0.02,
          },
          nowIso,
        });

        if (preflight.status !== "BLOCKED_CAPABILITY") {
          const allowWeb =
            preflight.status === "READY" &&
            due72h.partition !== "personal_life" &&
            baseCaps.searchAvailable &&
            !baseCaps.modeNoneOffline;
          await this.prepareCommitmentDossier(due72h, nowIso, dateKey, allowWeb);
          return {
            executed: true,
            kind: "commitment_prep_80pct",
            targetId: due72h.id,
            preflight,
            expiredWhispersPurged,
          };
        }
      }

      // ------------------------------------------------------------------
      // 轨 1B：务实欠账轨 — 全舰队 [AI] 停滞项 L · Macro（默认关闭，仅显式 enableFleetAutoCoding 时启用）
      // ------------------------------------------------------------------
      const fleetItem = this.opts.enableFleetAutoCoding ? this.findCandidateFleetAiItem(nowMs) : undefined;
      if (fleetItem) {
        const projTier: PrivacySovereigntyTier = this.opts.getProjectPrivacyTier
          ? this.opts.getProjectPrivacyTier(fleetItem.project.projectKey)
          : fleetItem.project.privacyTier === 0 || fleetItem.project.tier === 0
            ? "local_only"
            : "summary_allowed";

        if (projTier !== "local_only") {
          const baseCaps = this.opts.getRuntimeCapabilities(fleetItem.project);
          const preflight = evaluateCapabilityAndPolicyPreflight({
            horizon: "L",
            action: "remote_sandbox_dispatch",
            actor: { kind: "owner" },
            resourcePlane: `domain_work:${normalizeTopicKey(fleetItem.projectDisplayName)}` as GraphPlaneId,
            classification: "domain_scoped",
            privacyTier: projTier,
            requiresCodingSandbox: true,
            trustTier: "L3_shadow_autonomous",
            riskLevel: "autonomous",
            budgetStatus: { enabled: true, lowReserve: remainingUsd < 0.2, exhausted: false },
            cadenceState: { quietHoursActive: false },
            capabilities: {
              ...baseCaps,
              gitDirtyCount: fleetItem.project.gitSync?.dirtyCount ?? baseCaps.gitDirtyCount ?? 0,
              gitAheadCount: fleetItem.project.gitSync?.aheadCount ?? baseCaps.gitAheadCount ?? 0,
              statusReviewState: fleetItem.project.statusCard?.reviewState ?? baseCaps.statusReviewState,
              hasExplicitAcceptanceCriteria: fleetItem.hasExplicitAc,
              autonomyDailyBudgetRemainingUsd: remainingUsd,
              estimatedTaskCostUsd: MACRO_SANDBOX_EST_COST_USD,
            },
            nowIso,
          });

          if (preflight.status === "READY" && baseCaps.remoteAgyAvailable) {
            const isolatedBranch = `sugent/auto-${fleetItem.taskSlug.slice(0, 28)}`;
            const prompt = [
              `【Sugent 自主预跑工单 · 隔离分支施工】项目：${fleetItem.projectDisplayName}`,
              `任务目标：${fleetItem.taskTitle}`,
              ...(fleetItem.taskAc ? [`明确验收标准 (AC)：${fleetItem.taskAc}`] : []),
              `安全硬约束：必须在隔离分支 \`${isolatedBranch}\` 上施工并跑通 \`npm run typecheck\` 与相关单测门禁，严禁直接强推 \`main\` 或触碰 \`.env\`；如遇架构分叉请输出 \`[SUGENT_ASK_OWNER]\` 挂起请示。`,
            ].join("\n");
            const dispatched = await this.opts.dispatchRemoteBranchCoding({
              projectKey: fleetItem.project.projectKey,
              projectDisplayName: fleetItem.projectDisplayName,
              isolatedBranch,
              title: `[自驱预跑] ${clipClean(fleetItem.taskTitle, 48)}`,
              prompt,
            });
            if (dispatched.ok) {
              this.state.macroRuns[fleetItem.topicKey] = {
                runKey: fleetItem.topicKey,
                projectKey: fleetItem.project.projectKey,
                projectDisplayName: fleetItem.projectDisplayName,
                taskSlug: fleetItem.taskSlug,
                title: fleetItem.taskTitle,
                isolatedBranch,
                status: "dispatched",
                consecutiveGateFailures: 0,
                ...(dispatched.commandId ? { commandId: dispatched.commandId } : {}),
                ...(dispatched.conversationId ? { conversationId: dispatched.conversationId } : {}),
                updatedAtIso: nowIso,
              };
              this.state.telemetry.macroSandboxesAutoDispatched += 1;
              this.chargeAutonomousBudget(dateKey, MACRO_SANDBOX_EST_COST_USD, nowIso);
              return {
                executed: true,
                kind: "macro_remote_branch_dispatched",
                targetId: fleetItem.topicKey,
                preflight,
                expiredWhispersPurged,
              };
            }
          } else if (
            preflight.status === "BLOCKED_CAPABILITY" &&
            preflight.escalationCard &&
            preflight.reasonCode !== "AUTONOMY_DAILY_BUDGET_EXHAUSTED"
          ) {
            const isDirtyGit = preflight.reasonCode === "LOCAL_DIRTY_GIT_PROTECTED";
            const gate = this.emitEscalationGate({
              reasonCode: preflight.reasonCode,
              topicKey: fleetItem.topicKey,
              headerTag: `自驱请缨 · ${fleetItem.projectDisplayName}`,
              projectKey: fleetItem.project.projectKey,
              projectDisplayName: fleetItem.projectDisplayName,
              taskTitle: fleetItem.taskTitle,
              ...(fleetItem.taskAc ? { taskAc: fleetItem.taskAc } : {}),
              question: `${clipClean(fleetItem.taskTitle, 32)} — ${preflight.escalationCard.question}`,
              options: preflight.escalationCard.options,
              optionActions: isDirtyGit
                ? [
                    { kind: "prep_spec" },
                    { kind: "defer_short", hours: 24 },
                    { kind: "halt_cooldown_7d" },
                  ]
                : [
                    { kind: "prep_spec" },
                    { kind: "dispatch_isolated_branch" },
                    { kind: "halt_cooldown_7d" },
                  ],
              nowIso,
            });
            return {
              executed: true,
              kind: "macro_volunteer_escalated",
              targetId: gate.gateId,
              preflight,
              expiredWhispersPurged,
            };
          }
        }
      }

      // ------------------------------------------------------------------
      // 轨 2：好奇轻探轨（Whisper-Before-Deep-Dive）— S · Micro <= $0.03
      // ------------------------------------------------------------------
      const queuedWhisper = Object.values(this.state.curiosityWhispers).find(
        (w) => w.status === "queued_for_micro_probe" && !this.isTopicCoolingDown(w.topicKey, nowMs),
      );
      if (queuedWhisper && remainingUsd >= 0.02) {
        const baseCaps = this.opts.getRuntimeCapabilities();
        const preflight = evaluateCapabilityAndPolicyPreflight({
          horizon: "S",
          action: "read",
          actor: { kind: "owner" },
          resourcePlane: "domain_work:default",
          classification: "public_safe",
          requiresWebSearch: true,
          trustTier,
          riskLevel: "autonomous",
          budgetStatus: { enabled: true, lowReserve: remainingUsd < 0.05, exhausted: false },
          cadenceState: { quietHoursActive: false },
          capabilities: {
            ...baseCaps,
            autonomyDailyBudgetRemainingUsd: remainingUsd,
            estimatedTaskCostUsd: 0.02,
          },
          nowIso,
        });

        if (preflight.status === "READY" && baseCaps.searchAvailable && !baseCaps.modeNoneOffline) {
          const searchRes = await this.opts.searchWebBrief(queuedWhisper.topicTitle, 3);
          if (searchRes.ok && searchRes.sources.length > 0) {
            const top = searchRes.sources[0]!;
            const hookRaw = top.snippet
              ? `${top.title}：${top.snippet}`
              : `已查到 ${searchRes.sources.length} 条最新公开信源（首条：${top.title}）`;
            queuedWhisper.status = "ready_for_morning";
            queuedWhisper.oneLineHook = clipClean(hookRaw, 76);
            queuedWhisper.sources = searchRes.sources.slice(0, 3).map((s) => ({
              url: s.url,
              title: s.title,
              snippet: s.snippet,
            }));
            queuedWhisper.sealedContextPath = searchRes.sealedContextPath;
            queuedWhisper.updatedAtIso = nowIso;
            queuedWhisper.expiresAtMs = nowMs + CURIOSITY_WHISPER_TTL_MS;
            this.chargeAutonomousBudget(dateKey, 0.02, nowIso);
            return {
              executed: true,
              kind: "curiosity_micro_whisper_ready",
              targetId: queuedWhisper.whisperId,
              preflight,
              expiredWhispersPurged,
            };
          }
        }
      }

      return { executed: false, skippedReason: "NO_ACTIONABLE_INTENTION", expiredWhispersPurged };
    } finally {
      this.activeIntentionId = null;
    }
  }

  /**
   * 合成严格受注意力守恒约束（整份晨报硬限 `<= 5` 条）的晨间简报队列：
   * 若存在 `ready_for_morning` 好奇引子，最多在末尾附 1 行引子（此时常规项最多取前 4 条，总计 `<= 5` 条）。
   */
  composeBoundedMorningDigest(
    coreCandidates: readonly ProactiveCandidate[],
    nowIso = this.nowIso(),
  ): { emitNow: ProactiveCandidate[]; attachedWhisperId?: string } {
    const nowMs = Date.parse(nowIso) || Date.now();
    this.pruneExpiredWhispers(nowMs);

    const readyWhisper = Object.values(this.state.curiosityWhispers)
      .filter((w) => w.status === "ready_for_morning" && w.oneLineHook)
      .sort((a, b) => Date.parse(b.updatedAtIso) - Date.parse(a.updatedAtIso))[0];

    if (!readyWhisper) {
      return {
        emitNow: coreCandidates.slice(0, MAX_MORNING_DIGEST_ITEMS),
      };
    }

    const coreCap = MAX_MORNING_DIGEST_ITEMS - 1;
    const boundedCore = coreCandidates.slice(0, coreCap);
    const whisperCandidate: ProactiveCandidate = {
      candidateId: `cand_${readyWhisper.whisperId}`,
      dedupeKey: `whisper:${readyWhisper.topicKey}`,
      kind: "curiosity_whisper",
      urgency: "normal",
      title: `💡 顺手轻探：「${readyWhisper.topicTitle}」`,
      threeLineBody: [
        `${readyWhisper.oneLineHook}（回「深挖」展开信源简报，不回 7 天自动销毁）`,
        readyWhisper.sources[0]?.url ? `首条信源：${readyWhisper.sources[0].url}` : "已密封于只读安全信封",
        "7 天内无响应将自动无痕清理，零主图谱污染",
      ],
      targetRefId: readyWhisper.whisperId,
    };

    readyWhisper.status = "whispered_waiting_reply";
    readyWhisper.updatedAtIso = nowIso;
    this.saveState(nowIso);

    return {
      emitNow: [...boundedCore, whisperCandidate],
      attachedWhisperId: readyWhisper.whisperId,
    };
  }

  /**
   * 主理人回复「深挖」或「深挖 <关键词>」后，将对应引子升格为 `M · Meso` 深度调研并正式写入 `StereoscopicAtlas`（`S1`）。
   */
  async triggerDeepDiveFromWhisper(input: {
    replyText?: string;
    whisperId?: string;
    nowIso?: string;
  }): Promise<DeepDiveOutcome> {
    const nowIso = input.nowIso ?? this.nowIso();
    const nowMs = Date.parse(nowIso) || Date.now();
    const dateKey = nowIso.slice(0, 10);
    this.pruneExpiredWhispers(nowMs);

    const hint = String(input.replyText ?? "")
      .replace(/^(?:深挖|展开聊聊|深入查查|继续深挖)\s*/i, "")
      .trim()
      .toLowerCase();

    const candidates = Object.values(this.state.curiosityWhispers)
      .filter((w) => w.status === "whispered_waiting_reply" || w.status === "ready_for_morning" || w.status === "queued_for_micro_probe")
      .sort((a, b) => Date.parse(b.updatedAtIso) - Date.parse(a.updatedAtIso));

    const target = input.whisperId
      ? this.state.curiosityWhispers[input.whisperId]
      : hint
        ? candidates.find((w) => w.topicTitle.toLowerCase().includes(hint) || w.topicKey.includes(hint)) ?? candidates[0]
        : candidates[0];

    if (!target) {
      return {
        ok: false,
        errorCode: "NO_MATCHING_WHISPER",
        replyMarkdown: "当前没有待翻牌的轻探引子（可能已满 7 天自动销毁），你可以直接告诉我你想深挖的具体主题。",
      };
    }

    const remainingUsd = Math.max(0, this.dailyBudgetUsd - this.getTodaySpentUsd(dateKey));
    const baseCaps = this.opts.getRuntimeCapabilities();
    const preflight = evaluateCapabilityAndPolicyPreflight({
      horizon: "M",
      action: "write_candidate",
      actor: { kind: "owner" },
      resourcePlane: "domain_work:default",
      classification: "domain_scoped",
      requiresWebSearch: true,
      trustTier: "L3_shadow_autonomous",
      riskLevel: "autonomous",
      budgetStatus: { enabled: true, lowReserve: remainingUsd < 0.1, exhausted: false },
      cadenceState: { quietHoursActive: false },
      capabilities: {
        ...baseCaps,
        autonomyDailyBudgetRemainingUsd: Math.max(MESO_DEEP_DIVE_MAX_COST_USD, remainingUsd),
        estimatedTaskCostUsd: 0.12,
      },
      nowIso,
    });

    if (preflight.status === "BLOCKED_CAPABILITY") {
      return {
        ok: false,
        errorCode: "PREFLIGHT_BLOCKED",
        whisper: target,
        replyMarkdown: `暂时无法执行 M·Meso 深挖：${preflight.summary}`,
      };
    }

    const searchRes = await this.opts.searchWebBrief(target.topicTitle, 6);
    const mergedSources =
      searchRes.ok && searchRes.sources.length > 0
        ? searchRes.sources.map((s) => ({ url: s.url, title: s.title, snippet: s.snippet }))
        : target.sources;

    let delegatedTaskId: string | undefined;
    if (this.opts.delegateDeepDiveTask) {
      const del = await this.opts
        .delegateDeepDiveTask({
          title: `[深挖简报] ${target.topicTitle}`,
          instruction: `请围绕「${target.topicTitle}」执行 web_search + web_fetch 交叉核验并整理带原始信源链接的结构化简报。`,
        })
        .catch(() => ({ ok: false as const }));
      if (del.ok && "taskId" in del && del.taskId) {
        delegatedTaskId = del.taskId;
      }
    }

    const sourceBullets =
      mergedSources.length > 0
        ? mergedSources.map((s, idx) => `${idx + 1}. [${s.title}](${s.url}) — ${s.snippet}`).join("\n")
        : "（当前处于离线或无额外公开结果，已汇总已有线索）";

    let synthesizedBody = `### 「${target.topicTitle}」深挖简报\n${sourceBullets}`;
    if (this.opts.synthesizeWithStewardLlm && mergedSources.length > 0) {
      try {
        const llmOut = await this.opts.synthesizeWithStewardLlm(
          "你是主理人的首席研究参谋。请基于安全信封内已脱敏的公开信源，用精炼中文输出：1) 核心结论（<=3条）；2) 对我们架构或决策的启发；3) 保留原始信源链接。严禁编造未出现的事实。",
          `研究主题：${target.topicTitle}\n\n公开信源摘录：\n${sourceBullets}`,
        );
        if (llmOut && llmOut.trim().length >= 16) {
          synthesizedBody = `${redactTranscriptSecrets(llmOut.trim())}\n\n#### 核验信源\n${sourceBullets}`;
        }
      } catch {
        /* fallback to deterministic structured brief */
      }
    }

    const atlasNodeId = `curiosity:deepdive:${normalizeTopicKey(target.topicTitle)}`;
    this.opts.atlas.applyDelta(
      {
        nodes: [
          {
            id: atlasNodeId,
            plane: "domain_work:default",
            stratum: "digested_state",
            kind: "concept",
            name: target.topicTitle,
            summary: clipClean(synthesizedBody, 720),
            tags: ["curiosity_deep_dive", "owner_approved_whisper"],
            principalAcl: ["sugent_self", "owner:M"],
            sourceTrust: "llm_inferred",
            confidence: 0.82,
          },
        ],
        writeAuthority: "digester_inferred",
      },
      nowIso,
    );

    target.status = "deep_dived";
    target.sources = mergedSources;
    if (searchRes.sealedContextPath) target.sealedContextPath = searchRes.sealedContextPath;
    target.deepDiveMarkdown = synthesizedBody;
    target.atlasNodeId = atlasNodeId;
    target.updatedAtIso = nowIso;

    this.state.telemetry.curiosityDeepDivesTriggered += 1;
    this.state.telemetry.proactiveAdoptedCount += 1;
    this.chargeAutonomousBudget(dateKey, 0.12, nowIso);
    this.recordPosteriorSignalToPromotable({
      topicKey: target.topicKey,
      hypothesis: `主理人对「${target.topicTitle}」方向的轻探引子感兴趣并要求深挖`,
      signal: "confirm",
      sessionKey: `deepdive:${target.whisperId}`,
      nowIso,
    });

    return {
      ok: true,
      whisper: target,
      atlasNodeId,
      ...(delegatedTaskId ? { delegatedTaskId } : {}),
      replyMarkdown: synthesizedBody,
    };
  }

  /**
   * `P9.2c`：记录执行回执；当检测到架构分叉或客观验证门禁连续失败 `>= 2` 次时，立即熔断并推送 3 行微信单选卡。
   */
  reportExecutionFeedback(input: {
    projectKey: string;
    projectDisplayName?: string;
    topicKey?: string;
    taskTitle: string;
    conversationId?: string;
    gatePassed?: boolean;
    errorSummary?: string;
    architecturalForkQuestion?: string;
    forkOptions?: [string, string, string];
    nowIso?: string;
  }): { circuitBroken: boolean; gate?: AutonomousEscalationGatePayload } {
    const nowIso = input.nowIso ?? this.nowIso();
    const displayName =
      input.projectDisplayName ||
      input.projectKey.replace(/^repo:[^/]+\//, "").replace(/^local:[^:]+:/, "");
    const topicKey = input.topicKey ?? `fleet:${input.projectKey}:${normalizeTopicKey(input.taskTitle)}`;

    const existingRun = this.state.macroRuns[topicKey] ?? {
      runKey: topicKey,
      projectKey: input.projectKey,
      projectDisplayName: displayName,
      taskSlug: normalizeTopicKey(input.taskTitle),
      title: input.taskTitle,
      isolatedBranch: `sugent/auto-${normalizeTopicKey(input.taskTitle).slice(0, 28)}`,
      status: "dispatched" as const,
      consecutiveGateFailures: 0,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      updatedAtIso: nowIso,
    };

    if (input.conversationId) {
      existingRun.conversationId = input.conversationId;
    }

    if (input.architecturalForkQuestion) {
      existingRun.status = "circuit_broken";
      existingRun.updatedAtIso = nowIso;
      this.state.macroRuns[topicKey] = existingRun;
      const opts: [string, string, string] = input.forkOptions ?? [
        "采用稳健最小改动方案 A（推荐）",
        "采用扩展方案 B",
        "暂停此任务并静默冷却 7 天",
      ];
      const gate = this.emitEscalationGate({
        reasonCode: "ARCHITECTURAL_FORK_DETECTED",
        topicKey,
        headerTag: `架构分叉 · ${displayName}`,
        projectKey: input.projectKey,
        projectDisplayName: displayName,
        taskTitle: input.taskTitle,
        ...(existingRun.conversationId ? { conversationId: existingRun.conversationId } : {}),
        question: input.architecturalForkQuestion,
        options: opts,
        optionActions: [
          { kind: "resume_with_choice", choiceLabel: opts[0] },
          { kind: "resume_with_choice", choiceLabel: opts[1] },
          { kind: "halt_cooldown_7d" },
        ],
        nowIso,
      });
      return { circuitBroken: true, gate };
    }

    if (input.gatePassed === true) {
      existingRun.consecutiveGateFailures = 0;
      existingRun.status = "completed";
      existingRun.updatedAtIso = nowIso;
      this.state.macroRuns[topicKey] = existingRun;
      this.saveState(nowIso);
      return { circuitBroken: false };
    }

    if (input.gatePassed === false) {
      existingRun.consecutiveGateFailures += 1;
      if (input.errorSummary) existingRun.lastErrorSummary = clipClean(input.errorSummary, 160);
      existingRun.updatedAtIso = nowIso;
      this.state.macroRuns[topicKey] = existingRun;

      if (existingRun.consecutiveGateFailures >= 2) {
        existingRun.status = "circuit_broken";
        const errHint = existingRun.lastErrorSummary ? `（${existingRun.lastErrorSummary}）` : "";
        const opts: [string, string, string] = [
          "降级为只读根因诊断报告待拍板（推荐）",
          "收敛范围再给 1 次云端修复重试",
          "立即叫停并冷却 7 天",
        ];
        const gate = this.emitEscalationGate({
          reasonCode: "CIRCUIT_BROKEN_2X_GATE_FAIL",
          topicKey,
          headerTag: `连败熔断 · ${displayName}`,
          projectKey: input.projectKey,
          projectDisplayName: displayName,
          taskTitle: input.taskTitle,
          ...(existingRun.conversationId ? { conversationId: existingRun.conversationId } : {}),
          question: `门禁连续失败 ${existingRun.consecutiveGateFailures} 次已自动熔断${errHint}，如何处理？`,
          options: opts,
          optionActions: [
            { kind: "prep_spec" },
            { kind: "dispatch_isolated_branch" },
            { kind: "halt_cooldown_7d" },
          ],
          nowIso,
        });
        return { circuitBroken: true, gate };
      }

      this.saveState(nowIso);
    }

    return { circuitBroken: false };
  }

  /**
   * 处理主理人对 3 行微信单选请示卡的回复（`1/2/3` 或「叫停/忽略」），闭环续跑并回流 `Promotable` 后验权重。
   */
  async resolveEscalationReply(input: {
    replyText: string;
    gateId?: string;
    nowIso?: string;
  }): Promise<EscalationResolutionOutcome> {
    const nowIso = input.nowIso ?? this.nowIso();
    const nowMs = Date.parse(nowIso) || Date.now();
    const pending = this.listPendingEscalations().sort(
      (a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso),
    );
    if (pending.length === 0) {
      return { ok: true, handled: false, replyText: "" };
    }

    const trimmed = String(input.replyText ?? "").trim();
    let chosenIndex: 1 | 2 | 3 | undefined;
    const numMatch = /^(?:\/auto\s+)?(?:选|就按|采用)?\s*([1-3])(?:\b|[.、。\s！!]|$)/i.exec(trimmed);
    if (numMatch?.[1]) {
      chosenIndex = Number(numMatch[1]) as 1 | 2 | 3;
    } else if (/^(?:叫停|别弄了|忽略|取消自驱|暂缓吧)[！!。\s]*$/i.test(trimmed)) {
      chosenIndex = 3;
    }

    if (!chosenIndex) {
      return { ok: true, handled: false, replyText: "" };
    }

    const target = input.gateId ? pending.find((g) => g.gateId === input.gateId) : pending[0];
    if (!target) {
      return { ok: true, handled: false, replyText: "" };
    }

    const selectedAction = target.optionActions[chosenIndex - 1]!;
    const selectedLabel = target.options[chosenIndex - 1]!;
    this.opts.atlas.deletePendingGate(target.gateId);

    if (selectedAction.kind === "halt_cooldown_7d") {
      this.setTopicCooldown(target.topicKey, nowMs + TOPIC_COOLDOWN_MS);
      const run = this.state.macroRuns[target.topicKey];
      if (run) {
        run.status = "halted_by_owner";
        run.updatedAtIso = nowIso;
      }
      this.state.telemetry.proactiveHaltedOrIgnoredCount += 1;
      this.recordPosteriorSignalToPromotable({
        topicKey: target.topicKey,
        hypothesis: `主动推进「${clipClean(target.taskTitle, 40)}」`,
        signal: "contradict",
        sessionKey: `esc_halt:${target.gateId}`,
        nowIso,
      });
      this.saveState(nowIso);
      return {
        ok: true,
        handled: true,
        gateId: target.gateId,
        chosenIndex,
        actionTaken: "halt_cooldown_7d",
        replyText: `已叫停「${target.taskTitle}」并置入 7 天静默冷却期，后续不再重复打扰。`,
      };
    }

    if (selectedAction.kind === "defer_short") {
      this.setTopicCooldown(target.topicKey, nowMs + selectedAction.hours * HOUR_MS);
      this.saveState(nowIso);
      return {
        ok: true,
        handled: true,
        gateId: target.gateId,
        chosenIndex,
        actionTaken: "defer_short",
        replyText: `好的，「${target.taskTitle}」已暂缓 ${selectedAction.hours} 小时，等你本地提交推送后再续跑。`,
      };
    }

    if (selectedAction.kind === "prep_spec") {
      const dossier = await this.prepareProjectSpecDossier({
        projectKey: target.projectKey ?? "default",
        projectDisplayName: target.projectDisplayName ?? "当前项目",
        taskTitle: target.taskTitle,
        topicKey: target.topicKey,
        nowIso,
      });
      this.state.telemetry.proactiveAdoptedCount += 1;
      this.recordPosteriorSignalToPromotable({
        topicKey: target.topicKey,
        hypothesis: `对未齐备条件任务「${clipClean(target.taskTitle, 40)}」优先产出只读方案草案`,
        signal: "confirm",
        sessionKey: `esc_prep:${target.gateId}`,
        nowIso,
      });
      this.saveState(nowIso);
      return {
        ok: true,
        handled: true,
        gateId: target.gateId,
        chosenIndex,
        actionTaken: "prep_spec",
        dossierId: dossier.dossierId,
        replyText: `已按「${selectedLabel}」为你静默齐套只读方案与 AC 清单（档案 \`${dossier.dossierId}\`），未触碰任何代码分支。`,
      };
    }

    // dispatch_isolated_branch OR resume_with_choice
    const isolatedBranch = `sugent/auto-${normalizeTopicKey(target.taskTitle).slice(0, 28)}`;
    const prompt =
      selectedAction.kind === "resume_with_choice"
        ? `主理人已对架构分叉拍板选择：「${selectedAction.choiceLabel}」。请按该决策在隔离分支 \`${isolatedBranch}\` 继续推进并通过全套门禁。`
        : [
            `主理人已显式授权云端隔离分支预跑：「${target.taskTitle}」。`,
            ...(target.taskAc ? [`验收标准：${target.taskAc}`] : []),
            `请在隔离分支 \`${isolatedBranch}\` 完成实现、运行客观门禁并输出干净 Diff，严禁直接推送到 \`main\`。`,
          ].join("\n");

    const dispatched = await this.opts.dispatchRemoteBranchCoding({
      projectKey: target.projectKey ?? "default",
      projectDisplayName: target.projectDisplayName ?? "当前项目",
      isolatedBranch,
      title: `[拍板续跑] ${clipClean(target.taskTitle, 44)}`,
      prompt,
      ...(target.conversationId ? { conversationId: target.conversationId } : {}),
    });

    this.state.macroRuns[target.topicKey] = {
      runKey: target.topicKey,
      projectKey: target.projectKey ?? "default",
      projectDisplayName: target.projectDisplayName ?? "当前项目",
      taskSlug: normalizeTopicKey(target.taskTitle),
      title: target.taskTitle,
      isolatedBranch,
      status: "dispatched",
      consecutiveGateFailures: 0,
      ...(dispatched.commandId ? { commandId: dispatched.commandId } : {}),
      ...(dispatched.conversationId ?? target.conversationId
        ? { conversationId: dispatched.conversationId ?? target.conversationId }
        : {}),
      updatedAtIso: nowIso,
    };
    this.state.telemetry.proactiveAdoptedCount += 1;
    this.recordPosteriorSignalToPromotable({
      topicKey: target.topicKey,
      hypothesis: `主理人授权推进「${clipClean(target.taskTitle, 40)}」(${selectedLabel})`,
      signal: "confirm",
      sessionKey: `esc_dispatch:${target.gateId}`,
      nowIso,
    });
    this.saveState(nowIso);

    return {
      ok: true,
      handled: true,
      gateId: target.gateId,
      chosenIndex,
      actionTaken: selectedAction.kind,
      ...(dispatched.commandId ? { dispatchedCommandId: dispatched.commandId } : {}),
      replyText: dispatched.ok
        ? `已按你的决策「${selectedLabel}」拉起云端隔离分支 \`${isolatedBranch}\` 续跑，门禁通过后向你汇报 Diff。`
        : `已记录你的决策「${selectedLabel}」，当前云端沙盒暂不可达（${dispatched.reason ?? "待节点上线后自动续跑"}）。`,
    };
  }

  getStatusSnapshot(nowIso = this.nowIso()): AutonomousInitiativeSnapshot {
    const nowMs = Date.parse(nowIso) || Date.now();
    this.pruneExpiredWhispers(nowMs);
    const dateKey = nowIso.slice(0, 10);
    const todaySpentUsd = this.getTodaySpentUsd(dateKey);
    const todayRemainingUsd = Math.max(0, Number((this.dailyBudgetUsd - todaySpentUsd).toFixed(4)));

    const adopted = this.state.telemetry.proactiveAdoptedCount;
    const prepped = this.state.telemetry.proactivePreppedCount;
    const halted = this.state.telemetry.proactiveHaltedOrIgnoredCount;
    const totalSignals = adopted + halted + Math.max(0, prepped - adopted);
    const effectiveProactiveShare =
      totalSignals > 0
        ? Number(((adopted + Math.max(0, prepped - halted) * 0.5) / totalSignals).toFixed(4))
        : 0;

    const activeCooldownTopics = Object.entries(this.state.topicCooldownUntilMs)
      .filter(([, until]) => until > nowMs)
      .map(([topicKey, until]) => ({
        topicKey,
        cooldownUntilIso: new Date(until).toISOString(),
      }));

    return {
      activeIntentionId: this.activeIntentionId,
      dailyBudgetLimitUsd: this.dailyBudgetUsd,
      todaySpentUsd,
      todayRemainingUsd,
      effectiveProactiveShare: Math.min(1, Math.max(0, effectiveProactiveShare)),
      telemetry: { ...this.state.telemetry },
      activeWhispers: Object.values(this.state.curiosityWhispers).sort(
        (a, b) => Date.parse(b.updatedAtIso) - Date.parse(a.updatedAtIso),
      ),
      recentPrepDossiers: Object.values(this.state.prepDossiers)
        .sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso))
        .slice(0, 12),
      macroRuns: Object.values(this.state.macroRuns)
        .sort((a, b) => Date.parse(b.updatedAtIso) - Date.parse(a.updatedAtIso))
        .slice(0, 12),
      pendingEscalations: this.listPendingEscalations(),
      activeCooldownTopics,
    };
  }
}

export function resolveStewardSealWorkspaceDir(dataDir: string): string {
  return path.join(dataDir, "sugent-stewardship", "seal-workspace");
}
