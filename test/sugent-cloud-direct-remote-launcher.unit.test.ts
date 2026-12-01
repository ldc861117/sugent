import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AntigravityDispatcher,
  LocalBudgetLedger,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  buildSafeAgyCliArgv,
  createExecFileAgyCliRunner,
  shouldUseInteractivePty,
  type AgyBackgroundCompleteResult,
  type OpsStewardProjectItem,
} from "../src/sugent/index.js";

describe("Wave P7.4 Cloud-Direct Remote Launcher, Async Stream Receipt & Command Observability", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const makeTmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p74-"));
    dirs.push(d);
    return d;
  };

  it("bypasses local workspace whitelist for remoteAgent and enforces remoteOnly lock on local launches", async () => {
    const tmp = makeTmp();
    const allowedRoot = path.join(tmp, "allowed");
    const sidecarsDir = path.join(tmp, "sidecars");
    fs.mkdirSync(allowedRoot, { recursive: true });
    fs.mkdirSync(path.join(sidecarsDir, "only-airtoken"), { recursive: true });
    fs.writeFileSync(
      path.join(sidecarsDir, "only-airtoken", "sidecar.json"),
      JSON.stringify({ workspace_uris: [`file://${allowedRoot}`] }),
    );

    const agyCalls: string[] = [];
    const remoteOnlyDisp = new AntigravityDispatcher({
      sidecarsDir,
      remoteOnly: true,
      agyRunner: {
        async runAgySession(p) {
          agyCalls.push(p.prompt);
          return { ok: true, exitCode: 0, conversationId: "33333333-4444-4555-8666-777777777777", stdout: "", stderr: "" };
        },
      },
    });

    const localBlocked = await remoteOnlyDisp.startNewSession({
      prompt: "run locally",
      workspacePath: allowedRoot,
      remoteAgent: false,
    });
    expect(localBlocked.ok).toBe(false);
    expect(localBlocked.errorCode).toBe("REMOTE_ONLY_ENFORCED");

    const remoteBypass = await remoteOnlyDisp.startNewSession({
      prompt: "run in cloud sandbox",
      workspacePath: path.join(tmp, "unlisted-repo"),
      remoteAgent: true,
    });
    expect(remoteBypass.ok).toBe(true);
    expect(remoteBypass.executionTarget).toBe("antigravity_remote_sandbox");
    expect(agyCalls).toEqual(["run in cloud sandbox"]);
  });

  it("streams async agy launcher without 60s blocking timeout, retries once without unknown --project, and notifies completion", async () => {
    const tmp = makeTmp();
    const argsLogPath = path.join(tmp, "argv.log");
    const fakeAgy = path.join(tmp, "fake-agy.mjs");
    fs.writeFileSync(
      fakeAgy,
      `#!/usr/bin/env node
import fs from "node:fs";
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(argsLogPath)}, JSON.stringify(argv) + "\\n");
if (argv.includes("--project") && argv.includes("missing/proj")) {
  process.stderr.write("error: unknown project missing/proj\\n");
  process.exit(2);
}
process.stdout.write(JSON.stringify({ conversationId: "44444444-5555-4666-8777-888888888888", type: "init" }) + "\\n");
setTimeout(() => {
  process.stdout.write(JSON.stringify({ type: "ask_question", ask_question: { question: "是否保留兼容旧接口？", options: ["保留", "删除"] } }) + "\\n");
  process.exit(0);
}, 120);
`,
      { mode: 0o755 },
    );

    let bgDone: AgyBackgroundCompleteResult | undefined;
    let resolveBg!: () => void;
    const bgPromise = new Promise<void>((r) => {
      resolveBg = r;
    });
    const runner = createExecFileAgyCliRunner(fakeAgy, { handshakeTimeoutMs: 400, maxTurnTimeoutMs: 10_000 });
    const started = await runner.runAgySession({
      prompt: "run remote task",
      remoteAgent: true,
      project: "missing/proj",
      backgroundStream: true,
      onBackgroundComplete: (res) => {
        bgDone = res;
        resolveBg();
      },
    });
    expect(started.ok).toBe(true);
    expect(started.launchedAsync).toBe(true);
    expect(started.conversationId).toBe("44444444-5555-4666-8777-888888888888");

    await bgPromise;
    expect(bgDone?.ok).toBe(true);
    expect(bgDone?.runState).toBe("paused_needs_decision");
    expect(bgDone?.pendingQuestion?.question).toBe("是否保留兼容旧接口？");
    const recordedCalls = fs.readFileSync(argsLogPath, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    expect(recordedCalls).toHaveLength(2);
    expect(recordedCalls[0]).toContain("--project");
    expect(recordedCalls[1]).not.toContain("--project");
  });

  it("dispatches cloud-direct from Hub even when Mac is online, exposes recentCommands, pushes decision-only alerts, and defers honestly when unmounted", async () => {
    const tmp = makeTmp();
    const repoClean: OpsStewardProjectItem = {
      projectKey: "repo:org/sugent",
      displayName: "sugent",
      domain: "ai_products",
      tier: 2,
      gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
    };
    const pushed: string[] = [];
    let savedBgCallback: ((res: AgyBackgroundCompleteResult) => void | Promise<void>) | undefined;

    const svcCloud = new SugentStewardHostService({
      dataDir: path.join(tmp, "cloud"),
      homeDir: path.join(tmp, "cloud"),
      nodeId: "gce-hub",
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg1")),
      localBudgets: new LocalBudgetLedger(path.join(tmp, "b1")),
      nowIso: () => "2026-11-29T12:30:00+08:00",
      notifyOwner: (text) => {
        pushed.push(text);
        return true;
      },
      agyRunner: {
        async runAgySession(p) {
          savedBgCallback = p.onBackgroundComplete;
          return { ok: true, exitCode: 0, launchedAsync: true, conversationId: "55555555-6666-4777-8888-999999999999", stdout: "", stderr: "" };
        },
      },
    });
    svcCloud.ingestEdgeNodePulse({
      nodeId: "local-mac",
      atIso: "2026-11-29T12:29:50+08:00", // local-mac online, yet cloud-direct skips hopping through Mac!
      projects: [repoClean],
    });
    const dispatched = await svcCloud.executeDshStewardFleetOp({
      op: "dispatch_coding",
      isGroup: false,
      args: { projectQuery: "sugent", title: "出门前云端直发", prompt: "我马上出门了，帮我在云端沙盒补全单测" },
    });
    expect(dispatched.ok).toBe(true);
    expect((dispatched.command as { targetNodeId: string }).targetNodeId).toBe("cloud-hub");
    expect(String(dispatched.message)).toContain("云端中枢直发");
    expect(svcCloud.edgeHub.pullPendingCommands("local-mac")).toHaveLength(0);

    const ov1 = await svcCloud.executeDshStewardFleetOp({ op: "overview", isGroup: false, args: { projectQuery: "sugent" } });
    expect(ov1.remoteLauncherReady).toBe(true);
    expect((ov1.recentCommands as Array<{ status: string; conversationId?: string }>)[0]).toMatchObject({
      status: "accepted",
      conversationId: "55555555-6666-4777-8888-999999999999",
    });

    await savedBgCallback?.({
      ok: true,
      exitCode: 0,
      conversationId: "55555555-6666-4777-8888-999999999999",
      runState: "idle_completed",
      summary: "已全绿跑完 P8.1 全部单测",
      stdout: "",
      stderr: "",
    });
    expect(pushed).toHaveLength(1); // Wave P11: dispatched/cloud idle_completed emits 3-line review card
    expect(pushed[0]).toContain("跑完待验收");

    await savedBgCallback?.({
      ok: true,
      exitCode: 0,
      conversationId: "55555555-6666-4777-8888-999999999999",
      runState: "paused_needs_decision",
      summary: "是否公开默认开启记忆映射？",
      pendingQuestion: { question: "是否默认开启记忆映射？", options: ["开启", "仅灰度"] },
      stdout: "",
      stderr: "",
    });
    expect(pushed).toHaveLength(2);
    expect(pushed[1]).toContain("拍板");

    const syn = await svcCloud.executeDshStewardFleetOp({ op: "director_synergy", isGroup: false, args: { subAction: "status" } });
    expect(syn.remoteLauncherReady).toBe(true);
    expect(Array.isArray(syn.recentCommands)).toBe(true);
    svcCloud.dispose();

    const svcUnmounted = new SugentStewardHostService({
      dataDir: path.join(tmp, "unmounted"),
      homeDir: path.join(tmp, "unmounted"),
      nodeId: "gce-hub",
      remoteLauncherAvailable: false,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg2")),
      localBudgets: new LocalBudgetLedger(path.join(tmp, "b2")),
      nowIso: () => "2026-11-29T12:30:00+08:00",
    });
    svcUnmounted.ingestEdgeNodePulse({ nodeId: "local-mac", atIso: "2026-11-29T12:00:00+08:00", projects: [repoClean] });
    const held = await svcUnmounted.executeDshStewardFleetOp({
      op: "dispatch_coding",
      isGroup: false,
      args: { projectQuery: "sugent", title: "未挂载暂存测试", prompt: "云端补单测" },
    });
    expect(held.deferredPendingLauncher).toBe(true);
    expect(String(held.message)).toContain("尚未挂载 agy 发射器");
    svcUnmounted.dispose();
  });

  it("drives --remote-agent with -i inside a real PTY, captures conversation UUID from cli.log, and summarizes clean reply", async () => {
    expect(
      buildSafeAgyCliArgv({ prompt: "fix bug", remoteAgent: true, mode: "accept-edits", interactivePty: true }),
    ).toEqual(["--remote-agent", "--mode", "accept-edits", "-i", "fix bug"]);
    expect(shouldUseInteractivePty("/usr/local/bin/agy", { prompt: "x", remoteAgent: true })).toBe(true);
    expect(shouldUseInteractivePty("/tmp/fake-agy.mjs", { prompt: "x", remoteAgent: true })).toBe(false);

    const tmp = makeTmp();
    const logDir = path.join(tmp, "cli-log");
    fs.mkdirSync(logDir, { recursive: true });
    const fakePtyAgy = path.join(tmp, "fake-pty-agy");
    fs.writeFileSync(
      fakePtyAgy,
      `#!/usr/bin/env python3
import os, sys, time
assert sys.stdin.isatty(), "expected real PTY stdin"
assert "-i" in sys.argv and "-p" not in sys.argv, f"unexpected argv: {sys.argv}"
time.sleep(0.05)
with open(os.path.join(os.environ["SUGENT_AGY_LOG_DIR"], "cli-test.log"), "w") as f:
    f.write("Server: Created conversation 66666666-7777-4888-8999-aaaaaaaaaaaa (backend=BACKEND_TYPE_REMOTE_AICODE)\\n")
    f.write("Sending user message to conversation 66666666-7777-4888-8999-aaaaaaaaaaaa (items=1)\\n")
time.sleep(0.2)
sys.stdout.write("> fix bug\\r\\nPONG_PTY_OK\\r\\n>\\r\\nResume with --remote-agent\\r\\nagy --remote-agent --conversation=66666666-7777-4888-8999-aaaaaaaaaaaa\\r\\n\\x1b[>4m\\x1b[<1u")
sys.stdout.flush()
`,
      { mode: 0o755 },
    );

    const prevLogDir = process.env.SUGENT_AGY_LOG_DIR;
    process.env.SUGENT_AGY_LOG_DIR = logDir;
    try {
      let bgDone: AgyBackgroundCompleteResult | undefined;
      let resolveBg!: () => void;
      const bgPromise = new Promise<void>((r) => {
        resolveBg = r;
      });
      const runner = createExecFileAgyCliRunner(fakePtyAgy, { handshakeTimeoutMs: 2_500, maxTurnTimeoutMs: 10_000 });
      const started = await runner.runAgySession({
        prompt: "fix bug",
        remoteAgent: true,
        mode: "accept-edits",
        backgroundStream: true,
        onBackgroundComplete: (res) => {
          bgDone = res;
          resolveBg();
        },
      });
      expect(started.ok).toBe(true);
      expect(started.launchedAsync).toBe(true);
      expect(started.conversationId).toBe("66666666-7777-4888-8999-aaaaaaaaaaaa");

      await bgPromise;
      expect(bgDone?.ok).toBe(true);
      expect(bgDone?.runState).toBe("idle_completed");
      expect(bgDone?.conversationId).toBe("66666666-7777-4888-8999-aaaaaaaaaaaa");
      expect(bgDone?.summary).toBe("PONG_PTY_OK");
    } finally {
      if (prevLogDir === undefined) delete process.env.SUGENT_AGY_LOG_DIR;
      else process.env.SUGENT_AGY_LOG_DIR = prevLogDir;
    }
  });
});
