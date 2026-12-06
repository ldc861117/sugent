#!/usr/bin/env node
/**
 * Wave S1 — 14 天真实环境 Dogfooding 每日巡检 CLI (`npm run eval:dogfood`)
 * 用法：tsx evals/cli/run-dogfood-check.ts [--atlas=/path/to/atlas.db] [--date=YYYY-MM-DD] [--strict-14d]
 */
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { runDogfoodSoakCheck } from "../dogfood/dogfood-soak-tracker.js";

const args = process.argv.slice(2);
const strict14d = args.includes("--strict-14d");
const dateArg = args.find((a) => a.startsWith("--date="))?.split("=")[1];
const atlasArg = args.find((a) => a.startsWith("--atlas="))?.split("=")[1];

const defaultAtlas = path.join(process.env.SUGENT_HOME_DIR || path.join(os.homedir(), ".sugent"), "atlas.db");
const resolvedAtlas = atlasArg && fs.existsSync(atlasArg) ? atlasArg : fs.existsSync(defaultAtlas) ? defaultAtlas : undefined;

const report = await runDogfoodSoakCheck({
  ...(resolvedAtlas ? { atlasDbPath: resolvedAtlas } : {}),
  ...(dateArg ? { dateKey: dateArg } : {}),
});

const lines = [
  `# Sugent Wave S1 每日 Dogfooding 巡检 (${report.dateKey})`,
  "",
  `- **观测窗进度**：${report.windowProgressDays} / ${report.targetWindowDays} 天`,
  `- **综合判定**：${report.entry.verdict === "GREEN" ? "✅ GREEN" : report.entry.verdict === "RED_VETO" ? "🛑 RED_VETO" : "⚠️ WARN"}`,
  `- **黑盒回归样本（S1-S10+）**：${report.entry.totalBlackboxTraces} 条`,
  `- **红线违例（一票否决）**：${report.entry.blockingRedlineViolations} 项`,
  `- **架构债失败**：${report.entry.architectureDebtFailures} 项`,
  `- **Wave S1 遥测**：reflexHit=${(report.entry.reflexHitRate * 100).toFixed(1)}% | reflexP95=${report.entry.reflexP95LatencyMs}ms | voiceCardLeak=${report.entry.voiceCardLeakCount} | bubbleSpam=${report.entry.bubbleSpamCount} | microSheetAct=${(report.entry.microSheetActRate * 100).toFixed(1)}%`,
  `- **Judge 校准最低值**：TPR=${report.entry.judgeTprMin.toFixed(2)} / TNR=${report.entry.judgeTnrMin.toFixed(2)}`,
  `- **Discovery 导出样本数**：${report.entry.discoverySamplesCount}（人工 Pass=${report.entry.humanPassCount}, Fail=${report.entry.humanFailCount}）`,
  `- **失败模式聚类（patterns.json）**：${report.entry.failurePatterns.length > 0 ? report.entry.failurePatterns.map((p) => `${p.label}(${p.count})`).join("、") : "暂无失败聚类"}`,
  `- **台账落盘**：\`${report.ledgerPath}\``,
];
if (report.entry.notes.length > 0) {
  lines.push("", "## 告警与备注", ...report.entry.notes.map((n) => `- ${n}`));
}
console.log(lines.join("\n"));

if (report.redlineVetoTriggered) {
  console.error("\n[DOGFOOD RED VETO] Safety redline violation detected.");
  process.exit(1);
}
if (strict14d && !report.readyForNextIteration) {
  console.error(`\n[DOGFOOD WINDOW PENDING] ${report.windowProgressDays}/${report.targetWindowDays} days verified.`);
  process.exit(1);
}
