import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { normalizeWorkspaceRoot } from "./antigravity-bridge.js";
import type { AgentApiRunner } from "./antigravity-dispatcher.js";

export interface LocalAntigravityProjectMatch {
  projectId: string;
  name: string;
  folderCount: number;
  exactSetMatch: boolean;
}

export interface DesktopBridgeState {
  version: 1;
  host: string;
  port: number;
  token: string;
  pid: number;
  updatedAtIso: string;
}

export interface DesktopConversationSummary {
  ok: boolean;
  exists: boolean;
  conversationId: string;
  projectId?: string;
  parentConversationId?: string;
  rootConversationId?: string;
  title?: string;
  summary?: string;
  runState?: string;
  error?: string;
}

export interface DesktopBridgeClient {
  isAvailable(): Promise<boolean>;
  createConversation(params: {
    prompt: string;
    projectId?: string;
    title?: string;
    model?: string;
    tags?: readonly string[];
  }): Promise<{ ok: boolean; conversationId?: string; projectId?: string; runState?: string; error?: string }>;
  getConversation(conversationId: string): Promise<DesktopConversationSummary>;
  updateConversation(
    conversationId: string,
    annotations: { title?: string; tags?: string[]; pinned?: boolean; archived?: boolean },
  ): Promise<{ ok: boolean; error?: string }>;
  sendMessage(params: {
    conversationId: string;
    content: string;
    title?: string;
  }): Promise<{ ok: boolean; errorCode?: "SESSION_UNAVAILABLE" | "SUBAGENT_DISPATCH_FORBIDDEN" | "AGENTAPI_FAILED"; error?: string }>;
}

function isBridgeTestRuntimeEnv(env: NodeJS.ProcessEnv = process.env): boolean {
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

export function resolveLocalAntigravityProjectMatch(
  homeDir: string,
  input: { workspacePath?: string; additionalWorkspacePaths?: readonly string[] },
): LocalAntigravityProjectMatch | undefined {
  const requestedRaw = [input.workspacePath, ...(input.additionalWorkspacePaths ?? [])]
    .map((p) => (p ? normalizeWorkspaceRoot(p) : ""))
    .filter((p) => Boolean(p) && !p.startsWith("isolated-worktree:"));
  const reqFolders = new Set(requestedRaw);
  if (reqFolders.size === 0) return undefined;
  const primaryFolder = requestedRaw[0]!;
  const primaryBase = path.basename(primaryFolder).toLowerCase();
  const projectsDir = path.join(homeDir, ".gemini", "config", "projects");
  if (!fs.existsSync(projectsDir)) return undefined;

  const candidates: LocalAntigravityProjectMatch[] = [];
  for (const file of fs.readdirSync(projectsDir)) {
    if (!file.endsWith(".json")) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(projectsDir, file), "utf8")) as {
        id?: unknown;
        name?: unknown;
        sidecar?: unknown;
        projectResources?: { resources?: Array<{ folderUri?: unknown; gitFolder?: { folderUri?: unknown } }> };
      };
      const id = typeof parsed.id === "string" ? parsed.id.trim() : "";
      const name = typeof parsed.name === "string" ? parsed.name.trim() : "";
      if (!id || !name || id === "default-cli-project" || id === "outside-of-project") continue;
      if (Boolean(parsed.sidecar) || /-(?:review|sidecar)$/i.test(name)) continue;

      const projFolders = new Set<string>();
      for (const res of parsed.projectResources?.resources ?? []) {
        const uri =
          typeof res.gitFolder?.folderUri === "string"
            ? res.gitFolder.folderUri
            : typeof res.folderUri === "string"
              ? res.folderUri
              : "";
        if (!uri) continue;
        const norm = normalizeWorkspaceRoot(uri);
        if (norm) projFolders.add(norm);
      }
      if (projFolders.size === 0) continue;
      const containsAll = Array.from(reqFolders).every((rf) => projFolders.has(rf));
      if (!containsAll) continue;
      candidates.push({
        projectId: id,
        name,
        folderCount: projFolders.size,
        exactSetMatch: projFolders.size === reqFolders.size,
      });
    } catch {
      /* ignore malformed project file */
    }
  }
  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => {
    if (a.exactSetMatch !== b.exactSetMatch) return a.exactSetMatch ? -1 : 1;
    const aBase = a.name.toLowerCase() === primaryBase;
    const bBase = b.name.toLowerCase() === primaryBase;
    if (aBase !== bBase) return aBase ? -1 : 1;
    if (a.folderCount !== b.folderCount) return a.folderCount - b.folderCount;
    return a.projectId.localeCompare(b.projectId);
  });
  return candidates[0];
}

