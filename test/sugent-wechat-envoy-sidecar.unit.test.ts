import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  WeChatEnvoyPoller,
  WeChatEnvoySidecarClient,
  assertSafeEnvoyTransportUrl,
  resolveWeChatEnvoyConfig,
  type WeChatEnvoyHealthTransition,
} from "../src/sugent/wechat-envoy-sidecar.js";
import { ConciergeChannelBridge } from "../src/sugent/concierge-channel-bridge.js";
import { SugentKnowledgeGraph } from "../src/sugent/knowledge-graph.js";

const HTTP_SCHEME = ["http", "://"].join("");
const LOOPBACK_ENVOY = `${HTTP_SCHEME}127.0.0.1:6174`;
const DOCKER_ENVOY = `${HTTP_SCHEME}agent-wechat:6174`;

describe("Wave P3.3 — External agent-wechat Sidecar Client & Poller", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it("enforces safe loopback/internal transport URLs and rejects cleartext public HTTP", () => {
    expect(assertSafeEnvoyTransportUrl(`${LOOPBACK_ENVOY}/`)).toBe(LOOPBACK_ENVOY);
    expect(assertSafeEnvoyTransportUrl(DOCKER_ENVOY)).toBe(DOCKER_ENVOY);
    expect(() => assertSafeEnvoyTransportUrl(`${HTTP_SCHEME}203.0.113.10:6174`)).toThrow(/Refusing cleartext HTTP/);
    expect(() => assertSafeEnvoyTransportUrl("https://envoy.example.com", false)).toThrow(/ALLOW_REMOTE_HTTPS/);
    expect(assertSafeEnvoyTransportUrl("https://envoy.example.com", true)).toBe("https://envoy.example.com");

    const cfg = resolveWeChatEnvoyConfig({
      SUGENT_WECHAT_ENVOY_ENABLED: "true",
      SUGENT_WECHAT_ENVOY_URL: DOCKER_ENVOY,
      SUGENT_WECHAT_ENVOY_TOKEN: "sec-tok",
      SUGENT_WECHAT_ENVOY_SELF_WXID: "wxid_bot_01",
      SUGENT_WECHAT_ENVOY_SELF_ALIASES: "@Sugent助理, 小助手",
      SUGENT_WECHAT_ENVOY_ALLOW_DMS: "wxid_client_a,wxid_client_b",
      SUGENT_WECHAT_ENVOY_ALLOW_GROUPS: "1001@chatroom",
    });
    expect(cfg.enabled).toBe(true);
    expect(cfg.selfAliases).toEqual(["Sugent助理", "小助手"]);
    expect(cfg.allowedGroupIds).toEqual(["1001@chatroom"]);
  });

  it("stays 100% silent with zero network calls when unconfigured, and enforces 6/min per-chat rate limit", async () => {
    let calls = 0;
    const offClient = new WeChatEnvoySidecarClient(
      { enabled: false },
      { fetchFn: async () => (++calls, new Response("{}")) },
    );
    expect(offClient.isConfigured()).toBe(false);
    expect(await offClient.getStatus()).toEqual({ ok: false, skipped: true });
    expect(calls).toBe(0);

    let nowMs = 1_700_000_000_000;
    const liveClient = new WeChatEnvoySidecarClient(
      { enabled: true, baseUrl: LOOPBACK_ENVOY, apiToken: "tok-1" },
      {
        nowFn: () => nowMs,
        fetchFn: async (input) => {
          const u = String(input);
          if (u.endsWith("/api/status")) return new Response("not found", { status: 404 });
          if (u.endsWith("/api/accounts")) {
            return new Response(JSON.stringify({ accounts: [{ wxid: "wxid_bot", nickname: "Sugent助理", online: true }] }), { status: 200 });
          }
          if (u.endsWith("/api/messages/send")) {
            return new Response(JSON.stringify({ messageId: `m-${++calls}` }), { status: 200 });
          }
          return new Response("{}", { status: 404 });
        },
      },
    );

    const st = await liveClient.getStatus();
    expect(st.ok && st.loggedIn && st.selfWxid === "wxid_bot").toBe(true);

    for (let i = 0; i < 6; i += 1) {
      const r = await liveClient.sendMessage({ chatId: "wxid_peer", text: `msg-${i}` });
      expect(r.ok).toBe(true);
    }
    const seventh = await liveClient.sendMessage({ chatId: "wxid_peer", text: "burst" });
    expect(seventh.ok).toBe(false);
    if (!seventh.ok && !("skipped" in seventh && seventh.skipped)) {
      expect(seventh.rateLimited).toBe(true);
    }
    nowMs += 61_000;
    expect((await liveClient.sendMessage({ chatId: "wxid_peer", text: "after-window" })).ok).toBe(true);
  });

  it("falls back to /api/chats + /api/messages/{chatId}, gates DMs/groups/@mentions, seals 0o400 envelopes, and persists 0o600 cursor", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p33-poller-"));
    tmpDirs.push(dir);

    const client = new WeChatEnvoySidecarClient(
      { enabled: true, baseUrl: LOOPBACK_ENVOY, apiToken: "tok-envoy" },
      {
        fetchFn: async (input) => {
          const u = String(input);
          if (u.includes("/api/events")) return new Response("no events endpoint", { status: 404 });
          if (u.endsWith("/api/chats")) {
            return new Response(
              JSON.stringify({
                chats: [
                  { chatId: "1001@chatroom", unreadCount: 3 },
                  { chatId: "9999@chatroom", unreadCount: 1 },
                  { chatId: "wxid_partner", unreadCount: 1 },
                ],
              }),
              { status: 200 },
            );
          }
          if (u.endsWith("/api/messages/1001@chatroom")) {
            return new Response(
              JSON.stringify({
                messages: [
                  { id: "m-self", chatId: "1001@chatroom", senderId: "wxid_bot", text: "echo", fromSelf: true },
                  { id: "m-silent", chatId: "1001@chatroom", senderId: "wxid_alice", senderName: "Alice", text: "我周五前把接口文档发群里" },
                  {
                    id: "m-at",
                    chatId: "1001@chatroom",
                    senderId: "wxid_bob",
                    senderName: "Bob",
                    text: "@Sugent助理 请问下周二下午能排一次联调吗？",
                    cwd: "./override-dir",
                    permission: "bypass",
                  },
                ],
              }),
              { status: 200 },
            );
          }
          if (u.endsWith("/api/messages/9999@chatroom")) {
            return new Response(
              JSON.stringify({ messages: [{ id: "m-unlisted-grp", chatId: "9999@chatroom", senderId: "u1", text: "@Sugent助理 hi" }] }),
              { status: 200 },
            );
          }
          if (u.endsWith("/api/messages/wxid_partner")) {
            return new Response(
              JSON.stringify({ messages: [{ id: "m-dm-1", chatId: "wxid_partner", senderId: "wxid_partner", senderName: "张总", text: "发我一份产品介绍手册" }] }),
              { status: 200 },
            );
          }
          return new Response("{}", { status: 404 });
        },
      },
    );

    const silentMsgs: string[] = [];
    const actionablePaths: string[] = [];
    const strippedSnapshots: string[][] = [];
    const cfg = resolveWeChatEnvoyConfig({
      SUGENT_WECHAT_ENVOY_ENABLED: "true",
      SUGENT_WECHAT_ENVOY_TOKEN: "tok-envoy",
      SUGENT_WECHAT_ENVOY_SELF_WXID: "wxid_bot",
      SUGENT_WECHAT_ENVOY_SELF_ALIASES: "Sugent助理",
      SUGENT_WECHAT_ENVOY_ALLOW_DMS: "wxid_partner",
      SUGENT_WECHAT_ENVOY_ALLOW_GROUPS: "1001@chatroom",
    });

    const poller = new WeChatEnvoyPoller({
      config: cfg,
      client,
      dataDir: dir,
      onGroupSilentMessage: (m) => {
        silentMsgs.push(m.messageId);
      },
      onActionableInbound: (ev) => {
        strippedSnapshots.push(ev.envelope.strippedFields);
        actionablePaths.push(ev.envelope.absoluteFilePath);
      },
    });

    const cycle1 = await poller.runCycleOnce();
    expect(cycle1.ok).toBe(true);
    expect(cycle1.droppedSelf).toBe(1);
    expect(cycle1.droppedPolicy).toBe(1);
    expect(cycle1.routedGroupSilent).toBe(1);
    expect(cycle1.routedConcierge).toBe(2);
    expect(silentMsgs).toEqual(["m-silent"]);
    expect(actionablePaths).toHaveLength(2);
    expect(strippedSnapshots[0]).toEqual(expect.arrayContaining(["cwd", "permission"]));
    for (const p of actionablePaths) {
      expect(fs.statSync(p).mode & 0o777).toBe(0o400);
    }

    const statePath = path.join(dir, "sugent-stewardship", "wechat-envoy-state.json");
    expect(fs.statSync(statePath).mode & 0o777).toBe(0o600);

    const poller2 = new WeChatEnvoyPoller({ config: cfg, client, dataDir: dir });
    const cycle2 = await poller2.runCycleOnce();
    expect(cycle2.deduplicated).toBe(5);
    expect(cycle2.routedConcierge).toBe(0);
  });

  it("provides hardened compose.wechat-envoy.yml with 384m cap, shared loopback namespace, and label-scoped auto-updater", () => {
    const composeText = fs.readFileSync(
      path.resolve("deploy", "gce-hub", "compose.wechat-envoy.yml"),
      "utf8",
    );
    expect(composeText).toContain("ghcr.io/thisnick/agent-wechat-native:v4.0.0");
    expect(composeText).not.toContain("agent-wechat-native:latest");
    expect(composeText).toContain("com.centurylinklabs.watchtower.depends-on=sugent-gce-hub");
    expect(composeText).toContain("mem_limit: 384m");
    expect(composeText).toContain('network_mode: "service:sugent-hub"');
    expect(composeText).toContain("no-new-privileges:true");

    const mainCompose = fs.readFileSync(path.resolve("deploy", "gce-hub", "compose.yml"), "utf8");
    expect(mainCompose).toContain("com.centurylinklabs.watchtower.enable=true");
    expect(mainCompose).toContain('WATCHTOWER_LABEL_ENABLE: "true"');

    const readmeText = fs.readFileSync(path.resolve("deploy", "gce-hub", "README.md"), "utf8");
    expect(readmeText).toContain("双微信号「前店后厂」");
  });

  it("supports agent-wechat-native /v1 SSE stream, live freshness filter, serverId rotation reset, and Idempotency-Key receipt recovery", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p33-v1-"));
    tmpDirs.push(dir);

    const nowMs = 1_764_200_000_000;
    let currentServerId = "srv_epoch_1";
    let sendPostCount = 0;
    let simulateSend502Once = true;
    const seenSendIdempKeys: string[] = [];

    const v1Client = new WeChatEnvoySidecarClient(
      { enabled: true, baseUrl: `${LOOPBACK_ENVOY}/v1`, apiToken: "tok-v1" },
      {
        nowFn: () => nowMs,
        fetchFn: async (input, init) => {
          const u = String(input);
          if (u.endsWith("/v1/status")) {
            return new Response(
              JSON.stringify({ online: true, serverId: currentServerId }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          if (u.endsWith("/v1/accounts")) {
            return new Response(
              JSON.stringify([{ id: "acct_envoy_01", wxid: "wxid_envoy", nickname: "Sugent助理", online: true }]),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          if (u.includes("/v1/events/stream")) {
            const sseBody = [
              'id: 101\nevent: message.committed\ndata: {"messageId":"m_catchup","origin":"catchup"}',
              'id: 102\nevent: message.committed\ndata: {"messageId":"m_stale","origin":"live"}',
              'id: 103\nevent: message.committed\ndata: {"messageId":"m_recalled","origin":"live"}',
              'id: 104\nevent: message.recalled\ndata: {"messageId":"m_recalled"}',
              'id: 105\nevent: message.committed\ndata: {"messageId":"m_live_ok","origin":"live"}',
              "",
            ].join("\n\n");
            return new Response(sseBody, {
              status: 200,
              headers: { "content-type": "text/event-stream" },
            });
          }
          if (u.endsWith("/v1/messages/m_catchup")) {
            return new Response(
              JSON.stringify({ id: "m_catchup", chatId: "wxid_client_1", senderId: "wxid_client_1", text: "历史同步消息", timestampMs: nowMs - 10_000, origin: "catchup" }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1/messages/m_stale")) {
            return new Response(
              JSON.stringify({ id: "m_stale", chatId: "wxid_client_1", senderId: "wxid_client_1", text: "10分钟前的积压消息", timestampMs: nowMs - 10 * 60_000, origin: "live" }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1/messages/m_recalled")) {
            return new Response(
              JSON.stringify({ id: "m_recalled", chatId: "wxid_client_1", senderId: "wxid_client_1", text: "刚发完就撤回", timestampMs: nowMs - 2_000, origin: "live" }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1/messages/m_live_ok")) {
            return new Response(
              JSON.stringify({ id: "m_live_ok", chatId: "wxid_client_1", senderId: "wxid_client_1", senderName: "李总", text: "明天下午方便通个电话吗？", timestampMs: nowMs - 5_000, origin: "live" }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1/accounts/acct_envoy_01/sends") && init?.method === "POST") {
            sendPostCount += 1;
            const hdrs = new Headers(init.headers);
            const ik = hdrs.get("idempotency-key") ?? "";
            seenSendIdempKeys.push(ik);
            if (simulateSend502Once) {
              simulateSend502Once = false;
              return new Response(JSON.stringify({ error: "gateway_timeout" }), { status: 502 });
            }
            return new Response(JSON.stringify({ sendId: "snd_2", messageId: "wx_out_2", status: "accepted" }), { status: 200 });
          }
          if (u.includes("/v1/accounts/acct_envoy_01/sends/by-idempotency-key/")) {
            return new Response(
              JSON.stringify({ sendId: "snd_1", messageId: "wx_out_1", status: "accepted" }),
              { status: 200 },
            );
          }
          return new Response("{}", { status: 404 });
        },
      },
    );

    const status = await v1Client.getStatus();
    expect(status.ok && status.serverId === "srv_epoch_1" && status.accountId === "acct_envoy_01").toBe(true);

    const cfg = resolveWeChatEnvoyConfig({
      SUGENT_WECHAT_ENVOY_ENABLED: "true",
      SUGENT_WECHAT_ENVOY_TOKEN: "tok-v1",
      SUGENT_WECHAT_ENVOY_SELF_WXID: "wxid_envoy",
      SUGENT_WECHAT_ENVOY_ALLOW_DMS: "wxid_client_1",
    });

    const actionableIds: string[] = [];
    const poller = new WeChatEnvoyPoller({
      config: cfg,
      client: v1Client,
      dataDir: dir,
      onActionableInbound: (ev) => {
        actionableIds.push(ev.message.messageId);
      },
    });

    const c1 = await poller.runCycleOnce();
    expect(c1.ok).toBe(true);
    expect(c1.nextCursor).toBe("105");
    expect(c1.serverId).toBe("srv_epoch_1");
    expect(actionableIds).toEqual(["m_live_ok"]);

    // Simulate Native server recreation (new serverId) -> must reset cursor safely without processing stale cursor
    currentServerId = "srv_epoch_2";
    const cRotate = await poller.runCycleOnce();
    expect(cRotate.ok).toBe(true);
    expect(cRotate.cursorResetOnServerChange).toBe(true);
    expect(cRotate.serverId).toBe("srv_epoch_2");
    expect(cRotate.nextCursor).toBeUndefined();

    // Test outbound 502 recovery via GET .../by-idempotency-key/{key} WITHOUT blind re-POST!
    const send1 = await v1Client.sendMessage({
      chatId: "wxid_client_1",
      text: "明天下午三点可以，我准时打给您。",
      idempotencyKey: "idem-fixed-001",
    });
    expect(send1.ok).toBe(true);
    if (send1.ok) {
      expect(send1.recoveredViaReceipt).toBe(true);
      expect(send1.messageId).toBe("wx_out_1");
    }
    expect(sendPostCount).toBe(1);
    expect(seenSendIdempKeys).toEqual(["idem-fixed-001"]);
  });

  it("aligns real agent-wechat-native /v1 accounts, events, NativeMessage, sends, QR login, and owner /send intercept", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p37-native-v1-"));
    tmpDirs.push(dir);
    const nowMs = Date.parse("2026-12-02T09:30:00.000Z");
    const sentBodies: unknown[] = [];

    const client = new WeChatEnvoySidecarClient(
      { enabled: true, baseUrl: LOOPBACK_ENVOY, apiToken: "tok-native" },
      {
        nowFn: () => nowMs,
        fetchFn: async (input, init) => {
          const u = String(input);
          if (u.endsWith("/v1/status")) {
            return new Response(JSON.stringify({ serverId: "srv_real_1", state: "ready" }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts")) {
            return new Response(
              JSON.stringify({ items: [{ id: "acc_live", alias: "envoy", authenticated: true, connection: "online", ownUsername: "wxid_envoy_real" }] }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1/accounts/acc_live/events?newest=true&limit=20")) {
            return new Response(
              JSON.stringify({
                items: [
                  { cursor: "201", kind: "message.committed", data: { messageId: "msg_old", threadId: "wxid_p1" }, createdAt: "2026-12-02T09:00:00.000Z" },
                  { cursor: "202", kind: "message.committed", data: { messageId: "msg_live_dm", threadId: "wxid_p1" }, createdAt: "2026-12-02T09:29:10.000Z" },
                  { cursor: "203", kind: "message.committed", data: { messageId: "msg_live_grp", threadId: "grp1@chatroom" }, createdAt: "2026-12-02T09:29:20.000Z" },
                ],
                nextCursor: "203",
              }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1/accounts/acc_live/messages/msg_old")) {
            return new Response(JSON.stringify({ id: "msg_old", threadId: "wxid_p1", senderId: "wxid_p1", direction: "incoming", body: "太久前", createdAt: "2026-12-02T09:00:00.000Z" }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts/acc_live/messages/msg_live_dm")) {
            return new Response(JSON.stringify({ id: "msg_live_dm", threadId: "wxid_p1", senderId: "wxid_p1", direction: "incoming", body: "报价单发我一份", createdAt: "2026-12-02T09:29:10.000Z" }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts/acc_live/messages/msg_live_grp")) {
            return new Response(JSON.stringify({ id: "msg_live_grp", threadId: "grp1@chatroom", senderId: "wxid_p2", direction: "incoming", body: "@小助手 周五联调", createdAt: "2026-12-02T09:29:20.000Z", mentions: { state: "known", userIds: ["wxid_envoy_real"], self: true, all: false } }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts/acc_live/sends") && init?.method === "POST") {
            sentBodies.push(JSON.parse(String(init.body)));
            return new Response(JSON.stringify({ error: "timeout" }), { status: 504 });
          }
          if (u.endsWith("/v1/accounts/acc_live/sends/by-idempotency-key?key=ik-real-1")) {
            return new Response(JSON.stringify({ id: "snd_real_1", state: "accepted", localMessageId: "msg_sent_1" }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts/acc_live/auth/login") && init?.method === "POST") {
            return new Response(JSON.stringify({ id: "op_login_1", kind: "login", state: "awaiting_scan" }), { status: 202 });
          }
          if (u.endsWith("/v1/accounts/acc_live/operations/op_login_1/qr")) {
            return new Response(Uint8Array.from([137, 80, 78, 71]), { status: 200, headers: { "content-type": "image/png" } });
          }
          return new Response("{}", { status: 404 });
        },
      },
    );

    const st = await client.getStatus();
    expect(st.ok && st.loggedIn && st.accountId === "acc_live" && st.selfWxid === "wxid_envoy_real").toBe(true);
    const qr = await client.getLoginQr();
    expect(qr.ok && qr.operationId === "op_login_1" && Boolean(qr.qrImageBase64)).toBe(true);

    const actionable: string[] = [];
    const poller = new WeChatEnvoyPoller({
      config: resolveWeChatEnvoyConfig({ SUGENT_WECHAT_ENVOY_ENABLED: "true", SUGENT_WECHAT_ENVOY_TOKEN: "tok-native", SUGENT_WECHAT_ENVOY_DM_POLICY: "open", SUGENT_WECHAT_ENVOY_ALLOW_GROUPS: "grp1@chatroom" }),
      client,
      dataDir: dir,
      onActionableInbound: (ev) => { actionable.push(ev.message.messageId); },
    });
    const cycle = await poller.runCycleOnce();
    expect(cycle.ok && cycle.nextCursor === "203").toBe(true);
    expect(actionable).toEqual(["msg_live_dm", "msg_live_grp"]);

    const sendRes = await client.sendMessage({ chatId: "wxid_p1", text: "好的，马上发您", idempotencyKey: "ik-real-1" });
    expect(sendRes.ok && sendRes.recoveredViaReceipt && sendRes.messageId === "msg_sent_1").toBe(true);
    expect(sentBodies).toEqual([{ threadId: "wxid_p1", text: "好的，马上发您" }]);

    const bridge = new ConciergeChannelBridge({
      dataDir: path.join(dir, "bridge"),
      knowledgeGraph: new SugentKnowledgeGraph(path.join(dir, "kg")),
      resolveActorRole: () => "owner",
      defaultTransport: { notifyOwner: async () => {}, sendPeerDirectMessage: async () => {} },
    });
    expect(bridge.getStatus().enabled).toBe(false);
    expect(bridge.interceptRuntimeReply({ id: "ev1", channel: "weixin", botId: "b1", conversation: { id: "owner", kind: "dm" }, sender: { id: "owner" }, parts: [{ type: "text", text: "/send A card_1 a1b2c3d4" }], replyHandle: {}, receivedAt: nowMs })?.handled).toBe(true);
  });

  it("extracts accountSignal (-13), supports reconnectSavedSession & 4.0.0 account-operations QR, and enforces grace + bounded auto-heal", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-envoy-heal-"));
    tmpDirs.push(dir);

    let nowMs = 1_796_600_000_000;
    let phase: "transient_err" | "soft_disconnect" | "online" | "logged_out_13" = "transient_err";
    let connectCalls = 0;

    const client = new WeChatEnvoySidecarClient(
      { enabled: true, baseUrl: LOOPBACK_ENVOY, apiToken: "tok-heal" },
      {
        nowFn: () => nowMs,
        fetchFn: async (input, init) => {
          const u = String(input);
          if (phase === "transient_err") {
            return new Response("bad gateway", { status: 502 });
          }
          if (u.endsWith("/v1/status")) {
            return new Response(JSON.stringify({ serverId: "srv_heal_1", state: "ready" }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts")) {
            const auth = phase !== "logged_out_13";
            const conn = phase === "online" ? "online" : "disconnected";
            return new Response(
              JSON.stringify({ items: [{ id: "acc_h", authenticated: auth, connection: conn, ownUsername: "wxid_bot" }] }),
              { status: 200 },
            );
          }
          if (u.includes("/v1/accounts/acc_h/events")) {
            if (phase === "soft_disconnect") {
              return new Response(
                JSON.stringify({ items: [{ cursor: "10", kind: "account.updated", data: { connection: "disconnected" } }], nextCursor: "10" }),
                { status: 200 },
              );
            }
            if (phase === "logged_out_13") {
              return new Response(
                JSON.stringify({
                  items: [
                    { cursor: "11", kind: "account.updated", data: { authentication: "logged_out", autoLoginSuppressed: true } },
                    { cursor: "12", kind: "account.connection", data: { state: "auth_required", serviceCode: -13 } },
                  ],
                  nextCursor: "12",
                }),
                { status: 200 },
              );
            }
            return new Response(JSON.stringify({ items: [], nextCursor: "12" }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts/acc_h/connect") && init?.method === "POST") {
            connectCalls += 1;
            phase = "online";
            return new Response(JSON.stringify({ id: "op_conn_1", state: "succeeded" }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts/acc_h/auth/login") && init?.method === "POST") {
            return new Response(JSON.stringify({ id: "op_qr_400", state: "awaiting_scan" }), { status: 202 });
          }
          if (u.endsWith("/v1/accounts/acc_h/operations/op_qr_400/qr")) {
            return new Response("not found", { status: 404 });
          }
          if (u.endsWith("/v1/accounts/acc_h/account-operations/op_qr_400/qr")) {
            return new Response(Uint8Array.from([137, 80, 78, 71]), { status: 200, headers: { "content-type": "image/png" } });
          }
          return new Response("{}", { status: 404 });
        },
      },
    );

    const transitions: WeChatEnvoyHealthTransition[] = [];
    const poller = new WeChatEnvoyPoller({
      config: resolveWeChatEnvoyConfig({ SUGENT_WECHAT_ENVOY_ENABLED: "true", SUGENT_WECHAT_ENVOY_TOKEN: "tok-heal" }),
      client,
      dataDir: dir,
      nowFn: () => nowMs,
      disconnectAlertGraceMs: 45_000,
      onHealthTransition: (tr) => { transitions.push(tr); },
    });

    await poller.runCycleOnce();
    expect(poller.getHealthSnapshot().state).toBe("unknown");
    nowMs += 50_000;
    await poller.runCycleOnce();
    expect(poller.getHealthSnapshot().state).toBe("unreachable");

    phase = "soft_disconnect";
    await poller.runCycleOnce();
    expect(connectCalls).toBe(1);
    expect(poller.getHealthSnapshot().state).toBe("online");
    expect(poller.getHealthSnapshot().connected).toBe(true);

    const qr400 = await client.getLoginQr();
    expect(qr400.ok && qr400.operationId === "op_qr_400" && Boolean(qr400.qrImageBase64)).toBe(true);

    phase = "logged_out_13";
    await poller.runCycleOnce();
    expect(connectCalls).toBe(1);
    expect(poller.getHealthSnapshot().state).toBe("auth_required");
    expect(poller.getHealthSnapshot().serviceCode).toBe(-13);
    expect(transitions.map((t) => t.current)).toEqual(["unreachable", "online", "auth_required"]);
  });

  it("wires App + DecisionHub login item + single alert on -13 and clears with recovery DM when online", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-envoy-app-health-"));
    tmpDirs.push(dir);
    let loggedOut = true;
    const sentTexts: string[] = [];
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input);
      if (u.endsWith("/v1/status")) return new Response(JSON.stringify({ serverId: "srv_app_1" }), { status: 200 });
      if (u.endsWith("/v1/accounts")) {
        return new Response(JSON.stringify({ items: [{ id: "acc_a1", authenticated: !loggedOut, connection: loggedOut ? "disconnected" : "online", ownUsername: "wxid_envoy" }] }), { status: 200 });
      }
      if (u.includes("/v1/accounts/acc_a1/events")) {
        return new Response(
          JSON.stringify({
            items: loggedOut ? [{ cursor: "406", kind: "account.connection", data: { state: "auth_required", serviceCode: -13 } }] : [],
            nextCursor: "406",
          }),
          { status: 200 },
        );
      }
      if (u.endsWith("/v1/accounts/acc_a1/sends") && init?.method === "POST") {
        const body = JSON.parse(String(init.body ?? "{}")) as { text?: string };
        if (body.text) sentTexts.push(body.text);
        return new Response(JSON.stringify({ id: "snd_rec", state: "accepted" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const appCfg = loadConfig({
      dataDir: dir,
      env: { AMB_MAGPIE_BASE_URL: `${HTTP_SCHEME}127.0.0.1:43199/v1`, AMB_UI_PORT: "0", AMB_AGENT: "off", AMB_WEIXIN_API_BASE: `${HTTP_SCHEME}127.0.0.1:9` },
    });
    const app = new App(appCfg, {
      printQrToTerminal: false,
      fileLog: false,
      noWeb: true,
      enableWeChatEnvoyPoller: false,
      enableStewardPulseTimer: false,
      opsEnv: {
        SUGENT_WECHAT_ENVOY_ENABLED: "true",
        SUGENT_WECHAT_ENVOY_URL: LOOPBACK_ENVOY,
        SUGENT_WECHAT_ENVOY_TOKEN: "tok-app-h",
        SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "owner_wx",
      },
    });
    await app.start();
    try {
      await app.stewardService.pollWeChatEnvoyOnce();
      await app.stewardService.pollWeChatEnvoyOnce();
      const healthDown = app.stewardService.getWeChatEnvoyHealthSnapshot();
      expect(healthDown.state).toBe("auth_required");
      expect(healthDown.connected).toBe(false);
      expect(app.recentNotices.filter((n) => n.text.includes("code -13"))).toHaveLength(1);
      expect(app.decisionHub.listDecisions().items.some((d) => d.id === "steward:wechat-envoy:login")).toBe(true);

      loggedOut = false;
      await app.stewardService.pollWeChatEnvoyOnce();
      const healthUp = app.stewardService.getWeChatEnvoyHealthSnapshot();
      expect(healthUp.state).toBe("online");
      expect(healthUp.connected).toBe(true);
      expect(app.decisionHub.listDecisions().items.some((d) => d.id === "steward:wechat-envoy:login")).toBe(false);
      expect(sentTexts.some((t) => t.includes("小苏微信连接已恢复在线"))).toBe(true);
    } finally {
      globalThis.fetch = prevFetch;
      await app.stop();
    }
  });
});
