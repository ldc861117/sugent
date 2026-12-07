import fs from "node:fs";
import path from "node:path";
import type { AirTokenOpsToolInput } from "../airtoken-ops-bridge.js";
import type { AvatarEyeStyle, AvatarMotionPersonality } from "../avatar-rig.js";
import type { PoseSheetLayoutMode } from "../avatar-pose-rig.js";
import type { AvatarStudioState } from "../avatar-studio.js";
import { assertZeroCanaryLeak } from "../cognitive-membrane.js";
import { enforceOutboundGuardrails } from "../concierge-guardrails.js";
import type { GroupScribeDigestCard } from "../group-chat-scribe.js";
import {
  buildOfflineLedgerDigest,
  type OfflineLedgerDigest,
  type PowerGuardMode,
  type PowerGuardStatus,
} from "../offline-digest-and-power-guard.js";
import type { OpsPublicConciergeDecision, OpsPublicConciergeItem, OpsTopicSparkSourceKind, OpsTopicSparkTargetKind } from "../ops-bridge-client.js";
import { extractSecretWithholdingDirectives } from "../panoramic-confidant.js";
import { matchActiveDuoProtectedWindow } from "../proactive-cadence.js";
import {
  HotReflexCortex,
  TurnBurstAggregator,
  completeChatCompletionText,
  sanitizeStewardVoice,
  type FastReflexJsonCompleter,
  type HotReflexCapsule,
  type TurnBurstBatch,
} from "../reflex-cortex.js";
import type { MicroSheetService } from "../micro-sheet-service.js";
import {
  isWeChatEnvoyOwner,
  scrubEnvoyOutboundText,
  type EnvoyFreeSlotResult,
  type EnvoyPeerCircle,
  type EnvoyPeerSession,
  type EnvoySharedSheetMinter,
  type ManagedGroupProfile,
  type WeChatEnvoyActionableInboundEvent,
  type WeChatEnvoyDmPolicy,
  type WeChatEnvoyGroupAutoClaimedEvent,
  type WeChatEnvoyGroupPolicy,
  type WeChatEnvoyHealthSnapshot,
  type WeChatEnvoyHealthTransition,
  type WeChatEnvoyInboundMessage,
  type WeChatEnvoyPollCycleResult,
  type WeChatEnvoyPoller,
} from "../wechat-envoy-sidecar.js";
import {
  buildThreeSecondForwardedBriefing,
  ingestForwardedBriefingToLedger,
  type IngestForwardedBriefingResult,
  type ThreeSecondForwardedBriefingResult,
} from "../weixin-quota-and-briefing.js";
import type { StewardHostCoreContext } from "./types.js";

export interface EnvoyS1Deps {
  microSheets?: MicroSheetService;
  resolvePublicBaseUrl?: () => string | undefined;
  assembleOwnerCapsule?: (opts?: { recentEcho?: HotReflexCapsule["immediateEcho"] }) => HotReflexCapsule;
  setPendingSlowBrainHandoff?: (key: string, handoff: { alreadySaidUtterance?: string; slowBrainFocus?: string } | undefined) => void;
  getWeixinRemainingQuota?: () => number | undefined;
  recordOwnerStewardTurn?: (turn: { channel: string; role: "user" | "assistant"; content: string }) => void;
  ingestOwnerTurn?: (turn: { channel: string; userText: string; assistantReply: string }) => void;
  completeFastJson?: FastReflexJsonCompleter;
  burstDebounceMs?: number;
}

function isMediaOrForwardEnvoyMessage(msg: WeChatEnvoyInboundMessage): boolean {
  const raw = msg.rawPayload ?? {};
  if (raw.hasMedia || raw.isForwarded || raw.forwarded || raw.mediaType) return true;
  if (Array.isArray(raw.attachments) && raw.attachments.length > 0) return true;
  const mt = String(raw.msgType ?? raw.type ?? "").toLowerCase();
  if (mt === "image" || mt === "video" || mt === "voice" || mt === "file" || mt === "forward") return true;
  return /\[(?:图片|语音|视频|文件|合并转发|聊天记录)\]|合并转发的聊天记录/.test(msg.text);
}

export class StewardEnvoyAndStudioDomain {
  private readonly ownerBurstAggregator: TurnBurstAggregator;
  private readonly pendingBatchWaiters = new Map<string, { promise: Promise<void>; resolve: () => void }>();
  private readonly lastOwnerReplyAtMsByChat = new Map<string, number>();
  private readonly pendingSlowBrainHandoffs = new Map<string, { alreadySaidUtterance?: string; slowBrainFocus?: string }>();
  private publicBaseUrlOverride?: string;
  private weixinRemainingQuotaProvider?: () => number | undefined;
  private lastRecoveryNoticeAtMs = 0;

  constructor(
    private readonly ctx: StewardHostCoreContext,
    private readonly s1Deps?: EnvoyS1Deps,
  ) {
    const rawDebounce =
      s1Deps?.burstDebounceMs ??
      Number(ctx.opts.wechatEnvoyEnv?.SUGENT_WECHAT_ENVOY_DEBOUNCE_MS ?? process.env.SUGENT_WECHAT_ENVOY_DEBOUNCE_MS);
    const rawPoll = Number(ctx.opts.wechatEnvoyEnv?.SUGENT_WECHAT_ENVOY_POLL_MS ?? process.env.SUGENT_WECHAT_ENVOY_POLL_MS);
    const pollIntervalMs = Number.isFinite(rawPoll) && rawPoll >= 500 ? rawPoll : 3_000;
    const debounceMs =
      Number.isFinite(rawDebounce) && rawDebounce >= 0 ? rawDebounce : Math.max(3_800, pollIntervalMs + 800);
    this.ownerBurstAggregator = new TurnBurstAggregator({
      debounceMs,
      onFlush: (batch) => this.flushOwnerBurstBatch(batch),
    });
  }

  setPublicBaseUrl(url: string | undefined): void {
    this.publicBaseUrlOverride = url?.trim() ? url.trim().replace(/\/+$/, "") : undefined;
  }

  resolvePublicBaseUrl(): string | undefined {
    if (this.s1Deps?.resolvePublicBaseUrl) return this.s1Deps.resolvePublicBaseUrl();
    const raw = this.publicBaseUrlOverride || this.ctx.opts.wechatEnvoyEnv?.SUGENT_PUBLIC_URL || process.env.SUGENT_PUBLIC_URL || "";
    return raw.trim().replace(/\/+$/, "") || undefined;
  }

  setWeixinRemainingQuotaProvider(fn: (() => number | undefined) | undefined): void {
    this.weixinRemainingQuotaProvider = fn;
  }

  getSlowBrainHandoff(conversationId?: string) {
    return (
      this.pendingSlowBrainHandoffs.get(conversationId ?? "") ??
      this.pendingSlowBrainHandoffs.get(conversationId?.split(":").pop() ?? "")
    );
  }

