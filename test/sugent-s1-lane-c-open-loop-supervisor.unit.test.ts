import { describe, expect, it, vi } from "vitest";
import {
  OpenLoopSupervisor,
  type OpenLoopRecord,
  type PreparedDraftArtifact,
} from "../src/sugent/open-loop-supervisor.js";
import { toVoiceAndSheetPayload as cadenceToVoiceAndSheet } from "../src/sugent/proactive-cadence.js";
import {
  renderThreeLineWeChatEscalationCard,
  toVoiceAndSheetPayload as initiativeToVoiceAndSheet,
} from "../src/sugent/autonomous-initiative-loop.js";
import { StereoscopicAtlas } from "../src/sugent/stereoscopic-atlas.js";
import type { LedgerSnapshot } from "../src/sugent/stewardship-ledger.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function makeLedger(overrides?: Partial<LedgerSnapshot>): LedgerSnapshot {
  return {
    version: 1,
    updatedAt: "2026-12-06T08:00:00.000Z",
    relationships: [],
    goals: [],
    guardrails: [],
    commitments: [],
    resources: [],
    ...overrides,
  };
}

function assertCleanVoice(voiceText: string): void {
  expect(voiceText.trim().length).toBeGreaterThan(5);
  expect(voiceText).not.toMatch(/【[^】]*】/);
  expect(voiceText).not.toMatch(/1\/2\/3/);
  expect(voiceText).not.toMatch(/(?:^|\n)\s*[1-3]\.\s/);
  expect(voiceText).not.toMatch(/\b(?:pauseId|ecmd-|loop:|aesc_)/);
}

