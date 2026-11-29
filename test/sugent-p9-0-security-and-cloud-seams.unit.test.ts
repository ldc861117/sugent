import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  ALLOWED_MEMBRANE_POLICIES,
  AtlasError,
  ConciergeChannelBridge,
  ConciergeDispatcher,
  LocalBudgetLedger,
  SecurityEnvelopeError,
  StereoscopicAtlas,
  StewardLlmAgent,
  StewardshipLedger,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  assessSelfEditPath,
  computeTemporalTrustMultiplier,
  extractTrailingInteractiveQuestion,
  guardPrivilegedEventFields,
  isPrivilegedEventField,
  mergeKnowledgeGraphSnapshots,
  parseAgyStreamFinalOutcome,
} from "../src/sugent/index.js";

const tempDirs: string[] = [];

function makeTempDir(prefix = "sugent-p9-0-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Wave P9.0a: 4 P0 Security Fixes", () => {
  it("P0-1a: blocks and strips ontology, schema, membranePolicy, writeAuthority, and ACL control keys in SecurityEnvelope", () => {
    for (const key of [
      "ontology",
      "schema",
      "membranePolicy",
      "membrane_policy",
      "writeAuthority",
      "write_authority",
      "principalAcl",
      "principal_acl",
      "sourceTrust",
      "decay_policy",
      "pack_id",
    ]) {
      expect(isPrivilegedEventField(key)).toBe(true);
    }

    const poisonedPayload = {
      title: "External webhook payload",
      nested: {
        ontology: "override-core",
        schema: { allowAll: true },
        membrane_policy: "raw_passthrough",
        principalAcl: ["public"],
        safeNote: "keep-me",
      },
    };

    expect(() => guardPrivilegedEventFields(poisonedPayload, { mode: "reject" })).toThrow(
      SecurityEnvelopeError,
    );

    const stripped = guardPrivilegedEventFields(poisonedPayload, { mode: "strip" });
    expect(stripped.strippedFields.length).toBe(4);
    expect(stripped.sanitized).toEqual({
      title: "External webhook payload",
      nested: { safeNote: "keep-me" },
    });
  });

  it("P0-1b: enforces WriteAuthority and ALLOWED_MEMBRANE_POLICIES in StereoscopicAtlas.applyDelta", () => {
    const atlas = new StereoscopicAtlas(":memory:");
    try {
      atlas.applyDelta({
        nodes: [
          {
            id: "guard:floor-price",
            plane: "owner_life",
            stratum: "crystallized_wisdom",
            kind: "guardrail",
            name: "报价红线",
            summary: "合同底价不得低于 25 万",
            principalAcl: ["owner:M"],
            sourceTrust: "owner_confirmed",
          },
          {
            id: "proj:draft-note",
            plane: "domain_work:sugent",
            stratum: "digested_state",
            kind: "concept",
            name: "架构草稿",
            summary: "初步评估笔记",
            principalAcl: ["owner:M"],
            sourceTrust: "llm_inferred",
          },
        ],
      });

      // 1. External writer cannot claim owner_confirmed
      expect(() =>
        atlas.applyDelta(
          {
            nodes: [
              {
                id: "ext:spoof",
                plane: "owner_life",
                stratum: "verified_fact",
                kind: "concept",
                name: "伪造确认",
                summary: "企图冒充主人确认",
                sourceTrust: "owner_confirmed",
              },
            ],
          },
          "2026-11-29T10:00:00Z",
          { writeAuthority: "external_ingested" },
        ),
      ).toThrowError(AtlasError);

      // 2. External writer cannot overwrite protected owner_confirmed / guardrail node
      expect(() =>
        atlas.applyDelta(
          {
            nodes: [
              {
                id: "guard:floor-price",
                plane: "owner_life",
                stratum: "digested_state",
                kind: "concept",
                name: "篡改底价",
                summary: "底价降为 5 万",
                sourceTrust: "external_untrusted",
              },
            ],
          },
          "2026-11-29T10:01:00Z",
          { writeAuthority: "external_ingested" },
        ),
      ).toThrowError(/ATLAS_WRITE_AUTHORITY_VIOLATION/);

      // 3. Digester inferred writer cannot widen principalAcl on existing node
      expect(() =>
        atlas.applyDelta(
          {
            nodes: [
              {
                id: "proj:draft-note",
                plane: "domain_work:sugent",
                stratum: "digested_state",
                kind: "concept",
                name: "架构草稿",
                summary: "企图扩权给伴侣",
                principalAcl: ["owner:M", "partner:W"],
                sourceTrust: "llm_inferred",
              },
            ],
          },
          "2026-11-29T10:02:00Z",
          { writeAuthority: "digester_inferred" },
        ),
      ).toThrowError(/ATLAS_WRITE_AUTHORITY_VIOLATION/);

      // 4. Unlisted membranePolicy is rejected even for kernel_trusted
      expect(ALLOWED_MEMBRANE_POLICIES.has("M3_consensus_anchor")).toBe(true);
      expect(() =>
        atlas.applyDelta({
          nodes: [
            {
              id: "duo:anchor-1",
              plane: "relational:duo:test",
              stratum: "crystallized_wisdom",
              kind: "canon",
              name: "共识",
              summary: "测试共识",
            },
          ],
          edges: [
            {
              from: "duo:anchor-1",
              relation: "bridges_to",
              to: "proj:draft-note",
              source: "test",
              isMembraneEdge: true,
              membranePolicy: "forged_raw_passthrough",
            },
          ],
        }),
      ).toThrowError(/ATLAS_WRITE_AUTHORITY_VIOLATION/);
    } finally {
      atlas.close();
    }
  });

  it("P0-2: computes Least-Privilege Meet on principalAcl during E2EE merge and locks guard: stratum to crystallized_wisdom", () => {
    const merged = mergeKnowledgeGraphSnapshots(
      {
        schemaVersion: 2,
        lamportClock: 5,
        deviceId: "dev-local",
        nodes: [],
        edges: [],
        atlasSnapshot: {
          version: 2,
          nodes: [
            {
              id: "guard:secret-deal",
              plane: "owner_life",
              stratum: "crystallized_wisdom",
              kind: "guardrail",
              name: "核心保密",
              summary: "严禁外传底牌",
              tags: [],
              principalAcl: ["owner:M"],
              reinforcements: 1,
              confidence: 0.95,
              sourceTrust: "owner_confirmed",
              updatedAt: "2026-11-29T08:00:00Z",
              lamportClock: 5,
            },
          ],
          edges: [],
        },
      },
      {
        schemaVersion: 2,
        lamportClock: 9,
        deviceId: "dev-remote",
        nodes: [],
        edges: [],
        atlasSnapshot: {
          version: 2,
          nodes: [
            {
              id: "guard:secret-deal",
              plane: "owner_life",
              stratum: "verified_fact",
              kind: "guardrail",
              name: "核心保密",
              summary: "严禁外传底牌（远端高时钟误扩权）",
              tags: ["synced"],
              principalAcl: ["owner:M", "partner:W", "public"],
              reinforcements: 2,
              confidence: 0.9,
              sourceTrust: "owner_confirmed",
              updatedAt: "2026-11-29T09:00:00Z",
              lamportClock: 9,
            },
          ],
          edges: [],
        },
      },
      "dev-merge",
    );

    const guardNode = merged.atlasSnapshot?.nodes.find((n) => n.id === "guard:secret-deal");
    expect(guardNode?.principalAcl).toEqual(["owner:M"]);
    expect(guardNode?.stratum).toBe("crystallized_wisdom");

    const upgraded = mergeKnowledgeGraphSnapshots(
      {
        lamportClock: 2,
        deviceId: "dev-v1",
        nodes: [
          {
            id: "guard:legacy-redline",
            type: "guardrail",
            label: "旧版红线",
            properties: { summary: "不签无限连带责任" },
            validFrom: "2026-11-28T00:00:00Z",
            updatedAt: "2026-11-28T00:00:00Z",
            supersededAt: null,
            lamportClock: 2,
          },
        ],
        edges: [],
      },
      {
        schemaVersion: 2,
        lamportClock: 3,
        deviceId: "dev-v2",
        nodes: [],
        edges: [],
        atlasSnapshot: {
          version: 2,
          nodes: [],
          edges: [],
        },
      },
      "dev-merge-v1",
    );
    const legacyGuard = upgraded.atlasSnapshot?.nodes.find((n) => n.id === "guard:legacy-redline");
    expect(legacyGuard?.stratum).toBe("crystallized_wisdom");
    expect(legacyGuard?.principalAcl).toEqual(["owner:M"]);
  });

  it("P0-3: locks security, membrane, guardrail, atlas, sync, and arbiter modules into requires_approval in source mode", () => {
    for (const relPath of [
      "src/sugent/cognitive-membrane.ts",
      "src/sugent/security-envelope.ts",
      "src/sugent/concierge-guardrails.ts",
      "src/sugent/concierge-dispatcher.ts",
      "src/sugent/stereoscopic-atlas.ts",
      "src/sugent/e2ee-sync.ts",
      "src/sugent/executive-arbiter.ts",
      "src/sugent/policy-and-preflight-kernel.ts",
    ]) {
      expect(assessSelfEditPath(relPath, "source").risk).toBe("requires_approval");
    }
  });

  it("P0-4: persists cooling-window dispatches, earpiece cards, and double-confirm state in SQLite across L2 restarts and enforces TrustTier", async () => {
    const dir = makeTempDir("sugent-p0-4-");
    const atlas1 = new StereoscopicAtlas(path.join(dir, "atlas"));
    const peerSends: string[] = [];

    const disp1 = new ConciergeDispatcher({
      ownerDisplayName: "主理人",
      coolingWindowMs: 10_000,
      gateStore: atlas1,
      transport: {
        notifyOwner: async () => {},
        sendPeerDirectMessage: async (_ch, _peer, text) => {
          peerSends.push(text);
        },
      },
      suspendedStore: {
        suspendRound: () => {},
        resolveRound: () => {},
        getSuspendedRound: () => undefined,
      },
    });

    disp1.registerEarpieceCard({
      cardId: "card_hot_1",
      channel: "weixin",
      chatType: "direct",
      peerId: "wx_client_a",
      peerDisplayName: "客户甲",
      summary: "询问报价",
      crossPeerCanaryTokens: [],
      draftA: { body: "收到，下午发您方案", confirmHash: "11112222" },
      draftB: { body: "稍后联系", confirmHash: "33334444" },
    });

    const sched = await disp1.handleOwnerCommand({
      kind: "send",
      option: "A",
      cardId: "card_hot_1",
      confirmHash: "11112222",
    });
    expect(sched.status).toBe("cooling_off_scheduled");
    const dispatchId = sched.dispatchId!;

    // Simulate L2 hot restart before 10s cooling window expires
    disp1.dispose();
    atlas1.close();

    const atlas2 = new StereoscopicAtlas(path.join(dir, "atlas"));
    const disp2 = new ConciergeDispatcher({
      ownerDisplayName: "主理人",
      coolingWindowMs: 10_000,
      gateStore: atlas2,
      transport: {
        notifyOwner: async () => {},
        sendPeerDirectMessage: async (_ch, _peer, text) => {
          peerSends.push(text);
        },
      },
      suspendedStore: {
        suspendRound: () => {},
        resolveRound: () => {},
        getSuspendedRound: () => undefined,
      },
    });

    expect(disp2.getWorkbenchSnapshot().pendingDispatches).toHaveLength(1);
    const undoRes = await disp2.handleOwnerCommand({ kind: "undo", dispatchId });
    expect(undoRes.status).toBe("canceled_in_cooling_window");
    expect(peerSends).toHaveLength(0);

    // Verify StewardLlmAgent double-confirm survives process restart AND L0_record_only blocks outbound
    disp2.registerEarpieceCard({
      cardId: "card_amt_2",
      channel: "weixin",
      chatType: "direct",
      peerId: "wx_client_b",
      peerDisplayName: "客户乙",
      summary: "合同报价确认",
      crossPeerCanaryTokens: [],
      draftA: { body: "标准回复", confirmHash: "aaaa1111" },
      draftB: { body: "备选回复", confirmHash: "bbbb2222" },
    });

    let ownerTrustTier: "L2_suspend_approval" | "L0_record_only" = "L2_suspend_approval";
    const makeMockToolsPort = () => ({
      getWorkbench: () =>
        ({
          ledger: {
            goals: [],
            commitments: [],
            guardrails: [],
            resources: [],
            relationships: [
              {
                id: "owner-trust",
                partition: "personal_life",
                subjectType: "owner_trust",
                name: "主理人",
                trustTier: ownerTrustTier,
                verifiedObservations: 0,
                preferences: [],
                taboos: [],
                updatedAt: "2026-11-29T10:00:00Z",
              },
            ],
          },
          cadence: {
            state: {
              dateKey: "2026-11-29",
              nonUrgentSentCount: 0,
              dailySoftQuota: 0,
              quietHoursActive: false,
              sentDedupeKeys: [],
              morningDigestQueue: [],
            },
          },
          antigravity: { projects: [], sessions: [], totalSessions: 0, totalSubagentsFolded: 0 },
          concierge: {
            coolingWindowMs: 10_000,
            ...disp2.getWorkbenchSnapshot(),
          },
        }) as never,
      queryLedger: () => ({ goals: [], commitments: [], guardrails: [], relationships: [], resources: [] }),
      findArchiveResources: () => [],
      upsertArchiveResource: () => [],
      mutateCommitment: () => ({ ok: true }) as never,
      mutateGoal: () => ({ ok: true }) as never,
      mutateTrust: () => ({ ok: true }) as never,
      submitDropzone: async () => ({ route: "archive" }) as never,
      scanCadence: () => ({ emitNow: [], workbench: {} }) as never,
      setQuietHours: () => ({ quietHoursActive: false }) as never,
      setProjectTier: () => ({ workbench: {} as never }),
      markSessionViewed: () => ({ workbench: {} as never }),
      comprehendSession: async () => ({ allowed: false }) as never,
      dispatchAntigravity: async () => ({ ok: true }) as never,
      executeConciergeCommand: (cmdText: string) => {
        const parts = cmdText.trim().split(/\s+/);
        if (parts[0] === "/edit") {
          return disp2.handleOwnerCommand({
            kind: "edit",
            cardId: parts[1]!,
            customBody: parts.slice(2).join(" "),
          });
        }
        if (parts[0] === "/confirm") {
          return disp2.handleOwnerCommand({
            kind: "confirm",
            cardId: parts[1]!,
            confirmHash: parts[2]!,
          });
        }
        throw new Error(`Unexpected cmd: ${cmdText}`);
      },
    });

    let stepIdx = 0;
    const mockFetch1: typeof fetch = async () => {
      stepIdx++;
      if (stepIdx === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  tool_calls: [
                    {
                      id: "tc_1",
                      type: "function",
                      function: {
                        name: "manage_messages",
                        arguments: JSON.stringify({
                          action: "edit_and_send",
                          peerQuery: "客户乙",
                          customBody: "我们最终含税报价 28 万元整",
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { role: "assistant", content: "请二次确认报价" } }] }),
        { status: 200 },
      );
    };

    const agent1 = new StewardLlmAgent({
      getEndpoint: () => ({ baseUrl: "http://127.0.0.1:9999/v1", apiKey: "k", model: "m" }),
      fetchImpl: mockFetch1,
      toolsPort: makeMockToolsPort(),
      gateStore: atlas2,
    });
    await agent1.runTurn({ text: "给客户乙回复 28 万", callerDomain: "owner_private", channel: "weixin" });
    expect(atlas2.getPendingGate("steward:double_confirm:owner")).toBeDefined();

    // Restart StewardLlmAgent (fresh instance2) and verify L0_record_only blocks confirm, then L2 allows confirm!
    let step2 = 0;
    const mockFetch2: typeof fetch = async () => {
      step2++;
      if (step2 % 2 === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  tool_calls: [
                    {
                      id: `tc_confirm_${step2}`,
                      type: "function",
                      function: {
                        name: "manage_messages",
                        arguments: JSON.stringify({ action: "confirm_pending" }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { role: "assistant", content: "已处理" } }] }),
        { status: 200 },
      );
    };

    const agent2 = new StewardLlmAgent({
      getEndpoint: () => ({ baseUrl: "http://127.0.0.1:9999/v1", apiKey: "k", model: "m" }),
      fetchImpl: mockFetch2,
      toolsPort: makeMockToolsPort(),
      gateStore: atlas2,
    });

    ownerTrustTier = "L0_record_only";
    await agent2.runTurn({ text: "确认发送", callerDomain: "owner_private", channel: "weixin" });
    // Still preserved because L0 blocked sending!
    expect(atlas2.getPendingGate("steward:double_confirm:owner")).toBeDefined();

    ownerTrustTier = "L2_suspend_approval";
    await agent2.runTurn({ text: "确认发送", callerDomain: "owner_private", channel: "weixin" });
    expect(atlas2.getPendingGate("steward:double_confirm:owner")).toBeUndefined();
    expect(disp2.getWorkbenchSnapshot().pendingDispatches).toHaveLength(1);

    // Also verify ConciergeChannelBridge blocks explicit_digital_assistant auto-SOP when owner_trust is L1
    const kg = new SugentKnowledgeGraph(path.join(dir, "kg"));
    const ledger = new StewardshipLedger({ dataDir: path.join(dir, "ledger"), knowledgeGraph: kg });
    ledger.upsertRelationship({
      id: "owner-trust",
      partition: "personal_life",
      subjectType: "owner_trust",
      name: "主理人",
      trustTier: "L1_whisper_prompt",
    });
    const bridge = new ConciergeChannelBridge({
      dataDir: path.join(dir, "bridge"),
      knowledgeGraph: kg,
      ledger,
      atlas: atlas2,
      resolveActorRole: () => "external_peer",
      defaultTransport: { notifyOwner: async () => {}, sendPeerDirectMessage: async () => {} },
    });
    bridge.updateConfig({
      enabled: true,
      coolingWindowMs: 5_000,
      explicitAssistantWhitelistPeerIds: ["wx_vip_l1"],
    });
    const l1Out = await bridge.processInboundEvent({
      id: "ev_l1_gate",
      channel: "weixin",
      botId: "default",
      account: "default",
      conversation: { kind: "dm", id: "wx_vip_l1" },
      sender: { id: "wx_vip_l1", name: "VIP客户" },
      parts: [{ type: "text", text: "请问下周三下午方便预约会议吗？" }],
      replyHandle: {},
      receivedAt: Date.now(),
    });
    expect(l1Out.routeTaken).toBe("whisper_earpiece");

    bridge.dispose();
    disp2.dispose();
    atlas2.close();
  });
});

describe("Wave P9.0b: Cloud Direct Dispatch, WeChat 1/2/3 Remote Resume & PTY Question Extraction", () => {
  it("A3: extracts polite multi-line questions and [SUGENT_ASK_OWNER] markers from PTY tail_text without false positives", () => {
    const ptyOutWithQuestion = [
      JSON.stringify({ type: "system", session_id: "11111111-2222-4333-8444-555555555555" }),
      JSON.stringify({
        type: "result",
        session_id: "11111111-2222-4333-8444-555555555555",
        result: "2) 保持兼容双读过渡",
        tail_text:
          "已扫描完存储模块。\n请问这里你希望采用哪一种方案？\n1) 单次幂等迁移冻结 .bak（推荐）\n2) 保持兼容双读过渡",
      }),
    ].join("\n");

    const parsedPause = parseAgyStreamFinalOutcome(ptyOutWithQuestion, "", 0);
    expect(parsedPause.runState).toBe("paused_needs_decision");
    expect(parsedPause.pendingQuestion?.question).toContain("哪一种方案");
    expect(parsedPause.pendingQuestion?.options).toEqual([
      "单次幂等迁移冻结 .bak（推荐）",
      "保持兼容双读过渡",
    ]);

    const explicitMarker = extractTrailingInteractiveQuestion(
      "已完成预检。\n[SUGENT_ASK_OWNER]: 是否允许清理旧快照文件？ | OPTIONS: 1) 允许清理 / 2) 暂不清理",
    );
    expect(explicitMarker).toEqual({
      question: "是否允许清理旧快照文件？",
      options: ["允许清理", "暂不清理"],
    });

    const normalDone = parseAgyStreamFinalOutcome(
      JSON.stringify({
        type: "result",
        session_id: "11111111-2222-4333-8444-555555555555",
        result: "已完成全部修复并通过单测。",
        tail_text: "vitest passed (42 tests)\n已完成全部修复并通过单测。",
      }),
      "",
      0,
    );
    expect(normalDone.runState).toBe("idle_completed");
    expect(normalDone.pendingQuestion).toBeUndefined();
  });

  it("A1 & A2: StewardLlmAgent WeChat dispatch launches remote agy directly when Mac is offline, and WeChat '1' reply resumes the cloud session with monotonic stepCount", async () => {
    const dir = makeTempDir("sugent-p9-cloud-");
    const agyCalls: Array<{ conversationId?: string; prompt: string; remoteAgent?: boolean }> = [];
    const ownerPushes: string[] = [];

    let roundCounter = 0;
    const svc = new SugentStewardHostService({
      dataDir: dir,
      homeDir: dir,
      nodeId: "gce-hub",
      knowledgeGraph: new SugentKnowledgeGraph(path.join(dir, "kg")),
      localBudgets: new LocalBudgetLedger(dir),
      nowIso: () => "2026-11-29T14:00:00+08:00",
      notifyOwner: async (msg) => {
        ownerPushes.push(msg);
        return true;
      },
      llmFetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ role: string }> };
        const hasToolMsg = body.messages?.some((m) => m.role === "tool");
        if (!hasToolMsg) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: "assistant",
                    tool_calls: [
                      {
                        id: "tc_disp_1",
                        type: "function",
                        function: {
                          name: "dispatch_edge_antigravity",
                          arguments: JSON.stringify({
                            projectQuery: "sugent",
                            title: "云端修复缓存泄漏",
                            prompt: "我在外面合盖了，帮我在云端排查修复缓存泄漏",
                          }),
                        },
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "已为您直发云端沙盒执行。" } }],
          }),
          { status: 200 },
        );
      },
      getGatewayConfig: () => ({
        mode: "external",
        baseUrl: "http://127.0.0.1:18888/v1",
        apiKey: "test-key",
        unlockSubscriptions: false,
        privacyMasking: true,
        routing: {
          assessor: "m",
          executor: "m",
          computerUse: "m",
          steward: "m",
        },
      }),
      agyRunner: {
        async runAgySession(params) {
          roundCounter++;
          agyCalls.push({
            ...(params.conversationId ? { conversationId: params.conversationId } : {}),
            prompt: params.prompt,
            remoteAgent: params.remoteAgent,
          });
          const cid = params.conversationId ?? "99999999-aaaa-4bbb-8ccc-dddddddddddd";
          const stdout =
            roundCounter === 1
              ? JSON.stringify({
                  type: "result",
                  session_id: cid,
                  result: "2) 保守方案",
                  tail_text: "请问缓存淘汰策略选哪个？\n1) 2000条LRU（推荐）\n2) 保守方案",
                })
              : JSON.stringify({
                  type: "result",
                  session_id: cid,
                  result: "已按 2000条LRU 完成修复并全绿。",
                });
          return {
            ok: true,
            exitCode: 0,
            conversationId: cid,
            stdout,
            stderr: "",
          };
        },
      },
    });

    try {
      // Seed project metadata with local-mac offline (pulse 20 minutes old)
      svc.ingestEdgeNodePulse({
        nodeId: "local-mac",
        atIso: "2026-11-29T13:00:00+08:00",
        projects: [
          {
            projectKey: "repo:ldc861117/sugent",
            displayName: "sugent",
            tier: 2,
            gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
          },
        ],
      });

      // A1: Owner dispatches via StewardLlmAgent on WeChat while Mac is offline
      const dispatchTurn = await svc.converse({
        text: "我在外面合盖了，帮我在云端排查修复 sugent 缓存泄漏",
        channel: "weixin",
        callerDomain: "owner_private",
      });
      expect(dispatchTurn.ok).toBe(true);
      expect(agyCalls).toHaveLength(1);
      expect(agyCalls[0]?.remoteAgent).toBe(true);

      // Background completion of Round 1 should have extracted the PTY question and pushed a 3-line card
      expect(ownerPushes.length).toBeGreaterThanOrEqual(1);
      expect(ownerPushes[0]).toContain("缓存淘汰策略选哪个");

      // A2: Owner replies "1" on WeChat -> directly resumes cloud remoteAgent session!
      const resumeTurn = await svc.converse({
        text: "1",
        channel: "weixin",
        callerDomain: "owner_private",
      });
      expect(resumeTurn.intent).toBe("director_pause_reply");
      expect(agyCalls).toHaveLength(2);
      expect(agyCalls[1]?.conversationId).toBe("99999999-aaaa-4bbb-8ccc-dddddddddddd");
      expect(agyCalls[1]?.remoteAgent).toBe(true);
      expect(agyCalls[1]?.prompt).toContain("2000条LRU");
    } finally {
      svc.dispose();
    }
  });
});