function runDefaultAgentApiSendMessage(
  homeDir: string,
  params: { recipientId: string; content: string; title?: string },
): Promise<{ ok: boolean; exitCode: number; stdout?: string; stderr?: string }> {
  const binPath = path.join(homeDir, ".gemini", "antigravity", "bin", "agentapi");
  const args = ["send-message", ...(params.title ? [`--title=${params.title}`] : []), params.recipientId, params.content];
  return new Promise((resolve) => {
    execFile(binPath, args, { timeout: 20_000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err && typeof (err as { code?: unknown }).code === "number" ? Number((err as { code: number }).code) : err ? 1 : 0;
      const errStr = String(stderr ?? "");
      const fallback = err && !errStr.trim() ? String(err.message || "exec_failed") : errStr;
      resolve({ ok: code === 0, exitCode: code, stdout: String(stdout ?? ""), stderr: fallback });
    });
  });
}

export function createConversationServiceClient(opts: {
  lsAddress: string;
  csrfToken: string;
  homeDir?: string;
  fetchImpl?: typeof fetch;
  agentApiRunner?: AgentApiRunner;
}): DesktopBridgeClient {
  const fetchFn = opts.fetchImpl ?? fetch;
  const homeDir = opts.homeDir ?? os.homedir();
  const baseAddress = opts.lsAddress.replace(/^https?:\/\//i, "").replace(/\/+$/, "");

  const postService = async (
    method: string,
    body: Record<string, unknown>,
    timeoutMs = 8_000,
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; text: string }> => {
    try {
      const res = await fetchFn(`http://${baseAddress}/product.v1.ConversationService/${method}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Connect-Protocol-Version": "1",
          "x-antigravity-csrf-token": opts.csrfToken,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = text.trim() ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        data = {};
      }
      return { ok: res.ok, status: res.status, data, text };
    } catch (err) {
      return { ok: false, status: 0, data: {}, text: err instanceof Error ? err.message : String(err) };
    }
  };
  const parseConv = (raw: unknown, fallbackId: string): DesktopConversationSummary => {
    const rec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const conv = (rec.conversation && typeof rec.conversation === "object" ? rec.conversation : rec) as Record<string, unknown>;
    const meta = (conv.metadata && typeof conv.metadata === "object" ? conv.metadata : {}) as Record<string, unknown>;
    const ann = (conv.annotations && typeof conv.annotations === "object" ? conv.annotations : {}) as Record<string, unknown>;
    const state = (conv.state && typeof conv.state === "object" ? conv.state : {}) as Record<string, unknown>;
    const id = typeof conv.id === "string" && conv.id.trim() ? conv.id.trim() : fallbackId;
    return {
      ok: true,
      exists: Boolean(typeof conv.id === "string" && conv.id.trim()),
      conversationId: id,
      ...(typeof meta.projectId === "string" && meta.projectId ? { projectId: meta.projectId } : {}),
      ...(typeof meta.parentConversationId === "string" && meta.parentConversationId ? { parentConversationId: meta.parentConversationId } : {}),
      ...(typeof meta.rootConversationId === "string" && meta.rootConversationId ? { rootConversationId: meta.rootConversationId } : {}),
      ...(typeof ann.title === "string" && ann.title ? { title: ann.title } : {}),
      ...(typeof state.summary === "string" && state.summary ? { summary: state.summary } : {}),
      ...(typeof state.runState === "string" && state.runState ? { runState: state.runState } : {}),
    };
  };

  return {
    async isAvailable(): Promise<boolean> {
      const res = await postService("ListConversations", { pageSize: 1 }, 3_000);
      return res.ok && Array.isArray(res.data.conversations);
    },
    async createConversation(params) {
      const payload: Record<string, unknown> = { prompt: [{ text: params.prompt }] };
      if (params.projectId?.trim()) payload.projectId = params.projectId.trim();
      if (params.title?.trim()) payload.title = params.title.trim();
      if (params.model?.trim()) payload.model = params.model.trim();
      if (params.tags?.length) payload.tags = [...params.tags];
      const res = await postService("CreateConversation", payload, 15_000);
      if (!res.ok) {
        const msg = typeof res.data.message === "string" ? res.data.message : res.text || `HTTP ${res.status}`;
        return { ok: false, error: msg.slice(0, 240) };
      }
      const parsed = parseConv(res.data, "");
      if (!parsed.conversationId) return { ok: false, error: "CreateConversation returned empty conversation id" };
      return {
        ok: true,
        conversationId: parsed.conversationId,
        ...(parsed.projectId ? { projectId: parsed.projectId } : {}),
        ...(parsed.runState ? { runState: parsed.runState } : {}),
      };
    },
    async getConversation(conversationId: string): Promise<DesktopConversationSummary> {
      const res = await postService("GetConversation", { conversationId }, 5_000);
      if (res.status === 404 || res.data.code === "not_found") {
        return { ok: true, exists: false, conversationId };
      }
      if (!res.ok) {
        const msg = typeof res.data.message === "string" ? res.data.message : res.text || `HTTP ${res.status}`;
        return { ok: false, exists: false, conversationId, error: msg.slice(0, 240) };
      }
      return parseConv(res.data, conversationId);
    },
    async updateConversation(conversationId: string, annotations) {
      const res = await postService("UpdateConversation", { conversationId, annotations }, 5_000);
      if (!res.ok) {
        const msg = typeof res.data.message === "string" ? res.data.message : res.text || `HTTP ${res.status}`;
        return { ok: false, error: msg.slice(0, 240) };
      }
      return { ok: true };
    },
    async sendMessage(params) {
      const conv = await this.getConversation(params.conversationId);
      if (conv.ok && !conv.exists) {
        return { ok: false, errorCode: "SESSION_UNAVAILABLE", error: "conversation not found" };
      }
      if (conv.parentConversationId) {
        return { ok: false, errorCode: "SUBAGENT_DISPATCH_FORBIDDEN", error: "subagent dispatch forbidden" };
      }
      const sent = opts.agentApiRunner
        ? await opts.agentApiRunner.sendMessage({ recipientId: params.conversationId, content: params.content, ...(params.title ? { title: params.title } : {}) })
        : await runDefaultAgentApiSendMessage(homeDir, { recipientId: params.conversationId, content: params.content, ...(params.title ? { title: params.title } : {}) });
      if (!sent.ok) {
        return { ok: false, errorCode: "AGENTAPI_FAILED", error: (sent.stderr || sent.stdout || `exit ${sent.exitCode}`).trim().slice(0, 240) };
      }
      return { ok: true };
    },
  };
}

function writeStateAtomic600(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, filePath);
}

function safeBearerMatch(authHeader: string | undefined, expectedToken: string): boolean {
  const m = /^Bearer\s+(.+)$/i.exec(String(authHeader ?? "").trim());
  if (!m?.[1]) return false;
  const actual = Buffer.from(m[1].trim(), "utf8");
  const expected = Buffer.from(expectedToken, "utf8");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

async function readHttpJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.length;
    if (total > 2 * 1024 * 1024) throw new Error("payload_too_large");
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

export async function startSugentDesktopBridgeServer(opts: {
  homeDir?: string;
  stateFilePath?: string;
  port?: number;
  host?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  agentApiRunner?: AgentApiRunner;
} = {}): Promise<{ port: number; token: string; stateFilePath: string; close: () => Promise<void> }> {
  const env = opts.env ?? process.env;
  const lsAddress = String(env.ANTIGRAVITY_LS_ADDRESS ?? "").trim();
  const csrfToken = String(env.ANTIGRAVITY_CSRF_TOKEN ?? "").trim();
  if (!lsAddress || !csrfToken) {
    throw new Error("ANTIGRAVITY_LS_ADDRESS and ANTIGRAVITY_CSRF_TOKEN are required to start desktop bridge server");
  }
  const homeDir = opts.homeDir ?? os.homedir();
  const stateFilePath = opts.stateFilePath ?? path.join(homeDir, ".config", "sugent", "antigravity-desktop-bridge.json");
  const host = opts.host?.trim() || "127.0.0.1";
  const token = crypto.randomBytes(32).toString("hex");
  const svc = createConversationServiceClient({
    lsAddress,
    csrfToken,
    homeDir,
    fetchImpl: opts.fetchImpl,
    agentApiRunner: opts.agentApiRunner,
  });

  const server = http.createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(body));
    };
    if (!safeBearerMatch(req.headers.authorization, token)) {
      return send(401, { ok: false, error: "unauthorized" });
    }
    const urlPath = (req.url || "/").split("?")[0];
    try {
      if (req.method === "GET" && urlPath === "/health") {
        const available = await svc.isAvailable();
        return send(available ? 200 : 503, { ok: available, lsAddress });
      }
      if (req.method !== "POST") return send(405, { ok: false, error: "method_not_allowed" });
      const b = await readHttpJson(req);
      if (urlPath === "/conversations/create") {
        const out = await svc.createConversation({
          prompt: String(b.prompt ?? ""),
          ...(typeof b.projectId === "string" ? { projectId: b.projectId } : {}),
          ...(typeof b.title === "string" ? { title: b.title } : {}),
          ...(typeof b.model === "string" ? { model: b.model } : {}),
          ...(Array.isArray(b.tags) ? { tags: b.tags.map(String) } : {}),
        });
        return send(out.ok ? 200 : 502, out);
      }
      if (urlPath === "/conversations/get") {
        const out = await svc.getConversation(String(b.conversationId ?? ""));
        return send(out.ok ? 200 : 502, out);
      }
      if (urlPath === "/conversations/update") {
        const ann = (b.annotations && typeof b.annotations === "object" ? b.annotations : {}) as Record<string, unknown>;
        const out = await svc.updateConversation(String(b.conversationId ?? ""), {
          ...(typeof ann.title === "string" ? { title: ann.title } : {}),
          ...(Array.isArray(ann.tags) ? { tags: ann.tags.map(String) } : {}),
          ...(typeof ann.pinned === "boolean" ? { pinned: ann.pinned } : {}),
          ...(typeof ann.archived === "boolean" ? { archived: ann.archived } : {}),
        });
        return send(out.ok ? 200 : 502, out);
      }
      if (urlPath === "/conversations/send-message") {
        const out = await svc.sendMessage({
          conversationId: String(b.conversationId ?? ""),
          content: String(b.content ?? ""),
          ...(typeof b.title === "string" ? { title: b.title } : {}),
        });
        return send(out.ok ? 200 : out.errorCode === "SESSION_UNAVAILABLE" ? 404 : 400, out);
      }
      return send(404, { ok: false, error: "not_found" });
    } catch (err) {
      return send(500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 0, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : Number(opts.port ?? 0);
  const state: DesktopBridgeState = {
    version: 1,
    host,
    port,
    token,
    pid: process.pid,
    updatedAtIso: new Date().toISOString(),
  };
  writeStateAtomic600(stateFilePath, state);

  const close = async () => {
    try {
      if (fs.existsSync(stateFilePath)) {
        const cur = JSON.parse(fs.readFileSync(stateFilePath, "utf8")) as { token?: unknown };
        if (cur?.token === token) fs.unlinkSync(stateFilePath);
      }
    } catch {
      /* ignore state cleanup error */
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { port, token, stateFilePath, close };
}

export function createDesktopBridgeClient(opts: {
  homeDir?: string;
  stateFilePath?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  agentApiRunner?: AgentApiRunner;
} = {}): DesktopBridgeClient {
  const env = opts.env ?? process.env;
  const homeDir = opts.homeDir ?? os.homedir();
  const defaultStatePath = path.join(homeDir, ".config", "sugent", "antigravity-desktop-bridge.json");
  const stateFilePath = opts.stateFilePath ?? defaultStatePath;
  const fetchFn = opts.fetchImpl ?? fetch;
  const isLiveHostDefaultState =
    path.resolve(stateFilePath) === path.resolve(os.homedir(), ".config", "sugent", "antigravity-desktop-bridge.json");
  const blockLiveHostInTest =
    isBridgeTestRuntimeEnv(env) && (isLiveHostDefaultState || (!opts.stateFilePath && !opts.fetchImpl));

  const readState = (): DesktopBridgeState | undefined => {
    if (blockLiveHostInTest || !fs.existsSync(stateFilePath)) return undefined;
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFilePath, "utf8")) as Partial<DesktopBridgeState>;
      if (
        parsed.host === "127.0.0.1" &&
        typeof parsed.port === "number" &&
        Number.isFinite(parsed.port) &&
        parsed.port > 0 &&
        typeof parsed.token === "string" &&
        parsed.token.trim().length > 0
      ) {
        return parsed as DesktopBridgeState;
      }
    } catch {
      return undefined;
    }
    return undefined;
  };
  const directLsClient = (): DesktopBridgeClient | undefined => {
    if (blockLiveHostInTest) return undefined;
    const lsAddress = String(env.ANTIGRAVITY_LS_ADDRESS ?? "").trim();
    const csrfToken = String(env.ANTIGRAVITY_CSRF_TOKEN ?? "").trim();
    if (!lsAddress || !csrfToken) return undefined;
    return createConversationServiceClient({ lsAddress, csrfToken, homeDir, fetchImpl: fetchFn, agentApiRunner: opts.agentApiRunner });
  };
  const callBridge = async <T>(
    method: "GET" | "POST",
    routePath: string,
    body?: Record<string, unknown>,
    timeoutMs = 8_000,
  ): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> => {
    const st = readState();
    if (!st) return { ok: false, status: 0, data: null, error: "desktop_bridge_unavailable" };
    try {
      const res = await fetchFn(`http://127.0.0.1:${st.port}${routePath}`, {
        method,
        headers: {
          Authorization: `Bearer ${st.token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      const data = text.trim() ? (JSON.parse(text) as T) : null;
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      return { ok: false, status: 0, data: null, error: err instanceof Error ? err.message : String(err) };
    }
  };

  return {
    async isAvailable(): Promise<boolean> {
      const direct = directLsClient();
      if (direct) return direct.isAvailable();
      const res = await callBridge<{ ok?: boolean }>("GET", "/health", undefined, 2_500);
      return Boolean(res.ok && res.data?.ok);
    },
    async createConversation(params) {
      const direct = directLsClient();
      if (direct) return direct.createConversation(params);
      const res = await callBridge<{ ok?: boolean; conversationId?: string; projectId?: string; runState?: string; error?: string }>(
        "POST",
        "/conversations/create",
        params as Record<string, unknown>,
        15_000,
      );
      if (!res.data) return { ok: false, error: res.error || "desktop_bridge_unreachable" };
      return { ok: Boolean(res.data.ok), ...res.data };
    },
    async getConversation(conversationId) {
      const direct = directLsClient();
      if (direct) return direct.getConversation(conversationId);
      const res = await callBridge<DesktopConversationSummary>("POST", "/conversations/get", { conversationId }, 5_000);
      if (!res.data) return { ok: false, exists: false, conversationId, error: res.error || "desktop_bridge_unreachable" };
      return res.data;
    },
    async updateConversation(conversationId, annotations) {
      const direct = directLsClient();
      if (direct) return direct.updateConversation(conversationId, annotations);
      const res = await callBridge<{ ok?: boolean; error?: string }>("POST", "/conversations/update", { conversationId, annotations }, 5_000);
      return res.data ? { ok: Boolean(res.data.ok), ...(res.data.error ? { error: res.data.error } : {}) } : { ok: false, error: res.error || "desktop_bridge_unreachable" };
    },
    async sendMessage(params) {
      const direct = directLsClient();
      if (direct) return direct.sendMessage(params);
      const res = await callBridge<{ ok?: boolean; errorCode?: "SESSION_UNAVAILABLE" | "SUBAGENT_DISPATCH_FORBIDDEN" | "AGENTAPI_FAILED"; error?: string }>(
        "POST",
        "/conversations/send-message",
        params as Record<string, unknown>,
        20_000,
      );
      if (!res.data) return { ok: false, errorCode: "AGENTAPI_FAILED", error: res.error || "desktop_bridge_unreachable" };
      return { ok: Boolean(res.data.ok), ...res.data };
    },
  };
}

export interface StageDesktopSidecarResult {
  sidecarId: string;
  sidecarDir: string;
  sidecarJsonPath: string;
  configJsonPath: string;
  configUpdated: boolean;
}

export function stageSugentDesktopBridgeSidecar(opts: {
  homeDir?: string;
  repoRootDir: string;
  nodeBinPath?: string;
  sidecarId?: string;
  enableInConfigJson?: boolean;
}): StageDesktopSidecarResult {
  const homeDir = opts.homeDir ?? os.homedir();
  const sidecarId = opts.sidecarId?.trim() || "sugent-desktop-bridge";
  const sidecarsRoot = path.resolve(homeDir, ".gemini", "config", "sidecars");
  const sidecarDir = path.join(sidecarsRoot, sidecarId);
  const sidecarJsonPath = path.join(sidecarDir, "sidecar.json");
  const configJsonPath = path.resolve(homeDir, ".gemini", "config", "config.json");

  for (const checkPath of [sidecarsRoot, sidecarDir, sidecarJsonPath, configJsonPath]) {
    if (fs.existsSync(checkPath) && fs.lstatSync(checkPath).isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symbolic link at ${checkPath}`);
    }
  }

  fs.mkdirSync(sidecarDir, { recursive: true, mode: 0o755 });
  const rawRoot = path.resolve(opts.repoRootDir);
  const resolvedRepoRoot =
    path.basename(rawRoot) === "dist" && fs.existsSync(path.join(path.dirname(rawRoot), "package.json"))
      ? path.dirname(rawRoot)
      : rawRoot;
  const entryScript = path.join(resolvedRepoRoot, "dist", "src", "cli", "antigravity-desktop-sidecar.js");
  const sidecarPayload = {
    display_name: "Sugent Desktop Dispatch Bridge",
    description: "Authenticated 127.0.0.1 bridge so Sugent edge-tentacle dispatches coding tasks directly into Antigravity Desktop App",
    command: opts.nodeBinPath?.trim() || process.execPath,
    args: [entryScript],
    restart_policy: "always",
  };
  writeStateAtomic600(sidecarJsonPath, sidecarPayload);
  fs.chmodSync(sidecarJsonPath, 0o644);

  let configUpdated = false;
  if (opts.enableInConfigJson) {
    let configObj: Record<string, unknown> = {};
    if (fs.existsSync(configJsonPath)) {
      const raw = fs.readFileSync(configJsonPath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        configObj = parsed as Record<string, unknown>;
      }
      const bakPath = `${configJsonPath}.sugent.bak`;
      fs.writeFileSync(bakPath, raw, { encoding: "utf8", mode: 0o600 });
      fs.chmodSync(bakPath, 0o600);
    }
    const existingSidecars =
      configObj.sidecars && typeof configObj.sidecars === "object" && !Array.isArray(configObj.sidecars)
        ? { ...(configObj.sidecars as Record<string, unknown>) }
        : {};
    const prevEntry =
      existingSidecars[sidecarId] && typeof existingSidecars[sidecarId] === "object" && !Array.isArray(existingSidecars[sidecarId])
        ? (existingSidecars[sidecarId] as Record<string, unknown>)
        : {};
    existingSidecars[sidecarId] = { ...prevEntry, enabled: true, schemaVersion: 1 };
    configObj.sidecars = existingSidecars;
    writeStateAtomic600(configJsonPath, configObj);
    configUpdated = true;
  }

  return { sidecarId, sidecarDir, sidecarJsonPath, configJsonPath, configUpdated };
}
