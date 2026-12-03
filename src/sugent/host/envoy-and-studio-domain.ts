import fs from "node:fs";
import path from "node:path";
import type { AirTokenOpsToolInput } from "../airtoken-ops-bridge.js";
import type { AvatarEyeStyle, AvatarMotionPersonality } from "../avatar-rig.js";
import type { PoseSheetLayoutMode } from "../avatar-pose-rig.js";
import type { AvatarStudioState } from "../avatar-studio.js";
import type { GroupScribeDigestCard } from "../group-chat-scribe.js";
import {
  buildOfflineLedgerDigest,
  type OfflineLedgerDigest,
  type PowerGuardMode,
  type PowerGuardStatus,
} from "../offline-digest-and-power-guard.js";
import type { OpsPublicConciergeDecision, OpsPublicConciergeItem, OpsTopicSparkSourceKind, OpsTopicSparkTargetKind } from "../ops-bridge-client.js";
import {
  isWeChatEnvoyOwner,
  type EnvoyPeerSession,
  type WeChatEnvoyActionableInboundEvent,
  type WeChatEnvoyDmPolicy,
  type WeChatEnvoyGroupPolicy,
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

export class StewardEnvoyAndStudioDomain {
  constructor(private readonly ctx: StewardHostCoreContext) {}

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

  recallWeChatEnvoyPeerContext(peerId: string): {
    peerBrief: string;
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
    const canaryTokens = this.ctx.opts.conciergeBridge
      ? this.ctx.opts.conciergeBridge.collectOwnerPrivateCanaryTokens(peerId)
      : [];
    return {
      peerBrief,
      preferences: rel?.preferences ? [...rel.preferences] : [],
      taboos: rel?.taboos ? [...rel.taboos] : [],
      canaryTokens,
    };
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
      let replyText: string | undefined;
      if (this.ctx.opts.onOwnerWeChatEnvoyMessage) {
        replyText = await this.ctx.opts.onOwnerWeChatEnvoyMessage({
          senderId: msg.senderId,
          senderName: msg.senderName,
          chatId: msg.chatId,
          text: msg.text,
        });
      }
      if (!replyText) {
        const out = await this.ctx.converse({ text: msg.text, callerDomain: "owner_private", channel: "weixin" });
        replyText = out.reply;
      }
      if (replyText?.trim()) {
        await this.ctx.wechatEnvoyClient.sendMessage({ chatId: msg.chatId, text: replyText.trim(), isOwnerRecipient: true });
      }
      return;
    }
    if (msg.isGroup && this.ctx.opts.conciergeBridge) {
      await this.ctx.opts.conciergeBridge.ingestWeChatEnvoyEvent(ev);
      return;
    }
    await this.ctx.wechatEnvoyCoordinator.handleExternalInbound({
      message: msg,
      sealedFilePath: ev.envelope.absoluteFilePath,
    });
  }

  getWeChatEnvoyOverview(): {
    configured: boolean;
    pollerRunning: boolean;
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
      | "list_threads"
      | "steer_peer"
      | "distill_group"
      | "approve_digest"
      | "dismiss_digest"
      | "update_allowlist"
      | "reply_public_visitor";
    peerQuery?: string;
    directive?: string;
    immediateMessage?: string;
    groupId?: string;
    groupName?: string;
    projectKey?: string;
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