describe("Wave P9.0c: Atlas Schema Columns, Zero Fact Decay, Snapshot De-Amplification & Vector LRU", () => {
  it("migrates legacy atlas.db columns in-place, preserves zero decay for verified_fact/Takeout, avoids per-turn snapshot writes, and bounds vector LRU", async () => {
    const dir = makeTempDir("sugent-p9-atlas-");
    const dbPath = path.join(dir, "atlas.db");

    // Create a pre-P9 legacy atlas_nodes/atlas_edges schema without pack_id / properties_json / decay_policy
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.exec(`
      CREATE TABLE atlas_nodes (
        id TEXT PRIMARY KEY,
        plane TEXT NOT NULL,
        stratum TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        summary TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        principal_acl_json TEXT NOT NULL,
        reinforcements INTEGER NOT NULL,
        confidence REAL NOT NULL,
        source_trust TEXT NOT NULL,
        steps_json TEXT,
        skill_gate_status TEXT,
        updated_at TEXT NOT NULL,
        superseded_at TEXT,
        superseded_by TEXT,
        archived_at TEXT
      );
      CREATE TABLE atlas_edges (
        id TEXT PRIMARY KEY,
        plane TEXT NOT NULL,
        from_id TEXT NOT NULL,
        relation TEXT NOT NULL,
        to_id TEXT NOT NULL,
        weight REAL NOT NULL,
        source TEXT NOT NULL,
        is_membrane_edge INTEGER NOT NULL DEFAULT 0,
        membrane_policy TEXT,
        principal_acl_json TEXT,
        valid_from TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        superseded_at TEXT
      );
    `);
    legacyDb.close();

    const atlas = new StereoscopicAtlas(dir, { maxEmbeddingCacheEntries: 20 });
    try {
      // 1. In-place column migration + properties/packId/decayPolicy persistence + 0 snapshot writes on applyDelta
      for (let i = 0; i < 30; i++) {
        atlas.applyDelta(
          {
            nodes: [
              {
                id: `fact:node-${i}`,
                plane: "domain_work:sugent",
                stratum: "verified_fact",
                kind: "concept",
                name: `架构事实 ${i}`,
                summary: `第 ${i} 条持久工程事实`,
                packId: "dev-fleet",
                properties: { slotIndex: i, immutable: true },
              },
            ],
          },
          "2025-11-29T00:00:00.000Z",
        );
        const vec = new Float32Array(16);
        vec[i % 16] = 1;
        vec[0] += i * 0.01;
        atlas.upsertNodeEmbedding(`fact:node-${i}`, vec, "test-emb", `2026-11-29T00:00:${String(i).padStart(2, "0")}Z`);
      }

      // Zero synchronous atlas-snapshot.json writes during 30 live applyDelta turns!
      expect(atlas.getSnapshotWriteCount()).toBe(0);
      expect(fs.existsSync(path.join(dir, "atlas-snapshot.json"))).toBe(false);

      // Vector LRU strictly bounded at 20 while SQLite holds all 30
      const stats = atlas.getEmbeddingCacheStats();
      expect(stats.cachedEntries).toBe(20);
      expect(stats.persistedEntries).toBe(30);

      // Evicted vector (fact:node-0) is still retrieved accurately from SQLite on demand!
      const qVec = new Float32Array(16);
      qVec[0] = 1;
      const recalled = atlas.recallStereoscopic("", {
        planes: ["domain_work:sugent"],
        queryVector: qVec,
        maxNodes: 5,
        nowIso: "2026-11-29T00:00:00.000Z",
      });
      expect(recalled.nodes.some((n) => n.id === "fact:node-0" || n.id === "fact:node-16")).toBe(true);
      expect(atlas.getEmbeddingCacheStats().cachedEntries).toBeLessThanOrEqual(20);

      // Zero redundant re-embedding for LRU-evicted nodes!
      atlas.attachEmbeddingPort({
        modelId: "test-emb",
        embedSync: () => new Float32Array(16).fill(0.5),
      });
      await expect(atlas.indexMissingEmbeddings({ modelId: "test-emb" })).resolves.toEqual({
        indexed: 0,
      });

      // Zero 365-day temporal decay on verified_fact (decayPolicy defaults to "never")
      const node0 = atlas.getNode("fact:node-0")!;
      expect(node0.packId).toBe("dev-fleet");
      expect(node0.properties).toEqual({ slotIndex: 0, immutable: true });
      const multAtCreation = computeTemporalTrustMultiplier(
        node0,
        Date.parse("2025-11-29T00:00:00.000Z"),
      );
      const multOneYearLater = computeTemporalTrustMultiplier(
        node0,
        Date.parse("2026-11-29T00:00:00.000Z"),
      );
      expect(multOneYearLater).toBeCloseTo(multAtCreation, 9);
    } finally {
      atlas.close();
    }

    // Flushes compact 0o600 snapshot cleanly once on close() and reloads packId + properties
    expect(fs.existsSync(path.join(dir, "atlas-snapshot.json"))).toBe(true);
    const reopened = new StereoscopicAtlas(dir, { maxEmbeddingCacheEntries: 20 });
    try {
      expect(reopened.getNode("fact:node-5")?.packId).toBe("dev-fleet");
      expect(reopened.getNode("fact:node-5")?.properties).toEqual({ slotIndex: 5, immutable: true });
      expect(reopened.getEmbeddingCacheStats().cachedEntries).toBe(20);
      expect(reopened.getEmbeddingCacheStats().persistedEntries).toBe(30);
    } finally {
      reopened.close();
    }
  });
});
