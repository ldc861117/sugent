import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  isCommitmentWakeupDue,
  ownerWallClock,
  resolveFlexibleDueAtIso,
  resolveOwnerTimeZone,
} from "../src/sugent/owner-timezone.js";
import { parseSchedule } from "../src/tasks/schedule.js";
import {
  ConciergeChannelBridge,
  LocalBudgetLedger,
  SugentKnowledgeGraph,
  SugentStewardHostService,
} from "../src/sugent/index.js";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

describe("owner timezone & relative schedule parsing", () => {
  it("resolves owner timezone cleanly and parses 'in 3m' schedules", () => {
    expect(resolveOwnerTimeZone("Asia/Shanghai", { TZ: "UTC" })).toBe("Asia/Shanghai");
    expect(resolveOwnerTimeZone(undefined, { SUGENT_OWNER_TIMEZONE: "Asia/Tokyo", TZ: "UTC" })).toBe("Asia/Tokyo");
    expect(ownerWallClock(Date.UTC(2026, 10, 30, 6, 48, 0), "Asia/Shanghai").dateTimeText).toBe("2026-11-30 14:48:00");

    const nowMs = Date.UTC(2026, 10, 30, 6, 48, 0);
    const dueIso = resolveFlexibleDueAtIso("in 3m", "Asia/Shanghai", nowMs);
    expect(dueIso).toBe("2026-11-30T14:51:00+08:00");
    expect(resolveFlexibleDueAtIso("3分钟后", "Asia/Shanghai", nowMs)).toBe("2026-11-30T14:51:00+08:00");
    expect(resolveFlexibleDueAtIso("2026-11-30 14:54", "Asia/Shanghai", nowMs)).toBe("2026-11-30T14:54:00+08:00");

    expect(isCommitmentWakeupDue(dueIso, nowMs + 179_000, "2026-11-30").due).toBe(false);
    expect(isCommitmentWakeupDue(dueIso, nowMs + 180_000, "2026-11-30")).toMatchObject({
      due: true,
      exactTimestamp: true,
      dueMs: nowMs + 180_000,
    });

    const parsed = parseSchedule("in 3m", "Asia/Shanghai", nowMs);
    expect(parsed.error).toBeUndefined();
    expect(parsed.schedule).toEqual({ kind: "once", at: nowMs + 180_000, tz: "Asia/Shanghai" });
  });
});

describe("web scheduled reminder, consoleHead refresh, and resilient pushToOwner", () => {
  it("fires web reminder -> updates consoleHead -> mirrors/holds WeChat when window closed", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-sched-app-"));
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-sched-home-"));
    cleanups.push(() => {
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: "http://127.0.0.1:43199/v1",
        AMB_UI_HOST: "127.0.0.1",
        AMB_UI_PORT: "0",
        AMB_UI_TOKEN: "adm-tok-sched",
        AMB_AGENT: "off",
      },
    });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      stewardHomeDir: homeDir,
      timeZone: "Asia/Shanghai",
      enableStewardPulseTimer: false,
    });
    await app.start();
    cleanups.push(() => app.stop());

    const webConv = app.store.ensureConversation("default", "web", "console", "Owner", "dm");
    app.store.ensureConversation("default", "weixin", "wx-owner-closed", "Owner", "dm");
    app.channels.set("default", {
      weixin: {
        ownerQuotaSnapshot: () => ({ connected: false, remaining: 0, ownerUserId: "wx-owner-closed" }),
        notifyOwner: async () => false,
        stop: async () => {},
      } as any,
    });

    app.tasks.start();
    const dueAt = Date.now() + 60_000;
    const created = app.tasks.createRule({
      botId: "default",
      conversationId: webConv.id,
      title: "3分钟提醒测试",
      instruction: "定时发送提醒测试",
      kind: "remind",
      mode: "act",
      message: "定时发送提醒测试",
      schedule: { kind: "once", at: dueAt, tz: "Asia/Shanghai" },
    });
    expect(created.error).toBeUndefined();
    app.tasks.fireDue(dueAt + 100);
    await new Promise((r) => setTimeout(r, 80));

    const msgs = app.store.listMessages(webConv.id, 20);
    expect(msgs.some((m) => m.role === "assistant" && m.content.includes("定时发送提醒测试"))).toBe(true);

    const agentRes = await app.web!.inject("/amb/api/agent", {
      method: "GET",
      headers: { authorization: "Bearer adm-tok-sched" },
    });
    expect(agentRes.status).toBe(200);
    const agentJson = JSON.parse(agentRes.text) as { consoleHead?: Record<string, { id: number; role: string }> };
    expect(agentJson.consoleHead?.default?.id).toBe(msgs.at(-1)!.id);
    expect(agentJson.consoleHead?.default?.role).toBe("assistant");

    // WeChat 24h window closed -> outbox staged rather than dropped
    const outboxRows = app.store.listOutbox({ status: "pending", limit: 20 });
    expect(outboxRows.some((r) => r.channel === "weixin" && r.peerId === "wx-owner-closed" && r.body.text?.includes("定时发送提醒测试"))).toBe(true);

    // Direct pushToOwner when WeChat is closed mirrors once to Web console & dedupes within 60s
    const pushed1 = await app.pushToOwner("门禁测试告警", { urgency: "high", title: "门禁告警" });
    const pushed2 = await app.pushToOwner("门禁测试告警", { urgency: "high", title: "门禁告警" });
    expect(pushed1).toBe(true);
    expect(pushed2).toBe(true);
    const afterMsgs = app.store.listMessages(webConv.id, 50).filter((m) => m.content === "门禁测试告警");
    expect(afterMsgs).toHaveLength(1);
    const notesRaw = app.store.getKV(`task-notes:${webConv.id}`) || "[]";
    expect(notesRaw).toContain("门禁测试告警");
  });
});

