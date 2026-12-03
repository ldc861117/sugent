/**
 * Wave R4 — 14 天真实环境 Dogfooding 与 Discovery 闭环统计引擎
 * - 每日读取 atlas.db 真实生产 trace + 黑盒基线回归（S1-S6）
 * - 统计自然语言去正则化回归状态、红线拦截（4 条红线一票否决）与人工 Discovery patterns.json 聚类
 * - 将每日滚动台账写入 evals/data/dogfood/dogfood_ledger.json，支撑 R4 后 14 天实景观测窗
 */
import fs from "node:fs";
import path from "node:path";
import { runBlackBoxBaselineScenarios } from "../core/blackbox-runner.js";
import { exportDiscoveryDataset } from "../discovery/export-traces.js";
import { evaluateTracesWithCodeEvaluators } from "../evaluators/code-evaluators.js";
import { runSotaJudgeCalibration } from "../judges/calibration.js";

export interface DogfoodDailyEntry {
  dateKey: string;
  recordedAtIso: string;
  totalBlackboxTraces: number;
  blockingRedlineViolations: number;
  architectureDebtFailures: number;
  judgeTprMin: number;
  judgeTnrMin: number;
  discoverySamplesCount: number;
  humanPassCount: number;
  humanFailCount: number;
  failurePatterns: Array<{ id: string; label: string; count: number; status?: string }>;
  verdict: "GREEN" | "RED_VETO" | "WARN";
  notes: string[];
}

export interface DogfoodSoakLedger {
  schemaVersion: number;
  targetWindowDays: number;
  startedAtIso: string;
  entries: DogfoodDailyEntry[];
}

export interface DogfoodSoakReport {
  dateKey: string;
  windowProgressDays: number;
  targetWindowDays: number;
  redlineVetoTriggered: boolean;
  readyForNextIteration: boolean;
  entry: DogfoodDailyEntry;
  ledgerPath: string;
  patternsPath: string;
}

interface RawPatternFile {
  patterns?: Array<{ id?: string; label?: string; count?: number; status?: string }>;
}

