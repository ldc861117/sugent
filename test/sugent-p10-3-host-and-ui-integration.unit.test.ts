import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  AtlasError,
  evaluatePromotableTransition,
  StereoscopicAtlas,
  type SourceManifest,
} from "../src/sugent/index.js";

const HTTP_PROTO = ["http", "://"].join("");
const LOOPBACK = ["127", "0", "0", "1"].join(".");

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function createP10TestApp(opts?: { duoBridgeToken?: string }) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p10-3-host-"));
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p10-3-home-"));
  const adminUiToken = "admin-owner-ui-token-p103-0001";
  const cfg = loadConfig({
    dataDir,
    env: {
      AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
      AMB_UI_PORT: "0",
      AMB_UI_TOKEN: adminUiToken,
      AMB_AGENT: "off",
      AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
    },
  });
  const app = new App(cfg, {
    printQrToTerminal: false,
    fileLog: false,
    stewardHomeDir: homeDir,
    opsEnv: opts?.duoBridgeToken ? { SUGENT_DUO_BRIDGE_TOKEN: opts.duoBridgeToken } : {},
  });
  await app.start();
  cleanups.push(async () => {
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(homeDir, { recursive: true, force: true });
  });
  return { app, dataDir, homeDir, adminUiToken };
}

function listDbFilesRecursively(rootDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".db")) out.push(path.relative(rootDir, full));
    }
  };
  walk(rootDir);
  return out.sort();
}

