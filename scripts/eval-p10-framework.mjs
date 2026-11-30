#!/usr/bin/env node
/**
 * Wave P10.4 — Five-Dimension Framework-Level Honest Evaluation CLI (`eval:p10`)
 *
 * Usage:
 *   npm run build && node scripts/eval-p10-framework.mjs [--json]
 */
import {
  formatP10EvalMarkdownReport,
  runP10FrameworkEvalSuite,
} from "../dist/src/sugent/p10-framework-eval.js";

const emitJson = process.argv.includes("--json");

const result = await runP10FrameworkEvalSuite({
  bootstrapSamples: 4000,
});

if (emitJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(formatP10EvalMarkdownReport(result));
}

if (!result.passed) {
  console.error(
    "\n[P10 EVAL GATE FAILED] One or more Wave P10 five-dimension release-blocking gates failed.",
  );
  process.exit(1);
}
