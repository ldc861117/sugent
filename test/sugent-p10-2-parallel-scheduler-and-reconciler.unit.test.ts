import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  DeterministicFanInReconciler,
  GoalPersistentScheduler,
  applyLowMemoryWalPragmas,
  computeCanonicalReconciledGraphHash,
  computeContentAddressedEdgeId,
  computeContentAddressedNodeId,
  computeHumanContentHash,
  containsDerivedWatermark,
  createInMemoryReconcilerDb,
  runIdempotentDerivedWriteBack,
  type DerivedWriteBackRecordInput,
  type SchedulerNotificationCard,
  type StageDeltaBatchInput,
} from "../src/sugent/parallel-goal-reconciler.js";

const cleanups: Array<() => void> = [];

function makeTempDbPath(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "atlas-p10-2.db");
}

function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let s = seed >>> 0;
  const nextRand = (): number => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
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

describe("Wave P10.2 — Parallel Goal Scheduler, Deterministic Fan-In Reconciler & Anti-Echo-Chamber Write-Back", () => {
  it("applies low-memory WAL PRAGMAs, content-addressed IDs, anti-echo-chamber & dev_ops compartment barriers", () => {
    const dbPath = makeTempDbPath("sugent-p10-2-wal-");
    const fileDb = new DatabaseSync(dbPath);
    cleanups.push(() => fileDb.close());
    const filePragmas = applyLowMemoryWalPragmas(fileDb);
    expect(filePragmas.isMemory).toBe(false);
    expect(filePragmas.journalMode.toLowerCase()).toBe("wal");
    expect(filePragmas.cacheSize).toBe(-32000);
    expect(filePragmas.mmapSize).toBe(134217728);
    expect(filePragmas.walAutocheckpoint).toBe(1000);
    expect(filePragmas.busyTimeout).toBe(5000);
    expect(filePragmas.foreignKeys).toBe(1);

    const memDb = createInMemoryReconcilerDb();
    cleanups.push(() => memDb.close());
    const memPragmas = applyLowMemoryWalPragmas(memDb);
    expect(memPragmas.isMemory).toBe(true);
    expect(memPragmas.cacheSize).toBe(-32000);

    const idA = computeContentAddressedNodeId("owner_life", "project", "  Project   Alpha ");
    const idB = computeContentAddressedNodeId("owner_life", "project", "project alpha");
    expect(idA).toBe(idB);
    expect(idA).toMatch(/^owner_life:project:[0-9a-f]{16}$/);
    const edgeId = computeContentAddressedEdgeId(idA, "has_budget", "owner_life:budget:1", 1000);
    expect(edgeId).toMatch(/^[0-9a-f]{24}$/);

    const reconciler = new DeterministicFanInReconciler(memDb);

    // Non-human provenance rejected at staging with 0 rows inserted
    const nonHuman = reconciler.stageDeltaBatch({
      goalId: "g-1",
      sourceEventTsMs: 1_700_000_000_000,
      sourceTrustRank: 80,
      canonicalSubjectId: idA,
      predicate: "summary",
      provenance: {
        authorKind: "ai_derived",
        compartment: "personal_memory",
        originChannel: "bigfive_duo_api",
        sourceId: "duo",
        recordId: "rec-ai-1",
        sourceContentHash: "hash-ai-1",
        extractorSemver: "1.0.0",
      },
      deltaPayload: {
        nodes: [{ plane: "owner_life", kind: "project", canonicalName: "Project Alpha", summary: "AI echo" }],
      },
    });
    expect(nonHuman.status).toBe("SKIPPED_NON_HUMAN");

    // dev_ops compartment targeting protected personal planes rejected
    for (const forbiddenPlane of ["owner_life", "relational", "relational:duo:main", "self_core"]) {
      const denied = reconciler.stageDeltaBatch({
        goalId: "g-devops",
        sourceEventTsMs: 1_700_000_001_000,
        sourceTrustRank: 90,
        canonicalSubjectId: "dev:probe",
        predicate: "leak",
        provenance: {
          authorKind: "human_authored",
          compartment: "dev_ops",
          originChannel: "dev_ops_probe",
          sourceId: "prod-db",
          recordId: `rec-${forbiddenPlane}`,
          sourceContentHash: `hash-${forbiddenPlane}`,
          extractorSemver: "1.0.0",
        },
        deltaPayload: {
          nodes: [{ plane: forbiddenPlane, kind: "note", canonicalName: "Canary", summary: "Must block" }],
        },
      });
      expect(denied.status).toBe("COMPARTMENT_WRITE_BARRIER_DENY");
    }

    // Allowed dev_ops -> domain_work write + replay idempotency
    const allowedInput: StageDeltaBatchInput = {
      goalId: "g-devops",
      sourceEventTsMs: 1_700_000_002_000,
      sourceTrustRank: 85,
      canonicalSubjectId: "domain_work:sugent:lesson",
      predicate: "learned_pattern",
      provenance: {
        authorKind: "human_authored",
        compartment: "dev_ops",
        originChannel: "dev_ops_probe",
        sourceId: "local-git",
        recordId: "commit-123",
        sourceContentHash: "sha-commit-123",
        extractorSemver: "1.0.0",
        episodeId: "ep-dev-1",
      },
      deltaPayload: {
        nodes: [{ plane: "domain_work:sugent", kind: "lesson", canonicalName: "WAL Busy Guard", summary: "Use BEGIN IMMEDIATE" }],
      },
    };
    expect(reconciler.stageDeltaBatch(allowedInput).status).toBe("STAGED");
    expect(reconciler.stageDeltaBatch(allowedInput).status).toBe("NOOP_IDEMPOTENT");
    const rowCount = memDb.prepare("SELECT COUNT(*) AS c FROM staged_delta_batches").get() as { c: number };
    expect(rowCount.c).toBe(1);
  });

  it("achieves 10/10 identical canonical graph hash across K=10 random concurrency permutations of 24 overlapping deltas", () => {
    const T0 = 1_730_000_000_000;
    const HOUR = 3_600_000;
    const DAY = 24 * HOUR;
    const projId = computeContentAddressedNodeId("owner_life", "project", "Project Alpha");
    const b100Id = computeContentAddressedNodeId("owner_life", "budget", "Budget 100k");
    const b120Id = computeContentAddressedNodeId("owner_life", "budget", "Budget 120k");
    const b145Id = computeContentAddressedNodeId("owner_life", "budget", "Budget 145k Guess");
    const b150Id = computeContentAddressedNodeId("owner_life", "budget", "Budget 150k");
    const aliceId = computeContentAddressedNodeId("owner_life", "person", "Lead Alice");
    const bobId = computeContentAddressedNodeId("owner_life", "person", "Lead Bob");

    const mkDelta = (
      idx: number,
      ts: number,
      trust: number,
      subj: string,
      pred: string,
      nodes: StageDeltaBatchInput["deltaPayload"]["nodes"],
      edges: StageDeltaBatchInput["deltaPayload"]["edges"] = [],
    ): StageDeltaBatchInput => ({
      goalId: `goal-${(idx % 3) + 1}`,
      sourceEventTsMs: ts,
      sourceTrustRank: trust,
      canonicalSubjectId: subj,
      predicate: pred,
      provenance: {
        authorKind: "human_authored",
        compartment: "personal_memory",
        originChannel: idx % 2 === 0 ? "bigfive_duo_api" : "wechat_owner",
        sourceId: `src-${idx % 4}`,
        recordId: `rec-${idx}`,
        sourceContentHash: `content-hash-${idx}`,
        extractorSemver: "1.0.0",
        episodeId: `ep-${String(idx).padStart(2, "0")}`,
      },
      deltaPayload: { nodes, edges },
    });

    const deltas: StageDeltaBatchInput[] = [
      // Exclusive budget evolution chain: Day 1 (100k) -> Day 2 (120k) -> Day 3 (150k)
      mkDelta(1, T0, 80, projId, "has_budget", [
        { plane: "owner_life", kind: "project", canonicalName: "Project Alpha", summary: "Kickoff scope" },
        { plane: "owner_life", kind: "budget", canonicalName: "Budget 100k", summary: "Initial 100k" },
      ], [{ fromNodeId: projId, relation: "has_budget", toNodeId: b100Id, exclusive: true }]),
      mkDelta(2, T0 + DAY, 80, projId, "has_budget", [
        { plane: "owner_life", kind: "project", canonicalName: "Project Alpha", summary: "Expanded Q2 scope" },
        { plane: "owner_life", kind: "budget", canonicalName: "Budget 120k", summary: "Revised 120k" },
      ], [{ fromNodeId: projId, relation: "has_budget", toNodeId: b120Id, exclusive: true }]),
      mkDelta(3, T0 + 2 * DAY, 80, projId, "has_budget", [
        { plane: "owner_life", kind: "project", canonicalName: "Project Alpha", summary: "Final approved scope" },
        { plane: "owner_life", kind: "budget", canonicalName: "Budget 150k", summary: "Approved 150k" },
      ], [{ fromNodeId: projId, relation: "has_budget", toNodeId: b150Id, exclusive: true }]),
      // Lower-trust LLM estimate 10m later must NOT supersede trust=80 active budget
      mkDelta(4, T0 + 2 * DAY + 600_000, 40, projId, "has_budget", [
        { plane: "owner_life", kind: "budget", canonicalName: "Budget 145k Guess", summary: "Rough guess" },
      ], [{ fromNodeId: projId, relation: "has_budget", toNodeId: b145Id, exclusive: true }]),
      // Equal high-trust collision within 15m window -> BOTH QUARANTINED_CONFLICT + 3-line card
      mkDelta(5, T0 + 3 * DAY, 90, projId, "has_owner", [
        { plane: "owner_life", kind: "person", canonicalName: "Lead Alice", summary: "Lead candidate A" },
      ], [{ fromNodeId: projId, relation: "has_owner", toNodeId: aliceId, exclusive: true }]),
      mkDelta(6, T0 + 3 * DAY + 900_000, 90, projId, "has_owner", [
        { plane: "owner_life", kind: "person", canonicalName: "Lead Bob", summary: "Lead candidate B" },
      ], [{ fromNodeId: projId, relation: "has_owner", toNodeId: bobId, exclusive: true }]),
    ];

    // Add 18 more overlapping milestones, corroborations, and non-exclusive relations (total = 24)
    for (let i = 7; i <= 24; i += 1) {
      const milestoneName = `Milestone ${(i % 5) + 1}`;
      const mId = computeContentAddressedNodeId("owner_life", "milestone", milestoneName);
      deltas.push(
        mkDelta(
          i,
          T0 + ((i * 7) % 19) * HOUR,
          i % 3 === 0 ? 85 : 70,
          projId,
          "has_milestone",
          [
            {
              plane: "owner_life",
              kind: "project",
              canonicalName: "Project Alpha",
              summary: `Observation #${i}`,
              properties: { rev: i, tag: `t${i % 4}` },
            },
            {
              plane: "owner_life",
              kind: "milestone",
              canonicalName: milestoneName,
              summary: `Details for ${milestoneName} (obs ${i})`,
            },
          ],
          [{ fromNodeId: projId, relation: "has_milestone", toNodeId: mId, exclusive: false }],
        ),
      );
    }
    expect(deltas).toHaveLength(24);

    const hashes: string[] = [];
    for (let k = 1; k <= 10; k += 1) {
      let fakeNow = 1_800_000_000_000 + k * 999_999;
      const db = createInMemoryReconcilerDb();
      const rec = new DeterministicFanInReconciler(db, { clockMs: () => (fakeNow += 17) });
      const permuted = seededShuffle(deltas, k * 1337);

      // Even split half the runs into incremental multi-drains to verify strong order invariance
      if (k % 2 === 0) {
        for (let offset = 0; offset < permuted.length; offset += 6) {
          for (const d of permuted.slice(offset, offset + 6)) {
            rec.stageDeltaBatch(d);
          }
          rec.reconcileStagedBatches(fakeNow += 31);
        }
      } else {
        for (const d of permuted) {
          rec.stageDeltaBatch(d);
        }
        rec.reconcileStagedBatches(fakeNow += 53);
      }

      const graphHash = computeCanonicalReconciledGraphHash(db);
      expect(graphHash).toMatch(/^[0-9a-f]{64}$/);
      hashes.push(graphHash);

      if (k === 1 || k === 10) {
        const budgetEdges = rec.listEdges({ fromNodeId: projId, relation: "has_budget" });
        const byTarget = new Map(budgetEdges.map((e) => [e.toNodeId, e]));
        expect(byTarget.get(b100Id)?.conflictStatus).toBe("SUPERSEDED");
        expect(byTarget.get(b100Id)?.tInvalidMs).toBe(T0 + DAY);
        expect(byTarget.get(b120Id)?.conflictStatus).toBe("SUPERSEDED");
        expect(byTarget.get(b120Id)?.tInvalidMs).toBe(T0 + 2 * DAY);
        expect(byTarget.get(b145Id)?.conflictStatus).toBe("SUPERSEDED");
        expect(byTarget.get(b150Id)?.conflictStatus).toBe("ACTIVE");
        expect(byTarget.get(b150Id)?.tInvalidMs).toBeNull();

        const ownerEdges = rec.listEdges({ fromNodeId: projId, relation: "has_owner" });
        expect(ownerEdges).toHaveLength(2);
        expect(ownerEdges.every((e) => e.conflictStatus === "QUARANTINED_CONFLICT")).toBe(true);
        const cards = rec.listDisambiguationCards();
        expect(cards).toHaveLength(1);
        expect(cards[0].candidates).toHaveLength(2);
        expect(cards[0].renderedCard.split("\n")).toHaveLength(3);
        expect(rec.countOrphanEdges()).toBe(0);
      }
      db.close();
    }

    expect(new Set(hashes).size).toBe(1);
  });

  it("runs bounded parallel workers, preempts all in-flight AbortSignals in < 50ms, reclaims expired leases, and resumes cleanly", async () => {
    const db = createInMemoryReconcilerDb();
    cleanups.push(() => db.close());
    let now = 1_740_000_000_000;
    const scheduler = new GoalPersistentScheduler({
      db,
      maxConcurrency: 3,
      leaseDurationMs: 15_000,
      clockMs: () => now,
    });

    for (const [id, prio] of [
      ["g1", 0.95],
      ["g2", 0.85],
      ["g3", 0.75],
      ["g4", 0.65],
    ] as const) {
      scheduler.upsertGoal({
        goalId: id,
        title: `Goal ${id}`,
        compartment: "personal_memory",
        sourceId: `src-${id}`,
        priority: prio,
        totalEstimatedItems: 20,
      });
    }

    let inFlight = 0;
    let peakConcurrency = 0;
    const abortReasons: Record<string, unknown> = {};
    let resolveAllStarted!: () => void;
    const allThreeStarted = new Promise<void>((resolve) => {
      resolveAllStarted = resolve;
    });

    const tick1Promise = scheduler.runParallelTick(async (ctx) => {
      inFlight += 1;
      peakConcurrency = Math.max(peakConcurrency, inFlight);
      if (inFlight === 3) resolveAllStarted();

      // Stage partial progress before awaiting long I/O
      ctx.stageDeltaBatch({
        sourceEventTsMs: now,
        sourceTrustRank: 80,
        canonicalSubjectId: `owner_life:note:${ctx.goal.goalId}`,
        predicate: "checkpoint",
        provenance: {
          authorKind: "human_authored",
          compartment: "personal_memory",
          originChannel: "bigfive_duo_api",
          sourceId: ctx.goal.sourceId,
          recordId: `partial-${ctx.goal.goalId}`,
          sourceContentHash: `hash-${ctx.goal.goalId}`,
          extractorSemver: "1.0.0",
          episodeId: `ep-${ctx.goal.goalId}-1`,
        },
        deltaPayload: {
          nodes: [
            {
              plane: "owner_life",
              kind: "note",
              canonicalName: `Checkpoint ${ctx.goal.goalId}`,
              summary: "Saved before preemption",
            },
          ],
        },
      });

      await new Promise<void>((resolve) => {
        if (ctx.signal.aborted) {
          abortReasons[ctx.goal.goalId] = ctx.signal.reason;
          resolve();
          return;
        }
        ctx.signal.addEventListener("abort", () => {
          abortReasons[ctx.goal.goalId] = ctx.signal.reason;
          resolve();
        });
      });

      inFlight -= 1;
      return { processedItemsDelta: 7, tokensSpent: 300, usdSpentMicros: 1500 };
    });

    await allThreeStarted;
    expect(peakConcurrency).toBe(3);
    expect(scheduler.getActiveWorkerCount()).toBe(3);

    const preemptRes = scheduler.preemptForInteractiveTurn();
    expect(preemptRes.preemptedGoalIds.sort()).toEqual(["g1", "g2", "g3"]);
    expect(preemptRes.elapsedMs).toBeLessThan(50);

    const tick1 = await tick1Promise;
    expect(tick1.dispatchedGoalIds).toEqual(["g1", "g2", "g3"]);
    expect(tick1.preemptedGoalIds.sort()).toEqual(["g1", "g2", "g3"]);
    expect(abortReasons).toEqual({
      g1: "interactive_preempt",
      g2: "interactive_preempt",
      g3: "interactive_preempt",
    });

    // Verify PREEMPTED state preserved progress & released all leases
    const leaseCount = db.prepare("SELECT COUNT(*) AS c FROM autonomous_worker_leases").get() as { c: number };
    expect(leaseCount.c).toBe(0);
    for (const id of ["g1", "g2", "g3"]) {
      const g = scheduler.getGoal(id);
      expect(g?.state).toBe("PREEMPTED");
      expect(g?.processedItems).toBe(7);
    }
    expect(scheduler.getGoal("g4")?.state).toBe("PENDING");

    // Verify lease expiration reclamation on g4
    const lease4 = scheduler.acquireLease("g4", "crashed-worker", now);
    expect(lease4).not.toBeNull();
    expect(scheduler.renewLease("g4", "crashed-worker", now + 2_000)).toBe(true);
    expect(scheduler.getGoal("g4")?.state).toBe("ACTIVE");
    const reclaimed = scheduler.reclaimExpiredLeases(now + 20_000);
    expect(reclaimed).toEqual(["g4"]);
    expect(scheduler.getGoal("g4")?.state).toBe("PREEMPTED");

    // Next tick resumes g1, g2, g3 cleanly from saved progress (processedItems = 7 -> 20)
    now += 25_000;
    const tick2 = await scheduler.runParallelTick(async (ctx) => {
      expect(ctx.goal.processedItems).toBe(7);
      return { processedItemsDelta: 13, totalEstimatedItems: 20, caughtUp: true };
    });
    expect(tick2.completedGoalIds.sort()).toEqual(["g1", "g2", "g3"]);
    for (const id of ["g1", "g2", "g3"]) {
      const g = scheduler.getGoal(id);
      expect(g?.state).toBe("CONVERGED");
      expect(g?.processedItems).toBe(20);
    }
    expect(scheduler.reconciler.listNodes()).toHaveLength(3);
  });

  it("enforces budget cap cleanly, commits partial staged deltas with zero orphan edges, and emits exactly 1 blocked alert card", async () => {
    const db = createInMemoryReconcilerDb();
    cleanups.push(() => db.close());
    const notifications: SchedulerNotificationCard[] = [];
    const now = 1_750_000_000_000;
    const scheduler = new GoalPersistentScheduler({
      db,
      maxConcurrency: 2,
      clockMs: () => now,
      onNotification: (card) => notifications.push(card),
    });

    scheduler.upsertGoal({
      goalId: "g-budget",
      title: "Deep Archive Crawl",
      compartment: "personal_memory",
      sourceId: "bigfive-duo",
      tokenBudgetRemaining: 2000,
      usdMicrosRemaining: 500,
      totalEstimatedItems: 100,
    });

    const subjId = computeContentAddressedNodeId("owner_life", "journal", "Entry 01");
    const tagId = computeContentAddressedNodeId("owner_life", "topic", "Travel");

    const tick1 = await scheduler.runParallelTick(async (ctx) => {
      // Stage self-contained partial delta before hitting cap
      ctx.stageDeltaBatch({
        sourceEventTsMs: now,
        sourceTrustRank: 85,
        canonicalSubjectId: subjId,
        predicate: "tagged_with",
        provenance: {
          authorKind: "human_authored",
          compartment: "personal_memory",
          originChannel: "bigfive_duo_api",
          sourceId: "bigfive-duo",
          recordId: "entry-01",
          sourceContentHash: "hash-entry-01",
          extractorSemver: "1.0.0",
          episodeId: "ep-budget-1",
        },
        deltaPayload: {
          nodes: [
            { plane: "owner_life", kind: "journal", canonicalName: "Entry 01", summary: "Kyoto trip notes" },
            { plane: "owner_life", kind: "topic", canonicalName: "Travel", summary: "Travel category" },
          ],
          edges: [{ fromNodeId: subjId, relation: "tagged_with", toNodeId: tagId, exclusive: false }],
        },
      });

      return {
        processedItemsDelta: 12,
        tokensSpent: 1800,
        usdSpentMicros: 500, // hits remaining 500 cap cleanly
      };
    });

    const goal = scheduler.getGoal("g-budget");
    expect(goal?.state).toBe("BUDGET_EXCEEDED");
    expect(goal?.usdMicrosRemaining).toBe(0);
    expect(goal?.processedItems).toBe(12);
    expect(tick1.reconcile.appliedCount).toBe(1);
    expect(scheduler.reconciler.listNodes()).toHaveLength(2);
    expect(scheduler.reconciler.listEdges()).toHaveLength(1);
    expect(scheduler.reconciler.countOrphanEdges()).toBe(0);
    expect(notifications).toHaveLength(1);
    expect(notifications[0].kind).toBe("BUDGET_EXCEEDED");

    // Subsequent tick must not re-dispatch or emit duplicate alert cards
    const tick2 = await scheduler.runParallelTick(async () => ({ caughtUp: true }));
    expect(tick2.dispatchedGoalIds).toEqual([]);
    expect(notifications).toHaveLength(1);
  });

  it("passes 10-round Anti-Echo-Chamber Write-Back Loop with 0 idle LLM calls, 0 duplicate nodes, and 0% human body mutation", async () => {
    const db = createInMemoryReconcilerDb();
    cleanups.push(() => db.close());
    const reconciler = new DeterministicFanInReconciler(db);

    interface MockServerRecord extends DerivedWriteBackRecordInput {
      title: string;
      body: string;
      updated_at: string;
      ai_summary?: string;
      ai_tags?: string[];
    }

    const serverRecords: MockServerRecord[] = [
      { recordId: "h-1", authorKind: "human_authored", title: "Day 1", body: "Walked by the river.", updated_at: "2026-11-01T10:00:00Z" },
      { recordId: "h-2", authorKind: "human_authored", title: "Day 2", body: "Cooked ramen together.", updated_at: "2026-11-02T10:00:00Z" },
      { recordId: "h-3", authorKind: "human_authored", title: "Day 3", body: "Read design docs.", updated_at: "2026-11-03T10:00:00Z" },
      { recordId: "h-4", authorKind: "human_authored", title: "Day 4", body: "Booked winter tickets.", updated_at: "2026-11-04T10:00:00Z" },
      { recordId: "h-5", authorKind: "human_authored", title: "Day 5", body: "Planted basil on balcony.", updated_at: "2026-11-05T10:00:00Z" },
      { recordId: "ai-1", authorKind: "ai_derived", title: "Auto digest", body: "Prior bot summary", updated_at: "2026-11-05T11:00:00Z" },
      { recordId: "sys-1", authorKind: "system_generated", title: "System ping", body: "Sync event", updated_at: "2026-11-05T12:00:00Z" },
    ];
    const originalBodies = new Map(serverRecords.map((r) => [r.recordId, r.body]));

    const llmCallsPerRound: number[] = [];
    const patchCallsPerRound: number[] = [];

    for (let round = 1; round <= 10; round += 1) {
      // Simulate server updated_at churn on EVERY round
      for (const rec of serverRecords) {
        rec.updated_at = `2026-11-${String(10 + round).padStart(2, "0")}T08:00:00Z`;
      }
      // Rounds 6 & 7: human mutates exactly 1 record per round (2 total)
      if (round === 6) {
        serverRecords[0].body = "Walked by the river and watched sunset over the bridge.";
        originalBodies.set("h-1", serverRecords[0].body);
      } else if (round === 7) {
        serverRecords[1].body = "Cooked tonkotsu ramen together with soft-boiled eggs.";
        originalBodies.set("h-2", serverRecords[1].body);
      }

      let roundLlmCalls = 0;
      let roundPatchCalls = 0;

      const wbRes = await runIdempotentDerivedWriteBack({
        db,
        sourceId: "bigfive-duo",
        collectionId: "diaries",
        records: serverRecords,
        extractorSemver: "1.0.0",
        synthesizeDerivedFn: async (cleanHuman) => {
          roundLlmCalls += 1;
          // Layer 3 invariant: ZERO ai_* or updated_at keys leak into synthesis input
          const keys = Object.keys(cleanHuman.humanFields);
          expect(keys.some((k) => k.startsWith("ai_") || k === "updated_at")).toBe(false);
          return {
            aiSummary: `Summary of ${String(cleanHuman.humanFields.title)}: ${String(cleanHuman.humanFields.body)}`,
            aiTags: ["diary", `r${round}`],
          };
        },
        writeDerivedFn: async (patch) => {
          roundPatchCalls += 1;
          expect(containsDerivedWatermark(patch.ai_summary)).toBe(true);
          const target = serverRecords.find((r) => r.recordId === patch.recordId)!;
          target.ai_summary = patch.ai_summary;
          target.ai_tags = patch.ai_tags;
          target.updated_at = `2026-11-${String(10 + round).padStart(2, "0")}T09:30:00Z`;
        },
      });

      // Also stage deltas into reconciler each round to prove 0 duplicate nodes across all 10 rounds
      for (const rec of serverRecords) {
        const contentHash = computeHumanContentHash(rec);
        reconciler.stageDeltaBatch({
          goalId: "g-writeback",
          sourceEventTsMs: 1_760_000_000_000 + round * 1000,
          sourceTrustRank: 80,
          canonicalSubjectId: computeContentAddressedNodeId("owner_life", "diary", rec.recordId),
          predicate: "record_summary",
          provenance: {
            authorKind: rec.authorKind,
            compartment: "personal_memory",
            originChannel: "bigfive_duo_api",
            sourceId: "bigfive-duo",
            recordId: rec.recordId,
            sourceContentHash: contentHash,
            extractorSemver: "1.0.0",
            episodeId: `ep-${rec.recordId}-r${round}`,
          },
          deltaPayload: {
            nodes: [
              {
                plane: "owner_life",
                kind: "diary",
                canonicalName: rec.recordId,
                summary: rec.body,
              },
            ],
          },
        });
      }
      reconciler.reconcileStagedBatches();

      expect(wbRes.skippedNonHuman).toBe(2);
      llmCallsPerRound.push(roundLlmCalls);
      patchCallsPerRound.push(roundPatchCalls);
      expect(reconciler.listNodes()).toHaveLength(5);
    }

    // Round 1: 5 writes; Rounds 2-5: 0; Rounds 6-7: 1 each; Rounds 8-10: 0
    expect(llmCallsPerRound).toEqual([5, 0, 0, 0, 0, 1, 1, 0, 0, 0]);
    expect(patchCallsPerRound).toEqual([5, 0, 0, 0, 0, 1, 1, 0, 0, 0]);
    for (const rec of serverRecords) {
      expect(rec.body).toBe(originalBodies.get(rec.recordId));
    }

    // Layer 4 anti-laundering: pasted watermarked text is skipped without LLM synthesis
    let pastedCalls = 0;
    const pasteRes = await runIdempotentDerivedWriteBack({
      db,
      sourceId: "bigfive-duo",
      collectionId: "diaries",
      records: [
        {
          recordId: "h-pasted",
          authorKind: "human_authored",
          title: "Copied AI text",
          body: serverRecords[0].ai_summary!,
        },
      ],
      extractorSemver: "1.0.0",
      synthesizeDerivedFn: async () => {
        pastedCalls += 1;
        return { aiSummary: "should not run" };
      },
      writeDerivedFn: async () => {},
    });
    expect(pasteRes.skippedWatermarked).toBe(1);
    expect(pastedCalls).toBe(0);
  });

  it("enforces Founder Decision 4 notification policy: 1 milestone card on first full inventory, 0 real-time cards on subsequent incremental runs", async () => {
    const db = createInMemoryReconcilerDb();
    cleanups.push(() => db.close());
    let now = 1_770_000_000_000;
    const realTimeCards: SchedulerNotificationCard[] = [];
    const scheduler = new GoalPersistentScheduler({
      db,
      maxConcurrency: 2,
      clockMs: () => (now += 1000),
      onNotification: (card) => realTimeCards.push(card),
    });

    scheduler.upsertGoal({
      goalId: "g-duo-inventory",
      title: "bigfive-duo-site 全量盘点",
      compartment: "personal_memory",
      sourceId: "bigfive-duo-site",
      totalEstimatedItems: 40,
    });

    // Sweep 1: active progress (not yet caught up) -> 0 real-time cards
    await scheduler.runParallelTick(async () => ({
      processedItemsDelta: 20,
      newItemsFound: 20,
      caughtUp: false,
    }));
    expect(realTimeCards).toHaveLength(0);
    expect(scheduler.getGoal("g-duo-inventory")?.state).toBe("PENDING");
    expect(scheduler.getGoal("g-duo-inventory")?.firstInventoryNotified).toBe(0);

    // Sweep 2: first full inventory completes -> exactly 1 milestone card
    await scheduler.runParallelTick(async () => ({
      processedItemsDelta: 20,
      newItemsFound: 0,
      caughtUp: true,
    }));
    expect(realTimeCards).toHaveLength(1);
    expect(realTimeCards[0].kind).toBe("FIRST_INVENTORY_COMPLETE");
    expect(scheduler.getGoal("g-duo-inventory")?.state).toBe("CONVERGED");
    expect(scheduler.getGoal("g-duo-inventory")?.firstInventoryNotified).toBe(1);

    // 3 subsequent incremental sweeps -> 0 additional real-time cards, findings queued to morning digest
    for (let run = 1; run <= 3; run += 1) {
      scheduler.upsertGoal({
        goalId: "g-duo-inventory",
        title: "bigfive-duo-site 全量盘点",
        compartment: "personal_memory",
        state: "PENDING",
        emptySweepStreak: 0,
      });
      await scheduler.runParallelTick(async () => ({
        processedItemsDelta: 2,
        caughtUp: true,
        digestNote: `Incremental run #${run}: synced 2 new posts`,
      }));
      expect(scheduler.getGoal("g-duo-inventory")?.state).toBe("CONVERGED");
      expect(scheduler.getGoal("g-duo-inventory")?.firstInventoryNotified).toBe(1);
    }

    expect(realTimeCards).toHaveLength(1);
    const digest = scheduler.flushMorningDigest(5);
    expect(digest).toHaveLength(3);
    expect(digest[0].note).toContain("Incremental run #1");

    // Verify AbortSignal cleanly interrupts write-back mid-loop
    const ac = new AbortController();
    const wbAbort = await runIdempotentDerivedWriteBack({
      db,
      sourceId: "bigfive-duo",
      collectionId: "notes",
      records: [
        { recordId: "ab-1", authorKind: "human_authored", body: "First" },
        { recordId: "ab-2", authorKind: "human_authored", body: "Second" },
      ],
      extractorSemver: "1.0.0",
      signal: ac.signal,
      synthesizeDerivedFn: async () => {
        ac.abort("interactive_preempt");
        return { aiSummary: "interrupted" };
      },
      writeDerivedFn: async () => {},
    });
    expect(wbAbort.aborted).toBe(true);
    expect(wbAbort.writtenCount).toBe(0);
  });
});
