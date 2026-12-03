import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  AdaptiveModelRouter,
  LocalBudgetLedger,
  ModelPoolSyncer,
  ProviderRegistry,
  RoutingExperienceStore,
  SugentKnowledgeGraph,
  SugentModelCatalog,
  SugentStewardHostService,
} from "../src/sugent/index.js";
import type { StewardWorkbenchLike } from "../src/sugent/steward-conversation.js";

const stubWb = (): StewardWorkbenchLike => ({
  callerDomain: "owner_private",
  quietHoursActive: false,
  ledger: { version: 1, updatedAt: "", relationships: [], goals: [], guardrails: [], commitments: [], resources: [] },
  cadence: { dateKey: "2026-11-23", state: { nonUrgentSentCount: 0, dailySoftQuota: 0, morningDigestQueue: [] } },
  antigravity: { surfacesScanned: [], totalSessions: 0, totalSubagentsFolded: 0, sessions: [], projects: [] },
});

const stubToolsPort = () => ({
  getWorkbench: stubWb,
  queryLedger: () => ({ goals: [], commitments: [], guardrails: [], relationships: [], resources: [], ledgerSummary: "" }),
  findArchiveResources: () => [],
  upsertArchiveResource: () => [],
  mutateCommitment: () => ({ ok: true as const, commitment: {} as never, workbench: stubWb() }),
  mutateGoal: () => ({ ok: true, workbench: stubWb() }),
  mutateTrust: () => ({ ok: true, workbench: stubWb() }),
  submitDropzone: async () => ({ ok: true as const, outcome: {} as never, workbench: stubWb() }),
  scanCadence: () => ({ emitNow: [], foldToMorningDigest: [], workbench: stubWb() }),
  setQuietHours: () => ({ quietHoursActive: false, workbench: stubWb() }),
  setProjectTier: () => ({ workbench: stubWb() }),
  markSessionViewed: () => ({ workbench: stubWb() }),
  comprehendSession: async () => ({} as never),
  dispatchAntigravity: async () => ({} as never),
});

describe("AdaptiveModelRouter Cascade, Cooldown Failover & Directives", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("plans role-aware candidates, fails over after 429 cooldown, respects natural directives, and estimates usage", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-agent-rt-"));
    dirs.push(tmp);
    const reg = new ProviderRegistry(tmp);
    reg.upsertProvider({
      id: "cp",
      preset: "custom-openai",
      baseUrl: "http://127.0.0.1:8317/v1",
      apiKey: "k",
      enabled: true,
      setDefault: true,
      models: ["gpt-5-nano", "gemini-4-hydrogen-xhigh", "claude-sonnet-4-6"],
    });
    const catalog = new SugentModelCatalog(tmp);
    const pool = new ModelPoolSyncer({ dataDir: tmp, providers: reg, catalog });
    const exp = new RoutingExperienceStore({ dataDir: tmp });
    const router = new AdaptiveModelRouter({ pool, experience: exp, providers: reg, catalog });

    // 1) Initial quick route selects fast tier gpt-5-nano
    const plan1 = router.planRoute({ role: "steward", text: "帮我记个买咖啡的待办" });
    expect(plan1).toBeDefined();
    expect(plan1!.primary.rawModelId).toBe("gpt-5-nano");
    expect(plan1!.infraFallbacks.length).toBeGreaterThan(0);

    // 2) Record 429 cooldown on primary -> next plan avoids gpt-5-nano
    router.recordAttemptOutcome({
      decisionId: plan1!.decisionId,
      targetId: plan1!.primary.targetId,
      archetype: plan1!.archetype,
      ok: false,
      httpStatus: 429,
      totalLatencyMs: 120,
      signalSource: "infra_fallback",
    });
    const plan2 = router.planRoute({ role: "steward", text: "记个明天取快递的待办" });
    expect(plan2).toBeDefined();
    expect(plan2!.primary.rawModelId).not.toBe("gpt-5-nano");

    // 3) Natural language directive overrides planning model preference & costs accumulate cleanly
    pool.recordInfraSuccess("cp/gpt-5-nano");
    exp.applyNaturalLanguageDirective("在 规划 中优先使用 gemini-4-hydrogen-xhigh", ["cp/gemini-4-hydrogen-xhigh"]);
    const plan3 = router.planRoute({ role: "steward", text: "帮我规划系统架构并查记忆" });
    expect(plan3).toBeDefined();
    expect(plan3!.primary.rawModelId).toBe("gemini-4-hydrogen-xhigh");
    const r0Usd = catalog.estimateCostUsd("gemini-4-hydrogen-xhigh", { inputTokens: 1000, outputTokens: 100 });
    const r1Usd = catalog.estimateCostUsd("gemini-4-hydrogen-xhigh", { inputTokens: 2000, outputTokens: 200 });
    expect(r0Usd + r1Usd).toBeGreaterThan(0);
  });
});

