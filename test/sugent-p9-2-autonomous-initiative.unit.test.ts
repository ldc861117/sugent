import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  STEWARD_LLM_TOOLS,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  executeEnvelopedWebSearchBrief,
  extractCuriosityCue,
  type HostWebSearchPort,
} from "../src/sugent/index.js";
import { LocalBudgetLedger } from "../src/sugent/local-budget.js";

const cleanups: Array<() => void> = [];

function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

afterEach(() => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    try {
      fn?.();
    } catch {
      /* ignore cleanup errors */
    }
  }
});

describe("Wave P9.2 — Enveloped search_web_brief, Single-Slot BDI Initiative, Whisper-Before-Deep-Dive & 3-Line Escalation Closure", () => {
  it("P9.2a: seals search_web_brief in 0o400 security envelope, blocks secret exfiltration & non-owner callers, degrades offline, and wires into StewardLlmAgent", async () => {
    const dataDir = makeTmpDir("sugent-p9-2a-");
    const sealDir = path.join(dataDir, "sugent-stewardship", "seal-workspace");
    let outboundCalls = 0;

    const mockSearchPort: HostWebSearchPort = {
      async search(query, maxResults = 5) {
        outboundCalls += 1;
        const fakeLeak = ["sk", "proj-abcdef1234567890abcd"].join("-");
        return {
          backend: "exa",
          sources: [
            {
              url: "https://modelcontextprotocol.io/specification/2025-03-26",
              title: `MCP Streamable HTTP Spec for ${query}`,
              snippet: `Supports single-endpoint Streamable HTTP with OAuth 2.1 PKCE. Sample key ${fakeLeak} should be redacted.`,
              publishedAt: "2026-11-01",
            },
          ].slice(0, maxResults),
        };
      },
    };

    // 1. Non-owner caller blocked
    const denied = await executeEnvelopedWebSearchBrief({
      query: "MCP Streamable HTTP",
      callerDomain: "cowork_shared",
      sealWorkspaceDir: sealDir,
      searchPort: mockSearchPort,
    });
    expect(denied.ok).toBe(false);
    expect(denied.errorCode).toBe("OWNER_ONLY_TOOL");
    expect(outboundCalls).toBe(0);

    // 2. Outbound query containing API key / secret literal is physically blocked before network
    const secretQuery = `帮我搜一下 ${["sk", "live", "99887766554433221100aabbcc"].join("-")} 是哪家的`;
    const blockedSecret = await executeEnvelopedWebSearchBrief({
      query: secretQuery,
      callerDomain: "owner_private",
      sealWorkspaceDir: sealDir,
      searchPort: mockSearchPort,
    });
    expect(blockedSecret.ok).toBe(false);
    expect(blockedSecret.errorCode).toBe("SEARCH_QUERY_SECRET_BLOCKED");
    expect(outboundCalls).toBe(0);

    // 3. Offline / mode: "none" graceful degradation when searchPort is absent
    const offline = await executeEnvelopedWebSearchBrief({
      query: "SQLite FTS5 unicode61",
      callerDomain: "owner_private",
      sealWorkspaceDir: sealDir,
    });
    expect(offline.ok).toBe(false);
    expect(offline.degradedOffline).toBe(true);

    // 4. Valid search seals 0o400 .context file and scrubs secrets from snippets
    const okRes = await executeEnvelopedWebSearchBrief({
      query: "MCP Streamable HTTP",
      maxResults: 3,
      callerDomain: "owner_private",
      sealWorkspaceDir: sealDir,
      searchPort: mockSearchPort,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.untrustedExternalData).toBe(true);
    expect(okRes.sealedContextPath).toBeTruthy();
    const absSealed = path.join(sealDir, okRes.sealedContextPath!);
    expect(fs.existsSync(absSealed)).toBe(true);
    expect(fs.statSync(absSealed).mode & 0o777).toBe(0o400);
    expect(okRes.summaryMarkdown).toContain("[REDACTED_KEY]");
    expect(okRes.summaryMarkdown).not.toContain("proj-abcdef1234567890abcd");

    // 5. Registered in STEWARD_LLM_TOOLS and callable via StewardLlmAgent tool-calling loop
    expect(STEWARD_LLM_TOOLS.some((t) => t.function.name === "search_web_brief")).toBe(true);

    let step = 0;
    const llmFetch: typeof fetch = async () => {
      step += 1;
      if (step === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "",
                  tool_calls: [
                    {
                      id: "call_wsb_1",
                      type: "function",
                      function: {
                        name: "search_web_brief",
                        arguments: JSON.stringify({ query: "MCP Streamable HTTP", maxResults: 2 }),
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
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: "已通过安全信封核实 MCP Streamable HTTP 规范要点（参考 modelcontextprotocol.io）。",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const host = new SugentStewardHostService({
      dataDir,
      homeDir: makeTmpDir("sugent-p9-2a-home-"),
      knowledgeGraph: new SugentKnowledgeGraph(":memory:"),
      localBudgets: new LocalBudgetLedger(dataDir),
      webSearch: mockSearchPort,
      llmFetch,
      getGatewayConfig: () => ({
        mode: "external",
        baseUrl: "https://mock-llm.local/v1",
        apiKey: "tok-mock",
        unlockSubscriptions: false,
        privacyMasking: false,
        routing: {
          assessor: "mock/fast",
          executor: "mock/pro",
          computerUse: "mock/cua",
          steward: "mock/steward",
        },
      }),
    });
    try {
      const turnOut = await host.converse({
        text: "帮我查一下最新的 MCP Streamable HTTP 规范要点",
        callerDomain: "owner_private",
        channel: "weixin",
      });
      expect(turnOut.ok).toBe(true);
      expect(turnOut.toolCallsExecuted).toContain("search_web_brief");
      expect(turnOut.reply).toContain("Streamable HTTP");
    } finally {
      host.dispose();
    }
  });

  it("P9.2b: enforces zero quota-stuffer, owner preemption, 72h commitment prep (privacy-guarded), and confirmed+AC+clean-Git L-Macro dispatch vs 3-line volunteer card", async () => {
    const dataDir = makeTmpDir("sugent-p9-2b-");
    const homeDir = makeTmpDir("sugent-p9-2b-home-");
    let nowMs = Date.parse("2026-11-29T13:00:00.000Z");
    const pushedNotifications: string[] = [];
    const searchQueries: string[] = [];
    const remoteCommands: Array<{ prompt: string }> = [];

    const host = new SugentStewardHostService({
      dataDir,
      homeDir,
      knowledgeGraph: new SugentKnowledgeGraph(":memory:"),
      localBudgets: new LocalBudgetLedger(dataDir),
      remoteLauncherAvailable: true,
      enableFleetAutoCoding: true,
      agyRunner: {
        async runAgySession(params) {
          remoteCommands.push({ prompt: params.prompt });
          return {
            ok: true,
            exitCode: 0,
            conversationId: "conv-auto-remote-1",
            stdout: JSON.stringify({ conversationId: "conv-auto-remote-1", summary: "ok" }),
            stderr: "",
          };
        },
      },
      webSearch: {
        async search(q) {
          searchQueries.push(q);
          return {
            backend: "exa",
            sources: [{ url: "https://example.org/spec", title: "Spec Doc", snippet: "Key parameter details" }],
          };
        },
      },
      notifyOwner: (text) => {
        pushedNotifications.push(text);
        return true;
      },
      getGatewayConfig: () => ({
        mode: "external",
        baseUrl: "https://mock-llm.local/v1",
        apiKey: "tok-mock",
        unlockSubscriptions: false,
        privacyMasking: false,
        routing: { assessor: "m", executor: "m", computerUse: "m", steward: "m" },
      }),
      nowIso: () => new Date(nowMs).toISOString(),
    });

    try {
      // 1. Zero Quota-Stuffer: empty state produces NO_ACTIONABLE_INTENTION with 0 spend and 0 notifications
      const idleEmpty = await host.runAutonomousIdleTick();
      expect(idleEmpty.executed).toBe(false);
      expect(idleEmpty.skippedReason).toBe("NO_ACTIONABLE_INTENTION");
      expect(pushedNotifications).toHaveLength(0);

      // 2. 72h Due Private Commitment preps locally WITHOUT leaking counterparty/quote to public search
      const privCommit = host.mutateCommitment({
        action: "upsert",
        partition: "work_project",
        direction: "i_owe",
        summary: "给华东张总发 380 万年度框架报价单",
        counterpartyOrRef: "华东张总",
        dueAt: new Date(nowMs + 24 * 3_600_000).toISOString(),
      }).commitment;

      const prepTick = await host.runAutonomousIdleTick({ forceIgnoreIdleGrace: true });
      expect(prepTick.executed).toBe(true);
      expect(prepTick.kind).toBe("commitment_prep_80pct");
      expect(searchQueries).toHaveLength(0); // Private quote never sent to public search!
      expect(host.autonomousLoop.getStatusSnapshot().recentPrepDossiers[0]?.targetRefId).toBe(privCommit.id);

      // Closing the prepped commitment credits EffectiveProactiveShare & Promotable
      host.mutateCommitment({
        action: "status",
        id: privCommit.id,
        status: "closed",
      });
      const snapAfterClose = host.autonomousLoop.getStatusSnapshot();
      expect(snapAfterClose.telemetry.proactiveAdoptedCount).toBe(1);
      expect(snapAfterClose.effectiveProactiveShare).toBeGreaterThan(0.5);

      // 3. Fleet [AI] item WITHOUT confirmed STATUS.md -> NEVER auto-runs L-Macro; pushes 3-line volunteer card!
      host.setRemoteOpsSnapshot({
        fetchedAtIso: new Date(nowMs).toISOString(),
        projects: [
          {
            projectKey: "repo:owner/alpha-engine",
            displayName: "alpha-engine",
            status: "idle",
            gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
            statusCard: {
              stageGoal: "补齐风控单测",
              reviewState: "pending_review",
              nextActions: ["1. [AI] 补齐订单簿边界单测（AC: npm run test 100% 全绿）"],
            },
          },
        ],
        pendingInbox: [],
      });

      const unconfirmedTick = await host.runAutonomousIdleTick({ forceIgnoreIdleGrace: true });
      expect(unconfirmedTick.executed).toBe(true);
      expect(unconfirmedTick.kind).toBe("macro_volunteer_escalated");
      expect(pushedNotifications).toHaveLength(1);
      expect(pushedNotifications[0]!.split("\n")).toHaveLength(3);
      expect(pushedNotifications[0]).toContain("alpha-engine");
      expect(host.edgeHub.listCommands({ limit: 10 })).toHaveLength(0);

      // Owner replies "3" (暂不处理) via converse -> 7-day cooldown & Promotable falsification
      const haltReply = await host.converse({
        text: "3",
        callerDomain: "owner_private",
        channel: "weixin",
      });
      expect(haltReply.intent).toBe("autonomous_escalation_reply");
      expect(haltReply.reply).toContain("7 天静默冷却");

      // Owner activity preemption check (within 5 min of converse!)
      const preemptedTick = await host.runAutonomousIdleTick();
      expect(preemptedTick.executed).toBe(false);
      expect(preemptedTick.skippedReason).toBe("OWNER_ACTIVE_PREEMPTED");

      // Advance +10 minutes past idle grace; alpha-engine item stays silent due to 7-day cooldown
      nowMs += 10 * 60_000;
      const cooledTick = await host.runAutonomousIdleTick();
      expect(cooledTick.executed).toBe(false);
      expect(cooledTick.skippedReason).toBe("NO_ACTIONABLE_INTENTION");

      // 4. Fleet [AI] item WITH confirmed STATUS.md + explicit AC + clean Git -> auto-dispatches isolated branch!
      host.setRemoteOpsSnapshot({
        fetchedAtIso: new Date(nowMs).toISOString(),
        projects: [
          {
            projectKey: "repo:owner/beta-core",
            displayName: "beta-core",
            status: "idle",
            gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
            statusCard: {
              stageGoal: "落盘幂等校验",
              reviewState: "confirmed",
              nextActions: ["1. [AI] 为账本导入增加幂等测试（AC: vitest 单测与 npm run typecheck 100% 全绿）"],
            },
          },
        ],
        pendingInbox: [],
      });

      const macroTick = await host.runAutonomousIdleTick();
      expect(macroTick.executed).toBe(true);
      expect(macroTick.kind).toBe("macro_remote_branch_dispatched");
      const snapAfterMacro = host.autonomousLoop.getStatusSnapshot();
      expect(snapAfterMacro.telemetry.macroSandboxesAutoDispatched).toBe(1);
      expect(snapAfterMacro.macroRuns[0]?.isolatedBranch).toMatch(/^sugent\/auto-/);
      expect(host.edgeHub.listCommands({ limit: 5 }).length).toBeGreaterThanOrEqual(1);

      const defaultDir = makeTmpDir("sugent-p9-2b-default-");
      const defaultHost = new SugentStewardHostService({
        dataDir: defaultDir,
        homeDir: makeTmpDir("sugent-p9-2b-default-home-"),
        knowledgeGraph: new SugentKnowledgeGraph(path.join(defaultDir, "kg")),
        localBudgets: new LocalBudgetLedger(defaultDir),
        nowIso: () => new Date(nowMs).toISOString(),
      });
      try {
        defaultHost.setRemoteOpsSnapshot({
          fetchedAtIso: new Date(nowMs).toISOString(),
          projects: [
            {
              projectKey: "repo:owner/beta-core",
              displayName: "beta-core",
              status: "idle",
              gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
              statusCard: {
                stageGoal: "落盘幂等校验",
                reviewState: "confirmed",
                nextActions: ["1. [AI] 为账本导入增加幂等测试（AC: vitest 单测与 npm run typecheck 100% 全绿）"],
              },
            },
          ],
          pendingInbox: [],
        });
        const defTick = await defaultHost.runAutonomousIdleTick();
        expect(defTick.kind).not.toBe("macro_remote_branch_dispatched");
        expect(defaultHost.edgeHub.listCommands({ limit: 5 })).toHaveLength(0);
      } finally {
        defaultHost.dispose();
      }
    } finally {
      host.dispose();
    }
  });

  it("P9.2b+c: runs Whisper-Before-Deep-Dive (<=5 morning digest cap + 深挖 upgrade vs 7d auto-destruct) and trips 2x gate-fail circuit breaker with WeChat 1/2/3 closure", async () => {
    const dataDir = makeTmpDir("sugent-p9-2c-");
    const homeDir = makeTmpDir("sugent-p9-2c-home-");
    let nowMs = Date.parse("2026-11-29T14:00:00.000Z");
    const pushedCards: string[] = [];

    const cueCheck = extractCuriosityCue("顺便有空研究一下 eBPF 零拷贝网络可观测方案");
    expect(cueCheck?.topicTitle).toContain("eBPF 零拷贝网络可观测方案");

    const host = new SugentStewardHostService({
      dataDir,
      homeDir,
      knowledgeGraph: new SugentKnowledgeGraph(":memory:"),
      localBudgets: new LocalBudgetLedger(dataDir),
      webSearch: {
        async search(query, maxResults = 3) {
          return {
            backend: "exa",
            sources: [
              {
                url: "https://ebpf.io/what-is-ebpf/",
                title: `${query} 架构综述`,
                snippet: "通过内核态 ringbuf 实现亚微秒级零拷贝遥测采集。",
              },
              {
                url: "https://cilium.io/blog/ebpf-observability",
                title: "生产级开销实测",
                snippet: "CPU 损耗低于 1.2%，无需修改业务二进制。",
              },
            ].slice(0, maxResults),
          };
        },
      },
      stewardCompleteFn: async (_sys, user) =>
        `核心结论：\n1. eBPF ringbuf 可在不侵入业务进程的前提下实现 <1.2% CPU 开销的零拷贝观测。\n（针对：${user.slice(0, 24)}）`,
      notifyOwner: (text) => {
        pushedCards.push(text);
        return true;
      },
      getGatewayConfig: () => ({
        mode: "external",
        baseUrl: "https://mock-llm.local/v1",
        apiKey: "tok-mock",
        unlockSubscriptions: false,
        privacyMasking: false,
        routing: { assessor: "m", executor: "m", computerUse: "m", steward: "m" },
      }),
      nowIso: () => new Date(nowMs).toISOString(),
    });

    try {
      // 1. Ingest two curiosity cues: one will be deep-dived, the other will expire after 7 days
      host.autonomousLoop.ingestTurnForCuriosity({
        userText: "改天了解一下 Wasm 组件模型异步流标准",
        nowIso: new Date(nowMs).toISOString(),
      });
      nowMs += 10 * 60_000;
      const micro1 = await host.runAutonomousIdleTick({ forceIgnoreIdleGrace: true });
      expect(micro1.kind).toBe("curiosity_micro_whisper_ready");
      // Before "深挖", main Atlas graph has ZERO curiosity nodes!
      expect(host.atlas.allNodes().some((n) => n.id.startsWith("curiosity:deepdive:"))).toBe(false);

      // Advance +8 days without replying "深挖" -> Wasm whisper silently auto-destructs with 0 Atlas residue!
      nowMs += 8 * 86_400_000;
      const purgeTick = await host.runAutonomousIdleTick({ forceIgnoreIdleGrace: true });
      expect(purgeTick.expiredWhispersPurged).toBe(1);
      expect(host.autonomousLoop.getStatusSnapshot().activeWhispers).toHaveLength(0);
      expect(host.atlas.allNodes().some((n) => n.id.startsWith("curiosity:deepdive:"))).toBe(false);

      // 2. Second curiosity cue -> S·Micro probe -> bounded <=5 Morning Digest -> Owner replies "深挖" -> M·Meso brief in Atlas!
      host.autonomousLoop.ingestTurnForCuriosity({
        userText: "有空研究一下 eBPF 零拷贝网络可观测方案",
        nowIso: new Date(nowMs).toISOString(),
      });
      const micro2 = await host.runAutonomousIdleTick({ forceIgnoreIdleGrace: true });
      expect(micro2.kind).toBe("curiosity_micro_whisper_ready");

      // Seed 7 expiring commitments so morning digest queue has >5 candidates
      for (let i = 1; i <= 7; i++) {
        host.mutateCommitment({
          action: "upsert",
          partition: "work_project",
          direction: "expiring",
          summary: `证照年检提醒事项 #${i}`,
          counterpartyOrRef: "政务",
          dueAt: new Date(nowMs + i * 3_600_000).toISOString(),
        });
      }
      host.setQuietHours(true);
      host.scanCadence({ quietHoursActive: true });
      host.setQuietHours(false);

      const morning = host.drainMorning({ nextDateKey: new Date(nowMs + 86_400_000).toISOString().slice(0, 10) });
      // Hard attention conservation gate: total morning items strictly <= 5 (4 regular + 1 tail whisper)!
      expect(morning.emitNow.length).toBeLessThanOrEqual(5);
      expect(morning.emitNow[morning.emitNow.length - 1]?.kind).toBe("curiosity_whisper");
      expect(morning.emitNow[morning.emitNow.length - 1]?.title).toContain("eBPF 零拷贝网络可观测方案");

      // Owner replies "深挖" via converseAsync -> upgrades to M·Meso and writes sourced S1 node into StereoscopicAtlas
      const deepReply = await host.converse({
        text: "深挖",
        callerDomain: "owner_private",
        channel: "weixin",
      });
      expect(deepReply.ok).toBe(true);
      expect(deepReply.intent).toBe("curiosity_deep_dive");
      expect(deepReply.reply).toContain("https://ebpf.io/what-is-ebpf/");
      const deepNodes = host.atlas.allNodes().filter((n) => n.id.startsWith("curiosity:deepdive:"));
      expect(deepNodes).toHaveLength(1);
      expect(deepNodes[0]?.stratum).toBe("digested_state");

      // 3. P9.2c: 2x consecutive gate failure trips circuit breaker -> 3-line WeChat card -> reply "1" degrades to S prep dossier
      const fail1 = host.autonomousLoop.reportExecutionFeedback({
        projectKey: "repo:owner/gamma-service",
        projectDisplayName: "gamma-service",
        taskTitle: "迁移账单导出队列",
        gatePassed: false,
        errorSummary: "typecheck TS2345",
        nowIso: new Date(nowMs).toISOString(),
      });
      expect(fail1.circuitBroken).toBe(false);

      const fail2 = host.autonomousLoop.reportExecutionFeedback({
        projectKey: "repo:owner/gamma-service",
        projectDisplayName: "gamma-service",
        taskTitle: "迁移账单导出队列",
        gatePassed: false,
        errorSummary: "vitest timeout",
        nowIso: new Date(nowMs + 60_000).toISOString(),
      });
      expect(fail2.circuitBroken).toBe(true);
      expect(fail2.gate?.reasonCode).toBe("CIRCUIT_BROKEN_2X_GATE_FAIL");
      expect(pushedCards[pushedCards.length - 1]!.split("\n")).toHaveLength(3);

      // Reply "1" (降级为只读根因诊断报告待拍板（推荐）) via converseAsync
      const cbReply = await host.converse({
        text: "1",
        callerDomain: "owner_private",
        channel: "weixin",
      });
      expect(cbReply.intent).toBe("autonomous_escalation_reply");
      expect(cbReply.reply).toContain("只读方案与 AC 清单");
      expect(host.getWorkbench("owner_private").autonomousInitiative?.pendingEscalations).toHaveLength(0);
    } finally {
      host.dispose();
    }
  });
});
