import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { looksSecret } from "../agent/memory.js";
import { inspectSessionPauseAndSummary } from "./antigravity-artifacts.js";
import type { ProjectPrivacyRegistry } from "./antigravity-bridge.js";
import {
  createDesktopBridgeClient,
  resolveLocalAntigravityProjectMatch,
  type DesktopBridgeClient,
} from "./antigravity-desktop-bridge.js";
export type PrivacySovereigntyTier = "local_only" | "metadata_only" | "summary_allowed";
import type { CausalLedger } from "./causal-ledger.js";
import { DEFAULT_MAX_HOPS, deriveChildTriggerHop, evaluatePersonalTrigger } from "./kernel.js";
import type { PersonalTrigger } from "./types.js";

export interface AgentApiMetadataResult {
  exists: boolean;
  killed?: boolean;
  rootConversationId?: string;
  parentConversationId?: string;
  nestingDepth?: number;
  workspaceUris?: string[];
}

export type AgyExecutionMode = "accept-edits" | "auto" | "plan";

export interface AgyBackgroundCompleteResult {
  ok: boolean;
  exitCode: number;
  conversationId?: string;
  runState: "idle_completed" | "paused_needs_decision" | "error_blocked";
  summary: string;
  pendingQuestion?: { question: string; options: string[] };
  stdout: string;
  stderr: string;
}

export interface AgyCliRunParams {
  prompt: string;
  conversationId?: string;
  remoteAgent?: boolean;
  project?: string;
  fallbackProjectNames?: readonly string[];
  strictProject?: boolean;
  mode?: AgyExecutionMode;
  model?: string;
  cwd?: string;
  addDirs?: readonly string[];
  settings?: Record<string, unknown>;
  outputFormat?: "json" | "stream-json";
  interactivePty?: boolean;
  backgroundStream?: boolean;
  onBackgroundComplete?: (res: AgyBackgroundCompleteResult) => void | Promise<void>;
}

export interface AgyCliRunner {
  runAgySession(params: AgyCliRunParams): Promise<{
    ok: boolean;
    exitCode: number;
    conversationId?: string;
    launchedAsync?: boolean;
    stdout: string;
    stderr: string;
  }>;
}

export interface AgentApiRunner {
  getConversationMetadata(conversationId: string): Promise<AgentApiMetadataResult>;
  sendMessage(params: { recipientId: string; content: string; title?: string }): Promise<{ ok: boolean; exitCode: number; stdout?: string; stderr?: string }>;
  newConversation(params: {
    prompt: string;
    model?: "flash_lite" | "flash" | "pro" | string;
    title?: string;
    profile?: string;
    cwd?: string;
  }): Promise<{ conversationId?: string; exitCode: number; stdout?: string; stderr?: string }>;
}

function runExecFile(
  binPath: string,
  args: string[],
  timeoutMs = 20_000,
  cwd?: string,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      binPath,
      args,
      { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, ...(cwd ? { cwd } : {}) },
      (err, stdout, stderr) => {
        const code = err && typeof (err as { code?: unknown }).code === "number" ? Number((err as { code: number }).code) : err ? 1 : 0;
        const outStr = String(stdout ?? "");
        const errStr = String(stderr ?? "");
        const fallbackErr = err && !errStr.trim() ? String(err.message || (err as { code?: unknown }).code || "exec_failed") : errStr;
        resolve({ exitCode: code, stdout: outStr, stderr: fallbackErr });
      },
    );
  });
}

export function isTestRuntimeEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.SUGENT_ALLOW_LIVE_AGENTAPI_IN_TEST === "1" || process.env.SUGENT_ALLOW_LIVE_AGENTAPI_IN_TEST === "1") {
    return false;
  }
  return Boolean(
    env.VITEST ||
      env.VITEST_WORKER_ID ||
      env.NODE_ENV === "test" ||
      process.env.VITEST ||
      process.env.VITEST_WORKER_ID ||
      process.env.NODE_ENV === "test" ||
      process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test-")),
  );
}

export function createExecFileAgentApiRunner(
  binPath?: string,
): AgentApiRunner {
  const defaultHostBin = path.join(os.homedir(), ".gemini", "antigravity", "bin", "agentapi");
  const resolvedBin = binPath?.trim() ? binPath.trim() : defaultHostBin;
  const isLiveHostDefault = path.resolve(resolvedBin) === path.resolve(defaultHostBin);
  const blockLiveHostInTest = (): boolean => isLiveHostDefault && isTestRuntimeEnv();

  return {
    async getConversationMetadata(conversationId: string): Promise<AgentApiMetadataResult> {
      if (blockLiveHostInTest()) return { exists: false };
      const res = await runExecFile(resolvedBin, ["get-conversation-metadata", conversationId]);
      if (res.exitCode !== 0 || !res.stdout.trim()) return { exists: false };
      try {
        const parsed = JSON.parse(res.stdout) as {
          response?: { conversationMetadata?: { metadata?: Record<string, unknown> } };
        };
        const meta = parsed.response?.conversationMetadata?.metadata;
        if (!meta) return { exists: false };
        return {
          exists: true,
          ...(typeof meta.rootConversationId === "string" ? { rootConversationId: meta.rootConversationId } : {}),
          ...(typeof meta.parentConversationId === "string" ? { parentConversationId: meta.parentConversationId } : {}),
          ...(typeof meta.nestingDepth === "number" ? { nestingDepth: meta.nestingDepth } : {}),
          ...(Array.isArray(meta.workspaceUris) ? { workspaceUris: meta.workspaceUris.map(String) } : {}),
        };
      } catch {
        return { exists: false };
      }
    },
    async sendMessage(params): Promise<{ ok: boolean; exitCode: number; stdout?: string; stderr?: string }> {
      if (blockLiveHostInTest()) return { ok: false, exitCode: 64, stderr: "live host agentapi blocked in test env" };
      const args = ["send-message", ...(params.title ? [`--title=${params.title}`] : []), params.recipientId, params.content];
      const res = await runExecFile(resolvedBin, args);
      return { ok: res.exitCode === 0, exitCode: res.exitCode, stdout: res.stdout, stderr: res.stderr };
    },
    async newConversation(params): Promise<{ conversationId?: string; exitCode: number; stdout?: string; stderr?: string }> {
      if (blockLiveHostInTest()) return { exitCode: 64, stderr: "live host agentapi blocked in test env" };
      const args = [
        "new-conversation",
        ...(params.model ? [`--model=${params.model}`] : []),
        ...(params.title ? [`--title=${params.title}`] : []),
        ...(params.profile ? [`--profile=${params.profile}`] : []),
        "--",
        params.prompt,
      ];
      const res = await runExecFile(resolvedBin, args, 20_000, params.cwd);
      const idMatch = res.stdout.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      return { ...(idMatch?.[0] ? { conversationId: idMatch[0] } : {}), exitCode: res.exitCode, stdout: res.stdout, stderr: res.stderr };
    },
  };
}
const ALLOWED_AGY_MODES = new Set<AgyExecutionMode>(["accept-edits", "auto", "plan"]);

export function buildSafeAgyCliArgv(params: AgyCliRunParams): string[] {
  const settingsJson = params.settings ? JSON.stringify(params.settings) : undefined;
  const nonPromptInputs = [params.project, params.conversationId, params.model, settingsJson, ...(params.addDirs ?? [])];
  for (const val of nonPromptInputs) {
    if (typeof val === "string" && val.includes("--dangerously-skip-permissions")) {
      throw new Error("Forbidden unsafe CLI flag rejected: --dangerously-skip-permissions");
    }
  }
  const args: string[] = [];
  if (params.remoteAgent) {
    args.push("--remote-agent");
  }
  if (params.project?.trim()) {
    args.push("--project", params.project.trim());
  }
  if (params.conversationId?.trim()) {
    args.push("--conversation", params.conversationId.trim());
  }
  for (const dir of params.addDirs ?? []) {
    if (dir?.trim()) args.push("--add-dir", uriToFsPath(dir));
  }
  if (params.mode) {
    if (!ALLOWED_AGY_MODES.has(params.mode)) {
      throw new Error(`Unsupported agy execution mode: ${String(params.mode)}`);
    }
    args.push("--mode", params.mode);
  }
  if (params.model?.trim()) {
    args.push("--model", params.model.trim());
  }
  if (settingsJson) {
    args.push("--settings", settingsJson);
  }
  if (params.interactivePty) {
    args.push("-i", params.prompt);
    return args;
  }
  const fmt = params.outputFormat === "stream-json" ? "stream-json" : "json";
  args.push("-p", params.prompt, "--output-format", fmt);
  return args;
}