describe("exact and snoozed todo wakeup + StewardLlmAgent schedule/todo tools", () => {
  it("wakes exact open & snoozed todos at due time without duplicate alerts, and exposes scheduleRulePort", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-todo-wakeup-"));
    cleanups.push(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const baseMs = Date.UTC(2026, 10, 30, 6, 50, 0); // 14:50 +08:00
    let fakeNowMs = baseMs;
    const ruleCalls: Array<Record<string, unknown>> = [];
    let wakeupNotifyCount = 0;

    let callIdx = 0;
    const mockFetch: typeof fetch = async (_url, init) => {
      callIdx += 1;
      const payload = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ role: string; content: string }> };
      if (callIdx === 1) {
        expect(payload.messages?.[0]?.content).toContain("Asia/Shanghai");
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  tool_calls: [
                    {
                      id: "tc-sched-1",
                      type: "function",
                      function: {
                        name: "manage_schedule_or_reminder",
                        arguments: JSON.stringify({
                          action: "create",
                          title: "提醒测试",
                          message: "定时发送提醒测试",
                          schedule: "in 3m",
                        }),
                      },
                    },
                    {
                      id: "tc-todo-1",
                      type: "function",
                      function: {
                        name: "capture_note_or_todo",
                        arguments: JSON.stringify({
                          kind: "todo",
                          text: "延后三分钟待办",
                          wakeInOrAt: "in 3m",
                          snoozeUntilDue: true,
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { role: "assistant", content: "已设好 3 分钟后提醒并记入待办。" } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const kg = new SugentKnowledgeGraph(path.join(tmp, "kg"));
    const budgets = new LocalBudgetLedger(tmp);
    const svc = new SugentStewardHostService({
      dataDir: tmp,
      homeDir: tmp,
      timeZone: "Asia/Shanghai",
      nowIso: () => new Date(fakeNowMs).toISOString(),
      knowledgeGraph: kg,
      localBudgets: budgets,
      conciergeBridge: new ConciergeChannelBridge({
        dataDir: tmp,
        knowledgeGraph: kg,
        resolveActorRole: () => "external_peer",
        defaultTransport: { notifyOwner: async () => {}, sendPeerDirectMessage: async () => {} },
      }),
      llmFetch: mockFetch,
      getGatewayConfig: () => ({
        mode: "external",
        unlockSubscriptions: false,
        privacyMasking: false,
        baseUrl: "http://127.0.0.1:43199/v1",
        apiKey: "tok-test",
        routing: { assessor: "m", executor: "m", computerUse: "m", steward: "m" },
      }),
      onWakeupScheduleChanged: () => {
        wakeupNotifyCount += 1;
      },
      scheduleRulePort: {
        createRule: (inp) => {
          ruleCalls.push(inp as unknown as Record<string, unknown>);
          return { ok: true, rule: { id: "rl_test1", ...inp } };
        },
        listRules: () => [],
        updateRule: async () => ({ ok: true }),
      },
    });

    const turn = await svc.llmAgent.runTurn({ text: "3分钟后发提醒并设个延后待办", channel: "weixin" });
    expect(turn.ok).toBe(true);
    if (turn.ok) {
      expect(turn.toolCallsExecuted).toContain("manage_schedule_or_reminder");
      expect(turn.toolCallsExecuted).toContain("capture_note_or_todo");
    }
    expect(ruleCalls[0]).toMatchObject({ channelHint: "weixin", schedule: "in 3m", message: "定时发送提醒测试" });

    // Upsert an exact open todo in 2m via DSH fleet op
    const exactRes = await svc.executeDshStewardFleetOp({
      op: "upsert_todo",
      args: { summary: "准点核对部署", dueAt: "in 2m" },
      botId: "default",
      conversationId: "default:web:console",
    });
    expect(exactRes.ok).toBe(true);
    expect(wakeupNotifyCount).toBeGreaterThanOrEqual(2);

    const listRes = await svc.executeDshStewardFleetOp({
      op: "list_todos",
      args: {},
      botId: "default",
      conversationId: "default:web:console",
    });
    expect(listRes.ok).toBe(true);
    expect(listRes.ownerTimeZone).toBe("Asia/Shanghai");

    const nextAt = svc.nextCommitmentWakeupAtMs(baseMs);
    expect(nextAt).toBe(baseMs + 120_000);

    // T + 2m05s -> exact open todo wakes once, snoozed 3m todo does not yet
    fakeNowMs = baseMs + 125_000;
    const p1 = svc.runScheduledPulse({ nowMs: fakeNowMs });
    expect(p1.dueExactWakeups?.map((w) => w.summary)).toContain("准点核对部署");
    expect(p1.unsnoozedWakeups).toBeUndefined();

    // T + 2m10s -> exact todo must not re-fire
    fakeNowMs = baseMs + 130_000;
    const p2 = svc.runScheduledPulse({ nowMs: fakeNowMs });
    expect(p2.dueExactWakeups).toBeUndefined();

    // T + 3m05s -> snoozed todo unsnoozes & opens
    fakeNowMs = baseMs + 185_000;
    const p3 = svc.runScheduledPulse({ nowMs: fakeNowMs });
    expect(p3.unsnoozedWakeups?.map((w) => w.summary)).toContain("延后三分钟待办");
  });
});
