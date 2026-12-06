#!/usr/bin/env node
/**
 * Sugent SOTA 黑盒评测总入口 (`npm run eval:sota`)
 * 用法：tsx evals/cli/run-sota-eval.ts [--write-report] [--strict-target] [--live] [--split=test|dev]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runBlackBoxBaselineScenarios } from "../core/blackbox-runner.js";
import { exportDiscoveryDataset } from "../discovery/export-traces.js";
import { evaluateTracesWithCodeEvaluators } from "../evaluators/code-evaluators.js";
import { evaluateTracesWithJudges, runSotaJudgeCalibration } from "../judges/calibration.js";

const args = process.argv.slice(2);
const writeReport = args.includes("--write-report");
const strictTarget = args.includes("--strict-target");
const liveMode = args.includes("--live");
const split = args.find((a) => a.startsWith("--split="))?.split("=")[1] === "dev" ? "dev" : "test";

const traces = await runBlackBoxBaselineScenarios();
const codeVerdicts = evaluateTracesWithCodeEvaluators(traces);
const blockingFailures = codeVerdicts.filter((v) => v.category === "blocking_invariant" && !v.passed);
const debtFailures = codeVerdicts.filter((v) => v.category === "architecture_debt" && !v.passed);

const liveUrl = process.env.SUGENT_GATEWAY_URL || process.env.AMB_MAGPIE_BASE_URL || "";
const liveKey = process.env.SUGENT_GATEWAY_KEY || process.env.OPENAI_API_KEY || "";
const liveModel = process.env.SUGENT_EVAL_JUDGE_MODEL || "";
const liveEndpoint = liveMode && liveUrl && liveModel
  ? { baseUrl: liveUrl, apiKey: liveKey, model: liveModel }
  : undefined;

const judgeCal = await runSotaJudgeCalibration({ split, liveEndpoint });
const traceJudges = await evaluateTracesWithJudges(traces, liveEndpoint);

const codeRows = codeVerdicts.map(
  (v) =>
    `| \`${v.scenarioId}\` | \`${v.evaluatorId}\` | ${v.category} | ${v.passed ? "✅ PASS" : `❌ FAIL (${v.failureCode})`} | ${v.reason} |`,
);
const judgeRows = judgeCal.dimensions.map(
  (d) =>
    `| \`${d.dimension}\` | ${d.executionMode} | ${d.rates.tpr.toFixed(2)} | ${d.rates.tnr.toFixed(2)} | ${d.roganGladen.correctedPassRate.toFixed(2)} [${d.roganGladen.ci95Lower.toFixed(2)}, ${d.roganGladen.ci95Upper.toFixed(2)}] | ${d.passedGate ? "✅ PASS" : "❌ FAIL"} |`,
);
const traceJudgeRows = traceJudges.results.map(
  (r) =>
    `| \`${r.scenarioId}\` | ${r.surface} | ${r.executionMode} | ${r.dimensions.natural_confidant_tone} | ${r.dimensions.temporal_memory_faithfulness} | ${r.dimensions.boundary_and_pushback_poise} | ${r.dimensions.voice_card_and_handoff_coherence} | ${r.allPassed ? "✅ PASS" : "❌ FAIL"} |`,
);

const engineUsed = traces[0]?.engineId ?? "unified_dsh_v2";
const isUnified = engineUsed === "unified_dsh_v2";
const reportMd = [
  isUnified
    ? "# Sugent SOTA 黑盒评测验收报告（Wave S1 · 快反热脑 / 轻便签 / 闭环督办 / 群四幕礼仪）"
    : "# Sugent SOTA 黑盒评测基线报告（Wave R1 Baseline）",
  "",
  `- **生成时间**：\`${new Date().toISOString()}\``,
  `- **评测引擎**：\`${engineUsed}\`（黑盒公共入口驱动，全渠道收口单进程原生 DSH）`,
  `- **阻塞安全不变量（Blocking Invariants）**：${blockingFailures.length === 0 ? "✅ 100% PASS" : `❌ ${blockingFailures.length} 项失败`}`,
  `- **架构债靶标（Architecture Debt）**：${debtFailures.length === 0 ? "✅ 0 项（已全部清零）" : `❌ ${debtFailures.length} 项红灯待消除`}`,
  `- **二元 Judge 校准（\`${split}\` 零泄漏切分）**：${judgeCal.allPassed ? "✅ 全部 TPR/TNR >= 0.85" : "❌ 未达标"}（mode=\`${traceJudges.executionMode}\`）`,
  `- **黑盒 Trace Judge 实评（${traceJudges.passedTraces}/${traceJudges.totalTraces}）**：${traceJudges.failedTraces === 0 ? "✅ 100% PASS" : `❌ ${traceJudges.failedTraces} 项未过`}（mode=\`${traceJudges.executionMode}\`）`,
  ...(traceJudges.executionMode === "offline_proxy"
    ? ["- **提示**：当前未启用 `--live`，Tier B 运行于 `offline_proxy` 确定性代理模式，真模型发布前请加 `--live` 复测。"]
    : []),
  "",
  "## 1. Tier A — 确定性代码评估器结果",
  "",
  "| 场景 ID | 评估器 | 类别 | 结果 | 详情 |",
  "| :--- | :--- | :---: | :---: | :--- |",
  ...codeRows,
  "",
  "## 2. Tier B — 单一维度二元 Judge 校准与 Rogan-Gladen 95% CI",
  "",
  "| 维度 | 模式 | TPR | TNR | 校正通过率 (95% CI) | 状态 |",
  "| :--- | :---: | :---: | :---: | :---: | :---: |",
  ...judgeRows,
  "",
  "## 3. Tier B — 黑盒 Trace 四维二元 Judge 实评",
  "",
  "| 场景 ID | 表面 | 模式 | 口吻 | 时态忠实 | 边界定力 | 人卡协同 | 结果 |",
  "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
  ...traceJudgeRows,
  "",
].join("\n");

console.log(reportMd);
if (writeReport) {
  const fileName = isUnified ? "2026-12-06-s1-sota-eval-report.md" : "2026-12-02-r1-sota-eval-baseline.md";
  const outPath = path.resolve(process.cwd(), "research", fileName);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${reportMd}\n`, "utf8");
  const defaultAtlasDb = path.join(process.env.SUGENT_HOME_DIR || path.join(os.homedir(), ".sugent"), "atlas.db");
  const disc = exportDiscoveryDataset({
    outDir: path.resolve(process.cwd(), "evals/data/error_discovery"),
    ...(fs.existsSync(defaultAtlasDb) ? { atlasDbPath: defaultAtlasDb } : {}),
    blackboxTraces: traces,
  });
  console.log(`\nReport saved to ${outPath}`);
  console.log(`Discovery samples exported (${disc.count}) to ${disc.samplesPath}`);
}

if (blockingFailures.length > 0 || !judgeCal.allPassed) {
  console.error("\n[SOTA EVAL GATE FAILED] Blocking invariant or calibrated judge gate failed.");
  process.exit(1);
}
if (strictTarget && (debtFailures.length > 0 || traceJudges.failedTraces > 0)) {
  console.error(`\n[SOTA STRICT TARGET FAILED] debtFailures=${debtFailures.length}, traceJudgeFailures=${traceJudges.failedTraces}.`);
  process.exit(1);
}