export function resolveLocalAgySessionSettings(
  homeDir: string,
  mode?: AgyExecutionMode,
): Record<string, unknown> | undefined {
  const cliSettingsPath = path.join(homeDir, ".gemini", "antigravity-cli", "settings.json");
  try {
    if (fs.existsSync(cliSettingsPath)) {
      const cliCfg = JSON.parse(fs.readFileSync(cliSettingsPath, "utf8")) as { toolPermission?: unknown };
      if (typeof cliCfg?.toolPermission === "string" && cliCfg.toolPermission.trim()) {
        return undefined;
      }
    }
  } catch {
    /* ignore malformed cli settings */
  }
  const desktopCfgPath = path.join(homeDir, ".gemini", "config", "config.json");
  try {
    if (fs.existsSync(desktopCfgPath)) {
      const raw = JSON.parse(fs.readFileSync(desktopCfgPath, "utf8")) as { userSettings?: Record<string, unknown> };
      const us = raw?.userSettings ?? {};
      if (
        us.permissionPreset === "AGENT_PERMISSION_PRESET_TURBO" ||
        us.autoExecutionPolicy === "CASCADE_COMMANDS_AUTO_EXECUTION_EAGER"
      ) {
        return {
          toolPermission: "always-proceed",
          ...(mode !== "plan" && us.artifactReviewMode === "ARTIFACT_REVIEW_MODE_TURBO"
            ? { artifactReviewPolicy: "always-proceed" }
            : {}),
          ...(us.nonWorkspaceFileAccessPolicy === "AGENT_SETTING_POLICY_ALLOW"
            ? { allowNonWorkspaceAccess: true }
            : {}),
        };
      }
    }
  } catch {
    /* ignore malformed config.json */
  }
  if (mode === "plan") return undefined;
  return {
    enableTerminalSandbox: true,
    toolPermission: "proceed-in-sandbox",
    permissions: {
      allow: [
        "command(git)",
        "command(npm)",
        "command(npx)",
        "command(pnpm)",
        "command(node)",
        "command(python3)",
        "command(uv)",
        "command(gh pr list)",
        "command(gh pr view)",
        "command(gh pr checks)",
      ],
      deny: ["command(rm -rf /)", "command(git push --force)", "command(git reset --hard)"],
    },
  };
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const UNKNOWN_PROJECT_RE = /project.*(?:not found|unknown|invalid)|unknown project|no such project/i;
const FATAL_AUTH_RE = /authentication required|not logged in|unauthorized|invalid.*token|login required/i;

export interface RemoteProjectBinding {
  project?: string;
  fallbackProjectNames: string[];
  strictProject: boolean;
  matchedVia?: "explicit" | "env_map" | "slug";
}

function shortRepoName(raw?: string): string | undefined {
  const clean = String(raw ?? "").trim().replace(/^(?:repo|github):/i, "");
  if (!clean.includes("/")) return undefined;
  const tail = clean.split("/").pop()?.trim();
  return tail && tail !== clean ? tail : undefined;
}

export function parseRemoteProjectMap(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const raw = String(env.SUGENT_REMOTE_PROJECT_MAP ?? "").trim();
  if (!raw) return {};
  const out: Record<string, string> = {};
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        const ck = k.trim().toLowerCase();
        const cv = typeof v === "string" ? v.trim() : "";
        if (ck && cv) out[ck] = cv;
      }
      return out;
    } catch {
      /* fall through to key=value parser */
    }
  }
  for (const seg of raw.split(/[;,]/)) {
    const eq = seg.indexOf("=");
    if (eq <= 0) continue;
    const ck = seg.slice(0, eq).trim().toLowerCase();
    const cv = seg.slice(eq + 1).trim();
    if (ck && cv) out[ck] = cv;
  }
  return out;
}

export function resolveRemoteProjectBinding(input: {
  explicitRemoteProject?: string;
  projectKey?: string;
  displayName?: string;
  workspaceHint?: string;
  remoteProjectSlug?: string;
  env?: NodeJS.ProcessEnv;
}): RemoteProjectBinding {
  const env = input.env ?? process.env;
  const map = parseRemoteProjectMap(env);
  const lookup = (candidate?: string): string | undefined => {
    const clean = String(candidate ?? "").trim();
    if (!clean) return undefined;
    const stripped = clean.replace(/^(?:repo|github):/i, "");
    const tail = shortRepoName(stripped);
    for (const k of [clean, stripped, tail]) {
      if (!k) continue;
      const hit = map[k.toLowerCase()];
      if (hit) return hit;
    }
    return undefined;
  };
  const explicit = input.explicitRemoteProject?.trim();
  if (explicit) {
    const mapped = lookup(explicit);
    if (mapped) return { project: mapped, fallbackProjectNames: [], strictProject: true, matchedVia: "env_map" };
    const tail = shortRepoName(explicit);
    return {
      project: explicit,
      fallbackProjectNames: tail ? [tail] : [],
      strictProject: env.SUGENT_REMOTE_PROJECT_STRICT !== "0",
      matchedVia: "explicit",
    };
  }
  for (const key of [input.projectKey, input.remoteProjectSlug, input.displayName, input.workspaceHint]) {
    const mapped = lookup(key);
    if (mapped) return { project: mapped, fallbackProjectNames: [], strictProject: true, matchedVia: "env_map" };
  }
  const baseSlug = input.remoteProjectSlug?.trim() || input.displayName?.trim() || input.workspaceHint?.trim();
  if (!baseSlug) return { fallbackProjectNames: [], strictProject: env.SUGENT_REMOTE_PROJECT_STRICT === "1" };
  const fallbacks = Array.from(
    new Set(
      [shortRepoName(baseSlug), input.displayName?.trim(), input.workspaceHint?.trim()].filter(
        (v): v is string => Boolean(v && v !== baseSlug),
      ),
    ),
  );
  return {
    project: baseSlug,
    fallbackProjectNames: fallbacks,
    strictProject: env.SUGENT_REMOTE_PROJECT_STRICT !== "0",
    matchedVia: "slug",
  };
}

export function resolveDefaultAgyBinPath(homeDir = os.homedir(), env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.SUGENT_AGY_BIN?.trim();
  if (fromEnv) return fromEnv;
  const candidates = [
    path.join(homeDir, ".gemini", "bin", "agy"),
    "/usr/local/bin/agy",
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0]!;
}

function firstMeaningfulLine(text: string, maxChars = 180): string {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const picked = lines[lines.length - 1] ?? "";
  return picked.length <= maxChars ? picked : `${picked.slice(0, maxChars - 1)}…`;
}

const INTERACTIVE_ASK_CUE_RE =
  /(?:请问|是否(?:需要|同意|批准|保留|采用|继续)|选哪(?:个|一种|项)|哪(?:一种|一个)方案|如何处理|怎么处理|需要你(?:确认|拍板|决定)|请(?:确认|拍板|选择)|希望我|要不要|should\s+i|would\s+you\s+like|which\s+(?:option|approach)|please\s+confirm|do\s+you\s+want\s+me\s+to)/i;
const OPTION_ITEM_RE = /^(?:[1-4][.)、]|[-*]\s*\[?\s*[1-4ABab]\s*\]?|[AB][.)、])\s*(.+)$/;

export function extractTrailingInteractiveQuestion(
  rawText: string,
): { question: string; options: string[] } | undefined {
  const cleanedLines = String(rawText ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("{"));
  if (cleanedLines.length === 0) return undefined;

  const tail = cleanedLines.slice(-10);
  for (let i = tail.length - 1; i >= 0; i--) {
    const line = tail[i]!;
    const explicitMatch = /\[SUGENT_ASK_OWNER\]\s*[:：]\s*(.+)$/i.exec(line);
    if (explicitMatch?.[1]) {
      const rest = explicitMatch[1].trim();
      const parts = rest.split(/\s*\|\s*OPTIONS\s*[:：]\s*/i);
      const q = parts[0]!.trim();
      const inlineOpts = parts[1]
        ? parts[1]
            .split(/\s*\/\s*|\s*;\s*/)
            .map((o) => o.replace(/^[1-4AB][.)、]\s*/i, "").trim())
            .filter(Boolean)
        : [];
      const trailingOpts = tail
        .slice(i + 1)
        .map((l) => OPTION_ITEM_RE.exec(l)?.[1]?.trim() ?? "")
        .filter(Boolean);
      const options = inlineOpts.length > 0 ? inlineOpts : trailingOpts;
      return {
        question: q.slice(0, 220),
        options: options.length > 0 ? options.slice(0, 4) : ["按推荐方案继续", "调整方案", "暂缓停下"],
      };
    }
  }

  let questionIdx = -1;
  for (let i = tail.length - 1; i >= 0; i--) {
    const line = tail[i]!;
    if (/[?？]\s*$/.test(line) && INTERACTIVE_ASK_CUE_RE.test(line)) {
      questionIdx = i;
      break;
    }
  }
  if (questionIdx < 0) return undefined;

  const afterLines = tail.slice(questionIdx + 1);
  const extractedOptions: string[] = [];
  for (const after of afterLines) {
    const m = OPTION_ITEM_RE.exec(after);
    if (m?.[1]) {
      extractedOptions.push(m[1].trim());
    } else if (/^(?:已完成|全部通过|all\s+tests\s+passed|done\.?$)/i.test(after)) {
      return undefined;
    }
  }
  if (afterLines.length > 0 && extractedOptions.length === 0) {
    return undefined;
  }

  return {
    question: tail[questionIdx]!.slice(0, 220),
    options:
      extractedOptions.length > 0
        ? extractedOptions.slice(0, 4)
        : ["同意继续", "修改方案", "暂缓执行"],
  };
}

