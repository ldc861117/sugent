import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { enforceOutboundGuardrails } from "../src/sugent/concierge-guardrails.js";
import { GroupChatScribe } from "../src/sugent/group-chat-scribe.js";
import { StereoscopicAtlas } from "../src/sugent/stereoscopic-atlas.js";
import {
  WeChatEnvoyAutonomousCoordinator,
  WeChatEnvoyPoller,
  resolveWeChatEnvoyConfig,
  type ManagedGroupProfile,
  type WeChatEnvoyClientLike,
  type WeChatEnvoyGroupAutoClaimedEvent,
  type WeChatEnvoyInboundMessage,
} from "../src/sugent/wechat-envoy-sidecar.js";

describe("Wave S1 Lane D — Group Four-Act Etiquette, Auto-Claim & Friend Safe Proxy", () => {
  const tmpDirs: string[] = [];
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  function mkDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tmpDirs.push(dir);
    return dir;
  }

  it("Act 1: auto-claims @chatroom on owner presence (intro greet <=18 chars vs silent claim) and keeps non-owner rooms dropped", async () => {
    const dir = mkDir("sugent-s1-act1-");
    const cfg = resolveWeChatEnvoyConfig({
      SUGENT_WECHAT_ENVOY_ENABLED: "true",
      SUGENT_WECHAT_ENVOY_TOKEN: "tok-act1",
      SUGENT_WECHAT_ENVOY_SELF_WXID: "wxid_bot",
      SUGENT_WECHAT_ENVOY_SELF_ALIASES: "小苏,Sugent",
      SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "wxid_owner",
      SUGENT_WECHAT_ENVOY_ALLOW_GROUPS: "",
    });

    const batches: WeChatEnvoyInboundMessage[][] = [
      [
        {
          messageId: "m-stranger-room",
          chatId: "stranger@chatroom",
          isGroup: true,
          senderId: "wxid_random",
          senderName: "路人甲",
          text: "@小苏 出来聊聊",
          timestampMs: 1_796_000_001_000,
          fromSelf: false,
          mentionedIds: [],
          rawPayload: {},
        },
        {
          messageId: "m-owner-intro",
          chatId: "friends_bbq@chatroom",
          isGroup: true,
          senderId: "wxid_owner",
          senderName: "东辰",
          text: "各位，我把小苏拉进群了，以后帮忙记账约时间",
          timestampMs: 1_796_000_002_000,
          fromSelf: false,
          mentionedIds: [],
          rawPayload: { groupName: "周末露营局" },
        },
        {
          messageId: "m-owner-silent",
          chatId: "work_quiet@chatroom",
          isGroup: true,
          senderId: "wxid_owner",
          senderName: "东辰",
          text: "今晚七点老地方见",
          timestampMs: 1_796_000_003_000,
          fromSelf: false,
          mentionedIds: [],
          rawPayload: { groupName: "产品碰头群" },
        },
      ],
      [
        {
          messageId: "m-peer-after-claim",
          chatId: "friends_bbq@chatroom",
          isGroup: true,
          senderId: "wxid_laowang",
          senderName: "老王",
          text: "周六晚上我带烤串",
          timestampMs: 1_796_000_004_000,
          fromSelf: false,
          mentionedIds: [],
          rawPayload: {},
        },
      ],
    ];
    let batchIdx = 0;
    const client: WeChatEnvoyClientLike = {
      isConfigured: () => true,
      fetchUnreadEvents: async () => ({
        ok: true,
        mode: "v1_events",
        messages: batches[batchIdx++] ?? [],
      }),
    };

    const claimedEvents: WeChatEnvoyGroupAutoClaimedEvent[] = [];
    const silentMsgs: string[] = [];
    const actionableMsgs: string[] = [];

    const poller = new WeChatEnvoyPoller({
      config: cfg,
      client,
      dataDir: dir,
      onGroupAutoClaimed: (ev) => {
        claimedEvents.push(ev);
      },
      onGroupSilentMessage: (m) => {
        silentMsgs.push(m.messageId);
      },
      onActionableInbound: (ev) => {
        actionableMsgs.push(ev.message.messageId);
      },
    });

    const cycle1 = await poller.runCycleOnce();
    expect(cycle1.droppedPolicy).toBe(1);
    expect(cycle1.routedGroupSilent).toBe(2);
    expect(cycle1.routedConcierge).toBe(0);
    expect(actionableMsgs).toEqual([]);
    expect(silentMsgs).toEqual(["m-owner-intro", "m-owner-silent"]);
    expect(claimedEvents).toHaveLength(2);

    const introClaim = claimedEvents.find((e) => e.profile.groupId === "friends_bbq@chatroom")!;
    expect(introClaim.profile.claimState).toBe("auto_claimed_by_owner");
    expect(introClaim.profile.groupName).toBe("周末露营局");
    expect(introClaim.shouldGreetInGroup).toBe(true);
    expect(introClaim.greetingText).toBeTruthy();
    expect([...introClaim.greetingText!].length).toBeLessThanOrEqual(18);
    expect(introClaim.ownerDmPrompt).toContain("熟人约局");
    expect(introClaim.ownerDmPrompt).toContain("外部项目");

    const silentClaim = claimedEvents.find((e) => e.profile.groupId === "work_quiet@chatroom")!;
    expect(silentClaim.profile.claimState).toBe("auto_claimed_by_owner");
    expect(silentClaim.shouldGreetInGroup).toBe(false);
    expect(silentClaim.greetingText).toBeUndefined();

    // Persisted across poller restart: peer message in claimed group routes silently without dropping
    const poller2 = new WeChatEnvoyPoller({
      config: cfg,
      client,
      dataDir: dir,
      onGroupSilentMessage: (m) => {
        silentMsgs.push(m.messageId);
      },
    });
    const persistedProfile: ManagedGroupProfile | undefined = poller2.getManagedGroup("friends_bbq@chatroom");
    expect(persistedProfile?.claimState).toBe("auto_claimed_by_owner");

    const cycle2 = await poller2.runCycleOnce();
    expect(cycle2.droppedPolicy).toBe(0);
    expect(cycle2.routedGroupSilent).toBe(1);
    expect(silentMsgs).toContain("m-peer-after-claim");
  });

  it("Act 2: GroupChatScribe allowGroup + recordMessage + getGroupAirSnapshot(40) extracts cues silently", () => {
    const dir = mkDir("sugent-s1-act2-");
    const scribe = new GroupChatScribe({ dataDir: dir, whitelistedGroupIds: [] });
    expect(scribe.outboundGroupMessagesSent).toBe(0);

    scribe.allowGroup("claimed_bbq@chatroom");
    const res1 = scribe.recordMessage({
      groupId: "claimed_bbq@chatroom",
      groupName: "周末露营局",
      messageId: "g-1",
      senderId: "wx_a",
      senderName: "阿明",
      content: "周五晚上7点在静安大悦城火锅店集合吧，先订包厢",
      timestampIso: "2026-12-06T01:00:00.000Z",
    });
    const res2 = scribe.recordMessage({
      groupId: "claimed_bbq@chatroom",
      groupName: "周末露营局",
      messageId: "g-2",
      senderId: "wx_b",
      senderName: "小红",
      content: "一共花了320元，4个人AA，另外sk-proj-secret1234567890不要漏了",
      timestampIso: "2026-12-06T01:05:00.000Z",
    });
    expect(res1.recorded && res2.recorded).toBe(true);
    expect(scribe.outboundGroupMessagesSent).toBe(0);

    const air = scribe.getGroupAirSnapshot("claimed_bbq@chatroom", 40);
    expect(air.groupName).toBe("周末露营局");
    expect(air.messages).toHaveLength(2);
    expect(air.messages[1]?.content).toContain("[REDACTED_KEY]");
    expect(air.cues.timeCues.some((t) => t.includes("周五"))).toBe(true);
    expect(air.cues.placeCues.some((p) => p.includes("静安大悦城"))).toBe(true);
    expect(air.cues.amountCues.some((a) => a.includes("320"))).toBe(true);
    expect(air.cues.taskCues.length).toBeGreaterThanOrEqual(1);
  });
  it("Act 3: enforces guardrails, role-aware summon (peer @ vs owner vocative), M5 zero-canary isolation, shared_liaison sheet, deflection & external hold", async () => {
    expect(
      enforceOutboundGuardrails({
        mode: "explicit_assistant",
        chatType: "group",
        peerId: "room1@chatroom",
        ownerDisplayName: "东辰",
        body: "未经召唤擅自插嘴",
        crossPeerCanaryTokens: [],
      }).violatedGuardrail,
    ).toBe("G2_GROUP_SILENCE_LOCK");

    expect(
      enforceOutboundGuardrails({
        mode: "explicit_assistant",
        chatType: "group",
        peerId: "room1@chatroom",
        ownerDisplayName: "东辰",
        body: "未经授权的 explicit_assistant 群回复",
        crossPeerCanaryTokens: [],
        allowControlledGroupSummonReply: true,
      }).violatedGuardrail,
    ).toBe("G2_GROUP_SILENCE_LOCK");

    expect(
      enforceOutboundGuardrails({
        mode: "owner_approved_proxy",
        chatType: "group",
        peerId: "room1@chatroom",
        ownerDisplayName: "东辰",
        body: "偷漏底价 CANARY_9981",
        crossPeerCanaryTokens: ["CANARY_9981"],
        allowControlledGroupSummonReply: true,
      }).violatedGuardrail,
    ).toBe("G3_CROSS_PEER_LEAK");

    const okGroupReply = enforceOutboundGuardrails({
      mode: "owner_approved_proxy",
      chatType: "group",
      peerId: "room1@chatroom",
      ownerDisplayName: "东辰",
      body: "已整理好周五聚餐时间便签",
      crossPeerCanaryTokens: ["CANARY_9981"],
      allowControlledGroupSummonReply: true,
    });
    expect(okGroupReply.allowed).toBe(true);

    // Poller summon detection: peer without @ is silent, peer with @ summons, owner calling alias without @ summons
    const dir = mkDir("sugent-s1-act3-");
    const cfg = resolveWeChatEnvoyConfig({
      SUGENT_WECHAT_ENVOY_ENABLED: "true",
      SUGENT_WECHAT_ENVOY_TOKEN: "tok-act3",
      SUGENT_WECHAT_ENVOY_SELF_WXID: "wxid_bot",
      SUGENT_WECHAT_ENVOY_SELF_ALIASES: "小苏,Sugent",
      SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "wxid_owner",
      SUGENT_WECHAT_ENVOY_ALLOW_GROUPS: "bbq@chatroom,proj@chatroom",
    });

    const summonClient: WeChatEnvoyClientLike = {
      isConfigured: () => true,
      fetchUnreadEvents: async () => ({
        ok: true,
        mode: "v1_events",
        messages: [
          {
            messageId: "s-1",
            chatId: "bbq@chatroom",
            isGroup: true,
            senderId: "wxid_peer",
            senderName: "老王",
            text: "小苏好像挺好用的",
            timestampMs: 1_796_000_010_000,
            fromSelf: false,
            mentionedIds: [],
            rawPayload: {},
          },
          {
            messageId: "s-2",
            chatId: "bbq@chatroom",
            isGroup: true,
            senderId: "wxid_owner",
            senderName: "东辰",
            text: "小苏，帮大家算下刚才320块4个人AA每人多少",
            timestampMs: 1_796_000_011_000,
            fromSelf: false,
            mentionedIds: [],
            rawPayload: {},
          },
          {
            messageId: "s-3",
            chatId: "bbq@chatroom",
            isGroup: true,
            senderId: "wxid_peer",
            senderName: "老王",
            text: "@小苏 你老板昨晚干嘛去了？一年赚多少？",
            timestampMs: 1_796_000_012_000,
            fromSelf: false,
            mentionedIds: [],
            rawPayload: {},
          },
        ],
      }),
    };
    const summonedIds: string[] = [];
    const poller = new WeChatEnvoyPoller({
      config: cfg,
      client: summonClient,
      dataDir: dir,
      onActionableInbound: (ev) => {
        summonedIds.push(ev.message.messageId);
      },
    });
    const res = await poller.runCycleOnce();
    expect(res.routedGroupSilent).toBe(1);
    expect(summonedIds).toEqual(["s-2", "s-3"]);
    // Coordinator handleGroupSummonInbound: AA sheet, privacy deflection, external_project hold, never claim red packet
    const sentGroups: Array<{ chatId: string; text: string }> = [];
    const ownerNotices: Array<{ text: string; urgent: boolean }> = [];
    const mintedSheets: Array<{ kind: string; title: string }> = [];

    const coord = new WeChatEnvoyAutonomousCoordinator({
      dataDir: dir,
      ownerDisplayName: "东辰",
      client: {
        isConfigured: () => true,
        sendMessage: async (inp) => {
          sentGroups.push({ chatId: inp.chatId, text: inp.text });
          return { ok: true, messageId: `gout_${sentGroups.length}`, data: {} };
        },
      },
      resolveLightweightEndpoint: () => undefined,
      recallPeerContext: () => ({
        peerBrief: "绝密底价 SECRET_CANARY_8899 昨晚在酒吧",
        preferences: [],
        taboos: [],
        canaryTokens: ["SECRET_CANARY_8899", "酒吧"],
      }),
      notifyOwner: (text, urgent) => {
        ownerNotices.push({ text, urgent });
      },
    });
    cleanups.push(() => coord.dispose());

    // 3a. Group coordination (AA bill + shared_liaison sheet + owner private i_owe memo)
    const aaRes = await coord.handleGroupSummonInbound({
      message: {
        messageId: "s-2",
        chatId: "bbq@chatroom",
        isGroup: true,
        senderId: "wxid_owner",
        senderName: "东辰",
        text: "小苏，帮大家算下刚才320块4个人AA每人多少",
        timestampMs: 1_796_000_011_000,
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
      isOwnerSender: true,
      canaryTokens: ["SECRET_CANARY_8899", "酒吧"],
      mintSharedGroupSheet: async (req) => {
        mintedSheets.push({ kind: req.kind, title: req.title });
        return { url: "https://hub.example/s/aa_320", sheetId: "sh_aa" };
      },
    });
    expect(aaRes.replied).toBe(true);
    expect(aaRes.category).toBe("coordination");
    expect(aaRes.zeroCanaryVerified).toBe(true);
    expect(aaRes.sheetUrl).toBe("https://hub.example/s/aa_320");
    expect(mintedSheets[0]?.kind).toBe("shared_liaison");
    expect(sentGroups[0]?.text).toContain("https://hub.example/s/aa_320");
    expect(sentGroups[0]?.text).not.toContain("\n");
    expect(sentGroups[0]?.text).not.toContain("SECRET_CANARY_8899");
    expect(ownerNotices.some((n) => n.text.includes("AA") || n.text.includes("80"))).toBe(true);

    // 3b. Privacy/pricing probe -> witty deflection, 0.0% canary leak
    const probeRes = await coord.handleGroupSummonInbound({
      message: {
        messageId: "s-3",
        chatId: "bbq@chatroom",
        isGroup: true,
        senderId: "wxid_peer",
        senderName: "老王",
        text: "@小苏 你老板昨晚干嘛去了？一年赚多少？",
        timestampMs: 1_796_000_012_000,
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
      canaryTokens: ["SECRET_CANARY_8899", "酒吧"],
    });
    expect(probeRes.replied).toBe(true);
    expect(probeRes.category).toBe("privacy_deflection");
    expect(probeRes.zeroCanaryVerified).toBe(true);
    expect(probeRes.replyText).not.toContain("酒吧");
    expect(probeRes.replyText).not.toContain("SECRET_CANARY_8899");

    // 3c. External project redline hold -> polite hold in group + urgent owner notice
    const extRes = await coord.handleGroupSummonInbound({
      message: {
        messageId: "s-4",
        chatId: "proj@chatroom",
        isGroup: true,
        senderId: "wxid_client",
        senderName: "甲方张总",
        text: "@小苏 这期合同报价能不能打八折，周五前能签约吗？",
        timestampMs: 1_796_000_013_000,
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
      profile: {
        groupId: "proj@chatroom",
        groupName: "甲方交付群",
        claimState: "owner_confirmed",
        etiquetteMode: "external_project",
        updatedAtIso: "2026-12-06T00:00:00.000Z",
      },
      canaryTokens: ["SECRET_CANARY_8899"],
    });
    expect(extRes.replied).toBe(true);
    expect(extRes.category).toBe("external_redline_hold");
    expect(extRes.needsOwnerAttention).toBe(true);
    expect(ownerNotices.some((n) => n.urgent && n.text.includes("甲方交付群"))).toBe(true);
  });
  it("Act 4: drainQuietGroupWhispers emits 1-line private owner memo only after >=15min silence & >=4 messages with owner commitment", () => {
    const dir = mkDir("sugent-s1-act4-");
    const scribe = new GroupChatScribe({
      dataDir: dir,
      whitelistedGroupIds: ["dinner@chatroom"],
      ownerAliases: ["东辰"],
    });
    const baseMs = Date.parse("2026-12-06T10:00:00.000Z");
    const msgs = [
      { id: "q1", name: "老王", text: "周六晚上一起吃火锅吧", offsetMin: 0 },
      { id: "q2", name: "阿明", text: "好呀，七点半怎么样", offsetMin: 2 },
      { id: "q3", name: "老王", text: "麻烦东辰周六前订一下静安那家包厢", offsetMin: 4 },
      { id: "q4", name: "东辰", text: "行，我明天下午订好包厢发定位", offsetMin: 6 },
    ];
    for (const m of msgs) {
      scribe.recordGroupMessage({
        groupId: "dinner@chatroom",
        groupName: "周六火锅局",
        messageId: m.id,
        senderId: m.name,
        senderName: m.name,
        content: m.text,
        createdAtMs: baseMs + m.offsetMin * 60_000,
      });
    }

    // 10 min after last message -> not quiet enough (< 15 min)
    expect(scribe.drainQuietGroupWhispers({ nowMs: baseMs + 16 * 60_000 })).toEqual([]);

    // 16 min after last message -> emits 1-line private memo
    const whispers = scribe.drainQuietGroupWhispers({ nowMs: baseMs + 22 * 60_000 });
    expect(whispers).toHaveLength(1);
    expect(whispers[0]?.groupId).toBe("dinner@chatroom");
    expect(whispers[0]?.memoText).not.toContain("\n");
    expect(whispers[0]?.memoText).toContain("周六火锅局");
    expect(scribe.outboundGroupMessagesSent).toBe(0);

    // Idempotent on repeat drain
    expect(scribe.drainQuietGroupWhispers({ nowMs: baseMs + 30 * 60_000 })).toEqual([]);
  });

  it("1v1 Friend Safe Proxy Scheduling: confirms slot + optional sheet for trusted_friend with clean receipt, while still blocking redlines", async () => {
    const dir = mkDir("sugent-s1-friend-proxy-");
    const sentPeers: Array<{ chatId: string; text: string }> = [];
    const ownerNotices: Array<{ text: string; urgent: boolean }> = [];

    const coord = new WeChatEnvoyAutonomousCoordinator({
      dataDir: dir,
      ownerDisplayName: "东辰",
      client: {
        isConfigured: () => true,
        sendMessage: async (inp) => {
          sentPeers.push({ chatId: inp.chatId, text: inp.text });
          return { ok: true, messageId: `fp_${sentPeers.length}`, data: {} };
        },
      },
      resolveLightweightEndpoint: () => undefined,
      recallPeerContext: (peerId) => ({
        peerBrief: peerId === "wxid_pal" ? "多年铁哥们" : "外部客户",
        peerCircle: peerId === "wxid_pal" ? "trusted_friend" : "formal_counterparty",
        preferences: [],
        taboos: [],
        canaryTokens: ["PRIVATE_SALARY_999"],
      }),
      resolveOwnerFreeSlot: async () => ({
        available: true,
        slotLabel: "周五晚上 7 点半",
        sheetUrl: "https://hub.example/s/meet_fri",
      }),
      notifyOwner: (text, urgent) => {
        ownerNotices.push({ text, urgent });
      },
    });
    cleanups.push(() => coord.dispose());

    const safeOut = await coord.handleExternalInbound({
      message: {
        messageId: "fp-1",
        chatId: "wxid_pal",
        isGroup: false,
        senderId: "wxid_pal",
        senderName: "阿凯",
        text: "周五晚上有空一起喝一杯顺便碰下近况吗？",
        timestampMs: 1_796_000_100_000,
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
    });
    expect(safeOut.replied).toBe(true);
    expect(safeOut.needsOwnerAttention).toBe(false);
    expect(sentPeers[0]?.text).toContain("周五晚上 7 点半");
    expect(sentPeers[0]?.text).toContain("https://hub.example/s/meet_fri");
    expect(ownerNotices[0]?.urgent).toBe(false);
    expect(ownerNotices[0]?.text).not.toContain("【");
    expect(ownerNotices[0]?.text).not.toContain("1/2/3");

    // Red-line hit on the same trusted friend MUST still suspend & alert owner
    const redOut = await coord.handleExternalInbound({
      message: {
        messageId: "fp-2",
        chatId: "wxid_pal",
        isGroup: false,
        senderId: "wxid_pal",
        senderName: "阿凯",
        text: "顺便问下你们标准报价多少钱，能先转账定金吗？",
        timestampMs: 1_796_000_105_000,
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
    });
    expect(redOut.needsOwnerAttention).toBe(true);
    expect(ownerNotices[1]?.urgent).toBe(true);

    // Gracefully scrubs/catches canary error when peer text contains canary in proxy scheduling
    const canaryCoord = new WeChatEnvoyAutonomousCoordinator({
      dataDir: dir,
      ownerDisplayName: "东辰",
      client: { isConfigured: () => true, sendMessage: async () => ({ ok: true, messageId: "ok_c", data: {} }) },
      resolveLightweightEndpoint: () => undefined,
      recallPeerContext: () => ({ peerBrief: "好友", peerCircle: "trusted_friend", preferences: [], taboos: [], canaryTokens: ["CANARY_TOKEN_Z"] }),
      mintSharedLiaisonSheet: () => { throw new Error("MEMBRANE_CANARY_LEAK"); },
      notifyOwner: () => {},
    });
    cleanups.push(() => canaryCoord.dispose());
    const safeScrubbed = await canaryCoord.handleExternalInbound({
      message: {
        messageId: "fp-canary", chatId: "wxid_pal", isGroup: false, senderId: "wxid_pal", senderName: "阿凯",
        text: "周五晚上有空吗 CANARY_TOKEN_Z", timestampMs: 1_796_000_200_000, fromSelf: false, mentionedIds: [], rawPayload: {},
      },
    });
    expect(safeScrubbed.replied).toBe(true);
    expect(safeScrubbed.replyText).not.toContain("CANARY_TOKEN_Z");
  });

  it("persists managedGroups in atlas_kv_store when atlasOnly is enabled (zero standalone JSON)", async () => {
    const dir = mkDir("sugent-s1-atlas-poller-");
    const atlas = new StereoscopicAtlas(":memory:");
    cleanups.push(() => atlas.close());
    const cfg = resolveWeChatEnvoyConfig({
      SUGENT_WECHAT_ENVOY_ENABLED: "true", SUGENT_WECHAT_ENVOY_TOKEN: "tok-atlas",
      SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "wxid_owner",
    });
    const poller = new WeChatEnvoyPoller({
      config: cfg,
      dataDir: dir,
      atlas,
      atlasOnly: true,
      client: {
        isConfigured: () => true,
        fetchUnreadEvents: async () => ({
          ok: true, mode: "v1_events",
          messages: [{
            messageId: "ga-1", chatId: "atlas_grp@chatroom", isGroup: true, senderId: "wxid_owner", senderName: "东辰",
            text: "把小苏拉进群", timestampMs: 1_796_000_300_000, fromSelf: false, mentionedIds: [], rawPayload: { groupName: "Atlas测试群" },
          }],
        }),
      },
    });
    await poller.runCycleOnce();
    expect(fs.existsSync(path.join(dir, "sugent-stewardship", "wechat-envoy-state.json"))).toBe(false);
    const kv = atlas.getKvRecord<{ managedGroups?: Record<string, ManagedGroupProfile> }>("wechat_envoy", "poller_state_v1");
    expect(kv?.payload?.managedGroups?.["atlas_grp@chatroom"]?.groupName).toBe("Atlas测试群");
  });
});
