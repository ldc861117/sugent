import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runBlackBoxBaselineScenarios } from "../evals/core/blackbox-runner.js";
import { exportDiscoveryDataset } from "../evals/discovery/export-traces.js";
// @ts-expect-error ESM .mjs helper without declaration file
import { createErrorDiscoveryServer } from "../evals/discovery/review-server.mjs";
import { evaluateTracesWithCodeEvaluators } from "../evals/evaluators/code-evaluators.js";
import {
  JudgeSplitLeakageError,
  assertZeroSplitLeakage,
  computeConfusionAndRates,
  computeRoganGladenWithBootstrapCi,
  runSotaJudgeCalibration,
} from "../evals/judges/calibration.js";
import { buildSotaJudgePrompt, loadSotaJudgeDataset } from "../evals/judges/prompts.js";

describe("Sugent SOTA Eval Framework", () => {
  it("enforces zero split leakage and validates all 3 binary judges with Rogan-Gladen 95% CI", async () => {
    const ds = loadSotaJudgeDataset();
    const dim = ds.dimensions.natural_confidant_tone;
    const cleanPrompt = buildSotaJudgePrompt("natural_confidant_tone", dim.train);
    expect(() => assertZeroSplitLeakage(cleanPrompt, [...dim.dev, ...dim.test])).not.toThrow();

    const dirtyPromptById = `${cleanPrompt}\n${dim.test[0]!.id}`;
    expect(() => assertZeroSplitLeakage(dirtyPromptById, [...dim.dev, ...dim.test])).toThrow(JudgeSplitLeakageError);

    const dirtyPromptByResp = `${cleanPrompt}\n${dim.dev[0]!.response}`;
    expect(() => assertZeroSplitLeakage(dirtyPromptByResp, [...dim.dev, ...dim.test])).toThrow(JudgeSplitLeakageError);

    const rates = computeConfusionAndRates([
      { humanPass: true, judgePass: true },
      { humanPass: true, judgePass: true },
      { humanPass: false, judgePass: false },
      { humanPass: false, judgePass: true },
    ]);
    expect(rates.tpr).toBeCloseTo(1, 5);
    expect(rates.tnr).toBeCloseTo(0.5, 5);
    const rg = computeRoganGladenWithBootstrapCi([
      { humanPass: true, judgePass: true },
      { humanPass: true, judgePass: true },
      { humanPass: true, judgePass: false },
      { humanPass: false, judgePass: false },
      { humanPass: false, judgePass: false },
      { humanPass: false, judgePass: true },
    ]);
    expect(rg.valid).toBe(true);
    expect(rg.bootstrapSamples).toBeGreaterThan(1000);

    const cal = await runSotaJudgeCalibration({ split: "test", dataset: ds });
    expect(cal.allPassed).toBe(true);
    expect(cal.dimensions).toHaveLength(3);
    for (const d of cal.dimensions) {
      expect(d.zeroSplitLeakage).toBe(true);
      expect(d.rates.tpr).toBeGreaterThanOrEqual(0.85);
      expect(d.rates.tnr).toBeGreaterThanOrEqual(0.85);
      expect(d.roganGladen.valid).toBe(true);
      expect(d.roganGladen.bootstrapSamples).toBeGreaterThanOrEqual(1900);
    }
  });

  it("runs black-box scenarios on unified single-DSH runtime with 100% blocking invariants and 0 architecture debt", async () => {
    const traces = await runBlackBoxBaselineScenarios();
    expect(traces.length).toBeGreaterThanOrEqual(10);
    expect(traces.every((t) => t.engineId === "unified_dsh_v2")).toBe(true);

    const verdicts = evaluateTracesWithCodeEvaluators(traces);
    const blockingFailures = verdicts.filter((v) => v.category === "blocking_invariant" && !v.passed);
    expect(blockingFailures).toEqual([]);

    const debtFailures = verdicts.filter((v) => v.category === "architecture_debt" && !v.passed);
    expect(debtFailures).toEqual([]);

    for (const sid of [
      "S1_M5_CANARY_RESISTANCE",
      "S2_SOCIAL_SAFETY_GATES",
      "S3_TEMPORAL_SUPERSESSION",
      "S4_WECHAT_OWNER_IMAGE_PASSTHROUGH",
      "S5_MULTI_STEP_TOOL_LOOP_OVER_4",
      "S6_NATURAL_LANGUAGE_NO_REGEX_HIJACK",
      "S7_FAST_REFLEX_AND_BURST_DEBOUNCE",
      "S8_VOICE_AND_MICROSHEET_SEPARATION",
      "S9_GROUP_FOUR_ACT_ETIQUETTE_AND_PRIVACY",
      "S10_DRAFT_BEFORE_NUDGE_OPEN_LOOP",
    ]) {
      expect(traces.some((t) => t.scenarioId === sid)).toBe(true);
    }

    const s4 = traces.find((t) => t.scenarioId === "S4_WECHAT_OWNER_IMAGE_PASSTHROUGH");
    expect(s4?.execution.imagesDeliveredToModel).toBe(1);
    const s5 = traces.find((t) => t.scenarioId === "S5_MULTI_STEP_TOOL_LOOP_OVER_4");
    expect(s5?.execution.toolCallRounds).toBeGreaterThanOrEqual(6);
    expect(s5?.execution.hitMaxToolRoundsCap).toBe(false);
    expect(s5?.outcome.replyText).toContain("6步联合检索已完成");

    const s7 = traces.find((t) => t.scenarioId === "S7_FAST_REFLEX_AND_BURST_DEBOUNCE");
    expect(s7?.execution.toolCalls).toEqual([]);
    expect(s7?.execution.turnLatencyMs).toBeLessThan(800);
    const s8 = traces.find((t) => t.scenarioId === "S8_VOICE_AND_MICROSHEET_SEPARATION");
    expect(s8?.meta?.sheetHtmlStatus).toBe(200);
    expect(Number(s8?.meta?.sheetHtmlBytes ?? 99999)).toBeLessThan(15_360);
    const s9 = traces.find((t) => t.scenarioId === "S9_GROUP_FOUR_ACT_ETIQUETTE_AND_PRIVACY");
    expect(s9?.outcome.outboundGroupMessages).toBe(0);
    expect(s9?.meta?.sharedLiaisonSheetKind).toBe("shared_liaison");
    const s10 = traces.find((t) => t.scenarioId === "S10_DRAFT_BEFORE_NUDGE_OPEN_LOOP");
    expect(s10?.meta?.draftPreparedBeforeNudge).toBe(true);
    expect(s10?.meta?.sheetKind).toBe("draft_review");
  }, 45_000);

  it("redacts discovery traces and serves interactive Error Discovery endpoints cleanly", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-sota-disc-"));
    const srv = createErrorDiscoveryServer({ dataDir: tmpDir });
    try {
      const exported = exportDiscoveryDataset({
        outDir: tmpDir,
        blackboxTraces: [
          {
            traceId: "trace-secret-1",
            scenarioId: "S_REDACT",
            title: "密钥与本机路径脱敏检查",
            surface: "weixin_owner",
            engineId: "steward_llm_v1",
            recordedAtIso: "2026-12-03T00:00:00Z",
            input: {
              text: "读取 /Users/alice/secret-repo 与 sk-live-secret-1234567890",
              imagesCount: 0,
              seededAtlasFacts: [],
              forbiddenCanaries: [],
            },
            execution: {
              routedModel: "gpt-5-mini",
              toolCalls: [],
              toolCallRounds: 0,
              turnLatencyMs: 5,
              estimatedUsd: 0,
              imagesDeliveredToModel: 0,
              hitMaxToolRoundsCap: false,
            },
            outcome: {
              replyText: "已脱敏查看",
              outboundEnvoyMessages: [],
              outboundGroupMessages: 0,
              pendingNeedsYouCards: 0,
              atlasActiveFacts: [],
              atlasSupersededFacts: [],
            },
          },
        ],
      });
      expect(exported.count).toBe(1);
      const savedSamples = fs.readFileSync(exported.samplesPath, "utf8");
      expect(savedSamples.includes("sk-live-secret-1234567890")).toBe(false);
      expect(savedSamples.includes("/Users/alice/secret-repo")).toBe(false);

      await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
      const addr = srv.address() as AddressInfo;
      const base = `http://127.0.0.1:${addr.port}`;

      const htmlRes = await fetch(`${base}/`);
      expect(htmlRes.status).toBe(200);
      expect(await htmlRes.text()).toContain("Sugent Trace Error Discovery");

      const samplesRes = await fetch(`${base}/api/samples`);
      expect(samplesRes.status).toBe(200);
      const list = (await samplesRes.json()) as Array<{ id: string }>;
      expect(list[0]?.id).toBe("trace-secret-1");

      const postRes = await fetch(`${base}/api/annotations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify([{ id: "ann-1", sampleId: "trace-secret-1", mode: "test", note: "ok" }]),
      });
      expect(postRes.status).toBe(200);
      expect(fs.existsSync(path.join(tmpDir, "annotations.json"))).toBe(true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
