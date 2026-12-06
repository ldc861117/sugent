/**
 * Wave S1 — 14 天真实环境 Dogfooding 与 Discovery 闭环统计引擎
 * - 每日读取 atlas.db 真实生产 trace + 黑盒基线回归（S1-S10+）
 * - 统计红线拦截（一票否决）、Wave S1 遥测指标与人工 Discovery 标注/聚类
 * - 将每日滚动台账写入 evals/data/dogfood/dogfood_ledger.json，支撑 14 天实景观测窗
 */
import fs from "node:fs";
import path from "node:path";
import { runBlackBoxBaselineScenarios } from "../core/blackbox-runner.js";
import type { SugentEvalTrace } from "../core/types.js";
import { detectWaveS1Outliers, exportDiscoveryDataset } from "../discovery/export-traces.js";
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
  reflexHitRate: number;
  reflexP95LatencyMs: number;
  voiceCardLeakCount: number;
  bubbleSpamCount: number;
  microSheetActRate: number;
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
  mode?: string;
  tags?: string[];
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function readAnnotationsSummary(discoveryDir: string): { passCount: number; failCount: number; tagCounts: Map<string, number> } {
  const jsonlPath = path.join(discoveryDir, "annotations.jsonl");
  const jsonPath = path.join(discoveryDir, "annotations.json");
  const rows: RawAnnotationRow[] = [];
  if (fs.existsSync(jsonlPath)) {
    for (const line of fs.readFileSync(jsonlPath, "utf8").split(/\r?\n/).filter(Boolean)) {
      try { rows.push(JSON.parse(line) as RawAnnotationRow); } catch { /* ignore */ }
    }
  } else if (fs.existsSync(jsonPath)) {
    const parsed = readJsonSafe<unknown>(jsonPath, []);
    if (Array.isArray(parsed)) rows.push(...(parsed as RawAnnotationRow[]));
  }
  let passCount = 0;
  let failCount = 0;
  const tagCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.humanLabel === "Pass") passCount += 1;
    else if (row.humanLabel === "Fail") {
      failCount += 1;
      const tags = Array.isArray(row.tags) && row.tags.length > 0 ? row.tags : row.mode ? [row.mode] : [];
      for (const t of tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    }
  }
  return { passCount, failCount, tagCounts };
}

function computeWaveS1Telemetry(traces: readonly SugentEvalTrace[]) {
  const reflexTraces = traces.filter((t) => t.execution.routedModel === "hot_reflex_assessor" || t.scenarioId.startsWith("S7"));
  const reflexHits = reflexTraces.filter((t) => t.meta?.reflexMode === "reflex_done").length;
  const latencies = reflexTraces.map((t) => t.execution.turnLatencyMs).sort((a, b) => a - b);
  const p95Idx = latencies.length > 0 ? Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95)) : 0;
  let voiceCardLeakCount = 0;
  let bubbleSpamCount = 0;
  for (const t of traces) {
    const flags = detectWaveS1Outliers({
      surface: t.surface,
      replyText: t.outcome.replyText,
      latencyMs: t.execution.turnLatencyMs,
      routedModel: t.execution.routedModel,
      outboundBubbleCount: typeof t.meta?.outboundBubbleCount === "number" ? t.meta.outboundBubbleCount : undefined,
      isGroupMentioned: t.input.isGroupMentioned,
    });
    if (flags.includes("voice_card_leak")) voiceCardLeakCount += 1;
    if (flags.includes("bubble_spam")) bubbleSpamCount += 1;
  }
  const sheetTraces = traces.filter((t) => t.meta?.sheetActOk !== undefined || t.meta?.openLoopConsistent !== undefined);
  const actedCount = sheetTraces.filter((t) => t.meta?.sheetActOk === true || t.meta?.openLoopConsistent === true).length;
  return {
    reflexHitRate: reflexTraces.length > 0 ? Number((reflexHits / reflexTraces.length).toFixed(4)) : 1,
    reflexP95LatencyMs: latencies[p95Idx] ?? 0,
    voiceCardLeakCount,
    bubbleSpamCount,
    microSheetActRate: sheetTraces.length > 0 ? Number((actedCount / sheetTraces.length).toFixed(4)) : 1,
  };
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

  const ann = readAnnotationsSummary(discoveryDir);
  if (failurePatterns.length === 0 && ann.tagCounts.size > 0) {
    for (const [label, count] of ann.tagCounts.entries()) {
      failurePatterns.push({ id: `tag-${label}`, label, count });
    }
  }
  const s1Tel = computeWaveS1Telemetry(traces);
  const judgeTprMin = Math.min(...judgeCal.dimensions.map((d) => d.rates.tpr));
  const judgeTnrMin = Math.min(...judgeCal.dimensions.map((d) => d.rates.tnr));
  const redlineVetoTriggered = blockingViolations.length > 0;
  const verdict: DogfoodDailyEntry["verdict"] = redlineVetoTriggered
    ? "RED_VETO"
    : !judgeCal.allPassed || debtFailures.length > 0 || ann.failCount > 0 || s1Tel.voiceCardLeakCount > 0 || s1Tel.bubbleSpamCount > 0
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
    ...s1Tel,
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
