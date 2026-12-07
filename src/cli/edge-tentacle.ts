#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AntigravityStateReader } from "../sugent/antigravity-bridge.js";
import { stageSugentDesktopBridgeSidecar } from "../sugent/antigravity-desktop-bridge.js";
import { AntigravityDispatcher } from "../sugent/antigravity-dispatcher.js";
import { CausalLedger } from "../sugent/causal-ledger.js";
import {
  EdgeTentacleRunner,
  confirmRepoStatusMarkdownFile,
  probeLocalHostPresence,
  readSanitizedGovernanceDocFromRepo,
  scanLocalProjectsForEdge,
  type EdgeProjectPulseItem,
  type EdgeQueuedCommand,
} from "../sugent/edge-tentacle-hub.js";

export interface EdgeTentacleCliConfig {
  hubUrl: string;
  edgeToken: string;
  nodeId: string;
  projectsDirs: string[];
  intervalSec: number;
  once: boolean;
  dryRunScan: boolean;
  installDesktopSidecar?: boolean;
  envFile?: string;
}

export interface EdgeTentacleRuntimeDeps {
  homeDir?: string;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  createRunner?: (cfg: EdgeTentacleCliConfig) => {
    runOnce: () => Promise<unknown>;
    start?: () => void;
    stop?: () => void;
  };
}

function expandHome(raw: string, homeDir: string): string {
  if (raw === "~") return homeDir;
  if (raw.startsWith("~/")) return path.join(homeDir, raw.slice(2));
  return raw;
}

function loadDotEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!filePath || !fs.existsSync(filePath)) return out;
  try {
    for (const rawLine of fs.readFileSync(filePath, "utf8").split("\n")) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith("'") && val.endsWith("'") && val.length >= 2) ||
        (val.startsWith('"') && val.endsWith('"') && val.length >= 2)
      ) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
  } catch {
    return out;
  }
  return out;
}

export function parseEdgeTentacleCliConfig(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
  homeDir = os.homedir(),
): EdgeTentacleCliConfig {
  let flagHubUrl = "";
  let flagToken = "";
  let flagNodeId = "";
  let flagInterval = "";
  let flagEnvFile = "";
  const flagProjectsDirs: string[] = [];
  let once = false;
  let dryRunScan = false;
  let installDesktopSidecar = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--once") once = true;
    else if (arg === "--dry-run-scan") dryRunScan = true;
    else if (arg === "--install-desktop-sidecar") installDesktopSidecar = true;
    else if (arg === "--hub-url" && argv[i + 1]) {
      flagHubUrl = argv[i + 1]!;
      i += 1;
    } else if (arg === "--token" && argv[i + 1]) {
      flagToken = argv[i + 1]!;
      i += 1;
    } else if (arg === "--node-id" && argv[i + 1]) {
      flagNodeId = argv[i + 1]!;
      i += 1;
    } else if (arg === "--projects-dir" && argv[i + 1]) {
      flagProjectsDirs.push(argv[i + 1]!);
      i += 1;
    } else if (arg === "--interval-sec" && argv[i + 1]) {
      flagInterval = argv[i + 1]!;
      i += 1;
    } else if (arg === "--env-file" && argv[i + 1]) {
      flagEnvFile = argv[i + 1]!;
      i += 1;
    }
  }

  const resolvedEnvFile = flagEnvFile ? expandHome(flagEnvFile, homeDir) : (env.SUGENT_ENV_FILE ? expandHome(env.SUGENT_ENV_FILE, homeDir) : undefined);
  const fileVars = resolvedEnvFile ? loadDotEnvFile(resolvedEnvFile) : {};
  const merged = (k: string): string => String(env[k] ?? fileVars[k] ?? "").trim();

  const hubUrl = (flagHubUrl || merged("SUGENT_HUB_URL")).replace(/\/+$/, "");
  const edgeToken = flagToken || merged("SUGENT_EDGE_TOKEN");
  const defaultHost = os.hostname().toLowerCase().replace(/\.local$/i, "").replace(/[^a-z0-9._-]+/g, "-") || "local-mac";
  const nodeId = flagNodeId || merged("SUGENT_NODE_ID") || defaultHost;

  const rawDirs =
    flagProjectsDirs.length > 0
      ? flagProjectsDirs
      : merged("SUGENT_PROJECTS_DIRS")
          .split(/[:,]/)
          .map((s) => s.trim())
          .filter(Boolean);
  const projectsDirs = (rawDirs.length > 0 ? rawDirs : [path.join(homeDir, "Projects")]).map((p) =>
    path.resolve(expandHome(p, homeDir)),
  );

  const parsedInterval = Number.parseInt(flagInterval || merged("SUGENT_EDGE_INTERVAL_SEC") || "15", 10);
  const intervalSec = Math.max(10, Number.isFinite(parsedInterval) ? parsedInterval : 15);

  if (!dryRunScan && !installDesktopSidecar && (!hubUrl || !edgeToken)) {
    throw new Error("Missing SUGENT_HUB_URL or SUGENT_EDGE_TOKEN (or pass --dry-run-scan for local check).");
  }

  return {
    hubUrl,
    edgeToken,
    nodeId,
    projectsDirs,
    intervalSec,
    once,
    dryRunScan,
    ...(installDesktopSidecar ? { installDesktopSidecar: true } : {}),
    ...(resolvedEnvFile ? { envFile: resolvedEnvFile } : {}),
  };
}