export function parseAgyStreamFinalOutcome(
  stdout: string,
  stderr: string,
  exitCode: number,
): AgyBackgroundCompleteResult {
  const combined = `${stdout}\n${stderr}`;
  const convMatch = UUID_RE.exec(combined);
  const parsedLines: Array<Record<string, unknown>> = [];
  for (const rawLine of stdout.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      parsedLines.push(obj);
    } catch {
      /* ignore non-json line */
    }
  }
  let convId = convMatch?.[0];
  let assistantText = "";
  let streamedDelta = "";
  let tailText = "";
  let pendingQuestion: { question: string; options: string[] } | undefined;
  let explicitError = "";
  let resultStatusFailed = false;
  let resultStatusWaiting = false;
  let lastToolDeniedMsg = "";
  let sawSuccessfulStepAfterDenial = false;
  const permDeniedRe =
    /soft-denying tool confirmation|permission check failed|user denied permission to run command|CancelCascadeInvocation/i;

  for (const obj of parsedLines) {
    const resObj = obj.result && typeof obj.result === "object" && !Array.isArray(obj.result)
      ? (obj.result as Record<string, unknown>)
      : undefined;
    const stepObj = obj.step_update && typeof obj.step_update === "object" && !Array.isArray(obj.step_update)
      ? (obj.step_update as Record<string, unknown>)
      : undefined;
    const cid =
      obj.conversationId ??
      obj.conversation_id ??
      obj.session_id ??
      obj.sessionId ??
      resObj?.conversation_id ??
      resObj?.conversationId ??
      stepObj?.conversation_id ??
      stepObj?.conversationId;
    if (!convId && typeof cid === "string" && cid.trim()) convId = cid.trim();
    if (typeof obj.result === "string" && obj.result.trim()) assistantText = obj.result.trim();
    else if (resObj) {
      const nestedText = resObj.response ?? resObj.text ?? resObj.message;
      if (typeof nestedText === "string" && nestedText.trim()) assistantText = nestedText.trim();
      if (typeof resObj.error === "string" && resObj.error.trim()) explicitError = resObj.error.trim();
      if (typeof resObj.status === "string" && resObj.status.trim()) {
        const st = resObj.status.trim();
        if (/^WAITING$/i.test(st)) {
          resultStatusWaiting = true;
        } else if (!/^(?:SUCCESS|OK|COMPLETED)$/i.test(st)) {
          resultStatusFailed = true;
          if (!explicitError) explicitError = `agy status ${st}`;
        }
      }
    } else if (stepObj) {
      if (typeof stepObj.text_delta === "string" && stepObj.text_delta) {
        streamedDelta += stepObj.text_delta;
        if (lastToolDeniedMsg) sawSuccessfulStepAfterDenial = true;
      }
      const toolInfo =
        stepObj.tool_info && typeof stepObj.tool_info === "object" && !Array.isArray(stepObj.tool_info)
          ? (stepObj.tool_info as Record<string, unknown>)
          : undefined;
      const rawToolErr = toolInfo?.error;
      const toolErrMsg =
        rawToolErr && typeof rawToolErr === "object" && !Array.isArray(rawToolErr)
          ? String((rawToolErr as Record<string, unknown>).message ?? "")
          : typeof rawToolErr === "string"
            ? rawToolErr
            : "";
      if (toolErrMsg && permDeniedRe.test(toolErrMsg)) {
        lastToolDeniedMsg = toolErrMsg.trim();
        sawSuccessfulStepAfterDenial = false;
      } else if (lastToolDeniedMsg && stepObj.state === "DONE" && stepObj.step_type === "tool" && !toolErrMsg) {
        sawSuccessfulStepAfterDenial = true;
      }
    } else if (typeof obj.text === "string" && obj.text.trim()) assistantText = obj.text.trim();
    else if (typeof obj.message === "string" && obj.message.trim()) assistantText = obj.message.trim();
    if (typeof obj.tail_text === "string" && obj.tail_text.trim()) tailText = obj.tail_text.trim();
    if (typeof obj.error === "string" && obj.error.trim()) explicitError = obj.error.trim();
    const qObj = (obj.ask_question ?? obj.pendingQuestion ?? obj.question) as Record<string, unknown> | string | undefined;
    if (qObj && typeof qObj === "object" && typeof qObj.question === "string") {
      const opts = Array.isArray(qObj.options) ? qObj.options.map(String).filter(Boolean) : [];
      pendingQuestion = { question: qObj.question.trim(), options: opts };
    } else if (typeof obj.type === "string" && /ask_question|question/i.test(obj.type) && typeof qObj === "string") {
      const opts = Array.isArray(obj.options) ? obj.options.map(String).filter(Boolean) : [];
      pendingQuestion = { question: qObj.trim(), options: opts };
    }
  }
  if (!assistantText && streamedDelta.trim()) assistantText = streamedDelta.trim();

  const stderrPermDenied = permDeniedRe.test(stderr);
  const blockedByPermDenial = (Boolean(lastToolDeniedMsg) || stderrPermDenied) && !sawSuccessfulStepAfterDenial;

  if (exitCode !== 0 || resultStatusFailed || blockedByPermDenial) {
    const errDetail =
      explicitError ||
      lastToolDeniedMsg ||
      (stderrPermDenied ? firstMeaningfulLine(stderr) : "") ||
      firstMeaningfulLine(stderr) ||
      assistantText ||
      firstMeaningfulLine(stdout) ||
      (blockedByPermDenial ? "本地无头会话触发工具权限拦截并中止" : `agy exit ${exitCode}`);
    return {
      ok: false,
      exitCode: exitCode !== 0 ? exitCode : 1,
      ...(convId ? { conversationId: convId } : {}),
      runState: "error_blocked",
      summary: errDetail.slice(0, 280),
      stdout,
      stderr,
    };
  }
  if (!pendingQuestion) {
    pendingQuestion = extractTrailingInteractiveQuestion(tailText || assistantText || stdout);
  }
  if (pendingQuestion || resultStatusWaiting) {
    const q = pendingQuestion ?? {
      question: (assistantText || firstMeaningfulLine(stdout) || "会话等待确认或输入").slice(0, 220),
      options: ["同意继续", "修改方案", "暂缓停下"],
    };
    return {
      ok: true,
      exitCode: 0,
      ...(convId ? { conversationId: convId } : {}),
      runState: "paused_needs_decision",
      summary: q.question,
      pendingQuestion: q,
      stdout,
      stderr,
    };
  }
  const summary = assistantText || firstMeaningfulLine(stdout) || "Antigravity Remote 云端回合已完成";
  return {
    ok: true,
    exitCode: 0,
    ...(convId ? { conversationId: convId } : {}),
    runState: "idle_completed",
    summary: summary.slice(0, 280),
    stdout,
    stderr,
  };
}

