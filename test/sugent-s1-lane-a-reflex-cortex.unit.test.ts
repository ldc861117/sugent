import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalBudgetLedger } from "../src/sugent/local-budget.js";
import { SugentKnowledgeGraph } from "../src/sugent/knowledge-graph.js";
import { SugentStewardHostService } from "../src/sugent/steward-host-service.js";
import {
  SILICON_CHARTER_V1,
  SILICON_VOICE_DISCIPLINE_V2,
  buildSiliconCharterPrompt,
} from "../src/sugent/silicon-identity-core.js";
import {
  HotReflexCortex,
  TurnBurstAggregator,
  sanitizeStewardVoice,
  type HotReflexCapsule,
  type TurnBurstBatch,
} from "../src/sugent/reflex-cortex.js";

const tmpDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.useRealTimers();
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

function createStewardHost(dataDir: string) {
  const kg = new SugentKnowledgeGraph(path.join(dataDir, "kg"));
  const budgets = new LocalBudgetLedger(dataDir);
  return new SugentStewardHostService({
    dataDir,
    homeDir: dataDir,
    knowledgeGraph: kg,
    localBudgets: budgets,
    timeZone: "Asia/Shanghai",
  });
}

describe("Wave S1 Lane A — HotReflexCortex, 2s Burst Debounce & Steward Voice", () => {
  it("1. aggregates 3 consecutive messages within 2000ms and flushes immediately on media/forward or max_batch", async () => {
    vi.useFakeTimers();
    const flushes: TurnBurstBatch[] = [];
    const agg = new TurnBurstAggregator({
      debounceMs: 2000,
      onFlush: (batch) => {
        flushes.push(batch);
      },
    });
    try {
      agg.push({
        sessionKey: "wx:owner",
        channel: "weixin",
        peerId: "owner-1",
        isGroup: false,
        id: "m1",
        senderId: "owner-1",
        senderName: "M",
        text: "嘿",
        atMs: 1000,
      });
      await vi.advanceTimersByTimeAsync(1200);
      expect(flushes).toHaveLength(0);

      agg.push({
        sessionKey: "wx:owner",
        channel: "weixin",
        peerId: "owner-1",
        isGroup: false,
        id: "m2",
        senderId: "owner-1",
        senderName: "M",
        text: "刚到公司",
        atMs: 2200,
      });
      await vi.advanceTimersByTimeAsync(1200);
      expect(flushes).toHaveLength(0);

      agg.push({
        sessionKey: "wx:owner",
        channel: "weixin",
        peerId: "owner-1",
        isGroup: false,
        id: "m3",
        senderId: "owner-1",
        senderName: "M",
        text: "最近怎么样",
        atMs: 3400,
      });
      await vi.advanceTimersByTimeAsync(1999);
      expect(flushes).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(2);
      expect(flushes).toHaveLength(1);
      expect(flushes[0]!.flushReason).toBe("debounce_timeout");
      expect(flushes[0]!.messages).toHaveLength(3);
      expect(flushes[0]!.mergedText).toBe("嘿\n刚到公司\n最近怎么样");

      agg.push({
        sessionKey: "wx:owner",
        channel: "weixin",
        peerId: "owner-1",
        isGroup: false,
        id: "m4",
        senderId: "owner-1",
        senderName: "M",
        text: "[图片]",
        atMs: 6000,
        hasMediaOrForward: true,
      });
      expect(flushes).toHaveLength(2);
      expect(flushes[1]!.flushReason).toBe("immediate_media_or_forward");

      for (let i = 0; i < 6; i += 1) {
        agg.push({
          sessionKey: "wx:burst",
          channel: "weixin",
          peerId: "owner-1",
          isGroup: false,
          id: `b-${i}`,
          senderId: "owner-1",
          senderName: "M",
          text: `第${i + 1}条`,
          atMs: 7000 + i * 50,
        });
      }
      expect(flushes).toHaveLength(3);
      expect(flushes[2]!.flushReason).toBe("max_batch");
      expect(flushes[2]!.messages).toHaveLength(6);

      agg.push({
        sessionKey: "wx:dispose",
        channel: "weixin",
        peerId: "owner-1",
        isGroup: false,
        id: "d1",
        senderId: "owner-1",
        senderName: "M",
        text: "pending",
        atMs: 8000,
      });
      agg.dispose();
      await vi.advanceTimersByTimeAsync(5000);
      expect(flushes).toHaveLength(3);
    } finally {
      agg.dispose();
    }
  });

  it("2. assembles HotReflexCapsule strictly in memory with tokenEstimate <= 500", () => {
    const hugeTaboos = Array.from({ length: 12 }, (_, i) => `忌讳条款_${i}_${"长文本".repeat(25)}`);
    const hugeEcho = Array.from({ length: 10 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      text: `历史对话轮次_${i}_${"详细背景补充内容".repeat(20)}`,
    }));

    const capsule: HotReflexCapsule = HotReflexCortex.assembleCapsule({
      scope: "owner_dm",
      personaStamp: "Sugent · 私权硅基伙伴（口语自然干脆）",
      localTimeLabel: "周六 12:10",
      activeInflightHint: "sugent(active_executing)",
      topOpenLoopHint: "回复老张报价单",
      displayName: "M",
      roleOrCircle: "owner_private",
      tasteOrTaboos: hugeTaboos,
      activeTopicHints: ["Wave S1 双脑闭环", "个人官网周度复盘", "移动轻便签"],
      contactQuickIndex: ["老张:甲方客户", "老陈:多年老友", "Gillna:双人空间"],
      standingDirective: "对老张先按标准框架沟通，未确认不报底价",
      groupAirSummary: "群里刚聊完周日聚餐时间地点",
      immediateEcho: hugeEcho,
    });

    expect(capsule.scope).toBe("owner_dm");
    expect(capsule.tokenEstimate).toBeGreaterThan(0);
    expect(capsule.tokenEstimate).toBeLessThanOrEqual(500);
    expect(capsule.speakerGut.contactQuickIndex).toContain("老张:甲方客户");
  });

  it("3. evaluates silent_ack (0 LLM calls), reflex_done, handoff_slow, and graceful timeout/bad-JSON fallback", async () => {
    const capsule = HotReflexCortex.assembleCapsule({
      scope: "owner_dm",
      personaStamp: "Sugent · 私权硅基伙伴",
      localTimeLabel: "周六 12:15",
      activeInflightHint: "sugent(active_executing)",
      topOpenLoopHint: "老张报价单待定",
      displayName: "M",
      roleOrCircle: "owner_private",
      contactQuickIndex: ["老张:甲方客户"],
    });
    const mkBatch = (text: string): TurnBurstBatch => ({
      sessionKey: "wx:owner",
      channel: "weixin",
      peerId: "owner-1",
      isGroup: false,
      messages: [{ id: "1", senderId: "owner-1", senderName: "M", text, atMs: 1_000_000 }],
      mergedText: text,
      flushReason: "debounce_timeout",
    });

    const spy = vi.fn(async () => JSON.stringify({ mode: "reflex_done", utterance: "不应该被调用" }));
    for (const closer of ["好的", "收到", "👌", "嗯嗯"]) {
      const ack = await HotReflexCortex.evaluateReflex({
        batch: mkBatch(closer),
        capsule,
        completeFastJson: spy,
        lastAssistantReplyAtMs: 900_000,
        nowMs: 1_000_000,
      });
      expect(ack.mode).toBe("silent_ack");
    }
    expect(spy).not.toHaveBeenCalled();

    const reflexDone = await HotReflexCortex.evaluateReflex({
      batch: mkBatch("嘿最近怎么样"),
      capsule,
      completeFastJson: async () =>
        JSON.stringify({
          mode: "reflex_done",
          utterance: "【快脑】刚盯着 sugent 跑着呢，老张报价单那事还没收口，你今儿节奏咋样？",
        }),
    });
    expect(reflexDone.mode).toBe("reflex_done");
    expect(reflexDone.utterance).toContain("sugent");
    expect(reflexDone.utterance).not.toContain("【");

    const handoff = await HotReflexCortex.evaluateReflex({
      batch: mkBatch("帮我把上周复盘和老张那版报价对一下差异"),
      capsule,
      completeFastJson: async () =>
        JSON.stringify({
          mode: "handoff_slow",
          utterance: "行，我先把上周复盘和老张那版报价捞出来比对一下，马上给你结论。",
          slowBrainFocus: "检索上周复盘与老张报价差异",
        }),
    });
    expect(handoff.mode).toBe("handoff_slow");
    expect(handoff.utterance).toContain("老张");
    expect(handoff.slowBrainFocus).toContain("老张");

    const timedOut = await HotReflexCortex.evaluateReflex({
      batch: mkBatch("帮我查一下部署状态"),
      capsule,
      timeoutMs: 40,
      completeFastJson: () => new Promise((resolve) => setTimeout(() => resolve("{}"), 500)),
    });
    expect(timedOut.mode).toBe("handoff_slow");
    expect(timedOut.usedFallback).toBe(true);

    const badJson = await HotReflexCortex.evaluateReflex({
      batch: mkBatch("看看这个"),
      capsule,
      completeFastJson: async () => "not-valid-json{{{",
    });
    expect(badJson.mode).toBe("handoff_slow");
    expect(badJson.usedFallback).toBe(true);
  });

  it("4. sanitizes steward voice headers, 1/2/3 menus, and internal IDs while keeping human prose", () => {
    const raw = [
      "【全域项目脉冲 · 待拍板】",
      "刚核对完老张那份报价单，建议先按标准版发出去，pauseId=pause_123 和 ecmd-9988a 不需要你操心。",
      "1. 直接按标准版发送",
      "2. 再压 5% 折扣",
      "3. 暂缓｜直接回 1/2/3",
    ].join("\n");

    const clean = sanitizeStewardVoice(raw);
    expect(clean).not.toContain("【");
    expect(clean).not.toContain("直接回 1/2/3");
    expect(clean).not.toContain("pauseId=");
    expect(clean).not.toContain("ecmd-");
    expect(clean).toContain("刚核对完老张那份报价单，建议先按标准版发出去");
  });

  it("5. includes SILICON_VOICE_DISCIPLINE_V2 in charter, trims buildOwnerAgentBrief with handoff continuity, and builds owner HotReflexCapsule without disk scan", () => {
    expect(SILICON_VOICE_DISCIPLINE_V2).toMatch(/1[–-]3|1~3/);
    const charter = buildSiliconCharterPrompt({ surface: "im_owner" });
    expect(charter).toContain(SILICON_CHARTER_V1);
    expect(charter).toContain(SILICON_VOICE_DISCIPLINE_V2);

    const dir = makeTmpDir("sugent-s1-lane-a-host-");
    const host = createStewardHost(dir);
    try {
      host.ledger.upsertRelationship({
        id: "rel-zhang",
        partition: "work_project",
        subjectType: "key_contact",
        name: "老张",
        roleTag: "甲方客户",
        preferences: ["直接说结论"],
        taboos: ["未确认不报底价"],
      });
      host.mutateGoal({
        action: "upsert",
        partition: "work_project",
        title: "交付 Wave S1 双脑闭环",
        northStarCriterion: "S1-S10 全绿",
      });
      host.mutateCommitment({
        action: "upsert",
        partition: "work_project",
        direction: "i_owe",
        summary: "发给老张阶段复盘",
        counterpartyOrRef: "老张",
      });
      host.edgeHub.ingestNodePulse({
        nodeId: "local-mac",
        projects: Array.from({ length: 8 }, (_, i) => ({
          projectKey: `proj-${i}`,
          displayName: `proj-${i}`,
          stage: "focus",
          boardStatus: i === 0 ? "pending_review" : "monitoring",
          statusCard: { stageGoal: `长阶段目标描述_${i}_${"细节".repeat(15)}` },
        })),
      });

      const memDomain = (host as any).memoryDomainImpl;
      const briefWithHandoff: string = memDomain.buildOwnerAgentBrief(
        "conv-s1",
        "继续看下老张那个复盘",
        {
          alreadySaidUtterance: "收到，我这就把老张那份复盘捞出来核对一遍。",
          slowBrainFocus: "核对老张复盘关键差异",
        },
      );
      expect(briefWithHandoff).toContain("收到，我这就把老张那份复盘捞出来核对一遍。");
      expect(briefWithHandoff).toContain("核对老张复盘关键差异");
      expect(briefWithHandoff).toContain("recall_chat_history");
      expect(briefWithHandoff).toContain("read_authorized_file");
      expect(briefWithHandoff).toContain("rule_create");
      expect(briefWithHandoff).toContain("Asia/Shanghai");
      expect(briefWithHandoff).toContain("表达自然度铁律");
      expect(briefWithHandoff.length).toBeLessThan(2000);

      const fsReadSpy = vi.spyOn(fs, "readFileSync");
      const readdirSpy = vi.spyOn(fs, "readdirSync");
      try {
        const capsule: HotReflexCapsule = memDomain.assembleOwnerHotReflexCapsule({
          recentEcho: [{ role: "user", text: "老张那边催了吗" }],
          activeInflightHint: "sugent(running)",
        });
        expect(capsule.scope).toBe("owner_dm");
        expect(capsule.tokenEstimate).toBeLessThanOrEqual(500);
        expect(capsule.speakerGut.contactQuickIndex).toContain("老张:甲方客户");
        expect(capsule.selfGut.topOpenLoopHint).toContain("发给老张阶段复盘");
        expect(capsule.selfGut.activeInflightHint).toBe("sugent(running)");
        expect(capsule.immediateEcho).toEqual([{ role: "user", text: "老张那边催了吗" }]);
        expect(fsReadSpy).not.toHaveBeenCalled();
        expect(readdirSpy).not.toHaveBeenCalled();
      } finally {
        fsReadSpy.mockRestore();
        readdirSpy.mockRestore();
      }
    } finally {
      host.dispose();
    }
  });
});
