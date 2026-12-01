import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  AntigravityDispatcher,
  ArtifactComprehensionPipeline,
  DirectorSynergyOrchestrator,
  EpistemicDigestionLoop,
  LocalBudgetLedger,
  ProjectPrivacyRegistry,
  StereoscopicAtlas,
  StewardshipLedger,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  SuspendedRoundStore,
  auditMultiRepoCloseout,
  buildSafeAgyCliArgv,
  createExecFileAgyCliRunner,
  decideExecutionEnvironment,
  inspectMultiRepoPreflight,
  planAntigravityDelegation,
  scanLocalProjectsForEdge,
  type AgyCliRunParams,
  type OpsStewardProjectItem,
} from "../src/sugent/index.js";

describe("Wave P7: Director-Mode Synergy, Multi-Repo Guard, Dynamic Proxy & Remote Sandbox", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const makeTmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p7-"));
    dirs.push(d);
    return d;
  };

  it("P7.1 routes 4 delegation modes properly and enforces agy CLI safety/remote/multi-repo flags", async () => {
    const projA: OpsStewardProjectItem = { projectKey: "repo:org/sugent", displayName: "sugent", domain: "ai_products" };
    const projB: OpsStewardProjectItem = { projectKey: "repo:org/andy-web", displayName: "Andy-web", domain: "content_brand" };

    const fast = planAntigravityDelegation({
      title: "修复按钮间距",
      requestText: "把导航按钮右边距微调一下",
      matchedProjects: [projA],
    });
    expect(fast.mode).toBe("fast_fix");
    expect(fast.agyMode).toBe("accept-edits");

    const planned = planAntigravityDelegation({
      title: "重构账本同步协议",
      requestText: "先规划再重构跨端协议与状态机迁移方案",
      matchedProjects: [projA],
    });
    expect(planned.mode).toBe("native_plan");
    expect(planned.agyMode).toBe("plan");
    expect(planned.requiresPlanApprovalFirst).toBe(true);

    const joint = planAntigravityDelegation({
      title: "跨仓联调状态流",
      requestText: "同时修改 sugent 与 Andy-web 对齐接口",
      matchedProjects: [projA, projB],
    });
    expect(joint.mode).toBe("multi_repo_joint");
    expect(joint.additionalWorkspaceHints).toEqual(["Andy-web"]);
    expect(joint.clientBriefPrompt).toContain("严禁凭空盲拆");

    const queued = planAntigravityDelegation({
      title: "推进 P7 多阶段战役",
      requestText: "1. 补齐协议\n2. 跑通单测\n3. 更新文档\n- [我·2026-12-02] 扫码绑定",
      matchedProjects: [projA],
    });
    expect(queued.mode).toBe("tasks_queue_teamwork");
    expect(queued.tasksMdDraft).toContain("AC:");
    expect(queued.extractedHumanTodos).toEqual(["[我·2026-12-02] 扫码绑定"]);

    const argvRemote = buildSafeAgyCliArgv({
      prompt: "run remote",
      remoteAgent: true,
      project: "org/sugent",
      mode: "plan",
      addDirs: ["/tmp/repo-b"],
    });
    expect(argvRemote).toEqual(["--remote-agent", "--project", "org/sugent", "--add-dir", path.resolve("/tmp/repo-b"), "--mode", "plan", "-p", "run remote", "--output-format", "json"]);
    expect(() => buildSafeAgyCliArgv({ prompt: "bad", project: "--dangerously-skip-permissions" })).toThrow(/Forbidden unsafe CLI flag/);

    const blockedLiveAgy = await createExecFileAgyCliRunner().runAgySession({ prompt: "should block in vitest" });
    expect(blockedLiveAgy.ok).toBe(false);
    expect(blockedLiveAgy.stderr).toBe("blocked_in_test_env");

    const agyCalls: AgyCliRunParams[] = [];
    const disp = new AntigravityDispatcher({
      agyRunner: {
        async runAgySession(params) {
          agyCalls.push(params);
          return { ok: true, exitCode: 0, conversationId: "11111111-2222-4333-8444-555555555555", stdout: "", stderr: "" };
        },
      },
    });
    const outRemote = await disp.startNewSession({ prompt: "云端跑单测", remoteAgent: true, remoteProject: "org/sugent", executionMode: "plan" });
    expect(outRemote.ok).toBe(true);
    expect(outRemote.executionTarget).toBe("antigravity_remote_sandbox");
    expect(agyCalls[0]?.remoteAgent).toBe(true);
    expect(agyCalls[0]?.mode).toBe("plan");
  });

  it("P7.2 attributes multi-repo sessions bidirectionally onto separate single-repo cards and catches omitted repo closeouts", () => {
    const tmp = makeTmp();
    const rootProjects = path.join(tmp, "Projects");
    const repoA = path.join(rootProjects, "sugent");
    const repoB = path.join(rootProjects, "Andy-web");
    fs.mkdirSync(repoA, { recursive: true });
    fs.mkdirSync(repoB, { recursive: true });
    fs.writeFileSync(path.join(repoA, "STATUS.md"), "---\nstatus_version: 1\nproject: sugent\nreview_state: pending_review\n---\n## 阶段目标\nA\n");
    fs.writeFileSync(path.join(repoB, "STATUS.md"), "---\nstatus_version: 1\nproject: Andy-web\nreview_state: pending_review\n---\n## 阶段目标\nB\n");

    const scanned = scanLocalProjectsForEdge({
      projectsRootDirs: [rootProjects],
      nodeId: "local-mac",
      sessions: [
        {
          projectKey: "local:local-mac:sugent",
          workspaceRoot: repoA,
          workspaceUris: [`file://${repoA}`, `file://${repoB}`, `file://${repoB}/.gemini/antigravity/worktrees/sub-1`],
          conversationId: "conv-joint-1",
          title: "双仓联调接口",
          isRunning: true,
          stepCount: 18,
          activeSubagentCount: 1,
          lastModifiedMs: Date.now(),
        },
      ],
    });
    expect(scanned).toHaveLength(2);
    const cardA = scanned.find((p) => p.displayName === "sugent")!;
    const cardB = scanned.find((p) => p.displayName === "Andy-web")!;
    expect(cardA.runningSessions?.[0]?.jointRepoPeers).toEqual(["Andy-web"]);
    expect(cardB.runningSessions?.[0]?.jointRepoPeers).toEqual(["sugent"]);
    expect(cardB.statusCard?.inflight?.[0]?.text).toContain("[联合联调: +sugent]");

    const pre = inspectMultiRepoPreflight([cardA, cardB], "other-conv");
    expect(pre.clear).toBe(false);
    expect(pre.requiresBranchIsolation).toBe(true);

    const audit = auditMultiRepoCloseout([
      { projectKey: cardA.projectKey, displayName: "sugent", gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false }, verificationPassed: true },
      { projectKey: cardB.projectKey, displayName: "Andy-web", gitSync: { branch: "main", dirtyCount: 2, aheadCount: 0, behindCount: 0, needsAttention: true }, verificationPassed: true },
    ]);
    expect(audit.allCleanAndVerified).toBe(false);
    expect(audit.omittedRepos).toEqual(["Andy-web"]);
    expect(audit.bounceBackPrompt).toContain("Andy-web");
  });
  it("P7.3 extracts ask_question/plan pauses, auto-proxies crystallized engineering rules, tightens on correction, and enforces 2-tier release gate", async () => {
    const tmp = makeTmp();
    const home = path.join(tmp, "home");
    const brainDir = path.join(home, ".gemini", "antigravity", "brain", "conv-pause-1");
    const logsDir = path.join(brainDir, ".system_generated", "logs");
    fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(path.join(brainDir, "implementation_plan.md"), "# 实施计划\n先改接口契约");
    fs.writeFileSync(path.join(brainDir, "preview-ui.png"), "pngbytes");
    fs.writeFileSync(
      path.join(logsDir, "transcript.jsonl"),
      [
        JSON.stringify({ step_index: 1, type: "USER_INPUT", status: "DONE", content: "开始干活" }),
        JSON.stringify({
          step_index: 5,
          type: "PLANNER_RESPONSE",
          status: "DONE",
          content: "遇到测试隔离方式选择",
          tool_calls: [{ name: "ask_question", args: { questions: [{ question: "测试里是否 mock agentapi 隔离真实 CLI 会话？", options: ["使用内存 mock 隔离", "直接调用本机 CLI"] }] } }],
        }),
      ].join("\n"),
    );

    const ledger = new StewardshipLedger({ dataDir: tmp });
    const privacy = new ProjectPrivacyRegistry({ dataDir: tmp, registeredProjectKeys: ["repo:org/tools"] });
    privacy.setProjectTier("repo:org/tools", 2);
    const pipeline = new ArtifactComprehensionPipeline({
      homeDir: home,
      sealWorkspaceDir: path.join(tmp, "ws"),
      privacyRegistry: privacy,
      ledger,
      suspendedStore: new SuspendedRoundStore(tmp),
    });
    const comp = await pipeline.comprehendSession({ conversationId: "conv-pause-1", projectKey: "repo:org/tools", callerDomain: "owner_private" });
    expect(comp.allowed).toBe(true);
    if (!comp.allowed) return;
    expect(comp.livePulse.pendingAskQuestions?.[0]?.question).toContain("mock agentapi");
    expect(comp.livePulse.pendingPlanApproval?.planPath).toContain("implementation_plan.md");
    expect(comp.livePulse.previewScreenshots?.[0]).toContain("preview-ui.png");

    const atlas = new StereoscopicAtlas(path.join(tmp, "atlas"));
    const mindLoop = new EpistemicDigestionLoop({ stewardDir: path.join(tmp, "steward"), atlas });
    const hyp = mindLoop.recordJudgment({
      topicKey: "engineering:test_isolation",
      surface: "coding_orchestrator",
      hypothesis: "单测一律使用内存 mock 隔离外部 CLI",
      rationale: "防止误触宿主机真实会话",
    });
    mindLoop.reconcileOutcome({ idOrTopic: hyp.id, outcome: "confirmed", ownerEndorsed: true });

    const orch = new DirectorSynergyOrchestrator({ dataDir: tmp, mindLoop });
    const autoRes = orch.evaluateMidFlightPause({
      conversationId: "conv-pause-1",
      projectKey: "repo:org/tools",
      projectDisplayName: "internal-tools",
      pulse: { isRunning: false, stepCount: 5, activeSubagentCount: 0, runningTaskSnippets: [], activeChildActivities: [], pendingAskQuestions: comp.livePulse.pendingAskQuestions },
    });
    expect(autoRes.decision).toBe("auto_proxy_resume");
    expect(autoRes.autoReplyText).toContain("使用内存 mock 隔离");

    const corr = orch.recordOwnerProxyCorrection({ conversationId: "conv-pause-1", ownerFeedback: "这个代拍错了，以后测试隔离选型先问我" });
    expect(corr.topicKey).toBe("engineering:test_isolation");

    const tightenedRes = orch.evaluateMidFlightPause({
      conversationId: "conv-pause-1",
      projectKey: "repo:org/tools",
      projectDisplayName: "internal-tools",
      pulse: { isRunning: false, stepCount: 9, activeSubagentCount: 0, runningTaskSnippets: [], activeChildActivities: [], pendingAskQuestions: comp.livePulse.pendingAskQuestions },
    });
    expect(tightenedRes.decision).toBe("ask_owner");
    expect(tightenedRes.pauseRecord?.threeLineAskCard[0]).toContain("第 9 步");
    const review = orch.recordCompletionReview({
      conversationId: "conv-pub-1",
      projectKey: "repo:org/andy-web",
      projectDisplayName: "Andy-web",
      stepCount: 20,
      title: "重构首页视觉展示",
      summaryLine: "已修改 src/pages/Home.tsx 并完成构建校验",
      gitSync: { branch: "main", dirtyCount: 0, aheadCount: 1, behindCount: 0, needsAttention: true },
      extractedHumanTodos: ["[我] 浏览器看一眼新首页视觉"],
    });
    expect(review.created).toBe(true);
    expect(review.review?.threeLineReviewCard[0]).toContain("Andy-web");
    expect(review.review?.extractedHumanTodos).toEqual(["[我] 浏览器看一眼新首页视觉"]);
    const confirmed = orch.respondToCompletionReview({ reviewId: review.review!.reviewId, ownerReply: "1" });
    expect(confirmed.ok).toBe(true);
    expect(confirmed.action).toBe("confirmed");

    const review2 = orch.recordCompletionReview({
      conversationId: "conv-pub-2",
      projectKey: "repo:org/andy-web",
      projectDisplayName: "Andy-web",
      stepCount: 12,
      title: "调整首页字号",
      summaryLine: "已更新字号样式",
    });
    const revised = orch.respondToCompletionReview({ reviewId: review2.review!.reviewId, ownerReply: "把首页字体调大一点" });
    expect(revised.ok).toBe(true);
    expect(revised.action).toBe("revision_requested");
    expect(revised.relayPrompt).toContain("把首页字体调大一点");
  });

  it("P7.4 routes deterministically by online status and explicit cloud cues, protects dirty offline local repos, and wires DSH director_synergy", async () => {
    const repoClean: OpsStewardProjectItem = {
      projectKey: "repo:org/sugent",
      displayName: "sugent",
      domain: "ai_products",
      tier: 2,
      gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
    };
    const localOnlineEnv = decideExecutionEnvironment({
      requestText: "我马上出门上高铁了，帮我重构一下队列并跑全套测试",
      delegationMode: "native_plan",
      localNodeOnline: true,
      matchedProjects: [repoClean],
      nowIso: "2026-11-29T10:00:00+08:00",
    });
    expect(localOnlineEnv.target).toBe("local_antigravity");
    expect(localOnlineEnv.imminentOffline).toBe(false);

    const explicitCloudEnv = decideExecutionEnvironment({
      requestText: "走云端重构队列并跑全套测试",
      delegationMode: "native_plan",
      localNodeOnline: true,
      matchedProjects: [repoClean],
      nowIso: "2026-11-29T10:00:00+08:00",
    });
    expect(explicitCloudEnv.target).toBe("antigravity_remote_sandbox");
    expect(explicitCloudEnv.remoteProject).toBe("org/sugent");

    const forceCloudDirtyEnv = decideExecutionEnvironment({
      requestText: "强制云端继续修 bug",
      delegationMode: "fast_fix",
      localNodeOnline: false,
      matchedProjects: [{ ...repoClean, gitSync: { branch: "main", dirtyCount: 3, aheadCount: 1, behindCount: 0, needsAttention: true } }],
      nowIso: "2026-11-29T10:00:00+08:00",
    });
    expect(forceCloudDirtyEnv.target).toBe("antigravity_remote_sandbox");

    const dirtyOfflineEnv = decideExecutionEnvironment({
      requestText: "继续修 bug",
      delegationMode: "fast_fix",
      localNodeOnline: false,
      matchedProjects: [{ ...repoClean, gitSync: { branch: "main", dirtyCount: 3, aheadCount: 1, behindCount: 0, needsAttention: true } }],
      nowIso: "2026-11-29T10:00:00+08:00",
    });
    expect(dirtyOfflineEnv.target).toBe("defer_dirty_local_protection");

    const tmp = makeTmp();
    const agyCalls: AgyCliRunParams[] = [];
    const svc = new SugentStewardHostService({
      dataDir: tmp,
      homeDir: tmp,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg")),
      localBudgets: new LocalBudgetLedger(tmp),
      nowIso: () => "2026-11-29T10:00:00+08:00",
      agyRunner: {
        async runAgySession(p) {
          agyCalls.push(p);
          return { ok: true, exitCode: 0, conversationId: "22222222-3333-4444-8555-666666666666", stdout: "", stderr: "" };
        },
      },
    });
    svc.ingestEdgeNodePulse({
      nodeId: "local-mac",
      atIso: "2026-11-29T09:30:00+08:00", // stale (>5m) -> local-mac offline
      projects: [repoClean],
    });
    const dshRes = await svc.executeDshStewardFleetOp({
      op: "dispatch_coding",
      isGroup: false,
      args: { projectQuery: "sugent", title: "云端补单测", prompt: "先规划并补齐单测" },
    });
    expect(dshRes.ok).toBe(true);
    expect(agyCalls).toHaveLength(1);
    expect(agyCalls[0]?.remoteAgent).toBe(true);
    expect(agyCalls[0]?.project).toBe("org/sugent");

    const grpDeny = await svc.executeDshStewardFleetOp({ op: "director_synergy", isGroup: true, args: { subAction: "status" } });
    expect(grpDeny.ok).toBe(false);
    const obsDeny = await svc.executeDshStewardFleetOp({ op: "director_synergy", isObserveRule: true, args: { subAction: "approve_release" } });
    expect(obsDeny.ok).toBe(false);
    svc.dispose();
  });

  it("P7.5 senses self-initiated sessions, assimilates idle completions silently, and alerts owner ONLY when unviewed >60s & needs decision", async () => {
    const tmp = makeTmp();
    const homeDir = path.join(tmp, "home");
    const repoDir = path.join(homeDir, "Projects", "self-proj");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.writeFileSync(path.join(repoDir, "STATUS.md"), "---\nstatus_version: 1\nproject: self-proj\nreview_state: pending_review\n---\n## 阶段目标\n伴随感知\n");

    const convIdle = "conv-self-idle-1";
    const convAsk = "conv-self-ask-2";
    for (const [cid, qText] of [[convIdle, ""], [convAsk, "是否切入方案 B 重构分页组件？"]] as const) {
      const brainDir = path.join(homeDir, ".gemini", "antigravity", "brain", cid);
      const logsDir = path.join(brainDir, ".system_generated", "logs");
      fs.mkdirSync(logsDir, { recursive: true });
      if (qText) {
        fs.writeFileSync(path.join(logsDir, "transcript.jsonl"), [
          JSON.stringify({ step_index: 1, type: "USER_INPUT", status: "DONE", content: "自己开的活" }),
          JSON.stringify({ step_index: 4, type: "PLANNER_RESPONSE", status: "DONE", content: "等待选择", tool_calls: [{ name: "ask_question", args: { questions: [{ question: qText, options: ["用方案 A", "用方案 B"] }] } }] }),
        ].join("\n"));
      } else {
        fs.writeFileSync(path.join(brainDir, "walkthrough.md"), "## 完工\n已完成接口对齐与全量单测。");
      }
    }

    const nowMs = Date.parse("2026-11-29T10:30:00+08:00");
    const scanned = scanLocalProjectsForEdge({
      projectsRootDirs: [path.join(homeDir, "Projects")],
      homeDir,
      nodeId: "local-mac",
      nowIso: new Date(nowMs).toISOString(),
      sessions: [
        { projectKey: "local:local-mac:self-proj", workspaceRoot: repoDir, conversationId: convIdle, title: "自己跑完的任务", isRunning: false, stepCount: 6, activeSubagentCount: 0, lastModifiedMs: nowMs - 120_000, lastUserViewMs: nowMs - 130_000 },
        { projectKey: "local:local-mac:self-proj", workspaceRoot: repoDir, conversationId: convAsk, title: "自己开到一半卡住", isRunning: false, stepCount: 4, activeSubagentCount: 0, lastModifiedMs: nowMs - 120_000, lastUserViewMs: nowMs - 200_000 },
      ],
    });
    expect(scanned[0]?.recentSessions).toHaveLength(2);
    expect(scanned[0]?.recentSessions?.find((s) => s.conversationId === convIdle)?.runState).toBe("idle_completed");
    expect(scanned[0]?.recentSessions?.find((s) => s.conversationId === convAsk)?.runState).toBe("paused_needs_decision");

    const dataDir = path.join(tmp, "app-data");
    const cfg = loadConfig({
      dataDir,
      env: { AMB_MAGPIE_BASE_URL: "http://127.0.0.1:43199/v1", AMB_UI_HOST: "127.0.0.1", AMB_UI_PORT: "0", AMB_UI_TOKEN: "adm-tok-123456", AMB_AGENT: "off", AMB_WEIXIN_API_BASE: "http://127.0.0.1:9" },
    });
    const app = new App(cfg, { printQrToTerminal: false, fileLog: false, stewardHomeDir: homeDir, opsEnv: { SUGENT_EDGE_TOKEN: "edge-tok-p75" } });
    await app.start();
    try {
      const pushed: string[] = [];
      app.pushToOwner = async (txt: string) => { pushed.push(txt); return true; };

      // 1. Pulse with idle_completed + viewed paused session -> ZERO pushes!
      const p1 = await app.web!.inject("/amb/api/steward/edge/pulse", {
        method: "POST",
        headers: { "x-amb-token": "", authorization: "Bearer edge-tok-p75", "content-type": "application/json" },
        body: JSON.stringify({
          nodeId: "local-mac",
          atIso: new Date(nowMs).toISOString(),
          projects: [{
            ...scanned[0],
            recentSessions: [
              scanned[0]!.recentSessions!.find((s) => s.conversationId === convIdle)!,
              { ...scanned[0]!.recentSessions!.find((s) => s.conversationId === convAsk)!, viewedInWindow: true },
            ],
          }],
        }),
      });
      expect(p1.status).toBe(200);
      expect(JSON.parse(p1.text).silentlyAssimilatedCount).toBe(1);
      expect(pushed).toHaveLength(0);

      // 2. Remote Cloud Sandbox session-stop with paused_needs_decision -> immediate decision push!
      const stopRes = await app.web!.inject("/amb/api/steward/edge/session-stop", {
        method: "POST",
        headers: { "x-amb-token": "", authorization: "Bearer edge-tok-p75", "content-type": "application/json" },
        body: JSON.stringify({
          nodeId: "remote-sandbox",
          conversationId: "conv-remote-ask-9",
          projectKey: scanned[0]!.projectKey,
          projectDisplayName: "self-proj",
          title: "云端沙盒重构",
          stepCount: 7,
          runState: "paused_needs_decision",
          pendingQuestion: { question: "是否保留旧版 API 兼容路由？", options: ["保留兼容", "直接移除"] },
          atIso: new Date(nowMs).toISOString(),
        }),
      });
      expect(stopRes.status).toBe(200);
      await new Promise((r) => setTimeout(r, 20));
      expect(pushed).toHaveLength(1);
      expect(pushed[0]).toContain("保留旧版 API 兼容路由");

      // 3. Owner replies "1" in WeChat/Web -> routes back into conv-remote-ask-9!
      const replyOut = await app.stewardService.converse({ text: "1", callerDomain: "owner_private", channel: "weixin" });
      expect(replyOut.ok).toBe(true);
      expect(replyOut.intent).toBe("director_pause_reply");
      expect(replyOut.reply).toContain("保留兼容");
      const cmds = app.stewardService.edgeHub.listCommands({ limit: 5 });
      expect(cmds.some((c) => c.action === "dispatch_antigravity_resume" && c.conversationId === "conv-remote-ask-9")).toBe(true);
    } finally {
      await app.stop();
    }
  });
});