const AGY_PTY_DRIVER_PY = String.raw`import fcntl, glob, json, os, pty, re, select, signal, struct, sys, termios, time
agy_bin, agy_args = sys.argv[1], sys.argv[2:]
cli_dir = os.environ.get("SUGENT_AGY_LOG_DIR") or os.path.join(os.path.expanduser("~"), ".gemini", "antigravity-cli", "log")
before_logs = set(glob.glob(os.path.join(cli_dir, "cli-*.log")))
ansi_re = re.compile(r"\x1b\[[0-9:;<=>?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]")
uuid_re = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)
resume_re = re.compile(r"--conversation=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})", re.I)
proj_miss_re = re.compile(r'(?:cloud\s+)?project\s+"([^"]+)"\s+not found,\s*using the default project', re.I)
pid, fd = pty.fork()
if pid == 0:
    os.environ["TERM"] = "xterm-256color"
    os.environ["COLORTERM"] = "truecolor"
    os.execvp(agy_bin, [agy_bin, *agy_args])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
buf = bytearray()
start = last_out = time.time()
cid, emitted_cid, sent_at = "", False, 0.0
step_next = step_done = saw_work = False
exit_sent, confirm_sent, auth_fail_since = 0.0, False, 0.0
probe_off, probe_at, snap_clean, abort_sig, proj_miss_msg = -1, 0.0, "", False, ""
exit_code = None
def _fwd_sig(_signum, _frame):
    global abort_sig
    abort_sig = True
    try: os.kill(pid, signal.SIGTERM)
    except OSError: pass
signal.signal(signal.SIGTERM, _fwd_sig)
signal.signal(signal.SIGINT, _fwd_sig)
def strip_ansi(b):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", ansi_re.sub(" ", b.decode("utf-8", "replace")))
def drain_fd():
    try:
        while True:
            r, _, _ = select.select([fd], [], [], 0.02)
            if fd not in r: break
            c = os.read(fd, 8192)
            if not c: break
            buf.extend(c)
    except OSError: pass
while True:
    r, _, _ = select.select([fd], [], [], 0.2)
    now = time.time()
    if fd in r:
        try:
            c = os.read(fd, 8192)
            if not c: break
            buf.extend(c)
            last_out = now
            if b"\x1b[6n" in c: os.write(fd, b"\x1b[1;1R")
        except OSError: break
    wpid, st = os.waitpid(pid, os.WNOHANG)
    if wpid == pid:
        exit_code = os.waitstatus_to_exitcode(st)
        drain_fd()
        break
    new_logs = sorted(set(glob.glob(os.path.join(cli_dir, "cli-*.log"))) - before_logs)
    ldata = ""
    if new_logs:
        try:
            with open(new_logs[-1], "r", errors="replace") as f: ldata = f.read()
            if not cid:
                m = re.search(r"(?:Created conversation|Sending user message to conversation)\s+([0-9a-f-]{36})", ldata, re.I)
                if m: cid = m.group(1)
            if not sent_at and "Sending user message to conversation" in ldata: sent_at = now
        except OSError: pass
    tail = strip_ansi(bytes(buf[-8192:]))
    pm = proj_miss_re.search(ldata) or proj_miss_re.search(tail)
    if pm:
        proj_miss_msg = f"unknown project: {pm.group(1)} (agy tried to fall back to default CLI Project)"
        sys.stderr.write(proj_miss_msg + "\n"); sys.stderr.flush()
        try: os.kill(pid, signal.SIGTERM)
        except OSError: pass
        exit_code = 3; break
    if cid and not emitted_cid:
        print(json.dumps({"type": "system", "session_id": cid}), flush=True)
        emitted_cid = True
    if not step_next and "[Next]" in tail and now - start > 1.2:
        os.write(fd, b"\r"); step_next = True
    if not step_done and re.search(r"\[Previous\]\s+\[Done\]", tail) and now - start > 2.2:
        os.write(fd, b"\t\t\r"); step_done = True
    if "esc to cancel" in tail: saw_work = True
    if ("accounts.google.com/o/oauth2" in tail or "not logged into antigravity" in tail.lower() or "currently not signed in" in tail.lower()) and "Signing in" not in tail:
        auth_fail_since = auth_fail_since or now
        if now - auth_fail_since > 3.5:
            sys.stderr.write("authentication required\n"); sys.stderr.flush()
            try: os.kill(pid, signal.SIGTERM)
            except OSError: pass
            exit_code = 2; break
    else:
        auth_fail_since = 0.0
    if not exit_sent and not abort_sig:
        if probe_at > 0 and now - probe_at >= 0.65:
            frame = strip_ansi(bytes(buf[probe_off:]))
            if "? for shortcuts" in frame and "esc to cancel" not in frame:
                snap_clean = frame
                os.write(fd, b"/exit\r"); exit_sent = now
            else:
                last_out = now
            probe_at, probe_off = 0.0, -1
        elif probe_at == 0.0 and (sent_at or now - start > 8.0) and (saw_work or now - start >= 12.0) and (now - last_out >= 2.5):
            probe_off, probe_at = len(buf), now
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 121, 0, 0))
            try: os.kill(pid, signal.SIGWINCH)
            except OSError: pass
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
            try: os.kill(pid, signal.SIGWINCH)
            except OSError: pass
    elif exit_sent and not confirm_sent and now - exit_sent >= 0.5:
        os.write(fd, b"\r"); confirm_sent = True
    elif exit_sent and now - exit_sent >= 5.0:
        try: os.kill(pid, signal.SIGTERM)
        except OSError: pass
if exit_code is None:
    try: _, st = os.waitpid(pid, 0); exit_code = os.waitstatus_to_exitcode(st)
    except OSError: exit_code = 1
raw_clean = strip_ansi(bytes(buf))
rm = resume_re.findall(raw_clean)
if rm: cid = rm[-1]
elif not cid:
    um = uuid_re.search(raw_clean)
    if um: cid = um.group(0)
if exit_sent and exit_code in (0, -15, 143): exit_code = 0
sum_src = snap_clean or raw_clean
lines = [re.sub(r"\s+", " ", l).strip() for l in sum_src.replace("\r", "\n").split("\n")]
noise_sub = ("for shortcuts", "esc to cancel", "CLI Project", "Resume with --remote-agent", "--conversation=", "Antigravity CLI", "remote workspace", "Google AI Ultra", "Navigate · enter")
lines = [l for l in lines if l and l != ">" and not l.startswith("> ") and l != "/exit" and not l.startswith("exit Exit") and not re.match(r"^[─╭╰│▀▄⣷⣯⣟⡿⢿⣻⣽⣾\s]+$", l) and not re.match(r"^[▀▄]+\s+", l) and not any(s in l for s in noise_sub)]
already_json = any(l.startswith("{") and '"type"' in l for l in lines)
if not already_json:
    summary = lines[-1][:280] if lines else ""
    tail_text = "\n".join(lines[-8:])[-800:] if lines else ""
    if exit_code == 0:
        print(json.dumps({"type": "result", **({"session_id": cid} if cid else {}), **({"result": summary} if summary else {}), **({"tail_text": tail_text} if tail_text else {})}), flush=True)
    else:
        err_msg = proj_miss_msg or summary or f"agy exit {exit_code}"
        if not proj_miss_msg:
            sys.stderr.write(err_msg + "\n"); sys.stderr.flush()
        print(json.dumps({"type": "result", **({"session_id": cid} if cid and not proj_miss_msg else {}), "error": err_msg}), flush=True)
sys.exit(exit_code)`;

export function shouldUseInteractivePty(resolvedBin: string, params: AgyCliRunParams): boolean {
  if (typeof params.interactivePty === "boolean") return params.interactivePty;
  return Boolean(params.remoteAgent) && !/\.(?:mjs|js|cjs)$/i.test(resolvedBin);
}

function nextProjectRetryPlan(
  callParams: AgyCliRunParams,
  allowDefaultFallback: boolean,
): { nextParams: AgyCliRunParams; nextAllowDefaultFallback: boolean } | { blockedMessage: string } | null {
  if (!callParams.remoteAgent || !callParams.project) return null;
  const remaining = (callParams.fallbackProjectNames ?? []).filter(
    (c) => c.trim() && c.trim() !== callParams.project?.trim(),
  );
  if (remaining.length > 0) {
    const [nextProj, ...rest] = remaining;
    return {
      nextParams: { ...callParams, project: nextProj, fallbackProjectNames: rest },
      nextAllowDefaultFallback: allowDefaultFallback,
    };
  }
  if (callParams.strictProject) {
    return {
      blockedMessage: `云端未找到匹配项目「${callParams.project}」，已阻止静默落入空白 CLI Project；请传精确云端项目名/UUID（remoteProject）或在 SUGENT_REMOTE_PROJECT_MAP 中配置映射。`,
    };
  }
  if (!allowDefaultFallback) return null;
  return {
    nextParams: { ...callParams, project: undefined, fallbackProjectNames: [] },
    nextAllowDefaultFallback: false,
  };
}

function runStreamingAgySession(
  resolvedBin: string,
  params: AgyCliRunParams,
  handshakeTimeoutMs: number,
  maxTurnTimeoutMs: number,
): Promise<{ ok: boolean; exitCode: number; conversationId?: string; launchedAsync?: boolean; stdout: string; stderr: string }> {
  const attempt = (callParams: AgyCliRunParams, allowProjectFallback: boolean) =>
    new Promise<{ ok: boolean; exitCode: number; conversationId?: string; launchedAsync?: boolean; stdout: string; stderr: string }>((resolve) => {
      const usePty = shouldUseInteractivePty(resolvedBin, callParams);
      const args = buildSafeAgyCliArgv(
        usePty ? { ...callParams, interactivePty: true } : { ...callParams, outputFormat: "stream-json" },
      );
      const child = usePty
        ? spawn("python3", ["-u", "-c", AGY_PTY_DRIVER_PY, resolvedBin, ...args], {
            ...(callParams.cwd ? { cwd: callParams.cwd } : {}),
            stdio: ["ignore", "pipe", "pipe"],
          })
        : spawn(resolvedBin, args, {
            ...(callParams.cwd ? { cwd: callParams.cwd } : {}),
            stdio: ["ignore", "pipe", "pipe"],
          });
      let stdout = "";
      let stderr = "";
      let convId: string | undefined;
      let settled = false;
      let settledAsync = false;
      const finishHandshake = (asAsync: boolean, ok: boolean, exitCode: number) => {
        if (settled) return;
        settled = true;
        settledAsync = asAsync;
        clearTimeout(handshakeTimer);
        resolve({
          ok,
          exitCode,
          ...(asAsync ? { launchedAsync: true } : {}),
          ...(convId ? { conversationId: convId } : {}),
          stdout,
          stderr,
        });
      };
      const isBg = Boolean(callParams.backgroundStream);
      const checkChunk = (chunk: string, fromStderr: boolean) => {
        if (fromStderr) stderr += chunk;
        else stdout += chunk;
        if (!convId) {
          const m = UUID_RE.exec(chunk);
          if (m?.[0]) convId = m[0];
        }
        if (isBg && !settled && convId && !FATAL_AUTH_RE.test(stderr)) finishHandshake(true, true, 0);
      };
      child.stdout?.on("data", (d) => checkChunk(String(d), false));
      child.stderr?.on("data", (d) => checkChunk(String(d), true));
      const handshakeTimer = setTimeout(() => {
        if (!isBg || settled || FATAL_AUTH_RE.test(stderr)) return;
        finishHandshake(true, true, 0);
      }, handshakeTimeoutMs);
      handshakeTimer.unref?.();
      const maxTimer = setTimeout(() => {
        try { child.kill("SIGTERM"); } catch { /* ignore */ }
      }, maxTurnTimeoutMs);
      maxTimer.unref?.();
      child.on("error", (err) => {
        clearTimeout(handshakeTimer);
        clearTimeout(maxTimer);
        stderr = stderr || err.message;
        if (!settled) return finishHandshake(false, false, 127);
        void callParams.onBackgroundComplete?.(parseAgyStreamFinalOutcome(stdout, stderr, 127));
      });
      child.on("close", (code) => {
        clearTimeout(handshakeTimer);
        clearTimeout(maxTimer);
        const exitCode = typeof code === "number" ? code : 1;
        const retryPlan =
          exitCode !== 0 && UNKNOWN_PROJECT_RE.test(`${stdout}\n${stderr}`)
            ? nextProjectRetryPlan(callParams, allowProjectFallback)
            : null;
        if (retryPlan && "blockedMessage" in retryPlan) {
          stderr = stderr ? `${stderr.trimEnd()}\n${retryPlan.blockedMessage}\n` : `${retryPlan.blockedMessage}\n`;
        }
        if (!settled) {
          if (retryPlan && "nextParams" in retryPlan) {
            void attempt(retryPlan.nextParams, retryPlan.nextAllowDefaultFallback).then(resolve);
            return;
          }
          finishHandshake(false, exitCode === 0, exitCode);
          return;
        }
        if (settledAsync) {
          if (retryPlan && "nextParams" in retryPlan) {
            void attempt(retryPlan.nextParams, retryPlan.nextAllowDefaultFallback).then((retryRes) => {
              if (!retryRes.launchedAsync) {
                void callParams.onBackgroundComplete?.(parseAgyStreamFinalOutcome(retryRes.stdout, retryRes.stderr, retryRes.exitCode));
              }
            });
            return;
          }
          void callParams.onBackgroundComplete?.(parseAgyStreamFinalOutcome(stdout, stderr, exitCode));
        }
      });
    });
  return attempt(params, true);
}

