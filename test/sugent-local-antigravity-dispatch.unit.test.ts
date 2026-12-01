import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  AntigravityDispatcher,
  AntigravityStateReader,
  EdgeTentacleHub,
  EdgeTentacleRunner,
  LocalBudgetLedger,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  buildSafeAgyCliArgv,
  inspectSessionPauseAndSummary,
  parseAgyStreamFinalOutcome,
  resolveLocalAgySessionSettings,
  resolveLocalAntigravityProjectMatch,
  stageSugentDesktopBridgeSidecar,
  startSugentDesktopBridgeServer,
  type AgyCliRunParams,
} from "../src/sugent/index.js";

describe("Local Antigravity Desktop Sidecar Bridge & CLI Safeguards", () => {
  const dirs: string[] = [];
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
    while (dirs.length > 0) {
      fs.rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  const makeTmp = (prefix = "sugent-local-agy-") => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    dirs.push(d);
    return d;
  };

  function seedProjectCatalog(homeDir: string, repoDir: string, extraJointDir?: string) {
    const projDir = path.join(homeDir, ".gemini", "config", "projects");
    fs.mkdirSync(projDir, { recursive: true });
    fs.writeFileSync(
      path.join(projDir, "522706a6-3f53-4da1-a998-d6143f1298ee.json"),
      JSON.stringify({
        id: "522706a6-3f53-4da1-a998-d6143f1298ee",
        name: "sugent",
        projectResources: { resources: [{ gitFolder: { folderUri: `file://${repoDir}` } }] },
      }),
    );
    if (extraJointDir) {
      fs.writeFileSync(
        path.join(projDir, "727bffcd-3ef0-497a-be83-0b4e79acf16d.json"),
        JSON.stringify({
          id: "727bffcd-3ef0-497a-be83-0b4e79acf16d",
          name: "sugent+Andy-web",
          projectResources: {
            resources: [
              { gitFolder: { folderUri: `file://${repoDir}` } },
              { gitFolder: { folderUri: `file://${extraJointDir}` } },
            ],
          },
        }),
      );
    }
    fs.writeFileSync(
      path.join(projDir, "default-cli-project.json"),
      JSON.stringify({ id: "default-cli-project", name: "CLI Project", projectResources: {} }),
    );
  }

  it("dispatches local sessions directly to Antigravity Desktop App via Sidecar bridge with exact projectId, and falls back to agy CLI for CLI-only sessions", async () => {
    const tmp = makeTmp();
    const homeDir = path.join(tmp, "home");
    const repoDir = path.join(tmp, "Projects", "sugent");
    const jointDir = path.join(tmp, "Projects", "Andy-web");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.mkdirSync(jointDir, { recursive: true });
    seedProjectCatalog(homeDir, repoDir, jointDir);

    const singleMatch = resolveLocalAntigravityProjectMatch(homeDir, { workspacePath: repoDir });
    expect(singleMatch?.projectId).toBe("522706a6-3f53-4da1-a998-d6143f1298ee");
    expect(singleMatch?.exactSetMatch).toBe(true);
    const jointMatch = resolveLocalAntigravityProjectMatch(homeDir, { workspacePath: repoDir, additionalWorkspacePaths: [jointDir] });
    expect(jointMatch?.projectId).toBe("727bffcd-3ef0-497a-be83-0b4e79acf16d");
    expect(jointMatch?.exactSetMatch).toBe(true);

    const lsCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const sentMessages: Array<{ recipientId: string; content: string; title?: string }> = [];
    let getPollCount = 0;
    const mockLs = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.from(c));
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
      const method = (req.url || "").split("/").pop() || "";
      lsCalls.push({ method, body });
      if (method === "GetConversation" && body.conversationId === "60046637-49fc-4295-95c0-ac7823cc5238") {
        res.writeHead(404, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ code: "not_found", message: "not_found" }));
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      if (method === "ListConversations") return res.end(JSON.stringify({ conversations: [] }));
      if (method === "CreateConversation") {
        return res.end(JSON.stringify({ conversation: { id: "desk-conv-1111-2222-3333-444444444444", metadata: { projectId: body.projectId }, state: { runState: "RUN_STATE_RUNNING", summary: "Running" } } }));
      }
      if (method === "GetConversation") {
        getPollCount += 1;
        return res.end(JSON.stringify({ conversation: { id: body.conversationId, metadata: { projectId: "522706a6-3f53-4da1-a998-d6143f1298ee" }, state: { runState: getPollCount >= 2 ? "RUN_STATE_IDLE" : "RUN_STATE_RUNNING", summary: getPollCount >= 2 ? "桌面端改动已完成" : "执行中" } } }));
      }
      res.end(JSON.stringify({}));
    });
    await new Promise<void>((resolve) => mockLs.listen(0, "127.0.0.1", () => resolve()));
    cleanups.push(() => new Promise<void>((r) => mockLs.close(() => r())));
    const lsPort = (mockLs.address() as { port: number }).port;
    const stateFilePath = path.join(tmp, "bridge-state.json");
    const bridge = await startSugentDesktopBridgeServer({
      homeDir,
      stateFilePath,
      env: { ANTIGRAVITY_LS_ADDRESS: `127.0.0.1:${lsPort}`, ANTIGRAVITY_CSRF_TOKEN: "csrf-test-123" },
      agentApiRunner: {
        async getConversationMetadata() { return { exists: false }; },
        async sendMessage(p) { sentMessages.push(p); return { ok: true, exitCode: 0 }; },
        async newConversation() { return { exitCode: 1 }; },
      },
    });
    cleanups.push(bridge.close);

    const agyCalls: AgyCliRunParams[] = [];
    const bgDone: Array<{ runState: string; summary: string; conversationId?: string }> = [];
    const disp = new AntigravityDispatcher({
      homeDir,
      desktopBridgeStatePath: stateFilePath,
      desktopPollIntervalMs: 25,
      desktopMaxWaitMs: 3_000,
      allowedWorkspaceRoots: [tmp],
      env: {},
      agyRunner: {
        async runAgySession(p) { agyCalls.push(p); return { ok: true, exitCode: 0, conversationId: p.conversationId, stdout: "{}", stderr: "" }; },
      },
    });

    const started = await disp.startNewSession({
      prompt: "修复图片导入",
      title: "修复 JPG 导入",
      workspacePath: repoDir,
      executionMode: "plan",
      backgroundStream: true,
      onBackgroundComplete: (bg) => { bgDone.push(bg); },
    });
    expect(started.ok).toBe(true);
    expect(started.dispatchSurface).toBe("desktop_app");
    expect(started.launchedAsync).toBe(true);
    expect(started.conversationId).toBe("desk-conv-1111-2222-3333-444444444444");
    const createCall = lsCalls.find((c) => c.method === "CreateConversation")!;
    expect(createCall.body.projectId).toBe("522706a6-3f53-4da1-a998-d6143f1298ee");
    expect(createCall.body.title).toBe("修复 JPG 导入");
    expect(String((createCall.body.prompt as Array<{ text: string }>)[0]?.text)).toMatch(/^\/plan\b/);
    await new Promise((r) => setTimeout(r, 120));
    expect(bgDone.length).toBe(1);
    expect(bgDone[0]?.runState).toBe("idle_completed");

    const resumedDesk = await disp.resumeSession({ conversationId: "desk-conv-1111-2222-3333-444444444444", content: "继续运行单测" });
    expect(resumedDesk.ok).toBe(true);
    expect(resumedDesk.dispatchSurface).toBe("desktop_app");
    expect(sentMessages[0]).toEqual({ recipientId: "desk-conv-1111-2222-3333-444444444444", content: "继续运行单测" });

    const resumedCli = await disp.resumeSession({ conversationId: "60046637-49fc-4295-95c0-ac7823cc5238", content: "继续跑", workspacePath: repoDir });
    expect(resumedCli.ok).toBe(true);
    expect(resumedCli.dispatchSurface).toBe("agy_cli");
    expect(agyCalls[0]?.conversationId).toBe("60046637-49fc-4295-95c0-ac7823cc5238");
  });

  it("syncs local desktop permissionPreset & projectId into agy CLI fallback without --dangerously-skip-permissions", async () => {
    const tmp = makeTmp();
    const homeDir = path.join(tmp, "home");
    const repoDir = path.join(tmp, "Projects", "sugent");
    fs.mkdirSync(repoDir, { recursive: true });
    seedProjectCatalog(homeDir, repoDir);
    fs.writeFileSync(
      path.join(homeDir, ".gemini", "config", "config.json"),
      JSON.stringify({
        userSettings: {
          permissionPreset: "AGENT_PERMISSION_PRESET_TURBO",
          artifactReviewMode: "ARTIFACT_REVIEW_MODE_TURBO",
          nonWorkspaceFileAccessPolicy: "AGENT_SETTING_POLICY_ALLOW",
        },
      }),
    );

    const argv = buildSafeAgyCliArgv({
      prompt: "run tests",
      project: "522706a6-3f53-4da1-a998-d6143f1298ee",
      mode: "accept-edits",
      settings: resolveLocalAgySessionSettings(homeDir, "accept-edits"),
    });
    expect(argv).toContain("--project");
    expect(argv).toContain("522706a6-3f53-4da1-a998-d6143f1298ee");
    expect(argv).toContain("--settings");
    expect(argv).not.toContain("--dangerously-skip-permissions");

    const agyCalls: AgyCliRunParams[] = [];
    const disp = new AntigravityDispatcher({
      homeDir,
      allowedWorkspaceRoots: [tmp],
      env: {},
      agyRunner: {
        async runAgySession(p) { agyCalls.push(p); return { ok: true, exitCode: 0, conversationId: "cli-conv-1", stdout: "{}", stderr: "" }; },
      },
    });
    const out = await disp.startNewSession({ prompt: "修 bug", workspacePath: repoDir, executionMode: "accept-edits" });
    expect(out.ok).toBe(true);
    expect(out.dispatchSurface).toBe("agy_cli");
    expect(agyCalls[0]?.project).toBe("522706a6-3f53-4da1-a998-d6143f1298ee");
    expect(agyCalls[0]?.settings).toEqual({
      toolPermission: "always-proceed",
      artifactReviewPolicy: "always-proceed",
      allowNonWorkspaceAccess: true,
    });
  });

  it("reproduces session 60046637: catches exit-0 tool permission denial, transcript ERROR step, and deduplicates CLI shadow rows", () => {
    const tmp = makeTmp();
    const homeDir = path.join(tmp, "home");

    const deniedOutcome = parseAgyStreamFinalOutcome(
      [
        JSON.stringify({ event: "init", conversation_id: "60046637-49fc-4295-95c0-ac7823cc5238" }),
        JSON.stringify({ event: "step_update", step_update: { conversation_id: "60046637-49fc-4295-95c0-ac7823cc5238", step_index: 2, state: "DONE", step_type: "tool", tool_info: { name: "run_command", error: { message: "permission check failed: user denied permission to run command" } } } }),
      ].join("\n"),
      'Print mode: soft-denying tool confirmation "Bash" at step 2\n',
      0,
    );
    expect(deniedOutcome.ok).toBe(false);
    expect(deniedOutcome.runState).toBe("error_blocked");
    expect(deniedOutcome.summary).toContain("permission");

    const brainLogDir = path.join(homeDir, ".gemini", "antigravity-cli", "brain", "60046637-49fc-4295-95c0-ac7823cc5238", ".system_generated", "logs");
    fs.mkdirSync(brainLogDir, { recursive: true });
    fs.writeFileSync(
      path.join(brainLogDir, "transcript.jsonl"),
      [
        JSON.stringify({ step_index: 0, type: "USER_INPUT", status: "DONE", content: "fix" }),
        JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", status: "DONE", content: "" }),
        JSON.stringify({ step_index: 2, type: "GENERIC", status: "ERROR", error: 'permission check failed for unsandboxed "git fetch": user denied permission' }),
      ].join("\n"),
    );
    const inspected = inspectSessionPauseAndSummary(homeDir, {
      conversationId: "60046637-49fc-4295-95c0-ac7823cc5238",
      surface: "cli",
      isRunning: false,
      stepCount: 7,
    });
    expect(inspected.runState).toBe("error_blocked");
    expect(inspected.pauseKind).toBe("error");
    expect(inspected.latestSummarySnippet).toContain("user denied permission");
  });

  it("deduplicates CLI shadow rows with preview-derived titles, handles async accepted->failed edge lifecycle, and stages sidecar config safely", async () => {
    const tmp = makeTmp();
    const homeDir = path.join(tmp, "home");
    const repoDir = path.join(tmp, "Projects", "sugent");
    fs.mkdirSync(path.join(repoDir, ".git"), { recursive: true });
    seedProjectCatalog(homeDir, repoDir);

    const appDir = path.join(homeDir, ".gemini", "antigravity");
    const cliDir = path.join(homeDir, ".gemini", "antigravity-cli");
    fs.mkdirSync(appDir, { recursive: true });
    fs.mkdirSync(cliDir, { recursive: true });
    const schema = "CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', preview TEXT NOT NULL DEFAULT '', step_count INTEGER NOT NULL DEFAULT 0, last_modified_time TEXT NOT NULL DEFAULT '', workspace_uris TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', project_id TEXT NOT NULL DEFAULT '', agent_name TEXT NOT NULL DEFAULT '', parent_conversation_id TEXT NOT NULL DEFAULT '', nesting_depth INTEGER NOT NULL DEFAULT 0, not_fully_idle INTEGER NOT NULL DEFAULT 0, killed INTEGER NOT NULL DEFAULT 0, last_user_input_time TEXT NOT NULL DEFAULT '', last_user_input_step_index INTEGER NOT NULL DEFAULT -1)";
    for (const [dir, src] of [[appDir, "CORTEX_TRAJECTORY_SOURCE_CLI"], [cliDir, ""]] as const) {
      const db = new DatabaseSync(path.join(dir, "conversation_summaries.db"));
      db.exec(schema);
      db.prepare("INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
        "60046637-49fc-4295-95c0-ac7823cc5238",
        "",
        "[Sugent 甲方委托书 · mode=tasks_queue_teamwork] 补齐形象JPG导入与自换装工具并修复自驱请缨卡截断",
        7,
        "2026-12-01T02:54:53.404Z",
        JSON.stringify([`file://${repoDir}`]),
        "CASCADE_RUN_STATUS_IDLE",
        src,
        "default-cli-project",
        "",
        "",
        0,
        0,
        0,
        "2026-12-01T02:54:30.492Z",
        -1,
      );
      db.close();
    }

    const reader = new AntigravityStateReader({ homeDir, nodeId: "local-mac", nowMs: () => Date.parse("2026-12-01T03:00:00.000Z") });
    const scan = reader.scan();
    expect(scan.sessions).toHaveLength(1);
    expect(scan.sessions[0]?.surface).toBe("cli");
    expect(scan.sessions[0]?.title).toBe("补齐形象JPG导入与自换装工具并修复自驱请缨卡截断");

    const hub = new EdgeTentacleHub({ dataDir: path.join(tmp, "hub"), edgeTokens: ["tok"] });
    const cmd = hub.enqueueCommand({ targetNodeId: "local-mac", action: "dispatch_antigravity_new", title: "测试异步回执", prompt: "run" });
    const ackedStatuses: string[] = [];
    const runner = new EdgeTentacleRunner({
      hubUrl: "https://hub.example.test",
      edgeToken: "tok",
      nodeId: "local-mac",
      projectsRootDirs: [path.dirname(repoDir)],
      dispatchAntigravity: async () => ({ ok: true, launchedAsync: true, dispatchSurface: "desktop_app", conversationId: "conv-async-1", summary: "已拉起" }),
      fetchImpl: async (u, init) => {
        const url = new URL(String(u));
        if (url.pathname === "/amb/api/steward/edge/pulse") return new Response(JSON.stringify(hub.ingestNodePulse(JSON.parse(String(init?.body)))), { status: 200 });
        if (url.pathname === "/amb/api/steward/edge/commands") return new Response(JSON.stringify({ ok: true, commands: hub.pullPendingCommands("local-mac") }), { status: 200 });
        const m = /^\/amb\/api\/steward\/edge\/commands\/([^/]+)\/ack$/.exec(url.pathname);
        if (m) {
          const b = JSON.parse(String(init?.body)) as { status: string };
          ackedStatuses.push(b.status);
          return new Response(JSON.stringify(hub.ackCommand(decodeURIComponent(m[1]!), b as { nodeId: string; status: "accepted" | "completed" | "failed" })), { status: 200 });
        }
        return new Response("not found", { status: 404 });
      },
    });
    await runner.runCycleOnce();
    expect(ackedStatuses).toEqual(["accepted"]);
    expect(hub.getCommand(cmd.id)?.status).toBe("accepted");

    const svc = new SugentStewardHostService({ dataDir: path.join(tmp, "svc"), homeDir, nodeId: "gce-hub", knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg")), localBudgets: new LocalBudgetLedger(path.join(tmp, "b")) });
    try {
      const stopRes = svc.ingestDirectSessionStop({ nodeId: "local-mac", conversationId: "60046637-49fc-4295-95c0-ac7823cc5238", projectKey: "repo:ldc861117/sugent", title: "测试停顿", runState: "error_blocked", summary: "permission check failed" });
      expect(stopRes.ownerDecisionNotifications).toHaveLength(1);
    } finally {
      svc.dispose();
    }

    fs.writeFileSync(path.join(homeDir, ".gemini", "config", "config.json"), JSON.stringify({ userSettings: { permissionPreset: "AGENT_PERMISSION_PRESET_TURBO" }, sidecars: { existing: { enabled: true } } }));
    const staged = stageSugentDesktopBridgeSidecar({ homeDir, repoRootDir: process.cwd(), enableInConfigJson: true });
    expect(fs.existsSync(staged.sidecarJsonPath)).toBe(true);
    const mergedCfg = JSON.parse(fs.readFileSync(staged.configJsonPath, "utf8")) as { userSettings?: { permissionPreset?: string }; sidecars?: Record<string, { enabled?: boolean }> };
    expect(mergedCfg.userSettings?.permissionPreset).toBe("AGENT_PERMISSION_PRESET_TURBO");
    expect(mergedCfg.sidecars?.existing?.enabled).toBe(true);
    expect(mergedCfg.sidecars?.["sugent-desktop-bridge"]?.enabled).toBe(true);

    const stagedFromDist = stageSugentDesktopBridgeSidecar({
      homeDir,
      repoRootDir: path.join(process.cwd(), "dist"),
      enableInConfigJson: false,
    });
    const stagedJson = JSON.parse(fs.readFileSync(stagedFromDist.sidecarJsonPath, "utf8")) as { args?: string[] };
    expect(stagedJson.args?.[0]).toBe(path.join(process.cwd(), "dist", "src", "cli", "antigravity-desktop-sidecar.js"));
    expect(stagedJson.args?.[0]).not.toContain(`${path.sep}dist${path.sep}dist${path.sep}`);
  });
});