  mintSharedLiaisonSheet: EnvoySharedSheetMinter = (req) => {
    const ms = this.s1Deps?.microSheets;
    if (!ms) return undefined;
    const targetId = req.groupId || req.peerId || "";
    const canaryTokens = this.recallWeChatEnvoyPeerContext(targetId).canaryTokens;
    const publicBaseUrl = this.resolvePublicBaseUrl();
    const safeTitle = scrubEnvoyOutboundText(req.title, canaryTokens).text || "协同确认单";
    const safeSub = req.subtitle ? scrubEnvoyOutboundText(req.subtitle, canaryTokens).text : undefined;
    const safeBullets = req.contextBullets.map((b) => scrubEnvoyOutboundText(b, canaryTokens).text).filter(Boolean);
    const safeOpts = req.options.map((o) => ({ ...o, label: scrubEnvoyOutboundText(o.label, canaryTokens).text || o.label }));
    try {
      const minted = ms.mintSheet(
        {
          kind: "shared_liaison",
          audience: "external_shared",
          title: safeTitle,
          ...(safeSub ? { subtitle: safeSub } : {}),
          contextBullets: safeBullets.length ? safeBullets : ["协同事项确认"],
          options: safeOpts,
          allowFreeText: true,
        },
        { canaryTokens, ...(publicBaseUrl ? { publicBaseUrl } : {}) },
      );
      return { sheetId: minted.sheet.sheetId, ...(minted.url ? { url: minted.url } : {}), fallbackText: minted.offlineTicketText };
    } catch {
      return undefined;
    }
  };

  dispose(): void {
    this.ownerBurstAggregator.dispose();
    for (const w of this.pendingBatchWaiters.values()) w.resolve();
    this.pendingBatchWaiters.clear();
  }

  setPowerGuardMode(mode: PowerGuardMode, durationMs?: number): PowerGuardStatus {
    return this.ctx.powerGuard.enable(mode, durationMs !== undefined ? { durationMs } : undefined);
  }

  getPowerGuardStatus(): PowerGuardStatus {
    return this.ctx.powerGuard.getStatus();
  }

  buildOfflineDigest(dueSoonHours = 48): OfflineLedgerDigest {
    return buildOfflineLedgerDigest(this.ctx.ledger, { nowIso: this.ctx.nowIsoFn(), dueSoonHours });
  }

  briefForwardedWeixinChat(input: { rawForwardedText: string; ownerName?: string }): ThreeSecondForwardedBriefingResult {
    return buildThreeSecondForwardedBriefing({
      workspaceDir: path.join(this.ctx.opts.dataDir, "sugent-stewardship", "weixin-briefings"),
      ledger: this.ctx.ledger,
      atlas: this.ctx.atlas,
      rawForwardedText: input.rawForwardedText,
      ...(input.ownerName ? { ownerName: input.ownerName } : {}),
    });
  }

  ingestForwardedWeixinChat(input: {
    rawForwardedText: string;
    ownerName?: string;
    autoRecordToLedger?: boolean;
  }): IngestForwardedBriefingResult {
    return ingestForwardedBriefingToLedger({
      workspaceDir: path.join(this.ctx.opts.dataDir, "sugent-stewardship", "weixin-briefings"),
      ledger: this.ctx.ledger,
      atlas: this.ctx.atlas,
      rawForwardedText: input.rawForwardedText,
      ...(input.ownerName ? { ownerName: input.ownerName } : {}),
      ...(input.autoRecordToLedger !== undefined ? { autoRecordToLedger: input.autoRecordToLedger } : {}),
      nowIso: this.ctx.nowIsoFn(),
    });
  }

  isWeChatEnvoyOwnerPeer(peerOrSenderId: string): boolean {
    return isWeChatEnvoyOwner(this.ctx.wechatEnvoyPoller.getConfig(), peerOrSenderId);
  }

  async notifyOwnerViaWeChatEnvoy(text: string): Promise<boolean> {
    if (!this.ctx.wechatEnvoyClient.isConfigured()) return false;
    const ownerWxid = this.ctx.wechatEnvoyPoller.getConfig().ownerWxids?.[0]?.trim();
    if (!ownerWxid) return false;
    const res = await this.ctx.wechatEnvoyClient.sendMessage({
      chatId: ownerWxid,
      text,
      isOwnerRecipient: true,
    });
    return res.ok;
  }

  async notifyOwnerFromWeChatEnvoy(text: string, urgent: boolean): Promise<void> {
    if (await this.notifyOwnerViaWeChatEnvoy(text)) return;
    if (this.ctx.opts.notifyOwner) {
      await Promise.resolve(
        this.ctx.opts.notifyOwner(text, { urgency: urgent ? "high" : "normal", title: "微信外联实况" }),
      ).catch(() => {});
    }
  }

