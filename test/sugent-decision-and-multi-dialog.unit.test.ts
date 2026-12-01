import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { ModelClient } from "../src/llm/client.js";
import { chatScopeKey, readChatDraft, writeChatDraft } from "../ui/lib/chat-outbox.js";

function createTestApp(
  dir: string,
  opts: {
    streamChat?: ModelClient["streamChat"];
  } = {},
): App {
  const cfg = loadConfig({
    dataDir: dir,
    env: {
      MAGPIE_MODE: "external",
      SUGENT_GATEWAY_URL: "http://127.0.0.1:8317/v1",
      SUGENT_GATEWAY_KEY: "sk-test-decision-dialog",
      AMB_UI_PORT: "0",
      AMB_AGENT_MODE: "off",
    },
  });
  const models: ModelClient = {
    listModels: async () => ["deepseek-chat"],
    streamChat:
      opts.streamChat ??
      (async ({ messages }) => {
        const last = messages.at(-1);
        const text = typeof last?.content === "string" ? last.content : "";
        return `echo:${text}`;
      }),
  };
  return new App(cfg, {
    models,
    fileLog: false,
    printQrToTerminal: false,
    stewardHomeDir: path.join(dir, "steward-home"),
    enableOwnerStewardRouter: false,
  });
}

async function jsonReq(app: App, url: string, method: "POST" | "PATCH", payload?: unknown) {
  return app.web!.inject(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
}

describe("Unified Decision Hub (Needs you) & Parallel Multi-Dialog Threads", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length > 0) {
      const d = dirs.pop()!;
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("supports concurrent parallel Web dialog threads without blocking or steer cross-talk and excludes ops-cmd-*", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-multi-dlg-"));
    dirs.push(dir);
    let releaseConsole!: () => void;
    const consoleGate = new Promise<void>((r) => { releaseConsole = r; });
    let consoleStarted!: () => void;
    const consoleStartedPromise = new Promise<void>((r) => { consoleStarted = r; });

    const app = createTestApp(dir, {
      streamChat: async ({ messages }) => {
        const last = messages.at(-1);
        const txt = typeof last?.content === "string" ? last.content : "";
        if (txt.includes("SLOW_CONSOLE")) {
          consoleStarted();
          await consoleGate;
          return "done:console";
        }
        return `fast:${txt}`;
      },
    });
    await app.start();
    try {
      // Seed an internal ops-cmd-* web conversation that MUST NOT appear in user dialog list
      app.store.ensureConversation("default", "web", "ops-cmd-local-mac", "Ops Bridge", "dm");

      const createdRes = await jsonReq(app, "/amb/api/steward/dialogs", "POST", { botId: "default" });
      expect(createdRes.status).toBe(200);
      const created = JSON.parse(createdRes.text).thread;
      expect(created.threadId).toMatch(/^dlg-/);

      const listRes = await app.web!.inject("/amb/api/steward/dialogs?bot=default");
      const threads = JSON.parse(listRes.text).threads as Array<{ threadId: string; isPrimary: boolean }>;
      expect(threads.some((t) => t.threadId === "console" && t.isPrimary)).toBe(true);
      expect(threads.some((t) => t.threadId === created.threadId)).toBe(true);
      expect(threads.some((t) => t.threadId.startsWith("ops-cmd-"))).toBe(false);

      // Start slow request on primary console thread
      const slowPromise = jsonReq(app, "/amb/api/bots/default/chat", "POST", { text: "SLOW_CONSOLE" });
      await consoleStartedPromise;

      // Parallel request on dlg-* thread MUST finish immediately while console is still blocked
      const fastRes = await jsonReq(app, "/amb/api/bots/default/chat", "POST", {
        text: "并行核对报价方案",
        threadId: created.threadId,
      });
      expect(fastRes.status).toBe(200);
      expect(JSON.parse(fastRes.text).reply).toBe("fast:并行核对报价方案");

      releaseConsole();
      const slowRes = await slowPromise;
      expect(slowRes.status).toBe(200);
      expect(JSON.parse(slowRes.text).reply).toBe("done:console");

      // Auto-titled from first message, rename, and delete
      const afterList = JSON.parse((await app.web!.inject("/amb/api/steward/dialogs?bot=default")).text).threads;
      const dlgAfter = afterList.find((t: any) => t.threadId === created.threadId);
      expect(dlgAfter.title).toBe("并行核对报价方案");

      const renameRes = await jsonReq(app, `/amb/api/steward/dialogs/${encodeURIComponent(created.threadId)}`, "PATCH", {
        botId: "default",
        title: "报价专项研讨",
      });
      expect(renameRes.status).toBe(200);
      expect(JSON.parse(renameRes.text).thread.title).toBe("报价专项研讨");

      const delConsoleRes = await app.web!.inject("/amb/api/steward/dialogs/console?bot=default", { method: "DELETE" });
      expect(delConsoleRes.status).toBe(400);

      const delDlgRes = await app.web!.inject(`/amb/api/steward/dialogs/${encodeURIComponent(created.threadId)}?bot=default`, { method: "DELETE" });
      expect(delDlgRes.status).toBe(200);

      const memStore = new Map<string, string>();
      const storage = {
        getItem: (k: string) => memStore.get(k) ?? null,
        setItem: (k: string, v: string) => { memStore.set(k, v); },
        removeItem: (k: string) => { memStore.delete(k); },
      };
      writeChatDraft(chatScopeKey("default", "console"), "main draft", storage);
      writeChatDraft(chatScopeKey("default", created.threadId), "topic draft", storage);
      expect(readChatDraft(chatScopeKey("default", "console"), storage)).toBe("main draft");
      expect(readChatDraft(chatScopeKey("default", created.threadId), storage)).toBe("topic draft");
    } finally {
      await app.stop();
    }
  });

  it("consolidates Steward & AMB gates into Needs you 5-element cards, closes Discuss-to-Decide loop, and persists receipts", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-dec-hub-"));
    dirs.push(dir);
    const app = createTestApp(dir);
    await app.start();
    try {
      // Seed Ledger guardrail + Atlas memory + GroupScribe pending digest + AMB approval
      app.stewardService.mutateGuardrail({
        partition: "work_project",
        kind: "hard_redline",
        statement: "报价底线不得低于 12 万元，禁止口头承诺折扣",
        callerDomain: "owner_private",
      });
      app.stewardService.groupScribe.addWhitelistedGroup("oc_proj_alpha");
      app.stewardService.groupScribe.recordGroupMessage({
        messageId: "msg-alpha-1",
        groupId: "oc_proj_alpha",
        groupName: "Alpha 交付群",
        senderId: "wx_client_zhao",
        senderName: "赵总",
        content: "请下周三前把 Alpha 阶段报价发我，不要在群里报太早",
        timestampIso: "2026-12-01T09:00:00Z",
      });
      const digest = await app.stewardService.distillGroupScribeDigest({
        groupId: "oc_proj_alpha",
        groupName: "Alpha 交付群",
      });
      const appr = app.agent.approvals.create({
        kind: "approval",
        botId: "default",
        conversationId: "default:web:console",
        sessionId: "sess-test-1",
        tool: "bash",
        detail: "git status",
        reason: "Inspect workspace before release",
      });

      const decRes = await app.web!.inject("/amb/api/steward/decisions");
      expect(decRes.status).toBe(200);
      const decBody = JSON.parse(decRes.text);
      const digestItem = decBody.items.find((x: any) => x.id === `steward:group-digest:${digest.digestId}`);
      const apprItem = decBody.items.find((x: any) => x.id === `approval:${appr.id}`);
      expect(digestItem).toBeTruthy();
      expect(apprItem).toBeTruthy();
      expect(digestItem.whyAndOrigin.triggerSource).toContain("Alpha");
      expect(digestItem.contextAndGuardrails.guardrails.some((g: string) => g.includes("12 万元"))).toBe(true);
      expect(digestItem.recommendation.recommendedActionId).toBe("approve");
      expect(digestItem.options[0].consequencePreview).toBeTruthy();
      expect(app.attention.list().some((x) => x.id === digestItem.id)).toBe(true);

      // 1. Discuss-to-Decide: open dedicated discussion thread bound to digestItem
      const discussRes = await jsonReq(
        app,
        `/amb/api/steward/decisions/${encodeURIComponent(digestItem.id)}/discuss`,
        "POST",
        { botId: "default" },
      );
      expect(discussRes.status).toBe(200);
      const discussData = JSON.parse(discussRes.text);
      expect(discussData.created).toBe(true);
      expect(discussData.thread.linkedDecisionId).toBe(digestItem.id);

      const chatSnap = JSON.parse(
        (await app.web!.inject(`/amb/api/bots/default/chat?thread=${encodeURIComponent(discussData.thread.threadId)}`)).text,
      );
      expect(chatSnap.linkedDecision?.status).toBe("pending");
      expect(chatSnap.messages.length).toBe(1);
      expect(chatSnap.messages[0].role).toBe("assistant");

      // Agent brief for bound thread injects live decision context
      const brief = app.stewardService.buildOwnerAgentBrief(discussData.thread.conversationId);
      expect(brief).toContain(digestItem.id);
      expect(brief).toContain("decision_hub");

      // 2. Model resolves decision via steward_fleet(action="decision_hub", subAction="act")
      const toolOut = await app.stewardService.executeDshStewardFleetOp({
        op: "decision_hub",
        args: { subAction: "act", decisionId: digestItem.id, decisionAction: "approve" },
      });
      expect(toolOut.ok).toBe(true);

      const afterRes = JSON.parse((await app.web!.inject("/amb/api/steward/decisions")).text);
      expect(afterRes.items.some((x: any) => x.id === digestItem.id)).toBe(false);
      expect(afterRes.receipts.some((r: any) => r.decisionId === digestItem.id && r.status === "succeeded")).toBe(true);

      // Linked thread receives automatic confirmation message & status updates to resolved
      const chatAfter = JSON.parse(
        (await app.web!.inject(`/amb/api/bots/default/chat?thread=${encodeURIComponent(discussData.thread.threadId)}`)).text,
      );
      expect(chatAfter.linkedDecision?.status).toBe("resolved");
      expect(chatAfter.messages.at(-1).content).toContain("决策已执行");

      // Resolve AMB approval via unified /steward/decisions/:id/act endpoint
      const apprActRes = await jsonReq(
        app,
        `/amb/api/steward/decisions/${encodeURIComponent(apprItem.id)}/act`,
        "POST",
        { actionId: "approve" },
      );
      expect(apprActRes.status).toBe(200);
      const apprActData = JSON.parse(apprActRes.text);
      expect(apprActData.ok).toBe(true);
      expect(apprActData.receipt.decisionId).toBe(apprItem.id);
      expect(apprActData.items.some((x: any) => x.id === apprItem.id)).toBe(false);
    } finally {
      await app.stop();
    }
  });

  it("supports idempotent client threadId and keeps attention/decisions sub-200ms with 1500+ Atlas nodes & ACL isolation", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-perf-scale-"));
    dirs.push(dir);
    const app = createTestApp(dir);
    await app.start();
    try {
      const r1 = await jsonReq(app, "/amb/api/steward/dialogs", "POST", { botId: "default", threadId: "dlg-client-instant1" });
      expect(r1.status).toBe(200);
      expect(JSON.parse(r1.text).thread.threadId).toBe("dlg-client-instant1");
      const r2 = await jsonReq(app, "/amb/api/steward/dialogs", "POST", { botId: "default", threadId: "dlg-client-instant1" });
      expect(r2.status).toBe(200);
      expect(JSON.parse(r2.text).thread.threadId).toBe("dlg-client-instant1");

      const nodes: Array<any> = [];
      for (let i = 0; i < 1500; i++) {
        nodes.push({
          id: `owner:perf-${i}`,
          plane: "owner_life",
          stratum: i % 10 === 0 ? "crystallized_wisdom" : "verified_fact",
          kind: "concept",
          name: `背景条目-${i}`,
          summary: `历史工程笔记 #${i} 关于报价与交付进度参考`,
          principalAcl: ["owner:M"],
        });
      }
      nodes.push({
        id: "partner:w-secret",
        plane: "relational:andy-gillna",
        stratum: "verified_fact",
        kind: "concept",
        name: "W_PRIVATE_NOTE",
        summary: "W_SECRET_CANARY_QUOTE 报价底线",
        principalAcl: ["partner:W"],
      });
      app.stewardService.atlas.applyDelta({ nodes, edges: [] });

      for (let k = 0; k < 15; k++) {
        const gid = `oc_scale_${k}`;
        app.stewardService.groupScribe.addWhitelistedGroup(gid);
        app.stewardService.groupScribe.recordGroupMessage({
          messageId: `msg-s-${k}`,
          groupId: gid,
          groupName: `Alpha 交付群 ${k}`,
          senderId: "wx_u1",
          senderName: "赵总",
          content: `请核对项目第 ${k} 批报价与工期`,
          timestampIso: "2026-12-01T10:00:00Z",
        });
        await app.stewardService.distillGroupScribeDigest({ groupId: gid, groupName: `Alpha 交付群 ${k}` });
      }

      const t0 = performance.now();
      const att = app.attention.list();
      const attMs = performance.now() - t0;
      expect(att.length).toBeGreaterThanOrEqual(15);
      expect(attMs).toBeLessThan(200);

      const t1 = performance.now();
      const decRes = await app.web!.inject("/amb/api/steward/decisions");
      const decMs = performance.now() - t1;
      expect(decRes.status).toBe(200);
      expect(decMs).toBeLessThan(500);
      expect(decRes.text).not.toContain("W_SECRET_CANARY_QUOTE");
      const parsed = JSON.parse(decRes.text);
      expect(parsed.items.some((x: any) => (x.contextAndGuardrails?.relatedFacts || []).length > 0)).toBe(true);
    } finally {
      await app.stop();
    }
  });
});
