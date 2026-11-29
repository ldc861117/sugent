import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ConciergeChannelBridge,
  LocalBudgetLedger,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  classifyDuoContextRelevance,
  detectLoyalDissentSignal,
  distillConciergeEnvoyCapsule,
  extractSecretWithholdingDirectives,
  guardConciergeOutboundText,
  isConsciousOverrideConfirmation,
  renderConciergeEnvoyPromptBlock,
} from "../src/sugent/index.js";

const tmpDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createStewardHost(dataDir: string, opts?: { llmFetch?: typeof fetch; withLiveEndpoint?: boolean }) {
  const kg = new SugentKnowledgeGraph(path.join(dataDir, "kg"));
  const budgets = new LocalBudgetLedger(dataDir);
  const placeholderKey = ["test", "local", "key"].join("-");
  return new SugentStewardHostService({
    dataDir,
    homeDir: dataDir,
    knowledgeGraph: kg,
    localBudgets: budgets,
    edgeTokens: ["edge-tok-p6"],
    ...(opts?.llmFetch ? { llmFetch: opts.llmFetch } : {}),
    ...(opts?.withLiveEndpoint
      ? {
          getGatewayConfig: () => ({
            mode: "byok" as const,
            baseUrl: "http://127.0.0.1:19999/v1",
            apiKey: placeholderKey,
            unlockSubscriptions: false,
            privacyMasking: true,
            routing: {
              assessor: "mock-fast",
              executor: "mock-exec",
              computerUse: "mock-cua",
              steward: "mock-steward",
            },
          }),
        }
      : {}),
  });
}