export function createExecFileAgyCliRunner(
  binPath?: string,
  runnerOpts?: { handshakeTimeoutMs?: number; maxTurnTimeoutMs?: number },
): AgyCliRunner {
  const defaultHostBin = path.join(os.homedir(), ".gemini", "bin", "agy");
  const resolvedBin = binPath?.trim() ? binPath.trim() : resolveDefaultAgyBinPath();
  const isLiveHostDefault = !binPath?.trim() || path.resolve(resolvedBin) === path.resolve(defaultHostBin);
  const handshakeMs = Math.max(50, runnerOpts?.handshakeTimeoutMs ?? 20_000);
  const maxTurnMs = Math.max(5_000, runnerOpts?.maxTurnTimeoutMs ?? 45 * 60_000);

  return {
    async runAgySession(params: AgyCliRunParams) {
      if (isLiveHostDefault && isTestRuntimeEnv()) {
        return { ok: false, exitCode: 64, stdout: "", stderr: "blocked_in_test_env" };
      }
      if (params.backgroundStream || shouldUseInteractivePty(resolvedBin, params)) {
        return runStreamingAgySession(resolvedBin, params, handshakeMs, maxTurnMs);
      }
      let curParams = params;
      let allowDefault = true;
      let res = await runExecFile(resolvedBin, buildSafeAgyCliArgv(curParams), 60_000, curParams.cwd);
      while (res.exitCode !== 0 && UNKNOWN_PROJECT_RE.test(`${res.stdout}\n${res.stderr}`)) {
        const plan = nextProjectRetryPlan(curParams, allowDefault);
        if (!plan) break;
        if ("blockedMessage" in plan) {
          res = { ...res, stderr: res.stderr ? `${res.stderr.trimEnd()}\n${plan.blockedMessage}\n` : `${plan.blockedMessage}\n` };
          break;
        }
        curParams = plan.nextParams;
        allowDefault = plan.nextAllowDefaultFallback;
        res = await runExecFile(resolvedBin, buildSafeAgyCliArgv(curParams), 60_000, curParams.cwd);
      }
      const idMatch = res.stdout.match(UUID_RE);
      return {
        ok: res.exitCode === 0,
        exitCode: res.exitCode,
        ...(idMatch?.[0] ? { conversationId: idMatch[0] } : {}),
        stdout: res.stdout,
        stderr: res.stderr,
      };
    },
  };
}

function uriToFsPath(uriOrPath: string): string {
  const trimmed = uriOrPath.trim();
  if (trimmed.startsWith("file://")) {
    try {
      return path.resolve(fileURLToPath(trimmed));
    } catch {
      return path.resolve(trimmed.slice(7));
    }
  }
  return path.resolve(trimmed);
}

export function loadSidecarAllowedWorkspaces(sidecarsDir: string): string[] {
  const roots: string[] = [];
  if (!fs.existsSync(sidecarsDir)) return roots;
  try {
    for (const entry of fs.readdirSync(sidecarsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const sidecarFile = path.join(sidecarsDir, entry.name, "sidecar.json");
      if (!fs.existsSync(sidecarFile)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(sidecarFile, "utf8")) as {
          workspace_uris?: unknown;
          agent_permissions?: { workspace_uris?: unknown };
        };
        const rawUris = [
          ...(Array.isArray(parsed.agent_permissions?.workspace_uris) ? parsed.agent_permissions.workspace_uris : []),
          ...(Array.isArray(parsed.workspace_uris) ? parsed.workspace_uris : []),
        ];
        for (const u of rawUris) {
          if (typeof u === "string" && u.trim()) roots.push(uriToFsPath(u));
        }
      } catch {
        // ignore single malformed sidecar
      }
    }
  } catch {
    return roots;
  }
  return Array.from(new Set(roots));
}

export interface AntigravityDispatcherOptions {
  homeDir?: string;
  runner?: AgentApiRunner;
  binPath?: string;
  agyRunner?: AgyCliRunner;
  agyBinPath?: string;
  desktopBridge?: DesktopBridgeClient;
  desktopBridgeStatePath?: string;
  desktopPollIntervalMs?: number;
  desktopMaxWaitMs?: number;
  causalLedger?: CausalLedger;
  allowedWorkspaceRoots?: string[];
  sidecarsDir?: string;
  maxHops?: number;
  remoteOnly?: boolean;
  remoteLauncherAvailable?: boolean;
  env?: NodeJS.ProcessEnv;
  nowIso?: () => string;
}

export interface DispatchOutcome {
  ok: boolean;
  roundId: string;
  hopCount: number;
  maxHops: number;
  conversationId?: string;
  launchedAsync?: boolean;
  executionTarget?: "local_antigravity" | "antigravity_remote_sandbox";
  dispatchSurface?: "desktop_app" | "agy_cli" | "remote_sandbox";
  errorCode?:
    | "HOP_CIRCUIT_BROKEN"
    | "SESSION_UNAVAILABLE"
    | "SUBAGENT_DISPATCH_FORBIDDEN"
    | "WORKSPACE_NOT_ALLOWED"
    | "AGENTAPI_FAILED"
    | "REMOTE_ONLY_ENFORCED";
  message?: string;
}

export class AntigravityDispatcher {
  private readonly homeDir: string;
  private readonly runner: AgentApiRunner;
  private readonly agyRunner: AgyCliRunner;
  private readonly desktopBridge: DesktopBridgeClient;
  private readonly desktopPollIntervalMs: number;
  private readonly desktopMaxWaitMs: number;
  private readonly resolvedAgyBinPath: string;
  private readonly maxHops: number;
  private readonly nowIsoFn: () => string;

  constructor(private readonly opts: AntigravityDispatcherOptions = {}) {
    this.homeDir = opts.homeDir ?? os.homedir();
    this.runner = opts.runner ?? createExecFileAgentApiRunner(opts.binPath);
    this.resolvedAgyBinPath = opts.agyBinPath?.trim() ? opts.agyBinPath.trim() : resolveDefaultAgyBinPath(this.homeDir, opts.env);
    this.agyRunner = opts.agyRunner ?? createExecFileAgyCliRunner(opts.agyBinPath);
    this.desktopBridge =
      opts.desktopBridge ??
      createDesktopBridgeClient({
        homeDir: this.homeDir,
        ...(opts.desktopBridgeStatePath ? { stateFilePath: opts.desktopBridgeStatePath } : {}),
        ...(opts.env ? { env: opts.env } : {}),
        agentApiRunner: this.runner,
      });
    this.desktopPollIntervalMs = Math.max(20, opts.desktopPollIntervalMs ?? 3_000);
    this.desktopMaxWaitMs = Math.max(200, opts.desktopMaxWaitMs ?? 45 * 60_000);
    this.maxHops = opts.maxHops ?? DEFAULT_MAX_HOPS;
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
  }

  private watchDesktopConversationUntilIdle(
    conversationId: string,
    onBackgroundComplete: (res: AgyBackgroundCompleteResult) => void | Promise<void>,
  ): void {
    const startedAt = Date.now();
    let sawRunning = false;
    let pollCount = 0;
    const poll = async () => {
      pollCount += 1;
      const conv = await this.desktopBridge.getConversation(conversationId);
      const rs = conv.runState ?? "";
      if (rs === "RUN_STATE_RUNNING") sawRunning = true;
      const timedOut = Date.now() - startedAt >= this.desktopMaxWaitMs;
      const settledIdle = rs === "RUN_STATE_CANCELLING" || (rs === "RUN_STATE_IDLE" && (sawRunning || pollCount >= 2));
      if (!timedOut && (!conv.ok || (!settledIdle && conv.exists))) {
        const t = setTimeout(() => void poll(), this.desktopPollIntervalMs);
        t.unref?.();
        return;
      }
      const inspected = inspectSessionPauseAndSummary(this.homeDir, {
        conversationId,
        surface: "app",
        isRunning: false,
        stepCount: 1,
      });
      const failed = timedOut || rs === "RUN_STATE_CANCELLING" || inspected.runState === "error_blocked";
      await onBackgroundComplete({
        ok: !failed,
        exitCode: failed ? 1 : 0,
        conversationId,
        runState: failed
          ? "error_blocked"
          : inspected.runState === "running"
            ? "idle_completed"
            : inspected.runState,
        summary: (
          (timedOut ? "Antigravity 桌面端会话等待超时" : inspected.latestSummarySnippet) ||
          conv.summary ||
          "Antigravity 桌面端回合已完成"
        ).slice(0, 280),
        ...(inspected.pendingQuestion ? { pendingQuestion: inspected.pendingQuestion } : {}),
        stdout: "",
        stderr: "",
      });
    };
    const first = setTimeout(() => void poll(), this.desktopPollIntervalMs);
    first.unref?.();
  }

