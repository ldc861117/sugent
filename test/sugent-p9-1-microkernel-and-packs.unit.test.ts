import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DomainPackRegistry,
  DomainPackValidationError,
  EpistemicDigestionLoop,
  PolicyTighteningError,
  STEWARD_LLM_TOOLS,
  StereoscopicAtlas,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  ZeroKnowledgeSyncClient,
  evaluateCapabilityAndPolicyPreflight,
  evaluatePolicyDecision,
  evaluatePromotableTransition,
  executeRigidMembraneOperator,
  parseAndValidateDomainPackJson,
  runAtlasSleepConsolidationAsync,
  validatePackPolicyTightening,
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

describe("Wave P9.1 — Unified Microkernel, 10->4 Atlas Convergence & Declarative DomainPacks", () => {
  it("P9.1a: migrates all 6 legacy JSON stores in a single SQLite transaction, freezes .migrated.bak (0o400, 14d prune), eliminates .json writes & guard double-writes, and syncs incremental E2EE changelog", async () => {
    const dataDir = makeTmpDir("sugent-p9-1a-");
    const homeDir = makeTmpDir("sugent-p9-1a-home-");
    const stewardshipDir = path.join(dataDir, "sugent-stewardship");
    const duoDir = path.join(dataDir, "duo-spaces", "duo-default");
    const duoKgDir = path.join(duoDir, "duo-kg");
    for (const d of [stewardshipDir, duoKgDir]) {
      fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    }

    const legacyFiles = {
      ledger: path.join(stewardshipDir, "ledger.json"),
      mind: path.join(stewardshipDir, "mind-journal.json"),
      gardener: path.join(stewardshipDir, "gardener-sandbox.json"),
      sim: path.join(dataDir, "self-evolution-sim.json"),
      scribe: path.join(stewardshipDir, "group-scribe-state.json"),
      duoVault: path.join(duoDir, "duo-vault.json"),
      duoKg: path.join(duoKgDir, "knowledge-graph.json"),
    };

    fs.writeFileSync(
      legacyFiles.ledger,
      JSON.stringify({
        version: 1,
        updatedAt: "2026-11-28T10:00:00.000Z",
        relationships: [
          {
            id: "owner-self",
            partition: "personal_life",
            subjectType: "owner_trust",
            name: "Owner",
            trustTier: "L2_suspend_approval",
            verifiedObservations: 2,
            taboos: [],
            preferences: [],
            openFavors: [],
            updatedAt: "2026-11-28T10:00:00.000Z",
          },
        ],
        goals: [
          {
            id: "goal-legacy-1",
            partition: "work_project",
            title: "收敛 P9 微内核底座",
            northStarCriterion: "全绿零回退",
            status: "active",
            createdAt: "2026-11-28T10:00:00.000Z",
            updatedAt: "2026-11-28T10:00:00.000Z",
          },
        ],
        commitments: [],
        resources: [],
        guardrails: [],
      }),
    );
    fs.writeFileSync(
      legacyFiles.mind,
      JSON.stringify({
        charterVersion: "1.0",
        updatedAt: "2026-11-28T10:00:00.000Z",
        entries: [
          {
            id: "mj-legacy-1",
            topicKey: "concise-style",
            surface: "steward_hub",
            hypothesis: "偏好先给结论再附证据链接",
            rationale: "历史复盘",
            status: "crystallized",
            stratum: "crystallized_wisdom",
            confidence: 0.9,
            confirmations: 3,
            contradictions: 0,
            evidenceNotes: ["s1", "s2", "s3"],
            createdAt: "2026-11-20T10:00:00.000Z",
            updatedAt: "2026-11-28T10:00:00.000Z",
          },
        ],
      }),
    );
    fs.writeFileSync(
      legacyFiles.gardener,
      JSON.stringify({
        version: 1,
        updatedAtIso: "2026-11-28T10:00:00.000Z",
        surpriseMomentum: 0.25,
        lastRunAtIso: "2026-11-28T10:00:00.000Z",
        hypotheses: [],
      }),
    );
    fs.writeFileSync(
      legacyFiles.sim,
      JSON.stringify({
        version: 1,
        updatedAtIso: "2026-11-28T10:00:00.000Z",
        clusters: [],
      }),
    );
    fs.writeFileSync(
      legacyFiles.scribe,
      JSON.stringify({
        version: 1,
        updatedAtIso: "2026-11-28T10:00:00.000Z",
        groups: {
          "grp-alpha@chatroom": {
            groupId: "grp-alpha@chatroom",
            groupName: "Alpha 研发群",
            messages: [],
            seenMessageIds: ["m1"],
          },
        },
        digests: [
          {
            digestId: "dig-legacy-1",
            groupId: "grp-alpha@chatroom",
            groupName: "Alpha 研发群",
            createdAtIso: "2026-11-28T10:00:00.000Z",
            status: "pending_approval",
            summaryLines: ["推进微内核收敛"],
            proposedCommitments: [],
            participantProfiles: [],
          },
        ],
      }),
    );
    fs.writeFileSync(
      legacyFiles.duoVault,
      JSON.stringify({
        version: 1,
        spaceId: "duo-default",
        updatedAt: "2026-11-28T10:00:00.000Z",
        synastrySummary: "理性与感性互补同频",
        crystals: [],
        commitments: [],
        reports: [],
      }),
    );
    fs.writeFileSync(
      legacyFiles.duoKg,
      JSON.stringify({
        version: 1,
        updatedAt: "2026-11-28T10:00:00.000Z",
        nodes: [
          {
            id: "duo-node-1",
            kind: "preference",
            name: "周五散步",
            summary: "周五晚留白散步不谈工作",
            tags: ["duo"],
            reinforcements: 3,
            updatedAt: "2026-11-28T10:00:00.000Z",
          },
        ],
        edges: [],
      }),
    );

    let clockMs = Date.parse("2026-11-29T08:00:00.000Z");
    const kg = new SugentKnowledgeGraph(path.join(dataDir, "sugent-kg"));
    const localBudgets = new LocalBudgetLedger(dataDir);
    const host = new SugentStewardHostService({
      dataDir,
      homeDir,
      knowledgeGraph: kg,
      localBudgets,
      nowIso: () => new Date(clockMs).toISOString(),
    });

    try {
      // 1. All 7 legacy JSON files were migrated and frozen to .migrated.bak (0o400)
      for (const file of Object.values(legacyFiles)) {
        expect(fs.existsSync(file)).toBe(false);
        const bak = `${file}.migrated.bak`;
        expect(fs.existsSync(bak)).toBe(true);
        const mode = fs.statSync(bak).mode & 0o777;
        expect(mode).toBe(0o400);
      }

      // 2. Migrated state is live in SugentStewardHostService via atlas.db
      expect(host.ledger.snapshotForCaller("owner_private").goals.some((g) => g.id === "goal-legacy-1")).toBe(true);
      expect(host.mindLoop.listEntries().some((e) => e.id === "mj-legacy-1")).toBe(true);
      expect(host.groupScribe.listDigests().some((d) => d.digestId === "dig-legacy-1")).toBe(true);
      expect(host.duoCrystallizer.getOwnerPanoramicView("duo-default").synastrySummary).toContain("理性与感性互补");
      expect(host.atlas.getNode("duo-node-1")?.plane).toBe("relational:duo:duo-default");

      // 3. Online mutations persist strictly to atlas.db without recreating legacy .json files
      host.mutateGoal({
        action: "upsert",
        id: "goal-p9-live",
        partition: "work_project",
        title: "完成增量 E2EE 验收",
        northStarCriterion: "双端零明文收敛",
      });
      host.mindLoop.recordJudgment({
        topicKey: "new-hyp",
        surface: "steward_hub",
        hypothesis: "早晨推送控制在 3 行以内",
        rationale: "注意力经济学",
      });
      host.duoCrystallizer.upsertCrystal({
        spaceId: "duo-default",
        topicKey: "calm-signal",
        kind: "consensus_tacit",
        title: "忙时先发安心信号",
        summary: "高压冲刺时先发一句报备再静音专注",
        forceCrystallize: true,
      });
      host.runGardener();

      for (const file of Object.values(legacyFiles)) {
        expect(fs.existsSync(file)).toBe(false);
      }

      // 4. PostTurnDigester secret-withholding directive writes a single guard:guard-* node (zero duplicate guard:secret-*)
      await host.postTurnDigester.digestTurnNow({
        channel: "weixin",
        peerId: "owner-1v1",
        userText: "我有个秘密，下季度融资估值底牌千万别跟外部顾问透露。",
        assistantReply: "已记入最高保密红线。",
      });
      const guardNodes = host.atlas.allNodes().filter((n) => n.id.startsWith("guard:"));
      expect(guardNodes).toHaveLength(1);
      expect(guardNodes[0]!.reinforcements).toBe(1);
      expect(guardNodes[0]!.decayPolicy).toBe("never");

      // 5. External KG write propagates via O(1) subscribeDelta without polling syncAtlasFromKnowledgeGraph()
      kg.applyDelta(
        {
          nodes: [
            {
              id: "proj:delta-live",
              kind: "project",
              name: "Delta Live Project",
              summary: "通过增量订阅直达 Atlas",
              tags: ["delta"],
            },
          ],
        },
        new Date(clockMs).toISOString(),
      );
      expect(host.atlas.getNode("proj:delta-live")?.summary).toContain("增量订阅");

      // 6. 14-day backup retention prunes >14d .migrated.bak while keeping <14d backups
      const expiredBak = `${legacyFiles.sim}.migrated.bak`;
      const freshBak = `${legacyFiles.ledger}.migrated.bak`;
      const sixteenDaysAgoMs = clockMs + 16 * 86_400_000;
      const prunedBefore = host.atlas.pruneExpiredMigrationBackups(clockMs);
      expect(prunedBefore).toHaveLength(0);
      expect(fs.existsSync(freshBak)).toBe(true);
      const prunedAfter16d = host.atlas.pruneExpiredMigrationBackups(sixteenDaysAgoMs);
      expect(prunedAfter16d).toContain(path.resolve(expiredBak));
      expect(fs.existsSync(expiredBak)).toBe(false);

      // 7. Incremental atlas_sync_changelog E2EE push/pull/apply across devices
      const syncStore = new Map<string, string>();
      const mockFetch: typeof fetch = async (input, init) => {
        const url = String(input);
        if (init?.method === "PUT") {
          const body = String(init.body ?? "");
          expect(body).not.toContain("完成增量 E2EE 验收");
          expect(body).not.toContain("Delta Live Project");
          syncStore.set(url, body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        const saved = syncStore.get(url);
        if (!saved) return new Response("Not Found", { status: 404 });
        return new Response(saved, { status: 200 });
      };

      const claims = {
        iss: "https://auth.sugent.test",
        aud: "sugent-desktop" as const,
        sub: "usr_p9_owner",
        idp: "google" as const,
        plan: "pro" as const,
        sync_enabled: true,
        sync_endpoint: "https://sync.sugent.test",
        iat: 1_764_000_000,
        exp: 1_900_000_000,
      };
      const passphrase = "correct-horse-battery-staple-p9-sync";
      const clientA = new ZeroKnowledgeSyncClient({
        fetchImpl: mockFetch,
        kdfIterations: 100_000,
      });
      const entries = host.atlas.listSyncChangelogSince(0, 500);
      expect(entries.length).toBeGreaterThan(0);
      const maxSeq = host.atlas.getLatestSyncSeq();
      await clientA.pushAtlasChangelogDelta({
        claims,
        bearerToken: "tok-test",
        passphrase,
        delta: {
          schemaVersion: 3,
          deviceId: "dev-a",
          baseSeq: 0,
          headSeq: maxSeq,
          lamportClock: 1,
          entries,
        },
      });

      const clientB = new ZeroKnowledgeSyncClient({
        fetchImpl: mockFetch,
        kdfIterations: 100_000,
      });
      const pulled = await clientB.pullAtlasChangelogDelta({
        claims,
        bearerToken: "tok-test",
        passphrase,
      });
      expect(pulled.remoteFound).toBe(true);
      expect(pulled.delta).toBeDefined();

      const atlasB = new StereoscopicAtlas(path.join(makeTmpDir("sugent-p9-1a-devb-"), "atlas"));
      cleanups.push(() => atlasB.close());
      const applied = atlasB.applySyncChangelogDelta(pulled.delta!.entries);
      expect(applied.appliedNodes).toBeGreaterThan(0);
      expect(applied.appliedKv).toBeGreaterThan(0);
      expect(atlasB.getNode("proj:delta-live")?.name).toBe("Delta Live Project");
      const syncedLedger = atlasB.getKvRecord<{ goals: Array<{ id: string }> }>("stewardship_ledger", "snapshot");
      expect(syncedLedger?.payload.goals.some((g) => g.id === "goal-p9-live")).toBe(true);
    } finally {
      host.dispose();
    }
  });

  it("P9.1b: enforces Least-Privilege Meet, monotonic pack policy tightening, and SalienceGate x ExecutiveArbiter x RuntimePreflight dynamic verdicts", () => {
    // 1. Generalized Principal Algebra & Least-Privilege Meet
    const peerDenied = evaluatePolicyDecision({
      actor: { kind: "external_peer", peerId: "wxid_guest" },
      resourcePlane: "owner_life",
      classification: "owner_private",
      action: "read",
    });
    expect(peerDenied.allowed).toBe(false);

    const partnerPocketDenied = evaluatePolicyDecision({
      actor: { kind: "participant", slot: "M", spaceId: "duo-default" },
      resourcePlane: "relational:duo:duo-default",
      classification: "symmetric_pocket",
      pocketOwnerSlot: "W",
      action: "read",
    });
    expect(partnerPocketDenied.allowed).toBe(false);
    expect(partnerPocketDenied.reasonCode).toBe("POLICY_SYMMETRIC_POCKET_ISOLATED");

    const tier0RemoteBlocked = evaluatePolicyDecision({
      actor: { kind: "owner" },
      resourcePlane: "domain_work:secret-core",
      classification: "domain_scoped",
      action: "remote_sandbox_dispatch",
      privacyTier: "local_only",
    });
    expect(tier0RemoteBlocked.allowed).toBe(false);
    expect(tier0RemoteBlocked.reasonCode).toBe("POLICY_TIER0_LOCAL_ONLY_LOCKED");

    // 2. Monotonic Tightening Gate rejects privilege escalation in pack.json
    expect(() =>
      validatePackPolicyTightening("evil-pack", {
        allowExecutableHooks: true,
      }),
    ).toThrow(PolicyTighteningError);
    expect(() =>
      validatePackPolicyTightening("lax-pack", {
        minTrustTierForOutbound: "L0_record_only",
      }),
    ).toThrow(PolicyTighteningError);
    expect(() =>
      validatePackPolicyTightening("strict-pack", {
        minTrustTierForOutbound: "L2_suspend_approval",
        forbidExternalRawRecall: true,
        allowedMembraneOperators: ["EnumCapsule", "WhitelistStyleCapsule"],
      }),
    ).not.toThrow();

    // 3. Dynamic Capability & Policy Preflight (L-Macro blocked on dirty git / unconfirmed STATUS; M-Meso degrades in mode:none)
    const dirtyGitMacro = evaluateCapabilityAndPolicyPreflight({
      horizon: "L",
      action: "remote_sandbox_dispatch",
      actor: { kind: "owner" },
      resourcePlane: "domain_work:sugent",
      classification: "domain_scoped",
      requiresCodingSandbox: true,
      trustTier: "L3_shadow_autonomous",
      riskLevel: "autonomous",
      budgetStatus: { enabled: true, lowReserve: false, exhausted: false },
      cadenceState: { quietHoursActive: false },
      capabilities: {
        hasLiveLlmEndpoint: true,
        searchAvailable: true,
        remoteAgyAvailable: true,
        localNodeOnline: true,
        gitDirtyCount: 4,
        statusReviewState: "confirmed",
        hasExplicitAcceptanceCriteria: true,
      },
      nowIso: "2026-11-29T10:00:00.000Z",
    });
    expect(dirtyGitMacro.status).toBe("BLOCKED_CAPABILITY");
    expect(dirtyGitMacro.escalationCard?.options).toHaveLength(3);

    const unconfirmedMacro = evaluateCapabilityAndPolicyPreflight({
      horizon: "L",
      action: "remote_sandbox_dispatch",
      actor: { kind: "owner" },
      resourcePlane: "domain_work:sugent",
      classification: "domain_scoped",
      requiresCodingSandbox: true,
      trustTier: "L3_shadow_autonomous",
      riskLevel: "autonomous",
      budgetStatus: { enabled: true, lowReserve: false, exhausted: false },
      cadenceState: { quietHoursActive: false },
      capabilities: {
        hasLiveLlmEndpoint: true,
        searchAvailable: true,
        remoteAgyAvailable: true,
        localNodeOnline: false,
        gitDirtyCount: 0,
        statusReviewState: "pending_review",
        hasExplicitAcceptanceCriteria: false,
      },
      nowIso: "2026-11-29T10:00:00.000Z",
    });
    expect(unconfirmedMacro.status).toBe("BLOCKED_CAPABILITY");

    const offlineMeso = evaluateCapabilityAndPolicyPreflight({
      horizon: "M",
      action: "write_candidate",
      actor: { kind: "sugent_self" },
      resourcePlane: "domain_work:sugent",
      classification: "domain_scoped",
      requiresWebSearch: true,
      trustTier: "L2_suspend_approval",
      riskLevel: "autonomous",
      budgetStatus: { enabled: false, lowReserve: false, exhausted: false },
      cadenceState: { quietHoursActive: false },
      capabilities: {
        modeNoneOffline: true,
        hasLiveLlmEndpoint: false,
        searchAvailable: false,
        remoteAgyAvailable: false,
        localNodeOnline: true,
      },
      nowIso: "2026-11-29T10:00:00.000Z",
    });
    expect(offlineMeso.status).toBe("DEGRADE_HORIZON");
    expect(offlineMeso.effectiveHorizon).toBe("S");
  });

  it("P9.1c: enforces Promotable anti-sycophancy (>=3 distinct sessions vs 1x owner decree), removes zero-score fallback, supports steward LLM sleep synthesis with offline fallback, and honors 7-day weeklyCalibrationDue", async () => {
    // 1. Explicit owner decree = 1x immediate crystallized_wisdom + decayPolicy=never
    const decree = evaluatePromotableTransition({
      origin: "owner_explicit_decree",
      current: {
        status: "sandbox",
        stratum: "digested_state",
        confidence: 0.5,
        confirmations: 0,
        contradictions: 0,
      },
      signal: "confirm",
      sessionKey: "s-owner-1",
    });
    expect(decree.status).toBe("crystallized");
    expect(decree.decayPolicy).toBe("never");

    // 2. AI-inferred hypothesis rejects zero-score fallback AND requires >=3 distinct sessions
    const tmpDir = makeTmpDir("sugent-p9-1c-");
    const atlas = new StereoscopicAtlas(path.join(tmpDir, "atlas"));
    cleanups.push(() => atlas.close());
    const mindLoop = new EpistemicDigestionLoop({
      stewardDir: tmpDir,
      atlas,
      atlasOnly: true,
    });

    const hyp = mindLoop.recordJudgment(
      {
        topicKey: "code-review-density",
        surface: "im_owner",
        hypothesis: "主理人偏好代码评审只列阻塞级架构缺陷，不列琐碎命名偏好",
        rationale: "近期评审习惯推演",
        sessionKey: "sess-a",
      },
      "2026-11-29T08:00:00.000Z",
    );
    expect(hyp.status).toBe("sandbox");

    // Unrelated polite reply must NOT trigger zero-score fallback!
    const zeroOverlap = mindLoop.digestUserFeedbackTurn(
      {
        userText: "照上次那个节奏做今晚火锅配菜很舒服，比之前顺畅多了",
        surface: "im_owner",
        sessionKey: "sess-unrelated",
      },
      "2026-11-29T08:05:00.000Z",
    );
    expect(zeroOverlap).toBeNull();

    // Same session repeated stays in sandbox (distinctSessionKeys still ["sess-a"] -> 1/3)
    const sameSessionAgain = mindLoop.digestUserFeedbackTurn(
      {
        userText: "这轮代码评审只列阻塞级架构缺陷的节奏很舒服，比之前顺畅多了",
        surface: "im_owner",
        sessionKey: "sess-a",
      },
      "2026-11-29T08:12:00.000Z",
    );
    expect(sameSessionAgain?.entry.status).toBe("sandbox");

    // 2nd distinct session -> still sandbox (2/3)
    const secondSession = mindLoop.digestUserFeedbackTurn(
      {
        userText: "沿用上次代码评审的路子，对方当场拍板通过了",
        surface: "im_owner",
        sessionKey: "sess-b",
      },
      "2026-11-30T08:10:00.000Z",
    );
    expect(secondSession?.entry.status).toBe("sandbox");

    // 3rd distinct session -> promotes to crystallized (3/3)!
    const thirdSession = mindLoop.digestUserFeedbackTurn(
      {
        userText: "刚才那套代码评审的做法确实管用",
        surface: "im_owner",
        sessionKey: "sess-c",
      },
      "2026-12-01T08:10:00.000Z",
    );
    expect(thirdSession?.entry.status).toBe("crystallized");

    // 3. Controlled steward LLM sleep synthesis + conflict halt + offline fallback
    atlas.applyDelta(
      {
        nodes: [
          {
            id: "fact:deploy-1",
            plane: "domain_work:sugent",
            stratum: "verified_fact",
            kind: "workflow",
            name: "发版门禁一",
            summary: "发版前必须通过 typecheck 与全量单元回归",
            tags: ["topic:release-gate"],
            principalAcl: ["owner:M"],
          },
          {
            id: "fact:deploy-2",
            plane: "domain_work:sugent",
            stratum: "verified_fact",
            kind: "workflow",
            name: "发版门禁二",
            summary: "发版前必须通过 verify:sugent 架构防退化检查",
            tags: ["topic:release-gate"],
            principalAcl: ["owner:M"],
          },
          {
            id: "fact:deploy-3",
            plane: "domain_work:sugent",
            stratum: "verified_fact",
            kind: "workflow",
            name: "发版门禁三",
            summary: "任何含 [我] 的现实关口严禁 AI 代勾",
            tags: ["topic:release-gate"],
            principalAcl: ["owner:M"],
          },
          {
            id: "fact:bill-a",
            plane: "domain_work:sugent",
            stratum: "verified_fact",
            kind: "concept",
            name: "供应商账期A",
            summary: "核心云厂商结算账期为 30 天",
            tags: ["topic:vendor-net"],
            principalAcl: ["owner:M"],
          },
          {
            id: "fact:bill-b",
            plane: "domain_work:sugent",
            stratum: "verified_fact",
            kind: "concept",
            name: "供应商账期B",
            summary: "核心云厂商结算账期为 60 天",
            tags: ["topic:vendor-net"],
            principalAcl: ["owner:M"],
          },
        ],
      },
      "2026-12-01T09:00:00.000Z",
    );

    let stewardCalls = 0;
    const asyncSleep = await runAtlasSleepConsolidationAsync({
      atlas,
      mindLoop,
      nowIso: "2026-12-01T10:00:00.000Z",
      weeklyCalibrationDue: true,
      stewardCompleteFn: async () => {
        stewardCalls += 1;
        return "发版须同时通过 typecheck、单元回归与 verify:sugent 门禁，且严禁 AI 代勾 [我] 现实关口。";
      },
    });
    expect(stewardCalls).toBe(1);
    expect(asyncSleep.crystallizedNodes).toHaveLength(1);
    expect(asyncSleep.crystallizedNodes[0]!.summary).toContain("严禁 AI 代勾");
    expect(asyncSleep.crystallizedNodes[0]!.decayPolicy).toBe("never");
    expect(asyncSleep.disambiguationCards.some((c) => c.topicKey === "vendor-net")).toBe(true);

    // 4. Genuine 7-day weeklyCalibrationDue in SugentStewardHostService
    const hostDir = makeTmpDir("sugent-p9-1c-host-");
    let nowMs = Date.parse("2026-12-01T12:00:00.000Z");
    const host = new SugentStewardHostService({
      dataDir: hostDir,
      homeDir: makeTmpDir("sugent-p9-1c-home-"),
      knowledgeGraph: new SugentKnowledgeGraph(":memory:"),
      localBudgets: new LocalBudgetLedger(hostDir),
      nowIso: () => new Date(nowMs).toISOString(),
    });
    try {
      host.runGardener();
      expect(host.gardenerStore.load().lastSleepConsolidation?.triggerReason).toBe("weekly_calibration");

      // 2 hours later -> idle_skipped!
      nowMs += 2 * 3_600_000;
      host.runGardener();
      expect(host.gardenerStore.load().lastSleepConsolidation?.triggerReason).toBe("idle_skipped");

      // 8 days later -> weekly_calibration due again!
      nowMs += 8 * 86_400_000;
      host.runGardener();
      expect(host.gardenerStore.load().lastSleepConsolidation?.triggerReason).toBe("weekly_calibration");
    } finally {
      host.dispose();
    }
  });

  it("P9.1d: validates 4 builtin <=8KB DomainPacks, enforces 4 closed rigid membrane operators with zero canary leak, appends progressive tail Markdown, and supports 1-click SIM quarantine/restore", () => {
    // 1. Rejects >8KB or executable keys in pack.json
    expect(() =>
      parseAndValidateDomainPackJson(
        JSON.stringify({
          packVersion: 1,
          packId: "bad-exec",
          title: "Bad",
          planeScope: ["domain_work"],
          membraneOperators: ["EnumCapsule"],
          onLoadScript: "alert(1)",
        }),
      ),
    ).toThrow(DomainPackValidationError);

    const packsDir = path.resolve(process.cwd(), "config", "packs");
    const expectedPacks = ["dev-fleet", "airtoken-quant", "rel-duo", "wechat-envoy"];
    for (const id of expectedPacks) {
      const stat = fs.statSync(path.join(packsDir, `${id}.json`));
      expect(stat.size).toBeLessThanOrEqual(8192);
    }

    const reg = new DomainPackRegistry();
    expect(reg.listActivePacks().map((p) => p.packId).sort()).toEqual(expectedPacks.sort());

    // 2. Progressive tail Markdown preserves prefix and only appends matched packs
    const tailQuant = reg.buildProgressiveTailMarkdown({ queryText: "检查双链金库风控状态" });
    expect(tailQuant).toContain("airtoken-quant");
    expect(tailQuant).not.toContain("rel-duo");

    // 3. 4 closed rigid membrane operators with strict canary isolation
    const canaries = ["PROJECT_NIGHTFALL_SECRET", "500万底牌"];
    const enumRes = executeRigidMembraneOperator({
      operator: "EnumCapsule",
      actor: { kind: "participant", slot: "W", spaceId: "duo-default" },
      sourcePlane: "owner_life",
      weatherInput: {
        spaceId: "duo-default",
        runningSessionCount: 1,
        quietHoursActive: false,
      },
      forbiddenCanaryTokens: canaries,
    });
    expect(enumRes.operator).toBe("EnumCapsule");
    expect(JSON.stringify(enumRes)).not.toContain("PROJECT_NIGHTFALL_SECRET");

    const styleRes = executeRigidMembraneOperator({
      operator: "WhitelistStyleCapsule",
      actor: { kind: "owner" },
      envoyInput: {
        peerId: "client-zhang",
        peerPreferences: ["偏好短句不超过3行", "保持正式礼貌商务敬语"],
        peerTaboos: ["不要催促太急", "内部底价 500万底牌"],
        forbiddenCanaryTokens: canaries,
      },
    });
    expect(styleRes.operator).toBe("WhitelistStyleCapsule");
    expect(styleRes.renderedText).toContain("3行");
    expect(styleRes.renderedText).not.toContain("500万底牌");

    // 4. 1-click SIM quarantine & restore on SugentStewardHostService
    const hostDir = makeTmpDir("sugent-p9-1d-host-");
    const host = new SugentStewardHostService({
      dataDir: hostDir,
      homeDir: makeTmpDir("sugent-p9-1d-home-"),
      knowledgeGraph: new SugentKnowledgeGraph(":memory:"),
      localBudgets: new LocalBudgetLedger(hostDir),
    });
    try {
      expect(host.domainPacks.listActivePacks().some((p) => p.packId === "airtoken-quant")).toBe(true);
      host.quarantineDomainPack("airtoken-quant", "误报率超阈值一键隔离演练");
      expect(host.simStore.isDomainPackQuarantined("airtoken-quant")).toBe(true);
      expect(host.domainPacks.listActivePacks().some((p) => p.packId === "airtoken-quant")).toBe(false);
      expect(host.domainPacks.buildProgressiveTailMarkdown({ queryText: "检查双链金库风控状态" })).not.toContain(
        "airtoken-quant",
      );

      expect(host.restoreDomainPack("airtoken-quant")).toBe(true);
      expect(host.domainPacks.listActivePacks().some((p) => p.packId === "airtoken-quant")).toBe(true);
    } finally {
      host.dispose();
    }
  });

  it("P9.1a+c (Takeout 11.7w-turn hardening): streams steward-web-turns.jsonl into transcript_turns_fts (0 MB heap cache, 10->3), unlocks >2-year keyword recall + gemini_app enum, and backfills pre-P9.0c gemini:takeout:* decay_policy='never'", async () => {
    const dataDir = makeTmpDir("sugent-p9-1-takeout-fts-");
    const homeDir = makeTmpDir("sugent-p9-1-takeout-home-");
    const stewardshipDir = path.join(dataDir, "sugent-stewardship");
    const atlasDir = path.join(stewardshipDir, "atlas");
    fs.mkdirSync(stewardshipDir, { recursive: true, mode: 0o700 });

    // 1. Simulate pre-P9.0c GCE state: gemini:takeout:* node persisted with legacy decay_policy = 'default'
    const preAtlas = new StereoscopicAtlas(atlasDir);
    preAtlas.applyDelta(
      {
        nodes: [
          {
            id: "gemini:takeout:gem_early_import_1014z",
            plane: "domain_work:default",
            stratum: "digested_state",
            kind: "project",
            name: "2024 跨年量化风控笔记",
            summary: "早于 P9.0c 几分钟导入的存量 Takeout 节点",
            tags: ["gemini_app", "gemini_takeout"],
            principalAcl: ["sugent_self", "owner:M"],
            sourceTrust: "llm_inferred",
            confidence: 0.75,
          },
        ],
        writeAuthority: "external_ingested",
      },
      "2024-03-15T10:00:00.000Z",
    );
    // Force legacy column value 'default' exactly as 1f73f01 left it on disk
    preAtlas
      .getDatabaseHandle()
      .prepare("UPDATE atlas_nodes SET decay_policy = 'default' WHERE id = ?")
      .run("gemini:takeout:gem_early_import_1014z");
    preAtlas.close();

    // 2. Seed legacy steward-web-turns.jsonl with multi-year (2023 & 2024) Gemini Takeout turns + recent web_ui turns
    const legacyWebTurnsJsonl = path.join(stewardshipDir, "steward-web-turns.jsonl");
    const ts2023Ms = Date.parse("2023-06-18T09:00:00.000Z");
    const ts2024Ms = Date.parse("2024-04-10T14:20:00.000Z");
    const lines = [
      JSON.stringify({
        channel: "gemini_app",
        peerId: "gem_2023_contract",
        role: "user",
        content: "2023年外贸设备采购合同里的连带责任免责上限怎么约定？",
        createdAtMs: ts2023Ms,
      }),
      JSON.stringify({
        channel: "gemini_app",
        peerId: "gem_2023_contract",
        role: "assistant",
        content: "建议明确约定连带责任赔偿上限不超过当期已付货款总额的 100%，不承担间接停产损失。",
        createdAtMs: ts2023Ms + 1_000,
      }),
      JSON.stringify({
        channel: "gemini_app",
        peerId: "gem_2024_camping",
        role: "user",
        content: "推荐一款高原防风双层涂硅露营帐篷",
        createdAtMs: ts2024Ms,
      }),
      JSON.stringify({
        channel: "gemini_app",
        peerId: "gem_2024_camping",
        role: "assistant",
        content: "双硅铝杆自立帐篷总重 1.6kg，抗 8 级阵风。",
        createdAtMs: ts2024Ms + 1_000,
      }),
    ];
    fs.writeFileSync(legacyWebTurnsJsonl, `${lines.join("\n")}\n`, { encoding: "utf8", mode: 0o600 });

    const nowIso = "2026-11-29T12:00:00.000Z";
    const nowMs = Date.parse(nowIso);
    const host = new SugentStewardHostService({
      dataDir,
      homeDir,
      knowledgeGraph: new SugentKnowledgeGraph(":memory:"),
      localBudgets: new LocalBudgetLedger(dataDir),
      nowIso: () => nowIso,
    });

    try {
      // A. steward-web-turns.jsonl was streamed into atlas.db transcript_turns + FTS5 and frozen to .migrated.bak (0o400)
      expect(fs.existsSync(legacyWebTurnsJsonl)).toBe(false);
      expect(fs.existsSync(`${legacyWebTurnsJsonl}.migrated.bak`)).toBe(true);
      expect(fs.statSync(`${legacyWebTurnsJsonl}.migrated.bak`).mode & 0o777).toBe(0o400);
      expect("webTurnsCache" in (host.chatRecall as unknown as Record<string, unknown>)).toBe(false);

      // B. Pre-P9.0c gemini:takeout:* node was automatically backfilled to decayPolicy === 'never' (zero 900-day decay!)
      const backfilledNode = host.atlas.getNode("gemini:takeout:gem_early_import_1014z");
      expect(backfilledNode?.decayPolicy).toBe("never");
      const recallBackfilled = host.atlas.recallStereoscopic("2024 跨年量化风控笔记", {
        callerPrincipals: ["owner:M"],
        nowIso,
      });
      expect(recallBackfilled.nodes.some((n) => n.id === "gemini:takeout:gem_early_import_1014z")).toBe(true);

      // C. Multi-year (>1,250 days ago, 2023-06) keyword query WITHOUT daysBack hits FTS5 + paired assistant context!
      const crossYearRecall = host.recallChatHistory({
        query: "连带责任免责上限",
        nowMs,
      });
      expect(crossYearRecall.ok).toBe(true);
      expect(crossYearRecall.totalMatched).toBe(2);
      expect(crossYearRecall.channelsCovered).toContain("gemini_app");
      expect(crossYearRecall.items.map((i) => i.snippet).join("\n")).toContain("不超过当期已付货款总额的 100%");

      // 2-char CJK query ("露营") across 2024 archive also hits FTS5 with channel='gemini_app'
      const twoCharCjkRecall = host.recallChatHistory({
        query: "露营",
        channel: "gemini_app",
        nowMs,
      });
      expect(twoCharCjkRecall.totalMatched).toBe(2);
      expect(twoCharCjkRecall.items.map((i) => i.snippet).join("\n")).toContain("1.6kg");

      // D. StewardLlmAgent recall_chat_history tool schema includes "gemini_app" in channel enum
      const recallTool = STEWARD_LLM_TOOLS.find((t) => t.function.name === "recall_chat_history");
      const channelEnum = (
        recallTool?.function.parameters.properties as { channel?: { enum?: string[] } } | undefined
      )?.channel?.enum;
      expect(channelEnum).toContain("gemini_app");

      // E. Recording new turns writes strictly to atlas.db without recreating steward-web-turns.jsonl
      host.chatRecall.recordDirectStewardTurn({
        channel: "gemini_app",
        peerId: "gem_live_2026",
        role: "user",
        content: "2026 实时同步测试句子",
        createdAtMs: nowMs - 5_000,
      });
      expect(fs.existsSync(legacyWebTurnsJsonl)).toBe(false);
      expect(host.recallChatHistory({ query: "实时同步测试句子", channel: "gemini_app", nowMs }).totalMatched).toBe(1);
    } finally {
      host.dispose();
    }
  });
});
