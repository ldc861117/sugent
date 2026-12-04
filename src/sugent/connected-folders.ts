/**
 * Wave V2 — Connected Folders (parent-root sandbox, safe doc writes with snapshot Undo,
 * Git-repo Antigravity delegation, and offline Mac lid-sleep wakeup queue).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isSensitiveFilePath } from "./authorized-file-reader.js";
import type { RedlineAuditStorePort } from "./deterministic-redlines.js";

export interface FolderFileEntry {
  relativePath: string;
  sizeBytes: number;
  modifiedAtIso: string;
}

export interface CandidateFolderItem {
  folderId: string;
  nodeId: string;
  displayName: string;
  parentLabel: string;
  relativeName: string;
  rootPath?: string;
  isGitRepo: boolean;
  active: boolean;
  updatedAtIso: string;
}

export interface FolderSnapshotRecord {
  snapshotId: string;
  folderId: string;
  nodeId: string;
  displayName: string;
  relativePath: string;
  existedBefore: boolean;
  summary: string;
  createdAtIso: string;
  revertedAtIso?: string;
}

export interface PendingWakeFolderWrite {
  queueId: string;
  commandId?: string;
  folderId: string;
  nodeId: string;
  relativePath: string;
  summary: string;
  queuedAtIso: string;
  status: "queued_offline" | "dispatched" | "completed" | "failed";
}

export interface ConnectedFoldersSnapshot {
  candidates: CandidateFolderItem[];
  activeCount: number;
  filesByFolderId: Record<string, FolderFileEntry[]>;
  recentSnapshots: FolderSnapshotRecord[];
  pendingWakeWrites: PendingWakeFolderWrite[];
}

const FORBIDDEN_ROOT_NAMES = new Set([
  "desktop", "downloads", "pictures", "movies", "music", "library",
  ".ssh", ".gnupg", ".aws", ".kube", ".docker", "applications", "system",
]);
const WALK_SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "release", "build", ".next", ".venv", "venv",
  "__pycache__", "target", ".turbo", ".cache", ".worktrees", ".superpowers",
]);
const DIRECT_DOC_EXTS = new Set([".md", ".mdx", ".txt", ".json", ".yaml", ".yml", ".toml", ".csv", ".tsv"]);
const REPO_PROTECTED_JSON = new Set(["package.json", "package-lock.json", "tsconfig.json", "tsconfig.build.json", "pnpm-lock.yaml"]);
const MAX_FOLDER_FILE_BYTES = 1024 * 1024;

export function classifyConnectedFolderWriteTarget(
  relativePath: string,
  isGitRepo: boolean,
): { policy: "direct_doc_with_snapshot" | "delegate_antigravity" | "deny_sensitive"; reason?: string } {
  const clean = String(relativePath ?? "").trim().replace(/\\/g, "/");
  if (!clean || clean.startsWith("/") || clean.split("/").some((s) => s === ".." || s === "")) {
    return { policy: "deny_sensitive", reason: "INVALID_RELATIVE_PATH" };
  }
  if (isSensitiveFilePath(clean)) {
    return { policy: "deny_sensitive", reason: "SENSITIVE_FILE_BLOCKED" };
  }
  const base = path.basename(clean).toLowerCase();
  const ext = path.extname(base);
  if (isGitRepo && REPO_PROTECTED_JSON.has(base)) {
    return { policy: "delegate_antigravity", reason: "GIT_CONFIG_REQUIRES_GATES" };
  }
  if (DIRECT_DOC_EXTS.has(ext)) {
    return { policy: "direct_doc_with_snapshot" };
  }
  if (isGitRepo) {
    return { policy: "delegate_antigravity", reason: "GIT_CODE_REQUIRES_GATES" };
  }
  return { policy: "deny_sensitive", reason: "UNSUPPORTED_BINARY_OR_SCRIPT_EXT" };
}

export function isForbiddenFolderRoot(dirPath: string): boolean {
  const clean = path.resolve(String(dirPath || "").trim());
  const parts = clean.split(path.sep).filter(Boolean).map((p) => p.toLowerCase());
  return parts.some((p) => FORBIDDEN_ROOT_NAMES.has(p));
}

export function computeConnectedFolderId(nodeId: string, absRootPath: string): string {
  const real = (() => {
    try { return fs.realpathSync(path.resolve(absRootPath)); } catch { return path.resolve(absRootPath); }
  })();
  return `${nodeId}:${crypto.createHash("sha1").update(real).digest("hex").slice(0, 10)}`;
}

function safePathInsideRoot(folderRoot: string, relativePath: string): { ok: true; realFile: string; realRoot: string; relNorm: string } | { ok: false; errorCode: string; message: string } {
  const clean = String(relativePath ?? "").trim().replace(/\\/g, "/");
  if (!clean || clean.startsWith("/") || clean.split("/").some((s) => s === ".." || s === "")) {
    return { ok: false, errorCode: "INVALID_PATH", message: "路径非法" };
  }
  if (isSensitiveFilePath(clean)) {
    return { ok: false, errorCode: "SENSITIVE_FILE_BLOCKED", message: "禁止访问密钥、数据库或环境配置" };
  }
  try {
    const realRoot = fs.realpathSync(path.resolve(folderRoot));
    const candidate = path.resolve(realRoot, clean);
    const parent = path.dirname(candidate);
    if (!fs.existsSync(parent)) {
      const rel = path.relative(realRoot, candidate);
      if (rel.startsWith("..") || path.isAbsolute(rel)) return { ok: false, errorCode: "OUTSIDE_ROOT", message: "路径越界" };
      return { ok: true, realFile: candidate, realRoot, relNorm: clean };
    }
    const realParent = fs.realpathSync(parent);
    if (realParent !== realRoot && !realParent.startsWith(`${realRoot}${path.sep}`)) {
      return { ok: false, errorCode: "SYMLINK_ESCAPE", message: "检测到符号链接越界" };
    }
    if (fs.existsSync(candidate)) {
      const st = fs.lstatSync(candidate);
      if (st.isSymbolicLink() || !st.isFile()) return { ok: false, errorCode: "NOT_REGULAR_FILE", message: "目标不是普通文件" };
      const realFile = fs.realpathSync(candidate);
      if (realFile !== realRoot && !realFile.startsWith(`${realRoot}${path.sep}`)) {
        return { ok: false, errorCode: "SYMLINK_ESCAPE", message: "文件路径越界" };
      }
      return { ok: true, realFile, realRoot, relNorm: clean };
    }
    return { ok: true, realFile: candidate, realRoot, relNorm: clean };
  } catch (err) {
    return { ok: false, errorCode: "PATH_CHECK_FAILED", message: (err as Error).message };
  }
}

export function listConnectedFolderFilesLocally(folderRoot: string, maxFiles = 50): FolderFileEntry[] {
  if (!folderRoot || !fs.existsSync(folderRoot) || isForbiddenFolderRoot(folderRoot)) return [];
  const entries: FolderFileEntry[] = [];
  const stack: Array<{ dir: string; depth: number }> = [{ dir: path.resolve(folderRoot), depth: 0 }];
  while (stack.length > 0 && entries.length < maxFiles * 3) {
    const cur = stack.pop()!;
    let children: fs.Dirent[] = [];
    try { children = fs.readdirSync(cur.dir, { withFileTypes: true }); } catch { continue; }
    for (const ch of children) {
      if (ch.isSymbolicLink() || ch.name.startsWith(".")) continue;
      if (ch.isDirectory()) {
        if (!WALK_SKIP_DIRS.has(ch.name.toLowerCase()) && cur.depth < 3) {
          stack.push({ dir: path.join(cur.dir, ch.name), depth: cur.depth + 1 });
        }
        continue;
      }
      if (!ch.isFile()) continue;
      const full = path.join(cur.dir, ch.name);
      const rel = path.relative(folderRoot, full).replace(/\\/g, "/");
      if (isSensitiveFilePath(rel)) continue;
      try {
        const st = fs.statSync(full);
        if (st.size > MAX_FOLDER_FILE_BYTES) continue;
        entries.push({ relativePath: rel, sizeBytes: st.size, modifiedAtIso: new Date(st.mtimeMs).toISOString() });
      } catch { /* ignore */ }
    }
  }
  return entries.sort((a, b) => b.modifiedAtIso.localeCompare(a.modifiedAtIso)).slice(0, maxFiles);
}