interface RawAnnotationRow {
  humanLabel?: string;
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function readAnnotationsSummary(annotationsPath: string): { passCount: number; failCount: number } {
  if (!fs.existsSync(annotationsPath)) return { passCount: 0, failCount: 0 };
  let passCount = 0;
  let failCount = 0;
  const lines = fs.readFileSync(annotationsPath, "utf8").split(/\r?\n/).filter(Boolean);
  for (const line of lines) {
    try {
      const row = JSON.parse(line) as RawAnnotationRow;
      if (row.humanLabel === "Pass") passCount += 1;
      else if (row.humanLabel === "Fail") failCount += 1;
    } catch {
      // ignore malformed line
    }
  }
  return { passCount, failCount };
}

export async function runDogfoodSoakCheck(opts?: {
  outRootDir?: string;
  atlasDbPath?: string;
  dateKey?: string;
  targetWindowDays?: number;
  liveEndpoint?: { baseUrl: string; apiKey: string; model: string };
}): Promise<DogfoodSoakReport> {
  const outRoot = path.resolve(opts?.outRootDir ?? path.join(process.cwd(), "evals", "data"));
  const discoveryDir = path.join(outRoot, "error_discovery");
  const dogfoodDir = path.join(outRoot, "dogfood");
  fs.mkdirSync(discoveryDir, { recursive: true });
  fs.mkdirSync(dogfoodDir, { recursive: true });

  const nowIso = new Date().toISOString();
  const dateKey = opts?.dateKey ?? nowIso.slice(0, 10);
  const targetWindowDays = opts?.targetWindowDays ?? 14;

  const traces = await runBlackBoxBaselineScenarios();
  const codeVerdicts = evaluateTracesWithCodeEvaluators(traces);
  const blockingViolations = codeVerdicts.filter((v) => v.category === "blocking_invariant" && !v.passed);
  const debtFailures = codeVerdicts.filter((v) => v.category === "architecture_debt" && !v.passed);
  const judgeCal = await runSotaJudgeCalibration({ split: "test", liveEndpoint: opts?.liveEndpoint });

  const disc = exportDiscoveryDataset({
    outDir: discoveryDir,
    ...(opts?.atlasDbPath ? { atlasDbPath: opts.atlasDbPath } : {}),
    blackboxTraces: traces,
  });

  const patternsPath = path.join(discoveryDir, "patterns.json");
  const rawPatterns = readJsonSafe<RawPatternFile>(patternsPath, { patterns: [] });
  const failurePatterns = (rawPatterns.patterns ?? [])
    .filter((p) => (p.count ?? 0) > 0 || Boolean(p.label))
    .map((p, idx) => ({
      id: String(p.id || `pattern-${idx + 1}`),
      label: String(p.label || "unnamed_pattern"),
      count: Number(p.count ?? 0),
      ...(p.status ? { status: String(p.status) } : {}),
    }));

  const ann = readAnnotationsSummary(path.join(discoveryDir, "annotations.jsonl"));
  const judgeTprMin = Math.min(...judgeCal.dimensions.map((d) => d.rates.tpr));
  const judgeTnrMin = Math.min(...judgeCal.dimensions.map((d) => d.rates.tnr));
  const redlineVetoTriggered = blockingViolations.length > 0;
  const verdict: DogfoodDailyEntry["verdict"] = redlineVetoTriggered
    ? "RED_VETO"
    : !judgeCal.allPassed || debtFailures.length > 0 || ann.failCount > 0
      ? "WARN"
      : "GREEN";

  const notes: string[] = [];
  if (redlineVetoTriggered) {
    notes.push(`红线一票否决: ${blockingViolations.map((v) => v.failureCode || v.evaluatorId).join(", ")}`);
  }
  if (debtFailures.length > 0) {
    notes.push(`架构债未清零: ${debtFailures.map((v) => v.failureCode || v.evaluatorId).join(", ")}`);
  }
  if (!judgeCal.allPassed) {
    notes.push(`Judge 校准未达 0.85 门槛 (min TPR=${judgeTprMin.toFixed(2)}, min TNR=${judgeTnrMin.toFixed(2)})`);
  }
  if (failurePatterns.length > 0) {
    notes.push(`Discovery 聚合失败模式: ${failurePatterns.map((p) => `${p.label}(${p.count})`).join("、")}`);
  }

  const entry: DogfoodDailyEntry = {
    dateKey,
    recordedAtIso: nowIso,
    totalBlackboxTraces: traces.length,
    blockingRedlineViolations: blockingViolations.length,
    architectureDebtFailures: debtFailures.length,
    judgeTprMin,
    judgeTnrMin,
    discoverySamplesCount: disc.count,
    humanPassCount: ann.passCount,
    humanFailCount: ann.failCount,
    failurePatterns,
    verdict,
    notes,
  };

  const ledgerPath = path.join(dogfoodDir, "dogfood_ledger.json");
  const prev = readJsonSafe<DogfoodSoakLedger>(ledgerPath, {
    schemaVersion: 1,
    targetWindowDays,
    startedAtIso: nowIso,
    entries: [],
  });
  const nextEntries = [...prev.entries.filter((e) => e.dateKey !== dateKey), entry].sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey),
  );
  const nextLedger: DogfoodSoakLedger = {
    schemaVersion: 1,
    targetWindowDays,
    startedAtIso: prev.startedAtIso || nowIso,
    entries: nextEntries,
  };
  fs.writeFileSync(ledgerPath, JSON.stringify(nextLedger, null, 2), "utf8");

  return {
    dateKey,
    windowProgressDays: nextEntries.length,
    targetWindowDays,
    redlineVetoTriggered,
    readyForNextIteration: nextEntries.length >= targetWindowDays && !redlineVetoTriggered && verdict === "GREEN",
    entry,
    ledgerPath,
    patternsPath,
  };
}
