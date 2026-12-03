import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  LocalBudgetLedger,
  STEWARD_CAPABILITY_DESCRIPTORS,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  confirmRepoStatusMarkdownFile,
  decideExecutionEnvironment,
  extractTrailingPlainTextQuestion,
  inspectSessionPauseAndSummary,
  planAntigravityDelegation,
  probeLocalHostPresence,
  type OpsStewardProjectItem,
} from "../src/sugent/index.js";

describe("Wave P11: Away Walkie-Talkie Bridge, Needs you Closeout Sign-off & Steward Diet", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const makeTmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p11-"));
    dirs.push(d);
    return d;
  };

  it("1. removes manage_vibe_coding overlap and emits concise [Sugent 甲方背景与边界简报]", () => {
    expect(fs.existsSync(path.resolve(process.cwd(), "src/sugent/steward-llm-agent.ts"))).toBe(false);
    expect(fs.readFileSync(path.resolve(process.cwd(), "dsh-runtime/plugins/amb-steward-fleet.mjs"), "utf8").includes("manage_vibe_coding")).toBe(false);
    expect(STEWARD_CAPABILITY_DESCRIPTORS.some((d) => d.toolName === "manage_vibe_coding")).toBe(false);
    const brief = planAntigravityDelegation({
      title: "修复登录回调超时",
      requestText: "补齐回调超时重试与单测",
      matchedProjects: [{ projectKey: "repo:org/sugent", displayName: "sugent", domain: "ai_products" }],
      guardrails: [{ kind: "hard_redline", statement: "禁止直接修改 .env" }],
    });
    expect(brief.clientBriefPrompt).toContain("[Sugent 甲方背景与边界简报]");
    expect(brief.clientBriefPrompt).toContain("禁止直接修改 .env");
  });

  it("2. probes macOS idle/screen lock, detects plain-text questions, and ignores viewedInWindow when away", () => {
    expect(extractTrailingPlainTextQuestion("已完成接口迁移。\n要不要保留旧路由兼容？")?.question).toContain("保留旧路由兼容");
    expect(extractTrailingPlainTextQuestion("[SUGENT_ASK_OWNER]: 请确认是否切入方案B")?.question).toContain("请确认是否切入方案B");

    const awayIdle = probeLocalHostPresence({ platform: "darwin", awayIdleThresholdMs: 180_000, execSyncFn: () => '"HIDIdleTime" = 240000000000' });
    expect(awayIdle.ownerAwayFromDesk).toBe(true);
    const activeDesk = probeLocalHostPresence({ platform: "darwin", awayIdleThresholdMs: 180_000, execSyncFn: () => '"HIDIdleTime" = 20000000000' });
    expect(activeDesk.ownerAwayFromDesk).toBe(false);
    const locked = probeLocalHostPresence({ platform: "darwin", execSyncFn: () => "  <key>CGSSessionScreenIsLocked</key><true/>\n" });
    expect(locked.ownerAwayFromDesk && locked.screenLocked).toBe(true);

    const tmp = makeTmp();
    const homeDir = path.join(tmp, "home");
    const brainDir = path.join(homeDir, ".gemini", "antigravity", "brain", "conv-plain-1");
    fs.mkdirSync(path.join(brainDir, ".system_generated", "logs"), { recursive: true });
    fs.writeFileSync(
      path.join(brainDir, ".system_generated", "logs", "transcript.jsonl"),
      JSON.stringify({ step_index: 3, type: "PLANNER_RESPONSE", status: "DONE", content: "测试发现两种分页写法，要不要保留向后兼容路由？" }),
    );
    const inspected = inspectSessionPauseAndSummary(homeDir, { conversationId: "conv-plain-1", isRunning: false, stepCount: 3 });
    expect(inspected.pendingQuestion?.question).toContain("保留向后兼容路由");

    const host = new SugentStewardHostService({
      dataDir: tmp,
      homeDir,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg")),
      localBudgets: new LocalBudgetLedger(tmp),
      remoteLauncherAvailable: false,
      nowIso: () => "2026-11-30T11:05:00+08:00",
    });
    const silent = host.ingestEdgeNodePulse({
      nodeId: "local-mac",
      atIso: "2026-11-30T11:00:00+08:00",
      hostPresence: { ownerAwayFromDesk: false, hostIdleMs: 5000 },
      projects: [{ projectKey: "local:local-mac:demo", displayName: "demo", recentSessions: [{ conversationId: "conv-plain-1", title: "分页调整", runState: "paused_needs_decision", stepCount: 3, activeSubagentCount: 0, viewedInWindow: true, pendingQuestion: inspected.pendingQuestion }] }],
    });
    expect(silent.ownerDecisionNotifications).toHaveLength(0);
    const away = host.ingestEdgeNodePulse({
      nodeId: "local-mac",
      atIso: "2026-11-30T11:05:00+08:00",
      hostPresence: { ownerAwayFromDesk: true, hostIdleMs: 240_000 },
      projects: [{ projectKey: "local:local-mac:demo", displayName: "demo", recentSessions: [{ conversationId: "conv-plain-1", title: "分页调整", runState: "paused_needs_decision", stepCount: 3, activeSubagentCount: 0, viewedInWindow: true, pendingQuestion: inspected.pendingQuestion }] }],
    });
    expect(away.ownerDecisionNotifications).toHaveLength(1);
    expect(away.ownerDecisionNotifications[0]).toContain("保留向后兼容路由");
    host.dispose();
  });
  it("3. closes out completion reviews via Needs you & WeChat onto STATUS.md + [我] commitments", async () => {
    const tmp = makeTmp();
    const homeDir = path.join(tmp, "home");
    const repoDir = path.join(homeDir, "Projects", "demo-site");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, "STATUS.md"),
      "---\nstatus_version: 1\nproject: demo-site\nreview_state: pending_review\nupdated_by: agent@local-mac\nupdated_at: \"2026-11-30T10:00:00+08:00\"\n---\n## 阶段目标\n完成首页微调\n## 下一步\n- [我] 浏览器看一眼移动端展示\n",
    );

    const cfg = loadConfig({ dataDir: tmp, env: { AMB_UI_HOST: "127.0.0.1", AMB_UI_PORT: "0", AMB_AGENT_MODE: "off" } });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      stewardHomeDir: homeDir,
      enableOwnerStewardRouter: false,
      models: { listModels: async () => ["deepseek-chat"], streamChat: async () => "ok" },
    });
    await app.start();
    try {
      const host = app.stewardService;
      host.upsertRepoBinding({ alias: "demo-site", repoRoot: repoDir });
      const pulseDone = host.ingestEdgeNodePulse({
        nodeId: "local-mac",
        atIso: "2026-11-30T12:00:00+08:00",
        hostPresence: { ownerAwayFromDesk: true, hostIdleMs: 240_000 },
        projects: [{
          projectKey: "local:local-mac:demo-site",
          displayName: "demo-site",
          statusCard: { reviewState: "pending_review", nextActions: ["[我] 浏览器看一眼移动端展示"] },
          recentSessions: [{ conversationId: "conv-close-1", title: "重构响应式卡片", runState: "idle_completed", stepCount: 8, activeSubagentCount: 0, viewedInWindow: false, latestSummarySnippet: "已调整卡片自适应断点" }],
        }],
      });
      expect(pulseDone.ownerDecisionNotifications).toHaveLength(1);
      expect(host.getWorkbench("owner_private").awayBridge?.pendingCompletionReviews).toHaveLength(1);

      const card = app.decisionHub.listDecisions().items.find((d) => d.id.startsWith("steward:ag-completion:"));
      expect(card).toBeTruthy();
      expect(card?.options.map((o) => o.actionId)).toEqual(["approve", "rework"]);
      const actOk = await app.decisionHub.act(card!.id, { actionId: "approve", by: "owner_web" });
      expect(actOk.ok).toBe(true);
      expect(host.peekPendingConfirmedStatusProjects()).toContain("local:local-mac:demo-site");
      expect(fs.readFileSync(path.join(repoDir, "STATUS.md"), "utf8")).toContain("review_state: confirmed");
      const openTodos = host.ledger.snapshotForCaller("owner_private").commitments.filter((c) => c.status === "open");
      expect(openTodos.some((c) => c.summary.includes("浏览器看一眼移动端展示"))).toBe(true);

      host.ingestDirectSessionStop({
        nodeId: "local-mac",
        conversationId: "conv-close-2",
        projectKey: "local:local-mac:demo-site",
        projectDisplayName: "demo-site",
        title: "补充弹窗间距",
        stepCount: 5,
        runState: "idle_completed",
        summary: "已收紧间距",
        ownerAwayFromDesk: true,
      });
      const revCard = app.decisionHub.listDecisions().items.find((d) => d.id.startsWith("steward:ag-completion:"));
      expect(revCard).toBeTruthy();
      const reworkRes = await app.decisionHub.act(revCard!.id, { actionId: "rework", text: "把间距再放大 4px", by: "owner_web" });
      expect(reworkRes.ok).toBe(true);
      expect(host.edgeHub.listCommands({ limit: 5 }).some((c) => c.action === "dispatch_antigravity_resume" && c.conversationId === "conv-close-2")).toBe(true);
      expect(confirmRepoStatusMarkdownFile(repoDir, { confirmedBy: "owner@weixin", confirmedAtIso: "2026-11-30T12:01:00Z" }).ok).toBe(true);
    } finally {
      await app.stop();
    }
  });
  it("4. routes deterministically, defers remote stops in quiet hours, and alerts after 3 /ops sync failures", async () => {
    const repoClean: OpsStewardProjectItem = {
      projectKey: "repo:org/sugent",
      displayName: "sugent",
      domain: "ai_products",
      gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
    };
    expect(decideExecutionEnvironment({
      requestText: "我准备出门了",
      delegationMode: "fast_fix",
      localNodeOnline: true,
      matchedProjects: [repoClean],
      nowIso: "2026-11-30T10:00:00+08:00",
    }).target).toBe("local_antigravity");
    expect(decideExecutionEnvironment({
      requestText: "走云端帮我跑",
      delegationMode: "fast_fix",
      localNodeOnline: true,
      matchedProjects: [repoClean],
      nowIso: "2026-11-30T10:00:00+08:00",
    }).target).toBe("antigravity_remote_sandbox");
    expect(decideExecutionEnvironment({
      requestText: "继续跑",
      delegationMode: "fast_fix",
      localNodeOnline: false,
      matchedProjects: [{ ...repoClean, gitSync: { branch: "main", dirtyCount: 2, aheadCount: 0, behindCount: 0, needsAttention: true } }],
      nowIso: "2026-11-30T10:00:00+08:00",
    }).target).toBe("defer_dirty_local_protection");

    const tmp = makeTmp();
    const host = new SugentStewardHostService({
      dataDir: tmp,
      homeDir: tmp,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg")),
      localBudgets: new LocalBudgetLedger(tmp),
      nowIso: () => "2026-11-30T23:30:00+08:00",
    });
    const stopRes = host.ingestDirectSessionStop({
      nodeId: "remote-sandbox",
      conversationId: "conv-quiet-1",
      projectKey: "repo:org/sugent",
      projectDisplayName: "sugent",
      title: "深夜沙盒任务",
      stepCount: 4,
      runState: "idle_completed",
      summary: "已完成测试",
    });
    expect(stopRes.ownerDecisionNotifications).toHaveLength(1);
    host.setQuietHours(true);
    const deferred = host.recordDeferredOwnerNotice({
      dedupeKey: "edge-stop-away:conv-quiet-1",
      title: "离席期间研发待拍板",
      summary: stopRes.ownerDecisionNotifications[0]!,
      targetRefId: "conv-quiet-1",
    });
    expect(deferred.queued).toBe(true);
    expect(JSON.stringify(host.getWorkbench("owner_private").cadence.state)).toContain("深夜沙盒任务");
    host.dispose();

    const appDir = makeTmp();
    const cfg = loadConfig({
      dataDir: appDir,
      env: { AMB_MAGPIE_BASE_URL: "http://127.0.0.1:43199/v1", AMB_UI_HOST: "127.0.0.1", AMB_UI_PORT: "0", AMB_UI_TOKEN: "adm-p11-tok", AMB_AGENT: "off", AMB_WEIXIN_API_BASE: "http://127.0.0.1:9" },
    });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      stewardHomeDir: appDir,
      opsEnv: { OPS_BASE_URL: "http://127.0.0.1:9", OPS_NODE_TOKEN: "ops-tok", SUGENT_NODE_ID: "gce-hub", SUGENT_STEWARD_HUB_NODE: "gce-hub" },
    });
    await app.start();
    try {
      const pushed: string[] = [];
      app.pushToOwner = async (txt: string) => { pushed.push(txt); return true; };
      const syncFn = (app as unknown as { syncOpsBridgeTick: () => Promise<void> }).syncOpsBridgeTick.bind(app);
      await syncFn();
      await syncFn();
      expect(pushed).toHaveLength(0);
      await syncFn();
      expect(pushed).toHaveLength(1);
      expect(pushed[0]).toContain("基础设施异常告警");
    } finally {
      await app.stop();
    }
  });
  it("5. deletes guardrails, skips prewarm under SUGENT_LAZY_DSH=1, and keeps GCE 1536m safety headroom", async () => {
    const tmp = makeTmp();
    const host = new SugentStewardHostService({
      dataDir: tmp,
      homeDir: tmp,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg")),
      localBudgets: new LocalBudgetLedger(tmp),
    });
    const added = host.mutateGuardrail({ action: "add", kind: "tombstone", statement: "误记规则测试" });
    expect(added.ok).toBe(true);
    const guardId = added.guardrail!.id;
    expect(host.getWorkbench("owner_private").ledger.guardrails.some((g) => g.id === guardId)).toBe(true);
    const deleted = host.mutateGuardrail({ action: "delete", id: guardId });
    expect(deleted.ok).toBe(true);
    expect(host.getWorkbench("owner_private").ledger.guardrails.some((g) => g.id === guardId)).toBe(false);
    host.dispose();

    const repoRoot = path.resolve(import.meta.dirname, "..");
    const composeSrc = fs.readFileSync(path.join(repoRoot, "deploy/gce-hub/compose.yml"), "utf8");
    expect(composeSrc).toContain("SUGENT_LAZY_DSH: ${SUGENT_LAZY_DSH:-1}");
    expect(composeSrc).toContain("mem_limit: 1536m");

    const prevLazy = process.env.SUGENT_LAZY_DSH;
    process.env.SUGENT_LAZY_DSH = "1";
    const appDir = makeTmp();
    let prewarmCount = 0;
    const cfg = loadConfig({ dataDir: appDir, env: { AMB_UI_HOST: "127.0.0.1", AMB_UI_PORT: "0", AMB_AGENT_MODE: "off" } });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      stewardHomeDir: appDir,
      enableOwnerStewardRouter: false,
      models: { listModels: async () => ["deepseek-chat"], streamChat: async () => "ok" },
    });
    (app as unknown as { agent: { available: boolean; prewarm: () => void } }).agent = {
      available: true,
      prewarm: () => { prewarmCount += 1; },
    };
    try {
      await app.prewarmAgent();
      expect(prewarmCount).toBe(0);
    } finally {
      if (prevLazy === undefined) delete process.env.SUGENT_LAZY_DSH;
      else process.env.SUGENT_LAZY_DSH = prevLazy;
    }
  });
});