export function readConnectedFolderFileLocally(
  folderRoot: string,
  relativePath: string,
  maxChars = 24_000,
): { ok: true; relativePath: string; content: string; truncated: boolean } | { ok: false; errorCode: string; message: string } {
  const safe = safePathInsideRoot(folderRoot, relativePath);
  if (!safe.ok) return safe;
  if (!fs.existsSync(safe.realFile)) return { ok: false, errorCode: "FILE_NOT_FOUND", message: "文件不存在" };
  const st = fs.statSync(safe.realFile);
  if (st.size > MAX_FOLDER_FILE_BYTES) return { ok: false, errorCode: "FILE_TOO_LARGE", message: "文件超过 1MB 限制" };
  const raw = fs.readFileSync(safe.realFile, "utf8");
  const truncated = raw.length > maxChars;
  return { ok: true, relativePath: safe.relNorm, content: truncated ? raw.slice(0, maxChars) : raw, truncated };
}

export function scanParentRootsForCandidateFolders(
  parentRoots: readonly string[],
  nodeId: string,
  nowIso = new Date().toISOString(),
): Array<CandidateFolderItem & { rootPath: string; sampleFiles: FolderFileEntry[] }> {
  const results: Array<CandidateFolderItem & { rootPath: string; sampleFiles: FolderFileEntry[] }> = [];
  const seenRoots = new Set<string>();
  for (const rawParent of parentRoots) {
    const parentAbs = path.resolve(String(rawParent || "").trim());
    if (!parentAbs || !fs.existsSync(parentAbs) || isForbiddenFolderRoot(parentAbs)) continue;
    let realParent: string;
    try { realParent = fs.realpathSync(parentAbs); } catch { continue; }
    const parentLabel = path.basename(realParent) || realParent;
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(realParent, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      if (ent.isSymbolicLink() || !ent.isDirectory() || ent.name.startsWith(".")) continue;
      if (FORBIDDEN_ROOT_NAMES.has(ent.name.toLowerCase()) || WALK_SKIP_DIRS.has(ent.name.toLowerCase())) continue;
      const childAbs = path.join(realParent, ent.name);
      let realChild: string;
      try { realChild = fs.realpathSync(childAbs); } catch { continue; }
      if (seenRoots.has(realChild)) continue;
      seenRoots.add(realChild);
      const isGitRepo = fs.existsSync(path.join(realChild, ".git"));
      const folderId = computeConnectedFolderId(nodeId, realChild);
      results.push({
        folderId,
        nodeId,
        displayName: ent.name,
        parentLabel,
        relativeName: `${parentLabel}/${ent.name}`,
        rootPath: realChild,
        isGitRepo,
        active: false,
        updatedAtIso: nowIso,
        sampleFiles: listConnectedFolderFilesLocally(realChild, 30),
      });
    }
  }
  return results.sort((a, b) => a.relativeName.localeCompare(b.relativeName)).slice(0, 80);
}

