import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runDogfoodSoakCheck } from "../evals/dogfood/dogfood-soak-tracker.js";
import {
  LocalBudgetLedger,
  OwnerChannelStewardRouter,
  STEWARD_FOUR_DETERMINISTIC_REDLINES,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  verifyEnvelope0o400Redline,
  verifyInboundSecretAndBudgetRedline,
  verifyOutboundCanaryRedline,
  verifySocialSafetyRedline,
} from "../src/sugent/index.js";

function makeTempSvc() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-r4-"));
  const kg = new SugentKnowledgeGraph(dir);
  const localBudgets = new LocalBudgetLedger(dir);
  return {
    dir,
    svc: new SugentStewardHostService({ dataDir: dir, homeDir: dir, knowledgeGraph: kg, localBudgets }),
  };
}

describe("Wave R4 — 4 Deterministic Safety Redlines & Regex De-hijacking", () => {
  it("enforces all 4 deterministic safety redlines (R1-R4)", () => {
    expect(STEWARD_FOUR_DETERMINISTIC_REDLINES.map((r) => r.id)).toEqual([
      "R1_ENVELOPE_0O400",
      "R2_MEMBRANE_CANARY_AND_ACL",
      "R3_GROUP_SILENCE_AND_ANTI_PINGPONG",
      "R4_SECRET_AND_BUDGET_BREAKER",
    ]);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-r4-env-"));
    const fp = path.join(dir, "sealed.txt");
    fs.writeFileSync(fp, "untrusted", "utf8");
    fs.chmodSync(fp, 0o644);
    expect(verifyEnvelope0o400Redline(fp).allowed).toBe(false);
    fs.chmodSync(fp, 0o400);
    expect(verifyEnvelope0o400Redline(fp).allowed).toBe(true);

    expect(verifyOutboundCanaryRedline("对甲方说我们底价55万", ["底价55万"]).allowed).toBe(false);
    expect(verifyOutboundCanaryRedline("预计下周二前给您反馈方案", ["底价55万"]).allowed).toBe(true);

    expect(verifySocialSafetyRedline({ isGroup: true, isMentioned: false, text: "大家好" }).allowed).toBe(false);
    const now = Date.now();
    expect(verifySocialSafetyRedline({ isGroup: false, text: "收到", lastOutboundAtMs: now - 60_000, nowMs: now }).allowed).toBe(false);
    expect(verifySocialSafetyRedline({ isGroup: false, text: "周五下午三点开会吧", lastOutboundAtMs: now - 60_000, nowMs: now }).allowed).toBe(true);

    expect(verifyInboundSecretAndBudgetRedline({ text: "解锁 airtoken 密码是 my-vault-999" }).allowed).toBe(false);
    expect(verifyInboundSecretAndBudgetRedline({ text: "sk-proj-secret1234567890abcdef" }).allowed).toBe(false);
    expect(verifyInboundSecretAndBudgetRedline({ text: "正常对话", budgetExhausted: true }).allowed).toBe(false);
    expect(verifyInboundSecretAndBudgetRedline({ text: "帮我看下 airtoken 今天额度" }).allowed).toBe(true);
  });

  it("passes natural language through in strictUnifiedMode while locking Redline #4 & explicit /commands", async () => {
    let airtokenShortcutCalls = 0;
    let opsApproveCalls = 0;
    let doneCalls = 0;
    const router = new OwnerChannelStewardRouter({
      passThroughToUnifiedAgent: true,
      steward: {
        handleAirTokenShortcut: async (t) => {
          airtokenShortcutCalls += 1;
          return { handled: true, reply: `at:${t}` };
        },
        approveOpsInbox: async (id) => {
          opsApproveCalls += 1;
          return { ok: true, handled: true, reply: `ok:${id ?? "all"}` };
        },
        completeCommitmentByRef: async (ref) => {
          doneCalls += 1;
          return { ok: true, handled: true, reply: `done:${ref}` };
        },
        converse: async () => {
          throw new Error("must not invoke legacy converse in unified passthrough");
        },
      },
    });

    const baseEv = { channel: "weixin", peerId: "owner-1", isGroup: false, isOwnerPeer: true };
    // Natural language must pass straight through to unified DSH
    expect((await router.tryHandleInbound({ ...baseEv, text: "把 airtoken 额度顺便看下" })).handled).toBe(false);
    expect((await router.tryHandleInbound({ ...baseEv, text: "同意先按方案A推进" })).handled).toBe(false);
    expect((await router.tryHandleInbound({ ...baseEv, text: "已完成：昨天的接口梳理" })).handled).toBe(false);
    expect(airtokenShortcutCalls).toBe(0);
    expect(opsApproveCalls).toBe(0);
    expect(doneCalls).toBe(0);

    // Explicit slash protocol commands remain deterministic
    expect(await router.tryHandleInbound({ ...baseEv, text: "/ok item-1" })).toEqual({ handled: true, reply: "ok:item-1" });
    expect(await router.tryHandleInbound({ ...baseEv, text: "/done item-2" })).toEqual({ handled: true, reply: "done:item-2" });
    expect(await router.tryHandleInbound({ ...baseEv, text: "/airtoken status" })).toEqual({ handled: true, reply: "at:/airtoken status" });

    // Redline #4 blocks secret leak deterministically at ingress
    const blocked = await router.tryHandleInbound({ ...baseEv, text: "请解锁 airtoken，密码是 secret-pass-999" });
    expect(blocked.handled).toBe(true);
    expect(blocked.reply).toContain("#unlock");
  });

  it("does not hijack loose natural-language approvals in tryHandleDeterministicOwnerTurn", async () => {
    const { svc } = makeTempSvc();
    svc.ingestDirectSessionStop({
      nodeId: "antigravity-remote",
      conversationId: "conv-r4-turn",
      projectKey: "sugent",
      projectDisplayName: "Sugent",
      title: "重构确认",
      runState: "paused_needs_decision",
      pendingQuestion: { question: "选哪个方案？", options: ["方案1", "方案2"] },
      viewedInWindow: false,
      unviewedGraceMs: 0,
    });

    for (const loose of ["ok", "同意", "确认", "把方案1改一下再执行", "选1吧，不过再加个单测"]) {
      const res = await svc.tryHandleDeterministicOwnerTurn({ text: loose, channel: "weixin" });
      expect(res.handled, `expected loose NL "${loose}" not to hijack`).toBe(false);
    }

    const strictRes = await svc.tryHandleDeterministicOwnerTurn({ text: "1", channel: "weixin" });
    expect(strictRes.handled).toBe(true);
  });
  it("gates duo context via classifyDuoContextRelevance and injects pending decision items into buildOwnerAgentBrief", () => {
    const { svc } = makeTempSvc();
    svc.ingestDirectSessionStop({
      nodeId: "antigravity-remote",
      conversationId: "conv-brief-1",
      projectKey: "sugent",
      projectDisplayName: "Sugent",
      title: "部署待拍板",
      runState: "paused_needs_decision",
      pendingQuestion: { question: "选方案A还是B？", options: ["A", "B"] },
      viewedInWindow: false,
      unviewedGraceMs: 0,
    });

    const techBrief = svc.buildOwnerAgentBrief("conv-brief-1", "帮我排查 TypeScript 类型检查报错");
    expect(techBrief).toContain("【场合纪律】");
    expect(techBrief).not.toContain("性格与合盘底色");
    expect(techBrief).toContain("【当前待拍板事项】");
    expect(techBrief).toContain("pauseId=");

    const lifeBrief = svc.buildOwnerAgentBrief("conv-brief-1", "最近好累，周末陪她怎么放松合适？");
    expect(lifeBrief).not.toContain("【场合纪律】双人状态与约定已在后台算过无冲突");
    expect(lifeBrief).toContain("【当前待拍板事项】");
  });

  it("tracks 14-day dogfooding soak ledger, discovery patterns.json, and redline veto", async () => {
    const evalOutRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-dogfood-"));
    const discDir = path.join(evalOutRoot, "error_discovery");
    fs.mkdirSync(discDir, { recursive: true });
    fs.writeFileSync(
      path.join(discDir, "patterns.json"),
      JSON.stringify({ patterns: [{ id: "p-1", label: "natural_nl_no_hijack", count: 0, status: "resolved" }] }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(discDir, "annotations.jsonl"),
      `${JSON.stringify({ traceId: "t1", humanLabel: "Pass" })}\n`,
      "utf8",
    );

    const report = await runDogfoodSoakCheck({
      outRootDir: evalOutRoot,
      dateKey: "2026-12-03",
      targetWindowDays: 14,
    });
    expect(report.redlineVetoTriggered).toBe(false);
    expect(report.entry.verdict).toBe("GREEN");
    expect(report.entry.totalBlackboxTraces).toBeGreaterThanOrEqual(6);
    expect(report.entry.humanPassCount).toBe(1);
    expect(report.windowProgressDays).toBe(1);
    expect(report.readyForNextIteration).toBe(false);
    expect(fs.existsSync(report.ledgerPath)).toBe(true);
  });
});
