import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AntigravitySurface, PrivacyTier, ProjectPrivacyRegistry } from "./antigravity-bridge.js";
import { selectModelForRole, resolveSugentGatewayConfig } from "./gateway.js";
import type { SuspendedRoundStore } from "./receipt-protocol.js";
import { sealExternalEvent } from "./security-envelope.js";
import type {
  CallerAccessDomain,
  GoalNorthStar,
  StewardshipLedger,
  ValueGuardrail,
} from "./stewardship-ledger.js";
import type { EventSecurityEnvelope, PersonalTrigger, SugentGatewayConfig } from "./types.js";

export interface ArtifactComprehensionInput {
  conversationId: string;
  projectKey: string;
  projectDisplayName?: string;
  workspaceRoot?: string;
  callerDomain?: CallerAccessDomain;
  surface?: AntigravitySurface;
  title?: string;
  isRunning?: boolean;
  notFullyIdle?: boolean;
  stepCount?: number;
  lastUserInputStepIndex?: number;
  activeSubagentCount?: number;
  activeChildConversationIds?: string[];
  nowIso?: string;
  hopCount?: number;
}

export interface PendingAskQuestionItem {
  question: string;
  options: string[];
  isMultiSelect?: boolean;
}

export interface LiveExecutionPulse {
  isRunning: boolean;
  stepCount: number;
  stepsSinceUserInput?: number;
  activeSubagentCount: number;
  runningTaskSnippets: string[];
  latestPlannerText?: string;
  activeChildActivities: string[];
  taskChecklist?: { done: number; inProgress: string[]; todo: string[] };
  pendingAskQuestions?: PendingAskQuestionItem[];
  pendingPlanApproval?: { planPath: string; summarySnippet: string };
  previewScreenshots?: string[];
  terminalStepError?: string;
  hasUnansweredPlannerTurn?: boolean;
}

export type ComprehensionModelPort = (ctx: {
  sealedPrompt: string;
  referenceFilePath: string;
  artifactSummaryRaw: string;
  activeGoals: GoalNorthStar[];
  guardrails: ValueGuardrail[];
  model: string;
}) => Promise<{
  goalAlignmentLine: string;
  riskAndVerificationLine: string;
  decisionPromptLine: string;
  requiresApproval: boolean;
}>;

export interface ArtifactComprehensionPipelineOptions {
  homeDir?: string;
  sealWorkspaceDir: string;
  privacyRegistry: ProjectPrivacyRegistry;
  ledger: StewardshipLedger;
  getGatewayConfig?: () => SugentGatewayConfig;
  suspendedStore?: SuspendedRoundStore;
  comprehensionModelPort?: ComprehensionModelPort;
}

export type ArtifactComprehensionResult =
  | { allowed: false; reason: string; tier: PrivacyTier; tierEpoch: number }
  | {
      allowed: true;
      ok: true;
      conversationId: string;
      projectKey: string;
      projectDisplayName: string;
      runState: "running" | "idle";
      livePulse: LiveExecutionPulse;
      selectedModel: string;
      envelope: EventSecurityEnvelope;
      sealedPrompt: string;
      artifactsFound: string[];
      artifactFilePaths?: string[];
      threeLineCard: [string, string, string];
      requiresApproval: boolean;
      suspendedRoundId?: string;
      artifactExcerpt: string;
    };

interface TranscriptTailInfo {
  latestPlannerText?: string;
  runningTaskSnippets: string[];
  latestStepIndex?: number;
  latestCreatedAt?: string;
  latestToolNames: string[];
  pendingAskQuestions: PendingAskQuestionItem[];
  terminalStepError?: string;
  hasUnansweredPlannerTurn?: boolean;
}