export function applyConnectedFolderDocWriteLocally(params: {
  folderRoot: string;
  folderId: string;
  nodeId: string;
  displayName: string;
  relativePath: string;
  content: string;
  summary?: string;
  snapshotDir: string;
  nowIso?: string;
}): { ok: true; snapshot: FolderSnapshotRecord } | { ok: false; policy: "delegate_antigravity" | "deny_sensitive"; errorCode: string; message: string } {
  const isGitRepo = fs.existsSync(path.join(params.folderRoot, ".git"));
  const cls = classifyConnectedFolderWriteTarget(params.relativePath, isGitRepo);
  if (cls.policy !== "direct_doc_with_snapshot") {
    return { ok: false, policy: cls.policy, errorCode: cls.reason || "WRITE_BLOCKED", message: `策略拦截：${cls.reason}` };
  }
  const safe = safePathInsideRoot(params.folderRoot, params.relativePath);
  if (!safe.ok) return { ok: false, policy: "deny_sensitive", errorCode: safe.errorCode, message: safe.message };

  const existedBefore = fs.existsSync(safe.realFile);
  const previousContent = existedBefore ? fs.readFileSync(safe.realFile, "utf8") : "";
  const createdAtIso = params.nowIso ?? new Date().toISOString();
  const snapshotId = `cfs-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  fs.mkdirSync(params.snapshotDir, { recursive: true, mode: 0o700 });
  const snapFile = path.join(params.snapshotDir, `${snapshotId}.json`);
  const record: FolderSnapshotRecord = {
    snapshotId,
    folderId: params.folderId,
    nodeId: params.nodeId,
    displayName: params.displayName,
    relativePath: safe.relNorm,
    existedBefore,
    summary: String(params.summary || `更新 ${safe.relNorm}`).slice(0, 120),
    createdAtIso,
  };
  fs.writeFileSync(snapFile, JSON.stringify({ ...record, folderRoot: safe.realRoot, previousContent }, null, 2), { mode: 0o600 });
  fs.mkdirSync(path.dirname(safe.realFile), { recursive: true });
  fs.writeFileSync(safe.realFile, params.content, "utf8");
  return { ok: true, snapshot: record };
}

export function undoConnectedFolderSnapshotLocally(params: {
  snapshotDir: string;
  snapshotId: string;
  allowedRoots: readonly string[];
  nowIso?: string;
}): { ok: true; snapshot: FolderSnapshotRecord } | { ok: false; errorCode: string; message: string } {
  const cleanId = path.basename(String(params.snapshotId ?? "").trim());
  if (!cleanId) return { ok: false, errorCode: "MISSING_SNAPSHOT_ID", message: "缺少快照 ID" };
  const snapFile = path.join(params.snapshotDir, `${cleanId}.json`);
  if (!fs.existsSync(snapFile)) return { ok: false, errorCode: "SNAPSHOT_NOT_FOUND", message: "未找到历史快照" };
  const parsed = JSON.parse(fs.readFileSync(snapFile, "utf8")) as FolderSnapshotRecord & {
    folderRoot: string;
    previousContent?: string;
  };
  if (parsed.revertedAtIso) {
    return { ok: false, errorCode: "ALREADY_REVERTED", message: "该修改已完成回滚" };
  }
  const realFolder = fs.realpathSync(path.resolve(parsed.folderRoot));
  const rootAllowed = params.allowedRoots.some((r) => {
    try {
      const rr = fs.realpathSync(path.resolve(r));
      return realFolder === rr || realFolder.startsWith(`${rr}${path.sep}`);
    } catch { return false; }
  });
  if (!rootAllowed || isForbiddenFolderRoot(realFolder)) {
    return { ok: false, errorCode: "OUTSIDE_ALLOWED_PARENT", message: "快照目录已不在白名单沙盒内" };
  }
  const safe = safePathInsideRoot(realFolder, parsed.relativePath);
  if (!safe.ok) return safe;

  if (!parsed.existedBefore) {
    if (fs.existsSync(safe.realFile)) fs.unlinkSync(safe.realFile);
  } else {
    fs.mkdirSync(path.dirname(safe.realFile), { recursive: true });
    fs.writeFileSync(safe.realFile, parsed.previousContent ?? "", "utf8");
  }
  const revertedAtIso = params.nowIso ?? new Date().toISOString();
  const nextRecord: FolderSnapshotRecord = {
    snapshotId: parsed.snapshotId,
    folderId: parsed.folderId,
    nodeId: parsed.nodeId,
    displayName: parsed.displayName,
    relativePath: parsed.relativePath,
    existedBefore: parsed.existedBefore,
    summary: parsed.summary,
    createdAtIso: parsed.createdAtIso,
    revertedAtIso,
  };
  fs.writeFileSync(snapFile, JSON.stringify({ ...nextRecord, folderRoot: realFolder, previousContent: parsed.previousContent ?? "" }, null, 2), { mode: 0o600 });
  return { ok: true, snapshot: nextRecord };
}

interface PersistedConnectedFoldersState {
  version: 1;
  activatedIds: string[];
  foldersById: Record<string, CandidateFolderItem>;
  filesByFolderId: Record<string, FolderFileEntry[]>;
  recentSnapshots: FolderSnapshotRecord[];
  pendingWakeWrites: PendingWakeFolderWrite[];
}

export class ConnectedFoldersManager {
  private static readonly KV_KEY = "connected_folders_v1";
  private cached?: PersistedConnectedFoldersState;

  constructor(private readonly store?: RedlineAuditStorePort) {}

  private state(): PersistedConnectedFoldersState {
    if (this.cached) return this.cached;
    const saved = this.store?.getJson<Partial<PersistedConnectedFoldersState>>(ConnectedFoldersManager.KV_KEY);
    this.cached = {
      version: 1,
      activatedIds: Array.isArray(saved?.activatedIds) ? saved.activatedIds.map(String) : [],
      foldersById: saved?.foldersById && typeof saved.foldersById === "object" ? saved.foldersById : {},
      filesByFolderId: saved?.filesByFolderId && typeof saved.filesByFolderId === "object" ? saved.filesByFolderId : {},
      recentSnapshots: Array.isArray(saved?.recentSnapshots) ? saved.recentSnapshots.slice(0, 30) : [],
      pendingWakeWrites: Array.isArray(saved?.pendingWakeWrites) ? saved.pendingWakeWrites.slice(0, 30) : [],
    };
    return this.cached;
  }

  private persist(): void {
    this.store?.setJson(ConnectedFoldersManager.KV_KEY, this.state());
  }

  ingestNodeFolders(
    nodeId: string,
    incoming: ReadonlyArray<CandidateFolderItem & { sampleFiles?: FolderFileEntry[] }>,
    nowIso = new Date().toISOString(),
  ): void {
    const st = this.state();
    const activeSet = new Set(st.activatedIds);
    for (const f of incoming) {
      if (!f.folderId || isForbiddenFolderRoot(f.rootPath || f.displayName)) continue;
      const active = activeSet.has(f.folderId);
      st.foldersById[f.folderId] = {
        folderId: f.folderId,
        nodeId: f.nodeId || nodeId,
        displayName: f.displayName,
        parentLabel: f.parentLabel,
        relativeName: f.relativeName,
        ...(f.rootPath ? { rootPath: f.rootPath } : {}),
        isGitRepo: Boolean(f.isGitRepo),
        active,
        updatedAtIso: f.updatedAtIso || nowIso,
      };
      if (Array.isArray(f.sampleFiles)) {
        st.filesByFolderId[f.folderId] = f.sampleFiles.slice(0, 50);
      }
    }
    this.persist();
  }

  toggleFolder(folderId: string, active: boolean): { ok: boolean; folder?: CandidateFolderItem } {
    const st = this.state();
    const target = st.foldersById[folderId];
    if (!target) return { ok: false };
    const nextIds = new Set(st.activatedIds);
    if (active) nextIds.add(folderId);
    else nextIds.delete(folderId);
    st.activatedIds = [...nextIds];
    target.active = active;
    this.persist();
    return { ok: true, folder: { ...target } };
  }

  getFolder(folderId: string): CandidateFolderItem | undefined {
    const f = this.state().foldersById[folderId];
    return f ? { ...f, active: this.state().activatedIds.includes(f.folderId) } : undefined;
  }

  recordSnapshot(snap: FolderSnapshotRecord): void {
    const st = this.state();
    st.recentSnapshots = [snap, ...st.recentSnapshots.filter((s) => s.snapshotId !== snap.snapshotId)].slice(0, 30);
    this.persist();
  }

  markSnapshotReverted(snapshotId: string, atIso = new Date().toISOString()): void {
    const st = this.state();
    const item = st.recentSnapshots.find((s) => s.snapshotId === snapshotId);
    if (item) {
      item.revertedAtIso = atIso;
      this.persist();
    }
  }

  recordPendingWrite(item: PendingWakeFolderWrite): void {
    const st = this.state();
    st.pendingWakeWrites = [item, ...st.pendingWakeWrites.filter((p) => p.queueId !== item.queueId)].slice(0, 30);
    this.persist();
  }

  updatePendingWriteByCommandId(commandId: string, status: PendingWakeFolderWrite["status"]): void {
    const st = this.state();
    const hit = st.pendingWakeWrites.find((p) => p.commandId === commandId);
    if (hit) {
      hit.status = status;
      this.persist();
    }
  }

  getSnapshot(): ConnectedFoldersSnapshot {
    const st = this.state();
    const activeSet = new Set(st.activatedIds);
    const candidates = Object.values(st.foldersById)
      .map((f) => ({ ...f, active: activeSet.has(f.folderId) }))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.relativeName.localeCompare(b.relativeName));
    const filesByFolderId: Record<string, FolderFileEntry[]> = {};
    for (const f of candidates) {
      if (f.active) filesByFolderId[f.folderId] = st.filesByFolderId[f.folderId] ?? [];
    }
    return {
      candidates,
      activeCount: activeSet.size,
      filesByFolderId,
      recentSnapshots: [...st.recentSnapshots],
      pendingWakeWrites: [...st.pendingWakeWrites],
    };
  }
}