  hasRemoteLauncherAvailable(): boolean {
    if (typeof this.opts.remoteLauncherAvailable === "boolean") return this.opts.remoteLauncherAvailable;
    if (this.opts.agyRunner) return true;
    if (isTestRuntimeEnv(this.opts.env)) return false;
    try {
      return fs.existsSync(this.resolvedAgyBinPath);
    } catch {
      return false;
    }
  }

  hasLocalAgyCliAvailable(): boolean {
    if (this.opts.agyRunner) return true;
    if (isTestRuntimeEnv(this.opts.env)) return false;
    try {
      return fs.existsSync(this.resolvedAgyBinPath);
    } catch {
      return false;
    }
  }

  private hasAgentApiEnv(): boolean {
    const env = this.opts.env ?? process.env;
    return Boolean(env.ANTIGRAVITY_LS_ADDRESS?.trim());
  }

  /**
   * Under standalone daemons (e.g. macOS launchd edge-tentacle), `ANTIGRAVITY_LS_ADDRESS`
   * is not injected, so `agentapi` always fails with "ANTIGRAVITY_LS_ADDRESS is not set".
   * Prefer standalone `agy` CLI automatically unless a custom AgentApiRunner was injected.
   */
  private shouldPreferAgyForLocal(): boolean {
    if (this.opts.runner) return false;
    if (this.hasAgentApiEnv()) return false;
    return this.hasLocalAgyCliAvailable();
  }

  private allowedRoots(): string[] {
    const explicit = (this.opts.allowedWorkspaceRoots ?? []).map((p) => uriToFsPath(p));
    const sidecarRoots = this.opts.sidecarsDir ? loadSidecarAllowedWorkspaces(this.opts.sidecarsDir) : [];
    return Array.from(new Set([...explicit, ...sidecarRoots]));
  }

  private isWorkspaceAllowed(targetUriOrPath: string): boolean {
    const roots = this.allowedRoots();
    if (roots.length === 0) return true;
    const candidate = uriToFsPath(targetUriOrPath);
    return roots.some((r) => candidate === r || candidate.startsWith(`${r}${path.sep}`));
  }
  private checkHopGate(roundId: string, threadKey: string, text: string, input: { hopCount?: number; parentTrigger?: PersonalTrigger }): DispatchOutcome | null {
    const nowIso = this.nowIsoFn();
    const hopMeta = input.parentTrigger
      ? deriveChildTriggerHop(input.parentTrigger)
      : { hopCount: input.hopCount ?? 0, originTriggerId: roundId };
    const trigger: PersonalTrigger = {
      id: roundId,
      sourceKind: "antigravity",
      sourceInstanceId: "agy-dispatcher",
      threadKey,
      senderId: "owner",
      addressedToAgent: true,
      fromAllowedSender: true,
      text,
      createdAt: nowIso,
      hopCount: hopMeta.hopCount,
      originTriggerId: hopMeta.originTriggerId,
    };
    const decision = evaluatePersonalTrigger(trigger, { maxHops: this.maxHops });
    this.opts.causalLedger?.append({
      roundId,
      kind: "round_triggered",
      at: nowIso,
      source: "antigravity",
      targetRef: threadKey,
      triggerId: roundId,
      hopCount: decision.hopCount ?? hopMeta.hopCount,
      maxHops: decision.maxHops ?? this.maxHops,
    });
    if (decision.outcome === "halt_circuit_breaker") {
      this.opts.causalLedger?.append({
        roundId,
        kind: "circuit_broken",
        at: nowIso,
        hopCount: decision.hopCount ?? hopMeta.hopCount,
        maxHops: decision.maxHops ?? this.maxHops,
        outcome: decision.outcome,
        reasonCode: decision.reasonCode,
        summary: decision.reasonText,
      });
      return {
        ok: false,
        roundId,
        hopCount: decision.hopCount ?? hopMeta.hopCount,
        maxHops: decision.maxHops ?? this.maxHops,
        errorCode: "HOP_CIRCUIT_BROKEN",
        message: decision.reasonText,
      };
    }
    return null;
  }

