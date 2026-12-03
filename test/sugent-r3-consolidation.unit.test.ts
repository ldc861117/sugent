import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalBudgetLedger } from "../src/sugent/local-budget.js";
import { resolveUnifiedCausalLedgerDir } from "../src/sugent/causal-ledger.js";
import { UnifiedPulseScheduler } from "../src/sugent/host/unified-pulse-scheduler.js";
import { SugentStewardHostService } from "../src/sugent/steward-host-service.js";

const tempDirs: string[] = [];

function mkTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore cleanup errors */
    }
  }
});

describe("Wave R3: host modularization, UnifiedPulseScheduler, and direct atlas.db storage", () => {
  it("keeps steward-host-service.ts and every src/sugent/host/*.ts module under 1,500 lines", () => {
    const root = process.cwd();
    const hostPath = path.join(root, "src", "sugent", "steward-host-service.ts");
    const hostLines = fs.readFileSync(hostPath, "utf8").split("\n").length;
    expect(hostLines).toBeLessThan(1500);

    const hostDir = path.join(root, "src", "sugent", "host");
    const files = fs.readdirSync(hostDir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const file of files) {
      const loc = fs.readFileSync(path.join(hostDir, file), "utf8").split("\n").length;
      expect(loc, `${file} (${loc} lines) must stay < 1,500`).toBeLessThan(1500);
    }
  });

  it("runs without legacy knowledgeGraph and persists host KV + trust KG edges directly in atlas.db with zero sidecar JSONs", () => {
    const dataDir = mkTmpDir("sugent-r3-atlas-");
    const homeDir = mkTmpDir("sugent-r3-home-");
    const budgets = new LocalBudgetLedger(dataDir);
    const fixedIso = "2026-12-03T10:30:00.000Z";
    const host1 = new SugentStewardHostService({
      dataDir,
      homeDir,
      localBudgets: budgets,
      nowIso: () => fixedIso,
    });

    const rel = host1.mutateRelationship({
      name: "Alice",
      trustTier: "L2_suspend_approval",
      verifiedObservations: 3,
      ownerConfirmed: true,
    });
    expect(rel.ok).toBe(true);
    const trust = host1.mutateTrust({
      id: rel.relationship!.id,
      action: "promote_l3",
      ownerConfirmed: true,
    });
    expect(trust.ok).toBe(true);

    host1.setQuietHours(true);
    host1.markSessionViewed({ conversationId: "conv-r3" });
    host1.setRemoteOpsSnapshot({
      fetchedAtIso: fixedIso,
      projects: [{ projectKey: "repo:ldc/sugent", displayName: "sugent", status: "running", executiveSummary: { goalText: "R3 active" } }],
      pendingInbox: [],
    });
    host1.syncOpsHumanCommitments([
      { id: "todo:r3:1", title: "Review Wave R3 architecture", stage: "todo", projectName: "sugent", updatedAt: fixedIso },
    ]);
    host1.runScheduledPulse({ nowMs: Date.parse(fixedIso) });

    const wb1 = host1.getWorkbench("owner_private");
    expect(wb1.trustKgStats.activeTierEdges).toBeGreaterThanOrEqual(1);
    expect(wb1.trustKgStats.supersededTierEdges).toBeGreaterThanOrEqual(1);
    expect(wb1.quietHoursActive).toBe(true);

    const stewardDir = resolveUnifiedCausalLedgerDir(dataDir);
    for (const forbidden of [
      "cadence-budget.json",
      "viewed-sessions.json",
      "steward-prefs.json",
      "pulse-state.json",
      "ops-human-commitments-meta.json",
      "ops-remote-snapshot.json",
      "ledger.json",
    ]) {
      expect(fs.existsSync(path.join(stewardDir, forbidden)), `${forbidden} should not be created`).toBe(false);
    }
    host1.dispose();

    const host2 = new SugentStewardHostService({
      dataDir,
      homeDir,
      localBudgets: new LocalBudgetLedger(dataDir),
      nowIso: () => fixedIso,
    });
    const wb2 = host2.getWorkbench("owner_private");
    expect(wb2.quietHoursActive).toBe(true);
    expect(wb2.trustKgStats.activeTierEdges).toBeGreaterThanOrEqual(1);
    expect(wb2.trustKgStats.supersededTierEdges).toBeGreaterThanOrEqual(1);
    expect(wb2.opsFleet?.projects.some((p) => p.projectKey === "repo:ldc/sugent")).toBe(true);
    expect(wb2.ledger.commitments.some((c) => c.id === "todo:r3:1")).toBe(true);
    host2.dispose();
  });

  it("falls back to legacy steward-prefs.json once on fresh atlas.db when no KV record exists", () => {
    const dataDir = mkTmpDir("sugent-r3-legacy-");
    const homeDir = mkTmpDir("sugent-r3-legacy-home-");
    const stewardDir = resolveUnifiedCausalLedgerDir(dataDir);
    fs.mkdirSync(stewardDir, { recursive: true });
    fs.writeFileSync(path.join(stewardDir, "steward-prefs.json"), JSON.stringify({ quietHoursActive: true }), "utf8");

    const host = new SugentStewardHostService({
      dataDir,
      homeDir,
      localBudgets: new LocalBudgetLedger(dataDir),
      nowIso: () => "2026-12-03T10:30:00.000Z",
    });
    expect(host.getWorkbench("owner_private").quietHoursActive).toBe(true);
    host.dispose();
  });

  it("enforces single-flight ticks and dynamic early wakeups in UnifiedPulseScheduler", async () => {
    vi.useFakeTimers();
    let activeCount = 0;
    let maxConcurrent = 0;
    const reasons: string[] = [];
    let releaseFirstTick!: () => void;
    let wakeupAtMs: number | undefined;
    let firstTick = true;

    const scheduler = new UnifiedPulseScheduler({
      intervalMs: 60_000,
      startupDelayMs: 1_000,
      minWakeupDelayMs: 100,
      nextWakeupAtMs: () => wakeupAtMs,
      runTick: async (reason) => {
        activeCount += 1;
        maxConcurrent = Math.max(maxConcurrent, activeCount);
        reasons.push(reason);
        if (firstTick) {
          firstTick = false;
          await new Promise<void>((resolve) => {
            releaseFirstTick = resolve;
          });
        } else if (reason === "wakeup") {
          wakeupAtMs = undefined;
        }
        activeCount -= 1;
      },
    });

    scheduler.start();
    expect(scheduler.isActive()).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(scheduler.isBusy()).toBe(true);
    expect(reasons).toEqual(["startup"]);

    wakeupAtMs = Date.now() + 200;
    scheduler.notifyWakeupChanged();
    await vi.advanceTimersByTimeAsync(500);
    expect(maxConcurrent).toBe(1);
    expect(reasons).toEqual(["startup"]);

    releaseFirstTick();
    await vi.advanceTimersByTimeAsync(0);
    expect(scheduler.isBusy()).toBe(false);

    await vi.advanceTimersByTimeAsync(250);
    expect(reasons).toEqual(["startup", "wakeup"]);
    expect(maxConcurrent).toBe(1);

    wakeupAtMs = undefined;
    scheduler.stop();
    expect(scheduler.isActive()).toBe(false);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(reasons).toEqual(["startup", "wakeup"]);
  });
});