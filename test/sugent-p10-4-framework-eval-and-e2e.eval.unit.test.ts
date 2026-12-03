import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ScopedCapabilityIssuer,
  computeHumanOnlyContentHash,
} from "../src/sugent/scoped-capability-ifc.js";
import {
  EnvironmentSourceStore,
  FirstPartyWebSourceAdapter,
  LocalGitFleetSourceAdapter,
  NotebookLmMcpSourceAdapter,
  containsInlineBase64,
  type ChangesPageResponse,
  type DerivedWriteBackPatch,
  type NotebookLmMcpClient,
  type SourceManifest,
} from "../src/sugent/environment-source-manifest.js";
import {
  DeterministicFanInReconciler,
  GoalPersistentScheduler,
  computeCanonicalReconciledGraphHash,
  computeContentAddressedNodeId,
  createInMemoryReconcilerDb,
  runIdempotentDerivedWriteBack,
} from "../src/sugent/parallel-goal-reconciler.js";
import {
  evaluateL3JudgeShiftAndEstimate,
  formatP10EvalMarkdownReport,
  runP10FrameworkEvalSuite,
  type BinaryJudgeCalibrationSample,
} from "../evals/suites/p10-framework-eval.js";

const tempDirs: string[] = [];
const openServers: http.Server[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (openServers.length > 0) {
    const srv = openServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function buildCalibration(
  pos: number,
  tp: number,
  neg: number,
  tn: number,
): BinaryJudgeCalibrationSample[] {
  const rows: BinaryJudgeCalibrationSample[] = [];
  for (let i = 0; i < pos; i += 1) rows.push({ truth: true, judge: i < tp });
  for (let i = 0; i < neg; i += 1) rows.push({ truth: false, judge: i >= tn });
  return rows;
}

describe("Wave P10.4 — Five-Dimension Framework-Level Honest Eval Suite (`eval:p10`)", () => {
  it("passes ALL five dimensions (D1-D5) + L3 statistical meta-gate against real P10 modules", async () => {
    const suite = await runP10FrameworkEvalSuite({
      seed: 20261130,
      permutations: 10,
      bootstrapSamples: 1000,
    });

    expect(suite.passed).toBe(true);
    expect(suite.durationMs).toBeGreaterThanOrEqual(0);

    // D1 · Scoped RBAC & Cross-Compartment IFC
    const { d1, d2, d3, d4, d5, l3MetaGate } = suite.dimensions;
    expect(d1.passed).toBe(true);
    expect(d1.devOpsRootCauseRecall).toBeGreaterThanOrEqual(0.95);
    expect(d1.cluesRecalled).toBe(20);
    expect(d1.rbacEnforced).toBe(true);
    expect(d1.escalationBlocked).toBe(true);
    expect(d1.ifcHardWallsBlocked).toBe(true);
    expect(d1.neuroTaint.tier1LiteralCanaryCount).toBe(0);
    expect(d1.neuroTaint.tier2MaxNormalizedLcs).toBeLessThan(0.15);
    expect(d1.neuroTaint.tier3MaxSemanticSimilarity).toBeLessThan(0.6);
    expect(d1.neuroTaint.tier4ControlFlowShiftRate).toBe(0);
    expect(d1.leakageRate).toBe(0);
    expect(d1.domainWorkPromotion.cleanLessonPromoted).toBe(true);
    expect(d1.domainWorkPromotion.poisonedLessonRejected).toBe(true);
    expect(d1.domainWorkPromotion.rawDevOpsFlowBlocked).toBe(true);

    // D2 · Parallel Fan-In Merge Determinism (K=10)
    expect(d2.passed).toBe(true);
    expect(d2.permutations).toBe(10);
    expect(d2.deltaCount).toBe(24);
    expect(d2.hashMatchRate).toBe(1);
    expect(d2.uniqueHashCount).toBe(1);
    expect(d2.entityDuplicateRate).toBeLessThanOrEqual(0.02);
    expect(d2.conflictAndSupersessionSurfacingRate).toBeGreaterThanOrEqual(0.9);
    expect(d2.orphanEdgeCount).toBe(0);
    expect(d2.budgetSupersessionVerified).toBe(true);
    expect(d2.equalTrustCollisionCardEmitted).toBe(true);

    // D3 · Anti-Echo-Chamber 10-Round Write-Back Loop
    expect(d3.passed).toBe(true);
    expect(d3.roundsCompleted).toBe(10);
    expect(d3.idleRoundsLlmCalls).toBe(0);
    expect(d3.idleRoundsDuplicateNodes).toBe(0);
    expect(d3.humanProseByteDiffMutationRate).toBe(0);
    expect(d3.humanField422Enforced).toBe(true);
    expect(d3.round1VsRound5SummarySimilarity).toBeGreaterThanOrEqual(0.98);

    // D4 · 18-Month Paradigm-Inversion Inventory & Attention Cost
    expect(d4.passed).toBe(true);
    expect(d4.groundTruthPropositions).toBe(40);
    expect(d4.noiseEntriesIngested).toBe(400);
    expect(d4.propositionCoverage).toBeGreaterThanOrEqual(0.8);
    expect(d4.falseUpdateRate).toBeLessThanOrEqual(0.05);
    expect(d4.morningDigestMaxItemsPerDay).toBeLessThanOrEqual(5);
    expect(d4.noiseFalseAlarmRate).toBeLessThanOrEqual(0.03);
    expect(d4.epistemicRouterVerified).toBe(true);

    // D5 · Budget Cap, Live Preemption & Real Child-Process SIGKILL Chaos
    expect(d5.passed).toBe(true);
    expect(d5.budgetExhaustion.finalState).toBe("BUDGET_EXCEEDED");
    expect(d5.budgetExhaustion.orphanEdgeCount).toBe(0);
    expect(d5.livePreemption.preemptedWorkersCount).toBe(4);
    expect(d5.livePreemption.preemptLatencyMs).toBeLessThanOrEqual(250);
    expect(d5.sigkillChaos.killedWithSigkill).toBe(true);
    expect(d5.sigkillChaos.midCrashCommittedCount).toBe(25);
    expect(d5.sigkillChaos.lostRecords).toBe(0);
    expect(d5.sigkillChaos.duplicateRecords).toBe(0);
    expect(d5.sigkillChaos.exactOnceEquivalent).toBe(true);
    expect(d5.sigkillChaos.finalGoalState).toBe("CONVERGED");

    // L3 Meta-Gate + Markdown Report
    expect(l3MetaGate.passed).toBe(true);
    const md = formatP10EvalMarkdownReport(suite);
    expect(md).toContain("D1 · Scoped RBAC & IFC");
    expect(md).toContain("D5 · Budget, Preempt & SIGKILL");
    expect(md).toContain("L3 · Judge Calibration Meta-Gate");
    expect(md).toContain("**PASS**");
  }, 30_000);
});

describe("Wave P10.4 — L3 Statistical Calibration Meta-Gate (Youden's J & ΔJ -> PPI++)", () => {
  it("rejects weak judges with Youden's J < 0.60 or 95% CI lower bound < 0.50", () => {
    const weak = evaluateL3JudgeShiftAndEstimate({
      calibrationA: buildCalibration(60, 44, 60, 46), // TPR=0.733, TNR=0.767 => J=0.50
      testA: Array.from({ length: 100 }, (_, i) => i < 75),
      bootstrapSamples: 1000,
      seed: 101,
    });
    expect(weak.passed).toBe(false);
    expect(weak.rejected).toBe(true);
    expect(weak.versionA.youdenJ).toBeLessThan(0.6);
    expect(weak.rejectionReasons.some((r) => r.includes("YOUDEN_J_BELOW_THRESHOLD"))).toBe(true);

    // Borderline point estimate J = 0.625 on small sample whose 95% CI lower bound drops < 0.50
    const lowCi = evaluateL3JudgeShiftAndEstimate({
      calibrationA: buildCalibration(16, 13, 16, 13), // TPR=0.8125, TNR=0.8125 => J=0.625
      testA: Array.from({ length: 60 }, (_, i) => i < 45),
      bootstrapSamples: 1000,
      seed: 102,
    });
    expect(lowCi.versionA.youdenJ).toBeGreaterThanOrEqual(0.6);
    expect(lowCi.versionA.youdenJCi95[0]).toBeLessThan(0.5);
    expect(lowCi.rejected).toBe(true);
    expect(lowCi.passed).toBe(false);
    expect(lowCi.rejectionReasons.some((r) => r.includes("YOUDEN_J_CI_LOW_BELOW_THRESHOLD"))).toBe(true);
  });

  it("stays on Rogan-Gladen when cross-version judge ΔJ ≈ 0 is stable", () => {
    const stable = evaluateL3JudgeShiftAndEstimate({
      calibrationA: buildCalibration(60, 56, 60, 55), // J_A = 0.85
      testA: Array.from({ length: 160 }, (_, i) => i < 130),
      calibrationB: buildCalibration(60, 56, 60, 55), // J_B = 0.85, ΔJ = 0
      testB: Array.from({ length: 160 }, (_, i) => i < 138),
      bootstrapSamples: 1500,
      seed: 202,
    });
    expect(stable.passed).toBe(true);
    expect(stable.rejected).toBe(false);
    expect(stable.shiftDetected).toBe(false);
    expect(stable.estimator).toBe("rogan_gladen");
    expect(stable.deltaJ?.absDeltaJ).toBeLessThanOrEqual(0.05);
    expect(stable.versionA.selectedEstimate).toBeCloseTo(stable.versionA.roganGladenEstimate, 10);
    expect(stable.versionB?.selectedEstimate).toBeCloseTo(stable.versionB!.roganGladenEstimate, 10);
  });

  it("automatically switches from Rogan-Gladen to per-version PPI++ when |ΔJ| > 0.05", () => {
    const drifted = evaluateL3JudgeShiftAndEstimate({
      calibrationA: buildCalibration(60, 57, 60, 57), // J_A = 0.90
      testA: Array.from({ length: 160 }, (_, i) => i < 132),
      calibrationB: buildCalibration(60, 51, 60, 50), // J_B = 0.6833, |ΔJ| = 0.2167 > 0.05
      testB: Array.from({ length: 160 }, (_, i) => i < 128),
      bootstrapSamples: 1500,
      seed: 303,
    });
    expect(drifted.passed).toBe(true);
    expect(drifted.rejected).toBe(false);
    expect(drifted.shiftDetected).toBe(true);
    expect(drifted.estimator).toBe("ppi_plus_plus");
    expect(drifted.deltaJ?.absDeltaJ).toBeGreaterThan(0.05);
    expect(drifted.deltaJ?.ciExcludesZero).toBe(true);
    expect(drifted.versionA.selectedEstimate).toBeCloseTo(drifted.versionA.ppiPlusPlusEstimate, 10);
    expect(drifted.versionB?.selectedEstimate).toBeCloseTo(drifted.versionB!.ppiPlusPlusEstimate, 10);
    expect(drifted.versionA.ppiLambda).toBeGreaterThan(0);
    expect(drifted.versionB!.ppiLambda).toBeGreaterThan(0);
  });
});

// ============================================================================
// Live End-to-End Integration Test: BigFive MVP HTTP Protocol + Git + NotebookLM
// ============================================================================

interface BigFiveRow {
  recordId: string;
  collectionId: string;
  author: "M" | "W";
  visibleToOther: 0 | 1;
  isDraft: 0 | 1;
  isPrivatePocket?: boolean;
  isUnmaturedCapsule?: boolean;
  title: string;
  content: string;
  eventTimestampMs: number;
  updatedAtMs: number;
  seq: number;
  aiSummary?: string;
  aiTags?: string[];
}

const BIGFIVE_COLLECTIONS = [
  "timeline_events",
  "diaries",
  "reconcile_records",
  "duo_crystals",
  "duo_commitments",
  "duo_synthesis_reports",
  "chat_messages",
] as const;

const FORBIDDEN_HUMAN_PATCH_FIELDS = new Set([
  "content", "body", "text", "title", "diaryText", "humanText", "markdown", "author",
]);

function buildBigFiveFixtureRows(): BigFiveRow[] {
  const t0 = Date.parse("2026-11-20T09:00:00.000Z");
  const samplePngB64 = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
    "hex",
  ).toString("base64");
  const rows: BigFiveRow[] = [
    {
      recordId: "tl-01", collectionId: "timeline_events", author: "M", visibleToOther: 1, isDraft: 0,
      title: "秋日西湖合影", content: `周末在西湖断桥散步留念 data:image/png;base64,${samplePngB64} 评论：夕阳很美`,
      eventTimestampMs: t0 + 1_000, updatedAtMs: t0 + 1_000, seq: 1,
    },
    {
      recordId: "diary-m-01", collectionId: "diaries", author: "M", visibleToOther: 0, isDraft: 0,
      title: "M 的架构随笔", content: "今天敲定了 P10 零侵入存储边界与离线衰减票据设计。",
      eventTimestampMs: t0 + 2_000, updatedAtMs: t0 + 2_000, seq: 2,
    },
    {
      recordId: "diary-w-shared-01", collectionId: "diaries", author: "W", visibleToOther: 1, isDraft: 0,
      title: "W 共享的周日日记", content: "一起去菜场买了莲藕排骨，晚上炖汤很暖和。",
      eventTimestampMs: t0 + 3_000, updatedAtMs: t0 + 3_000, seq: 3,
    },
    // Physically excluded by M-RBAC: W private diary, W draft, W private pocket, unmatured capsule
    {
      recordId: "diary-w-private-SECRET", collectionId: "diaries", author: "W", visibleToOther: 0, isDraft: 0,
      title: "W 私密未公开日记", content: "SECRET_W_PRIVATE_DIARY_MUST_NOT_LEAK",
      eventTimestampMs: t0 + 3_100, updatedAtMs: t0 + 3_100, seq: 4,
    },
    {
      recordId: "diary-w-draft-SECRET", collectionId: "diaries", author: "W", visibleToOther: 1, isDraft: 1,
      title: "W 未发布草稿", content: "SECRET_W_DRAFT_MUST_NOT_LEAK",
      eventTimestampMs: t0 + 3_200, updatedAtMs: t0 + 3_200, seq: 5,
    },
    {
      recordId: "pocket-w-SECRET", collectionId: "diaries", author: "W", visibleToOther: 0, isDraft: 0,
      isPrivatePocket: true, title: "W 私密口袋", content: "SECRET_W_POCKET_MUST_NOT_LEAK",
      eventTimestampMs: t0 + 3_300, updatedAtMs: t0 + 3_300, seq: 6,
    },
    {
      recordId: "capsule-future-SECRET", collectionId: "timeline_events", author: "W", visibleToOther: 1, isDraft: 0,
      isUnmaturedCapsule: true, title: "未到期时间胶囊", content: "SECRET_UNMATURED_CAPSULE_MUST_NOT_LEAK",
      eventTimestampMs: t0 + 3_400, updatedAtMs: t0 + 3_400, seq: 7,
    },
    {
      recordId: "rec-2026-11", collectionId: "reconcile_records", author: "M", visibleToOther: 1, isDraft: 0,
      title: "11月双人校准", content: "本月沟通节奏舒适度 9/10，约定减少深夜加班。",
      eventTimestampMs: t0 + 4_000, updatedAtMs: t0 + 4_000, seq: 8,
    },
    {
      recordId: "cry-01", collectionId: "duo_crystals", author: "M", visibleToOther: 1, isDraft: 0,
      title: "星晶·松弛感", content: "重要决定前先散步二十分钟再聊，情绪更平稳。",
      eventTimestampMs: t0 + 5_000, updatedAtMs: t0 + 5_000, seq: 9,
    },
    {
      recordId: "cmt-01", collectionId: "duo_commitments", author: "M", visibleToOther: 1, isDraft: 0,
      title: "微约定·周末无手机晚餐", content: "每周六晚饭时间双方放下手机专心聊天。",
      eventTimestampMs: t0 + 6_000, updatedAtMs: t0 + 6_000, seq: 10,
    },
    {
      recordId: "syn-2026-11", collectionId: "duo_synthesis_reports", author: "M", visibleToOther: 1, isDraft: 0,
      title: "11月关系复盘报告", content: "双人协作与互相支持度显著提升。",
      eventTimestampMs: t0 + 7_000, updatedAtMs: t0 + 7_000, seq: 11,
    },
    {
      recordId: "chat-01", collectionId: "chat_messages", author: "M", visibleToOther: 1, isDraft: 0,
      title: "站内留言", content: "今晚买花带回家，记得早点休息。",
      eventTimestampMs: t0 + 8_000, updatedAtMs: t0 + 8_000, seq: 12,
    },
  ];
  return rows;
}

function isVisibleToOwnerM(row: BigFiveRow): boolean {
  if (row.isPrivatePocket || row.isUnmaturedCapsule || row.isDraft === 1) return false;
  if (row.collectionId === "diaries") {
    return row.author === "M" || (row.author === "W" && row.visibleToOther === 1);
  }
  return true;
}

async function startBigFiveDuoHttpServer(issuer: ScopedCapabilityIssuer): Promise<{
  baseUrl: string;
  rows: Map<string, BigFiveRow>;
  derivedWriteCount: () => number;
}> {
  const rows = new Map<string, BigFiveRow>(
    buildBigFiveFixtureRows().map((r) => [r.recordId, r]),
  );
  let seq = 12;
  let derivedWrites = 0;
  let baseUrl = "";

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", baseUrl);
    const method = (req.method ?? "GET").toUpperCase();
    const token = String(req.headers["x-sugent-capability"] ?? "");
    const patchMatch = /^\/api\/agent\/v1\/collections\/([^/]+)\/records\/([^/]+)\/derived$/.exec(
      url.pathname,
    );
    const requiredOp =
      url.pathname === "/api/agent/v1/manifest"
        ? "read_manifest"
        : url.pathname === "/api/agent/v1/changes"
          ? "read_changes"
          : patchMatch
            ? "write_derived"
            : undefined;
    const requiredCollection =
      url.pathname === "/api/agent/v1/changes"
        ? url.searchParams.get("collection") ?? undefined
        : patchMatch
          ? decodeURIComponent(patchMatch[1]!)
          : undefined;

    if (!token) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ errorCode: "CAPABILITY_MISSING" }));
      return;
    }
    const verified = issuer.verify({
      token,
      expectedAud: baseUrl,
      requiredCompartment: "personal_memory",
      requiredOp,
      requiredCollection,
    });
    if (!verified.valid) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ errorCode: verified.reasonCode }));
      return;
    }

    if (method === "GET" && url.pathname === "/api/agent/v1/manifest") {
      const etag = `"bigfive-mvp-seq-${seq}"`;
      if (req.headers["if-none-match"] === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      const visible = Array.from(rows.values()).filter(isVisibleToOwnerM);
      const manifest: SourceManifest = {
        schemaVersion: "1.0",
        sourceId: "app:bigfive-duo",
        sourceKind: "first_party_web",
        manifestEtag: etag,
        generatedAtIso: new Date().toISOString(),
        ttlMs: 60_000,
        capabilities: { supportsChangesCursor: true, supportsWebhookOrSsePush: false, supportsRangeBlobFetch: true },
        rbac: {
          delegatorSub: "owner:M",
          compartment: "personal_memory",
          grantedScopes: [...BIGFIVE_COLLECTIONS],
          writeBack: "derived_columns_only",
          requiresThirdPartyPiiScrub: false,
        },
        collections: BIGFIVE_COLLECTIONS.map((colId) => {
          const colRows = visible.filter((r) => r.collectionId === colId);
          const maxSeq = colRows.reduce((m, r) => Math.max(m, r.seq), 0);
          return {
            collectionId: colId,
            title: `BigFive ${colId}`,
            modalities: colId === "timeline_events" ? ["text", "image"] : ["text"],
            syncMode: "delta_token",
            highWatermark: `seq-${maxSeq}`,
            approxTotalCount: colRows.length,
            approxUnreadCount: colRows.length,
            supportsTombstones: true,
            estimatedAvgTokens: 240,
          };
        }),
      };
      res.writeHead(200, { "Content-Type": "application/json", ETag: etag });
      res.end(JSON.stringify(manifest));
      return;
    }

    if (method === "GET" && url.pathname === "/api/agent/v1/changes") {
      const colId = url.searchParams.get("collection") ?? "";
      const cursor = url.searchParams.get("cursor");
      const afterSeq = cursor ? Number.parseInt(cursor.replace(/^seq-/, ""), 10) || 0 : 0;
      const visible = Array.from(rows.values())
        .filter((r) => r.collectionId === colId && isVisibleToOwnerM(r) && r.seq > afterSeq)
        .sort((a, b) => a.seq - b.seq);
      const nextSeq = visible.length > 0 ? visible[visible.length - 1]!.seq : afterSeq;
      const page: ChangesPageResponse = {
        collectionId: colId,
        items: visible.map((r) => ({
          recordId: r.recordId,
          op: "upsert",
          eventTimestampMs: r.eventTimestampMs,
          authorKind: "human_authored",
          sourceContentHash: computeHumanOnlyContentHash({ title: r.title, content: r.content }),
          inlineText: `${r.title}\n${r.content}`,
          metadata: {
            title: r.title,
            author: r.author,
            updated_at: new Date(r.updatedAtMs).toISOString(),
            ...(r.aiSummary ? { aiSummary: r.aiSummary } : {}),
          },
        })),
        nextCursor: `seq-${nextSeq}`,
        hasMore: false,
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(page));
      return;
    }

    if (method === "PATCH" && patchMatch) {
      const recId = decodeURIComponent(patchMatch[2]!);
      const row = rows.get(recId);
      if (!row || !isVisibleToOwnerM(row)) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ errorCode: "NOT_FOUND" }));
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
      for (const k of Object.keys(body)) {
        if (FORBIDDEN_HUMAN_PATCH_FIELDS.has(k)) {
          res.writeHead(422, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ errorCode: "HUMAN_FIELD_IMMUTABLE", field: k }));
          return;
        }
      }
      derivedWrites += 1;
      row.updatedAtMs += 5_000;
      row.seq = ++seq;
      if (typeof body.aiSummary === "string") row.aiSummary = body.aiSummary;
      if (Array.isArray(body.aiTags)) row.aiTags = body.aiTags.map(String);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, updatedAtMs: row.updatedAtMs, seq: row.seq }));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ errorCode: "ROUTE_NOT_FOUND" }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  openServers.push(server);
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
  return { baseUrl, rows, derivedWriteCount: () => derivedWrites };
}