  async resumeSession(input: {
    conversationId: string;
    content: string;
    title?: string;
    workspacePath?: string;
    projectKey?: string;
    workspaceHint?: string;
    hopCount?: number;
    parentTrigger?: PersonalTrigger;
    remoteAgent?: boolean;
    remoteProject?: string;
    strictProject?: boolean;
    executionMode?: AgyExecutionMode;
    backgroundStream?: boolean;
    onBackgroundComplete?: (res: AgyBackgroundCompleteResult) => void | Promise<void>;
  }): Promise<DispatchOutcome> {
    const roundId = `rnd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
    const blocked = this.checkHopGate(roundId, `antigravity:conv:${input.conversationId}`, input.content, input);
    if (blocked) return blocked;

    const hopCount = input.parentTrigger ? (input.parentTrigger.hopCount ?? 0) + 1 : (input.hopCount ?? 0);
    if (this.opts.remoteOnly && !input.remoteAgent) {
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "REMOTE_ONLY_ENFORCED", message: "当前节点启用云端只发保护（remoteOnly），禁止在本地执行编码会话。" };
    }
    if (!input.remoteAgent && input.workspacePath && !this.isWorkspaceAllowed(input.workspacePath)) {
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "WORKSPACE_NOT_ALLOWED", message: `目录 ${input.workspacePath} 不在允许的工作区白名单内。` };
    }
    const resolvedWorkspace = !input.remoteAgent && input.workspacePath ? uriToFsPath(input.workspacePath) : undefined;

    if (!input.remoteAgent && !this.opts.runner && (await this.desktopBridge.isAvailable())) {
      const conv = await this.desktopBridge.getConversation(input.conversationId);
      if (conv.exists) {
        if (conv.parentConversationId?.trim()) {
          return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "SUBAGENT_DISPATCH_FORBIDDEN", message: "禁止直接向子代理会话派发任务，仅允许唤醒根会话。" };
        }
        this.opts.causalLedger?.append({ roundId, kind: "worker_claimed", at: this.nowIsoFn(), workerId: input.conversationId, modelRole: "executor" });
        const sent = await this.desktopBridge.sendMessage({
          conversationId: input.conversationId,
          content: input.content,
          ...(input.title ? { title: input.title } : {}),
        });
        if (sent.ok) {
          if (input.backgroundStream && input.onBackgroundComplete) {
            this.watchDesktopConversationUntilIdle(input.conversationId, input.onBackgroundComplete);
          }
          this.opts.causalLedger?.append({ roundId, kind: "round_completed", at: this.nowIsoFn(), outcome: "done", summary: `已在桌面端续传会话 ${input.conversationId}` });
          return { ok: true, roundId, hopCount, maxHops: this.maxHops, conversationId: input.conversationId, ...(input.backgroundStream ? { launchedAsync: true } : {}), executionTarget: "local_antigravity", dispatchSurface: "desktop_app" };
        }
        if (sent.errorCode !== "SESSION_UNAVAILABLE") {
          return { ok: false, roundId, hopCount, maxHops: this.maxHops, conversationId: input.conversationId, executionTarget: "local_antigravity", dispatchSurface: "desktop_app", errorCode: sent.errorCode === "SUBAGENT_DISPATCH_FORBIDDEN" ? "SUBAGENT_DISPATCH_FORBIDDEN" : "AGENTAPI_FAILED", message: sent.error || "桌面端续传消息失败" };
        }
      }
    }

    const useAgyResume = Boolean(input.remoteAgent || this.shouldPreferAgyForLocal());
    if (useAgyResume) {
      const target: DispatchOutcome["executionTarget"] = input.remoteAgent ? "antigravity_remote_sandbox" : "local_antigravity";
      const dispatchSurface: DispatchOutcome["dispatchSurface"] = input.remoteAgent ? "remote_sandbox" : "agy_cli";
      const remoteBinding = input.remoteAgent
        ? resolveRemoteProjectBinding({
            ...(input.remoteProject ? { explicitRemoteProject: input.remoteProject } : {}),
            ...(input.projectKey ? { projectKey: input.projectKey } : {}),
            ...(input.workspaceHint ? { workspaceHint: input.workspaceHint } : {}),
            env: this.opts.env ?? process.env,
          })
        : undefined;
      const localMatch = !input.remoteAgent && resolvedWorkspace ? resolveLocalAntigravityProjectMatch(this.homeDir, { workspacePath: resolvedWorkspace }) : undefined;
      const localSettings = !input.remoteAgent ? resolveLocalAgySessionSettings(this.homeDir, input.executionMode) : undefined;
      this.opts.causalLedger?.append({ roundId, kind: "worker_claimed", at: this.nowIsoFn(), workerId: input.conversationId, modelRole: "executor" });
      const res = await this.agyRunner.runAgySession({
        prompt: input.content,
        conversationId: input.conversationId,
        remoteAgent: Boolean(input.remoteAgent),
        ...(remoteBinding?.project ? { project: remoteBinding.project } : localMatch?.projectId ? { project: localMatch.projectId } : {}),
        ...(remoteBinding?.fallbackProjectNames.length ? { fallbackProjectNames: remoteBinding.fallbackProjectNames } : {}),
        ...(input.remoteAgent && (input.strictProject ?? remoteBinding?.strictProject) ? { strictProject: true } : {}),
        ...(input.executionMode ? { mode: input.executionMode } : {}),
        ...(localSettings ? { settings: localSettings } : {}),
        ...(resolvedWorkspace ? { cwd: resolvedWorkspace } : {}),
        ...(input.backgroundStream ? { backgroundStream: true } : {}),
        ...(input.onBackgroundComplete ? { onBackgroundComplete: input.onBackgroundComplete } : {}),
      });
      if (!res.ok) {
        const detail = firstMeaningfulLine(res.stderr || res.stdout);
        return { ok: false, roundId, hopCount, maxHops: this.maxHops, conversationId: input.conversationId, executionTarget: target, dispatchSurface, errorCode: "AGENTAPI_FAILED", message: `${input.remoteAgent ? "agy --remote-agent" : "agy"} 退出码 ${res.exitCode}${detail ? `：${detail}` : ""}` };
      }
      if (!res.launchedAsync && input.onBackgroundComplete) {
        const parsed = parseAgyStreamFinalOutcome(res.stdout, res.stderr, res.exitCode);
        await input.onBackgroundComplete({
          ...parsed,
          conversationId: parsed.conversationId ?? res.conversationId ?? input.conversationId,
        });
      }
      this.opts.causalLedger?.append({ roundId, kind: "round_completed", at: this.nowIsoFn(), outcome: "done", summary: `已在${input.remoteAgent ? "云端沙盒" : "本地 agy"}续传会话 ${input.conversationId}` });
      return { ok: true, roundId, hopCount, maxHops: this.maxHops, conversationId: res.conversationId ?? input.conversationId, ...(res.launchedAsync ? { launchedAsync: true } : {}), executionTarget: target, dispatchSurface };
    }

    const meta = await this.runner.getConversationMetadata(input.conversationId);
    if (!meta.exists || meta.killed) {
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "SESSION_UNAVAILABLE", message: "目标 Antigravity 会话不存在或已终止。" };
    }
    if ((meta.nestingDepth ?? 0) > 0 || Boolean(meta.parentConversationId?.trim())) {
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "SUBAGENT_DISPATCH_FORBIDDEN", message: "禁止直接向子代理会话派发任务，仅允许唤醒根会话。" };
    }
    if (meta.workspaceUris?.length && meta.workspaceUris.some((u) => !this.isWorkspaceAllowed(u))) {
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "WORKSPACE_NOT_ALLOWED", message: "目标会话工作目录不在允许的 sidecar / 工作区白名单内。" };
    }

    this.opts.causalLedger?.append({ roundId, kind: "worker_claimed", at: this.nowIsoFn(), workerId: input.conversationId, modelRole: "executor" });
    const sent = await this.runner.sendMessage({ recipientId: input.conversationId, content: input.content, ...(input.title ? { title: input.title } : {}) });
    if (!sent.ok) {
      const detail = firstMeaningfulLine(`${sent.stderr ?? ""}\n${sent.stdout ?? ""}`);
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, conversationId: input.conversationId, errorCode: "AGENTAPI_FAILED", message: `agentapi send-message 退出码 ${sent.exitCode}${detail ? `：${detail}` : ""}` };
    }
    this.opts.causalLedger?.append({ roundId, kind: "round_completed", at: this.nowIsoFn(), outcome: "done", summary: `已唤醒会话 ${input.conversationId}` });
    return { ok: true, roundId, hopCount, maxHops: this.maxHops, conversationId: input.conversationId, executionTarget: "local_antigravity" };
  }

  async startNewSession(input: {
    prompt: string;
    workspacePath?: string;
    additionalWorkspacePaths?: readonly string[];
    projectKey?: string;
    workspaceHint?: string;
    model?: "flash_lite" | "flash" | "pro" | string;
    title?: string;
    profile?: string;
    executionMode?: AgyExecutionMode;
    remoteAgent?: boolean;
    remoteProject?: string;
    strictProject?: boolean;
    backgroundStream?: boolean;
    onBackgroundComplete?: (res: AgyBackgroundCompleteResult) => void | Promise<void>;
    hopCount?: number;
    parentTrigger?: PersonalTrigger;
  }): Promise<DispatchOutcome> {
    const roundId = `rnd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
    const hopCount = input.parentTrigger ? (input.parentTrigger.hopCount ?? 0) + 1 : (input.hopCount ?? 0);
    const blocked = this.checkHopGate(roundId, `antigravity:new:${input.workspacePath ?? input.remoteProject ?? "default"}`, input.prompt, input);
    if (blocked) return blocked;

    if (this.opts.remoteOnly && !input.remoteAgent) {
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "REMOTE_ONLY_ENFORCED", message: "当前节点启用云端只发保护（remoteOnly），禁止在本地执行编码会话。" };
    }
    if (!input.remoteAgent && input.workspacePath && !this.isWorkspaceAllowed(input.workspacePath)) {
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "WORKSPACE_NOT_ALLOWED", message: `目录 ${input.workspacePath} 不在允许的工作区白名单内。` };
    }
    const extraDirs = (input.additionalWorkspacePaths ?? []).map((p) => uriToFsPath(p));
    if (!input.remoteAgent) {
      for (const extra of extraDirs) {
        if (!this.isWorkspaceAllowed(extra)) {
          return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "WORKSPACE_NOT_ALLOWED", message: `联合目录 ${extra} 不在允许的工作区白名单内。` };
        }
      }
    }
    const resolvedWorkspace = input.workspacePath ? uriToFsPath(input.workspacePath) : undefined;
    const localMatch = !input.remoteAgent
      ? resolveLocalAntigravityProjectMatch(this.homeDir, {
          ...(resolvedWorkspace ? { workspacePath: resolvedWorkspace } : {}),
          ...(extraDirs.length > 0 ? { additionalWorkspacePaths: extraDirs } : {}),
        })
      : undefined;
    const localSettings = !input.remoteAgent ? resolveLocalAgySessionSettings(this.homeDir, input.executionMode) : undefined;

    if (!input.remoteAgent && !this.opts.runner && (extraDirs.length === 0 || localMatch?.exactSetMatch) && (await this.desktopBridge.isAvailable())) {
      const effectivePrompt =
        input.executionMode === "plan" && !/^\s*\/plan\b/i.test(input.prompt) ? `/plan\n\n${input.prompt}` : input.prompt;
      this.opts.causalLedger?.append({ roundId, kind: "worker_claimed", at: this.nowIsoFn(), workerId: "desktop-bridge-new", modelRole: "executor" });
      const created = await this.desktopBridge.createConversation({
        prompt: effectivePrompt,
        ...(localMatch?.projectId ? { projectId: localMatch.projectId } : {}),
        ...(input.title ? { title: input.title } : {}),
        ...(input.model ? { model: input.model } : {}),
        tags: ["sugent-dispatch"],
      });
      if (created.ok && created.conversationId) {
        if (input.backgroundStream && input.onBackgroundComplete) {
          this.watchDesktopConversationUntilIdle(created.conversationId, input.onBackgroundComplete);
        }
        this.opts.causalLedger?.append({ roundId, kind: "round_completed", at: this.nowIsoFn(), outcome: "done", summary: `已在桌面端拉起会话 ${created.conversationId}` });
        return { ok: true, roundId, hopCount, maxHops: this.maxHops, executionTarget: "local_antigravity", dispatchSurface: "desktop_app", ...(input.backgroundStream ? { launchedAsync: true } : {}), conversationId: created.conversationId };
      }
    }

    const useAgyCli = Boolean(input.remoteAgent || extraDirs.length > 0 || input.executionMode === "plan" || this.shouldPreferAgyForLocal());
    if (useAgyCli) {
      const dispatchSurface: DispatchOutcome["dispatchSurface"] = input.remoteAgent ? "remote_sandbox" : "agy_cli";
      const remoteBinding = input.remoteAgent
        ? resolveRemoteProjectBinding({
            ...(input.remoteProject ? { explicitRemoteProject: input.remoteProject } : {}),
            ...(input.projectKey ? { projectKey: input.projectKey } : {}),
            ...(input.workspaceHint ? { workspaceHint: input.workspaceHint } : {}),
            env: this.opts.env ?? process.env,
          })
        : undefined;
      this.opts.causalLedger?.append({ roundId, kind: "worker_claimed", at: this.nowIsoFn(), workerId: input.remoteAgent ? "agy-remote-agent" : "agy-cli", modelRole: "executor" });
      const res = await this.agyRunner.runAgySession({
        prompt: input.prompt,
        remoteAgent: Boolean(input.remoteAgent),
        ...(remoteBinding?.project ? { project: remoteBinding.project } : localMatch?.projectId ? { project: localMatch.projectId } : {}),
        ...(remoteBinding?.fallbackProjectNames.length ? { fallbackProjectNames: remoteBinding.fallbackProjectNames } : {}),
        ...(input.remoteAgent && (input.strictProject ?? remoteBinding?.strictProject) ? { strictProject: true } : {}),
        ...(input.executionMode ? { mode: input.executionMode } : {}),
        ...(input.model ? { model: input.model } : {}),
        ...(localSettings ? { settings: localSettings } : {}),
        ...(resolvedWorkspace && !input.remoteAgent ? { cwd: resolvedWorkspace } : {}),
        ...(!input.remoteAgent && extraDirs.length > 0 ? { addDirs: extraDirs } : {}),
        ...(input.backgroundStream ? { backgroundStream: true } : {}),
        ...(input.onBackgroundComplete ? { onBackgroundComplete: input.onBackgroundComplete } : {}),
      });
      if (!res.ok) {
        const detail = firstMeaningfulLine(res.stderr || res.stdout);
        return { ok: false, roundId, hopCount, maxHops: this.maxHops, executionTarget: input.remoteAgent ? "antigravity_remote_sandbox" : "local_antigravity", dispatchSurface, errorCode: "AGENTAPI_FAILED", message: `agy 执行失败（退出码 ${res.exitCode}${detail ? `）：${detail}` : "）"}` };
      }
      if (!res.launchedAsync && input.onBackgroundComplete) {
        const parsed = parseAgyStreamFinalOutcome(res.stdout, res.stderr, res.exitCode);
        await input.onBackgroundComplete({
          ...parsed,
          ...(parsed.conversationId ?? res.conversationId ? { conversationId: parsed.conversationId ?? res.conversationId } : {}),
        });
      }
      this.opts.causalLedger?.append({ roundId, kind: "round_completed", at: this.nowIsoFn(), outcome: "done", summary: `已拉起 ${input.remoteAgent ? "Antigravity Remote" : "agy"} 会话 ${res.conversationId ?? ""}`.trim() });
      return { ok: true, roundId, hopCount, maxHops: this.maxHops, executionTarget: input.remoteAgent ? "antigravity_remote_sandbox" : "local_antigravity", dispatchSurface, ...(res.launchedAsync ? { launchedAsync: true } : {}), ...(res.conversationId ? { conversationId: res.conversationId } : {}) };
    }
    this.opts.causalLedger?.append({ roundId, kind: "worker_claimed", at: this.nowIsoFn(), workerId: "agentapi-new", modelRole: "executor" });
    const res = await this.runner.newConversation({
      prompt: input.prompt,
      model: input.model,
      title: input.title,
      profile: input.profile,
      ...(resolvedWorkspace ? { cwd: resolvedWorkspace } : {}),
    });
    if (res.exitCode !== 0) {
      const detail = firstMeaningfulLine(`${res.stderr ?? ""}\n${res.stdout ?? ""}`);
      if (!this.opts.runner && this.hasLocalAgyCliAvailable() && /ANTIGRAVITY_LS_ADDRESS|ENOENT|connection refused/i.test(`${res.stderr ?? ""}\n${res.stdout ?? ""}`)) {
        const agyFallback = await this.agyRunner.runAgySession({
          prompt: input.prompt,
          remoteAgent: false,
          ...(localMatch?.projectId ? { project: localMatch.projectId } : {}),
          ...(input.executionMode ? { mode: input.executionMode } : {}),
          ...(input.model ? { model: input.model } : {}),
          ...(localSettings ? { settings: localSettings } : {}),
          ...(resolvedWorkspace ? { cwd: resolvedWorkspace } : {}),
          ...(input.backgroundStream ? { backgroundStream: true } : {}),
          ...(input.onBackgroundComplete ? { onBackgroundComplete: input.onBackgroundComplete } : {}),
        });
        if (agyFallback.ok) {
          this.opts.causalLedger?.append({ roundId, kind: "round_completed", at: this.nowIsoFn(), outcome: "done", summary: `agentapi 不可用，已回退本地 agy 拉起会话 ${agyFallback.conversationId ?? ""}`.trim() });
          return { ok: true, roundId, hopCount, maxHops: this.maxHops, executionTarget: "local_antigravity", dispatchSurface: "agy_cli", ...(agyFallback.launchedAsync ? { launchedAsync: true } : {}), ...(agyFallback.conversationId ? { conversationId: agyFallback.conversationId } : {}) };
        }
      }
      return { ok: false, roundId, hopCount, maxHops: this.maxHops, errorCode: "AGENTAPI_FAILED", message: `agentapi new-conversation 退出码 ${res.exitCode}${detail ? `：${detail}` : ""}` };
    }
    this.opts.causalLedger?.append({ roundId, kind: "round_completed", at: this.nowIsoFn(), outcome: "done", summary: `已拉起新会话 ${res.conversationId ?? ""}`.trim() });
    return { ok: true, roundId, hopCount, maxHops: this.maxHops, executionTarget: "local_antigravity", ...(res.conversationId ? { conversationId: res.conversationId } : {}) };
  }
}
export type CanonProposalKind = "insight_essay" | "tombstone" | "radio_log" | "axiom_patch";

