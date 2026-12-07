import crypto from "node:crypto";
import type { ApprovalCenter, QuestionItem } from "../agent/approvals.js";
import type { Delivery } from "../core/delivery.js";
import type { Store } from "../store/db.js";
import type { Attention, AttentionItem, AttentionKind } from "../tasks/attention.js";
import type { TaskService } from "../tasks/service.js";
import type { ConciergeChannelBridge } from "./concierge-channel-bridge.js";
import type { WebDialogThreadRegistry, WebDialogThreadView } from "./dialog-threads.js";
import type { MicroSheetKind, MicroSheetMintInput, MicroSheetOption } from "./micro-sheet-service.js";
import type { SugentStewardHostService } from "./steward-host-service.js";

export type DecisionCategory =
  | "approval"
  | "question"
  | "task_failed"
  | "rule"
  | "concierge"
  | "cooling"
  | "group_digest"
  | "vibe"
  | "ag_pause"
  | "autonomy"
  | "skill"
  | "mind"
  | "disambig"
  | "delivery"
  | "budget"
  | "login";

export interface DecisionOptionSpec {
  actionId: string;
  label: string;
  variant?: "primary" | "default" | "danger";
  recommended?: boolean;
  consequencePreview: string;
  reversibleWindowSec?: number;
  opensSettingsTab?: string;
  requiresText?: boolean;
}

export interface DecisionBriefItem {
  id: string;
  source: "amb" | "steward";
  category: DecisionCategory;
  severity: "warn" | "err" | "info";
  botId: string;
  botName: string;
  title: string;
  summary: string;
  createdAt: number;
  whyAndOrigin: {
    triggerSource: string;
    originChannel?: string;
    originHash?: string;
    stepsTaken: string[];
    detailText?: string;
  };
  contextAndGuardrails: {
    relatedFacts: string[];
    guardrails: string[];
  };
  recommendation: {
    recommendedActionId?: string;
    rationale: string;
  };
  options: DecisionOptionSpec[];
  allowCustomInput?: boolean;
  customInputLabel?: string;
  customInputPlaceholder?: string;
  initialCustomText?: string;
  linkedThreadId?: string;
  linkedConversationId?: string;
  metadata?: Record<string, unknown>;
  ambKind?: AttentionKind;
  taskId?: string;
  ruleId?: string;
  approvalId?: string;
  code?: string;
  questions?: QuestionItem[];
  note?: string;
}

export interface DecisionReceiptRecord {
  receiptId: string;
  decisionId: string;
  category: DecisionCategory;
  title: string;
  actionId: string;
  actionLabel: string;
  actedBy: string;
  actedAt: number;
  status: "succeeded" | "cooling" | "failed";
  resultSummary: string;
  nextStateHint?: string;
  linkedThreadId?: string;
  targetHash?: string;
}

export const DECISION_RECEIPTS_KV_NS = "decision_hub";
export const DECISION_RECEIPTS_KV_KEY = "receipts_v1";
const MAX_RECEIPTS = 50;
const RECEIPT_TTL_MS = 7 * 86_400_000;

export interface SugentDecisionHubDeps {
  store: Store;
  attention: Attention;
  approvals: ApprovalCenter;
  tasks: TaskService;
  delivery: Delivery;
  stewardService: SugentStewardHostService;
  dialogThreads: WebDialogThreadRegistry;
  conciergeBridge?: ConciergeChannelBridge;
  onChanged?: () => void;
  nowFn?: () => number;
}

const DEFAULT_BOT_ID = "default";