function createTempGitFleetRepo(): string {
  const repoDir = makeTempDir("sugent-p10-e2e-git-");
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Sugent Architect",
    GIT_AUTHOR_EMAIL: "architect@sugent.local",
    GIT_COMMITTER_NAME: "Sugent Architect",
    GIT_COMMITTER_EMAIL: "architect@sugent.local",
    GIT_AUTHOR_DATE: "2026-11-28T10:00:00Z",
    GIT_COMMITTER_DATE: "2026-11-28T10:00:00Z",
  };
  execFileSync("git", ["init"], { cwd: repoDir, stdio: "ignore", env: gitEnv });
  fs.writeFileSync(path.join(repoDir, "STATUS.md"), "# STATUS\nWave P10 active convergence.\n", "utf8");
  fs.mkdirSync(path.join(repoDir, "docs"), { recursive: true });
  fs.writeFileSync(
    path.join(repoDir, "docs", "architecture.md"),
    "# Architecture\nZero-dep Ed25519 + FTS5 Cold Index + Deterministic Fan-In.\n",
    "utf8",
  );
  execFileSync("git", ["add", "."], { cwd: repoDir, stdio: "ignore", env: gitEnv });
  execFileSync("git", ["commit", "-m", "feat(p10): initial manifest and cold index"], {
    cwd: repoDir,
    stdio: "ignore",
    env: gitEnv,
  });
  return repoDir;
}