  collectOwnerPrivateCanaryTokens(excludePeerId?: string): string[] {
    if (this.ctx.opts.conciergeBridge) {
      return Array.from(
        new Set([
          ...this.ctx.opts.conciergeBridge.collectOwnerPrivateCanaryTokens(excludePeerId),
          ...this.ctx.memoryDomain().collectConfidentialCanaryTokens(),
        ]),
      );
    }
    const tokens = new Set<string>(this.ctx.memoryDomain().collectConfidentialCanaryTokens());
    const snap = this.ctx.ledger.snapshotForCaller("owner_private");
    const add = (raw: string | undefined, min = 3) => {
      const c = String(raw ?? "").trim();
      if (c.length >= min && c !== excludePeerId) tokens.add(c);
    };
    const addText = (t: string | undefined) => {
      if (!t) return;
      for (const tok of t.match(/[A-Za-z0-9_]{5,}/g) ?? []) {
        if (/[A-Z_]/.test(tok) || /\d/.test(tok)) add(tok, 4);
      }
      for (const p of t.match(/(?:\/Users\/|\/home\/|[A-Za-z]:\\)[^\s"'，。；;)]+/g) ?? []) add(p, 4);
      for (const m of t.matchAll(/「([^」]{4,})」/g)) add(m[1], 4);
    };
    for (const gr of snap.guardrails) {
      addText(gr.statement);
      addText(gr.evidenceSource);
      for (const sec of extractSecretWithholdingDirectives(gr.statement)) {
        add(sec.secretCore, 3);
        for (const tok of sec.canaryTokens) add(tok, 3);
      }
      if (gr.kind !== "soft_taste" || gr.partition === "personal_life") add(gr.statement, 4);
    }
    for (const g of snap.goals) { add(g.title, 4); addText(`${g.title} ${g.northStarCriterion}`); }
    for (const r of snap.resources) {
      if (r.localUriOrPath) add(r.localUriOrPath, 4);
      if (r.partition === "personal_life") add(r.title, 4);
      addText(r.title);
    }
    for (const c of snap.commitments) {
      if (c.partition !== "cowork_shared") { add(c.summary, 4); addText(`${c.summary} ${c.counterpartyOrRef}`); }
    }
    for (const rel of snap.relationships) {
      if (rel.id !== excludePeerId && rel.id !== `rel:${excludePeerId}` && rel.name !== excludePeerId) {
        addText([rel.name, ...rel.taboos, ...rel.preferences, ...rel.openFavors].join(" "));
      }
    }
    try {
      const life = this.ctx.atlas.recallStereoscopic("", { planes: ["owner_life"], callerPrincipals: ["sugent_self", "owner:M"], maxNodes: 30 });
      for (const n of life.nodes) { add(n.name, 4); addText(`${n.name} ${n.summary}`); }
    } catch { /* ignore */ }
    for (const l of this.ctx.mindLoop.getCalibratedLessons(20, { surfaces: ["im_owner", "duo_mediator", "steward_hub", "coding_orchestrator"] })) addText(l);
    return Array.from(tokens);
  }

  recallWeChatEnvoyPeerContext(peerId: string): {
    peerBrief: string;
    peerCircle: EnvoyPeerCircle;
    preferences: string[];
    taboos: string[];
    canaryTokens: string[];
  } {
    const rel = this.ctx.ledger
      .snapshotForCaller("owner_private")
      .relationships.find((r) => r.id === peerId || r.id === `rel:${peerId}` || r.name === peerId);
    const peerBrief = rel
      ? `${rel.name}${rel.roleTag ? `（${rel.roleTag}）` : ""}`
      : "暂无历史建档记录（首次来访联系人）";
    const peerCircle: EnvoyPeerCircle = rel
      ? rel.trustTier === "L3_shadow_autonomous" || rel.partition === "personal_life" || /(?:好友|朋友|老友|铁哥们|闺蜜|家人|熟人|friend)/i.test(rel.roleTag ?? "")
        ? "trusted_friend"
        : rel.trustTier === "L2_suspend_approval"
          ? "regular_collaborator"
          : "formal_counterparty"
      : "stranger";
    return {
      peerBrief,
      peerCircle,
      preferences: rel?.preferences ? [...rel.preferences] : [],
      taboos: rel?.taboos ? [...rel.taboos] : [],
      canaryTokens: this.collectOwnerPrivateCanaryTokens(peerId),
    };
  }

  async resolveOwnerFreeSlot(req: {
    peerId: string;
    peerName: string;
    requestedText: string;
    isProgressCheck: boolean;
  }): Promise<EnvoyFreeSlotResult | undefined> {
    const snap = this.ctx.ledger.snapshotForCaller("owner_private");
    const canaries = this.collectOwnerPrivateCanaryTokens(req.peerId);
    if (req.isProgressCheck) {
      const safeCommit = snap.commitments.find(
        (c) =>
          c.partition === "cowork_shared" &&
          c.summary &&
          (c.counterpartyOrRef.toLowerCase().includes(req.peerName.toLowerCase()) ||
            c.summary.split(/\s+/).some((w) => w.length >= 2 && req.requestedText.includes(w))),
      );
      if (safeCommit) {
        const scrubbed = scrubEnvoyOutboundText(`${safeCommit.summary}（${safeCommit.status === "closed" ? "已完成" : "推进中"}）`, canaries).text;
        try {
          assertZeroCanaryLeak(scrubbed, canaries);
          return { available: true, publicProgressNote: scrubbed };
        } catch {
          return undefined;
        }
      }
      return undefined;
    }
    const nowMs = Date.parse(this.ctx.nowIsoFn()) || Date.now();
    const inDuo = matchActiveDuoProtectedWindow(new Date(nowMs).toISOString(), this.ctx.memoryDomain().getOwnerDuoAnchors()).active;
    const busySoon = snap.commitments.some(
      (c) => c.status === "open" && c.dueAt && Math.abs(Date.parse(c.dueAt) - nowMs) <= 2 * 3_600_000,
    );
    const dayHint = /(周[一二三四五六日末]|明天|后天|今晚|下午|晚上)/.exec(req.requestedText)?.[1];
    const slotLabel = busySoon || inDuo ? "明天下午 3 点半" : dayHint ? `${dayHint}有空档` : "明天下午 3 点";
    return { available: !(busySoon || inDuo), slotLabel };
  }

  tryHandleOwnerGroupModeReply(text: string): { handled: boolean; reply?: string; profile?: ManagedGroupProfile } {
    const clean = String(text ?? "").trim();
    if (!clean) return { handled: false };
    const modeMatch = /^(?:把|将)?(?:「([^」]{1,48})」)?(?:这?个?群|群聊)?\s*(?:按|设为|切换?为|改成?)?\s*(外部项目|项目群|工作群|external_project|熟人约局|熟人局|friends_liaison)(?:群)?(?:来管)?[。！!~\s]*$/i.exec(clean);
    if (!modeMatch) return { handled: false };
    const groupQuery = modeMatch[1]?.trim();
    const rawMode = modeMatch[2]!.toLowerCase();
    const etiquetteMode: ManagedGroupProfile["etiquetteMode"] =
      rawMode === "external_project" || rawMode === "外部项目" || rawMode === "项目群" || rawMode === "工作群"
        ? "external_project"
        : "friends_liaison";
    const all = this.ctx.wechatEnvoyPoller.listManagedGroups().sort((a, b) => Date.parse(b.updatedAtIso) - Date.parse(a.updatedAtIso));
    const target = groupQuery
      ? all.find((g) => g.groupId === groupQuery || g.groupName.toLowerCase().includes(groupQuery.toLowerCase()))
      : all.find((g) => g.claimState === "auto_claimed_by_owner") ?? all[0];
    if (!target) return { handled: false };
    const updated = this.ctx.wechatEnvoyPoller.setManagedGroupMode(target.groupId, etiquetteMode, "owner_confirmed");
    if (!updated) return { handled: false };
    const label = etiquetteMode === "external_project" ? "外部项目" : "熟人约局";
    return { handled: true, profile: updated, reply: `好嘞，「${updated.groupName}」已切换为「${label}」模式。` };
  }

  async handleWeChatEnvoyAutoClaimed(ev: WeChatEnvoyGroupAutoClaimedEvent): Promise<void> {
    this.ctx.groupScribe.allowGroup(ev.profile.groupId);
    this.ctx.groupScribe.recordGroupMessage({
      groupId: ev.profile.groupId,
      groupName: ev.profile.groupName,
      messageId: ev.triggerMessage.messageId,
      senderId: ev.triggerMessage.senderId,
      senderName: ev.triggerMessage.senderName,
      content: ev.triggerMessage.text,
      createdAtMs: ev.triggerMessage.timestampMs,
    });
    if (ev.shouldGreetInGroup && ev.greetingText) {
      const canaryTokens = this.collectOwnerPrivateCanaryTokens(ev.profile.groupId);
      const ownerName = this.ctx.opts.conciergeBridge?.getStatus().ownerDisplayName || this.ctx.opts.wechatEnvoyEnv?.SUGENT_OWNER_DISPLAY_NAME || "东辰";
      const guard = enforceOutboundGuardrails({
        mode: "owner_approved_proxy",
        chatType: "group",
        peerId: ev.profile.groupId,
        ownerDisplayName: ownerName,
        body: scrubEnvoyOutboundText(ev.greetingText, canaryTokens).text,
        crossPeerCanaryTokens: canaryTokens,
        allowControlledGroupSummonReply: true,
      });
      if (guard.allowed && guard.finalBody) {
        await this.ctx.wechatEnvoyClient.sendMessage({ chatId: ev.profile.groupId, text: guard.finalBody });
      }
    }
    if (ev.ownerDmPrompt) {
      await this.notifyOwnerFromWeChatEnvoy(ev.ownerDmPrompt, false);
    }
  }

  handleWeChatEnvoySilentGroupMessage(m: WeChatEnvoyInboundMessage): void {
    if (this.ctx.wechatEnvoyPoller.getManagedGroup(m.chatId)) this.ctx.groupScribe.allowGroup(m.chatId);
    this.ctx.groupScribe.recordGroupMessage({
      groupId: m.chatId,
      messageId: m.messageId,
      senderId: m.senderId,
      senderName: m.senderName,
      content: m.text,
      createdAtMs: m.timestampMs,
    });
  }

  async dispatchWeChatEnvoyPollerInbound(ev: WeChatEnvoyActionableInboundEvent): Promise<void> {
    const isOwnerDm = !ev.message.isGroup && (ev.isOwnerDm || this.isWeChatEnvoyOwnerPeer(ev.message.senderId || ev.message.chatId));
    if (isOwnerDm) {
      void this.handleWeChatEnvoyInbound(ev).catch(() => undefined);
      return;
    }
    await this.handleWeChatEnvoyInbound(ev);
  }

  async handleWeChatEnvoyInbound(ev: WeChatEnvoyActionableInboundEvent): Promise<void> {
    const msg = ev.message;
    const isOwnerDm = !msg.isGroup && (ev.isOwnerDm || this.isWeChatEnvoyOwnerPeer(msg.senderId || msg.chatId));
    if (isOwnerDm) {
      const simMatch = /^(?:演练\s*[:：]|\/sim\s+)([\s\S]+)$/i.exec(msg.text.trim());
      if (simMatch?.[1]) {
        const sim = await this.ctx.wechatEnvoyCoordinator.simulateExternalTurn(simMatch[1].trim());
        const preview = [
          `🧪【外联演练 · ${sim.tier}${sim.modelUsed ? ` · ${sim.modelUsed}` : ""}】`,
          sim.replied ? `我会这样回对方：${sim.replyText}` : "判定为礼貌收尾，静默不打扰对方。",
          sim.briefingText ? `---\n同步给你看的简报预览：\n${sim.briefingText}` : "",
        ].filter(Boolean).join("\n");
        await this.ctx.wechatEnvoyClient.sendMessage({ chatId: msg.chatId, text: preview, isOwnerRecipient: true });
        return;
      }
      const sessionKey = `wechat_envoy:owner:${msg.chatId}`;
      let waiter = this.pendingBatchWaiters.get(sessionKey);
      if (!waiter) {
        let resolveFn!: () => void;
        const promise = new Promise<void>((resolve) => { resolveFn = resolve; });
        waiter = { promise, resolve: resolveFn };
        this.pendingBatchWaiters.set(sessionKey, waiter);
      }
      this.ownerBurstAggregator.push({
        sessionKey,
        channel: "wechat_envoy",
        peerId: msg.chatId,
        isGroup: false,
        id: msg.messageId,
        senderId: msg.senderId,
        senderName: msg.senderName,
        text: msg.text,
        atMs: msg.timestampMs,
        hasMediaOrForward: isMediaOrForwardEnvoyMessage(msg),
      });
      await waiter.promise;
      return;
    }
    if (msg.isGroup) {
      const profile = ev.managedGroup ?? this.ctx.wechatEnvoyPoller.getManagedGroup(msg.chatId);
      if (!profile && this.ctx.opts.conciergeBridge?.getStatus().enabled) {
        await this.ctx.opts.conciergeBridge.ingestWeChatEnvoyEvent(ev);
        return;
      }
      if (profile || this.ctx.wechatEnvoyPoller.getConfig().allowedGroupIds.includes(msg.chatId)) {
        this.ctx.groupScribe.allowGroup(msg.chatId);
      }
      this.ctx.groupScribe.recordGroupMessage({
        groupId: msg.chatId,
        ...(profile?.groupName ? { groupName: profile.groupName } : {}),
        messageId: msg.messageId,
        senderId: msg.senderId,
        senderName: msg.senderName,
        content: msg.text,
        createdAtMs: msg.timestampMs,
      });
      const groupAirSnapshot = this.ctx.groupScribe.getGroupAirSnapshot(msg.chatId, 40);
      const canaryTokens = this.recallWeChatEnvoyPeerContext(msg.chatId).canaryTokens;
      await this.ctx.wechatEnvoyCoordinator.handleGroupSummonInbound({
        message: msg,
        ...(profile ? { profile } : {}),
        ...(ev.isOwnerSender ? { isOwnerSender: true } : {}),
        groupAirSnapshot,
        canaryTokens,
      });
      return;
    }
    await this.ctx.wechatEnvoyCoordinator.handleExternalInbound({
      message: msg,
      sealedFilePath: ev.envelope.absoluteFilePath,
    });
  }

  private buildFastReflexCompleter(): FastReflexJsonCompleter | undefined {
    if (this.s1Deps?.completeFastJson) return this.s1Deps.completeFastJson;
    const ep = this.ctx.resolveLiveRoleEndpoint("assessor");
    const fetchFn = this.ctx.opts.llmFetch ?? globalThis.fetch;
    if (!ep?.baseUrl || !ep.apiKey || typeof fetchFn !== "function") return undefined;
    return ({ system, user, signal }) =>
      completeChatCompletionText({ baseUrl: ep.baseUrl, apiKey: ep.apiKey, model: ep.model, system, user, temperature: 0.1, fetchFn, signal });
  }

  private async flushOwnerBurstBatch(batch: TurnBurstBatch): Promise<void> {
    const waiter = this.pendingBatchWaiters.get(batch.sessionKey);
    this.pendingBatchWaiters.delete(batch.sessionKey);
    try {
      await this.processOwnerBurstBatch(batch);
    } finally {
      waiter?.resolve();
    }
  }

  private async processOwnerBurstBatch(batch: TurnBurstBatch): Promise<void> {
    const chatId = batch.peerId;
    const lastMsg = batch.messages[batch.messages.length - 1];
    const senderId = lastMsg?.senderId || chatId;
    const senderName = lastMsg?.senderName || "Owner";
    const text = batch.mergedText || lastMsg?.text || "";
    const groupModeRes = this.tryHandleOwnerGroupModeReply(text);
    if (groupModeRes.handled && groupModeRes.reply) {
      await this.ctx.wechatEnvoyClient.sendMessage({ chatId, text: groupModeRes.reply, isOwnerRecipient: true });
      this.lastOwnerReplyAtMsByChat.set(chatId, Date.now());
      this.s1Deps?.ingestOwnerTurn?.({ channel: "wechat_envoy", userText: text, assistantReply: groupModeRes.reply });
      return;
    }
    const capsule =
      this.s1Deps?.assembleOwnerCapsule?.() ??
      HotReflexCortex.assembleCapsule({
        scope: "owner_dm",
        displayName: senderName,
        immediateEcho: this.ctx.getRecentStewardTurns().slice(-4).map((t) => ({ role: t.role, text: t.content })),
      });
    const decision = await HotReflexCortex.evaluateReflex({
      batch,
      capsule,
      completeFastJson: this.buildFastReflexCompleter(),
      lastAssistantReplyAtMs: this.lastOwnerReplyAtMsByChat.get(chatId),
    });

    if (decision.mode === "silent_ack") {
      this.s1Deps?.recordOwnerStewardTurn?.({ channel: "wechat_envoy", role: "user", content: text });
      return;
    }
    if (decision.mode === "reflex_done") {
      const b1 = sanitizeStewardVoice(decision.utterance ?? "");
      if (b1) {
        await this.ctx.wechatEnvoyClient.sendMessage({ chatId, text: b1, isOwnerRecipient: true });
        this.lastOwnerReplyAtMsByChat.set(chatId, Date.now());
        this.s1Deps?.ingestOwnerTurn?.({ channel: "wechat_envoy", userText: text, assistantReply: b1 });
      }
      return;
    }

    const remainingQuota = (this.s1Deps?.getWeixinRemainingQuota ?? this.weixinRemainingQuotaProvider)?.();
    const lowQuotaMerge = remainingQuota !== undefined && remainingQuota < 4;
    const rawB1 = sanitizeStewardVoice(decision.utterance ?? "");
    let sentCount = 0;
    let alreadySaid = "";
    if (!lowQuotaMerge && rawB1) {
      await this.ctx.wechatEnvoyClient.sendMessage({ chatId, text: rawB1, isOwnerRecipient: true });
      this.lastOwnerReplyAtMsByChat.set(chatId, Date.now());
      sentCount = 1;
      alreadySaid = rawB1;
    }
    await this.runOwnerSlowBrainAndDeliver({ chatId, senderId, senderName, text, alreadySaid, slowBrainFocus: decision.slowBrainFocus, lowQuotaMerge, sentCount, fallbackB1: rawB1 });
  }

  private async runOwnerSlowBrainAndDeliver(params: {
    chatId: string;
    senderId: string;
    senderName: string;
    text: string;
    alreadySaid: string;
    slowBrainFocus?: string;
    lowQuotaMerge: boolean;
    sentCount: number;
    fallbackB1: string;
  }): Promise<void> {
    const peerKey = params.senderId || params.chatId;
    const convKey = `default:wechat_envoy:${peerKey}`;
    const handoff = {
      ...(params.alreadySaid ? { alreadySaidUtterance: params.alreadySaid } : {}),
      ...(params.slowBrainFocus ? { slowBrainFocus: params.slowBrainFocus } : {}),
    };
    if (this.s1Deps?.setPendingSlowBrainHandoff) {
      this.s1Deps.setPendingSlowBrainHandoff(convKey, handoff);
      this.s1Deps.setPendingSlowBrainHandoff(peerKey, handoff);
    } else {
      this.pendingSlowBrainHandoffs.set(convKey, handoff);
      this.pendingSlowBrainHandoffs.set(peerKey, handoff);
    }
    const hub = this.ctx.getDecisionHub();
    const beforeDecisionIds = new Set(hub?.listDecisions().items.map((i) => i.id) ?? []);
    const turnStartMs = Date.now();
    let replyText: string | undefined;
    try {
      if (this.ctx.opts.onOwnerWeChatEnvoyMessage) {
        replyText = await this.ctx.opts.onOwnerWeChatEnvoyMessage({
          senderId: params.senderId,
          senderName: params.senderName,
          chatId: params.chatId,
          text: params.text,
        });
      }
      if (!replyText) {
        const out = await this.ctx.converse({ text: params.text, callerDomain: "owner_private", channel: "weixin" });
        replyText = out.reply;
      }
    } finally {
      if (this.s1Deps?.setPendingSlowBrainHandoff) {
        this.s1Deps.setPendingSlowBrainHandoff(convKey, undefined);
        this.s1Deps.setPendingSlowBrainHandoff(peerKey, undefined);
      } else {
        this.pendingSlowBrainHandoffs.delete(convKey);
        this.pendingSlowBrainHandoffs.delete(peerKey);
      }
    }

    const b2 = sanitizeStewardVoice(replyText ?? "");
    let b3 = "";
    const microSheets = this.s1Deps?.microSheets;
    if (hub && microSheets) {
      const BACKGROUND_ONLY_DECISION_CATEGORIES = new Set(["disambig", "mind", "skill", "login"]);
      const surfaced = hub
        .listDecisions()
        .items.find((it) => !beforeDecisionIds.has(it.id) && !BACKGROUND_ONLY_DECISION_CATEGORIES.has(it.category));
      if (surfaced) {
        const publicBaseUrl = this.resolvePublicBaseUrl();
        const minted = microSheets.mintSheet(hub.toMicroSheetSpec(surfaced), { ...(publicBaseUrl ? { publicBaseUrl } : {}) });
        b3 = minted.url ? `${minted.sheet.title}：${minted.url}` : minted.offlineTicketText;
      }
    }
    const bubbles = params.lowQuotaMerge
      ? [[b2, b3].filter(Boolean).join("\n") || params.fallbackB1].filter(Boolean)
      : [b2, b3].filter((x) => Boolean(x && x.trim())).slice(0, Math.max(0, 3 - params.sentCount));
    for (const bubble of bubbles) {
      await this.ctx.wechatEnvoyClient.sendMessage({ chatId: params.chatId, text: bubble, isOwnerRecipient: true });
      this.lastOwnerReplyAtMsByChat.set(params.chatId, Date.now());
    }
  }

  getWeChatEnvoyHealthSnapshot(): WeChatEnvoyHealthSnapshot {
    return this.ctx.wechatEnvoyPoller.getHealthSnapshot();
  }

  async handleWeChatEnvoyHealthTransition(tr: WeChatEnvoyHealthTransition): Promise<void> {
    this.ctx.opts.onEnvoyHealthChanged?.(tr);
    if (tr.current === "auth_required" || tr.current === "unreachable") {
      const alertText = [
        `【微信小号掉线告警】${tr.snapshot.reason || "云端微信小号边车已断开"}。`,
        `手机在手边可执行一键重登：${tr.snapshot.recoveryCommand}`,
        "或打开管家总览 / 需要你页面直接扫码恢复。",
      ].join("\n");
      if (this.ctx.getQuietHoursActive()) {
        this.ctx.directorDomain().recordDeferredOwnerNotice({
          dedupeKey: `envoy-down:${tr.snapshot.incidentId || tr.current}`,
          title: "微信小号掉线待重登",
          summary: alertText,
        });
      }
      if (this.ctx.opts.notifyOwner) {
        await Promise.resolve(
          this.ctx.opts.notifyOwner(alertText, { urgency: "urgent", title: "微信小号掉线告警" }),
        ).catch(() => {});
      }
      return;
    }
    if (tr.current === "online" && (tr.previous === "auth_required" || tr.previous === "unreachable")) {
      const nowMs = Date.parse(this.ctx.nowIsoFn()) || Date.now();
      if (nowMs - this.lastRecoveryNoticeAtMs >= 5 * 60_000) {
        this.lastRecoveryNoticeAtMs = nowMs;
        await this.notifyOwnerViaWeChatEnvoy(
          "小苏微信连接已恢复在线～（刚掉线期间若有漏接消息，可在备用机微信扫一眼）",
        ).catch(() => false);
      }
    }
  }

  async triggerWeChatEnvoyRelogin(opts?: { mode?: "auto" | "saved_device" | "qr" }): Promise<Record<string, unknown>> {
    if (!this.ctx.wechatEnvoyClient.isConfigured()) {
      return { ok: false, error: "WECHAT_ENVOY_NOT_CONFIGURED", health: this.getWeChatEnvoyHealthSnapshot() };
    }
    const mode = opts?.mode ?? "auto";
    if (mode === "saved_device") {
      const rec = await this.ctx.wechatEnvoyClient.reconnectSavedSession();
      await this.pollWeChatEnvoyOnce().catch(() => undefined);
      const health = this.getWeChatEnvoyHealthSnapshot();
      return {
        ok: rec.ok,
        reconnected: health.state === "online",
        reconnectResult: rec,
        health,
      };
    }
    if (mode === "auto") {
      const rec = await this.ctx.wechatEnvoyClient.reconnectSavedSession();
      if (rec.ok && rec.authenticated && rec.connectionState !== "disconnected") {
        await this.pollWeChatEnvoyOnce().catch(() => undefined);
        return { ok: true, reconnected: true, health: this.getWeChatEnvoyHealthSnapshot() };
      }
    }
    const qr = await this.ctx.wechatEnvoyClient.getLoginQr({ forceQr: mode === "qr" });
    if (qr.ok && qr.reconnectedWithoutQr) {
      await this.pollWeChatEnvoyOnce().catch(() => undefined);
      return { ok: true, reconnected: true, health: this.getWeChatEnvoyHealthSnapshot() };
    }
    return {
      ok: qr.ok,
      reconnected: false,
      ...(qr.ok
        ? {
            ...(qr.qrImageBase64 ? { qrImageBase64: qr.qrImageBase64 } : {}),
            ...(qr.qrUrl ? { qrUrl: qr.qrUrl } : {}),
            ...(qr.qrAscii ? { qrAscii: qr.qrAscii } : {}),
            ...(qr.operationId ? { operationId: qr.operationId } : {}),
          }
        : { error: "error" in qr ? qr.error : "QR_FAILED" }),
      health: this.getWeChatEnvoyHealthSnapshot(),
    };
  }

  getWeChatEnvoyOverview(): {
    configured: boolean;
    pollerRunning: boolean;
    health: WeChatEnvoyHealthSnapshot;
    config: Omit<ReturnType<WeChatEnvoyPoller["getConfig"]>, "apiToken"> & { hasToken: boolean };
    whitelistedGroups: string[];
    pendingGroupDigests: GroupScribeDigestCard[];
    publicConciergeQueue: OpsPublicConciergeItem[];
    recentThreads: EnvoyPeerSession[];
  } {
    const cfg = this.ctx.wechatEnvoyPoller.getConfig();
    const { apiToken, ...restCfg } = cfg;
    return {
      configured: this.ctx.wechatEnvoyClient.isConfigured(),
      pollerRunning: this.ctx.wechatEnvoyPoller.isRunning(),
      health: this.getWeChatEnvoyHealthSnapshot(),
      config: { ...restCfg, hasToken: Boolean(apiToken) },
      whitelistedGroups: this.ctx.groupScribe.getWhitelistedGroupIds(),
      pendingGroupDigests: this.ctx.groupScribe.listDigests({ status: "pending_approval" }),
      publicConciergeQueue: this.ctx.opsDomain().getPublicConciergeQueue(),
      recentThreads: this.ctx.wechatEnvoyCoordinator.listThreads(8),
    };
  }

  async pollWeChatEnvoyOnce(): Promise<WeChatEnvoyPollCycleResult> {
    return this.ctx.wechatEnvoyPoller.runCycleOnce();
  }

  updateWeChatEnvoyAllowlist(patch: {
    addGroupId?: string;
    removeGroupId?: string;
    addDmPeerId?: string;
    removeDmPeerId?: string;
    dmPolicy?: WeChatEnvoyDmPolicy;
    groupPolicy?: WeChatEnvoyGroupPolicy;
  }) {
    const cur = this.ctx.wechatEnvoyPoller.getConfig();
    const groups = new Set(cur.allowedGroupIds);
    const dms = new Set(cur.allowedDmPeerIds);
    if (patch.addGroupId?.trim()) {
      groups.add(patch.addGroupId.trim());
      this.ctx.groupScribe.addWhitelistedGroup(patch.addGroupId.trim());
    }
    if (patch.removeGroupId?.trim()) {
      groups.delete(patch.removeGroupId.trim());
      this.ctx.groupScribe.removeWhitelistedGroup(patch.removeGroupId.trim());
    }
    if (patch.addDmPeerId?.trim()) dms.add(patch.addDmPeerId.trim());
    if (patch.removeDmPeerId?.trim()) dms.delete(patch.removeDmPeerId.trim());
    this.ctx.wechatEnvoyPoller.updateConfig({
      allowedGroupIds: Array.from(groups),
      allowedDmPeerIds: Array.from(dms),
      ...(patch.dmPolicy ? { dmPolicy: patch.dmPolicy } : {}),
      ...(patch.groupPolicy ? { groupPolicy: patch.groupPolicy } : {}),
    });
    return this.getWeChatEnvoyOverview();
  }

  async distillGroupScribeDigest(input: {
    groupId: string;
    groupName?: string;
    projectKey?: string;
    ownerAliases?: string[];
  }): Promise<GroupScribeDigestCard> {
    return this.ctx.groupScribe.distillGroupDigest(input);
  }

  decideGroupScribeDigest(input: {
    digestId: string;
    decision: "approve" | "dismiss";
  }): {
    ok: boolean;
    decision: "approve" | "dismiss";
    digest: GroupScribeDigestCard;
    writtenCommitments?: number;
    writtenRelationships?: number;
    message: string;
  } {
    if (input.decision === "approve") {
      const res = this.ctx.groupScribe.approveDigest(input.digestId, this.ctx.ledger, this.ctx.nowIsoFn());
      return {
        ok: true,
        decision: "approve",
        digest: res.digest,
        writtenCommitments: res.writtenCommitments,
        writtenRelationships: res.writtenRelationships,
        message: res.idempotent
          ? `群纪要（${res.digest.digestId}）此前已入账，无需重复写入。`
          : `已批准群纪要「${res.digest.groupName}」（${res.digest.digestId}），写入待办 ${res.writtenCommitments} 项、更新人脉画像 ${res.writtenRelationships} 人。`,
      };
    }
    const dis = this.ctx.groupScribe.dismissDigest(input.digestId, this.ctx.nowIsoFn());
    return { ok: true, decision: "dismiss", digest: dis.digest, message: `已忽略群纪要「${dis.digest.groupName}」（${dis.digest.digestId}），未写入账本。` };
  }
  async executeWeChatEnvoyToolAction(input: {
    action:
      | "status"
      | "poll_now"
      | "relogin"
      | "list_threads"
      | "steer_peer"
      | "distill_group"
      | "approve_digest"
      | "dismiss_digest"
      | "update_allowlist"
      | "set_group_mode"
      | "reply_public_visitor";
    peerQuery?: string;
    directive?: string;
    immediateMessage?: string;
    groupId?: string;
    groupName?: string;
    projectKey?: string;
    etiquetteMode?: ManagedGroupProfile["etiquetteMode"];
    digestId?: string;
    addGroupId?: string;
    removeGroupId?: string;
    addDmPeerId?: string;
    removeDmPeerId?: string;
    sessionId?: string;
    publicAction?: OpsPublicConciergeDecision["action"];
    ownerReply?: string;
  }): Promise<Record<string, unknown>> {
    if (input.action === "status") {
      const liveStatus = this.ctx.wechatEnvoyClient.isConfigured()
        ? await this.ctx.wechatEnvoyClient.getStatus()
        : { ok: false, skipped: true };
      return { ok: true, ...this.getWeChatEnvoyOverview(), sidecarStatus: liveStatus };
    }
    if (input.action === "poll_now") {
      return { ok: true, cycle: await this.pollWeChatEnvoyOnce(), ...this.getWeChatEnvoyOverview() };
    }
    if (input.action === "relogin") {
      return this.triggerWeChatEnvoyRelogin({ mode: "auto" });
    }
    if (input.action === "list_threads") {
      return { ok: true, threads: this.ctx.wechatEnvoyCoordinator.listThreads(15) };
    }
    if (input.action === "steer_peer") {
      return this.ctx.wechatEnvoyCoordinator.steerPeer({
        ...(input.peerQuery ? { peerQuery: input.peerQuery } : {}),
        ...(input.directive ? { directive: input.directive } : {}),
        ...(input.immediateMessage ? { immediateMessage: input.immediateMessage } : {}),
      });
    }
    if (input.action === "distill_group") {
      const gid = String(input.groupId ?? "").trim() || this.ctx.groupScribe.getWhitelistedGroupIds()[0] || "";
      if (!gid) return { ok: false, errorCode: "MISSING_GROUP_ID", message: "请指定白名单群聊 ID（如 xxx@chatroom）。" };
      const card = await this.distillGroupScribeDigest({
        groupId: gid,
        ...(input.groupName ? { groupName: input.groupName } : {}),
        ...(input.projectKey ? { projectKey: input.projectKey } : {}),
      });
      return { ok: true, digest: card };
    }
    if (input.action === "approve_digest" || input.action === "dismiss_digest") {
      const did =
        String(input.digestId ?? "").trim() ||
        this.ctx.groupScribe.listDigests({ status: "pending_approval" })[0]?.digestId ||
        "";
      if (!did) return { ok: false, errorCode: "NO_PENDING_DIGEST", message: "当前没有待审批的群纪要卡片。" };
      return this.decideGroupScribeDigest({
        digestId: did,
        decision: input.action === "approve_digest" ? "approve" : "dismiss",
      });
    }
    if (input.action === "update_allowlist") {
      return {
        ok: true,
        ...this.updateWeChatEnvoyAllowlist({
          ...(input.addGroupId ? { addGroupId: input.addGroupId } : {}),
          ...(input.removeGroupId ? { removeGroupId: input.removeGroupId } : {}),
          ...(input.addDmPeerId ? { addDmPeerId: input.addDmPeerId } : {}),
          ...(input.removeDmPeerId ? { removeDmPeerId: input.removeDmPeerId } : {}),
        }),
      };
    }

    if (input.action === "set_group_mode") {
      const gid = String(input.groupId ?? "").trim() || this.ctx.wechatEnvoyPoller.listManagedGroups()[0]?.groupId || "";
      const mode = input.etiquetteMode === "external_project" ? "external_project" : "friends_liaison";
      const updated = gid ? this.ctx.wechatEnvoyPoller.setManagedGroupMode(gid, mode, "owner_confirmed") : undefined;
      if (!updated) return { ok: false, errorCode: "GROUP_NOT_FOUND", message: "未找到需要切换礼仪模式的托管群聊。" };
      return { ok: true, managedGroup: updated };
    }

    if (input.action === "reply_public_visitor") {
      const sid =
        String(input.sessionId ?? "").trim() ||
        this.ctx.opsDomain().getPublicConciergeQueue()[0]?.sessionId ||
        "";
      if (!sid) return { ok: false, errorCode: "NO_PUBLIC_VISITOR", message: "当前没有待处理的官网访客咨询。" };
      return this.ctx.opsDomain().replyPublicConcierge({
        sessionId: sid,
        action: input.publicAction ?? "approve_reply",
        ...(input.ownerReply ? { ownerReply: input.ownerReply } : {}),
      });
    }
    return { ok: false, errorCode: `UNKNOWN_ENVOY_ACTION:${String(input.action)}` };
  }

  async autoDistillGroupScribeTick(opts?: {
    minUnarchivedCount?: number;
    maxAgeMs?: number;
    nowMs?: number;
  }): Promise<GroupScribeDigestCard[]> {
    return this.ctx.groupScribe.autoDistillReadyGroups(opts);
  }

  async handleAirTokenShortcut(text: string): Promise<{ handled: boolean; reply?: string }> {
    return this.ctx.airtokenOpsMethods.handleShortcut(text);
  }

  async executeAirTokenOpsToolAction(input: AirTokenOpsToolInput): Promise<Record<string, unknown>> {
    return this.ctx.airtokenOpsMethods.executeAction(input);
  }

  private resolveAvatarWorkspaceImage(botId: string, rawRelPath: string): { ok: true; buf: Buffer; absPath: string } | { ok: false; errorCode: string; error: string } {
    const cleanRel = rawRelPath.trim().replace(/^workspace(?:-base64)?:/i, "").replace(/^[/\\]+/, "");
    if (!cleanRel) return { ok: false, errorCode: "MISSING_IMAGE_PATH", error: "缺少工作区图片路径" };
    const wsRoot = path.resolve(this.ctx.opts.resolveBotWorkspace?.(botId) ?? path.join(this.ctx.opts.dataDir, "workspaces", botId || "default"));
    if (!fs.existsSync(wsRoot)) return { ok: false, errorCode: "WORKSPACE_NOT_FOUND", error: "工作区目录不存在" };
    const wsReal = fs.realpathSync(wsRoot);
    const candidate = path.resolve(wsReal, cleanRel);
    if (!candidate.startsWith(wsReal + path.sep) || !fs.existsSync(candidate)) {
      return { ok: false, errorCode: "INVALID_WORKSPACE_PATH", error: "图片路径不存在或越出工作区安全边界" };
    }
    const targetReal = fs.realpathSync(candidate);
    if (!targetReal.startsWith(wsReal + path.sep) || !fs.statSync(targetReal).isFile()) {
      return { ok: false, errorCode: "INVALID_WORKSPACE_PATH", error: "拒绝读取工作区外的符号链接或目录" };
    }
    const buf = fs.readFileSync(targetReal);
    if (!buf.length || buf.length > 20 * 1024 * 1024) {
      return { ok: false, errorCode: "INVALID_IMAGE_SIZE", error: "图片文件为空或超过 20MB 上限" };
    }
    return { ok: true, buf, absPath: targetReal };
  }

  private stageAvatarDeliverables(botId: string, state: AvatarStudioState): { workspacePortraitPath?: string; workspacePoseSheetPath?: string } {
    const wsRoot = this.ctx.opts.resolveBotWorkspace?.(botId) ?? path.join(this.ctx.opts.dataDir, "workspaces", botId || "default");
    if (!this.ctx.opts.resolveBotWorkspace && !fs.existsSync(wsRoot)) return {};
    const portraitSrc = this.ctx.avatarStudio.resolveAssetFile(state.activeId, "portrait");
    const posesSrc = this.ctx.avatarStudio.resolveAssetFile(state.activeId, "poses");
    if (!portraitSrc && !posesSrc) return {};
    const mediaDir = path.join(path.resolve(wsRoot), "media");
    fs.mkdirSync(mediaDir, { recursive: true });
    const out: { workspacePortraitPath?: string; workspacePoseSheetPath?: string } = {};
    if (portraitSrc) {
      const rel = `media/avatar-${state.activeId}-portrait.png`;
      fs.copyFileSync(portraitSrc, path.join(path.resolve(wsRoot), rel));
      out.workspacePortraitPath = rel;
    }
    if (posesSrc) {
      const rel = `media/avatar-${state.activeId}-poses.png`;
      fs.copyFileSync(posesSrc, path.join(path.resolve(wsRoot), rel));
      out.workspacePoseSheetPath = rel;
    }
    return out;
  }

  async executeAvatarStudioOp(params: {
    botId?: string;
    subAction?: string;
    args?: Record<string, unknown>;
  }): Promise<Record<string, unknown>> {
    const botId = String(params.botId ?? "default").trim() || "default";
    const args = params.args ?? {};
    const subAction = String(params.subAction ?? args.subAction ?? "list").trim().toLowerCase();
    const summarizePack = (p: AvatarStudioState["activePack"]) => ({
      id: p.id, name: p.name, kind: p.kind, schemaVersion: p.schemaVersion ?? "visor_v1", about: p.about,
      accentColor: p.accentColor, eyeStyle: p.eyeStyle, motionPersonality: p.motionPersonality,
    });
    if (subAction === "list") {
      const st = this.ctx.avatarStudio.listState();
      return {
        ok: true, action: "list", activeId: st.activeId, activePack: summarizePack(st.activePack),
        imageModelReady: st.imageModelReady, activeImageModel: st.activeImageModel, imageModelSource: st.imageModelSource,
        packs: st.packs.map(summarizePack),
      };
    }
    const pickStr = (...vals: unknown[]) => vals.find((v) => typeof v === "string" && v.trim()) as string | undefined;
    const rawName = pickStr(args.avatarName, args.name, args.title)?.trim();
    const rawPrompt = pickStr(args.prompt, args.customText, args.summary)?.trim() ?? "";
    const stylePatch = {
      ...(typeof args.accentColor === "string" ? { accentColor: args.accentColor } : {}),
      ...(typeof args.eyeStyle === "string" ? { eyeStyle: args.eyeStyle as AvatarEyeStyle } : {}),
      ...(typeof args.eyeColor === "string" ? { eyeColor: args.eyeColor } : {}),
      ...(typeof args.glowColor === "string" ? { glowColor: args.glowColor } : {}),
      ...(typeof args.auraHue === "number" ? { auraHue: args.auraHue } : {}),
      ...(typeof args.motionPersonality === "string" ? { motionPersonality: args.motionPersonality as AvatarMotionPersonality } : {}),
    };
    try {
      if (subAction === "generate") {
        if (!rawPrompt) return { ok: false, errorCode: "MISSING_PROMPT", error: "请提供形象风格描述 prompt" };
        const refPath = pickStr(args.docPath, args.workspaceFile, args.referencePath);
        const referenceImages: Buffer[] = [];
        if (refPath) {
          const ref = this.resolveAvatarWorkspaceImage(botId, refPath);
          if (!ref.ok) return ref;
          referenceImages.push(ref.buf);
        }
        const res = await this.ctx.avatarStudio.generateFromBlank({
          ...(rawName ? { name: rawName } : {}),
          prompt: rawPrompt,
          ...(typeof args.model === "string" ? { model: args.model } : {}),
          ...(referenceImages.length > 0 ? { referenceImages } : {}),
          ...stylePatch,
        });
        const files = this.stageAvatarDeliverables(botId, res.state);
        return { ok: true, action: "generate", activeId: res.state.activeId, pack: summarizePack(res.pack), wireProtocol: res.wireProtocol, warnings: res.warnings, ...files };
      }
      if (subAction === "import") {
        const wsPath = pickStr(args.docPath, args.workspaceFile, args.filePath);
        let dataBase64 = typeof args.dataBase64 === "string" ? args.dataBase64.trim() : "";
        if (wsPath) {
          const resolved = this.resolveAvatarWorkspaceImage(botId, wsPath);
          if (!resolved.ok) return resolved;
          dataBase64 = resolved.buf.toString("base64");
        }
        if (!dataBase64) return { ok: false, errorCode: "MISSING_IMAGE_DATA", error: "请提供工作区图片路径 docPath 或 dataBase64" };
        const rawLayout = pickStr(args.layout, args.targetKind);
        const layout = rawLayout === "grid_3x3" || rawLayout === "grid_3x2" || rawLayout === "single" ? (rawLayout as PoseSheetLayoutMode) : undefined;
        const res = await this.ctx.avatarStudio.importFromImageAsync({
          ...(rawName ? { name: rawName } : {}),
          dataBase64,
          ...(layout ? { layout } : {}),
          ...(rawPrompt ? { stylePrompt: rawPrompt } : {}),
          ...stylePatch,
        });
        const files = this.stageAvatarDeliverables(botId, res.state);
        return { ok: true, action: "import", activeId: res.state.activeId, pack: summarizePack(res.pack), warnings: res.warnings, ...files };
      }
      if (subAction === "activate") {
        const q = pickStr(args.avatarId, args.id, args.slug, args.targetKind, args.title, args.name)?.replace(/^custom:/, "").trim() ?? "";
        if (!q) return { ok: false, errorCode: "MISSING_AVATAR_ID", error: "请提供要切换的形象 ID 或名称" };
        const packs = this.ctx.avatarStudio.listPacks();
        const qLow = q.toLowerCase();
        const target = packs.find((p) => p.id === q) ?? packs.find((p) => p.name.toLowerCase() === qLow) ?? packs.find((p) => p.name.toLowerCase().includes(qLow) || p.id.toLowerCase().includes(qLow));
        if (!target) return { ok: false, errorCode: "AVATAR_NOT_FOUND", error: `未找到形象: ${q}` };
        const state = this.ctx.avatarStudio.setActivePack(target.id);
        const files = this.stageAvatarDeliverables(botId, state);
        return { ok: true, action: "activate", activeId: state.activeId, pack: summarizePack(state.activePack), ...files };
      }
      if (subAction === "customize") {
        const id = pickStr(args.avatarId, args.id, args.slug)?.replace(/^custom:/, "").trim() || this.ctx.avatarStudio.getActiveId();
        const res = this.ctx.avatarStudio.updatePackAppearance({ id, ...(rawName ? { name: rawName } : {}), ...stylePatch });
        return { ok: true, action: "customize", activeId: res.state.activeId, pack: summarizePack(res.pack) };
      }
      if (subAction === "delete") {
        const id = pickStr(args.avatarId, args.id, args.slug)?.replace(/^custom:/, "").trim() ?? "";
        if (!id) return { ok: false, errorCode: "MISSING_AVATAR_ID", error: "请提供要删除的自定义形象 ID" };
        const state = this.ctx.avatarStudio.deletePack(id);
        return { ok: true, action: "delete", activeId: state.activeId, packsCount: state.packs.length };
      }
      return { ok: false, errorCode: `UNKNOWN_AVATAR_SUBACTION:${subAction}` };
    } catch (e) {
      return { ok: false, errorCode: "AVATAR_STUDIO_ERROR", error: (e as Error).message };
    }
  }

  async executeThinkTankOp(subAction: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const act = String(subAction || "weekly_brief").trim();
    if (act === "list_sparks" || act === "weekly_brief") {
      const limit = typeof args.limit === "number" ? args.limit : 6;
      return this.ctx.thinkTank.listPoolAndWeeklyBrief(limit);
    }
    if (act === "capture_spark") {
      const targetKind = String(args.targetKind ?? "insight_essay") as OpsTopicSparkTargetKind;
      const sourceKind = String(args.sourceKind ?? "sugent_chat") as OpsTopicSparkSourceKind;
      return this.ctx.thinkTank.captureSpark({
        title: String(args.title ?? "").trim(),
        ...(typeof args.counterIntuitiveHook === "string" ? { counterIntuitiveHook: args.counterIntuitiveHook } : {}),
        ...(typeof args.evidenceAnchor === "string" ? { evidenceAnchor: args.evidenceAnchor } : {}),
        ...(typeof args.ownerTake === "string" ? { ownerTake: args.ownerTake } : {}),
        sourceKind,
        targetKind,
        ...(typeof args.sourceRef === "string" ? { sourceRef: args.sourceRef } : {}),
      });
    }
    if (act === "select_spark") {
      return this.ctx.thinkTank.selectAndAnnotateSpark({
        sparkId: String(args.sparkId ?? "").trim(),
        ...(typeof args.ownerTake === "string" ? { ownerTake: args.ownerTake } : {}),
        ...(typeof args.targetKind === "string" ? { targetKind: args.targetKind as OpsTopicSparkTargetKind } : {}),
        ...(args.status === "spark" || args.status === "selected" || args.status === "archived" ? { status: args.status } : {}),
        ...(args.promoteToProposal === true ? { promoteToProposal: true } : {}),
      });
    }
    if (act === "propose_draft") {
      const rawKind = String(args.targetKind ?? args.kind ?? "insight_essay");
      const kind =
        rawKind === "tombstone" || rawKind === "radio_log" || rawKind === "axiom_patch" || rawKind === "insight_essay"
          ? rawKind
          : "insight_essay";
      return this.ctx.thinkTank.proposeDraft({
        kind,
        ...(typeof args.slug === "string" ? { slug: args.slug } : {}),
        title: String(args.title ?? "").trim(),
        ...(typeof args.markdownBody === "string" ? { markdownBody: args.markdownBody } : {}),
        ...(typeof args.carbonVerdict === "string" ? { carbonVerdict: args.carbonVerdict } : {}),
        ...(typeof args.siliconAnalysis === "string" ? { siliconAnalysis: args.siliconAnalysis } : {}),
        ...(typeof args.sparkId === "string" ? { sourceSparkId: args.sparkId } : {}),
      });
    }
    if (act === "publish_confirmed") {
      return this.ctx.thinkTank.publishConfirmed({
        targetIdOrSlug: String(args.slug ?? args.sparkId ?? args.proposalId ?? "").trim(),
        ownerConfirmedHash: String(args.ownerConfirmedHash ?? "").trim(),
      });
    }
    return { ok: false, errorCode: `UNKNOWN_THINK_TANK_SUBACTION:${act}` };
  }
}