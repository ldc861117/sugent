import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AntigravityDispatcher,
  LocalBudgetLedger,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  createExecFileAgyCliRunner,
  decideExecutionEnvironment,
  isCloudTargetNodeId,
  parseAgyStreamFinalOutcome,
  parseRemoteProjectMap,
  resolveRemoteProjectBinding,
  type AgyCliRunParams,
  type OpsStewardProjectItem,
} from "../src/sugent/index.js";
import { LiveTurns } from "../src/web/live.js";
import { DEFAULT_STOP_REQUEST_TIMEOUT_MS, DEFAULT_STOP_SETTLE_TIMEOUT_MS } from "../ui/lib/chat-outbox.js";

describe("Antigravity Local/Cloud Dispatch & Stop-Hang Regression Guards", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const makeTmp = (prefix = "sugent-disp-stop-") => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    dirs.push(d);
    return d;
  };

  it("uses standalone agy CLI for local start/resume when ANTIGRAVITY_LS_ADDRESS is absent (launchd daemon)", async () => {
    const tmp = makeTmp();
    const repoDir = path.join(tmp, "sugent");
    fs.mkdirSync(repoDir, { recursive: true });
    const calls: AgyCliRunParams[] = [];

    const disp = new AntigravityDispatcher({
      homeDir: tmp,
      env: {}, // launchd environment without ANTIGRAVITY_LS_ADDRESS
      allowedWorkspaceRoots: [tmp],
      agyRunner: {
        async runAgySession(params) {
          calls.push(params);
          return {
            ok: true,
            exitCode: 0,
            launchedAsync: Boolean(params.backgroundStream),
            conversationId: params.conversationId ?? "50a65bfb-0b6e-4e93-bfc9-dd73a1025e65",
            stdout: "",
            stderr: "",
          };
        },
      },
    });

    const started = await disp.startNewSession({
      prompt: "修一下本地派单测试",
      workspacePath: repoDir,
      executionMode: "accept-edits",
      backgroundStream: true,
    });
    expect(started.ok).toBe(true);
    expect(started.executionTarget).toBe("local_antigravity");
    expect(started.launchedAsync).toBe(true);
    expect(started.conversationId).toBe("50a65bfb-0b6e-4e93-bfc9-dd73a1025e65");
    expect(calls[0]).toMatchObject({ remoteAgent: false, cwd: path.resolve(repoDir), mode: "accept-edits", backgroundStream: true });

    const resumed = await disp.resumeSession({
      conversationId: "50a65bfb-0b6e-4e93-bfc9-dd73a1025e65",
      content: "继续跑测试",
      workspacePath: repoDir,
      executionMode: "accept-edits",
      backgroundStream: true,
    });
    expect(resumed.ok).toBe(true);
    expect(resumed.executionTarget).toBe("local_antigravity");
    expect(calls[1]).toMatchObject({
      remoteAgent: false,
      conversationId: "50a65bfb-0b6e-4e93-bfc9-dd73a1025e65",
      cwd: path.resolve(repoDir),
    });
  });

  it("parses real agy 1.5.20 nested stream-json result and step_update payloads accurately", () => {
    const okStream = [
      JSON.stringify({ event: "init", conversation_id: "50a65bfb-0b6e-4e93-bfc9-dd73a1025e65", init: { cwd: "/tmp/repo" } }),
      JSON.stringify({ event: "step_update", step_update: { conversation_id: "50a65bfb-0b6e-4e93-bfc9-dd73a1025e65", step_type: "agent_response", text_delta: "PONG\n" } }),
      JSON.stringify({ event: "result", result: { conversation_id: "50a65bfb-0b6e-4e93-bfc9-dd73a1025e65", status: "SUCCESS", response: "PONG_FINAL\n" } }),
    ].join("\n");
    const parsedOk = parseAgyStreamFinalOutcome(okStream, "", 0);
    expect(parsedOk.ok).toBe(true);
    expect(parsedOk.runState).toBe("idle_completed");
    expect(parsedOk.conversationId).toBe("50a65bfb-0b6e-4e93-bfc9-dd73a1025e65");
    expect(parsedOk.summary).toBe("PONG_FINAL");

    const errStream = JSON.stringify({
      event: "result",
      result: { conversation_id: "50a65bfb-0b6e-4e93-bfc9-dd73a1025e65", status: "FAILED", error: "workspace permission denied" },
    });
    const parsedErr = parseAgyStreamFinalOutcome(errStream, "", 0);
    expect(parsedErr.ok).toBe(false);
    expect(parsedErr.runState).toBe("error_blocked");
    expect(parsedErr.summary).toContain("workspace permission denied");
  });

  it("routes explicit cloud requests and github: keys to antigravity_remote_sandbox even when local-mac is online, and never queues onto ghost gce-remote nodes", async () => {
    expect(isCloudTargetNodeId("gce-remote")).toBe(true);
    expect(isCloudTargetNodeId("cloud-hub")).toBe(true);
    expect(isCloudTargetNodeId("local-mac")).toBe(false);

    const ghProj: OpsStewardProjectItem = {
      projectKey: "github:ldc861117/sugent",
      displayName: "sugent",
      domain: "ai_products",
      tier: 2,
      gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
    };

    const explicitPhrase = decideExecutionEnvironment({
      requestText: "你也可以试一下安排云端任务，这个我们继续在这里诊断",
      delegationMode: "fast_fix",
      localNodeOnline: true,
      matchedProjects: [ghProj],
      nowIso: "2026-11-30T13:00:00+08:00",
    });
    expect(explicitPhrase.target).toBe("antigravity_remote_sandbox");
    expect(explicitPhrase.reasonCode).toBe("explicit_cloud_request");
    expect(explicitPhrase.remoteProject).toBe("ldc861117/sugent");

    const negatedPhrase = decideExecutionEnvironment({
      requestText: "不要走云端，直接在本地跑单测",
      delegationMode: "fast_fix",
      localNodeOnline: true,
      matchedProjects: [ghProj],
      nowIso: "2026-11-30T13:00:00+08:00",
    });
    expect(negatedPhrase.target).toBe("local_antigravity");

    // 1. When cloud-hub has no agy binary mounted but local-mac IS online, passing targetNodeId="gce-remote"
    // must enqueue onto online local-mac with executionTarget="antigravity_remote_sandbox" (never ghost node "gce-remote")
    const tmp1 = makeTmp("sugent-cloud-relay-1-");
    const svcNoHubAgy = new SugentStewardHostService({
      dataDir: tmp1,
      homeDir: tmp1,
      nodeId: "gce-hub",
      remoteLauncherAvailable: false,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp1, "kg")),
      localBudgets: new LocalBudgetLedger(tmp1),
      nowIso: () => "2026-11-30T13:05:00+08:00",
    });
    try {
      svcNoHubAgy.ingestEdgeNodePulse({ nodeId: "local-mac", atIso: "2026-11-30T13:04:50+08:00", projects: [ghProj] });
      const res = await svcNoHubAgy.executeDshStewardFleetOp({
        op: "dispatch_coding",
        isGroup: false,
        args: { projectQuery: "sugent", targetNodeId: "gce-remote", title: "测试云端派单", prompt: "试一下云端任务" },
      });
      expect(res.ok).toBe(true);
      expect((res.command as { targetNodeId: string; executionTarget?: string }).targetNodeId).toBe("local-mac");
      expect((res.command as { executionTarget?: string }).executionTarget).toBe("antigravity_remote_sandbox");
    } finally {
      svcNoHubAgy.dispose();
    }

    // 2. When cloud-hub direct agy fails (e.g. unauthed) and local-mac is online, relay onto local-mac automatically
    const tmp2 = makeTmp("sugent-cloud-relay-2-");
    const svcFailHubAgy = new SugentStewardHostService({
      dataDir: tmp2,
      homeDir: tmp2,
      nodeId: "gce-hub",
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp2, "kg")),
      localBudgets: new LocalBudgetLedger(tmp2),
      nowIso: () => "2026-11-30T13:05:00+08:00",
      agyRunner: {
        async runAgySession() {
          return { ok: false, exitCode: 2, stdout: "", stderr: "authentication required" };
        },
      },
    });
    try {
      svcFailHubAgy.ingestEdgeNodePulse({ nodeId: "local-mac", atIso: "2026-11-30T13:04:50+08:00", projects: [ghProj] });
      const res = await svcFailHubAgy.executeDshStewardFleetOp({
        op: "dispatch_coding",
        isGroup: false,
        args: { projectQuery: "sugent", executionTarget: "cloud", title: "云端沙盒验证", prompt: "跑单测" },
      });
      expect(res.ok).toBe(true);
      expect(res.relayedViaEdge).toBe("local-mac");
      expect((res.command as { targetNodeId: string; executionTarget?: string }).targetNodeId).toBe("local-mac");
      expect((res.command as { executionTarget?: string }).executionTarget).toBe("antigravity_remote_sandbox");
    } finally {
      svcFailHubAgy.dispose();
    }
  });

  it("LiveTurns force-completes a wedged stopping turn after stopMaxMs and UI wires bounded stop + second-click force unlock", async () => {
    const live = new LiveTurns(45);
    const convId = "default:web:console";
    const turn = live.start(convId, "default", "卡住的任务", 0);
    const events: Array<[string, unknown]> = [];
    turn.subscribe((ev, data) => events.push([ev, data]));

    expect(live.stop(convId)).toBe(1);
    expect(turn.stopping).toBe(true);
    expect(events[0]?.[0]).toBe("stopping");

    await new Promise((r) => setTimeout(r, 90));
    expect(turn.done).toBe(true);
    expect(live.list(convId)).toHaveLength(0);
    expect(events.some(([ev]) => ev === "error")).toBe(true);

    expect(DEFAULT_STOP_REQUEST_TIMEOUT_MS).toBeGreaterThanOrEqual(3_000);
    expect(DEFAULT_STOP_SETTLE_TIMEOUT_MS).toBeGreaterThanOrEqual(5_000);

    const root = path.resolve(import.meta.dirname, "..");
    const chatSrc = fs.readFileSync(path.join(root, "ui/screens/chat.js"), "utf8");
    const apiSrc = fs.readFileSync(path.join(root, "ui/lib/api.js"), "utf8");
    const hostSrc = fs.readFileSync(path.join(root, "src/agent/host.ts"), "utf8");
    const bridgeSrc = fs.readFileSync(path.join(root, "src/agent/bridge.ts"), "utf8");
    expect(chatSrc).toContain("forceUnlockFollow");
    expect(chatSrc).toContain("armStopSettleGuard");
    expect(chatSrc).toContain("dismissedTurns");
    expect(chatSrc).not.toContain("disabled=${stopping}");
    expect(apiSrc).toContain("Number(opts.timeoutMs) > 0");
    expect(hostSrc).toContain("dsh close timed out; force-killing child");
    expect(bridgeSrc).toContain("SUGENT_LLM_BODY_IDLE_TIMEOUT_MS");
  });

  it("resolves SUGENT_REMOTE_PROJECT_MAP, retries short repo name before failing, and blocks silent blank CLI Project fallback", async () => {
    expect(parseRemoteProjectMap({ SUGENT_REMOTE_PROJECT_MAP: '{"sugent":"proj-uuid-1","org/airtoken":"AirToken Cloud"}' })).toEqual({
      sugent: "proj-uuid-1",
      "org/airtoken": "AirToken Cloud",
    });
    expect(parseRemoteProjectMap({ SUGENT_REMOTE_PROJECT_MAP: "sugent=Sugent Cloud;airtoken=AirToken" })).toEqual({
      sugent: "Sugent Cloud",
      airtoken: "AirToken",
    });

    const mapped = resolveRemoteProjectBinding({
      projectKey: "repo:org/sugent",
      displayName: "sugent",
      remoteProjectSlug: "org/sugent",
      env: { SUGENT_REMOTE_PROJECT_MAP: '{"sugent":"aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"}' },
    });
    expect(mapped).toMatchObject({
      project: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      strictProject: true,
      matchedVia: "env_map",
    });

    const slugOnly = resolveRemoteProjectBinding({
      projectKey: "github:org/sugent",
      displayName: "sugent",
      remoteProjectSlug: "org/sugent",
      env: {},
    });
    expect(slugOnly).toMatchObject({
      project: "org/sugent",
      fallbackProjectNames: ["sugent"],
      strictProject: true,
      matchedVia: "slug",
    });

    const tmp = makeTmp("sugent-remote-proj-");
    const callsLog = path.join(tmp, "calls.log");
    const fakeAgy = path.join(tmp, "fake-agy.mjs");
    fs.writeFileSync(
      fakeAgy,
      `#!/usr/bin/env node
import fs from "node:fs";
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(callsLog)}, JSON.stringify(argv) + "\\n");
const pIdx = argv.indexOf("--project");
const proj = pIdx >= 0 ? argv[pIdx + 1] : "";
if (proj === "sugent") {
  process.stdout.write(JSON.stringify({ conversation_id: "66666666-7777-4888-9999-aaaaaaaaaaaa", result: { status: "SUCCESS", response: "OK" } }) + "\\n");
  process.exit(0);
}
process.stderr.write(\`unknown project: \${proj}\\n\`);
process.exit(3);
`,
      { mode: 0o755 },
    );

    const runner = createExecFileAgyCliRunner(fakeAgy, { handshakeTimeoutMs: 500, maxTurnTimeoutMs: 10_000 });
    // 1. org/sugent misses -> retries short name "sugent" -> hits existing cloud project!
    const okRes = await runner.runAgySession({
      prompt: "check repo",
      remoteAgent: true,
      project: "org/sugent",
      fallbackProjectNames: ["sugent"],
      strictProject: true,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.conversationId).toBe("66666666-7777-4888-9999-aaaaaaaaaaaa");

    // 2. Completely unknown project under strictProject=true MUST NOT strip --project into default CLI Project
    fs.writeFileSync(callsLog, "");
    const strictFail = await runner.runAgySession({
      prompt: "check unknown",
      remoteAgent: true,
      project: "org/nonexistent",
      fallbackProjectNames: ["nonexistent"],
      strictProject: true,
    });
    expect(strictFail.ok).toBe(false);
    expect(strictFail.stderr).toContain("已阻止静默落入空白 CLI Project");
    const calls = fs.readFileSync(callsLog, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain("org/nonexistent");
    expect(calls[1]).toContain("nonexistent");
    expect(calls.every((argv) => argv.includes("--project"))).toBe(true);
  });

  it("PTY driver intercepts agy default CLI Project fallback and dispatch_coding forwards explicit remoteProject", async () => {
    const tmp = makeTmp("sugent-pty-proj-");
    const fakeBin = path.join(tmp, "fake-agy-pty");
    fs.writeFileSync(
      fakeBin,
      `#!/usr/bin/env python3
import sys, time
print('Cloud project "org/ghost" not found, using the default project', flush=True)
time.sleep(5)
`,
      { mode: 0o755 },
    );
    const runner = createExecFileAgyCliRunner(fakeBin, { handshakeTimeoutMs: 4_000, maxTurnTimeoutMs: 10_000 });
    const ptyRes = await runner.runAgySession({
      prompt: "test pty miss",
      remoteAgent: true,
      project: "org/ghost",
      strictProject: true,
      interactivePty: true,
    });
    expect(ptyRes.ok).toBe(false);
    expect(ptyRes.exitCode).toBe(3);
    expect(ptyRes.stderr).toContain("unknown project: org/ghost");
    expect(ptyRes.stderr).toContain("已阻止静默落入空白 CLI Project");

    const agyCalls: AgyCliRunParams[] = [];
    const svc = new SugentStewardHostService({
      dataDir: path.join(tmp, "svc"),
      homeDir: path.join(tmp, "svc"),
      nodeId: "gce-hub",
      knowledgeGraph: new SugentKnowledgeGraph(path.join(tmp, "kg")),
      localBudgets: new LocalBudgetLedger(path.join(tmp, "b")),
      nowIso: () => "2026-11-30T14:15:00+08:00",
      agyRunner: {
        async runAgySession(p) {
          agyCalls.push(p);
          return { ok: true, exitCode: 0, conversationId: "77777777-8888-4999-aaaa-bbbbbbbbbbbb", stdout: "", stderr: "" };
        },
      },
    });
    try {
      svc.ingestEdgeNodePulse({
        nodeId: "local-mac",
        atIso: "2026-11-30T14:14:50+08:00",
        projects: [{ projectKey: "github:org/sugent", displayName: "sugent", domain: "ai_products", tier: 2 }],
      });
      const out = await svc.executeDshStewardFleetOp({
        op: "dispatch_coding",
        isGroup: false,
        args: {
          projectQuery: "sugent",
          executionTarget: "cloud",
          remoteProject: "Sugent Existing Cloud Project",
          title: "指定已有云端项目",
          prompt: "跑一下测试",
        },
      });
      expect(out.ok).toBe(true);
      expect(agyCalls[0]?.project).toBe("Sugent Existing Cloud Project");
      expect(agyCalls[0]?.strictProject).toBe(true);
    } finally {
      svc.dispose();
    }
  });
});