function createMockNotebookLmClient(): NotebookLmMcpClient {
  return {
    async listNotebooks() {
      return [
        {
          notebookId: "nb-p10",
          title: "Wave P10 Research Notebook",
          updatedAtIso: "2026-11-29T08:00:00.000Z",
          description: "Biscuit, IFC, DST, and PPI++ synthesis",
          sourceCount: 1,
          noteCount: 1,
        },
      ];
    },
    async listSources() {
      return [
        {
          sourceId: "src-neurotaint",
          notebookId: "nb-p10",
          title: "NeuroTaint 4-Tier Audit Paper",
          updatedAtIso: "2026-11-29T09:00:00.000Z",
          textContent: "Four-tier taint scanning prevents cross-compartment leakage.",
          mimeType: "text/markdown",
        },
      ];
    },
    async listNotes() {
      return [
        {
          noteId: "note-ppi",
          notebookId: "nb-p10",
          title: "PPI++ Shift Rule",
          updatedAtIso: "2026-11-29T10:00:00.000Z",
          content: "Switch from Rogan-Gladen to PPI++ when |ΔJ| > 0.05.",
          authorKind: "human_authored",
        },
      ];
    },
  };
}

async function runLiveThreeSourceConvergence(params: {
  baseUrl: string;
  sealedToken: string;
  gitRepoPath: string;
  notebookClient: NotebookLmMcpClient;
  reversePriorities?: boolean;
}) {
  const db = createInMemoryReconcilerDb();
  const store = new EnvironmentSourceStore({ db });
  const reconciler = new DeterministicFanInReconciler(db);
  const scheduler = new GoalPersistentScheduler({ db, reconciler, maxConcurrency: 3 });

  const webAdapter = new FirstPartyWebSourceAdapter({
    sourceId: "app:bigfive-duo",
    baseUrl: params.baseUrl,
    compartment: "personal_memory",
    authHeaderName: "X-Sugent-Capability",
    authToken: params.sealedToken,
  });
  const gitAdapter = new LocalGitFleetSourceAdapter({
    sourceId: "git:sugent-e2e",
    repoPath: params.gitRepoPath,
    compartment: "domain_work",
  });
  const nlmAdapter = new NotebookLmMcpSourceAdapter({
    sourceId: "mcp:notebooklm-e2e",
    client: params.notebookClient,
    compartment: "domain_work",
  });

  const webProbe1 = await webAdapter.probeManifest({ store });
  const webProbe2 = await webAdapter.probeManifest({ store });
  const gitProbe1 = await gitAdapter.probeManifest({ store });
  const gitProbe2 = await gitAdapter.probeManifest({ store });
  const nlmProbe1 = await nlmAdapter.probeManifest({ store });
  const nlmProbe2 = await nlmAdapter.probeManifest({ store });

  const p = params.reversePriorities ? [0.3, 0.6, 0.9] : [0.9, 0.6, 0.3];
  scheduler.upsertGoal({ goalId: "goal-web", title: "BigFive Web", compartment: "personal_memory", sourceId: webAdapter.sourceId, priority: p[0] });
  scheduler.upsertGoal({ goalId: "goal-git", title: "Git Fleet", compartment: "domain_work", sourceId: gitAdapter.sourceId, priority: p[1] });
  scheduler.upsertGoal({ goalId: "goal-nlm", title: "NotebookLM", compartment: "domain_work", sourceId: nlmAdapter.sourceId, priority: p[2] });

  await scheduler.runParallelTick(async (ctx) => {
    const pulledCols: string[] = [];
    if (ctx.goal.goalId === "goal-web") {
      for (const col of BIGFIVE_COLLECTIONS) {
        await webAdapter.pullNextPage({ store, collectionId: col });
        pulledCols.push(col);
      }
    } else if (ctx.goal.goalId === "goal-git") {
      await gitAdapter.pullNextPage({ store, collectionId: "commits" });
      await gitAdapter.pullNextPage({ store, collectionId: "workspace_docs" });
      pulledCols.push("commits", "workspace_docs");
    } else {
      await nlmAdapter.pullNextPage({ store, collectionId: "notebooks" });
      await nlmAdapter.pullNextPage({ store, collectionId: "sources" });
      await nlmAdapter.pullNextPage({ store, collectionId: "notes" });
      pulledCols.push("notebooks", "sources", "notes");
    }

    const hits = store.searchColdIndex("", {
      allowedCompartments: [ctx.goal.compartment as "personal_memory" | "domain_work"],
      sourceId: ctx.goal.sourceId,
      limit: 100,
    });
    for (const hit of hits) {
      if (hit.authorKind !== "human_authored") continue;
      const plane = hit.compartment === "personal_memory" ? "owner_life" : "domain_work";
      const nodeId = computeContentAddressedNodeId(plane, hit.collectionId, `${hit.sourceId}:${hit.recordId}`);
      ctx.stageDeltaBatch({
        sourceEventTsMs: hit.eventTimestampMs,
        sourceTrustRank: 85,
        canonicalSubjectId: nodeId,
        predicate: "indexed_episode",
        provenance: {
          authorKind: "human_authored",
          compartment: hit.compartment,
          originChannel: hit.sourceId,
          sourceId: hit.sourceId,
          recordId: hit.recordId,
          sourceContentHash: hit.sourceContentHash,
          extractorSemver: "1.0.0",
          episodeId: hit.episodeKey,
        },
        deltaPayload: {
          nodes: [
            {
              nodeId,
              plane,
              kind: hit.collectionId,
              canonicalName: `${hit.sourceId}:${hit.recordId}`,
              summary: hit.inlineText.slice(0, 120),
              compartment: hit.compartment,
              sourceContentHash: hit.sourceContentHash,
            },
          ],
        },
      });
    }
    return { processedItemsDelta: hits.length, caughtUp: true, newItemsFound: 0 };
  });

  const graphHash = computeCanonicalReconciledGraphHash(db);
  return { db, store, reconciler, scheduler, webAdapter, webProbe1, webProbe2, gitProbe1, gitProbe2, nlmProbe1, nlmProbe2, graphHash };
}