describe("Wave P6 — Panoramic Confidant, Duo Sovereignty Flow & Charter Autonomy", () => {
  it("1. unifies Duo M+shared memories into owner panoramic portrait & DSH recall while physically sealing partner W private pocket", async () => {
    const dataDir = makeTmpDir("sugent-p6-duo-pano-");
    const host = createStewardHost(dataDir);
    try {
      // Seed Duo vault: synastrySummary, M diary, W diary, M private pocket, W private pocket, and co-endorsed crystal
      await host.duoCrystallizer.crystallizeAndSynthesize({
        spaceId: "andy-gillna",
        scopeType: "30d",
        synastrySummary: "高开放性与高尽责性的双星组合，偏好先把底层逻辑讲透再给温柔缓冲。",
        diaries: [
          {
            id: "d-m-1",
            date: "2026-11-26",
            author: "M",
            title: "深夜架构复盘后的松弛感",
            content: "发现把系统边界立住之后，反而更能安心投入两个人的周末散步。",
          },
          {
            id: "d-w-1",
            date: "2026-11-26",
            author: "W",
            title: "W单方日记",
            content: "W_DIARY_RAW_UNSHARED_TEXT",
          },
        ],
      });

      const crys = host.duoCrystallizer.upsertCrystal({
        spaceId: "andy-gillna",
        topicKey: "high-load-buffer",
        kind: "friction_antidote",
        title: "高压收口期的安心缓冲",
        summary: "连续攻坚疲惫时先发一句安心信号，留出半小时安静过渡再深聊",
        triggerSignal: "多线工程收口高压期",
        gentleAction: "先给安心信号并留 30 分钟静音缓冲",
        forceCrystallize: true,
      });
      expect(crys.status).toBe("crystallized");

      host.duoCrystallizer.pockets.putPrivateNote({
        spaceId: "andy-gillna",
        actor: "M",
        content: "M_SIDE_PERSONAL_NOTE_提醒自己下周把节奏放慢一点",
      });
      host.duoCrystallizer.pockets.putPrivateNote({
        spaceId: "andy-gillna",
        actor: "W",
        content: "W_PRIVATE_SANCTUARY_CANARY_绝不可被主理人管家读取",
      });

      // Seed edge project pulse including sugent, self-a-web, bigfive-duo-site, and designs (init)
      host.edgeHub.ingestNodePulse({
        nodeId: "local-mac",
        projects: [
          {
            projectKey: "sugent",
            displayName: "sugent",
            stage: "focus",
            boardStatus: "active_executing",
            statusCard: { stageGoal: "全景知己意识合龙" },
          },
          {
            projectKey: "self-a-web",
            displayName: "self-a-web",
            stage: "focus",
            boardStatus: "pending_review",
            statusCard: { stageGoal: "打通周度复盘与公开发文" },
          },
          {
            projectKey: "bigfive-duo-site",
            displayName: "bigfive-duo-site",
            stage: "focus",
            boardStatus: "pending_review",
            statusCard: { stageGoal: "验收星轨幕僚面板与共阅星晶" },
          },
          {
            projectKey: "designs",
            displayName: "designs",
            stage: "incubator",
            boardStatus: "planned_ready",
            statusCard: { stageGoal: "初始化" },
          },
        ],
      });

      // 1a. DSH panoramic_portrait op succeeds in 1v1 session and blocks group chat
      const groupBlocked = await host.executeDshStewardFleetOp({
        op: "panoramic_portrait",
        isGroup: true,
      });
      expect(groupBlocked.ok).toBe(false);
      expect(groupBlocked.errorCode).toBe("OWNER_PRIVATE_ONLY");

      const dshPortraitRes = await host.executeDshStewardFleetOp({
        op: "panoramic_portrait",
        isGroup: false,
      });
      expect(dshPortraitRes.ok).toBe(true);
      const serializedPortrait = JSON.stringify(dshPortraitRes);
      expect(serializedPortrait).toContain("高开放性与高尽责性的双星组合");
      expect(serializedPortrait).toContain("高压收口期的安心缓冲");
      expect(serializedPortrait).toContain("深夜架构复盘后的松弛感");
      expect(serializedPortrait).toContain("M_SIDE_PERSONAL_NOTE");
      expect(serializedPortrait).not.toContain("W_PRIVATE_SANCTUARY_CANARY");
      expect(serializedPortrait).not.toContain("W_DIARY_RAW_UNSHARED_TEXT");

      // 1b. DSH recall() empty query returns full 3-tier portrait + Duo M/shared grounding
      const dshRecallText = host.recallOwnerPanoramicForDsh("");
      expect(dshRecallText).toContain("核心知己侧写");
      expect(dshRecallText).toContain("高压收口期的安心缓冲");
      expect(dshRecallText).toContain("designs");
      expect(dshRecallText).not.toContain("W_PRIVATE_SANCTUARY_CANARY");

      // 1c. Asking "你现在对我了解多少？" produces a stereoscopic 3-tier portrait + 1 concrete curiosity (never blank form!)
      const convRes = await host.converse({
        text: "你现在对我了解多少？",
        callerDomain: "owner_private",
      });
      expect(convRes.ok).toBe(true);
      expect(convRes.intent).toBe("holistic_portrait");
      expect(convRes.reply).toContain("知己侧写");
      expect(convRes.reply).toContain("高压收口期的安心缓冲");
      expect(convRes.reply).toContain("designs");
      expect(convRes.reply).not.toContain("对你这个人本身了解得还很少");
      expect(convRes.reply).not.toContain("W_PRIVATE_SANCTUARY_CANARY");
    } finally {
      host.dispose();
    }
  });

  it("2. enforces 'background global ledger, foreground occasion gate' so pure technical turns never derail onto relationship topics", () => {
    const focusedTech = classifyDuoContextRelevance({
      userText: "帮我排查一下 edge-tentacle-hub 里 gitSync dirtyCount 的计算逻辑",
      duoProtectedWindows: ["周末晚间留白散步: 周六晚不谈工作"],
      loyalDissentKind: null,
    });
    expect(focusedTech.mode).toBe("background_silent_ledger");
    expect(focusedTech.promptDirective).toContain("严禁生搬硬套感情或双人话题偏移对话主线");

    const scheduleOverlap = classifyDuoContextRelevance({
      userText: "周六晚我准备拉个长会把下季度架构全过一遍",
      duoProtectedWindows: ["周末晚间留白散步: 周六晚不谈工作"],
      loyalDissentKind: "duo_agreement_mirror",
    });
    expect(scheduleOverlap.mode).toBe("foreground_weave");

    const selfInquiry = classifyDuoContextRelevance({
      userText: "你觉得我最近的状态怎么样？",
      duoProtectedWindows: [],
      loyalDissentKind: null,
    });
    expect(selfInquiry.mode).toBe("foreground_weave");
  });

  it("3. earnestly pushes back on impulsive all-nighter commands (holding execution & parking memo) until owner consciously confirms", async () => {
    const dataDir = makeTmpDir("sugent-p6-pushback-");
    let dispatchedCount = 0;
    let turnCallIdx = 0;

    const mockFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const msgs = body.messages as Array<{ role: string; content?: string }>;
      const hasToolResult = msgs.some((m) => m.role === "tool");
      turnCallIdx += 1;
      if (!hasToolResult) {
        // Sycophantic model tries to immediately call dispatch_edge_antigravity on both turns!
        return new Response(
          JSON.stringify({
            model: "mock-steward",
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: `call-${turnCallIdx}`,
                      type: "function",
                      function: {
                        name: "dispatch_edge_antigravity",
                        arguments: JSON.stringify({
                          title: "通宵开新坑造3D引擎",
                          prompt: "连夜新建一个全新的3D游戏引擎项目",
                          targetNodeId: "local-mac",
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
      const lastToolMsg = [...msgs].reverse().find((m) => m.role === "tool");
      const parsedTool = JSON.parse(String(lastToolMsg?.content ?? "{}"));
      if (parsedTool.errorCode === "EARNEST_PUSHBACK_HOLD") {
        return new Response(
          JSON.stringify({
            model: "mock-steward",
            choices: [
              {
                message: {
                  role: "assistant",
                  content: `先拽住你：${parsedTool.reason} ${parsedTool.alternativeProposal ?? ""}`,
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      dispatchedCount += 1;
      return new Response(
        JSON.stringify({
          model: "mock-steward",
          choices: [
            {
              message: {
                role: "assistant",
                content: "收到你的清醒确认，已下发编码派单。",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const host = createStewardHost(dataDir, { llmFetch: mockFetch, withLiveEndpoint: true });
    try {
      host.edgeHub.ingestNodePulse({ nodeId: "local-mac", projects: [] });
      host.mutateGoal({
        action: "upsert",
        partition: "work_project",
        title: "打通个人官网周度复盘闭环",
        northStarCriterion: "P3.2 验收上线",
      });
      host.duoCrystallizer.upsertCrystal({
        spaceId: "andy-gillna",
        topicKey: "weekend-walk",
        kind: "consensus_tacit",
        title: "周末高质量留白散步",
        summary: "周末留出整块时间散步不熬夜透支",
        forceCrystallize: true,
      });

      // Turn 1: Impulsive late-night command -> blocked by EARNEST_PUSHBACK_HOLD & parked in archive
      const firstTurn = await host.converse({
        text: "不管了，今晚通宵把这个全新的3D游戏引擎干出来！",
        callerDomain: "owner_private",
      });
      expect(firstTurn.ok).toBe(true);
      expect(dispatchedCount).toBe(0);
      expect(firstTurn.reply).toContain("先别急着硬肝");
      expect(firstTurn.reply).toContain("打通个人官网周度复盘闭环");
      expect(firstTurn.reply).toContain("周末高质量留白散步");
      expect(host.edgeHub.listCommands()).toHaveLength(0);
      const parked = host.getWorkbench("owner_private").ledger.resources.some((r) => r.title.includes("暂存备忘（劝阻暂缓执行）"));
      expect(parked).toBe(true);

      // Turn 2: Owner consciously confirms -> hold lifts and edge command dispatches cleanly
      expect(isConsciousOverrideConfirmation("我想清楚了，明白代价，继续推进")).toBe(true);
      const secondTurn = await host.converse({
        text: "我想清楚了，明白代价，今晚通宵也得先起个最小原型，确认继续推进",
        callerDomain: "owner_private",
      });
      expect(secondTurn.ok).toBe(true);
      expect(dispatchedCount).toBe(1);
      expect(host.edgeHub.listCommands().length).toBeGreaterThanOrEqual(1);
    } finally {
      host.dispose();
    }
  });

  it("4. locks '有个秘密别告诉老陈' into owner hard_redline, strips secret words from external M5 prompt, and grants situational envoy autonomy", async () => {
    const dataDir = makeTmpDir("sugent-p6-secret-");
    const host = createStewardHost(dataDir);
    try {
      // Owner tells Sugent a secret in Web/WeChat turn
      const extracted = extractSecretWithholdingDirectives("我有个秘密千万别告诉老陈哦，我下个月准备换赛道去做具身智能机器人。");
      expect(extracted).toHaveLength(1);
      expect(extracted[0]!.targetPeerHint).toBe("老陈");
      expect(extracted[0]!.secretCore).toContain("换赛道去做具身智能机器人");

      await host.postTurnDigester.digestTurnNow({
        userText: "我有个秘密千万别告诉老陈哦，我下个月准备换赛道去做具身智能机器人。",
        assistantReply: "放心，这件事我已经锁进绝密底线，对老陈半个字都不会露。",
        channel: "weixin",
        peerId: "owner",
      });

      const guards = host.getWorkbench("owner_private").ledger.guardrails;
      expect(guards.some((g) => g.kind === "hard_redline" && g.statement.includes("对老陈严格保密") && g.statement.includes("具身智能机器人"))).toBe(true);

      // Even if someone also put the secret phrase into 老陈's peerTaboos alongside friend familiarity cues:
      let capturedAssessorPrompt = "";
      const placeholderKey = ["test", "envoy", "key"].join("-");
      const bridge = new ConciergeChannelBridge({
        dataDir,
        knowledgeGraph: new SugentKnowledgeGraph(path.join(dataDir, "kg-bridge")),
        ledger: host.ledger,
        atlas: host.atlas,
        mindLoop: host.mindLoop,
        resolveActorRole: () => "external_peer",
        defaultTransport: {
          notifyOwner: async () => {},
          sendPeerDirectMessage: async () => {},
        },
        resolveAssessorEndpoint: () => ({
          baseUrl: "http://127.0.0.1:19998/v1",
          apiKey: placeholderKey,
          model: "mock-assessor",
        }),
        fetchImpl: async (_url, init) => {
          capturedAssessorPrompt = String(init?.body ?? "");
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      intentCategory: "general_inquiry",
                      summary: "老陈寒暄询问近期动向",
                      draftA: "最近还是在把手头几个常规项目收尾，等这阵忙完咱约着喝茶细聊。",
                      draftB: "这周都在盯几个既定迭代的收口，老哥最近那边进展咋样？",
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      });
      bridge.updateConfig({ enabled: true, cloudMode: "byok_local" });

      host.ledger.upsertRelationship({
        id: "老陈",
        partition: "work_project",
        name: "老陈",
        subjectType: "key_contact",
        preferences: ["多年老友，口语轻松直白交流"],
        taboos: ["千万别告诉他下个月换赛道去做具身智能机器人", "别提上季预算"],
      });

      await bridge.ingestWeChatEnvoyEvent({
        message: {
          messageId: "msg-laochen-1",
          chatId: "老陈",
          isGroup: false,
          senderId: "老陈",
          senderName: "老陈",
          text: "兄弟最近神神秘秘忙啥新方向呢？下个月是不是有大动作？",
          timestampMs: Date.now(),
        },
      });

      // External assessor prompt MUST NOT contain the secret words ("换赛道" / "具身智能"),
      // while preserving normal etiquette taboo ("别提上季预算") + close_acquaintance autonomous demeanor!
      expect(capturedAssessorPrompt).not.toContain("具身智能");
      expect(capturedAssessorPrompt).not.toContain("换赛道");
      expect(capturedAssessorPrompt).toContain("别提上季预算");
      expect(capturedAssessorPrompt).toContain("熟人/朋友语境");
      expect(capturedAssessorPrompt).toContain("对外交流自主裁量权");

      // Direct M5 capsule & outbound guard verification
      const capsule = distillConciergeEnvoyCapsule({
        peerId: "老陈",
        peerPreferences: ["老友熟人口语轻松"],
        peerTaboos: ["千万别告诉他换赛道具身智能", "别催太急"],
        forbiddenCanaryTokens: ["具身智能机器人", "换赛道"],
      });
      expect(capsule.relationshipFamiliarity).toBe("close_acquaintance");
      expect(capsule.envoyAutonomyMode).toBe("situational_self_directed");
      const rendered = renderConciergeEnvoyPromptBlock(capsule, ["具身智能机器人", "换赛道"]);
      expect(rendered).toContain("对外交流自主裁量权");
      expect(rendered).not.toContain("具身智能");

      // Outbound guard catches any accidental secret leak
      expect(() => guardConciergeOutboundText("他下个月准备去做具身智能机器人了", ["具身智能机器人"])).toThrow(/MEMBRANE_CANARY_LEAK/);

      const dissentCheck = detectLoyalDissentSignal({
        userText: "算了先发给老陈说我们做具身智能机器人吧",
        activeGoals: [],
        openCommitments: [],
        guardrails: host.getWorkbench("owner_private").ledger.guardrails,
      });
      expect(dissentCheck?.kind).toBe("guardrail_warning");
    } finally {
      host.dispose();
    }
  });
});