function resolveHintPath(hint: string, projectsDirs: readonly string[]): string | undefined {
  const clean = hint.trim();
  if (!clean) return undefined;
  const short = clean.split(/[/:]/).pop();
  for (const root of projectsDirs) {
    const byHint = path.join(root, path.basename(clean));
    if (fs.existsSync(byHint)) return byHint;
    if (short && fs.existsSync(root)) {
      const match = fs.readdirSync(root).find((e) => e.toLowerCase() === short.toLowerCase());
      if (match) return path.join(root, match);
    }
  }
  return undefined;
}

function resolveWorkspacePathForCommand(cmd: EdgeQueuedCommand, projectsDirs: readonly string[]): string | undefined {
  if (cmd.workspaceHint) {
    const resolved = resolveHintPath(cmd.workspaceHint, projectsDirs);
    if (resolved) return resolved;
  }
  if (cmd.projectKey) {
    const resolved = resolveHintPath(cmd.projectKey, projectsDirs);
    if (resolved) return resolved;
  }
  return projectsDirs[0];
}

export async function runEdgeTentacleMain(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
  deps: EdgeTentacleRuntimeDeps = {},
): Promise<{
  exitCode: number;
  mode: "dry-run-scan" | "install-desktop-sidecar" | "once" | "daemon";
  config: EdgeTentacleCliConfig;
  projects?: EdgeProjectPulseItem[];
}> {
  const homeDir = deps.homeDir ?? os.homedir();
  const out = deps.stdout ?? ((line: string) => console.log(line));
  const errOut = deps.stderr ?? ((line: string) => console.error(line));
  const cfg = parseEdgeTentacleCliConfig(argv, env, homeDir);

  if (cfg.installDesktopSidecar) {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    const repoRootDir =
      [
        path.resolve(moduleDir, "../.."),
        path.resolve(moduleDir, "../../.."),
        path.resolve(moduleDir, "../../../.."),
      ].find((cand) => fs.existsSync(path.join(cand, "package.json"))) ?? path.resolve(moduleDir, "../..");
    const staged = stageSugentDesktopBridgeSidecar({
      homeDir,
      repoRootDir,
      enableInConfigJson: true,
    });
    out(JSON.stringify({ ok: true, mode: "install-desktop-sidecar", ...staged }, null, 2));
    return { exitCode: 0, mode: "install-desktop-sidecar", config: cfg };
  }

  const stateReader = new AntigravityStateReader({
    homeDir,
    nodeId: cfg.nodeId,
    bootstrappedAtMs: Date.now() - 48 * 3_600_000,
    cutoverHours: 48,
  });

  if (cfg.dryRunScan) {
    const scan = stateReader.scan();
    const projects = scanLocalProjectsForEdge({
      projectsRootDirs: cfg.projectsDirs,
      homeDir,
      nodeId: cfg.nodeId,
      sessions: scan.sessions,
    });
    out(
      JSON.stringify(
        {
          ok: true,
          mode: "dry-run-scan",
          nodeId: cfg.nodeId,
          projectCount: projects.length,
          projects,
        },
        null,
        2,
      ),
    );
    return { exitCode: 0, mode: "dry-run-scan", config: cfg, projects };
  }

  const ledgerDir = path.join(homeDir, ".config", "sugent", "edge-ledger");
  const fileVars = cfg.envFile ? loadDotEnvFile(cfg.envFile) : {};
  const runtimeEnv: NodeJS.ProcessEnv = { ...fileVars, ...env };
  const dispatcher = new AntigravityDispatcher({
    homeDir,
    causalLedger: new CausalLedger(ledgerDir),
    sidecarsDir: path.join(homeDir, ".gemini", "config", "sidecars"),
    allowedWorkspaceRoots: cfg.projectsDirs,
    env: runtimeEnv,
  });

  const awayIdleThresholdMs =
    Math.max(10, Number.parseInt(runtimeEnv.SUGENT_AWAY_IDLE_SEC || "180", 10) || 180) * 1_000;

  const postRemoteSessionStop = async (cmd: EdgeQueuedCommand, bg: {
    ok: boolean;
    conversationId?: string;
    runState: "idle_completed" | "paused_needs_decision" | "error_blocked";
    summary: string;
    pendingQuestion?: { question: string; options: string[] };
  }) => {
    const headers = {
      "content-type": "application/json",
      authorization: `Bearer ${cfg.edgeToken}`,
      "x-sugent-edge-token": cfg.edgeToken,
    };
    const terminalStatus = bg.ok && bg.runState !== "error_blocked" ? "completed" : "failed";
    try {
      await fetch(`${cfg.hubUrl}/amb/api/steward/edge/commands/${encodeURIComponent(cmd.id)}/ack`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          nodeId: cfg.nodeId,
          status: terminalStatus,
          summary: bg.summary,
          ...(bg.conversationId ? { conversationId: bg.conversationId } : {}),
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      /* ignore transient network error from terminal ack */
    }
    try {
      await fetch(`${cfg.hubUrl}/amb/api/steward/edge/session-stop`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          nodeId: cfg.nodeId,
          conversationId: bg.conversationId || cmd.id,
          projectKey: cmd.projectKey || `local:${cfg.nodeId}:${cmd.workspaceHint || "remote"}`,
          ...(cmd.workspaceHint ? { projectDisplayName: cmd.workspaceHint } : {}),
          title: cmd.title,
          stepCount: 1,
          runState: bg.runState,
          summary: bg.summary,
          ...(bg.pendingQuestion ? { pendingQuestion: bg.pendingQuestion } : {}),
          ownerAwayFromDesk: probeLocalHostPresence({ awayIdleThresholdMs }).ownerAwayFromDesk,
          viewedInWindow: false,
          unviewedGraceMs: 0,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      /* ignore transient network error from background callback */
    }
  };

  let lastHealthy: boolean | null = null;
  const runner = deps.createRunner
    ? deps.createRunner(cfg)
    : new EdgeTentacleRunner({
        hubUrl: cfg.hubUrl,
        edgeToken: cfg.edgeToken,
        nodeId: cfg.nodeId,
        projectsRootDirs: cfg.projectsDirs,
        homeDir,
        intervalMs: cfg.intervalSec * 1_000,
        probeHostPresence: () => probeLocalHostPresence({ awayIdleThresholdMs }),
        scanSessions: () => stateReader.scan().sessions,
        onCycle: (cycle) => {
          if (cfg.once) return;
          const ts = new Date().toISOString();
          if (cycle.alertsDelivered?.length) {
            for (const a of cycle.alertsDelivered) {
              errOut(`[${ts}] [edge-tentacle:${cfg.nodeId}] ALERT: ${a.title}${a.recoveryCommand ? ` | cmd: ${a.recoveryCommand}` : ""}`);
            }
          }
          if (cycle.errors.length > 0) {
            lastHealthy = false;
            errOut(`[${ts}] [edge-tentacle:${cfg.nodeId}] hub=${cfg.hubUrl} projects=${cycle.projectCount} errors=${cycle.errors.join(" | ")}`);
          } else if (lastHealthy !== true || cycle.commandsExecuted > 0) {
            lastHealthy = true;
            out(`[${ts}] [edge-tentacle:${cfg.nodeId}] connected hub=${cfg.hubUrl} projects=${cycle.projectCount} commands=${cycle.commandsExecuted}`);
          }
        },
        dispatchAntigravity: async (cmd) => {
          const prompt = cmd.prompt || cmd.summary || cmd.title;
          const isRemote = cmd.executionTarget === "antigravity_remote_sandbox";
          const executionMode = cmd.delegationMode === "native_plan" ? "plan" : "accept-edits";
          const ws = resolveWorkspacePathForCommand(cmd, cfg.projectsDirs);
          if (cmd.action === "dispatch_antigravity_resume" && cmd.conversationId) {
            const res = await dispatcher.resumeSession({
              conversationId: cmd.conversationId,
              content: prompt,
              title: cmd.title,
              ...(!isRemote && ws ? { workspacePath: ws } : {}),
              ...(cmd.projectKey ? { projectKey: cmd.projectKey } : {}),
              ...(cmd.workspaceHint ? { workspaceHint: cmd.workspaceHint } : {}),
              ...(isRemote ? { remoteAgent: true } : {}),
              ...(cmd.remoteProject ? { remoteProject: cmd.remoteProject } : {}),
              executionMode,
              backgroundStream: true,
              onBackgroundComplete: (bg) => postRemoteSessionStop(cmd, bg),
            });
            const surfaceLabel = isRemote
              ? "云端沙盒"
              : res.dispatchSurface === "desktop_app"
                ? `${cfg.nodeId} Antigravity 桌面端`
                : `${cfg.nodeId} 本地 agy CLI（桌面桥未连接）`;
            return {
              ok: res.ok,
              summary: res.ok
                ? res.launchedAsync
                  ? `已在${surfaceLabel}续传会话 ${res.conversationId ?? cmd.conversationId}`
                  : `已唤醒会话 ${cmd.conversationId.slice(0, 8)}`
                : (res.message ?? res.errorCode ?? "resume_failed"),
              conversationId: res.conversationId ?? cmd.conversationId,
              ...(res.launchedAsync ? { launchedAsync: true } : {}),
              ...(res.dispatchSurface ? { dispatchSurface: res.dispatchSurface } : {}),
            };
          }
          const additionalWorkspacePaths = (cmd.additionalWorkspaceHints ?? [])
            .map((h) => resolveHintPath(h, cfg.projectsDirs))
            .filter((p): p is string => Boolean(p) && p !== ws);
          const res = await dispatcher.startNewSession({
            prompt,
            title: cmd.title,
            ...(ws ? { workspacePath: ws } : {}),
            ...(additionalWorkspacePaths.length > 0 ? { additionalWorkspacePaths } : {}),
            ...(cmd.projectKey ? { projectKey: cmd.projectKey } : {}),
            ...(cmd.workspaceHint ? { workspaceHint: cmd.workspaceHint } : {}),
            executionMode,
            ...(isRemote ? { remoteAgent: true } : {}),
            backgroundStream: true,
            onBackgroundComplete: (bg) => postRemoteSessionStop(cmd, bg),
            ...(cmd.remoteProject ? { remoteProject: cmd.remoteProject } : {}),
          });
          const surfaceLabel = isRemote
            ? "Antigravity Remote 云端沙盒"
            : res.dispatchSurface === "desktop_app"
              ? `${cfg.nodeId} Antigravity 桌面端`
              : `${cfg.nodeId} 本地 agy CLI（桌面桥未连接）`;
          return {
            ok: res.ok,
            summary: res.ok
              ? res.launchedAsync
                ? `已在 ${surfaceLabel} 拉起后台异步执行`
                : `已在 ${surfaceLabel} 启动新会话`
              : (res.message ?? res.errorCode ?? "start_failed"),
            ...(res.conversationId ? { conversationId: res.conversationId } : {}),
            ...(res.launchedAsync ? { launchedAsync: true } : {}),
            ...(res.dispatchSurface ? { dispatchSurface: res.dispatchSurface } : {}),
          };
        },
        readRepoDoc: async (cmd) => {
          const ws = resolveWorkspacePathForCommand(cmd, cfg.projectsDirs);
          if (!ws) return { ok: false, summary: "WORKSPACE_NOT_FOUND" };
          const readRes = readSanitizedGovernanceDocFromRepo(ws, cmd.docPath ?? "ROADMAP.md");
          if (!readRes.ok || !readRes.content) {
            return { ok: false, summary: readRes.errorCode ?? "DOC_READ_FAILED" };
          }
          return {
            ok: true,
            summary: `已读取 ${readRes.docPath}`,
            docPath: readRes.docPath,
            docContent: readRes.content,
          };
        },
        confirmRepoStatus: async (cmd) => {
          const ws = resolveWorkspacePathForCommand(cmd, cfg.projectsDirs);
          if (!ws) return { ok: false, summary: "WORKSPACE_NOT_FOUND" };
          const out = confirmRepoStatusMarkdownFile(ws, {
            confirmedBy: "owner@wechat",
            confirmedAtIso: new Date().toISOString(),
          });
          return {
            ok: out.ok,
            summary: out.ok
              ? `已确认 ${path.basename(ws)} STATUS.md（提取 ${out.extractedHumanTodos.length} 条真人待办）`
              : (out.error ?? "CONFIRM_STATUS_FAILED"),
          };
        },
      });

  if (cfg.once) {
    const res = await runner.runOnce();
    out(JSON.stringify(res));
    return { exitCode: 0, mode: "once", config: cfg };
  }

  out(`[${new Date().toISOString()}] [edge-tentacle:${cfg.nodeId}] starting daemon -> ${cfg.hubUrl} (interval=${cfg.intervalSec}s)`);
  (runner as { start?: (opts?: { keepAlive?: boolean }) => void }).start?.({ keepAlive: true });
  await new Promise<void>((resolve) => {
    const onStop = () => {
      runner.stop?.();
      process.off("SIGINT", onStop);
      process.off("SIGTERM", onStop);
      resolve();
    };
    process.on("SIGINT", onStop);
    process.on("SIGTERM", onStop);
  });
  return { exitCode: 0, mode: "daemon", config: cfg };
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  runEdgeTentacleMain(process.argv.slice(2)).catch((err) => {
    console.error(`[edge-tentacle] ${(err as Error).message}`);
    process.exit(1);
  });
}