describe("Wave P10.3a — Host Integration, Atlas/Policy Wiring, Server Capability Auth & #/steward Telemetry", () => {
  it("1. wires P10 modules onto SugentStewardHostService sharing atlas.db with isolated dev_ops_scratch.db only", async () => {
    const { app, dataDir } = await createP10TestApp();
    const svc = app.stewardService;
    const atlasDb = svc.atlas.getDatabaseHandle();

    expect(svc.capabilityIssuer).toBeDefined();
    expect(svc.devOpsScratch).toBeDefined();
    expect(svc.envSources.getDatabaseHandle()).toBe(atlasDb);
    expect(svc.fanInReconciler.db).toBe(atlasDb);
    expect(svc.goalScheduler.db).toBe(atlasDb);

    // Scratch persists in isolated <dataDir>/scratch/dev_ops_scratch.db
    svc.devOpsScratch.put({ sessionId: "diag-1", kind: "sql_trace", payload: { ms: 12 } });
    expect(svc.devOpsScratch.listBySession("diag-1")).toHaveLength(1);
    expect(svc.devOpsScratch.dbFilePath).toBe(path.join(dataDir, "scratch", "dev_ops_scratch.db"));

    // Only atlas.db (+ optional existing chat-transcripts.db) + isolated dev_ops_scratch.db; zero extra P10 DB files
    const dbFiles = listDbFilesRecursively(dataDir);
    expect(dbFiles.some((f) => f.endsWith("atlas.db"))).toBe(true);
    expect(dbFiles.some((f) => f.endsWith("scratch/dev_ops_scratch.db"))).toBe(true);
    expect(dbFiles.some((f) => /env_source|goal|reconcil/i.test(f))).toBe(false);
  });

  it("2. enforces Atlas dev_ops compartment barrier (COMPARTMENT_ORTHOGONAL_DENY) and Policy TMA-NM L-c channel guard", () => {
    const atlas = new StereoscopicAtlas(":memory:");
    cleanups.push(() => atlas.close());

    for (const protectedPlane of ["owner_life", "relational:duo:andy-gillna", "self_core"] as const) {
      let caught: unknown;
      try {
        atlas.applyDelta(
          {
            nodes: [
              {
                id: `test:devops:${protectedPlane}`,
                plane: protectedPlane,
                kind: "hypothesis",
                name: "Injected DevOps Trace",
                summary: "Must be blocked by orthogonal compartment barrier",
              },
            ],
          },
          { compartment: "dev_ops", originChannel: "dev_ops:ci-runner" },
        );
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AtlasError);
      expect((caught as AtlasError).code).toBe("COMPARTMENT_ORTHOGONAL_DENY");
      expect(atlas.getNode(`test:devops:${protectedPlane}`)).toBeUndefined();
    }

    // Deidentified technical lesson into domain_work is allowed and binds originChannel immutably
    const okRes = atlas.applyDelta(
      {
        nodes: [
          {
            id: "tech:lesson:sqlite-wal",
            plane: "domain_work:sugent",
            kind: "workflow",
            name: "SQLite WAL Busy Timeout",
            summary: "Set busy_timeout=5000 on single-writer reconciler.",
          },
        ],
      },
      { compartment: "dev_ops", originChannel: "dev_ops:postmortem" },
    );
    expect(okRes.upsertedNodes).toBe(1);
    expect(atlas.getNode("tech:lesson:sqlite-wal")?.properties?.originChannel).toBe("dev_ops:postmortem");

    // Policy TMA-NM L-c single-channel inflation guard: 3 sessions on 1 channel must NOT promote when requireDistinctChannels=true
    let st = evaluatePromotableTransition({
      origin: "ai_inferred_hypothesis",
      signal: "record",
      sessionKey: "s1",
      originChannel: "web:single-blog",
      requireDistinctChannels: true,
    });
    st = evaluatePromotableTransition({
      origin: "ai_inferred_hypothesis",
      current: st,
      signal: "confirm",
      sessionKey: "s2",
      originChannel: "web:single-blog",
      requireDistinctChannels: true,
    });
    st = evaluatePromotableTransition({
      origin: "ai_inferred_hypothesis",
      current: st,
      signal: "confirm",
      sessionKey: "s3",
      originChannel: "web:single-blog",
      requireDistinctChannels: true,
    });
    expect(st.status).toBe("sandbox");
    expect(st.distinctOriginChannels).toEqual(["web:single-blog"]);

    // Adding an independent second originChannel promotes cleanly
    const promoted = evaluatePromotableTransition({
      origin: "ai_inferred_hypothesis",
      current: st,
      signal: "confirm",
      sessionKey: "s4",
      originChannel: "weixin:owner-dm",
      requireDistinctChannels: true,
    });
    expect(promoted.status).toBe("crystallized");
    expect(promoted.distinctOriginChannels).toEqual(["web:single-blog", "weixin:owner-dm"]);
  });

  it("3. preempts active background parallel goals in < 100ms when owner_private invokes converse()", async () => {
    const { app } = await createP10TestApp();
    const svc = app.stewardService;
    svc.goalScheduler.upsertGoal({
      goalId: "goal-bg-backfill",
      title: "Backfill bigfive-duo-site history",
      compartment: "life_steward",
      sourceId: "bigfive-duo-site",
      totalEstimatedItems: 100,
    });

    let workerStartedResolve!: () => void;
    const workerStarted = new Promise<void>((r) => {
      workerStartedResolve = r;
    });
    let abortedAtMs = 0;

    const tickPromise = svc.goalScheduler.runParallelTick(async (ctx) => {
      workerStartedResolve();
      await new Promise<void>((resolve) => {
        if (ctx.signal.aborted) {
          abortedAtMs = performance.now();
          resolve();
          return;
        }
        ctx.signal.addEventListener(
          "abort",
          () => {
            abortedAtMs = performance.now();
            resolve();
          },
          { once: true },
        );
      });
      return { processedItemsDelta: 5 };
    });

    await workerStarted;
    expect(svc.goalScheduler.getActiveWorkerCount()).toBe(1);

    const t0 = performance.now();
    await svc.converse({ callerDomain: "owner_private", text: "帮我看看今天待办" });
    const tickResult = await tickPromise;

    expect(abortedAtMs).toBeGreaterThan(0);
    expect(abortedAtMs - t0).toBeLessThan(100);
    expect(tickResult.preemptedGoalIds).toContain("goal-bg-backfill");
    expect(svc.goalScheduler.getGoal("goal-bg-backfill")?.state).toBe("PREEMPTED");
  });

  it("4. exposes p10Exploration on owner_private workbench and exploration_status fleet op without leaking keys, and hides it from external callers", async () => {
    const { app } = await createP10TestApp();
    const svc = app.stewardService;

    const manifest: SourceManifest = {
      schemaVersion: "1.0",
      sourceId: "bigfive-duo-site",
      sourceKind: "first_party_web",
      manifestEtag: '"etag-v1"',
      generatedAtIso: "2026-11-30T04:00:00Z",
      ttlMs: 60_000,
      capabilities: {
        supportsChangesCursor: true,
        supportsWebhookOrSsePush: false,
        supportsRangeBlobFetch: true,
      },
      rbac: {
        delegatorSub: "owner:M",
        compartment: "life_steward",
        grantedScopes: ["read_manifest", "read_changes", "write_derived"],
        writeBack: "derived_columns_only",
        requiresThirdPartyPiiScrub: false,
      },
      collections: [
        {
          collectionId: "diaries",
          title: "Diaries",
          modalities: ["markdown"],
          syncMode: "incremental_watermark",
          highWatermark: "2026-11-30T03:00:00Z",
          approxUnreadCount: 7,
          supportsTombstones: true,
          estimatedAvgTokens: 220,
        },
      ],
    };
    svc.envSources.upsertManifest(manifest);
    svc.goalScheduler.upsertGoal({
      goalId: "goal-duo-1",
      title: "Duo Diaries Backfill",
      compartment: "life_steward",
      sourceId: "bigfive-duo-site",
      state: "ACTIVE",
      processedItems: 30,
      totalEstimatedItems: 60,
    });
    svc.goalScheduler.upsertGoal({
      goalId: "goal-git-2",
      title: "Sugent Repo Index",
      compartment: "domain_work",
      sourceId: "git:sugent",
      state: "CONVERGED",
      processedItems: 40,
      totalEstimatedItems: 40,
    });

    const ownerWb = svc.getWorkbench("owner_private");
    expect(ownerWb.p10Exploration).toBeDefined();
    expect(ownerWb.p10Exploration!.capabilityPublicKeyFingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(ownerWb.p10Exploration!.connectedSources).toBe(1);
    expect(ownerWb.p10Exploration!.totalUnreadDelta).toBe(7);
    expect(ownerWb.p10Exploration!.activeGoals).toBe(1);
    expect(ownerWb.p10Exploration!.convergedGoals).toBe(1);
    expect(ownerWb.p10Exploration!.goals.find((g) => g.goalId === "goal-duo-1")?.progressPct).toBe(50);
    expect(JSON.stringify(ownerWb.p10Exploration)).not.toContain("PRIVATE KEY");

    // Non-owner callers MUST NOT receive p10Exploration
    expect(svc.getWorkbench("cowork_shared").p10Exploration).toBeUndefined();
    expect(svc.getWorkbench("work_project").p10Exploration).toBeUndefined();

    // DSH steward fleet op: exploration_status (read-only allowed, group blocked)
    const fleetRes = await svc.executeDshStewardFleetOp({
      op: "exploration_status",
      isObserveRule: true,
    });
    expect(fleetRes.ok).toBe(true);
    expect((fleetRes.exploration as { connectedSources: number }).connectedSources).toBe(1);

    const groupBlocked = await svc.executeDshStewardFleetOp({
      op: "exploration_status",
      isGroup: true,
    });
    expect(groupBlocked.ok).toBe(false);
  });

  it("5. server /duo/* accepts Ed25519 Sealed Capability (life_steward), rejects dev_ops/public_egress, preserves legacy bridge token fallback, and guards /p10/status", async () => {
    const duoToken = "duo-p103-legacy-bridge-token-0001";
    const { app, adminUiToken } = await createP10TestApp({ duoBridgeToken: duoToken });
    const issuer = app.stewardService.capabilityIssuer;

    const lifeHandle = issuer.issue({
      sub: "owner:M",
      act: { sub: "sugent:duo-worker" },
      aud: "https://duo.local",
      compartment: "life_steward",
      allowedOps: ["read_manifest", "read_changes", "write_derived"],
      collections: ["diaries"],
      maxSecrecy: "owner_private",
      ttlSec: 300,
    });
    const lifeSealed = issuer.seal(lifeHandle).token;

    // 5a. X-Sugent-Capability header with life_steward succeeds & records capability_ed25519
    const capRes = await app.web!.inject("/amb/api/steward/duo/vault?spaceId=andy-gillna", {
      method: "GET",
      headers: { "x-amb-token": "", "x-sugent-capability": lifeSealed },
    });
    expect(capRes.status).toBe(200);
    expect(app.stewardService.duoCrystallizer.getBridgeDiagnostics().lastAuthMode).toBe("capability_ed25519");
    expect(app.stewardService.duoCrystallizer.getBridgeDiagnostics().capabilityAcceptedCount).toBe(1);

    // 5b. Authorization: Bearer sgcap_v1... also succeeds
    const bearerCapRes = await app.web!.inject("/amb/api/steward/duo/vault?spaceId=andy-gillna", {
      method: "GET",
      headers: { "x-amb-token": "", authorization: `Bearer ${lifeSealed}` },
    });
    expect(bearerCapRes.status).toBe(200);

    // 5c. dev_ops & public_egress sealed tokens MUST be rejected (403)
    const devOpsSealed = issuer.seal(
      issuer.issue({
        sub: "owner:M",
        act: { sub: "sugent:devops" },
        aud: "https://duo.local",
        compartment: "dev_ops",
        allowedOps: ["query_diagnostics"],
        collections: ["logs"],
        maxSecrecy: "domain_scoped",
        ttlSec: 300,
      }),
    ).token;
    const devOpsRes = await app.web!.inject("/amb/api/steward/duo/vault", {
      method: "GET",
      headers: { "x-amb-token": "", "x-sugent-capability": devOpsSealed },
    });
    expect(devOpsRes.status).toBe(403);

    const publicSealed = issuer.seal(
      issuer.issue({
        sub: "owner:M",
        act: { sub: "sugent:public" },
        aud: "https://duo.local",
        compartment: "public_egress",
        allowedOps: ["read_manifest"],
        collections: ["public"],
        maxSecrecy: "public",
        ttlSec: 300,
      }),
    ).token;
    const pubRes = await app.web!.inject("/amb/api/steward/duo/vault", {
      method: "GET",
      headers: { "x-amb-token": "", "x-sugent-capability": publicSealed },
    });
    expect(pubRes.status).toBe(403);

    // 5d. Unsealed capability token rejected (401)
    const unsealedRes = await app.web!.inject("/amb/api/steward/duo/vault", {
      method: "GET",
      headers: { "x-amb-token": "", "x-sugent-capability": lifeHandle.serializeUnsealed() },
    });
    expect(unsealedRes.status).toBe(401);

    // 5e. Legacy X-Sugent-Duo-Token fallback preserved & records bridge_token
    const legacyRes = await app.web!.inject("/amb/api/steward/duo/vault?spaceId=andy-gillna", {
      method: "GET",
      headers: { "x-amb-token": "", "x-sugent-duo-token": duoToken },
    });
    expect(legacyRes.status).toBe(200);
    const diagAfterLegacy = app.stewardService.duoCrystallizer.getBridgeDiagnostics();
    expect(diagAfterLegacy.lastAuthMode).toBe("bridge_token");
    expect(diagAfterLegacy.bridgeTokenAcceptedCount).toBe(1);
    expect(JSON.stringify(diagAfterLegacy)).not.toContain(duoToken);
    expect(JSON.stringify(diagAfterLegacy)).not.toContain(lifeSealed);

    // 5f. GET /amb/api/steward/p10/status strictly requires owner UI token (blocks duo/capability tokens)
    const p10CapBlocked = await app.web!.inject("/amb/api/steward/p10/status", {
      method: "GET",
      headers: { "x-amb-token": "", "x-sugent-capability": lifeSealed },
    });
    expect(p10CapBlocked.status).toBe(401);

    const p10OwnerRes = await app.web!.inject("/amb/api/steward/p10/status", {
      method: "GET",
      headers: { "x-amb-token": adminUiToken },
    });
    expect(p10OwnerRes.status).toBe(200);
    const p10Body = JSON.parse(p10OwnerRes.text);
    expect(p10Body.capabilityPublicKeyFingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(p10Body.connectedSources).toBe(0);
    expect(p10OwnerRes.text).not.toContain("PRIVATE KEY");
  });

  it("6. renders read-only P10 exploration progress telemetry in jarvis-workbench.js with zero config toggles and passes symmetric i18n checks", async () => {
    const repoRoot = path.resolve(import.meta.dirname, "..");
    const workbenchSrc = fs.readFileSync(
      path.join(repoRoot, "ui/components/jarvis-workbench.js"),
      "utf8",
    );
    expect(workbenchSrc).toContain('data-section="p10-exploration"');
    expect(workbenchSrc).toContain("wb?.p10Exploration");
    expect(workbenchSrc).toContain('role="progressbar"');
    expect(workbenchSrc).toContain("steward.hub.p10Title");
    expect(workbenchSrc).toContain("steward.hub.p10GoalProgress");

    // Extract P10 telemetry block and verify Founder Decision 4: strictly read-only, zero switches/buttons/inputs
    const p10Start = workbenchSrc.indexOf('data-section="p10-exploration"');
    const p10End = workbenchSrc.indexOf('<div class="sg-footer-meta">', p10Start);
    expect(p10Start).toBeGreaterThan(0);
    expect(p10End).toBeGreaterThan(p10Start);
    const p10Block = workbenchSrc.slice(p10Start, p10End);
    expect(p10Block).not.toMatch(/<button\b|<input\b|<select\b|<Switch\b/);

    // Verify i18n symmetry & zero missing keys / zero CJK literals in jarvis-workbench.js
    // @ts-expect-error untyped ESM script
    const i18nMod = await import("../scripts/i18n-check.mjs");
    const dicts = await i18nMod.loadDicts();
    expect(i18nMod.checkDicts(dicts)).toEqual([]);
    expect(i18nMod.missingKeys(dicts, ["ui/components/jarvis-workbench.js"])).toEqual([]);
    expect(i18nMod.cjkLines("ui/components/jarvis-workbench.js")).toEqual([]);
  });
});
