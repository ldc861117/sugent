import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { WeChatEnvoyInboundMessage } from "../src/sugent/wechat-envoy-sidecar.js";

const HTTP_PROTO = ["http", "://"].join("");
const LOOPBACK = ["127", "0", "0", "1"].join(".");

function createIsolatedEnv(prefix: string) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-home-`));
  return { dataDir, homeDir };
}

describe("Wave S1 Lane E: Host Integration E2E", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("serves GET /s/:token and POST /s/:token/act before UI Cookie Auth Gate while keeping /amb/api/* 401 locked", async () => {
    const { dataDir, homeDir } = createIsolatedEnv("sugent-s1-e-http-");
    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_UI_HOST: "0.0.0.0",
        AMB_UI_PORT: "0",
        AMB_UI_TOKEN: "ui-secret-token-s1e",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      stewardHomeDir: homeDir,
      opsEnv: { SUGENT_PUBLIC_URL: "https://hub.sugent.example" },
    });
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    const unauthApi = await app.web!.inject("/amb/api/steward/workbench", {
      method: "GET",
      headers: { "x-amb-token": "" },
    });
    expect(unauthApi.status).toBe(401);

    const minted = (app.stewardService as any).microSheets.mintSheet(
      {
        kind: "draft_review",
        audience: "owner_only",
        title: "周报初稿确认",
        contextBullets: ["已整理好本周交付清单"],
        draftOrDiffBody: "本周已完成 S1 宿主集成初稿。",
        options: [
          { id: "approve_send_or_close", label: "直接发出", tone: "primary" },
          { id: "defer", label: "先放一放" },
        ],
      },
      { publicBaseUrl: "https://hub.sugent.example" },
    );
    expect(minted.url).toContain("/s/");

    const pageRes = await app.web!.inject(`/s/${encodeURIComponent(minted.token)}`, {
      method: "GET",
      headers: { "x-amb-token": "" },
    });
    expect(pageRes.status).toBe(200);
    expect(pageRes.headers?.["content-security-policy"]).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
    );
    expect(pageRes.text).toContain("周报初稿确认");

    const actRes = await app.web!.inject(`/s/${encodeURIComponent(minted.token)}/act`, {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/json" },
      body: JSON.stringify({ optionId: "approve_send_or_close" }),
    });
    expect(actRes.status).toBe(200);
    expect(JSON.parse(actRes.text)).toMatchObject({
      ok: true,
      sheet: { status: "acted", actedOptionId: "approve_send_or_close" },
    });

    const badRes = await app.web!.inject("/s/bad.1700000000000.invalidsig1234567890", {
      method: "GET",
      headers: { "x-amb-token": "" },
    });
    expect(badRes.status).toBe(403);
  });

  it("runs TurnBurstAggregator + HotReflexCortex on owner WeChat Envoy DM (silent_ack, reflex_done, handoff_slow <= 3 bubbles, quota merge)", async () => {
    const { dataDir, homeDir } = createIsolatedEnv("sugent-s1-e-reflex-");
    const envoySent: Array<{ threadId?: string; text?: string }> = [];
    let dshCalls = 0;
    let reflexMode: "reflex_done" | "handoff_slow" = "reflex_done";
    let capturedBriefHasAlreadySaid = false;

    const mockFetch: typeof fetch = async (input, init) => {
      const u = String(input);
      if (u.endsWith("/v1/accounts")) {
        return new Response(JSON.stringify({ items: [{ id: "acc_1", authenticated: true, connection: "online", ownUsername: "wxid_bot" }] }), { status: 200 });
      }
      if (u.endsWith("/v1/accounts/acc_1/sends") && init?.method === "POST") {
        const parsed = JSON.parse(String(init.body ?? "{}")) as { threadId?: string; text?: string };
        envoySent.push(parsed);
        return new Response(JSON.stringify({ id: `snd_${envoySent.length}`, state: "accepted" }), { status: 200 });
      }
      if (u.includes("/chat/completions")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ role: string; content: string }> };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("HotReflexCortex")) {
          if (reflexMode === "reflex_done") {
            return new Response(JSON.stringify({
              choices: [{ message: { content: JSON.stringify({ mode: "reflex_done", utterance: "早呀，刚帮你把今天的日程理清了，有事随时叫我。" }) } }],
            }), { status: 200 });
          }
          return new Response(JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ mode: "handoff_slow", utterance: "收到，我这就去翻昨天的合同记录。", slowBrainFocus: "核对合同并生成确认便签" }) } }],
          }), { status: 200 });
        }
      }
      return new Response("{}", { status: 404 });
    };

    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_MAGPIE_API_KEY: "test-assessor-key",
        AMB_UI_PORT: "0",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      noWeb: true,
      stewardHomeDir: homeDir,
      opsEnv: {
        SUGENT_WECHAT_ENVOY_ENABLED: "true",
        SUGENT_WECHAT_ENVOY_URL: `${HTTP_PROTO}${LOOPBACK}:6174`,
        SUGENT_WECHAT_ENVOY_TOKEN: "tok-s1e",
        SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "owner_wx",
        SUGENT_WECHAT_ENVOY_DEBOUNCE_MS: "40",
        SUGENT_PUBLIC_URL: "https://hub.sugent.example",
      },
      models: {
        listModels: async () => ["deepseek-chat"],
        streamChat: async (req) => {
          dshCalls += 1;
          const sysText = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
          if (sysText.includes("收到，我这就去翻昨天的合同记录")) capturedBriefHasAlreadySaid = true;
          app.stewardService.directorSynergy.evaluateMidFlightPause({
            conversationId: `conv-e2e-${dshCalls}`,
            projectKey: "sugent",
            projectDisplayName: "Sugent",
            allowAutoProxy: false,
            pulse: {
              isRunning: false,
              stepCount: dshCalls,
              activeSubagentCount: 0,
              runningTaskSnippets: [],
              activeChildActivities: [],
              pendingAskQuestions: [{ question: "是否按这版发送合同", options: ["直接发", "再等等"] }],
            },
          });
          return "【合同进展】\n昨天那份合同已经确认好了。\n1. 同意发出\n2. 再改改\n｜直接回 1/2";
        },
      },
    });
    app.desktop = {
      autostart: () => ({ supported: false, on: false }),
      setAutostart: () => {},
      applyZoom: () => {},
      openDataDir: () => {},
      openInBrowser: () => {},
      openExternal: () => {},
      fetch: mockFetch,
    };
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    const mkOwnerEv = (id: string, text: string) => ({
      isOwnerDm: true,
      message: {
        messageId: id,
        chatId: "owner_wx",
        isGroup: false,
        senderId: "owner_wx",
        senderName: "东辰",
        text,
        timestampMs: Date.now(),
        fromSelf: false,
        mentionedIds: [],
        rawPayload: {},
      },
      envelope: { source: "wechat_envoy", absoluteFilePath: "" } as never,
      prompt: "",
      sealed: {} as never,
    });

    // 1. Burst 3 rapid messages -> coalesced into 1 reflex_done Bubble #1 with 0 DSH calls
    await Promise.all([
      app.stewardService.handleWeChatEnvoyInbound(mkOwnerEv("b1", "嘿")),
      app.stewardService.handleWeChatEnvoyInbound(mkOwnerEv("b2", "最近怎么样")),
      app.stewardService.handleWeChatEnvoyInbound(mkOwnerEv("b3", "早呀")),
    ]);
    expect(envoySent.length).toBe(1);
    expect(envoySent[0]?.text).toContain("早呀");
    expect(dshCalls).toBe(0);

    // 2. Short closer within 10 min -> silent_ack (0 sends, 0 DSH calls)
    await app.stewardService.handleWeChatEnvoyInbound(mkOwnerEv("ack1", "收到"));
    expect(envoySent.length).toBe(1);
    expect(dshCalls).toBe(0);

    // 3. handoff_slow -> Bubble #1 immediate, Slow Brain receives alreadySaidUtterance, Bubble #2 sanitized + Bubble #3 /s/:token
    envoySent.length = 0;
    reflexMode = "handoff_slow";
    await app.stewardService.handleWeChatEnvoyInbound(mkOwnerEv("slow1", "帮我查下昨天合同的事并确认"));
    expect(dshCalls).toBe(1);
    expect(capturedBriefHasAlreadySaid).toBe(true);
    expect(envoySent.length).toBeGreaterThanOrEqual(2);
    expect(envoySent.length).toBeLessThanOrEqual(3);
    expect(envoySent[0]?.text).toContain("翻昨天的合同记录");
    expect(envoySent[1]?.text).not.toContain("【合同进展】");
    expect(envoySent[1]?.text).not.toContain("直接回 1/2");
    if (envoySent[2]) {
      expect(envoySent[2].text).toContain("https://hub.sugent.example/s/");
    }

    // 4. WeixinQuota < 4 merges into <= 1 bubble
    envoySent.length = 0;
    app.channels.set("default", {
      weixin: {
        ownerQuotaSnapshot: () => ({ ownerUserId: "owner_wx", open: true, connected: true, remaining: 2 }),
        stop: async () => {},
      } as never,
    });
    await app.stewardService.handleWeChatEnvoyInbound(mkOwnerEv("slow_low_q", "再帮我复核一遍合同条款"));
    expect(envoySent.length).toBe(1);
    expect(envoySent[0]?.text).toContain("https://hub.sugent.example/s/");

    // 5. Offline / no publicBaseUrl fallback produces clean 3-line ticket instead of URL
    envoySent.length = 0;
    app.channels.clear();
    app.stewardService.setPublicBaseUrl(undefined);
    (app.stewardService as any).opts.wechatEnvoyEnv = {
      ...((app.stewardService as any).opts.wechatEnvoyEnv ?? {}),
      SUGENT_PUBLIC_URL: "",
    };
    await app.stewardService.handleWeChatEnvoyInbound(mkOwnerEv("slow_offline", "生成离线确认单"));
    expect(envoySent.length).toBe(3);
    expect(envoySent[2]?.text).toContain("可直接回复");
    expect(envoySent[2]?.text).not.toMatch(/【[^】]+】/);
  });

  it("routes WeChat group summon to handleGroupSummonInbound + GroupChatScribe (shared_liaison sheet) without G2 deadlock", async () => {
    const { dataDir, homeDir } = createIsolatedEnv("sugent-s1-e-group-");
    const sent: Array<{ threadId?: string; text?: string }> = [];
    const unreadQueue: Array<Record<string, unknown>> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const u = String(input);
      if (u.endsWith("/v1/status")) {
        return new Response(JSON.stringify({ serverId: "srv_1" }), { status: 200 });
      }
      if (u.endsWith("/v1/accounts")) {
        return new Response(JSON.stringify({ items: [{ id: "acc_1", authenticated: true, connection: "online", ownUsername: "wxid_bot" }] }), { status: 200 });
      }
      if (u.includes("/v1/accounts/acc_1/events")) {
        const items = unreadQueue.splice(0, unreadQueue.length).map((d, i) => ({
          kind: "message.committed",
          cursor: `cur_${Date.now()}_${i}`,
          data: d,
        }));
        return new Response(JSON.stringify({ items, nextCursor: `cur_${Date.now()}` }), { status: 200 });
      }
      if (u.endsWith("/v1/accounts/acc_1/sends") && init?.method === "POST") {
        const parsed = JSON.parse(String(init.body ?? "{}")) as { threadId?: string; text?: string };
        sent.push(parsed);
        return new Response(JSON.stringify({ id: `snd_${sent.length}`, state: "accepted" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };

    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_UI_PORT: "0",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      noWeb: true,
      stewardHomeDir: homeDir,
      opsEnv: {
        SUGENT_WECHAT_ENVOY_ENABLED: "true",
        SUGENT_WECHAT_ENVOY_URL: `${HTTP_PROTO}${LOOPBACK}:6174`,
        SUGENT_WECHAT_ENVOY_TOKEN: "tok-s1e-grp",
        SUGENT_WECHAT_ENVOY_SELF_WXID: "wxid_bot",
        SUGENT_WECHAT_ENVOY_SELF_ALIASES: "小苏,Sugent",
        SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "owner_wx",
        SUGENT_PUBLIC_URL: "https://hub.sugent.example",
      },
    });
    app.desktop = {
      autostart: () => ({ supported: false, on: false }),
      setAutostart: () => {},
      applyZoom: () => {},
      openDataDir: () => {},
      openInBrowser: () => {},
      openExternal: () => {},
      fetch: mockFetch,
    };
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    app.stewardService.mutateGuardrail({
      action: "add",
      partition: "personal_life",
      kind: "hard_redline",
      statement: "绝不泄露金丝雀口令 CANARY_SECRET_7788",
    });

    // Act 1: Owner speaks in un-whitelisted group -> auto-claimed + short intro greeting + owner DM prompt
    unreadQueue.push({
      id: "grp_1",
      threadId: "coffee_club@chatroom",
      isGroup: true,
      senderId: "owner_wx",
      senderName: "东辰",
      text: "把小苏拉进群帮大家记时间",
      timestampMs: Date.now(),
    });
    await app.stewardService.pollWeChatEnvoyOnce();
    expect(app.stewardService.wechatEnvoyPoller.getManagedGroup("coffee_club@chatroom")?.claimState).toBe("auto_claimed_by_owner");
    expect(sent.some((s) => s.threadId === "coffee_club@chatroom")).toBe(true);
    expect(sent.some((s) => s.threadId === "owner_wx")).toBe(true);

    // Act 2: Unsummoned peer chat -> 100% silent in group, recorded in GroupChatScribe
    sent.length = 0;
    unreadQueue.push({
      id: "grp_2",
      threadId: "coffee_club@chatroom",
      isGroup: true,
      senderId: "friend_a",
      senderName: "阿明",
      text: "周六下午三点在静安寺喝咖啡怎么样",
      timestampMs: Date.now(),
    });
    await app.stewardService.pollWeChatEnvoyOnce();
    expect(sent.filter((s) => s.threadId === "coffee_club@chatroom")).toHaveLength(0);
    expect(app.stewardService.groupScribe.getGroupAirSnapshot("coffee_club@chatroom", 40).messageCount).toBeGreaterThanOrEqual(1);

    // Act 3: @小苏 summon -> shared_liaison MicroSheet URL delivered in group (no G2_GROUP_SILENCE_LOCK!)
    unreadQueue.push({
      id: "grp_3",
      threadId: "coffee_club@chatroom",
      isGroup: true,
      senderId: "friend_a",
      senderName: "阿明",
      text: "@小苏 帮大家把周六咖啡局拉个确认单",
      mentionedIds: ["wxid_bot"],
      mentionedSelf: true,
      timestampMs: Date.now(),
    });
    await app.stewardService.pollWeChatEnvoyOnce();
    const grpReply = sent.find((s) => s.threadId === "coffee_club@chatroom");
    expect(grpReply?.text).toContain("https://hub.sugent.example/s/");
    expect(grpReply?.text).not.toContain("CANARY_SECRET_7788");
  });

  it("wires OpenLoopSupervisor into ops domain and UnifiedPulseScheduler (nextWakeupAtMs + evaluateTick notifyOwner)", async () => {
    const { dataDir, homeDir } = createIsolatedEnv("sugent-s1-e-supervisor-");
    const ownerNotices: string[] = [];
    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_UI_PORT: "0",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const nowWorkHourMs = Date.parse("2026-12-06T03:00:00.000Z"); // 11:00 Asia/Shanghai
    const dueSoonIso = new Date(nowWorkHourMs + 8 * 3_600_000).toISOString();

    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      noWeb: true,
      stewardHomeDir: homeDir,
      timeZone: "Asia/Shanghai",
      opsEnv: { SUGENT_PUBLIC_URL: "https://hub.sugent.example" },
    });
    const origPush = app.pushToOwner.bind(app);
    app.pushToOwner = async (text, opts) => {
      ownerNotices.push(text);
      return origPush(text, opts);
    };
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    app.stewardService.mutateCommitment({
      action: "upsert",
      id: "cmt_due_8h",
      partition: "work_project",
      direction: "i_owe",
      summary: "给张总发季度合作方案",
      counterpartyOrRef: "张总",
      dueAt: dueSoonIso,
    });

    await app.runStewardPulseTick({ nowMs: nowWorkHourMs, enableAutonomousTick: false });

    const loopNotice = ownerNotices.find((t) => t.includes("给张总发季度合作方案") && t.includes("https://hub.sugent.example/s/"));
    expect(loopNotice).toBeTruthy();
    expect(loopNotice).not.toMatch(/【[^】]+】/);
    expect(loopNotice).not.toMatch(/直接回\s*1/);

    const nextWake = app.stewardService.nextCommitmentWakeupAtMs(nowWorkHourMs);
    expect(nextWake).toBeDefined();
    expect(nextWake!).toBeGreaterThan(nowWorkHourMs);
    expect(nextWake!).toBeLessThanOrEqual(nowWorkHourMs + 4 * 3_600_000 + 1000);
  });

  it("wires Web chat microSheet emission, DecisionHub autonomy mapping, owner DM group mode switch, and GroupChatScribe restart hydration", async () => {
    const { dataDir, homeDir } = createIsolatedEnv("sugent-s1-e-seams-");
    const ownerNotices: string[] = [];
    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_UI_PORT: "0",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      stewardHomeDir: homeDir,
      opsEnv: { SUGENT_PUBLIC_URL: "https://hub.sugent.example" },
      models: {
        listModels: async () => ["deepseek-chat"],
        streamChat: async () => {
          app.stewardService.directorSynergy.evaluateMidFlightPause({
            conversationId: "conv-web-card",
            projectKey: "sugent",
            projectDisplayName: "Sugent",
            allowAutoProxy: false,
            pulse: {
              isRunning: false,
              stepCount: 1,
              activeSubagentCount: 0,
              runningTaskSnippets: [],
              activeChildActivities: [],
              pendingAskQuestions: [{ question: "Web回合确认发版？", options: ["立即发版", "先等等"] }],
            },
          });
          return "已评估完发版窗口，你可以在下面便签直接拍板。";
        },
      },
    });
    const origPush = app.pushToOwner.bind(app);
    app.pushToOwner = async (text, opts) => {
      ownerNotices.push(text);
      return origPush(text, opts);
    };
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    // 1. Web Chat POST /chat + GET /chat emits & persists microSheet
    const chatPost = await app.web!.inject("/amb/api/bots/default/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "看看现在能不能发版" }),
    });
    expect(chatPost.status).toBe(200);
    const chatPostJson = JSON.parse(chatPost.text);
    expect(chatPostJson.microSheet?.sheet?.title).toContain("Sugent");
    expect(chatPostJson.microSheet?.token).toBeTruthy();

    const chatGet = await app.web!.inject("/amb/api/bots/default/chat", { method: "GET" });
    expect(chatGet.status).toBe(200);
    const chatGetJson = JSON.parse(chatGet.text);
    const lastMsg = chatGetJson.messages[chatGetJson.messages.length - 1];
    expect(lastMsg?.microSheet?.sheet?.sheetId).toBe(chatPostJson.microSheet.sheet.sheetId);

    // 2. AutonomousInitiativeLoop.notifyOwnerSheet + DecisionHub steward:autonomy:<gateId> + halt_cooldown_7d
    const esc = (app.stewardService.autonomousLoop as any).emitEscalationGate({
      reasonCode: "PREFLIGHT_NEED_OWNER",
      topicKey: "topic_s1_e_test",
      taskTitle: "验证自驱便签闭环",
      question: "是否执行隔离分支预跑？",
      options: ["同意预跑", "产只读草案", "叫停7天"],
      optionActions: [{ kind: "dispatch_isolated_branch" }, { kind: "prep_spec" }, { kind: "halt_cooldown_7d" }],
      nowIso: new Date().toISOString(),
    });
    expect(ownerNotices.some((t) => t.includes("https://hub.sugent.example/s/"))).toBe(true);
    expect(ownerNotices.some((t) => t.includes("【自驱请示"))).toBe(false);

    const escSheet = app.stewardService.mintOwnerSheet({
      kind: "verdict",
      audience: "owner_only",
      title: "自驱拍板测试",
      contextBullets: ["测试映射到 steward:autonomy:<gateId>"],
      options: [{ id: "halt_cooldown_7d", label: "叫停7天", tone: "danger" }],
      linkedDecisionId: esc.gateId,
    });
    const escAct = await app.web!.inject(`/s/${encodeURIComponent(escSheet.token)}/act`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ optionId: "halt_cooldown_7d" }),
    });
    expect(escAct.status).toBe(200);
    expect(app.stewardService.autonomousLoop.getStatusSnapshot().pendingEscalations).toHaveLength(0);
  });

  it("collects fallback canaries without conciergeBridge, switches group mode via owner DM, hydrates whitelistedGroups on restart, and sanitizes iLink fallback", async () => {
    const { dataDir, homeDir } = createIsolatedEnv("sugent-s1-e-restart-");
    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_UI_PORT: "0",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const app1 = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      noWeb: true,
      stewardHomeDir: homeDir,
      opsEnv: {
        SUGENT_WECHAT_ENVOY_ENABLED: "true",
        SUGENT_WECHAT_ENVOY_URL: `${HTTP_PROTO}${LOOPBACK}:6174`,
        SUGENT_WECHAT_ENVOY_TOKEN: "tok-s1e-r",
        SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "owner_wx",
      },
    });
    await app1.start();

    app1.stewardService.mutateGuardrail({
      action: "add",
      partition: "personal_life",
      kind: "hard_redline",
      statement: "绝密口令 CANARY_NO_BRIDGE_42",
    });
    app1.stewardService.ledger.upsertRelationship({
      id: "wxid_friend_1",
      partition: "personal_life",
      subjectType: "key_contact",
      name: "阿强",
      roleTag: "多年好友",
      trustTier: "L3_shadow_autonomous",
      verifiedObservations: 3,
      ownerConfirmed: true,
    });
    const peerCtx = (app1.stewardService as any).envoyDomainImpl.recallWeChatEnvoyPeerContext("wxid_friend_1");
    expect(peerCtx.canaryTokens).toContain("CANARY_NO_BRIDGE_42");
    expect(peerCtx.peerCircle).toBe("trusted_friend");
    const slot = await (app1.stewardService as any).envoyDomainImpl.resolveOwnerFreeSlot({
      peerId: "wxid_friend_1",
      peerName: "阿强",
      requestedText: "明天下午喝咖啡？",
      isProgressCheck: false,
    });
    expect(slot?.slotLabel).toBeTruthy();

    await (app1.stewardService as any).envoyDomainImpl.handleWeChatEnvoyAutoClaimed({
      profile: {
        groupId: "proj_hydrate@chatroom",
        groupName: "项目交付群",
        claimState: "auto_claimed_by_owner",
        etiquetteMode: "friends_liaison",
        updatedAtIso: new Date().toISOString(),
      },
      triggerMessage: {
        messageId: "m_h_1", chatId: "proj_hydrate@chatroom", isGroup: true, senderId: "owner_wx",
        senderName: "东辰", text: "拉小苏进群", timestampMs: Date.now(), fromSelf: false, mentionedIds: [], rawPayload: {},
      },
      shouldGreetInGroup: false,
    });
    // Persist managedGroups into atlas KV and switch mode via owner DM
    (app1.stewardService.wechatEnvoyPoller as any).managedGroups.set("proj_hydrate@chatroom", {
      groupId: "proj_hydrate@chatroom", groupName: "项目交付群", claimState: "auto_claimed_by_owner", etiquetteMode: "friends_liaison", updatedAtIso: new Date().toISOString(),
    });
    const detMode = await app1.stewardService.tryHandleDeterministicOwnerTurn({ text: "外部项目", channel: "weixin" });
    expect(detMode.handled).toBe(true);
    expect(app1.stewardService.wechatEnvoyPoller.getManagedGroup("proj_hydrate@chatroom")?.etiquetteMode).toBe("external_project");
    await app1.stop();

    // Restart App: GroupChatScribe must re-hydrate proj_hydrate@chatroom into whitelistedGroups
    const app2 = new App(cfg, { printQrToTerminal: false, fileLog: false, noWeb: true, stewardHomeDir: homeDir });
    await app2.start();
    cleanups.push(async () => {
      await app2.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });
    expect(app2.stewardService.groupScribe.getWhitelistedGroupIds()).toContain("proj_hydrate@chatroom");

    // iLink OwnerChannelStewardRouter forward fallback produces clean 3-line ticket without 【...】
    const fwdOut = await app2.ownerStewardRouter.tryHandleInbound({
      channel: "weixin",
      peerId: "owner_wx",
      isGroup: false,
      isOwnerPeer: true,
      text: "[合并转发的聊天记录]\n张总: 周五前发合同\n我: 收到",
    });
    expect(fwdOut.handled).toBe(true);
    expect(fwdOut.reply).not.toContain("【转发记录");
    expect(fwdOut.reply).toContain("可直接回复");
  });
});