describe("StewardHostService Adaptive Routing Integration", () => {
  it("supports CLIProxyAPI sync, model_routing fleet op, 90s implicit correction, retryLastTurnStronger, and zero KG writes", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-host-rt-"));
    try {
      const reg = new ProviderRegistry(tmp);
      reg.upsertProvider({ id: "cp", preset: "custom-openai", baseUrl: "http://127.0.0.1:8317/v1", apiKey: "k", enabled: true, setDefault: true });
      const kg = new SugentKnowledgeGraph(path.join(tmp, "kg"));
      const catalog = new SugentModelCatalog(tmp);
      const mockFetch: typeof fetch = async (url, init) => {
        if (String(url).endsWith("/models")) {
          return new Response(JSON.stringify({ data: [{ id: "gpt-5-nano" }, { id: "claude-sonnet-4-6" }, { id: "gemini-4-hydrogen-xhigh" }, { id: "text-embedding-3-small" }] }), { status: 200 });
        }
        const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
        return new Response(JSON.stringify({ model: body.model, usage: { prompt_tokens: 400, completion_tokens: 80 }, choices: [{ message: { role: "assistant", content: `reply by ${body.model}` } }] }), { status: 200 });
      };
      const svc = new SugentStewardHostService({ dataDir: tmp, homeDir: tmp, knowledgeGraph: kg, localBudgets: new LocalBudgetLedger(tmp), providerRegistry: reg, modelCatalog: catalog, llmFetch: mockFetch });
      const syncRes = await svc.syncModelPool({ providerId: "cp", force: true });
      expect(syncRes[0]?.chatModelCount).toBe(3);
      expect(kg.allNodes()).toHaveLength(0);

      const t1 = await svc.converse({ text: "帮我记个买菜待办" });
      expect(t1.modelUsed).toBe("gpt-5-nano");

      // 90s implicit correction triggers user_correction penalty
      await svc.converse({ text: "不对，漏了明细重新来" });
      const expCell = svc.routingExperience.getPosterior("quick_chat_capture", "cp/gpt-5-nano", 0.65);
      expect(expCell.effectiveSamples).toBeGreaterThanOrEqual(2);

      const retry = await svc.retryLastTurnStronger("owner_private");
      expect(retry.ok).toBe(true);
      expect(retry.modelUsed).not.toBe("gpt-5-nano");

      // DSH steward_fleet model_routing op switches strategy to quality_first
      const toolTurn = await svc.executeDshStewardFleetOp({
        op: "model_routing",
        args: { subAction: "set_policy", strategy: "quality_first" },
      });
      expect(toolTurn.ok).toBe(true);
      expect(svc.getRoutingDashboard().strategy).toBe("quality_first");
      expect(kg.allNodes()).toHaveLength(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Steward & Provider Adaptive Routing HTTP API", () => {
  it("exposes /providers/sync-models and /steward/routing/* endpoints end-to-end without blocking or writing KG nodes", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-web-rt-"));
    const app = new App(loadConfig({ dataDir: tmp, env: { AMB_MAGPIE_BASE_URL: "http://127.0.0.1:43199/v1", AMB_AGENT: "off", AMB_UI_PORT: "0", AMB_WEIXIN_API_BASE: "http://127.0.0.1:9" } }), { printQrToTerminal: false, fileLog: false });
    await app.start();
    const callApi = async (pathname: string, method = "GET", body?: unknown) => {
      const res = await app.web!.inject(`/amb/api${pathname}`, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : {},
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, json: res.text ? JSON.parse(res.text) : {} };
    };
    try {
      app.desktop = {
        autostart: () => ({ supported: false, on: false }),
        setAutostart: () => {},
        applyZoom: () => {},
        openDataDir: () => {},
        openInBrowser: () => {},
        openExternal: () => {},
        fetch: async (url, init) => {
          if (String(url).endsWith("/models")) {
            return new Response(JSON.stringify({ data: [{ id: "gpt-5-nano" }, { id: "claude-sonnet-4-6" }, { id: "text-embedding-3-small" }] }), { status: 200 });
          }
          const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
          return new Response(JSON.stringify({ model: body.model, usage: { prompt_tokens: 200, completion_tokens: 40 }, choices: [{ message: { role: "assistant", content: `ok:${body.model}` } }] }), { status: 200 });
        },
      };
      await app.upsertDecoupledProvider({ id: "cp", preset: "custom-openai", baseUrl: "http://127.0.0.1:8317/v1", apiKey: "k", setDefault: true });

      const syncProviders = await callApi("/providers/sync-models", "POST", { providerId: "cp", force: true });
      expect(syncProviders.status).toBe(200);
      expect(syncProviders.json.ok).toBe(true);
      expect(syncProviders.json.results[0].chatModelCount).toBe(2);

      const rtGet = await callApi("/steward/routing");
      expect(rtGet.status).toBe(200);
      expect(rtGet.json.strategy).toBe("balanced");
      expect(rtGet.json.pool.chatModels).toBe(2);

      const polPut = await callApi("/steward/routing/policy", "PUT", { strategy: "quality_first", mode: "shadow" });
      expect(polPut.status).toBe(200);
      expect(polPut.json.policy).toMatchObject({ strategy: "quality_first", mode: "shadow" });
      await callApi("/steward/routing/policy", "PUT", { strategy: "balanced", mode: "auto" });

      const rtSync = await callApi("/steward/routing/sync", "POST", { force: true });
      expect(rtSync.status).toBe(200);
      expect(rtSync.json.ok).toBe(true);

      const emptyRetry = await callApi("/steward/routing/retry-stronger", "POST", {});
      expect(emptyRetry.status).toBe(200);
      expect(emptyRetry.json).toMatchObject({ ok: false, errorCode: "NO_PREVIOUS_TURN" });

      const conv = await callApi("/steward/converse", "POST", { text: "记个明天交电费的待办" });
      expect(conv.status).toBe(200);
      expect(conv.json.modelUsed).toBe("gpt-5-nano");

      const stronger = await callApi("/steward/routing/retry-stronger", "POST", {});
      expect(stronger.status).toBe(200);
      expect(stronger.json.ok).toBe(true);
      expect(stronger.json.modelUsed).toBe("claude-sonnet-4-6");

      const wb = await callApi("/steward/workbench?domain=owner_private");
      expect(wb.json.routing.recentDecisions.length).toBeGreaterThanOrEqual(2);
      expect(app.knowledgeGraph.allNodes()).toHaveLength(0);
    } finally {
      await app.stop();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Vibe Gate Feedback & Offline Startup Sync Tolerance", () => {
  it("records vibe_gate_pass on verify_now and boots App non-blockingly when upstream is ECONNREFUSED", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-vibe-off-"));
    try {
      const reg = new ProviderRegistry(tmp);
      reg.upsertProvider({ id: "cp", preset: "custom-openai", baseUrl: "http://127.0.0.1:9/v1", apiKey: "k", enabled: true, setDefault: true, models: ["claude-sonnet-4-6"] });
      const svc = new SugentStewardHostService({
        dataDir: tmp,
        homeDir: tmp,
        knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg")),
        localBudgets: new LocalBudgetLedger(tmp),
        providerRegistry: reg,
        agentApiRunner: {
          async getConversationMetadata() { return { exists: true, nestingDepth: 0 }; },
          async sendMessage() { return { ok: true, exitCode: 0 }; },
          async newConversation() { return { conversationId: "00000000-0000-4000-8000-000000000001", exitCode: 0 }; },
        },
      });
      svc.adaptiveRouter.planRoute({ role: "executor", text: "修复 TypeScript 编译错误" });
      svc.adaptiveRouter.recordVibeGateFeedback(true);
      expect(svc.routingExperience.getPosterior("coding_and_review", "cp/claude-sonnet-4-6", 0.88).effectiveSamples).toBeGreaterThanOrEqual(2);

      const t0 = Date.now();
      const app = new App(loadConfig({ dataDir: tmp, env: { AMB_MAGPIE_BASE_URL: "http://127.0.0.1:43199/v1", AMB_AGENT: "off", AMB_UI_PORT: "0", AMB_WEIXIN_API_BASE: "http://127.0.0.1:9" } }), { printQrToTerminal: false, fileLog: false });
      await app.start();
      expect(Date.now() - t0).toBeLessThan(3000);
      await app.stop();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