describe("Wave S1 Lane C — OpenLoopSupervisor & Dual-Track Escalations", () => {
  it("prepares 80% draft BEFORE nudging <24h i_owe commitment during work hours, and persists to AtlasKvStorePort", async () => {
    const atlas = new StereoscopicAtlas(":memory:");
    const callOrder: string[] = [];
    const prepareDraft = vi.fn(async (item): Promise<PreparedDraftArtifact> => {
      callOrder.push(`prepareDraft:${item.targetRefId}`);
      return {
        summaryBullets: [
          `给 ${item.counterpartyOrRef ?? "对方"} 的 Q4 方案报价单待发出`,
          "已按历史约定补齐核心条款与交付节点",
        ],
        draftBody: "张总好，Q4 合作方案与报价明细已整理好（详见附件），若没问题我们下周二按此推进？",
        recommendedActionLabel: "按这版直接发送",
      };
    });
    const mintPrepSheet = vi.fn(async () => {
      callOrder.push("mintPrepSheet");
      return { sheetId: "sheet-draft-1" };
    });

    const supervisor = new OpenLoopSupervisor({
      kv: atlas,
      prepareDraft,
      mintPrepSheet,
    });

    const nowMs = Date.parse("2026-12-06T02:00:00.000Z"); // 10:00 Asia/Shanghai
    const ledger = makeLedger({
      commitments: [
        {
          id: "c-due-18h",
          partition: "work_project",
          direction: "i_owe",
          status: "open",
          summary: "给华东张总发 Q4 方案报价",
          counterpartyOrRef: "华东张总",
          dueAt: new Date(nowMs + 18 * HOUR_MS).toISOString(),
          updatedAt: new Date(nowMs - 2 * HOUR_MS).toISOString(),
        },
      ],
    });

    const res = await supervisor.evaluateTick({
      nowMs,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });

    expect(prepareDraft).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(["prepareDraft:c-due-18h", "mintPrepSheet"]);
    expect(res.actions).toHaveLength(1);

    const action = res.actions[0]!;
    assertCleanVoice(action.voiceText);
    expect(action.sheet).toMatchObject({
      kind: "draft_review",
      audience: "owner_only",
      draftOrDiffBody: "张总好，Q4 合作方案与报价明细已整理好（详见附件），若没问题我们下周二按此推进？",
      linkedLoopId: action.loopId,
    });
    expect(action.sheet.options.some((o) => o.label.includes("按这版直接发送"))).toBe(true);

    const kvRecords = atlas.listKvRecords<OpenLoopRecord>("open_loops");
    expect(kvRecords).toHaveLength(1);
    expect(kvRecords[0]!.payload).toMatchObject({
      targetRefId: "c-due-18h",
      kind: "owner_commitment",
      status: "nudged_work_hours",
      prepSheetId: "sheet-draft-1",
      nudgeCount: 1,
      lastNudgedAtMs: nowMs,
    });
    expect(supervisor.nextWakeupAtMs(nowMs)).toBe(nowMs + 4 * HOUR_MS);
    atlas.close();
  });

  it("defers nudging during quietHours and M3 duo protected windows while saving 80% draft in prep_drafting, then emits when open", async () => {
    const atlas = new StereoscopicAtlas(":memory:");
    const prepareDraft = vi.fn(async (): Promise<PreparedDraftArtifact> => ({
      summaryBullets: ["明天上午前需要交付接口说明"],
      draftBody: "接口说明初稿：1) 鉴权头部... 2) 回调签名...",
      recommendedActionLabel: "直接发出这版说明",
    }));

    const supervisor = new OpenLoopSupervisor({ kv: atlas, prepareDraft });
    const quietMs = Date.parse("2026-12-06T15:30:00.000Z"); // 23:30 Asia/Shanghai
    const nextOpenMs = Date.parse("2026-12-07T01:00:00.000Z"); // 09:00 Asia/Shanghai
    const ledger = makeLedger({
      goals: [
        {
          id: "g-urgent",
          partition: "work_project",
          title: "上线支付回调接口说明",
          northStarCriterion: "发给合作方联调",
          status: "active",
          targetDateIso: new Date(quietMs + 16 * HOUR_MS).toISOString(),
          lastProgressAt: new Date(quietMs - 6 * HOUR_MS).toISOString(),
          stallThresholdDays: 7,
        },
      ],
    });

    const quietTick = await supervisor.evaluateTick({
      nowMs: quietMs,
      ledger,
      quietHoursActive: true,
      duoProtectedWindowActive: false,
      nextOpenWindowAtMs: nextOpenMs,
    });
    expect(prepareDraft).toHaveBeenCalledTimes(1);
    expect(quietTick.actions).toHaveLength(0);
    expect(supervisor.nextWakeupAtMs(quietMs)).toBe(nextOpenMs);

    const saved = atlas.listKvRecords<OpenLoopRecord>("open_loops")[0]!.payload;
    expect(saved.status).toBe("prep_drafting");
    expect(saved.preparedDraftBody).toContain("接口说明初稿");
    expect(saved.nudgeCount).toBe(0);

    // Next morning during M3 duo window -> still stays silent
    const duoTick = await supervisor.evaluateTick({
      nowMs: nextOpenMs,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: true,
      nextOpenWindowAtMs: nextOpenMs + 2 * HOUR_MS,
    });
    expect(duoTick.actions).toHaveLength(0);
    expect(prepareDraft).toHaveBeenCalledTimes(1);
    expect(supervisor.nextWakeupAtMs(nextOpenMs)).toBe(nextOpenMs + 2 * HOUR_MS);

    // Once work window opens -> emits using cached 80% draft without re-drafting
    const openMs = nextOpenMs + 2 * HOUR_MS;
    const openTick = await supervisor.evaluateTick({
      nowMs: openMs,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(prepareDraft).toHaveBeenCalledTimes(1);
    expect(openTick.actions).toHaveLength(1);
    assertCleanVoice(openTick.actions[0]!.voiceText);
    expect(openTick.actions[0]!.sheet.kind).toBe("draft_review");
    expect(openTick.actions[0]!.sheet.draftOrDiffBody).toContain("接口说明初稿");
    atlas.close();
  });

  it("escalates nudged_work_hours after >=4h with 1-tap safe deferral option, and resolves loop cleanly", async () => {
    const atlas = new StereoscopicAtlas(":memory:");
    const supervisor = new OpenLoopSupervisor({
      kv: atlas,
      prepareDraft: async () => ({
        summaryBullets: ["合同终稿需要今日内发给法务"],
        draftBody: "法务老师好，终稿已附后，烦请确认用印安排。",
        recommendedActionLabel: "发送终稿",
      }),
    });

    const t0 = Date.parse("2026-12-06T01:00:00.000Z"); // 09:00 Asia/Shanghai
    const ledger = makeLedger({
      commitments: [
        {
          id: "c-legal",
          partition: "work_project",
          direction: "i_owe",
          status: "open",
          summary: "发送合同终稿给法务",
          counterpartyOrRef: "王律师",
          dueAt: new Date(t0 + 10 * HOUR_MS).toISOString(),
          updatedAt: new Date(t0 - HOUR_MS).toISOString(),
        },
      ],
    });

    const tick1 = await supervisor.evaluateTick({
      nowMs: t0,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(tick1.actions).toHaveLength(1);

    // At +3h59m: no second ping yet
    const tickEarly = await supervisor.evaluateTick({
      nowMs: t0 + 3 * HOUR_MS + 59 * 60_000,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(tickEarly.actions).toHaveLength(0);

    // At +4h: transitions to escalated_second_ping with safe deferral option
    const t4h = t0 + 4 * HOUR_MS;
    const tickEsc = await supervisor.evaluateTick({
      nowMs: t4h,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(tickEsc.actions).toHaveLength(1);
    const escAction = tickEsc.actions[0]!;
    assertCleanVoice(escAction.voiceText);
    expect(escAction.sheet.options).toContainEqual(
      expect.objectContaining({
        id: "defer_polite_notice",
        label: "先替我向对方打招呼顺延到明早",
      }),
    );

    const storedAfterEsc = atlas.listKvRecords<OpenLoopRecord>("open_loops")[0]!.payload;
    expect(storedAfterEsc.status).toBe("escalated_second_ping");
    expect(storedAfterEsc.nudgeCount).toBe(2);

    // Subsequent tick does not repeat escalation
    const tickRepeat = await supervisor.evaluateTick({
      nowMs: t4h + HOUR_MS,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(tickRepeat.actions).toHaveLength(0);

    // resolveLoop closes it and clears nextWakeupAtMs
    const closed = supervisor.resolveLoop("c-legal", t4h + 2 * HOUR_MS);
    expect(closed?.status).toBe("closed");
    expect(supervisor.nextWakeupAtMs(t4h + 2 * HOUR_MS)).toBeUndefined();
    atlas.close();
  });

  it("suggests moving non-urgent loops unacted for >= 5 days to Icebox via verdict sheet", async () => {
    const atlas = new StereoscopicAtlas(":memory:");
    const prepareDraft = vi.fn(async (): Promise<PreparedDraftArtifact> => ({
      summaryBullets: ["unused"],
      draftBody: "unused",
      recommendedActionLabel: "unused",
    }));
    const supervisor = new OpenLoopSupervisor({ kv: atlas, prepareDraft });

    const day0 = Date.parse("2026-12-01T02:00:00.000Z");
    const ledger = makeLedger({
      commitments: [
        {
          id: "c-non-urgent",
          partition: "work_project",
          direction: "i_owe",
          status: "open",
          summary: "整理去年峰会照片归档目录",
          counterpartyOrRef: "个人归档",
          dueAt: new Date(day0 + 20 * DAY_MS).toISOString(),
          updatedAt: new Date(day0).toISOString(),
        },
      ],
    });

    const tickDay0 = await supervisor.evaluateTick({
      nowMs: day0,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(tickDay0.actions).toHaveLength(0);
    expect(prepareDraft).not.toHaveBeenCalled();

    // After 5 full days of non-action during work hours -> icebox_suggested verdict sheet
    const day5 = day0 + 5 * DAY_MS;
    const tickDay5 = await supervisor.evaluateTick({
      nowMs: day5,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(tickDay5.actions).toHaveLength(1);
    const iceboxAction = tickDay5.actions[0]!;
    assertCleanVoice(iceboxAction.voiceText);
    expect(iceboxAction.sheet.kind).toBe("verdict");
    expect(iceboxAction.sheet.audience).toBe("owner_only");
    expect(iceboxAction.sheet.options.some((o) => o.id === "move_to_icebox")).toBe(true);

    const record = atlas.listKvRecords<OpenLoopRecord>("open_loops")[0]!.payload;
    expect(record.status).toBe("icebox_suggested");

    // Does not repeat icebox suggestion on later ticks
    const tickDay6 = await supervisor.evaluateTick({
      nowMs: day5 + DAY_MS,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(tickDay6.actions).toHaveLength(0);
    atlas.close();
  });

  it("provides dual-track toVoiceAndSheetPayload in proactive-cadence and autonomous-initiative-loop while preserving deprecated 3-line fallback", () => {
    const cadenceDual = cadenceToVoiceAndSheet({
      candidateId: "commitment-expiring:c-1",
      dedupeKey: "commitment_expiring:c-1:2026-12-07:normal",
      kind: "commitment_expiring",
      urgency: "normal",
      title: "临期提醒：回传合同修订稿",
      threeLineBody: [
        "承诺将在 1 天内到期：回传合同修订稿",
        "关联方：法务团队 · 截止 2026-12-07",
        "回复 1 标记已完结，或回复 2 顺延提醒窗口",
      ],
      targetRefId: "c-1",
    });

    assertCleanVoice(cadenceDual.voiceText);
    expect(cadenceDual.sheet.audience).toBe("owner_only");
    expect(cadenceDual.sheet.options.length).toBeGreaterThanOrEqual(2);
    expect(cadenceDual.sheet.linkedLoopId).toBe("c-1");

    const initDual = initiativeToVoiceAndSheet({
      gateId: "aesc_123456",
      headerTag: "连败熔断 · gamma-service",
      taskTitle: "迁移账单导出队列",
      question: "门禁连续失败 2 次已自动熔断，如何处理？",
      options: [
        "降级为只读根因诊断报告待拍板（推荐）",
        "收敛范围再给 1 次云端修复重试",
        "立即叫停并冷却 7 天",
      ],
    });
    assertCleanVoice(initDual.voiceText);
    expect(initDual.sheet.kind).toBe("verdict");
    expect(initDual.sheet.options).toHaveLength(3);

    const legacyCard = renderThreeLineWeChatEscalationCard({
      headerTag: "连败熔断 · gamma-service",
      question: "门禁连续失败 2 次已自动熔断，如何处理？",
      options: ["方案一", "方案二", "方案三"],
    });
    expect(legacyCard.split("\n")).toHaveLength(3);
  });

  it("computes nextOpenWindowAtMs automatically during quiet hours and auto-closes loops resolved in ledger", async () => {
    const atlas = new StereoscopicAtlas(":memory:");
    const supervisor = new OpenLoopSupervisor({ kv: atlas, timeZone: "Asia/Shanghai" });
    const quietMs = Date.parse("2026-12-06T15:30:00.000Z"); // 23:30 Asia/Shanghai
    const ledger = makeLedger({
      commitments: [
        {
          id: "c-auto-close",
          partition: "work_project",
          direction: "i_owe",
          status: "open",
          summary: "发送周报纪要",
          counterpartyOrRef: "团队群",
          dueAt: new Date(quietMs + 12 * HOUR_MS).toISOString(),
          updatedAt: new Date(quietMs).toISOString(),
        },
      ],
    });

    const t1 = await supervisor.evaluateTick({
      nowMs: quietMs,
      ledger,
      quietHoursActive: true,
      duoProtectedWindowActive: false,
    });
    expect(t1.actions).toHaveLength(0);
    expect(t1.preparedCount).toBe(1);
    expect(t1.nextWakeupAtMs).toBeGreaterThan(quietMs);

    ledger.commitments[0]!.status = "closed";
    const t2 = await supervisor.evaluateTick({
      nowMs: quietMs + 10 * HOUR_MS,
      ledger,
      quietHoursActive: false,
      duoProtectedWindowActive: false,
    });
    expect(t2.closedCount).toBe(1);
    expect(t2.actions).toHaveLength(0);
    expect(supervisor.nextWakeupAtMs(quietMs + 10 * HOUR_MS)).toBeUndefined();
    atlas.close();
  });

  it("handles applySheetAction (defer_polite_notice snoozes instead of closing, edit_draft, keep_active, move_to_icebox) and prunes closed loops", async () => {
    const atlas = new StereoscopicAtlas(":memory:");
    const supervisor = new OpenLoopSupervisor({ kv: atlas, timeZone: "Asia/Shanghai" });
    const t0 = Date.parse("2026-12-06T03:00:00.000Z"); // 11:00 Asia/Shanghai
    const ledger = makeLedger({
      commitments: [
        {
          id: "c-act-1",
          partition: "work_project",
          direction: "i_owe",
          status: "open",
          summary: "发送项目排期表",
          counterpartyOrRef: "李总",
          dueAt: new Date(t0 + 12 * HOUR_MS).toISOString(),
          updatedAt: new Date(t0).toISOString(),
        },
      ],
    });
    const tick1 = await supervisor.evaluateTick({ nowMs: t0, ledger, quietHoursActive: false, duoProtectedWindowActive: false });
    expect(tick1.actions).toHaveLength(1);
    const loopId = tick1.actions[0]!.loopId;

    const deferred = supervisor.applySheetAction(loopId, "defer_polite_notice", t0 + 1000);
    expect(deferred.handled).toBe(true);
    expect(deferred.outcome).toBe("snoozed");
    expect(deferred.record?.status).toBe("prep_drafting");
    expect(deferred.record?.snoozedUntilMs).toBeGreaterThan(t0 + 1000);

    // Tick before snoozedUntilMs remains silent
    const tickSnoozed = await supervisor.evaluateTick({ nowMs: t0 + 2 * HOUR_MS, ledger, quietHoursActive: false });
    expect(tickSnoozed.actions).toHaveLength(0);

    const edited = supervisor.applySheetAction(loopId, "edit_draft", t0 + 3 * HOUR_MS, "改版后的排期文案");
    expect(edited.outcome).toBe("edited");
    expect(edited.record?.preparedDraftBody).toBe("改版后的排期文案");
    expect(edited.record?.status).toBe("nudged_work_hours");

    const kept = supervisor.applySheetAction(loopId, "keep_active", t0 + 4 * HOUR_MS);
    expect(kept.outcome).toBe("kept_active");
    expect(kept.record?.status).toBe("prep_drafting");

    const iceboxed = supervisor.applySheetAction(loopId, "move_to_icebox", t0 + 5 * HOUR_MS);
    expect(iceboxed.outcome).toBe("icebox");
    expect(iceboxed.record?.status).toBe("closed");

    expect(supervisor.pruneClosedLoops(t0 + 20 * DAY_MS)).toBe(1);
    expect(supervisor.listLoops()).toHaveLength(0);
    atlas.close();
  });
});
