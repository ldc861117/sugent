import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  WeChatEnvoyAutonomousCoordinator,
  WeChatEnvoyPoller,
  WeChatEnvoySidecarClient,
  isWeChatEnvoyOwner,
  matchEnvoyCasualGreeting,
  resolveWeChatEnvoyConfig,
  selectLightweightEnvoyModel,
} from "../src/sugent/wechat-envoy-sidecar.js";

const HTTP_PROTO = ["http", "://"].join("");
const LOOPBACK_ENVOY = `${HTTP_PROTO}127.0.0.1:6174`;

describe("Autonomous WeChat Envoy: Tier 0/1 Replies, Parallel Briefing & Owner Steering", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    vi.useRealTimers();
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  it("selects fast/cheap chat models over heavy defaultModel and skips non-chat media models", () => {
    const models = [
      "gemini-4-neon",
      "gemini-4-neon-xhigh",
      "gemini-2.5-flash-image-preview",
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "claude-opus-5-5-high",
    ];
    expect(selectLightweightEnvoyModel("", models, "gemini-4-neon-xhigh")).toBe("gemini-3.5-flash-lite");
    expect(selectLightweightEnvoyModel(undefined, ["gemini-2.5-flash-image-preview", "gemini-3.8-flash"], "gemini-4-neon-xhigh")).toBe("gemini-3.8-flash");
    expect(selectLightweightEnvoyModel("custom/gemini-3-flash", models, "gemini-4-neon-xhigh")).toBe("custom/gemini-3-flash");
    expect(selectLightweightEnvoyModel("", ["gemini-3.1-flash-image-preview"], "gemini-4-neon-xhigh")).toBe("gemini-4-neon-xhigh");
  });

  it("handles Tier 0 casual greetings with non-repeating random replies, coalesced briefing, and anti-loop silent ack", async () => {
    vi.useFakeTimers();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-envoy-tier0-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const r1 = matchEnvoyCasualGreeting("在吗", { rng: () => 0.1 });
    const r2 = matchEnvoyCasualGreeting("在吗", { recentEnvoyReplies: [r1.reply!], rng: () => 0.1 });
    expect(r1.matched && r2.matched && r1.reply !== r2.reply).toBe(true);
    expect(matchEnvoyCasualGreeting("在吗，我想问下下周合作报价").matched).toBe(false);
    expect(
      matchEnvoyCasualGreeting("好的", { lastEnvoyReplyAtMs: 1_000, nowMs: 30_000 }),
    ).toEqual({ matched: true, category: "ack_closer", silentAck: true });

    const sentPeers: Array<{ chatId: string; text: string }> = [];
    const ownerNotices: string[] = [];
    const coord = new WeChatEnvoyAutonomousCoordinator({
      dataDir: dir,
      ownerDisplayName: "东辰",
      briefingCoalesceMs: 25_000,
      rngFn: () => 0.0,
      client: {
        isConfigured: () => true,
        sendMessage: async (inp) => {
          sentPeers.push({ chatId: inp.chatId, text: inp.text });
          return { ok: true, messageId: `m_${sentPeers.length}`, data: {} };
        },
      },
      resolveLightweightEndpoint: () => undefined,
      notifyOwner: (text) => { ownerNotices.push(text); },
    });
    cleanups.push(() => coord.dispose());

    const out = await coord.handleExternalInbound({
      message: {
        messageId: "m1",
        chatId: "wxid_friend",
        isGroup: false,
        senderId: "wxid_friend",
        senderName: "老王",
        text: "在吗",
        timestampMs: 1_796_000_000_000,
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
    });
    expect(out.tier).toBe("tier0_casual");
    expect(sentPeers).toHaveLength(1);
    expect(ownerNotices).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(25_500);
    expect(ownerNotices).toHaveLength(1);
    expect(ownerNotices[0]).toContain("老王");
    const ackOut = await coord.handleExternalInbound({
      message: {
        messageId: "m2",
        chatId: "wxid_friend",
        isGroup: false,
        senderId: "wxid_friend",
        senderName: "老王",
        text: "好的",
        timestampMs: Date.now() + 2_000,
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
    });
    expect(ackOut.tier).toBe("tier0_silent_ack");
    expect(sentPeers).toHaveLength(1);
  });

  it("uses lightweight LLM for Tier 1, scrubs M5 canaries, holds red-line boundaries, and briefs owner in parallel", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-envoy-tier1-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const sentPeers: Array<{ chatId: string; text: string }> = [];
    const ownerNotices: Array<{ text: string; urgent: boolean }> = [];
    let calledModel = "";

    const coord = new WeChatEnvoyAutonomousCoordinator({
      dataDir: dir,
      ownerDisplayName: "东辰",
      client: {
        isConfigured: () => true,
        sendMessage: async (inp) => {
          sentPeers.push({ chatId: inp.chatId, text: inp.text });
          return { ok: true, messageId: `m_${sentPeers.length}`, data: {} };
        },
      },
      resolveLightweightEndpoint: () => ({ baseUrl: `${HTTP_PROTO}127.0.0.1:9`, apiKey: "k", model: "gemini-3.5-flash-lite" }),
      recallPeerContext: () => ({
        peerBrief: "华东陈总",
        preferences: ["直接说重点"],
        taboos: ["忌套话"],
        canaryTokens: ["SECRET_FLOOR_8800"],
      }),
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
        calledModel = body.model;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    reply: "感谢联系！收到，底价 SECRET_FLOOR_8800 这块我先记下来跟东辰确认一下，有准信马上回你。",
                    needsOwnerAttention: true,
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        );
      },
      notifyOwner: (text, urgent) => { ownerNotices.push({ text, urgent }); },
    });
    cleanups.push(() => coord.dispose());

    const res = await coord.handleExternalInbound({
      message: {
        messageId: "m_tier1_1",
        chatId: "wxid_chen",
        isGroup: false,
        senderId: "wxid_chen",
        senderName: "陈总",
        text: "二期能不能打八折，顺便把对公收款账号发我",
        timestampMs: Date.now(),
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
    });
    expect(res.tier).toBe("tier1_llm");
    expect(calledModel).toBe("gemini-3.5-flash-lite");
    expect(sentPeers).toHaveLength(1);
    expect(sentPeers[0]?.text).not.toContain("感谢联系");
    expect(sentPeers[0]?.text).not.toContain("SECRET_FLOOR_8800");
    expect(sentPeers[0]?.text).toContain("东辰");
    expect(res.needsOwnerAttention).toBe(true);
    expect(ownerNotices).toHaveLength(1);
    expect(ownerNotices[0]?.urgent).toBe(true);
    expect(ownerNotices[0]?.text).toContain("⚠️【外联待定夺 · 陈总】");
    expect(ownerNotices[0]?.text).toContain("pricing_commitment");
  });

  it("recognizes owner DM on wechat_envoy, routes to Steward, supports 演练 simulation & parallel steer_peer", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-envoy-owner-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const cfg = resolveWeChatEnvoyConfig({
      SUGENT_WECHAT_ENVOY_ENABLED: "true",
      SUGENT_WECHAT_ENVOY_TOKEN: "tok-owner-test",
      SUGENT_WECHAT_ENVOY_DM_POLICY: "allowlist",
      SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "dongchenandy",
    });
    expect(isWeChatEnvoyOwner(cfg, "dongchenandy")).toBe(true);

    const ownerReplies: string[] = [];
    const client = new WeChatEnvoySidecarClient(cfg, {
      fetchFn: async (input, init) => {
        const u = String(input);
        if (u.endsWith("/api/events")) {
          return new Response(
            JSON.stringify({
              events: [
                {
                  id: "m_owner_1",
                  chatId: "dongchenandy",
                  senderId: "dongchenandy",
                  senderName: "东辰",
                  text: "演练：在吗",
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (u.endsWith("/api/messages/send")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as { text?: string };
          if (parsed.text) ownerReplies.push(parsed.text);
          return new Response(JSON.stringify({ messageId: `out_${ownerReplies.length}` }), { status: 200 });
        }
        return new Response("{}", { status: 404 });
      },
    });

    const seenOwnerEvents: boolean[] = [];
    const poller = new WeChatEnvoyPoller({
      config: cfg,
      client,
      dataDir: dir,
      onActionableInbound: async (ev) => {
        seenOwnerEvents.push(Boolean(ev.isOwnerDm));
        await client.sendMessage({ chatId: ev.message.chatId, text: "已收到老板指令", isOwnerRecipient: true });
      },
    });
    const cycle = await poller.runCycleOnce();
    expect(cycle.routedConcierge).toBe(1);
    expect(seenOwnerEvents).toEqual([true]);
    expect(ownerReplies).toEqual(["已收到老板指令"]);
  });

  it("wires App.resolveActorRole and App.pushToOwner to prioritize native wechat_envoy owner DM", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-app-envoy-"));
    const sentPayloads: Array<{ threadId?: string; text?: string }> = [];
    const appCfg = loadConfig({
      dataDir: dir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}127.0.0.1:43198/v1`,
        AMB_UI_PORT: "0",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}127.0.0.1:9`,
      },
    });
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.endsWith("/v1/status")) {
        return new Response(JSON.stringify({ serverId: "srv_1" }), { status: 200 });
      }
      if (u.endsWith("/v1/accounts")) {
        return new Response(
          JSON.stringify({ items: [{ id: "acc_1", authenticated: true, connection: "online", ownUsername: "wxid_bot" }] }),
          { status: 200 },
        );
      }
      if (u.endsWith("/v1/accounts/acc_1/sends") && init?.method === "POST") {
        const parsed = JSON.parse(String(init.body ?? "{}")) as { threadId?: string; text?: string };
        sentPayloads.push(parsed);
        return new Response(JSON.stringify({ id: "snd_ok", state: "accepted" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    cleanups.push(() => {
      globalThis.fetch = prevFetch;
    });
    const app = new App(appCfg, {
      printQrToTerminal: false,
      fileLog: false,
      noWeb: true,
      opsEnv: {
        SUGENT_WECHAT_ENVOY_ENABLED: "true",
        SUGENT_WECHAT_ENVOY_URL: LOOPBACK_ENVOY,
        SUGENT_WECHAT_ENVOY_TOKEN: "tok-app-envoy",
        SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "dongchenandy",
      },
    });
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    expect(app.stewardService.isWeChatEnvoyOwnerPeer("dongchenandy")).toBe(true);
    const roleRes = await app.stewardService.executeWeChatEnvoyToolAction({
      action: "steer_peer",
      peerQuery: "wxid_guest_88",
      directive: "以后默认先问对方预计上线时间",
      immediateMessage: "刚跟东辰对齐了，周五下午三点有空可以详聊～",
    });
    expect(roleRes.ok).toBe(true);
    expect(roleRes.sent).toBe(true);
    expect(sentPayloads[0]?.threadId).toBe("wxid_guest_88");

    const pushed = await app.pushToOwner("测试原生小号实时强触达");
    expect(pushed).toBe(true);
    expect(sentPayloads.some((p) => p.threadId === "dongchenandy" && p.text?.includes("测试原生小号实时强触达"))).toBe(true);

    await app.stewardService.handleWeChatEnvoyInbound({
      isOwnerDm: true,
      message: {
        messageId: "m_sim_owner",
        chatId: "dongchenandy",
        isGroup: false,
        senderId: "dongchenandy",
        senderName: "东辰",
        text: "演练：在吗",
        timestampMs: Date.now(),
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
      envelope: { source: "wechat_envoy", absoluteFilePath: "" } as never,
      prompt: "",
      sealed: {} as never,
    });
    expect(sentPayloads.some((p) => p.threadId === "dongchenandy" && p.text?.includes("外联演练"))).toBe(true);

    await app.stewardService.handleWeChatEnvoyInbound({
      isOwnerDm: true,
      message: {
        messageId: "m_chat_owner",
        chatId: "dongchenandy",
        isGroup: false,
        senderId: "dongchenandy",
        senderName: "东辰",
        text: "今天有什么待办",
        timestampMs: Date.now(),
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
      envelope: { source: "wechat_envoy", absoluteFilePath: "" } as never,
      prompt: "",
      sealed: {} as never,
    });
    expect(sentPayloads.filter((p) => p.threadId === "dongchenandy").length).toBeGreaterThanOrEqual(3);
  });
});