export function extractTrailingPlainTextQuestion(
  text?: string,
): { question: string; options: string[] } | undefined {
  const raw = String(text ?? "").trim();
  if (!raw) return undefined;
  const withoutCode = raw.replace(/```[\s\S]*?```/g, " ").trim();
  if (!withoutCode) return undefined;
  const marker = /\[SUGENT_ASK_OWNER\]\s*[:：]\s*(.+)/i.exec(withoutCode);
  if (marker?.[1]) {
    const q = marker[1].replace(/\s+/g, " ").trim().slice(0, 260);
    if (q) {
      return {
        question: q,
        options: ["同意 / 按推荐方案继续", "先暂停等我回电脑", "直接回复具体修改意见"],
      };
    }
  }
  const lines = withoutCode
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const tail = lines.slice(-2).join(" ").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  if (!tail || !/[?？]["”'’）)\]]*$/.test(tail)) return undefined;
  const clean = tail.slice(-260).trim();
  if (clean.length < 4) return undefined;
  return {
    question: clean,
    options: ["同意 / 按推荐方案继续", "先暂停等我回电脑", "直接回复具体修改意见"],
  };
}

function parseAskQuestionsFromToolCalls(toolCalls: unknown): PendingAskQuestionItem[] {
  if (!Array.isArray(toolCalls)) return [];
  const items: PendingAskQuestionItem[] = [];
  for (const call of toolCalls) {
    if (!call || typeof call !== "object") continue;
    const rec = call as { name?: unknown; args?: unknown };
    if (rec.name !== "ask_question" || !rec.args || typeof rec.args !== "object") continue;
    const qs = (rec.args as { questions?: unknown }).questions;
    if (!Array.isArray(qs)) continue;
    for (const q of qs) {
      if (!q || typeof q !== "object") continue;
      const qr = q as { question?: unknown; options?: unknown; is_multi_select?: unknown };
      const text = typeof qr.question === "string" ? qr.question.trim() : "";
      if (!text) continue;
      const options = Array.isArray(qr.options) ? qr.options.map((o) => String(o ?? "").trim()).filter(Boolean) : [];
      items.push({ question: text, options, ...(typeof qr.is_multi_select === "boolean" ? { isMultiSelect: qr.is_multi_select } : {}) });
    }
  }
  return items;
}

function readTranscriptTailInfo(brainDir: string, maxLines = 30): TranscriptTailInfo {
  const transcriptPath = path.join(brainDir, ".system_generated", "logs", "transcript.jsonl");
  const info: TranscriptTailInfo = { runningTaskSnippets: [], latestToolNames: [], pendingAskQuestions: [] };
  if (!fs.existsSync(transcriptPath)) return info;
  try {
    const lines = fs.readFileSync(transcriptPath, "utf8").split("\n").filter(Boolean).slice(-maxLines);
    let lastUserStep = -1;
    let latestAskStep = -1;
    let latestPlannerStep = -1;
    let latestAskItems: PendingAskQuestionItem[] = [];
    let sawNonErrorDonePlanner = false;
    for (let i = lines.length - 1; i >= 0; i--) {
      const d = JSON.parse(lines[i]!) as {
        step_index?: unknown;
        type?: unknown;
        status?: unknown;
        created_at?: unknown;
        content?: unknown;
        error?: unknown;
        tool_calls?: Array<{ name?: unknown; args?: unknown }>;
      };
      const stepIdx = typeof d.step_index === "number" ? d.step_index : -1;
      if (info.latestStepIndex === undefined && stepIdx >= 0) info.latestStepIndex = stepIdx;
      if (!info.latestCreatedAt && typeof d.created_at === "string") info.latestCreatedAt = d.created_at;
      if (d.type === "USER_INPUT" && stepIdx > lastUserStep) lastUserStep = stepIdx;
      const content = typeof d.content === "string" ? d.content.trim() : "";
      if (d.status === "RUNNING" && content && info.runningTaskSnippets.length < 3) {
        info.runningTaskSnippets.push(content.replace(/\s+/g, " ").slice(0, 140));
      }
      if (lastUserStep < 0 && !sawNonErrorDonePlanner && !info.terminalStepError) {
        const errText = typeof d.error === "string" ? d.error.trim() : "";
        if (d.status === "ERROR" || errText.length > 0) {
          info.terminalStepError = (errText || content || "step execution error").replace(/\s+/g, " ").slice(0, 240);
        }
      }
      if (d.type === "PLANNER_RESPONSE" && d.status === "DONE" && content) {
        sawNonErrorDonePlanner = true;
      }
      if (d.type === "PLANNER_RESPONSE" && latestAskItems.length === 0) {
        const parsedAsk = parseAskQuestionsFromToolCalls(d.tool_calls);
        if (parsedAsk.length > 0) {
          latestAskItems = parsedAsk;
          latestAskStep = stepIdx;
        }
      }
      if (!info.latestPlannerText && d.type === "PLANNER_RESPONSE" && content) {
        info.latestPlannerText = content.slice(0, 1200);
        info.latestToolNames = (d.tool_calls ?? []).map((t) => String(t?.name ?? "")).filter(Boolean).slice(0, 5);
        latestPlannerStep = stepIdx;
      }
    }
    if (latestAskItems.length > 0 && latestAskStep > lastUserStep) {
      info.pendingAskQuestions = latestAskItems;
    }
    info.hasUnansweredPlannerTurn = latestPlannerStep > lastUserStep;
  } catch {
    return info;
  }
  return info;
}

function parseTaskChecklist(brainDir?: string): LiveExecutionPulse["taskChecklist"] {
  if (!brainDir) return undefined;
  const tp = path.join(brainDir, "task.md");
  if (!fs.existsSync(tp)) return undefined;
  try {
    const txt = fs.readFileSync(tp, "utf8");
    const done = (txt.match(/^\s*-\s*\[x\]/gim) ?? []).length;
    const inProgress = Array.from(txt.matchAll(/^\s*-\s*\[\/\]\s*(.+)$/gm), (m) => m[1]!.trim()).slice(0, 3);
    const todo = Array.from(txt.matchAll(/^\s*-\s*\[\s\]\s*(.+)$/gm), (m) => m[1]!.trim()).slice(0, 3);
    return { done, inProgress, todo };
  } catch {
    return undefined;
  }
}

function collectLiveExecutionPulse(
  homeDir: string,
  brainDir: string | undefined,
  rootTail: TranscriptTailInfo,
  input: ArtifactComprehensionInput,
): { pulse: LiveExecutionPulse; pulseMarkdown: string } {
  const stepCount = input.stepCount ?? rootTail.latestStepIndex ?? 0;
  const stepsSinceUserInput =
    typeof input.lastUserInputStepIndex === "number" && input.lastUserInputStepIndex >= 0 && stepCount >= input.lastUserInputStepIndex
      ? stepCount - input.lastUserInputStepIndex
      : undefined;
  const activeChildActivities: string[] = [];
  for (const childId of (input.activeChildConversationIds ?? []).slice(0, 3)) {
    const childDir = findBrainDir(homeDir, childId, input.surface);
    if (!childDir) {
      activeChildActivities.push(`子代理 ${childId.slice(0, 8)} 正在后台运行`);
      continue;
    }
    const cTail = readTranscriptTailInfo(childDir, 10);
    const stepPart = cTail.latestStepIndex !== undefined ? `第 ${cTail.latestStepIndex} 步` : "推进中";
    const snippet = (cTail.latestPlannerText ?? cTail.runningTaskSnippets[0] ?? cTail.latestToolNames.join(", ")).replace(/\s+/g, " ").slice(0, 90);
    activeChildActivities.push(`子代理 ${childId.slice(0, 8)} 已到${stepPart}${snippet ? `：${snippet}` : ""}`);
  }
  const taskChecklist = parseTaskChecklist(brainDir);
  const activeSubagentCount = input.activeSubagentCount ?? activeChildActivities.length;
  const isRunning = Boolean(input.isRunning || rootTail.runningTaskSnippets.length > 0 || activeSubagentCount > 0);
  const pulse: LiveExecutionPulse = {
    isRunning,
    stepCount,
    ...(stepsSinceUserInput !== undefined ? { stepsSinceUserInput } : {}),
    activeSubagentCount,
    runningTaskSnippets: rootTail.runningTaskSnippets,
    ...(rootTail.latestPlannerText ? { latestPlannerText: rootTail.latestPlannerText.replace(/\s+/g, " ").slice(0, 260) } : {}),
    activeChildActivities,
    ...(taskChecklist ? { taskChecklist } : {}),
    ...(rootTail.hasUnansweredPlannerTurn ? { hasUnansweredPlannerTurn: true } : {}),
    ...(!isRunning && rootTail.pendingAskQuestions.length > 0 ? { pendingAskQuestions: rootTail.pendingAskQuestions } : {}),
    ...(!isRunning && rootTail.terminalStepError ? { terminalStepError: rootTail.terminalStepError } : {}),
  };
  const lines = [
    `## live_execution_pulse`,
    `- 运行状态：${isRunning ? "进行中（RUNNING）" : "已停下/空闲（IDLE）"} · 总步数 ${stepCount}${stepsSinceUserInput !== undefined ? `（距最近用户输入推进 ${stepsSinceUserInput} 步）` : ""} · 活跃子代理 ${activeSubagentCount} 个`,
    ...(rootTail.runningTaskSnippets.length ? [`- 主会话当前运行步骤：${rootTail.runningTaskSnippets.join(" | ")}`] : []),
    ...(activeChildActivities.length ? activeChildActivities.map((a) => `- ${a}`) : []),
    ...(taskChecklist ? [`- task.md 进度：已完成 ${taskChecklist.done} 项${taskChecklist.inProgress.length ? `，进行中：${taskChecklist.inProgress.join("；")}` : ""}`] : []),
  ];
  return { pulse, pulseMarkdown: lines.join("\n") };
}
function findBrainDir(homeDir: string, conversationId: string, preferred?: AntigravitySurface): string | undefined {
  const cleanId = path.basename(conversationId.trim());
  if (!cleanId) return undefined;
  const subdirs = new Map<AntigravitySurface, string>([
    ["app", "antigravity"],
    ["cli", "antigravity-cli"],
    ["ide", "antigravity-ide"],
  ]);
  const order: AntigravitySurface[] = preferred
    ? [preferred, ...(["app", "cli", "ide"] as AntigravitySurface[]).filter((s) => s !== preferred)]
    : ["app", "cli", "ide"];
  for (const s of order) {
    const dir = path.join(homeDir, ".gemini", subdirs.get(s)!, "brain", cleanId);
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return dir;
  }
  return undefined;
}

function collectBrainArtifacts(
  homeDir: string,
  brainDir: string | undefined,
  input: ArtifactComprehensionInput,
): { artifactsFound: string[]; artifactFilePaths: string[]; combinedMarkdown: string; excerpt: string; pulse: LiveExecutionPulse } {
  const found: string[] = [];
  const artifactFilePaths: string[] = [];
  const rootTail: TranscriptTailInfo = brainDir
    ? readTranscriptTailInfo(brainDir, 30)
    : { runningTaskSnippets: [], latestToolNames: [], pendingAskQuestions: [] };
  const { pulse, pulseMarkdown } = collectLiveExecutionPulse(homeDir, brainDir, rootTail, input);
  const sections: string[] = [pulseMarkdown];
  const candidates = ["implementation_plan.md", "task.md", "walkthrough.md"];
  const screenshots: string[] = [];
  let planSnippet = "";
  let planRequestsFeedback = true;

  if (brainDir) {
    try {
      for (const name of fs.readdirSync(brainDir)) {
        if (/\.(?:png|webp|jpg|jpeg)$/i.test(name) && screenshots.length < 4) {
          screenshots.push(path.join(brainDir, name));
        }
        if (!name.endsWith(".metadata.json")) continue;
        const meta = JSON.parse(fs.readFileSync(path.join(brainDir, name), "utf8")) as {
          userFacing?: boolean;
          RequestFeedback?: boolean;
          requestFeedback?: boolean;
        };
        if (name === "implementation_plan.md.metadata.json" && (meta.RequestFeedback === false || meta.requestFeedback === false)) {
          planRequestsFeedback = false;
        }
        if (meta.userFacing === true) {
          const baseName = name.slice(0, -".metadata.json".length);
          if (!candidates.includes(baseName)) candidates.push(baseName);
        }
      }
    } catch {
      // ignore metadata parse failures
    }
    for (const fileName of candidates) {
      const fullPath = path.join(brainDir, fileName);
      if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) continue;
      const raw = fs.readFileSync(fullPath, "utf8").trim();
      if (!raw) continue;
      found.push(fileName);
      artifactFilePaths.push(fullPath);
      if (fileName === "implementation_plan.md") {
        planSnippet = raw.replace(/\s+/g, " ").slice(0, 260);
      }
      sections.push(`## ${fileName}\n${raw.slice(0, 4000)}`);
    }
    if (!pulse.isRunning && found.includes("implementation_plan.md") && !found.includes("walkthrough.md") && planRequestsFeedback) {
      pulse.pendingPlanApproval = {
        planPath: path.join(brainDir, "implementation_plan.md"),
        summarySnippet: planSnippet,
      };
    }
    if (screenshots.length > 0) {
      pulse.previewScreenshots = screenshots;
    }
    if (rootTail.latestPlannerText) {
      found.push("transcript_tail");
      sections.push(`## latest_planner_response\n${rootTail.latestPlannerText}`);
    }
  }
  const combinedMarkdown = sections.join("\n\n").trim();
  const excerpt = combinedMarkdown.replace(/[#>`*_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 2400);
  return { artifactsFound: found, artifactFilePaths, combinedMarkdown, excerpt, pulse };
}

function deterministicSynthesize(params: {
  title: string;
  displayName: string;
  artifactsFound: readonly string[];
  rawText: string;
  pulse: LiveExecutionPulse;
  activeGoals: readonly GoalNorthStar[];
  guardrails: readonly ValueGuardrail[];
}): { goalAlignmentLine: string; riskAndVerificationLine: string; decisionPromptLine: string; requiresApproval: boolean } {
  const goal = params.activeGoals.find((g) => params.rawText.includes(g.title)) ?? params.activeGoals[0];
  const matchedTombstone = params.guardrails.find((gr) => {
    if (gr.kind === "soft_taste") return false;
    const key = gr.statement.slice(0, 8);
    return key.length >= 3 && params.rawText.includes(key);
  });
  if (params.pulse.isRunning) {
    const subHint = params.pulse.activeSubagentCount > 0 ? `，${params.pulse.activeSubagentCount} 个子代理协同推进中` : "";
    const goalAlignmentLine = `项目「${params.displayName}」(${params.title})：正在运行中（第 ${params.pulse.stepCount} 步${subHint}）`;
    const activeSnippet = params.pulse.runningTaskSnippets[0] ?? params.pulse.activeChildActivities[0] ?? params.pulse.latestPlannerText ?? "后台任务持续推进中";
    const riskAndVerificationLine = matchedTombstone
      ? `⚠️ 过程疑似涉及红线「${matchedTombstone.statement}」；当前进度：${activeSnippet.slice(0, 90)}`
      : `当前最新动态：${activeSnippet.slice(0, 110)}`;
    const decisionPromptLine = "当前会话正在后台持续运行中，无需人工放行；可随时等待完工或追问细节。";
    return { goalAlignmentLine, riskAndVerificationLine, decisionPromptLine, requiresApproval: false };
  }
  const requiresApproval =
    Boolean(matchedTombstone) ||
    params.artifactsFound.includes("implementation_plan.md") ||
    Boolean(params.pulse.pendingAskQuestions?.length);
  const goalAlignmentLine = `项目「${params.displayName}」(${params.title})：对齐目标「${goal?.title ?? "常规推进"}」，已读取 ${params.artifactsFound.length} 份制品`;
  const testHint = /(?:pass|passed|通过)/i.test(params.rawText) ? "含测试/验证记录" : "暂未见明确测试回执";
  const riskAndVerificationLine = matchedTombstone
    ? `⚠️ 疑似触及红线「${matchedTombstone.statement}」；${testHint}`
    : `未见红线/墓碑冲突；${testHint}`;
  const decisionPromptLine = requiresApproval
    ? "回复 1 放行继续、回复 2 补充修改意见打回，或回复 3 暂缓"
    : "该轮成果已稳妥落袋，如需继续深挖可直接告诉我";
  return { goalAlignmentLine, riskAndVerificationLine, decisionPromptLine, requiresApproval };
}
export class ArtifactComprehensionPipeline {
  private readonly homeDir: string;

  constructor(private readonly opts: ArtifactComprehensionPipelineOptions) {
    this.homeDir = opts.homeDir ?? os.homedir();
  }

  async comprehendSession(input: ArtifactComprehensionInput): Promise<ArtifactComprehensionResult> {
    const callerDomain = input.callerDomain ?? "owner_private";
    const nowIso = input.nowIso ?? new Date().toISOString();
    const policy = this.opts.privacyRegistry.resolveProjectPolicy({
      projectKey: input.projectKey,
      ...(input.workspaceRoot ? { workspaceRoot: input.workspaceRoot } : {}),
      title: input.title,
    });

    if (callerDomain !== "owner_private" && policy.tier === 0) {
      return { allowed: false, reason: "tier_0_local_only", tier: policy.tier, tierEpoch: policy.tierEpoch };
    }

    const displayName =
      input.projectDisplayName?.trim() ||
      input.projectKey.replace(/^repo:[^/]+\//, "").replace(/^local:[^:]+:/, "");
    const brainDir = findBrainDir(this.homeDir, input.conversationId, input.surface);
    const collected = collectBrainArtifacts(this.homeDir, brainDir, input);

    const safeText = callerDomain !== "owner_private" && policy.tier === 1
      ? `（该项目处于脱敏摘要档位）运行状态=${collected.pulse.isRunning ? "running" : "idle"}，步数=${collected.pulse.stepCount}，检测到 ${collected.artifactsFound.length} 份本地制品`
      : collected.combinedMarkdown;

    const cleanConvToken = input.conversationId.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 48) || "session";
    const safeRef = input.projectKey.replace(/[^A-Za-z0-9._:/#@+-]/g, "_").slice(0, 120);
    const sealed = sealExternalEvent({
      workspaceDir: this.opts.sealWorkspaceDir,
      source: "antigravity",
      eventType: "session.artifacts",
      eventId: `agy-${cleanConvToken}`,
      ref: safeRef,
      title: input.title ?? input.conversationId,
      body: safeText,
      payload: {
        conversationId: input.conversationId,
        projectKey: input.projectKey,
        projectDisplayName: displayName,
        runState: collected.pulse.isRunning ? "running" : "idle",
        tier: policy.tier,
        tierEpoch: policy.tierEpoch,
        artifacts: collected.artifactsFound,
      },
      privilegedFieldMode: "strip",
    });

    const gw = this.opts.getGatewayConfig?.() ?? resolveSugentGatewayConfig(undefined, {});
    const selectedModel = selectModelForRole(gw, "steward");
    const snap = this.opts.ledger.snapshotForCaller(callerDomain);
    const activeGoals = snap.goals.filter((g) => g.status === "active");

    const synth = this.opts.comprehensionModelPort
      ? await this.opts.comprehensionModelPort({
          sealedPrompt: sealed.prompt,
          referenceFilePath: sealed.envelope.absoluteFilePath,
          artifactSummaryRaw: safeText,
          activeGoals,
          guardrails: snap.guardrails,
          model: selectedModel,
        })
      : deterministicSynthesize({
          title: input.title ?? input.conversationId.slice(0, 8),
          displayName,
          artifactsFound: collected.artifactsFound,
          rawText: safeText,
          pulse: collected.pulse,
          activeGoals,
          guardrails: snap.guardrails,
        });

    let suspendedRoundId: string | undefined;
    if (synth.requiresApproval && this.opts.suspendedStore) {
      suspendedRoundId = `rnd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
      const trigger: PersonalTrigger = {
        id: `trg-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
        sourceKind: "antigravity",
        sourceInstanceId: "agy-artifacts",
        threadKey: `antigravity:local:${input.surface ?? "app"}:${cleanConvToken}`,
        senderId: "owner",
        addressedToAgent: true,
        fromAllowedSender: true,
        text: synth.goalAlignmentLine,
        createdAt: nowIso,
        hopCount: input.hopCount ?? 0,
      };
      this.opts.suspendedStore.suspend({
        roundId: suspendedRoundId,
        sessionId: input.conversationId,
        parentTrigger: trigger,
        approval: {
          approvalId: `apr-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
          prompt: `${synth.goalAlignmentLine}\n${synth.riskAndVerificationLine}\n${synth.decisionPromptLine}`,
          riskLevel: "medium",
        },
        suspendedAt: nowIso,
      });
    }

    const redactedForTier1 = callerDomain !== "owner_private" && policy.tier === 1;
    const exposedPulse: LiveExecutionPulse = redactedForTier1
      ? {
          isRunning: collected.pulse.isRunning,
          stepCount: collected.pulse.stepCount,
          activeSubagentCount: collected.pulse.activeSubagentCount,
          runningTaskSnippets: [],
          activeChildActivities: [],
        }
      : collected.pulse;
    return {
      allowed: true,
      ok: true,
      conversationId: input.conversationId,
      projectKey: input.projectKey,
      projectDisplayName: displayName,
      runState: collected.pulse.isRunning ? "running" : "idle",
      livePulse: exposedPulse,
      selectedModel,
      envelope: sealed.envelope,
      sealedPrompt: sealed.prompt,
      artifactsFound: collected.artifactsFound,
      ...(!redactedForTier1 && collected.artifactFilePaths.length ? { artifactFilePaths: collected.artifactFilePaths } : {}),
      threeLineCard: [synth.goalAlignmentLine, synth.riskAndVerificationLine, synth.decisionPromptLine],
      requiresApproval: synth.requiresApproval,
      ...(suspendedRoundId ? { suspendedRoundId } : {}),
      artifactExcerpt: redactedForTier1 ? safeText : collected.excerpt,
    };
  }
}

export interface InspectedSessionPauseSummary {
  runState: "running" | "paused_needs_decision" | "idle_completed" | "error_blocked";
  pauseKind?: "ask_question" | "plan_approval" | "error";
  taskProgressText?: string;
  latestSummarySnippet?: string;
  pendingQuestion?: { question: string; options: string[] };
  previewScreenshots?: string[];
}

export function inspectSessionPauseAndSummary(
  homeDir: string,
  input: {
    conversationId: string;
    surface?: AntigravitySurface;
    isRunning: boolean;
    stepCount: number;
    lastUserInputStepIndex?: number;
    hasError?: boolean;
  },
): InspectedSessionPauseSummary {
  const brainDir = findBrainDir(homeDir, input.conversationId, input.surface);
  const collected = collectBrainArtifacts(homeDir, brainDir, {
    conversationId: input.conversationId,
    projectKey: "local:inspect",
    surface: input.surface,
    isRunning: input.isRunning,
    stepCount: input.stepCount,
    lastUserInputStepIndex: input.lastUserInputStepIndex,
  });
  const pulse = collected.pulse;
  const tc = pulse.taskChecklist;
  const taskProgressText = tc
    ? `已完成 ${tc.done} 项${tc.inProgress.length ? `；进行中：${tc.inProgress[0]}` : ""}${tc.todo.length ? `；待做：${tc.todo[0]}` : ""}`
    : undefined;
  let latestSummarySnippet = pulse.latestPlannerText?.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!latestSummarySnippet && brainDir && fs.existsSync(path.join(brainDir, "walkthrough.md"))) {
    try {
      latestSummarySnippet = fs.readFileSync(path.join(brainDir, "walkthrough.md"), "utf8").replace(/[#>`*_\s]+/g, " ").trim().slice(0, 200);
    } catch {
      // ignore
    }
  }
  let runState: InspectedSessionPauseSummary["runState"] = "idle_completed";
  let pauseKind: InspectedSessionPauseSummary["pauseKind"];
  let pendingQuestion: InspectedSessionPauseSummary["pendingQuestion"];
  if (input.isRunning || pulse.isRunning) {
    runState = "running";
  } else if (input.hasError || pulse.terminalStepError) {
    runState = "error_blocked";
    pauseKind = "error";
    if (pulse.terminalStepError) {
      latestSummarySnippet = pulse.terminalStepError.slice(0, 200);
    }
  } else if (pulse.pendingAskQuestions?.length) {
    runState = "paused_needs_decision";
    pauseKind = "ask_question";
    const q = pulse.pendingAskQuestions[0]!;
    pendingQuestion = { question: q.question, options: [...q.options] };
  } else if (pulse.pendingPlanApproval) {
    runState = "paused_needs_decision";
    pauseKind = "plan_approval";
    pendingQuestion = {
      question: `实施方案已就绪（${pulse.pendingPlanApproval.summarySnippet.slice(0, 80)}），是否批准继续？`,
      options: ["1. 批准开工", "2. 补充修改意见", "3. 暂缓"],
    };
  } else if (pulse.hasUnansweredPlannerTurn) {
    const plainQ = extractTrailingPlainTextQuestion(pulse.latestPlannerText);
    if (plainQ) {
      runState = "paused_needs_decision";
      pauseKind = "ask_question";
      pendingQuestion = plainQ;
    }
  }
  return {
    runState,
    ...(pauseKind ? { pauseKind } : {}),
    ...(taskProgressText ? { taskProgressText } : {}),
    ...(latestSummarySnippet ? { latestSummarySnippet } : {}),
    ...(pendingQuestion ? { pendingQuestion } : {}),
    ...(pulse.previewScreenshots?.length ? { previewScreenshots: pulse.previewScreenshots } : {}),
  };
}