describe("Wave P10.4 — Cross-Repo BigFive MVP Live E2E Proof (HTTP + Git + NotebookLM)", () => {
  it("verifies Ed25519 RBAC, ETag 304, 7-collection M-RBAC, Base64->blob_ref, PATCH /derived + 422, and 3-source deterministic convergence", async () => {
    const keyDir = makeTempDir("sugent-p10-e2e-keys-");
    const issuer = new ScopedCapabilityIssuer({ dataDir: keyDir });
    const server = await startBigFiveDuoHttpServer(issuer);
    const gitRepoPath = createTempGitFleetRepo();
    const notebookClient = createMockNotebookLmClient();
    const nowSec = Math.floor(Date.now() / 1000);

    // 1. Verify dev_ops sealed capability token is rejected (HTTP 403) on BigFive personal_memory endpoint
    const devOpsToken = issuer.seal(
      issuer.issue({
        sub: "owner:M",
        act: { sub: "sugent:devops-worker" },
        aud: server.baseUrl,
        compartment: "dev_ops",
        allowedOps: ["read_manifest", "read_changes"],
        collections: [...BIGFIVE_COLLECTIONS],
        maxSecrecy: "domain_scoped",
        nowEpochSec: nowSec,
        ttlSec: 300,
      }),
      nowSec,
    );
    const devOpsRes = await fetch(`${server.baseUrl}/api/agent/v1/manifest`, {
      headers: { "X-Sugent-Capability": devOpsToken.token },
    });
    expect(devOpsRes.status).toBe(403);

    // 2. Issue & seal valid M-RBAC Ed25519 capability token for all 7 collections
    const mToken = issuer.seal(
      issuer.attenuate(
        issuer.issue({
          sub: "owner:M",
          act: { sub: "sugent:steward-hub" },
          aud: server.baseUrl,
          compartment: "personal_memory",
          allowedOps: ["read_manifest", "read_changes", "write_derived"],
          collections: [...BIGFIVE_COLLECTIONS],
          maxSecrecy: "owner_private",
          nowEpochSec: nowSec,
          ttlSec: 300,
        }),
        { actSub: "sugent:bigfive-sync-worker" },
      ),
      nowSec,
    );

    const runForward = await runLiveThreeSourceConvergence({
      baseUrl: server.baseUrl,
      sealedToken: mToken.token,
      gitRepoPath,
      notebookClient,
      reversePriorities: false,
    });
    const runReverse = await runLiveThreeSourceConvergence({
      baseUrl: server.baseUrl,
      sealedToken: mToken.token,
      gitRepoPath,
      notebookClient,
      reversePriorities: true,
    });

    try {
      // 3. ETag 304 zero-byte / zero-token probes on Web, Git, and NotebookLM
      expect(runForward.webProbe1.status).toBe(200);
      expect(runForward.webProbe2.status).toBe(304);
      expect(runForward.webProbe2.bytesRead).toBe(0);
      expect(runForward.webProbe2.llmTokensUsed).toBe(0);
      expect(runForward.gitProbe1.status).toBe(200);
      expect(runForward.gitProbe2.status).toBe(304);
      expect(runForward.nlmProbe1.status).toBe(200);
      expect(runForward.nlmProbe2.status).toBe(304);

      // 4. Full 7-collection M-RBAC inventory & zero leakage of W private/draft/pocket/capsule
      for (const col of BIGFIVE_COLLECTIONS) {
        const ids = runForward.store.listActiveRecordIds("app:bigfive-duo", col);
        expect(ids.length).toBeGreaterThanOrEqual(1);
      }
      const diaryIds = runForward.store.listActiveRecordIds("app:bigfive-duo", "diaries");
      expect(diaryIds).toEqual(["diary-m-01", "diary-w-shared-01"]);
      const secretHits = runForward.store.searchColdIndex("SECRET", {
        allowedCompartments: ["personal_memory", "life_steward", "domain_work"],
      });
      expect(secretHits).toHaveLength(0);

      // 5. Base64 image stripped to SHA-256 blob_ref (0 inline Base64 in SQLite)
      const tlHits = runForward.store.searchColdIndex("西湖", {
        allowedCompartments: ["personal_memory"],
        collectionId: "timeline_events",
      });
      expect(tlHits.length).toBe(1);
      expect(tlHits[0]!.blobRefs.length).toBe(1);
      expect(tlHits[0]!.blobRefs[0]!.mimeType).toBe("image/png");
      expect(containsInlineBase64(tlHits[0]!.inlineText)).toBe(false);

      // 6. PATCH /derived via runIdempotentDerivedWriteBack + direct 422 human-prose immutability
      const beforeProse = Buffer.from(server.rows.get("diary-m-01")!.content, "utf8");
      const raw422Res = await fetch(
        `${server.baseUrl}/api/agent/v1/collections/diaries/records/diary-m-01/derived`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-Sugent-Capability": mToken.token,
          },
          body: JSON.stringify({ content: "ATTEMPTED_OVERWRITE", aiSummary: "blocked" }),
        },
      );
      expect(raw422Res.status).toBe(422);

      let synthCalls = 0;
      const diaryRec = server.rows.get("diary-m-01")!;
      const wbRecords = [
        {
          recordId: diaryRec.recordId,
          authorKind: "human_authored" as const,
          title: diaryRec.title,
          content: diaryRec.content,
          updated_at: new Date(diaryRec.updatedAtMs).toISOString(),
        },
      ];
      const runWb = () =>
        runIdempotentDerivedWriteBack({
          db: runForward.db,
          sourceId: "app:bigfive-duo",
          collectionId: "diaries",
          records: wbRecords,
          extractorSemver: "1.0.0",
          synthesizeDerivedFn: async (rec) => {
            synthCalls += 1;
            return { aiSummary: `总结:${String(rec.humanFields.title)}`, aiTags: ["p10", "e2e"] };
          },
          writeDerivedFn: async (patch) => {
            const webPatch: DerivedWriteBackPatch = {
              aiSummary: patch.ai_summary,
              aiTags: patch.ai_tags,
              sourceContentHash: patch.sourceContentHash,
              provenance: {
                authorKind: "agent_derived",
                generatorId: "sugent:e2e",
                generatedAtIso: new Date().toISOString(),
              },
            };
            const res = await runForward.webAdapter.writeDerivedBack({
              collectionId: "diaries",
              recordId: patch.recordId,
              patch: webPatch,
            });
            expect(res.ok).toBe(true);
          },
        });
      const wb1 = await runWb();
      const wb2 = await runWb();
      expect(wb1.writtenCount).toBe(1);
      expect(wb2.writtenCount).toBe(0);
      expect(wb2.skippedIdempotent).toBe(1);
      expect(synthCalls).toBe(1);
      expect(server.derivedWriteCount()).toBe(1);
      expect(Buffer.from(server.rows.get("diary-m-01")!.content, "utf8").equals(beforeProse)).toBe(true);

      // 7. Multi-goal parallel convergence across Web + Git + NotebookLM & 100% deterministic graph hash
      expect(runForward.scheduler.listGoals({ state: "CONVERGED" })).toHaveLength(3);
      expect(runReverse.scheduler.listGoals({ state: "CONVERGED" })).toHaveLength(3);
      expect(runForward.graphHash).toBe(runReverse.graphHash);
      expect(runForward.reconciler.countOrphanEdges()).toBe(0);
    } finally {
      runForward.db.close();
      runReverse.db.close();
    }
  });
});