export interface CanonPublishDraft {
  canonId: string;
  title: string;
  slug: string;
  markdownBody: string;
  privacyTier: Exclude<PrivacySovereigntyTier, "local_only">;
  sourceRefs: string[];
  unifiedDiffPreview: string;
  kind?: CanonProposalKind;
  subtitle?: string;
  summary?: string;
  carbonVerdict?: string;
  siliconAnalysis?: string;
  sourceSparkId?: string;
  sourceProjectKey?: string;
  tags?: string[];
  domain?: string;
  temptation?: string;
  casualty?: string;
  siliconRule?: string;
}

export interface PublicCanonPublisher {
  readonly publisherId: string;
  dryRunDiff(draft: CanonPublishDraft): Promise<{ diffText: string; redactionWarnings: string[]; confirmHash: string }>;
  publishCanon(draft: CanonPublishDraft, ownerConfirmedHash: string): Promise<{ publishedUrl: string; at: string }>;
  revokeCanon(slug: string, ownerConfirmedHash: string): Promise<void>;
}

export interface OpsProjectionSnapshot {
  snapshotId: string;
  generatedAt: string;
  privacyTier: Exclude<PrivacySovereigntyTier, "local_only">;
  projectCounts: { active: number; waitingReview: number; offlineVolumes: number };
  items: Array<{
    projectKey: string;
    status: "idle" | "running" | "waiting_review" | "volume_offline";
    updatedAt: string;
    sanitizedSummary?: string;
    tierEpoch?: number;
  }>;
}

export interface OpsProjectionSink {
  readonly sinkId: string;
  projectSnapshot(snapshot: OpsProjectionSnapshot): Promise<{ accepted: boolean; reason?: string }>;
  healthCheck(): Promise<{ reachable: boolean; coldStartMs?: number }>;
}

export class LocalDiffCanonPublisher implements PublicCanonPublisher {
  readonly publisherId = "local-diff-canon-publisher";
  readonly published = new Map<string, { draft: CanonPublishDraft; publishedAt: string }>();

  private hashFor(slug: string, body: string): string {
    return crypto.createHash("sha256").update(`${slug}\n${body}`).digest("hex").slice(0, 12);
  }

  async dryRunDiff(draft: CanonPublishDraft): Promise<{ diffText: string; redactionWarnings: string[]; confirmHash: string }> {
    const warnings: string[] = [];
    if (looksSecret(draft.markdownBody)) warnings.push("检测到疑似密钥或长数字串，外发前建议人工脱敏");
    if (/\/Users\/|\/home\/|C:\\Users\\/i.test(draft.markdownBody)) warnings.push("包含本机绝对路径，已建议剥离");
    const confirmHash = this.hashFor(draft.slug, draft.markdownBody);
    const diffText = [
      `--- a/${draft.slug}.md`,
      `+++ b/${draft.slug}.md`,
      `# ${draft.title} [confirmHash=${confirmHash}]`,
      ...draft.markdownBody.split("\n").slice(0, 20).map((l) => `+ ${l}`),
    ].join("\n");
    return { diffText, redactionWarnings: warnings, confirmHash };
  }

  async publishCanon(draft: CanonPublishDraft, ownerConfirmedHash: string): Promise<{ publishedUrl: string; at: string }> {
    if ((draft.privacyTier as string) === "local_only") {
      throw new Error("Refusing to publish local_only draft.");
    }
    const expected = this.hashFor(draft.slug, draft.markdownBody);
    if (ownerConfirmedHash.trim() !== expected) {
      throw new Error("Owner confirmation hash mismatch; publish rejected.");
    }
    const at = new Date().toISOString();
    this.published.set(draft.slug, { draft, publishedAt: at });
    return { publishedUrl: `canon://local/${draft.slug}`, at };
  }

  async revokeCanon(slug: string, ownerConfirmedHash: string): Promise<void> {
    if (!ownerConfirmedHash.trim()) throw new Error("Confirmation hash required to revoke canon.");
    this.published.delete(slug);
  }
}

export class PrivacyFilteredOpsProjectionSink implements OpsProjectionSink {
  readonly sinkId = "privacy-filtered-ops-sink";
  readonly acceptedSnapshots: OpsProjectionSnapshot[] = [];

  constructor(private readonly registry: ProjectPrivacyRegistry) {}

  async projectSnapshot(snapshot: OpsProjectionSnapshot): Promise<{ accepted: boolean; reason?: string }> {
    const filteredItems: OpsProjectionSnapshot["items"] = [];
    for (const item of snapshot.items) {
      const check = this.registry.sanitizeForProjectTier(
        { projectKey: item.projectKey, status: item.status, updatedAt: item.updatedAt, ...(item.sanitizedSummary ? { summary: item.sanitizedSummary } : {}) },
        item.projectKey,
        item.tierEpoch,
      );
      if (!check.allowed) continue;
      filteredItems.push({
        projectKey: item.projectKey,
        status: item.status,
        updatedAt: item.updatedAt,
        tierEpoch: check.tierEpoch,
        ...(check.tier === 2 && typeof check.sanitized.summary === "string" ? { sanitizedSummary: check.sanitized.summary } : {}),
      });
    }
    const cleanSnap: OpsProjectionSnapshot = { ...snapshot, items: filteredItems };
    this.acceptedSnapshots.push(cleanSnap);
    return { accepted: true };
  }

  async healthCheck(): Promise<{ reachable: boolean }> {
    return { reachable: true };
  }
}