function clip(text: string, max = 220): string {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export class SugentDecisionHub {
  private readonly nowFn: () => number;
  private attentionCache: { at: number; items: AttentionItem[] } | null = null;
  private skillCandidatesCache: { at: number; candidates: ReturnType<SugentStewardHostService["listSkillCandidates"]>["candidates"] } | null = null;
  private readonly contextCache = new Map<string, { at: number; value: { relatedFacts: string[]; guardrails: string[] } }>();

  constructor(private readonly deps: SugentDecisionHubDeps) {
    this.nowFn = deps.nowFn ?? (() => Date.now());
  }

  invalidateCache(): void {
    this.attentionCache = null;
    this.skillCandidatesCache = null;
    this.contextCache.clear();
  }

  private primaryBot(): { id: string; name: string } {
    const first = this.deps.store.getBot(DEFAULT_BOT_ID) ?? this.deps.store.listBots()[0];
    return { id: first?.id ?? DEFAULT_BOT_ID, name: first?.name ?? "Sugent" };
  }

  private loadReceipts(): DecisionReceiptRecord[] {
    const rec = this.deps.stewardService.atlas.getKvRecord<{ receipts?: DecisionReceiptRecord[] }>(
      DECISION_RECEIPTS_KV_NS,
      DECISION_RECEIPTS_KV_KEY,
    );
    const list = Array.isArray(rec?.payload?.receipts) ? rec.payload.receipts : [];
    const cutoff = this.nowFn() - RECEIPT_TTL_MS;
    return list.filter((r) => r && typeof r.actedAt === "number" && r.actedAt >= cutoff);
  }

  private saveReceipt(receipt: DecisionReceiptRecord): void {
    const existing = this.loadReceipts().filter((r) => r.receiptId !== receipt.receiptId);
    const next = [receipt, ...existing].slice(0, MAX_RECEIPTS);
    const nowIso = new Date(this.nowFn()).toISOString();
    this.deps.stewardService.atlas.upsertKvRecord(
      DECISION_RECEIPTS_KV_NS,
      DECISION_RECEIPTS_KV_KEY,
      { receipts: next },
      nowIso,
      false,
    );
  }

  listReceipts(): DecisionReceiptRecord[] {
    return this.loadReceipts();
  }

  private recallContextAndGuardrails(
    queryText: string,
    peerName?: string,
    preloadedSnap?: ReturnType<SugentStewardHostService["ledger"]["snapshotForCaller"]>,
  ): {
    relatedFacts: string[];
    guardrails: string[];
  } {
    const now = this.nowFn();
    const cacheKey = `${clip(queryText, 80)}||${peerName ?? ""}`;
    const cached = this.contextCache.get(cacheKey);
    if (cached && now - cached.at < 60_000) {
      return cached.value;
    }

    const relatedFacts: string[] = [];
    const guardrails: string[] = [];
    const snap = preloadedSnap ?? this.deps.stewardService.ledger.snapshotForCaller("owner_private");
    const q = `${queryText} ${peerName ?? ""}`.toLowerCase();

    for (const g of snap.guardrails) {
      if (g.kind === "hard_redline" || g.kind === "tombstone") {
        const hit =
          q.includes(g.partition.toLowerCase()) ||
          g.statement
            .split(/[\s，,。：:]+/)
            .filter((t) => t.length >= 2)
            .some((t) => q.includes(t.toLowerCase()));
        if (hit || guardrails.length < 2) {
          guardrails.push(`[${g.kind === "hard_redline" ? "硬红线" : "证伪墓碑"}] ${clip(g.statement, 100)}`);
        }
      }
      if (guardrails.length >= 3) break;
    }

    if (peerName) {
      const rel = snap.relationships.find((r) => r.name.toLowerCase() === peerName.toLowerCase());
      if (rel) {
        const prefs = rel.preferences.slice(0, 2).join("、");
        const taboos = rel.taboos.slice(0, 2).join("、");
        relatedFacts.push(
          `关系信任阶梯 ${rel.trustTier}${prefs ? ` · 偏好: ${prefs}` : ""}${taboos ? ` · 忌讳: ${taboos}` : ""}`,
        );
      }
    }

    for (const c of snap.commitments) {
      if (c.status !== "open") continue;
      if (
        (peerName && c.counterpartyOrRef.toLowerCase().includes(peerName.toLowerCase())) ||
        (queryText && c.summary.slice(0, 8).length >= 2 && q.includes(c.summary.slice(0, 4).toLowerCase()))
      ) {
        relatedFacts.push(`关联承诺 (${c.direction === "waiting_for" ? "对方承诺" : "我方待办"}): ${clip(c.summary, 90)}`);
      }
      if (relatedFacts.length >= 3) break;
    }

    if (relatedFacts.length < 3 && queryText.trim()) {
      try {
        const nodes = this.deps.stewardService.atlas.searchOwnerLexicalPreview(clip(queryText, 80), 3);
        for (const node of nodes) {
          if (relatedFacts.length >= 3) break;
          relatedFacts.push(`[${node.plane}] ${node.name}：${clip(node.summary, 90)}`);
        }
      } catch {
        // Ignore cold index errors in fallback lookup
      }
    }
    const result = { relatedFacts: relatedFacts.slice(0, 3), guardrails: guardrails.slice(0, 3) };
    if (this.contextCache.size >= 256) {
      const oldestKey = this.contextCache.keys().next().value;
      if (oldestKey !== undefined) this.contextCache.delete(oldestKey);
    }
    this.contextCache.set(cacheKey, { at: now, value: result });
    return result;
  }

  private enrichAmbItem(
    item: AttentionItem,
    opts: {
      includeContext?: boolean;
      ledgerSnap?: ReturnType<SugentStewardHostService["ledger"]["snapshotForCaller"]>;
      linkedMap?: Map<string, { threadId: string; conversationId: string; title: string }>;
    } = {},
  ): DecisionBriefItem {
    const task = item.taskId ? this.deps.store.getTask(item.taskId) : undefined;
    const rule = item.ruleId ? this.deps.store.getRule(item.ruleId) : undefined;
    const appr = item.approvalId ? this.deps.store.getApproval(item.approvalId) : undefined;
    const latestRun = task ? this.deps.store.latestRun(task.id) : undefined;
    const linked = opts.linkedMap
      ? opts.linkedMap.get(item.id)
      : this.deps.dialogThreads.findThreadByDecision(item.botId || DEFAULT_BOT_ID, item.id);
    const stepsTaken: string[] = [];

    if (task) {
      if (task.brief) stepsTaken.push(`任务指令：${clip(task.brief, 110)}`);
      if (latestRun?.report?.summary) stepsTaken.push(`最新进度：${clip(latestRun.report.summary, 110)}`);
      if (latestRun?.error) stepsTaken.push(`阻塞原因：${clip(latestRun.error, 110)}`);
    } else if (rule) {
      if (rule.instruction) stepsTaken.push(`规则指令：${clip(rule.instruction, 110)}`);
      if (item.line) stepsTaken.push(clip(item.line, 110));
    } else if (appr) {
      if (appr.tool) stepsTaken.push(`触发工具：${appr.tool}`);
      if (appr.reason) stepsTaken.push(`申请理由：${clip(appr.reason, 110)}`);
    } else if (item.line) {
      stepsTaken.push(clip(item.line, 120));
    }

    const originChannel = item.channel || (task?.conversationId.split(":")[1] ?? "");
    let originHash: string | undefined;
    if (originChannel === "web" && item.conversationId?.includes(":web:")) {
      const peer = item.conversationId.split(":web:")[1] || "console";
      originHash = `/chat/${encodeURIComponent(item.botId)}/${encodeURIComponent(peer)}`;
    } else if (item.kind === "budget") {
      originHash = `/bot/${encodeURIComponent(item.botId)}/settings/budget`;
    } else if (item.kind === "login") {
      originHash = "/settings/connections";
    }

    const { relatedFacts, guardrails } =
      opts.includeContext === false
        ? { relatedFacts: [], guardrails: [] }
        : this.recallContextAndGuardrails(`${item.subject} ${item.line}`, undefined, opts.ledgerSnap);
    const categoryMap: Record<AttentionKind, DecisionCategory> = {
      approval: "approval",
      question: "question",
      failed: "task_failed",
      rule: "rule",
      delivery: "delivery",
      login: "login",
      budget: "budget",
      suggest: "rule",
    };

    const { recommendation, options } = this.buildAmbRecommendationAndOptions(item);
    return {
      id: item.id,
      source: "amb",
      category: categoryMap[item.kind],
      severity: item.severity,
      botId: item.botId,
      botName: item.botName,
      title: item.head || item.subject,
      summary: item.line || item.head,
      createdAt: item.since,
      whyAndOrigin: {
        triggerSource: task ? `后台任务 · ${task.title}` : rule ? `自动规则 · ${rule.title}` : item.subject || "对话回合",
        ...(originChannel ? { originChannel } : {}),
        ...(originHash ? { originHash } : {}),
        stepsTaken,
        ...(item.line ? { detailText: item.line } : {}),
      },
      contextAndGuardrails: { relatedFacts, guardrails },
      recommendation,
      options,
      ...(item.kind === "question" ? {
        allowCustomInput: true,
        customInputLabel: "补充或自定义回答",
        customInputPlaceholder: "输入你的具体决策或补充说明…",
      } : {}),
      ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
      ambKind: item.kind,
      ...(item.taskId ? { taskId: item.taskId } : {}),
      ...(item.ruleId ? { ruleId: item.ruleId } : {}),
      ...(item.approvalId ? { approvalId: item.approvalId } : {}),
      ...(item.code ? { code: item.code } : {}),
      ...(item.questions ? { questions: item.questions } : {}),
      ...(item.note ? { note: item.note } : {}),
    };
  }

  private buildAmbRecommendationAndOptions(item: AttentionItem): {
    recommendation: DecisionBriefItem["recommendation"];
    options: DecisionOptionSpec[];
  } {
    const options: DecisionOptionSpec[] = [];
    let recommendedActionId: string | undefined;
    let rationale = "请结合上方背景与红线做出选择；若拿不准，可先点「先聊聊」核对细节。";

    if (item.kind === "question") {
      const qs = item.questions ?? [];
      const q = qs.length === 1 ? qs[0] : undefined;
      const defaultOpt = q?.default;
      for (const [idx, opt] of (q?.options ?? []).entries()) {
        const isDef = Boolean(defaultOpt && (opt.label === defaultOpt || String(idx + 1) === defaultOpt));
        const actionId = `answer:${idx + 1}`;
        if (isDef && !recommendedActionId) recommendedActionId = actionId;
        options.push({
          actionId,
          label: opt.label,
          variant: isDef ? "primary" : "default",
          recommended: isDef,
          consequencePreview: `将「${opt.label}」作为正式回答回传给等待中的智能体继续执行`,
        });
      }
      if (!options.length) {
        options.push({
          actionId: "answer",
          label: "提交回答",
          variant: "primary",
          consequencePreview: "将你的输入作为回答提交给等待中的回合",
          requiresText: true,
        });
      }
      if (defaultOpt) rationale = `智能体已标出默认安全项「${defaultOpt}」，若无特殊要求建议直接采用。`;
    } else if (item.kind === "approval") {
      const dangerous = /\b(rm\s+-rf|sudo|curl\s+.*\|.*sh|drop\s+table)\b/i.test(item.line);
      recommendedActionId = dangerous ? "deny" : "approve";
      rationale = dangerous
        ? "检测到高危破坏性命令特征，建议先拒绝或在「先聊聊」核对影响范围。"
        : "属于当前任务常规越界授权请求，确认路径无误后可批准本次执行。";
      options.push(
        { actionId: "approve", label: "批准一次", variant: dangerous ? "default" : "primary", recommended: !dangerous, consequencePreview: "仅放行这一次工具调用，任务立即恢复运行（不会永久放开权限）" },
        { actionId: "deny", label: "拒绝", variant: dangerous ? "danger" : "default", recommended: dangerous, consequencePreview: "拦截本次调用并通知智能体改用替代方案或停止" },
      );
    } else if (item.kind === "failed") {
      const hasContinue = item.actions.includes("continue");
      const transient = /timeout|429|rate limit|econnreset|502|503|504/i.test(item.line);
      if (hasContinue) {
        recommendedActionId = "continue";
        rationale = "任务因达到预算上限暂停，未报错；若需完整交付建议追加预算继续。";
        options.push(
          { actionId: "continue", label: "追加预算继续", variant: "primary", recommended: true, consequencePreview: "追加 $1 预算并在原会话无缝续跑" },
          { actionId: "stop", label: "停止任务", variant: "danger", consequencePreview: "终止任务并保留当前已产出文件" },
        );
      } else {
        recommendedActionId = transient ? "retry" : undefined;
        rationale = transient ? "报错呈瞬时网络/限流特征，建议直接重试一次。" : "失败原因可能涉及路径、配置或权限问题，建议先点「先聊聊」排查后再重试。";
        options.push(
          { actionId: "retry", label: "重试任务", variant: transient ? "primary" : "default", recommended: transient, consequencePreview: "保留工作目录上下文重新入队执行一次" },
          { actionId: "stop", label: "停止归档", variant: "danger", consequencePreview: "标记任务停止，不再重跑或提醒" },
        );
      }
    } else if (item.kind === "rule") {
      if (item.actions.includes("continue")) {
        recommendedActionId = "continue";
        rationale = "规则本月预算已耗尽，追加月度额度后恢复定时巡检。";
        options.push({ actionId: "continue", label: "追加预算继续", variant: "primary", recommended: true, consequencePreview: "增加 $3 本月规则预算并恢复自动调度" });
      } else {
        recommendedActionId = "retry";
        rationale = "建议先检查失败原因或手动试跑一次以确认规则恢复健康。";
        options.push({ actionId: "retry", label: "立即重试", variant: "primary", recommended: true, consequencePreview: "立即触发一次规则运行以验证是否恢复" });
      }
    } else if (item.kind === "suggest") {
      recommendedActionId = "act";
      rationale = "该规则在观察期已连续 3 次表现稳定，建议转正为自动执行以节省看护时间。";
      options.push(
        { actionId: "act", label: "转为自动执行", variant: "primary", recommended: true, consequencePreview: "正式升格为 act 模式，后续按计划自动执行并汇报结果" },
        { actionId: "dismiss", label: "继续观察", consequencePreview: "保持只读观察模式，本版本不再重复提示" },
      );
    } else if (item.kind === "delivery") {
      if (item.actions.includes("retry")) {
        recommendedActionId = "retry";
        rationale = "外部渠道窗口恢复后重试投递即可送达结果。";
        options.push({ actionId: "retry", label: "重试发送", variant: "primary", recommended: true, consequencePreview: "立即将滞留消息重新加入渠道出站队列" });
      }
      if (item.actions.includes("dismiss")) {
        options.push({ actionId: "dismiss", label: "不再提示", consequencePreview: "忽略此未送达提醒（历史记录仍可在会话内查看）" });
      }
    } else if (item.kind === "budget") {
      rationale = "当前机器人预算已保留给聊天对话，后台任务已暂停；需在机器人设置中调高预算。";
      options.push({ actionId: "open", label: "前往调整预算", variant: "primary", opensSettingsTab: "budget", consequencePreview: "打开机器人预算设置页调整可用额度" });
    } else if (item.kind === "login") {
      rationale = "微信 iLink 会话已过期，重新扫码后即可恢复消息收发。";
      options.push({ actionId: "relogin", label: "重新扫码登录", variant: "primary", opensSettingsTab: "connections", consequencePreview: "打开连接设置页重新扫码授权微信通道" });
    }

    return {
      recommendation: { ...(recommendedActionId ? { recommendedActionId } : {}), rationale },
      options,
    };
  }

  buildStewardDecisions(
    opts: {
      includeContext?: boolean;
      ledgerSnap?: ReturnType<SugentStewardHostService["ledger"]["snapshotForCaller"]>;
    } = {},
  ): DecisionBriefItem[] {
    const bot = this.primaryBot();
    const out: DecisionBriefItem[] = [];
    const includeContext = opts.includeContext !== false;
    const now = this.nowFn();
    const linkedMap = this.deps.dialogThreads.mapActiveThreadsByDecision(bot.id);
    const ledgerSnap = includeContext
      ? (opts.ledgerSnap ?? this.deps.stewardService.ledger.snapshotForCaller("owner_private"))
      : undefined;
    const getCtx = (queryText: string, peerName?: string) =>
      includeContext
        ? this.recallContextAndGuardrails(queryText, peerName, ledgerSnap)
        : { relatedFacts: [], guardrails: [] };
    const conciergeWb = this.deps.conciergeBridge?.getWorkbench(now);
    const envoyHealth = this.deps.stewardService.getWeChatEnvoyHealthSnapshot();
    if (envoyHealth.state === "auth_required" || envoyHealth.state === "unreachable") {
      const id = "steward:wechat-envoy:login";
      const linked = linkedMap.get(id);
      const isAuth = envoyHealth.state === "auth_required";
      const reasonText = envoyHealth.reason || "云端微信小号会话已断开";
      out.push({
        id,
        source: "steward",
        category: "login",
        severity: "err",
        botId: bot.id,
        botName: bot.name,
        title: isAuth ? "微信小号（Envoy）登录已过期，需重新确认" : "微信小号（Envoy）边车连接中断",
        summary: `${reasonText} · 快捷命令：${envoyHealth.recoveryCommand}`,
        createdAt: (envoyHealth.disconnectedSinceIso && Date.parse(envoyHealth.disconnectedSinceIso)) || this.nowFn(),
        whyAndOrigin: {
          triggerSource: "微信 Envoy 边车活体巡检",
          originChannel: "wechat_envoy",
          originHash: "/steward",
          stepsTaken: [
            `当前状态：${envoyHealth.state}${envoyHealth.serviceCode !== undefined ? ` (code ${envoyHealth.serviceCode})` : ""}`,
            `自动重连尝试：${envoyHealth.autoReconnectAttempts} 次`,
            `终端一键重登：${envoyHealth.recoveryCommand}`,
          ],
          detailText: reasonText,
        },
        contextAndGuardrails: getCtx(`微信小号 掉线 Envoy ${reasonText}`),
        recommendation: {
          recommendedActionId: "reconnect_saved",
          rationale: "优先尝试已保存设备信任免扫码重连（备用机直接点确认）；若会话需重扫，可在管家总览打开二维码或执行终端命令。",
        },
        options: [
          {
            actionId: "reconnect_saved",
            label: "尝试免扫码重连",
            variant: "primary",
            recommended: true,
            consequencePreview: "调用边车保存的设备信任尝试恢复连接，若备用机弹出确认点一下即可",
          },
          {
            actionId: "open_relogin_qr",
            label: "打开扫码重登",
            consequencePreview: "拉取最新微信登录二维码并跳转管家总览扫码（同时展示可复制的一行终端命令）",
          },
        ],
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { incidentId: envoyHealth.incidentId, recoveryCommand: envoyHealth.recoveryCommand },
      });
    }

    for (const d of conciergeWb?.pendingDispatches ?? []) {
      const id = `steward:cooling:${d.dispatchId}`;
      const linked = linkedMap.get(id);
      const sec = Math.max(1, Math.ceil((d.remainingMs || 0) / 1000));
      out.push({
        id,
        source: "steward",
        category: "cooling",
        severity: "warn",
        botId: bot.id,
        botName: bot.name,
        title: `外发冷静倒计时 · 即将发给「${d.peerDisplayName}」（剩 ${sec} 秒）`,
        summary: clip(d.finalBody, 220),
        createdAt: d.scheduledAtMs || this.nowFn(),
        whyAndOrigin: {
          triggerSource: `外事耳麦冷静期 · ${d.channel}`,
          originChannel: d.channel,
          stepsTaken: [`你已拍板选定回复版本（${d.resolutionTag}）`, `当前处于 15 秒防社死反悔窗（剩 ${sec}s）`],
          detailText: d.finalBody,
        },
        contextAndGuardrails: getCtx(d.finalBody, d.peerDisplayName),
        recommendation: {
          rationale: "若内容与措辞核对无误无需操作，倒计时结束将自动发出；发现不妥可立即撤回。",
        },
        options: [
          { actionId: "undo", label: "立即撤回发送", variant: "danger", consequencePreview: "在消息发出前拦截外发并作废本次投递" },
        ],
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { dispatchId: d.dispatchId, channel: d.channel, remainingMs: d.remainingMs },
      });
    }

    for (const c of conciergeWb?.cards ?? []) {
      const id = `steward:concierge:${c.cardId}`;
      const linked = linkedMap.get(id);
      const ctx = getCtx(`${c.summary} ${c.briefDigest}`, c.peerDisplayName);
      const guardrails = [...c.matchedRedLines.map((r) => `[命中红线] ${r}`), ...ctx.guardrails].slice(0, 3);
      const stepsTaken = [
        `来信摘要：${clip(c.summary, 140)}`,
        ...(c.chatType === "group" ? ["群聊默认锁定静默，禁止自动外发"] : [`稳健方案 A：${clip(c.draftA.body, 110)}`, `积极方案 B：${clip(c.draftB.body, 110)}`]),
      ];
      const options: DecisionOptionSpec[] = c.chatType === "group"
        ? [{ actionId: "ignore", label: "已知悉并忽略", variant: "default", consequencePreview: "标记已读并归档此群聊提醒，不向群内发送任何消息" }]
        : [
            { actionId: "send_a", label: "按稳健 A 发送", variant: "primary", recommended: true, reversibleWindowSec: 15, consequencePreview: `进入 15 秒冷静倒计时后经 ${c.channel} 发给「${c.peerDisplayName}」` },
            { actionId: "send_b", label: "按积极 B 发送", variant: "default", reversibleWindowSec: 15, consequencePreview: `进入 15 秒冷静倒计时后经 ${c.channel} 发给「${c.peerDisplayName}」` },
            ...(c.pendingCustomEdit ? [{ actionId: "confirm_edit", label: "二次确认改稿发送", variant: "danger" as const, reversibleWindowSec: 15, consequencePreview: `立即确认自定义改稿「${clip(c.pendingCustomEdit.body, 40)}」并进入 15 秒冷静期` }] : []),
            { actionId: "ignore", label: "暂不回复", variant: "default", consequencePreview: "关闭请示卡，不回复对端" },
          ];
      out.push({
        id,
        source: "steward",
        category: "concierge",
        severity: c.riskLevel === "red_line" ? "err" : "warn",
        botId: bot.id,
        botName: bot.name,
        title: `外事来信请示 · ${c.peerDisplayName}`,
        summary: clip(c.summary, 200),
        createdAt: c.createdAtMs || this.nowFn(),
        whyAndOrigin: { triggerSource: `外事耳麦 · ${c.channel === "feishu" ? "飞书" : "微信"}`, originChannel: c.channel, stepsTaken, detailText: c.briefDigest || c.summary },
        contextAndGuardrails: { relatedFacts: ctx.relatedFacts, guardrails },
        recommendation: {
          ...(c.chatType !== "group" ? { recommendedActionId: "send_a" } : {}),
          rationale: c.riskLevel === "red_line" ? "检测到触及历史红线或敏感议价，强烈建议先点「先聊聊」核对底价与条款后再外发。" : "推荐优先采用稳健方案 A 保持谈判留白，发出前仍有 15 秒反悔窗。",
        },
        options,
        ...(c.chatType !== "group" ? { allowCustomInput: true, customInputLabel: "自定义改稿发送", customInputPlaceholder: "修改回复话术，提交后需二次确认…", initialCustomText: c.draftA.body } : {}),
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { cardId: c.cardId, channel: c.channel, confirmHashA: c.draftA.confirmHash, confirmHashB: c.draftB.confirmHash, confirmHashEdit: c.pendingCustomEdit?.confirmHash },
      });
    }

    for (const d of this.deps.stewardService.groupScribe.listDigests({ status: "pending_approval" })) {
      const id = `steward:group-digest:${d.digestId}`;
      const linked = linkedMap.get(id);
      const summaryLines = Array.isArray(d.threeLineSummary) ? d.threeLineSummary : [String(d.threeLineSummary || "")];
      out.push({
        id,
        source: "steward",
        category: "group_digest",
        severity: "info",
        botId: bot.id,
        botName: bot.name,
        title: `项目群纪要待入账 · ${d.groupName}`,
        summary: clip(summaryLines.join(" / "), 200),
        createdAt: Date.parse(d.createdAtIso || "") || this.nowFn(),
        whyAndOrigin: {
          triggerSource: `群聊静默纪要员 · ${d.groupName}`,
          originChannel: "wechat_envoy",
          stepsTaken: summaryLines.map((l) => clip(l, 120)),
        },
        contextAndGuardrails: getCtx(`${d.groupName} ${summaryLines.join(" ")}`),
        recommendation: {
          recommendedActionId: "approve",
          rationale: "提炼的承诺与干系人偏好已过隐私隔离筛选，建议入账五维账本以便后续自动提醒。",
        },
        options: [
          { actionId: "approve", label: "确认写入账本", variant: "primary", recommended: true, consequencePreview: "将提炼的待办承诺与干系人偏好写入五维生命账本" },
          { actionId: "dismiss", label: "忽略丢弃", consequencePreview: "丢弃本条群聊纪要，不写入任何待办或偏好" },
        ],
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { digestId: d.digestId },
      });
    }

    const syStatus = this.deps.stewardService.directorSynergy.getStatusSnapshot();
    for (const p of syStatus.pendingPauses ?? []) {
      const id = `steward:ag-pause:${p.pauseId}`;
      const linked = linkedMap.get(id);
      const rawOpts = p.options.length > 0 ? p.options : ["1", "2", "3"];
      const options: DecisionOptionSpec[] = rawOpts.map((label, idx) => {
        const isRec = p.suggestedOption ? label === p.suggestedOption : idx === 0;
        return {
          actionId: `opt_${idx + 1}`,
          label,
          variant: isRec ? "primary" : "default",
          recommended: isRec,
          consequencePreview: `将「${clip(label, 40)}」传回项目「${p.projectDisplayName}」会话继续施工`,
        };
      });
      out.push({
        id,
        source: "steward",
        category: "ag_pause",
        severity: "warn",
        botId: bot.id,
        botName: bot.name,
        title: `研发停顿待拍板 · ${p.projectDisplayName}`,
        summary: clip(p.question || p.threeLineAskCard.join(" / "), 200),
        createdAt: Date.parse(p.createdAtIso || "") || this.nowFn(),
        whyAndOrigin: {
          triggerSource: `Antigravity 研发协同 · ${p.projectDisplayName}`,
          stepsTaken: p.threeLineAskCard.filter(Boolean).map((l) => clip(l, 120)),
          detailText: p.question,
        },
        contextAndGuardrails: getCtx(`${p.projectDisplayName} ${p.question}`),
        recommendation: {
          ...(options.find((o) => o.recommended)?.actionId ? { recommendedActionId: options.find((o) => o.recommended)!.actionId } : {}),
          rationale: p.suggestedOption ? `按过往认知与项目脉络，建议优先选「${p.suggestedOption}」。` : "请拍板后由 Sugent 自动传话并恢复施工。",
        },
        options,
        allowCustomInput: true,
        customInputLabel: "自定义传话回复",
        customInputPlaceholder: "输入具体修改指令或补充要求传回会话…",
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { pauseId: p.pauseId, conversationId: p.conversationId, projectKey: p.projectKey, rawOptions: rawOpts },
      });
    }

    const aiSnap = this.deps.stewardService.autonomousLoop.getStatusSnapshot(new Date(this.nowFn()).toISOString());
    for (const esc of aiSnap.pendingEscalations ?? []) {
      const id = `steward:autonomy:${esc.gateId}`;
      const linked = linkedMap.get(id);
      const opts = Array.isArray(esc.options) ? esc.options : ["同意推进", "产只读草案", "暂缓"];
      const options: DecisionOptionSpec[] = opts.map((label, idx) => ({
        actionId: `opt_${idx + 1}`,
        label: clip(label, 48),
        variant: idx === 0 ? "primary" : idx === 2 ? "danger" : "default",
        recommended: idx === 0,
        consequencePreview: idx === 0
          ? "授权按该方案推进（编码任务仅在隔离分支运行，不触碰 main）"
          : idx === 1
            ? "仅产出只读方案与 AC 清单，不改动任何代码"
            : "暂缓或置入 7 天冷却期，减少打扰",
      }));
      out.push({
        id,
        source: "steward",
        category: "autonomy",
        severity: "warn",
        botId: bot.id,
        botName: bot.name,
        title: `自驱请缨待拍板 · ${esc.taskTitle}`,
        summary: clip(esc.question || esc.renderedWeChatCard, 200),
        createdAt: Date.parse(esc.createdAtIso || "") || this.nowFn(),
        whyAndOrigin: {
          triggerSource: `三速内生自驱 · ${esc.projectDisplayName || esc.taskTitle}`,
          stepsTaken: String(esc.renderedWeChatCard || esc.question || "").split("\n").filter(Boolean).slice(0, 3),
          detailText: esc.renderedWeChatCard || esc.question,
        },
        contextAndGuardrails: getCtx(`${esc.taskTitle} ${esc.question}`),
        recommendation: {
          recommendedActionId: "opt_1",
          rationale: "已齐备基础上下文；拍板后将记录你的偏好并自动执行。",
        },
        options,
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { gateId: esc.gateId, optionActions: esc.optionActions },
      });
    }

    for (const r of syStatus.pendingCompletionReviews ?? []) {
      const id = `steward:ag-completion:${r.reviewId}`;
      const linked = linkedMap.get(id);
      const todoHint = r.extractedHumanTodos.length
        ? [`待入账真人事项：${clip(r.extractedHumanTodos.join("；"), 120)}`]
        : [];
      out.push({
        id,
        source: "steward",
        category: "ag_pause",
        severity: "warn",
        botId: bot.id,
        botName: bot.name,
        title: `完工交卷待验收 · ${r.projectDisplayName}`,
        summary: clip(r.summaryLine || r.threeLineReviewCard.join(" / "), 200),
        createdAt: Date.parse(r.createdAtIso || "") || this.nowFn(),
        whyAndOrigin: {
          triggerSource: `Antigravity 完工验收 · ${r.projectDisplayName}`,
          stepsTaken: [...r.threeLineReviewCard.filter(Boolean).map((l) => clip(l, 120)), ...todoHint],
          detailText: r.gitSyncLine ? `Git: ${r.gitSyncLine}${r.summaryLine ? ` · ${r.summaryLine}` : ""}` : r.summaryLine,
        },
        contextAndGuardrails: getCtx(`${r.projectDisplayName} ${r.title} ${r.summaryLine}`),
        recommendation: { recommendedActionId: "approve", rationale: "离席/远端任务已完成本轮交卷，确认后将置 STATUS.md 为 confirmed 并将真人待办入账。" },
        options: [
          { actionId: "approve", label: "确认交卷并签批 STATUS.md", variant: "primary", recommended: true, consequencePreview: "将对应仓库 STATUS.md 置为 confirmed，并将 [我] 真人待办记入五维账本与 /ops" },
          { actionId: "rework", label: "打回原会话继续改", variant: "danger", consequencePreview: "将修改意见发回原 Antigravity 会话继续调整" },
        ],
        allowCustomInput: true,
        customInputLabel: "验收修改意见",
        customInputPlaceholder: "若需打回修改，在此填写具体返工指令…",
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { reviewId: r.reviewId, projectKey: r.projectKey, conversationId: r.conversationId },
      });
    }

    if (!this.skillCandidatesCache || now - this.skillCandidatesCache.at >= 5_000) {
      this.skillCandidatesCache = {
        at: now,
        candidates: this.deps.stewardService.listSkillCandidates(3).candidates ?? [],
      };
    }
    for (const sc of this.skillCandidatesCache.candidates) {
      const id = `steward:skill:${sc.nodeId}`;
      const linked = linkedMap.get(id);
      out.push({
        id,
        source: "steward",
        category: "skill",
        severity: "info",
        botId: bot.id,
        botName: bot.name,
        title: `技能结晶待转正 · ${sc.name}`,
        summary: clip(sc.summary, 200),
        createdAt: Date.parse(sc.updatedAt || "") || this.nowFn(),
        whyAndOrigin: {
          triggerSource: `技能沙盒观察（已复用 ${sc.reinforcements} 次）`,
          stepsTaken: [`工作流摘要：${clip(sc.summary, 140)}`, `已达 3 次稳定验证门限`],
        },
        contextAndGuardrails: getCtx(`${sc.name} ${sc.summary}`),
        recommendation: { recommendedActionId: "approve", rationale: "该流程已跨会话稳定复用，转正后将在同类任务中自动激活。" },
        options: [
          { actionId: "approve", label: "批准转正技能", variant: "primary", recommended: true, consequencePreview: "生成 SKILL.md 挂载进工作区技能目录（Prompt Cache 受控）" },
          { actionId: "reject", label: "暂不转正", consequencePreview: "拒绝结晶并移出待审候选池" },
        ],
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { nodeId: sc.nodeId },
      });
    }

    const gardenerState = this.deps.stewardService.gardenerStore.getState();
    const gardenerFallbackTs = Date.parse(gardenerState.lastRunAtIso || gardenerState.updatedAtIso || "") || 0;
    for (const card of gardenerState.pendingDisambiguationCards ?? []) {
      const id = `steward:disambig:${card.cardId}`;
      const linked = linkedMap.get(id);
      const createdAt = (card.createdAt ? Date.parse(card.createdAt) : 0) || gardenerFallbackTs;
      out.push({
        id,
        source: "steward",
        category: "disambig",
        severity: "warn",
        botId: bot.id,
        botName: bot.name,
        title: `互斥记忆待消歧 · ${card.topicKey}`,
        summary: clip(card.question, 200),
        createdAt,
        whyAndOrigin: {
          triggerSource: `睡眠记忆园丁 · ${card.plane}`,
          stepsTaken: [`记忆 A：${clip(card.nodeA.summary, 90)}`, `记忆 B：${clip(card.nodeB.summary, 90)}`],
          detailText: card.conflictReason,
        },
        contextAndGuardrails: getCtx(`${card.topicKey} ${card.nodeA.summary} ${card.nodeB.summary}`),
        recommendation: { recommendedActionId: "keep_b", rationale: `「${clip(card.nodeB.summary, 32)}」时间较新，通常代表最新状态；可按实际情况二选一。` },
        options: [
          { actionId: "keep_a", label: "保留前者 A", consequencePreview: `保留「${clip(card.nodeA.name, 24)}」并将 B 标记为已更替` },
          { actionId: "keep_b", label: "保留后者 B", variant: "primary", recommended: true, consequencePreview: `保留「${clip(card.nodeB.name, 24)}」并将 A 标记为已更替` },
          { actionId: "dismiss", label: "暂存保留", consequencePreview: "移除消歧卡片，两条记录均暂不归档" },
        ],
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { cardId: card.cardId, nodeAId: card.nodeA.id, nodeBId: card.nodeB.id },
      });
    }

    const sandboxMind = this.deps.stewardService.mindLoop
      .getMindJournalSnapshot(12)
      .entries.filter((e) => e.status === "sandbox")
      .slice(0, 5);
    for (const entry of sandboxMind) {
      const id = `steward:mind:${entry.id}`;
      const linked = linkedMap.get(id);
      out.push({
        id,
        source: "steward",
        category: "mind",
        severity: "info",
        botId: bot.id,
        botName: bot.name,
        title: `心智假说待校准 · ${entry.topicKey}`,
        summary: clip(entry.hypothesis, 200),
        createdAt: Date.parse(entry.updatedAt || entry.createdAt || "") || this.nowFn(),
        whyAndOrigin: {
          triggerSource: `硅基心智消化环 · ${entry.surface}`,
          stepsTaken: [
            `推演依据：${clip(entry.rationale || entry.hypothesis, 120)}`,
            ...(entry.evidenceNotes.slice(0, 2).map((n) => `观察样本：${clip(n, 100)}`)),
          ],
          detailText: entry.hypothesis,
        },
        contextAndGuardrails: getCtx(`${entry.topicKey} ${entry.hypothesis}`),
        recommendation: { recommendedActionId: "confirmed", rationale: `当前置信度 ${Math.round(entry.confidence * 100)}%，确认后将结晶为你的显式工作准则。` },
        options: [
          { actionId: "confirmed", label: "确认有效", variant: "primary", recommended: true, consequencePreview: "升格为 crystallized 准则并写入日常提醒上下文" },
          { actionId: "falsified", label: "证伪纠偏", variant: "danger", consequencePreview: "标记为 falsified 并立碑，防止后续再次按错误习惯行事" },
        ],
        ...(linked ? { linkedThreadId: linked.threadId, linkedConversationId: linked.conversationId } : {}),
        metadata: { mindEntryId: entry.id },
      });
    }

    return out;
  }

  toAttentionItems(): AttentionItem[] {
    const now = this.nowFn();
    if (this.attentionCache && now - this.attentionCache.at < 2_000) {
      return this.attentionCache.items;
    }
    const items: AttentionItem[] = this.buildStewardDecisions({ includeContext: false }).map((d) => {
      const kind: AttentionKind =
        d.category === "mind" || d.category === "skill"
          ? "suggest"
          : d.category === "ag_pause" || d.category === "autonomy"
            ? "question"
            : d.category === "login"
              ? "login"
              : "approval";
      return {
        id: d.id,
        kind,
        botId: d.botId,
        botName: d.botName,
        subject: d.title,
        status: d.category,
        head: d.title,
        line: d.summary,
        since: d.createdAt,
        severity: d.severity === "err" ? ("err" as const) : ("warn" as const),
        actions: ["approve", "deny", "answer", "act", "dismiss"],
        ...(d.linkedConversationId ? { conversationId: d.linkedConversationId } : {}),
        ...(d.whyAndOrigin.originChannel ? { channel: d.whyAndOrigin.originChannel } : {}),
      };
    });
    this.attentionCache = { at: now, items };
    return items;
  }

  private sortDecisionItems(items: DecisionBriefItem[]): DecisionBriefItem[] {
    const priority: Record<DecisionCategory, number> = {
      cooling: 0,
      concierge: 1,
      approval: 1,
      question: 1,
      ag_pause: 2,
      vibe: 2,
      autonomy: 2,
      task_failed: 3,
      rule: 3,
      delivery: 4,
      group_digest: 4,
      disambig: 4,
      budget: 5,
      login: 5,
      skill: 6,
      mind: 7,
    };
    return items.sort((a, b) => priority[a.category] - priority[b.category] || a.createdAt - b.createdAt);
  }

  private listDecisionsLight(): DecisionBriefItem[] {
    const bot = this.primaryBot();
    const linkedMap = this.deps.dialogThreads.mapActiveThreadsByDecision(bot.id);
    const ambItems = this.deps.attention
      .list()
      .filter((x) => !x.id.startsWith("steward:"))
      .map((x) => this.enrichAmbItem(x, { includeContext: false, linkedMap }));
    const stewardItems = this.buildStewardDecisions({ includeContext: false });
    return this.sortDecisionItems([...ambItems, ...stewardItems]);
  }

  getDecisionById(decisionId: string): DecisionBriefItem | undefined {
    const cleanId = String(decisionId ?? "").trim();
    if (!cleanId) return undefined;
    const light = this.listDecisionsLight();
    const hit =
      light.find((x) => x.id === cleanId) ??
      (!cleanId.startsWith("steward:") ? light.find((x) => x.id === `steward:autonomy:${cleanId}`) : undefined);
    if (!hit) return undefined;
    const ctx = this.recallContextAndGuardrails(`${hit.title} ${hit.summary}`);
    return {
      ...hit,
      contextAndGuardrails: {
        relatedFacts: hit.contextAndGuardrails.relatedFacts.length ? hit.contextAndGuardrails.relatedFacts : ctx.relatedFacts,
        guardrails: hit.contextAndGuardrails.guardrails.length ? hit.contextAndGuardrails.guardrails : ctx.guardrails,
      },
    };
  }

  resolveLinkedDecisionStatus(decisionId: string, fallbackTitle?: string): Record<string, unknown> {
    const active = this.getDecisionById(decisionId);
    if (active) return { status: "pending", item: active };
    const receipt = this.loadReceipts().find((r) => r.decisionId === decisionId);
    return receipt ? { status: "resolved", receipt } : { status: "resolved", title: fallbackTitle || decisionId };
  }

  listDecisions(): { items: DecisionBriefItem[]; receipts: DecisionReceiptRecord[] } {
    const bot = this.primaryBot();
    const linkedMap = this.deps.dialogThreads.mapActiveThreadsByDecision(bot.id);
    const ledgerSnap = this.deps.stewardService.ledger.snapshotForCaller("owner_private");
    const ambItems = this.deps.attention
      .list()
      .filter((x) => !x.id.startsWith("steward:"))
      .map((x) => this.enrichAmbItem(x, { includeContext: true, ledgerSnap, linkedMap }));
    const stewardItems = this.buildStewardDecisions({ includeContext: true, ledgerSnap });
    return { items: this.sortDecisionItems([...ambItems, ...stewardItems]), receipts: this.loadReceipts() };
  }

  async act(
    decisionId: string,
    input: { actionId: string; text?: string; answers?: unknown[]; by?: string },
  ): Promise<{
    ok: boolean;
    error?: string;
    receipt?: DecisionReceiptRecord;
    items: DecisionBriefItem[];
    receipts: DecisionReceiptRecord[];
  }> {
    const cleanId = String(decisionId ?? "").trim();
    const actionId = String(input.actionId ?? "").trim();
    const by = String(input.by || "web").trim() || "web";
    const item = this.getDecisionById(cleanId);
    if (!item) {
      return { ok: false, error: "DECISION_NOT_FOUND", ...this.listDecisions() };
    }

    const opt = item.options.find((o) => o.actionId === actionId);
    const actionLabel = opt?.label || actionId;
    let ok = false;
    let status: DecisionReceiptRecord["status"] = "succeeded";
    let resultSummary = "";
    let nextStateHint = "";
    let targetHash = item.whyAndOrigin.originHash;

    try {
      if (item.source === "amb") {
        const res = await this.executeAmbAction(item, actionId, input, by);
        ok = res.ok;
        resultSummary = res.resultSummary;
        nextStateHint = res.nextStateHint ?? "";
      } else {
        const res = await this.executeStewardAction(item, actionId, input);
        ok = res.ok;
        status = res.status ?? (ok ? "succeeded" : "failed");
        resultSummary = res.resultSummary;
        nextStateHint = res.nextStateHint ?? "";
      }
    } catch (e) {
      ok = false;
      status = "failed";
      resultSummary = e instanceof Error ? e.message : String(e);
    }

    const receipt: DecisionReceiptRecord = {
      receiptId: `rcpt_${this.nowFn().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
      decisionId: item.id,
      category: item.category,
      title: item.title,
      actionId,
      actionLabel,
      actedBy: by,
      actedAt: this.nowFn(),
      status: ok ? status : "failed",
      resultSummary: resultSummary || (ok ? `已执行「${actionLabel}」` : `执行「${actionLabel}」失败`),
      ...(nextStateHint ? { nextStateHint } : {}),
      ...(item.linkedThreadId ? { linkedThreadId: item.linkedThreadId } : {}),
      ...(targetHash ? { targetHash } : {}),
    };

    if (ok) {
      this.saveReceipt(receipt);
      if (item.linkedConversationId) {
        try {
          this.deps.store.addMessage(
            item.linkedConversationId,
            "assistant",
            `✓ **决策已执行（${actionLabel}）**\n${receipt.resultSummary}${nextStateHint ? `\n下一步：${nextStateHint}` : ""}`,
          );
        } catch {
          /* Ignore if linked conversation missing */
        }
      }
      this.invalidateCache();
      this.deps.attention.kick();
      this.deps.onChanged?.();
    }

    const after = this.listDecisions();
    return { ok, ...(!ok ? { error: receipt.resultSummary } : {}), receipt, ...after };
  }

  private async executeAmbAction(
    item: DecisionBriefItem,
    actionId: string,
    input: { text?: string; answers?: unknown[] },
    by: string,
  ): Promise<{ ok: boolean; resultSummary: string; nextStateHint?: string }> {
    if ((actionId === "approve" || actionId === "deny") && item.approvalId) {
      const allow = actionId === "approve";
      const ok = this.deps.approvals.decide(item.approvalId, allow, by);
      return {
        ok,
        resultSummary: ok ? (allow ? "已批准本次工具执行，原回合已唤醒。" : "已拒绝本次工具请求。") : "审批单不存在或已过期。",
        nextStateHint: allow ? "任务/对话已恢复推进" : "等待智能体调整方案",
      };
    }
    if ((actionId === "answer" || actionId.startsWith("answer:") || actionId === "custom") && item.approvalId) {
      let ok = false;
      const customText = String(input.text ?? "").trim();
      if (Array.isArray(input.answers)) {
        ok = this.deps.approvals.answer(
          item.approvalId,
          {
            answers: input.answers.map((a: any) => ({
              id: String(a.id),
              selected: (a.selected ?? []).map(String),
              ...(a.custom ? { custom: String(a.custom) } : {}),
            })),
          },
          by,
        );
      } else {
        const answerStr = actionId.startsWith("answer:") ? actionId.slice(7) : customText;
        ok = Boolean(answerStr) && this.deps.approvals.answerText(item.approvalId, answerStr, by);
      }
      return {
        ok,
        resultSummary: ok ? "已将你的回答提交给等待中的回合。" : "提问已结束或回答内容为空。",
        nextStateHint: "智能体正在基于你的决策继续执行",
      };
    }
    if (item.ambKind === "delivery" && (actionId === "retry" || actionId === "dismiss")) {
      const ok = this.deps.delivery.act(item.id, actionId);
      return {
        ok,
        resultSummary: ok ? (actionId === "retry" ? "已重新加入渠道出站队列。" : "已确认不再提示该投递告警。") : "出站记录已变更。",
      };
    }
    if (item.ambKind === "suggest" && item.ruleId) {
      const ok = actionId === "act"
        ? !this.deps.tasks.updateRule(item.ruleId, { mode: "act" }).error
        : this.deps.tasks.keepObserving(item.ruleId);
      return {
        ok,
        resultSummary: ok ? (actionId === "act" ? "规则已正式升格为自动执行（act）。" : "规则保持观察模式。") : "规则状态更新失败。",
      };
    }
    if (item.ambKind === "rule" && item.ruleId) {
      const ok = actionId === "continue"
        ? !this.deps.tasks.addRuleBudget(item.ruleId).error
        : !this.deps.tasks.resumeRule(item.ruleId).error;
      return {
        ok,
        resultSummary: ok ? (actionId === "continue" ? "已追加规则本月预算并恢复调度。" : "已触发规则重试运行。") : "规则恢复失败。",
      };
    }
    if (item.taskId) {
      if (actionId === "continue") {
        const r = await this.deps.tasks.addBudget(item.taskId, undefined, by);
        return { ok: !r.error, resultSummary: r.error || "已追加 $1 任务预算并继续执行。", nextStateHint: "任务正在原会话续跑" };
      }
      if (actionId === "retry") {
        const r = await this.deps.tasks.retry(item.taskId);
        return { ok: !r.error, resultSummary: r.error || "任务已重新入队重试。", nextStateHint: "可在任务详情跟踪实时步骤" };
      }
      if (actionId === "stop") {
        const ok = await this.deps.tasks.stopTask(item.taskId, by);
        return { ok, resultSummary: ok ? "任务已停止归档。" : "任务停止失败或已结束。" };
      }
    }
    return { ok: false, resultSummary: `不支持的操作：${actionId}` };
  }

  private async executeStewardAction(
    item: DecisionBriefItem,
    actionId: string,
    input: { text?: string },
  ): Promise<{ ok: boolean; status?: DecisionReceiptRecord["status"]; resultSummary: string; nextStateHint?: string }> {
    const meta = (item.metadata ?? {}) as Record<string, any>;
    const customText = String(input.text ?? "").trim();

    if (item.category === "cooling") {
      if ((actionId === "undo" || actionId === "deny") && this.deps.conciergeBridge) {
        const res = await this.deps.conciergeBridge.executeOwnerCommand(`/undo ${meta.dispatchId}`, meta.channel);
        const ok = res.status === "canceled_in_cooling_window";
        return { ok, resultSummary: ok ? "已在冷静倒计时内撤回外发。" : res.reason || "冷静窗口已过或派发不存在。" };
      }
      return { ok: false, resultSummary: `不支持冷静卡操作：${actionId}` };
    }

    if (item.category === "concierge" && this.deps.conciergeBridge) {
      const ch = meta.channel === "feishu" ? "feishu" : meta.channel === "wechat_envoy" ? "wechat_envoy" : "weixin";
      let cmd = "";
      if (actionId === "send_a" || actionId === "approve") cmd = `/send A ${meta.cardId} ${meta.confirmHashA}`;
      else if (actionId === "send_b") cmd = `/send B ${meta.cardId} ${meta.confirmHashB}`;
      else if ((actionId === "edit" || actionId === "custom") && customText) cmd = `/edit ${meta.cardId} ${customText}`;
      else if (actionId === "confirm_edit" && meta.confirmHashEdit) cmd = `/confirm ${meta.cardId} ${meta.confirmHashEdit}`;
      else if (actionId === "ignore" || actionId === "deny" || actionId === "dismiss") cmd = `/ignore ${meta.cardId}`;
      if (!cmd) return { ok: false, resultSummary: "缺少有效草稿或确认参数。" };
      const res = await this.deps.conciergeBridge.executeOwnerCommand(cmd, ch);
      if (res.status === "cooling_off_scheduled") {
        return { ok: true, status: "cooling", resultSummary: "已安排外发，正在 15 秒冷静倒计时中（可随时撤回）。", nextStateHint: "15 秒后自动代回对端" };
      }
      if (res.status === "pending_double_confirm") {
        return { ok: true, status: "succeeded", resultSummary: "自定义改稿已暂存，请在卡片中点击「二次确认改稿发送」放行。", nextStateHint: "等待二次确认" };
      }
      if (res.status === "ignored") return { ok: true, resultSummary: "已忽略该外事来信，未做任何回复。" };
      return { ok: false, resultSummary: res.reason || `执行返回 ${res.status}` };
    }

    if (item.category === "group_digest") {
      const decision = actionId === "dismiss" || actionId === "deny" ? "dismiss" : "approve";
      const res = this.deps.stewardService.decideGroupScribeDigest({ digestId: String(meta.digestId), decision });
      return { ok: res.ok, resultSummary: res.message };
    }

    if (item.category === "vibe") {
      return { ok: false, resultSummary: "旧版 Vibe 流水线已归档，请使用 Antigravity 总导演派单。" };
    }

    if (item.category === "ag_pause") {
      if (meta.reviewId || meta.releaseId) {
        const isApprove = actionId === "approve" && !customText;
        const replyText = isApprove ? "1" : (customText || "请继续完善并重新验证");
        const res = await this.deps.stewardService.executeDirectorSynergyOp("respond_completion", {
          reviewId: String(meta.reviewId ?? meta.releaseId),
          replyText,
        });
        return {
          ok: Boolean(res.ok),
          resultSummary: isApprove
            ? String(res.message || "已确认完工交卷、签批 STATUS.md 并将真人待办入账。")
            : String(res.message || "已将返工修改意见传回原会话继续调整。"),
          nextStateHint: isApprove ? "STATUS.md 已置为 confirmed" : "目标会话正在返工续跑",
        };
      }
      const rawOpts = Array.isArray(meta.rawOptions) ? (meta.rawOptions as string[]) : [];
      const idx = /^opt_(\d+)$/.exec(actionId)?.[1];
      const replyText = customText || (idx ? rawOpts[Number(idx) - 1] ?? idx : "1");
      const res = await this.deps.stewardService.executeDirectorSynergyOp("respond_pause", {
        pauseId: String(meta.pauseId),
        replyText,
      });
      return {
        ok: Boolean(res.ok),
        resultSummary: res.ok ? `已向项目会话回传拍板指令「${clip(replyText, 50)}」。` : String(res.errorCode || "回传失败"),
        nextStateHint: "目标会话正在续跑",
      };
    }

    return this.executeStewardTailAction(item, actionId, customText);
  }

  private async executeStewardTailAction(
    item: DecisionBriefItem,
    actionId: string,
    customText: string,
  ): Promise<{ ok: boolean; resultSummary: string; nextStateHint?: string }> {
    const meta = (item.metadata ?? {}) as Record<string, any>;
    if (item.category === "autonomy") {
      const idxStr = /^(?:opt|option)_(\d+)$/.exec(actionId)?.[1];
      const optionActions = Array.isArray(meta.optionActions) ? (meta.optionActions as Array<{ kind?: string }>) : [];
      const kindIdx = optionActions.findIndex((a) => a?.kind === actionId);
      const replyText =
        customText ||
        idxStr ||
        (kindIdx >= 0 ? String(kindIdx + 1) : "") ||
        (actionId === "dismiss" || actionId === "deny" || actionId === "halt_cooldown_7d" ? "3" : actionId === "opt_1" || actionId === "approve" ? "1" : "");
      if (!replyText) {
        return { ok: false, resultSummary: `不支持的自驱请缨操作：${actionId}` };
      }
      const res = await this.deps.stewardService.autonomousLoop.resolveEscalationReply({
        gateId: String(meta.gateId),
        replyText,
      });
      return { ok: res.ok && res.handled, resultSummary: res.replyText || "已处理自驱请缨卡。" };
    }
    if (item.category === "skill") {
      const decision = actionId === "reject" || actionId === "deny" || actionId === "dismiss" ? "reject" : "approve";
      const res = this.deps.stewardService.decideSkillCandidate({ nodeId: String(meta.nodeId), decision });
      return { ok: Boolean(res.ok), resultSummary: decision === "approve" ? "已批准转正并写入技能目录。" : "已拒绝转正该候选技能。" };
    }
    if (item.category === "disambig") {
      const state = this.deps.stewardService.gardenerStore.getState();
      const remaining = (state.pendingDisambiguationCards ?? []).filter((c) => c.cardId !== meta.cardId);
      if (actionId === "keep_a" && meta.nodeBId) {
        this.deps.stewardService.mutateAtlasNode({ action: "supersede_node", nodeId: String(meta.nodeBId) });
      } else if (actionId === "keep_b" && meta.nodeAId) {
        this.deps.stewardService.mutateAtlasNode({ action: "supersede_node", nodeId: String(meta.nodeAId) });
      }
      this.deps.stewardService.gardenerStore.save({ ...state, pendingDisambiguationCards: remaining });
      return { ok: true, resultSummary: actionId === "dismiss" ? "已暂存保留双方记忆并移除提醒。" : "已完成冲突记忆消歧并归档旧条。" };
    }
    if (item.category === "mind") {
      const outcome = actionId === "falsified" || actionId === "deny" || actionId === "dismiss" ? "falsified" : "confirmed";
      const res = this.deps.stewardService.reconcileMindJudgment({ id: String(meta.mindEntryId), outcome });
      return { ok: Boolean(res.ok), resultSummary: outcome === "confirmed" ? "已确认为有效准则并结晶入库。" : "已证伪该假设并立碑防重犯。" };
    }
    if (item.category === "login" && item.id === "steward:wechat-envoy:login") {
      if (actionId === "reconnect_saved") {
        const res = await this.deps.stewardService.triggerWeChatEnvoyRelogin({ mode: "saved_device" });
        if (res.reconnected) {
          return {
            ok: true,
            resultSummary: "微信小号已通过设备信任恢复在线。",
            nextStateHint: "外联接待与主理人私聊已恢复",
          };
        }
        return {
          ok: false,
          resultSummary: "免扫码重连未直接恢复，请使用扫码重登或在终端执行一键重登命令。",
        };
      }
      if (actionId === "open_relogin_qr") {
        const envoyHealth = this.deps.stewardService.getWeChatEnvoyHealthSnapshot();
        return {
          ok: true,
          resultSummary: `请前往管家总览（#/steward）点击「扫码重登」，或在终端执行：${envoyHealth.recoveryCommand}`,
          nextStateHint: "打开 #/steward 扫码或终端重登",
        };
      }
    }
    return { ok: false, resultSummary: `未知幕僚决策类型：${item.category}` };
  }

  startDiscussion(decisionId: string, botId = DEFAULT_BOT_ID): {
    ok: boolean;
    error?: string;
    thread?: WebDialogThreadView;
    decision?: DecisionBriefItem;
    created?: boolean;
  } {
    const cleanId = String(decisionId ?? "").trim();
    const decision = this.getDecisionById(cleanId);
    if (!decision) return { ok: false, error: "DECISION_NOT_FOUND" };

    const targetBot = decision.botId || botId || DEFAULT_BOT_ID;
    const existing = this.deps.dialogThreads.findThreadByDecision(targetBot, cleanId);
    if (existing) {
      return { ok: true, thread: existing, decision, created: false };
    }
    const thread = this.deps.dialogThreads.createThread({
      botId: targetBot,
      title: `研讨：${clip(decision.title, 22)}`,
      linkedDecisionId: decision.id,
      linkedDecisionTitle: decision.title,
    });
    this.invalidateCache();
    const briefing = [
      `我们来讨论待拍板事项：**${decision.title}**`,
      `- **前因**：${decision.whyAndOrigin.triggerSource}${decision.whyAndOrigin.stepsTaken.length ? `（${decision.whyAndOrigin.stepsTaken.join("；")}）` : ""}`,
      ...(decision.contextAndGuardrails.relatedFacts.length ? [`- **关联记忆**：${decision.contextAndGuardrails.relatedFacts.join("；")}`] : []),
      ...(decision.contextAndGuardrails.guardrails.length ? [`- **红线约束**：${decision.contextAndGuardrails.guardrails.join("；")}`] : []),
      `- **幕僚建议**：${decision.recommendation.rationale}`,
      `- **可选拍板动作**：${decision.options.map((o) => `\`${o.actionId}\`（${o.label}）`).join(" / ")}`,
      `你可以直接追问细节或让我改稿；讨论清楚后说一声“就按这个执行”，我会在当前线程直接帮你拍板并结单。`,
    ].join("\n");
    this.deps.store.addMessage(thread.conversationId, "assistant", briefing);
    return {
      ok: true,
      thread: { ...thread, messageCount: 1, lastMessage: briefing.slice(0, 120) },
      decision: { ...decision, linkedThreadId: thread.threadId, linkedConversationId: thread.conversationId },
      created: true,
    };
  }

  buildThreadDecisionPromptContext(conversationId: string): string {
    const cleanConv = String(conversationId ?? "").trim();
    const parts = cleanConv.split(":web:");
    if (parts.length !== 2) return "";
    const [botId, threadId] = parts;
    const meta = this.deps.dialogThreads.getMeta(botId, threadId);
    if (!meta?.linkedDecisionId) return "";
    const active = this.getDecisionById(meta.linkedDecisionId);
    if (active) {
      return [
        "【当前议题绑定的「Needs you」待决策事项】",
        `- decisionId: ${active.id} (${active.category})`,
        `- 标题: ${active.title}`,
        `- 摘要: ${active.summary}`,
        `- 前因: ${active.whyAndOrigin.triggerSource} | ${active.whyAndOrigin.stepsTaken.join("；")}`,
        ...(active.contextAndGuardrails.guardrails.length ? [`- 红线: ${active.contextAndGuardrails.guardrails.join("；")}`] : []),
        `- 建议: ${active.recommendation.rationale}`,
        `- 可执行 actionId: ${active.options.map((o) => `${o.actionId}="${o.label}" (${o.consequencePreview})`).join(" | ")}`,
        "- 当主理人在对话中明确拍板或确认修改稿件时，务必调用 `steward_fleet(action='decision_hub', subAction='act', decisionId='" + active.id + "', decisionAction='<actionId>', customText='<可选改稿或回答>')` 完成闭环核销，不要只口头答应。",
      ].join("\n");
    }
    const done = this.loadReceipts().find((r) => r.decisionId === meta.linkedDecisionId);
    if (done) {
      return `【当前议题关联的决策事项已结项】${done.title} → 已执行「${done.actionLabel}」（${done.resultSummary}）。`;
    }
    return "";
  }

  toMicroSheetSpec(item: DecisionBriefItem): MicroSheetMintInput {
    return toMicroSheetSpec(item);
  }
}

/**
 * 将 DecisionBriefItem 转换为 MicroSheetService.mintSheet 所需的轻便签输入规格。
 */
export function toMicroSheetSpec(item: DecisionBriefItem): MicroSheetMintInput {
  const kind: MicroSheetKind =
    item.category === "group_digest"
      ? "digest"
      : item.category === "concierge" || item.category === "ag_pause"
        ? "draft_review"
        : "verdict";

  const rawBullets = [
    item.summary,
    ...(item.whyAndOrigin?.stepsTaken ?? []),
    ...(item.contextAndGuardrails?.relatedFacts ?? []),
    ...(item.contextAndGuardrails?.guardrails ?? []),
  ];
  const seen = new Set<string>();
  const contextBullets: string[] = [];
  for (const raw of rawBullets) {
    const clean = clip(raw, 180);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    contextBullets.push(clean);
    if (contextBullets.length >= 6) break;
  }

  const options: MicroSheetOption[] = (item.options ?? []).map((o) => ({
    id: o.actionId,
    label: o.label,
    tone: o.variant ?? (o.recommended ? "primary" : "default"),
    ...(o.consequencePreview ? { consequenceHint: o.consequencePreview } : {}),
  }));

  const loopId = typeof item.metadata?.loopId === "string" ? item.metadata.loopId : undefined;
  const detail = item.whyAndOrigin?.detailText ? String(item.whyAndOrigin.detailText).trim() : "";

  return {
    kind,
    audience: "owner_only",
    title: item.title,
    ...(item.whyAndOrigin?.triggerSource ? { subtitle: item.whyAndOrigin.triggerSource } : {}),
    contextBullets,
    ...(detail && detail !== item.summary ? { draftOrDiffBody: detail } : {}),
    options,
    ...(item.allowCustomInput ? { allowFreeText: true } : {}),
    ...(loopId ? { linkedLoopId: loopId } : {}),
    linkedDecisionId: item.id,
  };
}
