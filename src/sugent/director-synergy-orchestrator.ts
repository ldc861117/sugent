/**
 * Wave P7: 总导演研发闭环与 Antigravity 原生编排协同引擎 (src/sugent/director-synergy-orchestrator.ts)
 * 定位：Sugent 作为「驻场甲方幕僚长」，负责选对委托模式、多仓冲突/防漏审计、
 * 中途停顿经验动态代拍与纠偏收紧、完工两级上线门禁，以及基于行程预判的 Antigravity Remote 路由。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AgyExecutionMode } from "./antigravity-dispatcher.js";
import type { LiveExecutionPulse } from "./antigravity-artifacts.js";
import { getDefaultDomainPackRegistry } from "./domain-packs.js";
import type { EdgeRecentSessionSummary } from "./edge-tentacle-hub.js";
import type { OpsRepoGitSyncSummary, OpsStewardProjectItem } from "./ops-bridge-client.js";
import type { EpistemicDigestionLoop } from "./silicon-identity-core.js";
import type { ValueGuardrail } from "./stewardship-ledger.js";

export type AntigravityDelegationMode =
  | "fast_fix"
  | "native_plan"
  | "multi_repo_joint"
  | "tasks_queue_teamwork";

export type ExecutionEnvironmentTarget =
  | "local_antigravity"
  | "antigravity_remote_sandbox"
  | "defer_dirty_local_protection"
  | "defer_until_local_online";

export interface DelegationPlanResult {
  mode: AntigravityDelegationMode;
  agyMode: AgyExecutionMode;
  requiresPlanApprovalFirst: boolean;
  primaryProjectKey?: string;
  primaryWorkspaceHint?: string;
  additionalWorkspaceHints: string[];
  clientBriefPrompt: string;
  tasksMdDraft?: string;
  extractedHumanTodos: string[];
  rationale: string;
}

export interface MultiRepoPreflightResult {
  clear: boolean;
  requiresBranchIsolation: boolean;
  warnings: string[];
  conflictingProjects: string[];
}

export interface MultiRepoCloseoutRepoInput {
  projectKey: string;
  displayName: string;
  gitSync?: OpsRepoGitSyncSummary;
  statusUpdatedRecently?: boolean;
  verificationPassed?: boolean;
}

export interface MultiRepoCloseoutAuditResult {
  allCleanAndVerified: boolean;
  omittedRepos: string[];
  unpushedRepos: string[];
  failedVerifyRepos: string[];
  bounceBackPrompt?: string;
  summaryLine: string;
}

export interface ProxyDecisionTrailEntry {
  topicKey: string;
  question: string;
  chosenAnswer: string;
  basis: string;
  atIso: string;
}

export interface PendingDirectorPauseRecord {
  pauseId: string;
  conversationId: string;
  projectKey: string;
  projectDisplayName: string;
  nodeId?: string;
  topicKey: string;
  question: string;
  options: string[];
  suggestedOption?: string;
  threeLineAskCard: [string, string, string];
  createdAtIso: string;
  status: "pending" | "resolved";
  ownerReply?: string;
}

export interface PendingReleaseSignoffRecord {
  releaseId: string;
  conversationId: string;
  projectKeys: string[];
  projectDisplayNames: string[];
  title: string;
  reasons: string[];
  threeLineCompletionCard: [string, string, string];
  previewScreenshots: string[];
  extractedHumanTodos: string[];
  proxyDecisionTrail: ProxyDecisionTrailEntry[];
  createdAtIso: string;
  status: "pending" | "approved" | "rejected";
}

export interface MidFlightPauseEvaluation {
  decision: "ask_owner" | "auto_proxy_resume" | "no_action";
  topicKey: string;
  pauseRecord?: PendingDirectorPauseRecord;
  autoReplyText?: string;
  proxyBasis?: string;
  deduped?: boolean;
}

export interface CompletionReleaseGateResult {
  gateOutcome: "bounce_back_to_fix" | "hold_for_owner_signoff" | "auto_ship_and_brief" | "deduped";
  threeLineCompletionCard: [string, string, string];
  closeoutAudit: MultiRepoCloseoutAuditResult;
  releaseRecord?: PendingReleaseSignoffRecord;
  bounceBackPrompt?: string;
  coreOrPublicReasons: string[];
  proxyDecisionTrail: ProxyDecisionTrailEntry[];
}

export interface ExecutionEnvironmentDecision {
  target: ExecutionEnvironmentTarget;
  reasonCode: string;
  reasonText: string;
  imminentOffline: boolean;
  remoteProject?: string;
}

interface PersistedDirectorSynergyState {
  version: 1;
  tightenedTopics: Record<string, { reason: string; tightenedAt: string }>;
  processedPauseKeys: string[];
  processedCompletionKeys: string[];
  assimilatedSessionKeys: string[];
  proxyDecisionTrailByConv: Record<string, ProxyDecisionTrailEntry[]>;
  pendingOwnerPauses: Record<string, PendingDirectorPauseRecord>;
  pendingReleaseSignoffs: Record<string, PendingReleaseSignoffRecord>;
}

function writeJsonAtomic600(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, filePath);
}

function slugifyTask(text: string): string {
  const ascii = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (ascii.length >= 4) return ascii;
  return `task-${crypto.createHash("sha256").update(text).digest("hex").slice(0, 6)}`;
}

export function extractHumanTodoCandidatesFromText(text: string): string[] {
  const out: string[] = [];
  for (const raw of String(text ?? "").split("\n")) {
    const ln = raw.trim().replace(/^[-*]\s*(?:\[[ xX/!-]\]\s*)?/, "");
    if (/^\[(?:我|等外部|观察窗)(?:·[^\]]+)?\]/.test(ln)) {
      out.push(ln.slice(0, 140));
    }
  }
  return Array.from(new Set(out)).slice(0, 8);
}

export function planAntigravityDelegation(input: {
  title: string;
  requestText: string;
  matchedProjects: ReadonlyArray<OpsStewardProjectItem>;
  activeGoals?: ReadonlyArray<{ title: string; northStarCriterion: string }>;
  guardrails?: ReadonlyArray<Pick<ValueGuardrail, "kind" | "statement">>;
  calibratedLessons?: readonly string[];
  explicitMode?: AntigravityDelegationMode;
}): DelegationPlanResult {
  const cleanTitle = input.title.trim() || "研发协同任务";
  const req = input.requestText.trim();
  const projects = input.matchedProjects;
  const primary = projects[0];
  const extras = projects.slice(1);
  const extractedHumanTodos = extractHumanTodoCandidatesFromText(req);
  const bulletSteps = req.split("\n").filter((l) => /^\s*(?:[-*]|\d+[.)])\s+/.test(l)).length;
  const isQueueLike = bulletSteps >= 3 || /(?:TASKS\.md|分阶段|排队列|工单队列|Teamwork|Swarm|多步战役)/i.test(req);
  const isComplexPlan =
    /(?:重构|架构|方案|状态机|迁移|底座|接口|协议|跨端|多模块|先出计划|先规划|refactor|architecture|schema|pipeline)/i.test(req) ||
    req.length > 260;

  let mode: AntigravityDelegationMode;
  if (input.explicitMode) {
    mode = input.explicitMode;
  } else if (projects.length >= 2) {
    mode = "multi_repo_joint";
  } else if (isQueueLike) {
    mode = "tasks_queue_teamwork";
  } else if (isComplexPlan) {
    mode = "native_plan";
  } else {
    mode = "fast_fix";
  }

  const agyMode: AgyExecutionMode = mode === "native_plan" || mode === "multi_repo_joint" ? "plan" : "accept-edits";
  const slug = slugifyTask(cleanTitle);
  const tasksMdDraft =
    mode === "tasks_queue_teamwork"
      ? `- [ ] [P1.1] ${cleanTitle} #${slug}\n    背景：${req.replace(/\s+/g, " ").slice(0, 140)}\n    AC: 所有涉事仓库类型检查与单测全绿，并更新对应 STATUS.md 为 pending_review。`
      : undefined;

  const goalLines = (input.activeGoals ?? []).slice(0, 2).map((g) => `- 北极星对齐：${g.title}（${g.northStarCriterion}）`);
  const railLines = (input.guardrails ?? [])
    .filter((g) => g.kind === "hard_redline" || g.kind === "tombstone")
    .slice(0, 4)
    .map((g) => `- 红线约束：${g.statement}`);
  const lessonLines = (input.calibratedLessons ?? []).slice(0, 3).map((l) => `- 历史校准：${l}`);
  const repoNames = projects.map((p) => p.displayName || p.projectKey);

  const orchestratorGuidance =
    mode === "multi_repo_joint"
      ? "【协同铁律】本任务涉及多仓紧耦合联调。严禁凭空盲拆！请先同屏读取涉事各仓真实代码对齐接口契约，先出联合方案后视需要调遣子代理/Swarm并行施工；禁止生造拼盘项目，收尾时必须逐仓跑通门禁并分别更新各仓 STATUS.md。"
      : mode === "tasks_queue_teamwork"
        ? "【协同铁律】请优先按标准四层治理与 TASKS.md 工单契约（领单标 [/] → 跑绿标 [x] 附 CM: → 严禁代勾 [我]/[观察窗]）逐单推进，复杂拆解可启用原生 Plan 与子代理质检。"
        : mode === "native_plan"
          ? "【协同铁律】复杂变更请先读码产出 implementation_plan.md 并等待批复，获批后再用子代理/Swarm 实施与全门禁自检。"
          : "【协同铁律】轻量直改：直接读码修改并跑绿对应测试与 typecheck 后交卷；不得破坏现有注释与未授权边界。";

  const clientBriefPrompt = [
    `[Sugent 甲方委托书 · mode=${mode}] ${cleanTitle}`,
    repoNames.length > 0 ? `涉事仓库：${repoNames.join(" + ")}` : "",
    `需求与目标：\n${req}`,
    orchestratorGuidance,
    ...(goalLines.length ? ["【业务对齐】", ...goalLines] : []),
    ...(railLines.length ? ["【不可逾越红线】", ...railLines] : []),
    ...(lessonLines.length ? ["【经验教训】", ...lessonLines] : []),
    "【停顿请示约定】若中途遇到架构分叉或关键需求不确定需要主理人拍板，请在最后输出 `[SUGENT_ASK_OWNER]: <单问核心分叉>` 并附上 `1) ... / 2) ...` 选项（若环境已配 SUGENT_HUB_STOP_URL 可同步 POST `/amb/api/steward/edge/session-stop`），绝不盲猜硬做。",
    "【收尾门禁】完工前必须运行仓库既有 typecheck / test / verify 门禁，确保工作区无半截遗漏后再停下交卷。",
  ]
    .filter(Boolean)
    .join("\n\n");

  const rationale =
    mode === "multi_repo_joint"
      ? `涉及 ${repoNames.join(" + ")} 联合改动，启用原生多仓同桌联调（拒绝外层盲拆）`
      : mode === "tasks_queue_teamwork"
        ? "多阶段/混合待办战役，生成 TASKS.md 黑盒工单队列并提取真人事项"
        : mode === "native_plan"
          ? "复杂单仓重构/新机制，先启用 Antigravity 原生 Plan 出方案后施工"
          : "轻量单仓明确需求，直接小步快修并跑绿门禁";

  return {
    mode,
    agyMode,
    requiresPlanApprovalFirst: mode === "native_plan" || mode === "multi_repo_joint",
    ...(primary?.projectKey ? { primaryProjectKey: primary.projectKey } : {}),
    ...(primary?.displayName ? { primaryWorkspaceHint: primary.displayName } : {}),
    additionalWorkspaceHints: extras.map((e) => e.displayName || e.projectKey).filter(Boolean),
    clientBriefPrompt,
    ...(tasksMdDraft ? { tasksMdDraft } : {}),
    extractedHumanTodos,
    rationale,
  };
}

export function inspectMultiRepoPreflight(
  projects: ReadonlyArray<OpsStewardProjectItem>,
  currentConversationId?: string,
): MultiRepoPreflightResult {
  const warnings: string[] = [];
  const conflictingProjects: string[] = [];
  let requiresBranchIsolation = false;

  for (const p of projects) {
    const label = p.displayName || p.projectKey;
    const others = (p.runningSessions ?? []).filter(
      (s) => !currentConversationId || s.conversationId !== currentConversationId,
    );
    if (others.length > 0) {
      requiresBranchIsolation = true;
      conflictingProjects.push(label);
      warnings.push(`「${label}」当前已有 ${others.length} 个并发会话在途，建议隔离分支防写冲突`);
    }
    if ((p.gitSync?.behindCount ?? 0) > 0) {
      warnings.push(`「${label}」本地落后远端 ${p.gitSync!.behindCount} 个提交，开工前需先同步`);
    }
    if ((p.gitSync?.unmergedRemoteBranches?.length ?? 0) > 0) {
      requiresBranchIsolation = true;
      warnings.push(`「${label}」存在未合入远端分支：${p.gitSync!.unmergedRemoteBranches!.slice(0, 2).join(", ")}`);
    }
  }
  return {
    clear: warnings.length === 0,
    requiresBranchIsolation,
    warnings,
    conflictingProjects: Array.from(new Set(conflictingProjects)),
  };
}

export function auditMultiRepoCloseout(
  repos: ReadonlyArray<MultiRepoCloseoutRepoInput>,
): MultiRepoCloseoutAuditResult {
  const omittedRepos: string[] = [];
  const unpushedRepos: string[] = [];
  const failedVerifyRepos: string[] = [];

  for (const r of repos) {
    const label = r.displayName || r.projectKey;
    if (r.verificationPassed === false) {
      failedVerifyRepos.push(label);
    }
    if ((r.gitSync?.dirtyCount ?? 0) > 0) {
      omittedRepos.push(label);
    }
    if ((r.gitSync?.aheadCount ?? 0) > 0) {
      unpushedRepos.push(label);
    }
  }

  const allCleanAndVerified = failedVerifyRepos.length === 0 && omittedRepos.length === 0;
  const issues: string[] = [];
  if (failedVerifyRepos.length > 0) issues.push(`门禁未通过：${failedVerifyRepos.join("、")}`);
  if (omittedRepos.length > 0) issues.push(`存在未提交改动遗漏：${omittedRepos.join("、")}`);

  const bounceBackPrompt = allCleanAndVerified
    ? undefined
    : [
        "【Sugent 多仓收尾点验打回】以下涉事仓库尚未收口干净，请补齐后再交卷：",
        ...issues.map((i) => `- ${i}`),
        "请逐仓确认 typecheck/测试全绿、完成对应仓库提交与 STATUS.md 刷新。",
      ].join("\n");

  const summaryLine = allCleanAndVerified
    ? `多仓点验全清（${repos.map((r) => r.displayName || r.projectKey).join(" + ") || "单仓"}：工作区干净且门禁全绿${unpushedRepos.length ? `，待推送：${unpushedRepos.join("、")}` : ""}）`
    : `收尾拦截：${issues.join("；")}`;

  return {
    allCleanAndVerified,
    omittedRepos,
    unpushedRepos,
    failedVerifyRepos,
    ...(bounceBackPrompt ? { bounceBackPrompt } : {}),
    summaryLine,
  };
}

const DEPARTURE_CUE_RE =
  /(?:出门|外出|上车|高铁|登机|飞机|去开会|合盖|合上电脑|在路上|通勤|马上走|准备走|快没电|离开电脑)/;
const EXPLICIT_CLOUD_CUE_RE =
  /(?:云端(?:任务|沙盒|执行|跑|派单|施工|代理|模式|直发)|antigravity\s*remote|remote[\s_-]?agent|云沙盒|远端沙盒|改走云端|切到云端|用云端|在云端)/i;
const NEGATED_CLOUD_CUE_RE = /(?:不要|别|勿|无需|不用)(?:走|用|跑|派到|切到|在)?云端/;
const CLOUD_TARGET_NODE_RE = /^(?:cloud-hub|gce-remote|gce-hub|antigravity-remote|remote|cloud|remote-sandbox)$/i;

export function isCloudTargetNodeId(nodeId?: string): boolean {
  const clean = String(nodeId ?? "").trim();
  return Boolean(clean && CLOUD_TARGET_NODE_RE.test(clean));
}

function isRemoteBackedProjectKey(projectKey: string): boolean {
  return projectKey.startsWith("repo:") || projectKey.startsWith("github:");
}

function extractRemoteProjectSlug(project?: Pick<OpsStewardProjectItem, "projectKey" | "displayName">): string | undefined {
  if (!project) return undefined;
  if (project.projectKey.startsWith("repo:")) return project.projectKey.slice("repo:".length);
  if (project.projectKey.startsWith("github:")) return project.projectKey.slice("github:".length);
  return project.displayName;
}

export function detectImminentOfflineSignal(input: {
  requestText: string;
  recentOwnerTurns?: readonly string[];
  openCommitments?: ReadonlyArray<{ summary: string; dueAt?: string; status: string }>;
  duoProtectedWindows?: readonly string[];
  nowIso: string;
}): { imminent: boolean; reason?: string } {
  const combinedText = [input.requestText, ...(input.recentOwnerTurns ?? []).slice(-3)].join("\n");
  const m = DEPARTURE_CUE_RE.exec(combinedText);
  if (m) {
    return { imminent: true, reason: `行程语义信号「${m[0]}」预示电脑即将离线` };
  }
  const nowMs = Date.parse(input.nowIso);
  if (Number.isFinite(nowMs)) {
    for (const c of input.openCommitments ?? []) {
      if (c.status !== "open" || !c.dueAt || !/T\d{2}:\d{2}/.test(c.dueAt)) continue;
      const dueMs = Date.parse(c.dueAt);
      if (Number.isFinite(dueMs) && dueMs >= nowMs && dueMs - nowMs <= 35 * 60_000) {
        return { imminent: true, reason: `35 分钟内存在日程待办「${c.summary.slice(0, 28)}」` };
      }
    }
    const nowDate = new Date(nowMs);
    const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
    for (const win of input.duoProtectedWindows ?? []) {
      const hm = /(\d{1,2}):(\d{2})/.exec(win);
      if (!hm) continue;
      const targetMin = Number(hm[1]) * 60 + Number(hm[2]);
      if (targetMin >= nowMin && targetMin - nowMin <= 35) {
        return { imminent: true, reason: `双人约定窗口「${win.slice(0, 24)}」临近，即将离开电脑` };
      }
    }
  }
  return { imminent: false };
}

export function decideExecutionEnvironment(input: {
  requestText: string;
  delegationMode: AntigravityDelegationMode;
  localNodeOnline: boolean;
  matchedProjects: ReadonlyArray<OpsStewardProjectItem>;
  openCommitments?: ReadonlyArray<{ summary: string; dueAt?: string; status: string }>;
  duoProtectedWindows?: readonly string[];
  recentOwnerTurns?: readonly string[];
  nowIso: string;
  cloudUnmountedProjectKeys?: readonly string[];
  targetNodeId?: string;
  explicitTarget?: "local" | "cloud" | "auto";
}): ExecutionEnvironmentDecision {
  const offlineSignal = detectImminentOfflineSignal(input);
  const imminentOffline = offlineSignal.imminent;
  const projects = input.matchedProjects;
  const explicitCloud =
    input.explicitTarget === "cloud" ||
    isCloudTargetNodeId(input.targetNodeId) ||
    (input.explicitTarget !== "local" &&
      EXPLICIT_CLOUD_CUE_RE.test(input.requestText) &&
      !NEGATED_CLOUD_CUE_RE.test(input.requestText));

  if (input.explicitTarget === "local" || (input.localNodeOnline && !imminentOffline && !explicitCloud)) {
    return {
      target: "local_antigravity",
      reasonCode: "local_node_online_at_desk",
      reasonText: "本机在线且无近期外出前兆，直派本地 Antigravity 享全量仓与浏览器视觉走查。",
      imminentOffline: false,
    };
  }

  const unmountedSet = new Set((input.cloudUnmountedProjectKeys ?? []).map((s) => s.toLowerCase()));
  const unmountedOrLocalOnly = projects.filter(
    (p) =>
      p.tier === 0 ||
      p.privacyTier === 0 ||
      !isRemoteBackedProjectKey(p.projectKey) ||
      unmountedSet.has(p.projectKey.toLowerCase()),
  );
  if (unmountedOrLocalOnly.length > 0) {
    const names = unmountedOrLocalOnly.map((p) => p.displayName || p.projectKey).join("、");
    return {
      target: "defer_until_local_online",
      reasonCode: "cloud_sandbox_repo_unmounted",
      reasonText: `「${names}」为纯本地或未授权云端沙盒挂载仓库，已挂起等待本机上线后再跑，避免云端空跑报错。`,
      imminentOffline,
    };
  }

  if (!input.localNodeOnline) {
    const dirtyLocal = projects.filter(
      (p) => (p.gitSync?.dirtyCount ?? 0) > 0 || (p.gitSync?.aheadCount ?? 0) > 0,
    );
    if (dirtyLocal.length > 0) {
      const names = dirtyLocal.map((p) => p.displayName || p.projectKey).join("、");
      return {
        target: "defer_dirty_local_protection",
        reasonCode: "dirty_local_disk_protected",
        reasonText: `检测到本机离线且「${names}」尚有未推送本地改动，已保护现场挂起，避免云端沙盒重写产生冲突。`,
        imminentOffline,
      };
    }
  }

  const primary = projects[0];
  const remoteProject = extractRemoteProjectSlug(primary);
  return {
    target: "antigravity_remote_sandbox",
    reasonCode: explicitCloud
      ? "explicit_cloud_request"
      : input.localNodeOnline
        ? "imminent_departure_preempt"
        : "local_offline_remote_sandbox",
    reasonText: explicitCloud
      ? "主理人明确要求走云端执行，直接路由至 Antigravity Remote 云端沙盒。"
      : input.localNodeOnline
        ? `${offlineSignal.reason ?? "行程临近离开电脑"}，提前分流至 Antigravity Remote 云端沙盒，合盖不断线且零占 GCE 内存。`
        : "本机已合盖离线且远端代码干净，自动切换 Antigravity Remote 云端沙盒独立施工。",
    imminentOffline,
    ...(remoteProject ? { remoteProject } : {}),
  };
}

const PUBLIC_OR_CORE_PATH_RE = /^(?:ui\/|public\/|pages\/|components\/|src\/sugent\/|deploy\/|hooks\/|services\/)/i;
const SENSITIVE_ASK_RE =
  /(?:删除|覆盖|强推|上线|发布|生产|资金|实盘|密钥|权限|官网|双人站|文案|视觉|UI|布局|红线|架构|协议|push|deploy|delete|drop)/i;

export function isCoreOrPublicSurface(input: {
  projects: ReadonlyArray<Pick<OpsStewardProjectItem, "projectKey" | "displayName" | "domain">>;
  changedFiles?: readonly string[];
  summaryText?: string;
}): { required: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const packReg = getDefaultDomainPackRegistry();
  for (const p of input.projects) {
    const idStr = `${p.projectKey} ${p.displayName ?? ""}`;
    const classified = packReg.classifyRepoRisk(idStr);
    if (p.domain === "content_brand" || classified.isPublicSurface) {
      reasons.push(`公开展示项目（${p.displayName || p.projectKey}）`);
    } else if (p.domain === "quant_trading" || classified.isCoreBase) {
      reasons.push(`核心底座/实盘项目（${p.displayName || p.projectKey}）`);
    }
  }
  const files = (input.changedFiles ?? []).map((f) => f.replace(/\\/g, "/"));
  if (files.some((f) => PUBLIC_OR_CORE_PATH_RE.test(f))) {
    reasons.push("触及核心底座或前台界面目录");
  }
  if (reasons.length === 0 && input.summaryText && /(?:上线|对外|官网|双人|实盘|核心底座)/.test(input.summaryText)) {
    reasons.push("涉及核心机制或对外展示变更");
  }
  const uniq = Array.from(new Set(reasons));
  return { required: uniq.length > 0, reasons: uniq };
}

function normalizePauseTopicKey(question: string): string {
  const clean = question.trim().toLowerCase();
  if (/(?:mock|agentapi|真实会话|cli|沙盒测试)/i.test(clean)) return "engineering:test_isolation";
  if (/(?:兼容|旧格式|向后兼容|legacy)/i.test(clean)) return "engineering:backward_compat";
  if (/(?:开关|配置项|ui|setting|toggle)/i.test(clean)) return "engineering:minimal_config";
  if (/(?:分支|worktree|提交|commit|合并)/i.test(clean)) return "engineering:git_hygiene";
  const slug = slugifyTask(clean);
  return `pause:${slug}`;
}

export class DirectorSynergyOrchestrator {
  private readonly statePath: string;
  private readonly mindLoop?: EpistemicDigestionLoop;
  private readonly nowIsoFn: () => string;
  private state: PersistedDirectorSynergyState;

  constructor(opts: { dataDir: string; mindLoop?: EpistemicDigestionLoop; nowIso?: () => string }) {
    this.statePath = path.join(opts.dataDir, "sugent-stewardship", "director-synergy-state.json");
    this.mindLoop = opts.mindLoop;
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
    this.state = this.loadState();
  }

  private loadState(): PersistedDirectorSynergyState {
    try {
      if (fs.existsSync(this.statePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.statePath, "utf8")) as Partial<PersistedDirectorSynergyState>;
        if (parsed && parsed.version === 1) {
          return {
            version: 1,
            tightenedTopics: parsed.tightenedTopics ?? {},
            processedPauseKeys: Array.isArray(parsed.processedPauseKeys) ? parsed.processedPauseKeys : [],
            processedCompletionKeys: Array.isArray(parsed.processedCompletionKeys) ? parsed.processedCompletionKeys : [],
            assimilatedSessionKeys: Array.isArray(parsed.assimilatedSessionKeys) ? parsed.assimilatedSessionKeys : [],
            proxyDecisionTrailByConv: parsed.proxyDecisionTrailByConv ?? {},
            pendingOwnerPauses: parsed.pendingOwnerPauses ?? {},
            pendingReleaseSignoffs: parsed.pendingReleaseSignoffs ?? {},
          };
        }
      }
    } catch {
      // fall through
    }
    return {
      version: 1,
      tightenedTopics: {},
      processedPauseKeys: [],
      processedCompletionKeys: [],
      assimilatedSessionKeys: [],
      proxyDecisionTrailByConv: {},
      pendingOwnerPauses: {},
      pendingReleaseSignoffs: {},
    };
  }

  private persist(): void {
    if (this.state.processedPauseKeys.length > 400) {
      this.state.processedPauseKeys = this.state.processedPauseKeys.slice(-400);
    }
    if (this.state.processedCompletionKeys.length > 400) {
      this.state.processedCompletionKeys = this.state.processedCompletionKeys.slice(-400);
    }
    if (this.state.assimilatedSessionKeys.length > 400) {
      this.state.assimilatedSessionKeys = this.state.assimilatedSessionKeys.slice(-400);
    }
    writeJsonAtomic600(this.statePath, this.state);
  }

  evaluateMidFlightPause(input: {
    conversationId: string;
    projectKey: string;
    projectDisplayName: string;
    nodeId?: string;
    pulse: LiveExecutionPulse;
    topicKey?: string;
    guardrails?: ReadonlyArray<Pick<ValueGuardrail, "kind" | "statement">>;
    nowIso?: string;
  }): MidFlightPauseEvaluation {
    const nowIso = input.nowIso ?? this.nowIsoFn();
    const ask = input.pulse.pendingAskQuestions?.[0];
    const plan = input.pulse.pendingPlanApproval;
    if (input.pulse.isRunning || (!ask && !plan)) {
      return { decision: "no_action", topicKey: "none" };
    }
    const dedupeKey = `${input.conversationId}:${input.pulse.stepCount}:${ask ? "ask" : "plan"}`;
    if (this.state.processedPauseKeys.includes(dedupeKey)) {
      return { decision: "no_action", topicKey: "deduped", deduped: true };
    }
    const questionText = ask ? ask.question : `实施方案已就绪（${plan!.summarySnippet.slice(0, 80)}），是否批准开工？`;
    const options = ask?.options?.length ? [...ask.options] : ["1. 批准开工", "2. 补充调整意见", "3. 暂缓"];
    const topicKey = input.topicKey?.trim() || (ask ? normalizePauseTopicKey(ask.question) : "plan_approval");
    const isSensitive = Boolean(plan) || topicKey === "session_error_blocked" || SENSITIVE_ASK_RE.test(questionText);
    const tightened = Boolean(this.state.tightenedTopics[topicKey]);

    const crystallizedEntries = this.mindLoop?.listEntries({ status: "crystallized" }) ?? [];
    const falsifiedEntries = this.mindLoop?.listEntries({ status: "falsified" }) ?? [];
    const hasTopicContradiction = falsifiedEntries.some((e) => e.topicKey === topicKey || e.contradictions > 0 && e.topicKey === topicKey);
    const matchedCrystallized = crystallizedEntries.find(
      (e) => e.topicKey === topicKey && e.contradictions === 0,
    );
    const matchedRail = (input.guardrails ?? []).find(
      (g) => (g.kind === "hard_redline" || g.kind === "tombstone") && g.statement.trim().length >= 4 &&
        (questionText.includes(g.statement.slice(0, 6)) || (topicKey.startsWith("engineering:") && g.statement.toLowerCase().includes(topicKey.split(":")[1]!))),
    );

    this.state.processedPauseKeys.push(dedupeKey);
    if (!tightened && !hasTopicContradiction && !isSensitive && (matchedCrystallized || matchedRail)) {
      const chosenAnswer = options[0] ?? "按既定工程原则直接推进";
      const basis = matchedCrystallized
        ? `命中已结晶先例「${matchedCrystallized.hypothesis}」`
        : `命中长期准则「${matchedRail!.statement}」`;
      const autoReplyText = `【Sugent 依历史经验代拍板 (${topicKey})】选择：${chosenAnswer}。依据：${basis}。请继续实施并保持全门禁通过。`;
      const trail = this.state.proxyDecisionTrailByConv[input.conversationId] ?? [];
      trail.push({ topicKey, question: questionText, chosenAnswer, basis, atIso: nowIso });
      this.state.proxyDecisionTrailByConv[input.conversationId] = trail.slice(-20);
      this.persist();
      return { decision: "auto_proxy_resume", topicKey, autoReplyText, proxyBasis: basis };
    }

    const pauseId = `pse-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
    const optLine = options.slice(0, 3).map((o, idx) => `${idx + 1}) ${o}`).join(" / ");
    const card: [string, string, string] = [
      `⏸️ 「${input.projectDisplayName}」推进到第 ${input.pulse.stepCount} 步停下等你拍板`,
      `分叉点：${questionText.slice(0, 110)}${optLine ? `（选项：${optLine}）` : ""}`,
      `直接回 1/2/3 或一句大白话意见，我帮你转回原会话接着跑。`,
    ];
    const pauseRecord: PendingDirectorPauseRecord = {
      pauseId,
      conversationId: input.conversationId,
      projectKey: input.projectKey,
      projectDisplayName: input.projectDisplayName,
      ...(input.nodeId ? { nodeId: input.nodeId } : {}),
      topicKey,
      question: questionText,
      options,
      ...(options[0] ? { suggestedOption: options[0] } : {}),
      threeLineAskCard: card,
      createdAtIso: nowIso,
      status: "pending",
    };
    this.state.pendingOwnerPauses[pauseId] = pauseRecord;
    this.persist();
    return { decision: "ask_owner", topicKey, pauseRecord };
  }

  respondToOwnerPause(input: {
    pauseId?: string;
    ownerReply: string;
    nowIso?: string;
  }): { ok: boolean; pause?: PendingDirectorPauseRecord; relayPrompt?: string; errorCode?: string } {
    const nowIso = input.nowIso ?? this.nowIsoFn();
    const reply = String(input.ownerReply ?? "").trim();
    if (!reply) return { ok: false, errorCode: "EMPTY_OWNER_REPLY" };
    const pendingList = Object.values(this.state.pendingOwnerPauses).filter((p) => p.status === "pending");
    const target = input.pauseId
      ? this.state.pendingOwnerPauses[input.pauseId]
      : pendingList[pendingList.length - 1];
    if (!target || target.status !== "pending") {
      return { ok: false, errorCode: "PAUSE_NOT_FOUND" };
    }
    let resolvedChoice = reply;
    const numMatch = /^[1-9]$/.exec(reply);
    if (numMatch) {
      const idx = Number.parseInt(numMatch[0], 10) - 1;
      if (target.options[idx]) resolvedChoice = target.options[idx]!;
    }
    target.status = "resolved";
    target.ownerReply = resolvedChoice;
    if (this.mindLoop && target.topicKey && target.topicKey !== "plan_approval") {
      const existing = this.mindLoop.listEntries().find((e) => e.topicKey === target.topicKey && e.status !== "superseded");
      if (existing) {
        this.mindLoop.reconcileOutcome(
          { idOrTopic: existing.id, outcome: "confirmed", evidenceNote: `主理人拍板：${resolvedChoice}`, ownerEndorsed: true },
          nowIso,
        );
      } else {
        this.mindLoop.recordJudgment(
          {
            topicKey: target.topicKey,
            surface: "coding_orchestrator",
            hypothesis: `遇到「${target.question.slice(0, 60)}」倾向选择：${resolvedChoice}`,
            rationale: `源自「${target.projectDisplayName}」拍板回复`,
          },
          nowIso,
        );
      }
    }
    this.persist();
    const relayPrompt = `【主理人拍板回复】针对问题「${target.question}」，主理人决定：${resolvedChoice}。请按此继续推进并完成门禁验证。`;
    return { ok: true, pause: { ...target }, relayPrompt };
  }

  recordOwnerProxyCorrection(input: {
    conversationId?: string;
    topicKey?: string;
    ownerFeedback: string;
    nowIso?: string;
  }): { ok: boolean; topicKey: string; message: string } {
    const nowIso = input.nowIso ?? this.nowIsoFn();
    let topicKey = input.topicKey?.trim() || "";
    if (!topicKey && input.conversationId) {
      const trail = this.state.proxyDecisionTrailByConv[input.conversationId];
      topicKey = trail?.[trail.length - 1]?.topicKey ?? "";
    }
    if (!topicKey) {
      const allTrails = Object.values(this.state.proxyDecisionTrailByConv).flat();
      topicKey = allTrails[allTrails.length - 1]?.topicKey ?? "engineering:proxy_default";
    }
    const note = input.ownerFeedback.trim() || "主理人纠正了此前代拍板决定";
    this.state.tightenedTopics[topicKey] = { reason: note, tightenedAt: nowIso };
    if (this.mindLoop) {
      const existing = this.mindLoop.listEntries().find((e) => e.topicKey === topicKey && e.status !== "falsified" && e.status !== "superseded");
      if (!existing) {
        this.mindLoop.recordJudgment(
          {
            topicKey,
            surface: "coding_orchestrator",
            hypothesis: `此前曾在「${topicKey}」自动代拍板`,
            rationale: note,
          },
          nowIso,
        );
      }
      this.mindLoop.reconcileOutcome(
        { idOrTopic: topicKey, outcome: "falsified", evidenceNote: note, ownerEndorsed: true },
        nowIso,
      );
    }
    this.persist();
    return {
      ok: true,
      topicKey,
      message: `已记录你的纠偏：后续遇到「${topicKey}」同类分叉一律先请示你，不再自动代拍。`,
    };
  }

  evaluateCompletionReleaseGate(input: {
    conversationId: string;
    stepCount?: number;
    title: string;
    repos: ReadonlyArray<MultiRepoCloseoutRepoInput & { domain?: string }>;
    changedFiles?: readonly string[];
    summaryText?: string;
    previewScreenshots?: readonly string[];
    rawStatusOrWalkthroughText?: string;
    nowIso?: string;
  }): CompletionReleaseGateResult {
    const nowIso = input.nowIso ?? this.nowIsoFn();
    const closeoutAudit = auditMultiRepoCloseout(input.repos);
    const proxyDecisionTrail = [...(this.state.proxyDecisionTrailByConv[input.conversationId] ?? [])];
    const dedupeKey = `${input.conversationId}:${input.stepCount ?? 0}:done`;

    if (input.stepCount && input.stepCount > 0 && this.state.processedCompletionKeys.includes(dedupeKey)) {
      return {
        gateOutcome: "deduped",
        threeLineCompletionCard: [`「${input.title}」已完成交卷（无新增步骤）。`, closeoutAudit.summaryLine, "无需重复操作。"],
        closeoutAudit,
        coreOrPublicReasons: [],
        proxyDecisionTrail,
      };
    }

    if (!closeoutAudit.allCleanAndVerified) {
      const card: [string, string, string] = [
        `🔁 「${input.title}」尚未收口干净，已自动打回补齐`,
        closeoutAudit.summaryLine,
        "已通知后台会话补跑门禁/提交遗漏仓库后再交卷。",
      ];
      return {
        gateOutcome: "bounce_back_to_fix",
        threeLineCompletionCard: card,
        closeoutAudit,
        bounceBackPrompt: closeoutAudit.bounceBackPrompt,
        coreOrPublicReasons: [],
        proxyDecisionTrail,
      };
    }

    if (input.stepCount && input.stepCount > 0) this.state.processedCompletionKeys.push(dedupeKey);
    const coreOrPublic = isCoreOrPublicSurface({
      projects: input.repos,
      changedFiles: input.changedFiles,
      summaryText: input.summaryText,
    });
    const screenshots = [...(input.previewScreenshots ?? [])].slice(0, 4);
    const extractedHumanTodos = extractHumanTodoCandidatesFromText(
      input.rawStatusOrWalkthroughText ?? input.summaryText ?? "",
    );
    const proxyFootnote =
      proxyDecisionTrail.length > 0
        ? `（中途代拍 ${proxyDecisionTrail.length} 处：${proxyDecisionTrail.map((t) => `${t.topicKey}→${t.chosenAnswer}`).join("；")}）`
        : "";
    const shotHint = screenshots.length > 0 ? `；附 ${screenshots.length} 张预览截图` : "";
    const todoHint = extractedHumanTodos.length > 0 ? `；含 ${extractedHumanTodos.length} 条待你办事项` : "";

    if (coreOrPublic.required) {
      const releaseId = `rel-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
      const card: [string, string, string] = [
        `✅ 「${input.title}」已改完且全仓门禁通过，停在上线前等你点头`,
        `必审触发：${coreOrPublic.reasons.join("、")}${shotHint}${todoHint}${proxyFootnote}`,
        `回复「发吧 / 同意上线」正式推往主线，或直接提修改意见打回。`,
      ];
      const releaseRecord: PendingReleaseSignoffRecord = {
        releaseId,
        conversationId: input.conversationId,
        projectKeys: input.repos.map((r) => r.projectKey),
        projectDisplayNames: input.repos.map((r) => r.displayName || r.projectKey),
        title: input.title,
        reasons: coreOrPublic.reasons,
        threeLineCompletionCard: card,
        previewScreenshots: screenshots,
        extractedHumanTodos,
        proxyDecisionTrail,
        createdAtIso: nowIso,
        status: "pending",
      };
      this.state.pendingReleaseSignoffs[releaseId] = releaseRecord;
      this.persist();
      return {
        gateOutcome: "hold_for_owner_signoff",
        threeLineCompletionCard: card,
        closeoutAudit,
        releaseRecord,
        coreOrPublicReasons: coreOrPublic.reasons,
        proxyDecisionTrail,
      };
    }

    this.persist();
    const card: [string, string, string] = [
      `🚀 「${input.title}」全门禁通过，已按常规迭代自动保存并完成上线`,
      `${closeoutAudit.summaryLine}${shotHint}${todoHint}${proxyFootnote}`,
      "如需回滚或继续微调，随时告诉我。",
    ];
    return {
      gateOutcome: "auto_ship_and_brief",
      threeLineCompletionCard: card,
      closeoutAudit,
      coreOrPublicReasons: [],
      proxyDecisionTrail,
    };
  }

  approvePendingRelease(input: {
    releaseId?: string;
    approve?: boolean;
    feedback?: string;
    nowIso?: string;
  } = {}): { ok: boolean; release?: PendingReleaseSignoffRecord; message: string } {
    const pending = Object.values(this.state.pendingReleaseSignoffs).filter((r) => r.status === "pending");
    const target = input.releaseId
      ? this.state.pendingReleaseSignoffs[input.releaseId]
      : pending[pending.length - 1];
    if (!target || target.status !== "pending") {
      return { ok: false, message: "当前没有待你拍板放行的上线交卷卡。" };
    }
    const approve = input.approve !== false;
    target.status = approve ? "approved" : "rejected";
    this.persist();
    return {
      ok: true,
      release: { ...target },
      message: approve
        ? `已放行「${target.title}」（${target.projectDisplayNames.join(" + ")}）上线。`
        : `已按你的意见驳回「${target.title}」上线${input.feedback ? `：${input.feedback}` : ""}。`,
    };
  }

  processAmbientProjectSessions(input: {
    nodeId: string;
    projects: ReadonlyArray<{ projectKey: string; displayName?: string; recentSessions?: ReadonlyArray<EdgeRecentSessionSummary> }>;
    guardrails?: ReadonlyArray<Pick<ValueGuardrail, "kind" | "statement">>;
    nowIso?: string;
    unviewedGraceMs?: number;
  }): {
    ownerDecisionCards: Array<{ projectKey: string; projectDisplayName: string; conversationId: string; pauseId: string; cardText: string }>;
    autoProxyResumes: Array<{ projectKey: string; workspaceHint?: string; conversationId: string; title: string; autoReplyText: string }>;
    silentlyAssimilated: Array<{ projectKey: string; projectDisplayName: string; conversationId: string; title: string; summary: string }>;
  } {
    const nowIso = input.nowIso ?? this.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const graceMs = Math.max(0, input.unviewedGraceMs ?? 60_000);
    const ownerDecisionCards: Array<{ projectKey: string; projectDisplayName: string; conversationId: string; pauseId: string; cardText: string }> = [];
    const autoProxyResumes: Array<{ projectKey: string; workspaceHint?: string; conversationId: string; title: string; autoReplyText: string }> = [];
    const silentlyAssimilated: Array<{ projectKey: string; projectDisplayName: string; conversationId: string; title: string; summary: string }> = [];
    let dirty = false;

    for (const proj of input.projects) {
      const displayName = proj.displayName || proj.projectKey;
      for (const s of proj.recentSessions ?? []) {
        if (!s.conversationId || s.runState === "running") continue;
        const sessKey = `${s.conversationId}:${s.stepCount}`;
        if (s.runState === "idle_completed") {
          if (!this.state.assimilatedSessionKeys.includes(sessKey)) {
            this.state.assimilatedSessionKeys.push(sessKey);
            dirty = true;
            const summary = s.latestSummarySnippet || s.taskProgressText || s.title || "已完成本轮推进";
            silentlyAssimilated.push({ projectKey: proj.projectKey, projectDisplayName: displayName, conversationId: s.conversationId, title: s.title, summary });
          }
          continue;
        }
        if (s.viewedInWindow) {
          if (!this.state.assimilatedSessionKeys.includes(sessKey)) {
            this.state.assimilatedSessionKeys.push(sessKey);
            dirty = true;
          }
          continue;
        }
        if (s.lastModifiedMs !== undefined && nowMs - s.lastModifiedMs < graceMs) {
          continue;
        }
        const q = s.pendingQuestion ?? {
          question: `会话报错或异常停顿（${(s.latestSummarySnippet || s.title).slice(0, 80)}），希望如何处理？`,
          options: ["自动排查修复并继续", "换方案调整", "暂缓停下"],
        };
        const evalRes = this.evaluateMidFlightPause({
          conversationId: s.conversationId,
          projectKey: proj.projectKey,
          projectDisplayName: displayName,
          nodeId: s.nodeId || input.nodeId,
          pulse: { isRunning: false, stepCount: s.stepCount, activeSubagentCount: s.activeSubagentCount, runningTaskSnippets: [], activeChildActivities: [], pendingAskQuestions: [{ question: q.question, options: q.options }], ...(s.previewScreenshots?.length ? { previewScreenshots: s.previewScreenshots } : {}) },
          ...(s.runState === "error_blocked" ? { topicKey: "session_error_blocked" } : {}),
          guardrails: input.guardrails,
          nowIso,
        });
        if (evalRes.decision === "auto_proxy_resume" && evalRes.autoReplyText) {
          autoProxyResumes.push({ projectKey: proj.projectKey, ...(proj.displayName ? { workspaceHint: proj.displayName } : {}), conversationId: s.conversationId, title: s.title, autoReplyText: evalRes.autoReplyText });
        } else if (evalRes.decision === "ask_owner" && evalRes.pauseRecord) {
          ownerDecisionCards.push({ projectKey: proj.projectKey, projectDisplayName: displayName, conversationId: s.conversationId, pauseId: evalRes.pauseRecord.pauseId, cardText: evalRes.pauseRecord.threeLineAskCard.join("\n") });
        }
      }
    }
    if (dirty) this.persist();
    return { ownerDecisionCards, autoProxyResumes, silentlyAssimilated };
  }

  getStatusSnapshot() {
    return {
      tightenedTopics: { ...this.state.tightenedTopics },
      pendingPauses: Object.values(this.state.pendingOwnerPauses).filter((p) => p.status === "pending"),
      pendingReleases: Object.values(this.state.pendingReleaseSignoffs).filter((r) => r.status === "pending"),
      proxyTrails: { ...this.state.proxyDecisionTrailByConv },
    };
  }
}
