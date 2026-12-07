import { execFile, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inspectSessionPauseAndSummary } from "./antigravity-artifacts.js";
import type { AntigravitySurface } from "./antigravity-bridge.js";
import {
  applyConnectedFolderDocWriteLocally,
  readConnectedFolderFileLocally,
  scanParentRootsForCandidateFolders,
  undoConnectedFolderSnapshotLocally,
  type CandidateFolderItem,
  type FolderFileEntry,
  type FolderSnapshotRecord,
} from "./connected-folders.js";
import type {
  OpsInboxItem,
  OpsRemoteCommand,
  OpsRepoGitSyncSummary,
  OpsRepoPlanDocSummary,
  OpsRepoTaskQueueItem,
  OpsRepoTasksSummary,
  OpsRoadmapItemSummary,
  OpsRoadmapNodeSummary,
  OpsStewardPendingSnapshot,
  OpsStewardProjectItem,
} from "./ops-bridge-client.js";

export type EdgePrivacyTier = 0 | 1 | 2;

export type EdgeCommandAction =
  | "dispatch_antigravity_new"
  | "dispatch_antigravity_resume"
  | "sync_pulse_now"
  | "read_repo_doc"
  | "execute_approved_inbox"
  | "confirm_repo_status"
  | "read_connected_folder_file"
  | "write_connected_folder_doc"
  | "undo_connected_folder_snapshot";

export interface HostPresenceSnapshot {
  hostIdleMs?: number;
  screenLocked?: boolean;
  ownerAwayFromDesk: boolean;
}

export type EdgeCommandStatus = "pending" | "accepted" | "completed" | "failed";

export interface EdgeSessionPulseInput {
  projectKey: string;
  workspaceRoot?: string;
  workspaceUris?: readonly string[];
  surface?: string;
  sessionRole?: string;
  conversationId: string;
  title: string;
  isRunning: boolean;
  hasError?: boolean;
  stepCount: number;
  lastUserInputStepIndex?: number;
  activeSubagentCount: number;
  subagentCount?: number;
  lastModifiedMs?: number;
  lastUserViewMs?: number;
}

export interface EdgeRunningSessionSummary {
  conversationId: string;
  title: string;
  stepCount: number;
  activeSubagentCount: number;
  subagentCount?: number;
  lastModifiedMs?: number;
  nodeId?: string;
  jointRepoPeers?: string[];
}

export interface EdgeRecentSessionSummary {
  conversationId: string;
  title: string;
  runState: "running" | "paused_needs_decision" | "idle_completed" | "error_blocked";
  pauseKind?: "ask_question" | "plan_approval" | "error";
  stepCount: number;
  activeSubagentCount: number;
  lastModifiedMs?: number;
  lastUserViewMs?: number;
  viewedInWindow: boolean;
  nodeId?: string;
  jointRepoPeers?: string[];
  taskProgressText?: string;
  latestSummarySnippet?: string;
  pendingQuestion?: { question: string; options: string[] };
  previewScreenshots?: string[];
}

export interface EdgeProjectPulseItem extends OpsStewardProjectItem {
  runningSessions?: EdgeRunningSessionSummary[];
  recentSessions?: EdgeRecentSessionSummary[];
}

export interface ParsedRepoStatus {
  stageGoal?: string;
  landed: string[];
  inflight: Array<{ text: string; nodeId?: string; surface?: string; updatedAt?: string }>;
  nextActions: string[];
  blockers: string[];
  reviewState?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface ParsedRepoRoadmap {
  schemaVersion?: number;
  title?: string;
  activeNodeId?: string;
  activeNode?: {
    id?: string;
    kind?: string;
    code?: string;
    title: string;
    status: string;
    progress: {
      done: number;
      total: number;
      pct: number;
      codeDone?: number;
      codeTotal?: number;
      realDone?: number;
      realTotal?: number;
    };
    inProgressCount?: number;
    todoCount?: number;
    blockedCount?: number;
    hasExitGate?: boolean;
  };
  totals: {
    done: number;
    total: number;
    pct: number;
    codeDone?: number;
    codeTotal?: number;
    realDone?: number;
    realTotal?: number;
  };
  overallProgress?: {
    done: number;
    inProgress: number;
    todo: number;
    blocked: number;
    total: number;
    pct: number;
  };
  nodes?: OpsRoadmapNodeSummary[];
}

export interface ScanLocalProjectsForEdgeOptions {
  projectsRootDirs: readonly string[];
  homeDir?: string;
  nodeId: string;
  defaultTier?: EdgePrivacyTier;
  resolveTier?: (projectKey: string, repoPath: string) => EdgePrivacyTier;
  sessions?: ReadonlyArray<EdgeSessionPulseInput>;
  nowIso?: string;
  maxProjects?: number;
}

export interface EdgeNodeStatus {
  nodeId: string;
  platform?: string;
  hostname?: string;
  lastSeenAtIso: string;
  online: boolean;
  staleAfterMs: number;
  projectCount: number;
}

export type EdgeDelegationMode =
  | "fast_fix"
  | "native_plan"
  | "multi_repo_joint"
  | "tasks_queue_teamwork";

export type EdgeExecutionTarget =
  | "local_antigravity"
  | "antigravity_remote_sandbox";

export interface EdgeQueuedCommand extends OpsRemoteCommand {
  id: string;
  targetNodeId: string;
  action: EdgeCommandAction;
  title: string;
  summary?: string;
  prompt?: string;
  conversationId?: string;
  projectKey?: string;
  workspaceHint?: string;
  additionalWorkspaceHints?: string[];
  delegationMode?: EdgeDelegationMode;
  executionTarget?: EdgeExecutionTarget;
  remoteProject?: string;
  docPath?: string;
  docContent?: string;
  folderId?: string;
  relativePath?: string;
  snapshotId?: string;
  folderSnapshot?: FolderSnapshotRecord;
  status: EdgeCommandStatus;
  createdAtIso: string;
  pulledAtIso?: string;
  ackedAtIso?: string;
  updatedAtIso?: string;
  pullCount?: number;
}

export interface EdgeTentacleHubOptions {
  dataDir: string;
  edgeTokens?: readonly string[];
  staleAfterMs?: number;
  commandLeaseMs?: number;
  maxCommandHistory?: number;
  now?: () => number;
}

export interface EdgeIngestPulseInput {
  nodeId: string;
  platform?: string;
  hostname?: string;
  atIso?: string;
  hostPresence?: HostPresenceSnapshot;
  projects: readonly EdgeProjectPulseItem[];
  candidateFolders?: ReadonlyArray<CandidateFolderItem & { sampleFiles?: FolderFileEntry[] }>;
}

export interface EdgeEnqueueCommandInput {
  targetNodeId: string;
  action: EdgeCommandAction;
  title: string;
  summary?: string;
  prompt?: string;
  conversationId?: string;
  projectKey?: string;
  workspaceHint?: string;
  additionalWorkspaceHints?: string[];
  delegationMode?: EdgeDelegationMode;
  executionTarget?: EdgeExecutionTarget;
  remoteProject?: string;
  docPath?: string;
  docContent?: string;
  folderId?: string;
  relativePath?: string;
  snapshotId?: string;
  createdAtIso?: string;
}

export interface EdgeAckCommandInput {
  nodeId: string;
  status: "accepted" | "completed" | "failed";
  summary?: string;
  conversationId?: string;
  docPath?: string;
  docContent?: string;
  folderSnapshot?: FolderSnapshotRecord;
  atIso?: string;
}

export interface EdgeAckCommandResult {
  ok: boolean;
  idempotent?: boolean;
  command?: EdgeQueuedCommand;
  ownerNotifyText?: string;
}

export interface EdgeHubSystemAlert {
  id: string;
  kind: string;
  title: string;
  message: string;
  recoveryCommand?: string;
  sinceIso: string;
}

export interface EdgeTentacleRunnerCycleResult {
  pulseOk: boolean;
  projectCount: number;
  commandsExecuted: number;
  alertsDelivered?: EdgeHubSystemAlert[];
  errors: string[];
}

export interface EdgeTentacleRunnerOptions {
  hubUrl: string;
  edgeToken: string;
  nodeId: string;
  projectsRootDirs: readonly string[];
  homeDir?: string;
  fetchImpl?: typeof fetch;
  scanSessions?: () => ReadonlyArray<EdgeSessionPulseInput>;
  dispatchAntigravity?: (
    cmd: EdgeQueuedCommand,
  ) => Promise<{
    ok: boolean;
    summary?: string;
    conversationId?: string;
    launchedAsync?: boolean;
    dispatchSurface?: "desktop_app" | "agy_cli" | "remote_sandbox";
  }>;
  readRepoDoc?: (
    cmd: EdgeQueuedCommand,
  ) => Promise<{ ok: boolean; summary?: string; docPath?: string; docContent?: string }>;
  confirmRepoStatus?: (
    cmd: EdgeQueuedCommand,
  ) => Promise<{ ok: boolean; summary?: string }>;
  probeHostPresence?: () => HostPresenceSnapshot;
  notifyDesktopAlert?: (alert: EdgeHubSystemAlert) => Promise<void> | void;
  alertCooldownMs?: number;
  onCycle?: (result: EdgeTentacleRunnerCycleResult) => void;
  intervalMs?: number;
  nowIso?: () => string;
  defaultTier?: EdgePrivacyTier;
  resolveTier?: (projectKey: string, repoPath: string) => EdgePrivacyTier;
  platform?: string;
  hostname?: string;
  maxProjects?: number;
  transientRetryDelaysMs?: readonly number[];
  sleepImpl?: (ms: number) => Promise<void>;
}

interface PersistedNodeRecord {
  nodeId: string;
  platform?: string;
  hostname?: string;
  lastSeenAtIso: string;
  projectCount: number;
}

interface PersistedEdgeFleetState {
  version: 1;
  updatedAtIso: string;
  nodes: Record<string, PersistedNodeRecord>;
  nodeProjects: Record<string, EdgeProjectPulseItem[]>;
  commands: EdgeQueuedCommand[];
}

const DEFAULT_STALE_AFTER_MS = 5 * 60_000;
const DEFAULT_COMMAND_LEASE_MS = 120_000;
const DEFAULT_MAX_COMMAND_HISTORY = 500;
const DEFAULT_RUNNER_INTERVAL_MS = 45_000;
const PLACEHOLDER_NONE_RE = /^(?:无|无卡点|无阻塞|暂无.*|none|n\/a)[。！!.\s]*$/i;

export function redactLocalPaths(text: string): string {
  if (!text) return "";
  return text
    .replace(
      /(^|[^A-Za-z0-9_./:-])(\/(?:Users|home|Volumes|private\/var|var\/folders|opt)\/[^\s`"'<>()[\]{},;，。；：！？、）》】]+)/g,
      "$1[local-path]",
    )
    .replace(
      /(^|[^A-Za-z0-9_./\\-])([A-Za-z]:[\\/](?:[^\s`"'<>()[\]{},;，。；：！？、）》】]+))/g,
      "$1[local-path]",
    );
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

type StatusSectionKey = "stageGoal" | "landed" | "inflight" | "nextActions" | "blockers";

function classifyStatusHeading(rawHeading: string): StatusSectionKey | null {
  const cleaned = rawHeading.replace(/^[0-9]+[.)、\s-]*/, "").trim();
  if (cleaned.startsWith("阶段目标")) return "stageGoal";
  if (cleaned.startsWith("最近完成")) return "landed";
  if (cleaned.startsWith("在途")) return "inflight";
  if (cleaned.startsWith("下一步")) return "nextActions";
  if (cleaned.startsWith("卡点")) return "blockers";
  return null;
}

function extractCleanMarkdownLines(lines: readonly string[]): string[] {
  const items: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || (trimmed.startsWith("<!--") && trimmed.endsWith("-->"))) continue;
    const stripped = trimmed
      .replace(/^[-*+]\s+(?:\[[xX ]\]\s+)?/, "")
      .replace(/^\d+[.)]\s+/, "")
      .trim();
    if (!stripped || PLACEHOLDER_NONE_RE.test(stripped)) continue;
    items.push(stripped);
  }
  return items;
}

export function parseRepoStatusMarkdown(markdown: string): ParsedRepoStatus {
  const normalized = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  let body = normalized;
  let reviewState: string | undefined;
  let updatedBy: string | undefined;
  let updatedAt: string | undefined;

  const fmMatch = /^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/.exec(normalized);
  if (fmMatch) {
    body = normalized.slice(fmMatch[0].length);
    for (const rawLine of (fmMatch[1] ?? "").split("\n")) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const sepIdx = trimmed.indexOf(":");
      if (sepIdx <= 0) continue;
      const key = trimmed.slice(0, sepIdx).trim();
      const val = unquoteYamlScalar(trimmed.slice(sepIdx + 1));
      if (!val) continue;
      if (key === "review_state") reviewState = val;
      else if (key === "updated_by") updatedBy = val;
      else if (key === "updated_at") updatedAt = val;
    }
  }

  const buckets: Record<StatusSectionKey, string[]> = {
    stageGoal: [],
    landed: [],
    inflight: [],
    nextActions: [],
    blockers: [],
  };

  let currentSection: StatusSectionKey | null = null;
  let inFence = false;
  for (const line of body.split("\n")) {
    if (/^\s{0,3}(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const h2Match = /^##\s+(.+?)\s*$/.exec(line);
    if (h2Match) {
      currentSection = classifyStatusHeading(h2Match[1] ?? "");
      continue;
    }
    if (/^#\s+/.test(line)) {
      currentSection = null;
      continue;
    }
    if (currentSection) buckets[currentSection].push(line);
  }

  const stageGoalItems = extractCleanMarkdownLines(buckets.stageGoal);
  const stageGoal = stageGoalItems.length > 0 ? stageGoalItems.join(" ") : undefined;
  return {
    ...(stageGoal ? { stageGoal } : {}),
    landed: extractCleanMarkdownLines(buckets.landed),
    inflight: extractCleanMarkdownLines(buckets.inflight).map((text) => ({ text })),
    nextActions: extractCleanMarkdownLines(buckets.nextActions),
    blockers: extractCleanMarkdownLines(buckets.blockers),
    ...(reviewState ? { reviewState } : {}),
    ...(updatedBy ? { updatedBy } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

export function probeLocalHostPresence(opts?: {
  awayIdleThresholdMs?: number;
  platform?: string;
  execSyncFn?: (cmd: string, args: string[]) => string;
}): HostPresenceSnapshot {
  const thresholdMs = Math.max(10_000, opts?.awayIdleThresholdMs ?? 180_000);
  const platform = opts?.platform ?? process.platform;
  if (platform !== "darwin") {
    return { ownerAwayFromDesk: false };
  }
  const run =
    opts?.execSyncFn ??
    ((cmd: string, args: string[]) =>
      execFileSync(cmd, args, { encoding: "utf8", timeout: 1500, stdio: ["ignore", "pipe", "ignore"] }));
  let hostIdleMs: number | undefined;
  let screenLocked = false;
  try {
    const hidOut = run("/usr/sbin/ioreg", ["-c", "IOHIDSystem", "-d", "4"]);
    const idleMatch = /"HIDIdleTime"\s*=\s*(\d+)/.exec(hidOut);
    if (idleMatch?.[1]) {
      const ns = Number(idleMatch[1]);
      if (Number.isFinite(ns) && ns >= 0) hostIdleMs = Math.floor(ns / 1_000_000);
    }
  } catch {
    /* ignore HID probe failure */
  }
  try {
    const rootOut = run("/usr/sbin/ioreg", ["-n", "Root", "-d1", "-a"]);
    if (/<key>CGSSessionScreenIsLocked<\/key>\s*<true\s*\/>/i.test(rootOut)) {
      screenLocked = true;
    }
  } catch {
    /* ignore lock probe failure */
  }
  const ownerAwayFromDesk = Boolean(screenLocked || (hostIdleMs !== undefined && hostIdleMs >= thresholdMs));
  return {
    ...(hostIdleMs !== undefined ? { hostIdleMs } : {}),
    screenLocked,
    ownerAwayFromDesk,
  };
}

export function confirmRepoStatusMarkdownFile(
  repoRoot: string,
  opts: { confirmedBy: string; confirmedAtIso: string },
): { ok: boolean; statusPath?: string; extractedHumanTodos: string[]; error?: string } {
  const statusPath = path.join(path.resolve(repoRoot), "STATUS.md");
  if (!fs.existsSync(statusPath)) {
    return { ok: false, statusPath, extractedHumanTodos: [], error: "STATUS_MD_NOT_FOUND" };
  }
  try {
    const raw = fs.readFileSync(statusPath, "utf8");
    const parsed = parseRepoStatusMarkdown(raw);
    const extractedHumanTodos = [...parsed.inflight.map((i) => i.text), ...parsed.nextActions].filter((line) =>
      /^\[(?:我|等外部|观察窗)(?:·[^\]]+)?\]/.test(line.trim()),
    );
    const fmMatch = /^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/.exec(raw);
    if (!fmMatch) {
      return { ok: false, statusPath, extractedHumanTodos, error: "STATUS_MD_NO_FRONTMATTER" };
    }
    const fmLines = (fmMatch[1] ?? "").split("\n");
    const upsertFm = (key: string, val: string) => {
      const idx = fmLines.findIndex((l) => l.trim().startsWith(`${key}:`));
      const line = `${key}: ${val}`;
      if (idx >= 0) fmLines[idx] = line;
      else fmLines.push(line);
    };
    upsertFm("review_state", "confirmed");
    upsertFm("confirmed_by", JSON.stringify(opts.confirmedBy));
    upsertFm("confirmed_at", JSON.stringify(opts.confirmedAtIso));
    const nextContent = `---\n${fmLines.join("\n")}\n---\n${raw.slice(fmMatch[0].length)}`;
    const tmp = `${statusPath}.${process.pid}.${crypto.randomBytes(3).toString("hex")}.tmp`;
    fs.writeFileSync(tmp, nextContent, { encoding: "utf8", mode: 0o644 });
    fs.renameSync(tmp, statusPath);
    return { ok: true, statusPath, extractedHumanTodos };
  } catch (err) {
    return { ok: false, statusPath, extractedHumanTodos: [], error: (err as Error).message };
  }
}

interface RawRoadmapSection {
  level: number;
  rawHeading: string;
  lines: string[];
}

interface EvaluatedRoadmapStage {
  id: string;
  kind: string;
  code?: string;
  title: string;
  isStageHeading: boolean;
  explicitActive: boolean;
  hasExitGate: boolean;
  done: number;
  inProgress: number;
  todo: number;
  blocked: number;
  codeDone: number;
  codeTotal: number;
  realDone: number;
  realTotal: number;
  status: string;
  items: OpsRoadmapItemSummary[];
  gates: { entry: string[]; exit: string[] };
}

const STAGE_HEADING_PATTERNS: readonly RegExp[] = [
  /\b(Horizon\s*[A-Z]?\d+)\b/i,
  /\b(Milestone\s*[A-Z]?\d+)\b/i,
  /\b(Phase\s*[A-Z]?\d+)\b/i,
  /\b(Wave\s*[A-Z]?\d+)\b/i,
  /\b(Sprint\s*[A-Z]?\d+)\b/i,
  /\b(Stage\s*[A-Z]?\d+)\b/i,
  /(?:^|\s)(里程碑\s*(?:[A-Z]?\d+|[一二三四五六七八九十]+))(?=\s*[:：\-—（(]|$)/,
  /(?:^|\s)(第\s*(?:\d+|[一二三四五六七八九十]+)\s*阶段)(?=\s*[:：\-—（(]|$)/,
  /(?:^|\s)(阶段\s*(?:[A-Z]?\d+|[一二三四五六七八九十]+))(?=\s*[:：\-—（(]|$)/,
  /(?:^|\s)(窗口\s*(?:[A-Z]?\d+|[一二三四五六七八九十]+))(?=\s*[:：\-—（(]|$)/,
];

const DELIVERABLE_HEADER_RE = /^\*\*[^*]*(?:core deliverables|deliverables|核心交付|交付清单|关键任务)[^*]*\*\*/i;
const ENTRY_GATE_RE = /^\*\*[^*]*(?:entry gate|准入门禁|前置门禁)[^*]*\*\*\s*[:：]?\s*(.*)$/i;
const EXIT_GATE_RE = /^\*\*[^*]*(?:exit\s*\/?\s*profit gate|exit gate|profit gate|验收门禁|晋级门禁|DoD)[^*]*\*\*\s*[:：]?\s*(.*)$/i;
const META_BULLET_RE = /^\*\*[^*]*(?:entry gate|exit|profit gate|frozen|out-of-scope|战役目标|核心目标|验收门禁|DoD)[^*]*\*\*/i;
const DELIV_CODE_RE = /^(?:\*\*)?`?([A-Z]{1,3}\d+(?:\.\d+)+)`?(?:\*\*)?(?:\s|$|[：:])/;

function isExplicitActiveRoadmapHeading(rawHeading: string): boolean {
  if (/[（(\[【][^）)\]】]*(?:当前|活跃|进行中|current|active|in progress|wip)[^）)\]】]*[）)\]】]/i.test(rawHeading)) {
    return true;
  }
  if (/[🚧🔥👉]/u.test(rawHeading)) return true;
  return /^\s*(?:\d+[.、]\s*)?(?:当前(?:活跃)?阶段|current stage|active stage)\s*[:：]/i.test(rawHeading);
}

function splitRoadmapHeadingCodeAndTitle(rawHeading: string): { code?: string; title: string; isStageHeading: boolean } {
  const cleanedMarkers = rawHeading
    .replace(/[（(\[【][^）)\]】]*(?:当前|活跃|进行中|current|active|in progress|wip)[^）)\]】]*[）)\]】]/gi, "")
    .replace(/[🚧🔥👉]/gu, "")
    .trim();

  for (const pat of STAGE_HEADING_PATTERNS) {
    const m = pat.exec(cleanedMarkers);
    if (m?.[1]) {
      const code = m[1].trim();
      const rest = cleanedMarkers
        .slice(m.index + m[0].length)
        .replace(/^\s*\([A-Z]{1,3}\d+\)\s*/i, "")
        .replace(/^\s*[:：\-—·]\s*/, "")
        .replace(/\*\*|__|[`*]/g, "")
        .trim();
      return { code, title: rest || cleanedMarkers, isStageHeading: true };
    }
  }

  const fallbackMatch =
    /^\[?((?:Phase|Stage|Wave|Milestone|Horizon|Sprint)\s+[A-Za-z0-9._-]+|[A-Za-z]+\d+(?:\.\d+)*)\]?\s*(?:[:\-—·]\s*|\s+)(.+)$/i.exec(
      cleanedMarkers,
    );
  if (fallbackMatch?.[1] && fallbackMatch[2]) {
    return {
      code: fallbackMatch[1].trim(),
      title: fallbackMatch[2].replace(/\*\*|__|[`*]/g, "").trim(),
      isStageHeading: true,
    };
  }
  return { title: cleanedMarkers, isStageHeading: false };
}

function classifyRoadmapBulletItem(rawBody: string): "done" | "in_progress" | "blocked" | "todo" | null {
  let body = rawBody.trim();
  const cb = /^\[([ xX/~!-])\]\s*(.*)$/.exec(body);
  if (cb) {
    const mark = cb[1] ?? " ";
    body = (cb[2] ?? "").trim();
    if (mark === "x" || mark === "X") return "done";
    if (mark === "-") return null;
    if (mark === "/" || mark === "~") return "in_progress";
    if (mark === "!") return "blocked";
    if (/\bBLOCKED\b|阻塞|🔴/iu.test(body)) return "blocked";
    return "todo";
  }
  const hasDelivCode = DELIV_CODE_RE.test(body);
  if (body.includes("✅")) return "done";
  if (body.includes("🚧") || body.includes("🔄")) return "in_progress";
  if (body.includes("🔴") || /\bBLOCKED\b|阻塞/i.test(body)) return "blocked";
  if (hasDelivCode) return "todo";
  return null;
}

function extractRoadmapItemDetails(rawBody: string, fallbackIdx: number): { id: string; title: string; actor: "agent" | "human" | "external" } {
  let body = rawBody.trim().replace(/^\[([ xX/~!-])\]\s*/, "");
  const codeMatch = DELIV_CODE_RE.exec(body);
  const id = codeMatch?.[1] ? codeMatch[1].toUpperCase() : `T${fallbackIdx}`;
  if (codeMatch?.[0]) body = body.slice(codeMatch[0].length).trim();
  const isHuman = /\[(?:我)(?:[·:\s]+[^\]\n]+)?\]/.test(rawBody);
  const isExt = !isHuman && /\[(?:等外部|观察窗)(?:[·:\s]+[^\]\n]+)?\]/.test(rawBody);
  const cleaned = redactLocalPaths(
    body
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\*\*|__|[`*]/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  ).slice(0, 120);
  return { id, title: cleaned || id, actor: isHuman ? "human" : isExt ? "external" : "agent" };
}

function evaluateSectionLines(lines: readonly string[]): {
  done: number;
  inProgress: number;
  todo: number;
  blocked: number;
  codeDone: number;
  codeTotal: number;
  realDone: number;
  realTotal: number;
  hasExitGate: boolean;
  items: OpsRoadmapItemSummary[];
  gates: { entry: string[]; exit: string[] };
} {
  let done = 0;
  let inProgress = 0;
  let todo = 0;
  let blocked = 0;
  let codeDone = 0;
  let codeTotal = 0;
  let realDone = 0;
  let realTotal = 0;
  let hasExitGate = false;
  const items: OpsRoadmapItemSummary[] = [];
  const entryGates: string[] = [];
  const exitGates: string[] = [];

  const listItemRe = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;
  const indents: number[] = [];
  let hasDelivHeader = false;
  for (const ln of lines) {
    const m = listItemRe.exec(ln);
    if (!m) continue;
    indents.push((m[1] ?? "").length);
    if (DELIVERABLE_HEADER_RE.test((m[2] ?? "").trim())) hasDelivHeader = true;
  }
  const topIndent = indents.length > 0 ? Math.min(...indents) : 0;

  let mode: "scan" | "deliverables" | "entry_gate" | "exit_gate" = "scan";
  let modeIndent = -1;

  for (const ln of lines) {
    const stripped = ln.trim();
    if (!stripped) continue;
    if (/<!--\s*ops:gate\s+[^>]*exit=/i.test(stripped)) {
      hasExitGate = true;
      continue;
    }
    const m = listItemRe.exec(ln);
    if (!m) {
      const exPara = EXIT_GATE_RE.exec(stripped);
      if (exPara) {
        hasExitGate = true;
        if (exPara[1]?.trim() && exitGates.length < 3) exitGates.push(redactLocalPaths(exPara[1].replace(/[*_`]/g, "").trim()).slice(0, 120));
      }
      continue;
    }
    const indent = (m[1] ?? "").length;
    const body = (m[2] ?? "").trim();
    if (mode !== "scan" && indent <= modeIndent) {
      mode = "scan";
      modeIndent = -1;
    }
    if (DELIVERABLE_HEADER_RE.test(body)) {
      mode = "deliverables";
      modeIndent = indent;
      continue;
    }
    const enMatch = ENTRY_GATE_RE.exec(body);
    if (enMatch) {
      mode = "entry_gate";
      modeIndent = indent;
      if (enMatch[1]?.trim() && entryGates.length < 3) entryGates.push(redactLocalPaths(enMatch[1].replace(/[*_`]/g, "").trim()).slice(0, 120));
      continue;
    }
    const exMatch = EXIT_GATE_RE.exec(body);
    if (exMatch) {
      mode = "exit_gate";
      modeIndent = indent;
      hasExitGate = true;
      if (exMatch[1]?.trim() && exitGates.length < 3) exitGates.push(redactLocalPaths(exMatch[1].replace(/[*_`]/g, "").trim()).slice(0, 120));
      continue;
    }
    if (mode === "entry_gate") {
      if (entryGates.length < 3) entryGates.push(redactLocalPaths(body.replace(/[*_`]/g, "").trim()).slice(0, 120));
      continue;
    }
    if (mode === "exit_gate") {
      hasExitGate = true;
      if (exitGates.length < 3) exitGates.push(redactLocalPaths(body.replace(/[*_`]/g, "").trim()).slice(0, 120));
      continue;
    }
    if (hasDelivHeader && mode !== "deliverables") continue;
    if (!hasDelivHeader && (indent > topIndent + 1 || META_BULLET_RE.test(body))) continue;

    const st = classifyRoadmapBulletItem(body);
    if (st) {
      const det = extractRoadmapItemDetails(body, items.length + 1);
      if (items.length < 30) {
        items.push({ id: det.id, title: det.title, status: st, actor: det.actor });
      }
      if (det.actor !== "agent") {
        realTotal += 1;
        if (st === "done") realDone += 1;
      } else {
        codeTotal += 1;
        if (st === "done") codeDone += 1;
      }
    }
    if (st === "done") done += 1;
    else if (st === "in_progress") inProgress += 1;
    else if (st === "blocked") blocked += 1;
    else if (st === "todo") todo += 1;
  }

  return {
    done,
    inProgress,
    todo,
    blocked,
    codeDone,
    codeTotal,
    realDone,
    realTotal,
    hasExitGate,
    items,
    gates: { entry: entryGates, exit: exitGates },
  };
}

export function parseRepoRoadmapMarkdown(markdown: string): ParsedRepoRoadmap {
  const normalized = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const rawSections: RawRoadmapSection[] = [];
  let inFence = false;

  let docTitle = "";
  for (const line of normalized.split("\n")) {
    if (/^\s{0,3}(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const hm = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (hm?.[1] && hm[2]) {
      const lvl = hm[1].length;
      const hd = hm[2].trim();
      if (lvl === 1 && !docTitle) docTitle = hd.replace(/[*_`]/g, "").trim();
      rawSections.push({ level: lvl, rawHeading: hd, lines: [] });
    } else if (rawSections.length > 0) {
      rawSections[rawSections.length - 1]!.lines.push(line);
    }
  }

  const hasExplicitStageHeadings = rawSections.some(
    (s) => s.level >= 2 && splitRoadmapHeadingCodeAndTitle(s.rawHeading).isStageHeading,
  );

  const stages: EvaluatedRoadmapStage[] = [];
  const seenStageIds = new Map<string, number>();
  for (let idx = 0; idx < rawSections.length; idx += 1) {
    const sec = rawSections[idx]!;
    if (sec.level < 2) continue;
    const parsedHead = splitRoadmapHeadingCodeAndTitle(sec.rawHeading);
    if (hasExplicitStageHeadings && !parsedHead.isStageHeading) continue;

    const combinedLines = [...sec.lines];
    if (hasExplicitStageHeadings) {
      for (let j = idx + 1; j < rawSections.length; j += 1) {
        const nxt = rawSections[j]!;
        if (nxt.level <= sec.level) break;
        if (splitRoadmapHeadingCodeAndTitle(nxt.rawHeading).isStageHeading) break;
        combinedLines.push(...nxt.lines);
      }
    }

    const counts = evaluateSectionLines(combinedLines);
    const secTotal = counts.done + counts.inProgress + counts.todo + counts.blocked;
    if (!hasExplicitStageHeadings && secTotal === 0) continue;

    const explicitActive = isExplicitActiveRoadmapHeading(sec.rawHeading);
    let status = "planned";
    if (counts.blocked > 0) {
      status = "blocked";
    } else if (counts.codeTotal > 0 && counts.codeDone === counts.codeTotal && counts.realTotal > 0 && counts.realDone < counts.realTotal) {
      status = "monitoring";
    } else if (explicitActive) {
      status = secTotal > 0 && counts.done === secTotal && counts.hasExitGate ? "monitoring" : "in_progress";
    } else if (secTotal > 0 && counts.done === secTotal) {
      status = "completed";
    } else if (counts.inProgress > 0) {
      status = "in_progress";
    }

    const kindMatch = /^(Horizon|Milestone|Phase|Wave|Sprint|Stage)\s*([A-Za-z0-9._-]+)?/i.exec(parsedHead.code ?? "");
    const kind = kindMatch?.[1] ? kindMatch[1].toLowerCase() : "stage";
    const tok = (kindMatch?.[2] ?? parsedHead.code ?? `${stages.length + 1}`).replace(/\s+/g, "").toUpperCase();
    const prefixMap: Record<string, string> = { horizon: "H", milestone: "M", phase: "P", wave: "W", sprint: "S", stage: "ST" };
    const rawBaseId = /^[A-Z]/.test(tok) ? tok : `${prefixMap[kind] ?? "ST"}${tok}`;
    const seenCnt = (seenStageIds.get(rawBaseId) ?? 0) + 1;
    seenStageIds.set(rawBaseId, seenCnt);
    const stageId = seenCnt > 1 ? `${rawBaseId}_${seenCnt}` : rawBaseId;

    stages.push({
      id: stageId,
      kind,
      ...(parsedHead.code ? { code: parsedHead.code } : {}),
      title: parsedHead.title,
      isStageHeading: parsedHead.isStageHeading,
      explicitActive,
      hasExitGate: counts.hasExitGate,
      done: counts.done,
      inProgress: counts.inProgress,
      todo: counts.todo,
      blocked: counts.blocked,
      codeDone: counts.codeDone,
      codeTotal: counts.codeTotal,
      realDone: counts.realDone,
      realTotal: counts.realTotal,
      status,
      items: counts.items,
      gates: counts.gates,
    });
  }

  const totalDone = stages.reduce((acc, s) => acc + s.done, 0);
  const totalInProgress = stages.reduce((acc, s) => acc + s.inProgress, 0);
  const totalTodo = stages.reduce((acc, s) => acc + s.todo, 0);
  const totalBlocked = stages.reduce((acc, s) => acc + s.blocked, 0);
  const grandTotal = totalDone + totalInProgress + totalTodo + totalBlocked;
  const totalCodeDone = stages.reduce((acc, s) => acc + s.codeDone, 0);
  const totalCodeTotal = stages.reduce((acc, s) => acc + s.codeTotal, 0);
  const totalRealDone = stages.reduce((acc, s) => acc + s.realDone, 0);
  const totalRealTotal = stages.reduce((acc, s) => acc + s.realTotal, 0);
  const totals = {
    done: totalDone,
    total: grandTotal,
    pct: grandTotal > 0 ? Math.round((totalDone / grandTotal) * 100) : 0,
    ...(totalRealTotal > 0 ? { codeDone: totalCodeDone, codeTotal: totalCodeTotal, realDone: totalRealDone, realTotal: totalRealTotal } : {}),
  };
  const overallProgress = {
    done: totalDone,
    inProgress: totalInProgress,
    todo: totalTodo,
    blocked: totalBlocked,
    total: grandTotal,
    pct: totals.pct,
  };
  const serializedNodes: OpsRoadmapNodeSummary[] = stages.slice(0, 20).map((s) => {
    const sTotal = s.done + s.inProgress + s.todo + s.blocked;
    return {
      id: s.id,
      kind: s.kind,
      ...(s.code ? { code: s.code } : {}),
      title: s.title,
      status: s.status,
      marker: s.explicitActive ? "explicit" : "inferred",
      progress: {
        done: s.done,
        inProgress: s.inProgress,
        todo: s.todo,
        blocked: s.blocked,
        total: sTotal,
        pct: sTotal > 0 ? Math.round((s.done / sTotal) * 100) : 0,
        ...(s.realTotal > 0 ? { codeDone: s.codeDone, codeTotal: s.codeTotal, realDone: s.realDone, realTotal: s.realTotal } : {}),
      },
      ...(s.hasExitGate ? { hasExitGate: true } : {}),
      ...((s.gates.entry.length || s.gates.exit.length) ? { gates: s.gates } : {}),
      items: s.items,
    };
  });

  const nonEmptyStages = stages.filter((s) => s.done + s.inProgress + s.todo + s.blocked > 0);
  if (nonEmptyStages.length === 0) {
    return {
      schemaVersion: 1,
      ...(docTitle ? { title: docTitle } : {}),
      totals,
      overallProgress,
      ...(serializedNodes.length ? { nodes: serializedNodes } : {}),
    };
  }

  let chosen =
    nonEmptyStages.find((s) => s.explicitActive && (s.status === "monitoring" || s.status === "in_progress" || s.status === "blocked")) ??
    nonEmptyStages.find((s) => s.status === "blocked" || s.status === "in_progress" || s.status === "monitoring");

  if (!chosen) {
    const firstOpen = nonEmptyStages.find((s) => s.status === "planned" && s.todo > 0);
    if (firstOpen) {
      firstOpen.status = "in_progress";
      chosen = firstOpen;
    } else {
      chosen = nonEmptyStages[nonEmptyStages.length - 1];
    }
  }
  if (!chosen) return { schemaVersion: 1, totals, overallProgress, nodes: serializedNodes };

  const chosenTotal = chosen.done + chosen.inProgress + chosen.todo + chosen.blocked;
  return {
    schemaVersion: 1,
    ...(docTitle ? { title: docTitle } : {}),
    activeNodeId: chosen.id,
    activeNode: {
      id: chosen.id,
      kind: chosen.kind,
      ...(chosen.code ? { code: chosen.code } : {}),
      title: chosen.title,
      status: chosen.status,
      progress: {
        done: chosen.done,
        total: chosenTotal,
        pct: chosenTotal > 0 ? Math.round((chosen.done / chosenTotal) * 100) : 0,
        ...(chosen.realTotal > 0
          ? { codeDone: chosen.codeDone, codeTotal: chosen.codeTotal, realDone: chosen.realDone, realTotal: chosen.realTotal }
          : {}),
      },
      ...(chosen.inProgress > 0 ? { inProgressCount: chosen.inProgress } : {}),
      ...(chosen.todo > 0 ? { todoCount: chosen.todo } : {}),
      ...(chosen.blocked > 0 ? { blockedCount: chosen.blocked } : {}),
      ...(chosen.hasExitGate ? { hasExitGate: true } : {}),
    },
    totals,
    overallProgress,
    nodes: serializedNodes,
  };
}

const SECRET_DOC_PATTERNS = /(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{16,}|Bearer\s+[A-Za-z0-9._-]{16,}|AKIA[0-9A-Z]{16})/g;
const ALLOWED_ROOT_GOV_DOCS = new Set(["STATUS.md", "ROADMAP.md", "AGENTS.md", "README.md", "TOMBSTONES.md", "TASKS.md", "PHILOSOPHY.md"]);

export function parseRepoTasksMarkdown(markdown: string, tier: EdgePrivacyTier = 2): OpsRepoTasksSummary {
  const lines = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n");
  let todo = 0;
  let inProgress = 0;
  let done = 0;
  let blocked = 0;
  let backlog = 0;
  const urgent: OpsRepoTaskQueueItem[] = [];
  const pending: OpsRepoTaskQueueItem[] = [];
  let current: OpsRepoTaskQueueItem | undefined;
  let inFence = false;

  for (const raw of lines) {
    if (/^\s{0,3}(?:```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const bm = /^\s*[-*+]\s+\[([ xX/~!-])\]\s+(.+)$/.exec(raw);
    if (bm) {
      current = undefined;
      const mark = bm[1] ?? " ";
      let rest = (bm[2] ?? "").trim();
      if (mark === "x" || mark === "X") { done += 1; continue; }
      if (mark === "-") { backlog += 1; continue; }
      const st: "in_progress" | "blocked" | "todo" =
        mark === "!" || /\bBLOCKED\b|阻塞|🔴/iu.test(rest)
          ? "blocked"
          : (mark === "/" || mark === "~" ? "in_progress" : "todo");
      if (st === "blocked") blocked += 1;
      else if (st === "in_progress") inProgress += 1;
      else todo += 1;

      if (tier >= 1) {
        const slugMatch = /(?:^|\s)#([a-z0-9][a-z0-9_-]{1,63})\s*$/i.exec(rest);
        const slug = slugMatch?.[1];
        if (slugMatch) rest = rest.slice(0, slugMatch.index).trim();
        const phaseMatch = /^\[([A-Z]{1,3}\d+(?:\.\d+)*)\]\s*/i.exec(rest);
        const phaseCode = phaseMatch?.[1]?.toUpperCase();
        if (phaseMatch?.[0]) rest = rest.slice(phaseMatch[0].length).trim();
        const title = redactLocalPaths(rest.replace(/\*\*|__|[`*]/g, "").replace(/\s+/g, " ").trim()).slice(0, tier >= 2 ? 100 : 50);
        const item: OpsRepoTaskQueueItem = {
          status: st,
          ...(phaseCode ? { phaseCode } : {}),
          ...(slug ? { slug } : {}),
          title: title || slug || "task",
        };
        current = item;
        if (st !== "todo") urgent.push(item);
        else pending.push(item);
      }
      continue;
    }
    if (current && tier >= 2 && !current.ac) {
      const acm = /^\s+AC\s*[:：]\s*(.+)$/i.exec(raw);
      if (acm?.[1]) {
        current.ac = redactLocalPaths(acm[1].trim()).replace(SECRET_DOC_PATTERNS, "[REDACTED]").slice(0, 140);
      }
    }
  }
  return {
    totalLines: lines.length,
    needsArchive: lines.length > 150,
    counts: { todo, inProgress, done, blocked, backlog },
    activeItems: [...urgent, ...pending].slice(0, tier >= 2 ? 10 : 5),
  };
}

export function scanRecentRepoPlans(repoDir: string, tier: EdgePrivacyTier): OpsRepoPlanDocSummary[] {
  if (tier <= 0) return [];
  const dirs = [path.join(repoDir, "docs", "plans"), path.join(repoDir, "docs", "superpowers", "plans")];
  const collected: Array<OpsRepoPlanDocSummary & { _mtimeMs: number }> = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isFile() || !ent.name.toLowerCase().endsWith(".md")) continue;
      const fullPath = path.join(dir, ent.name);
      const relPath = path.relative(repoDir, fullPath).replace(/\\/g, "/");
      let title = ent.name.replace(/\.md$/i, "");
      let mtimeMs = 0;
      try {
        const st = fs.statSync(fullPath);
        mtimeMs = st.mtimeMs;
        const head = fs.readFileSync(fullPath, "utf8").slice(0, 1200);
        const h1 = /^#\s+(.+?)\s*$/m.exec(head);
        if (h1?.[1]) title = h1[1].replace(/[*_`]/g, "").trim();
      } catch {
        continue;
      }
      collected.push({
        path: relPath,
        title: redactLocalPaths(title).slice(0, tier >= 2 ? 100 : 60),
        updatedAtIso: new Date(mtimeMs || Date.now()).toISOString(),
        _mtimeMs: mtimeMs,
      });
    }
  }
  collected.sort((a, b) => b.path.localeCompare(a.path) || b._mtimeMs - a._mtimeMs);
  return collected.slice(0, 8).map(({ _mtimeMs: _m, ...rest }) => rest);
}

export function inspectRepoGitSyncForEdge(repoDir: string, tier: EdgePrivacyTier): OpsRepoGitSyncSummary | undefined {
  if (tier <= 0 || !repoDir || !fs.existsSync(path.join(repoDir, ".git"))) return undefined;
  let branch = "main";
  let aheadCount = 0;
  let behindCount = 0;
  let dirtyCount = 0;
  try {
    const out = execFileSync("git", ["-C", repoDir, "status", "--porcelain=v2", "--branch", "--untracked-files=normal"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 1200,
    });
    for (const ln of out.split("\n")) {
      if (!ln) continue;
      if (ln.startsWith("# branch.head ")) {
        branch = ln.slice("# branch.head ".length).trim() || "main";
      } else if (ln.startsWith("# branch.ab ")) {
        const ab = /\+(\d+)\s+-(\d+)/.exec(ln);
        if (ab) {
          aheadCount = Number.parseInt(ab[1] ?? "0", 10) || 0;
          behindCount = Number.parseInt(ab[2] ?? "0", 10) || 0;
        }
      } else if (!ln.startsWith("#")) {
        dirtyCount += 1;
      }
    }
  } catch {
    return undefined;
  }
  if (aheadCount === 0 && behindCount === 0 && branch && branch !== "(detached)") {
    try {
      const abRaw = execFileSync("git", ["-C", repoDir, "rev-list", "--left-right", "--count", `HEAD...origin/${branch}`], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 800,
      }).trim();
      const parts = abRaw.split(/\s+/);
      if (parts.length === 2) {
        aheadCount = Number.parseInt(parts[0] ?? "0", 10) || 0;
        behindCount = Number.parseInt(parts[1] ?? "0", 10) || 0;
      }
    } catch {
      // no origin/<branch> ref yet
    }
  }
  const unmerged: string[] = [];
  try {
    const brOut = execFileSync(
      "git",
      ["-C", repoDir, "for-each-ref", "--no-merged=HEAD", "--sort=-committerdate", "--count=8", "--format=%(refname:short)|%(committerdate:unix)", "refs/remotes/origin"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 800 },
    );
    const skip = new Set(["origin", "origin/HEAD", "origin/main", "origin/master", `origin/${branch}`]);
    const cutoff = Math.floor(Date.now() / 1000) - 14 * 86_400;
    for (const ln of brOut.split("\n")) {
      const [refRaw, tsRaw] = ln.split("|");
      const ref = (refRaw ?? "").trim();
      const ts = Number.parseInt((tsRaw ?? "").trim(), 10);
      if (!ref.startsWith("origin/") || skip.has(ref)) continue;
      if (Number.isFinite(ts) && ts > 0 && ts < cutoff) continue;
      unmerged.push(redactLocalPaths(ref).slice(0, 80));
      if (unmerged.length >= 3) break;
    }
  } catch {
    // empty repo or no origin refs
  }
  const needsAttention = dirtyCount > 0 || aheadCount > 0 || behindCount > 0 || unmerged.length > 0;
  return {
    branch: redactLocalPaths(branch).slice(0, 64),
    dirtyCount,
    aheadCount,
    behindCount,
    ...(tier >= 2 && unmerged.length > 0 ? { unmergedRemoteBranches: unmerged } : {}),
    needsAttention,
  };
}

export function readSanitizedGovernanceDocFromRepo(
  repoDir: string,
  requestedPath = "ROADMAP.md",
  maxChars = 24_000,
): { ok: boolean; docPath?: string; content?: string; errorCode?: string } {
  const cleanReq = String(requestedPath || "ROADMAP.md").trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!cleanReq || cleanReq.startsWith("/") || cleanReq.includes("..") || !cleanReq.toLowerCase().endsWith(".md")) {
    return { ok: false, errorCode: "INVALID_DOC_PATH" };
  }
  const segs = cleanReq.split("/").filter(Boolean);
  if (
    segs.some((s) =>
      s === ".git" ||
      s === "node_modules" ||
      s === "08_career" ||
      /^(?:\.env|secret|credential|token|private_key|id_rsa)/i.test(s),
    )
  ) {
    return { ok: false, errorCode: "FORBIDDEN_DOC_PATH" };
  }
  const top = segs[0] ?? "";
  const isAllowedRoot = segs.length === 1 && ALLOWED_ROOT_GOV_DOCS.has(top.toUpperCase() === "ROADMAP.MD" ? "ROADMAP.md" : top);
  const isAllowedDir = segs.length >= 2 && (top === "docs" || top === "research");
  if (!isAllowedRoot && !isAllowedDir && !ALLOWED_ROOT_GOV_DOCS.has(top)) {
    return { ok: false, errorCode: "UNLISTED_DOC_SCOPE" };
  }

  const candidates = [cleanReq];
  if (cleanReq.toLowerCase() === "docs/roadmap.md") candidates.push("ROADMAP.md", "roadmap.md", "docs/roadmap.md");
  else if (cleanReq.toLowerCase() === "roadmap.md") candidates.push("docs/ROADMAP.md", "docs/roadmap.md", "roadmap.md");
  else if (cleanReq.toLowerCase() === "status.md") candidates.push("docs/STATUS.md");

  let realRoot = "";
  try {
    realRoot = fs.realpathSync(repoDir);
  } catch {
    return { ok: false, errorCode: "REPO_UNAVAILABLE" };
  }
  for (const rel of candidates) {
    const abs = path.resolve(realRoot, rel);
    if (!fs.existsSync(abs)) continue;
    try {
      const realTarget = fs.realpathSync(abs);
      if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${path.sep}`)) continue;
      if (!fs.statSync(realTarget).isFile()) continue;
      const raw = fs.readFileSync(realTarget, "utf8");
      const scrubbed = redactLocalPaths(raw).replace(SECRET_DOC_PATTERNS, "[REDACTED]");
      const cap = Math.max(500, maxChars);
      const content = scrubbed.length > cap ? `${scrubbed.slice(0, cap)}\n\n...(truncated at ${cap} chars)` : scrubbed;
      return { ok: true, docPath: path.relative(realRoot, realTarget).replace(/\\/g, "/"), content };
    } catch {
      continue;
    }
  }
  return { ok: false, errorCode: "DOC_NOT_FOUND" };
}

function deriveProjectKeyFromRepo(repoDir: string, nodeId: string): string {
  try {
    const opsProjPath = path.join(repoDir, ".ops-project.json");
    if (fs.existsSync(opsProjPath)) {
      const parsed = JSON.parse(fs.readFileSync(opsProjPath, "utf8")) as { projectKey?: unknown };
      if (typeof parsed?.projectKey === "string" && parsed.projectKey.trim()) {
        return parsed.projectKey.trim().toLowerCase();
      }
    }
  } catch {
    // ignore malformed .ops-project.json
  }
  const folderName = path.basename(repoDir).toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  try {
    const gitConfigPath = path.join(repoDir, ".git", "config");
    if (fs.existsSync(gitConfigPath)) {
      const raw = fs.readFileSync(gitConfigPath, "utf8");
      const originBlock = /\[remote\s+"origin"\]([\s\S]*?)(?:\n\[|$)/.exec(raw)?.[1] ?? raw;
      const urlMatch = /^\s*url\s*=\s*(.+?)\s*$/m.exec(originBlock);
      if (urlMatch?.[1]) {
        const remote = urlMatch[1].trim().replace(/\.git$/i, "");
        const slugMatch = /[:/]([^/:]+\/[^/:]+)$/.exec(remote);
        if (slugMatch?.[1]) {
          return `repo:${slugMatch[1].toLowerCase()}`;
        }
      }
    }
  } catch {
    // fallback to local key
  }
  return `local:${nodeId.toLowerCase()}:${folderName}`;
}

function uriToNormalizedFsPath(rawUri: string): string {
  const trimmed = String(rawUri ?? "").trim();
  if (!trimmed) return "";
  let fsPath = trimmed;
  if (fsPath.startsWith("file://")) {
    try {
      fsPath = decodeURIComponent(new URL(fsPath).pathname);
    } catch {
      fsPath = decodeURIComponent(fsPath.slice("file://".length));
    }
  }
  return fsPath ? path.resolve(fsPath) : "";
}

function projectNameRank(candidate: string, folderPath: string, isMultiFolder: boolean, isAux: boolean): [number, number, number, number] {
  const base = path.basename(folderPath).toLowerCase();
  const candLow = candidate.toLowerCase();
  return [isMultiFolder ? 1 : 0, candLow === base ? 0 : 1, isAux ? 1 : 0, candidate.length];
}

function isBetterProjectRank(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  for (let i = 0; i < 4; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! < b[i]!;
  }
  return false;
}

function loadKanbanHomeMetadata(homeDir: string): {
  registeredNames: Map<string, string>;
  sidecarsByFolder: Map<string, { hasSidecar: boolean; hasError: boolean }>;
} {
  const registeredNames = new Map<string, string>();
  const registeredRanks = new Map<string, [number, number, number, number]>();
  const sidecarsByFolder = new Map<string, { hasSidecar: boolean; hasError: boolean }>();
  const dotGem = "." + "ge" + "mini";
  const projCfgDir = path.join(homeDir, dotGem, "config", "projects");
  try {
    if (fs.existsSync(projCfgDir)) {
      for (const fn of fs.readdirSync(projCfgDir).sort()) {
        if (!fn.endsWith(".json")) continue;
        try {
          const obj = JSON.parse(fs.readFileSync(path.join(projCfgDir, fn), "utf8")) as {
            name?: unknown;
            sidecar?: unknown;
            projectResources?: { resources?: Array<{ folderUri?: unknown; gitFolder?: { folderUri?: unknown } }> };
          };
          const name = typeof obj.name === "string" ? obj.name.trim() : "";
          const isAux = Boolean(obj.sidecar) || /-(?:review|sidecar|cron|daily|timer)$/i.test(name);
          const resources = obj.projectResources?.resources ?? [];
          const isMulti = resources.length > 1;
          for (const res of resources) {
            const rawUri =
              typeof res.gitFolder?.folderUri === "string"
                ? res.gitFolder.folderUri
                : typeof res.folderUri === "string"
                  ? res.folderUri
                  : "";
            const resolved = uriToNormalizedFsPath(rawUri);
            if (!resolved) continue;
            const candidateName = name || path.basename(resolved);
            const candRank = projectNameRank(candidateName, resolved, isMulti, isAux);
            const prevRank = registeredRanks.get(resolved);
            if (!prevRank || isBetterProjectRank(candRank, prevRank)) {
              registeredNames.set(resolved, candidateName);
              registeredRanks.set(resolved, candRank);
            }
          }
        } catch {
          // ignore single malformed project file
        }
      }
    }
  } catch {
    // ignore unreadable projects dir
  }

  const sidecarCfgDir = path.join(homeDir, dotGem, "config", "sidecars");
  const sidecarDataDir = path.join(homeDir, dotGem, "antigravity", "sidecar_data");
  try {
    if (fs.existsSync(sidecarCfgDir)) {
      for (const name of fs.readdirSync(sidecarCfgDir).sort()) {
        const cfgPath = path.join(sidecarCfgDir, name, "sidecar.json");
        if (!fs.existsSync(cfgPath)) continue;
        try {
          const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as {
            agent_permissions?: { workspace_uris?: unknown[] };
          };
          const uris = Array.isArray(cfg.agent_permissions?.workspace_uris) ? cfg.agent_permissions.workspace_uris : [];
          let targetFolder = "";
          for (const u of uris) {
            const cand = uriToNormalizedFsPath(String(u ?? ""));
            if (cand) {
              targetFolder = cand;
              break;
            }
          }
          if (!targetFolder) continue;
          let hasError = false;
          const evDir = path.join(sidecarDataDir, name, "events");
          if (fs.existsSync(evDir)) {
            const evFiles = fs.readdirSync(evDir).filter((f) => f.endsWith(".json")).sort();
            const latestEv = evFiles[evFiles.length - 1];
            if (latestEv) {
              const ev = JSON.parse(fs.readFileSync(path.join(evDir, latestEv), "utf8")) as { error?: unknown };
              hasError = Boolean(ev?.error);
            }
          }
          const prev = sidecarsByFolder.get(targetFolder);
          sidecarsByFolder.set(targetFolder, { hasSidecar: true, hasError: Boolean(prev?.hasError || hasError) });
        } catch {
          // ignore malformed sidecar file
        }
      }
    }
  } catch {
    // ignore unreadable sidecars dir
  }

  return { registeredNames, sidecarsByFolder };
}

function inferKanbanDomain(projectKey: string, displayName: string): string {
  const identity = `${projectKey} ${displayName}`.toLowerCase();
  if (/(?:token|wallet|quant|trading|alpha|backtest|factor|portfolio|crypto|量化|实盘|交易|策略|账本|钱包)/i.test(identity)) {
    return "quant_trading";
  }
  if (/(?:gcp|script|transcri|audio|fleet|infra|devops|daemon|hook|lavoisier|tesla|工具|脚本|底座|转录|运维)/i.test(identity)) {
    return "infra_tools";
  }
  if (/(?:lean|cowork|fde|consult|client|bom|\.com\.cn|advisory|商业|咨询|交付|客户|清单)/i.test(identity) || /(?:^|[-_/:.\s])eto(?:$|[-_/:.\s])/i.test(identity)) {
    return "client_consulting";
  }
  if (/(?:ppt|slide|remotion|motion|video|shorts|printer|design|creation|content|brand|课题|大赛|内容|品牌|视频|视觉|海报|课件)/i.test(identity)) {
    return "content_brand";
  }
  return "ai_products";
}

function inferKanbanStageAndBoardStatus(params: {
  domain: string;
  hasStatusMd: boolean;
  parsedStatus?: ParsedRepoStatus;
  parsedRoadmap?: ParsedRepoRoadmap;
  hasGovernanceAnchor: boolean;
  isRegistered: boolean;
  hasSidecar: boolean;
  sidecarHasError: boolean;
  runningCount: number;
  recentSteps72h: number;
  lastActiveMs: number;
  nowMs: number;
}): { stage: string; boardStatus: string; boardStatusReason: string } {
  const ageDays = params.lastActiveMs > 0 ? Math.max(0, (params.nowMs - params.lastActiveMs) / 86_400_000) : Number.POSITIVE_INFINITY;
  const isRunning = params.runningCount > 0;
  const pureAutopilot = params.hasSidecar && params.recentSteps72h < 200 && !isRunning;

  let stage = "incubating";
  if (pureAutopilot) {
    stage = "autopilot";
  } else if (ageDays > 21 && !isRunning && params.recentSteps72h === 0) {
    stage = "archived";
  } else if (params.domain === "infra_tools" && ageDays <= 14 && params.recentSteps72h < 30 && !isRunning) {
    stage = "autopilot";
  } else {
    const openTodos = (params.parsedRoadmap?.totals.total ?? 0) - (params.parsedRoadmap?.totals.done ?? 0);
    const hasTraction = params.hasGovernanceAnchor || params.hasStatusMd || params.recentSteps72h >= 15 || isRunning || openTodos > 0;
    if (hasTraction && (ageDays <= 10 || isRunning || params.recentSteps72h >= 15 || params.parsedRoadmap?.activeNode?.status === "monitoring")) {
      stage = "focus";
    }
  }
  if (stage === "focus" && !isRunning && !params.hasStatusMd && !params.hasGovernanceAnchor && !params.isRegistered) {
    stage = "incubating";
  }

  const blockers = params.parsedStatus?.blockers ?? [];
  if (blockers.length > 0) {
    return { stage, boardStatus: "blocked", boardStatusReason: `STATUS.md 存在卡点：${blockers[0]!.slice(0, 40)}` };
  }
  if (params.sidecarHasError) {
    return { stage, boardStatus: "blocked", boardStatusReason: "后台定时巡检报错" };
  }
  if ((params.parsedRoadmap?.activeNode?.blockedCount ?? 0) > 0) {
    return { stage, boardStatus: "blocked", boardStatusReason: "路线图活跃节点存在阻塞项" };
  }

  const reviewState = params.hasStatusMd ? (params.parsedStatus?.reviewState || "pending_review") : "untracked";
  if (reviewState === "pending_review") {
    return { stage, boardStatus: "pending_review", boardStatusReason: "STATUS.md 待主人确认验收" };
  }

  if (isRunning) {
    return { stage, boardStatus: "active_executing", boardStatusReason: "当前存在活跃运行中的会话" };
  }

  const inflightWindowMs = 72 * 3_600_000;
  const statusUpdatedMs = parseIsoMs(params.parsedStatus?.updatedAt);
  const hasFreshInflight = (params.parsedStatus?.inflight ?? []).some((it) => {
    if (!it.text?.trim()) return false;
    const ts = parseIsoMs(it.updatedAt) || statusUpdatedMs;
    return ts <= 0 || params.nowMs - ts <= inflightWindowMs;
  });
  if (hasFreshInflight) {
    return { stage, boardStatus: "active_executing", boardStatusReason: "存在 72h 内在途任务" };
  }
  if ((params.parsedRoadmap?.activeNode?.inProgressCount ?? 0) > 0) {
    return { stage, boardStatus: "active_executing", boardStatusReason: "路线图活跃节点存在进行中交付项" };
  }

  if (params.parsedRoadmap?.activeNode?.status === "monitoring") {
    const label = params.parsedRoadmap.activeNode.code || "当前阶段";
    return { stage, boardStatus: "monitoring", boardStatusReason: `${label} 交付已齐，处于门禁观测期` };
  }
  if (stage === "autopilot" && !params.sidecarHasError) {
    return { stage, boardStatus: "monitoring", boardStatusReason: "后台常驻巡检健康运行中" };
  }

  const hasNext = (params.parsedStatus?.nextActions.length ?? 0) > 0;
  const hasTodo = (params.parsedRoadmap?.totals.total ?? 0) - (params.parsedRoadmap?.totals.done ?? 0) > 0;
  if (stage !== "archived" && reviewState === "confirmed" && (hasNext || hasTodo) && ageDays <= 21) {
    return { stage, boardStatus: "planned_ready", boardStatusReason: "状态已确认且有明确下一步排期" };
  }

  const idleReason =
    stage === "archived"
      ? "项目已归档"
      : reviewState === "untracked"
        ? "尚未建立 STATUS.md 档案"
        : "暂无近期在途或后续排期";
  return { stage, boardStatus: "idle_untracked", boardStatusReason: idleReason };
}

const KANBAN_LANE_ORDER: Record<string, number> = {
  blocked: 1,
  active_executing: 2,
  pending_review: 3,
  monitoring: 4,
  planned_ready: 5,
  idle_untracked: 6,
};

const KANBAN_STAGE_ORDER: Record<string, number> = {
  focus: 1,
  autopilot: 2,
  incubating: 3,
  archived: 4,
};

export function scanLocalProjectsForEdge(opts: ScanLocalProjectsForEdgeOptions): EdgeProjectPulseItem[] {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const nowMs = parseIsoMs(nowIso) || Date.now();
  const defaultTier: EdgePrivacyTier = opts.defaultTier ?? 2;
  const maxProjects = Math.max(1, opts.maxProjects ?? 200);
  const candidateDirs: string[] = [];
  const seenRealPaths = new Set<string>();

  const addCandidate = (dirPath: string): void => {
    if (!dirPath || !fs.existsSync(dirPath)) return;
    try {
      if (!fs.statSync(dirPath).isDirectory()) return;
    } catch {
      return;
    }
    const resolved = path.resolve(dirPath);
    if (seenRealPaths.has(resolved)) return;
    seenRealPaths.add(resolved);
    candidateDirs.push(resolved);
  };

  const kanbanMeta = opts.homeDir ? loadKanbanHomeMetadata(opts.homeDir) : undefined;
  const sessionWorkspaceSet = new Set<string>();
  for (const s of opts.sessions ?? []) {
    const rawCandidates = [s.workspaceRoot, ...(s.workspaceUris ?? [])].filter((x): x is string => Boolean(x));
    for (const rawWs of rawCandidates) {
      if (/(?:^|\/)worktrees\/|\/subagents\//.test(rawWs.replace(/\\/g, "/"))) continue;
      const norm = uriToNormalizedFsPath(rawWs);
      if (norm && fs.existsSync(norm)) sessionWorkspaceSet.add(norm);
    }
  }

  if (opts.homeDir && kanbanMeta) {
    for (const regDir of kanbanMeta.registeredNames.keys()) addCandidate(regDir);
    for (const scDir of kanbanMeta.sidecarsByFolder.keys()) addCandidate(scDir);
    for (const sessDir of sessionWorkspaceSet) addCandidate(sessDir);
    const extraDirs = (process.env.SUGENT_EXTRA_WORKSPACE_DIRS ?? "")
      .split(path.delimiter)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const extraDir of extraDirs) {
      addCandidate(extraDir);
    }
    for (const rootDir of opts.projectsRootDirs) {
      if (!rootDir || !fs.existsSync(rootDir)) continue;
      const selfExplicit =
        fs.existsSync(path.join(rootDir, "STATUS.md")) ||
        fs.existsSync(path.join(rootDir, ".ops-project.json"));
      if (selfExplicit) {
        addCandidate(rootDir);
        continue;
      }
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(rootDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
        const fullPath = path.resolve(path.join(rootDir, ent.name));
        const isManaged =
          kanbanMeta.registeredNames.has(fullPath) ||
          kanbanMeta.sidecarsByFolder.has(fullPath) ||
          sessionWorkspaceSet.has(fullPath) ||
          fs.existsSync(path.join(fullPath, "STATUS.md")) ||
          fs.existsSync(path.join(fullPath, ".ops-project.json"));
        if (isManaged) addCandidate(fullPath);
      }
    }
  } else {
    for (const rootDir of opts.projectsRootDirs) {
      if (!rootDir || !fs.existsSync(rootDir)) continue;
      const selfHasMarker =
        fs.existsSync(path.join(rootDir, ".git")) ||
        fs.existsSync(path.join(rootDir, "STATUS.md")) ||
        fs.existsSync(path.join(rootDir, ".ops-project.json")) ||
        fs.existsSync(path.join(rootDir, "package.json"));
      if (selfHasMarker) {
        addCandidate(rootDir);
        continue;
      }
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(rootDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
        const fullPath = path.join(rootDir, ent.name);
        const hasMarker =
          fs.existsSync(path.join(fullPath, ".git")) ||
          fs.existsSync(path.join(fullPath, "STATUS.md")) ||
          fs.existsSync(path.join(fullPath, ".ops-project.json")) ||
          fs.existsSync(path.join(fullPath, "package.json"));
        if (hasMarker) addCandidate(fullPath);
      }
    }
  }

  const dirDisplayMap = new Map<string, string>();
  for (const dir of candidateDirs) {
    dirDisplayMap.set(dir, kanbanMeta?.registeredNames.get(dir) || path.basename(dir));
  }
  const sessionMountedDirs = (s: EdgeSessionPulseInput): string[] => {
    const dirs: string[] = [];
    const seen = new Set<string>();
    const rawList = [s.workspaceRoot, ...(s.workspaceUris ?? [])].filter((x): x is string => Boolean(x));
    for (const raw of rawList) {
      if (/(?:^|\/)worktrees\/|\/subagents\//.test(raw.replace(/\\/g, "/"))) continue;
      const norm = uriToNormalizedFsPath(raw);
      if (!norm || seen.has(norm)) continue;
      if (dirDisplayMap.has(norm) || fs.existsSync(norm)) {
        seen.add(norm);
        dirs.push(norm);
      }
    }
    return dirs;
  };

  const out: EdgeProjectPulseItem[] = [];
  for (const repoDir of candidateDirs) {
    const rawKey = deriveProjectKeyFromRepo(repoDir, opts.nodeId);
    const tier = opts.resolveTier ? opts.resolveTier(rawKey, repoDir) : defaultTier;
    const displayName = dirDisplayMap.get(repoDir) || path.basename(repoDir);

    const matchingSessions = (opts.sessions ?? []).filter((s) => {
      if (s.projectKey === rawKey) return true;
      if (s.workspaceRoot && path.resolve(s.workspaceRoot) === repoDir) return true;
      return sessionMountedDirs(s).includes(repoDir);
    });
    const runningSessions = matchingSessions.filter((s) => s.isRunning);
    const latestSessionMs = matchingSessions.reduce((mx, s) => Math.max(mx, s.lastModifiedMs ?? 0), 0);
    const recentSteps72h = matchingSessions
      .filter((s) => (s.lastModifiedMs ?? 0) >= nowMs - 72 * 3_600_000)
      .reduce((sum, s) => sum + (s.stepCount || 0), 0);

    if (tier === 0) {
      const hash8 = crypto.createHash("sha256").update(rawKey).digest("hex").slice(0, 8);
      out.push({
        projectKey: `tier0:${hash8}`,
        nodeId: opts.nodeId,
        nodes: [opts.nodeId],
        tier: 0,
        privacyTier: 0,
        status: runningSessions.length > 0 ? "running" : "idle",
        updatedAtIso: nowIso,
      });
      continue;
    }

    let parsedStatus: ParsedRepoStatus | undefined;
    let hasStatusMd = false;
    const statusMdPath = path.join(repoDir, "STATUS.md");
    if (fs.existsSync(statusMdPath)) {
      try {
        parsedStatus = parseRepoStatusMarkdown(fs.readFileSync(statusMdPath, "utf8"));
        hasStatusMd = Boolean(parsedStatus.stageGoal || parsedStatus.landed.length || parsedStatus.nextActions.length || parsedStatus.reviewState);
      } catch {
        parsedStatus = undefined;
      }
    }

    let parsedRoadmap: ParsedRepoRoadmap | undefined;
    const roadmapCandidates = [
      path.join(repoDir, "ROADMAP.md"),
      path.join(repoDir, "docs", "ROADMAP.md"),
      path.join(repoDir, "roadmap.md"),
      path.join(repoDir, "docs", "roadmap.md"),
    ];
    for (const rp of roadmapCandidates) {
      if (fs.existsSync(rp)) {
        try {
          parsedRoadmap = parseRepoRoadmapMarkdown(fs.readFileSync(rp, "utf8"));
          break;
        } catch {
          // ignore unreadable roadmap
        }
      }
    }

    const hasGovernanceAnchor =
      Boolean(parsedRoadmap) ||
      ["ROADMAP.md", "TASKS.md", "TOMBSTONES.md", "PROJECT.md", ".agents"].some((anc) =>
        fs.existsSync(path.join(repoDir, anc)),
      );
    const sidecarInfo = kanbanMeta?.sidecarsByFolder.get(repoDir);
    const domain = inferKanbanDomain(rawKey, displayName);
    const lastActiveMs = Math.max(latestSessionMs, parseIsoMs(parsedStatus?.updatedAt));
    const lastActiveIso = lastActiveMs > 0 ? new Date(lastActiveMs).toISOString() : (parsedStatus?.updatedAt || nowIso);

    const { stage, boardStatus, boardStatusReason } = inferKanbanStageAndBoardStatus({
      domain,
      hasStatusMd,
      ...(parsedStatus ? { parsedStatus } : {}),
      ...(parsedRoadmap ? { parsedRoadmap } : {}),
      hasGovernanceAnchor,
      isRegistered: Boolean(kanbanMeta?.registeredNames.has(repoDir)),
      hasSidecar: Boolean(sidecarInfo?.hasSidecar),
      sidecarHasError: Boolean(sidecarInfo?.hasError),
      runningCount: runningSessions.length,
      recentSteps72h,
      lastActiveMs,
      nowMs,
    });

    const recentPlans = scanRecentRepoPlans(repoDir, tier);
    const gitSync = inspectRepoGitSyncForEdge(repoDir, tier);
    let tasksSummary: OpsRepoTasksSummary | undefined;
    const tasksMdPath = path.join(repoDir, "TASKS.md");
    if (fs.existsSync(tasksMdPath)) {
      try {
        tasksSummary = parseRepoTasksMarkdown(fs.readFileSync(tasksMdPath, "utf8"), tier);
      } catch {
        tasksSummary = undefined;
      }
    }
    const sanitizedGoal = parsedStatus?.stageGoal
      ? redactLocalPaths(parsedStatus.stageGoal)
      : parsedRoadmap?.activeNode
        ? redactLocalPaths(`${parsedRoadmap.activeNode.code ? `${parsedRoadmap.activeNode.code} ` : ""}${parsedRoadmap.activeNode.title}`.trim())
        : undefined;

    if (tier === 1) {
      out.push({
        projectKey: rawKey,
        displayName: redactLocalPaths(displayName),
        nodeId: opts.nodeId,
        nodes: [opts.nodeId],
        tier: 1,
        privacyTier: 1,
        domain,
        stage,
        boardStatus,
        boardStatusReason,
        status: runningSessions.length > 0 ? "running" : "idle",
        updatedAtIso: lastActiveIso,
        lastActiveAt: lastActiveIso,
        ...(sanitizedGoal ? { sanitizedSummary: sanitizedGoal } : {}),
        ...(sanitizedGoal || parsedStatus?.reviewState
          ? {
              statusCard: {
                ...(sanitizedGoal ? { stageGoal: sanitizedGoal } : {}),
                ...(parsedStatus?.reviewState ? { reviewState: parsedStatus.reviewState } : {}),
                ...(parsedStatus?.updatedAt ? { updatedAt: parsedStatus.updatedAt } : {}),
              },
            }
          : {}),
        ...(parsedRoadmap ? { roadmapSummary: parsedRoadmap } : {}),
        ...(recentPlans.length > 0 ? { recentPlans } : {}),
        ...(gitSync ? { gitSync } : {}),
        ...(tasksSummary ? { tasksSummary } : {}),
      });
      continue;
    }

    const jointPeersForSession = (s: EdgeSessionPulseInput): string[] =>
      sessionMountedDirs(s)
        .filter((d) => d !== repoDir)
        .map((d) => redactLocalPaths(dirDisplayMap.get(d) || path.basename(d)))
        .filter(Boolean);

    const landed = (parsedStatus?.landed ?? []).slice(0, 6).map(redactLocalPaths);
    const nextActions = (parsedStatus?.nextActions ?? []).slice(0, 6).map(redactLocalPaths);
    const blockers = (parsedStatus?.blockers ?? []).slice(0, 4).map(redactLocalPaths);
    const inflight = [
      ...runningSessions.slice(0, 5).map((s) => {
        const peers = jointPeersForSession(s);
        const rawTitle = redactLocalPaths(s.title || s.conversationId.slice(0, 8));
        return {
          text: peers.length > 0 ? `[联合联调: +${peers.join(",")}] ${rawTitle}` : rawTitle,
          nodeId: opts.nodeId,
          surface: "antigravity",
          updatedAt: nowIso,
        };
      }),
      ...(parsedStatus?.inflight ?? []).slice(0, 5).map((it) => ({
        text: redactLocalPaths(it.text),
        nodeId: opts.nodeId,
      })),
    ];

    const recentSessionItems: EdgeRecentSessionSummary[] = matchingSessions
      .filter((s) => s.sessionRole !== "subagent" && s.sessionRole !== "readonly-sidecar" && (s.isRunning || !s.lastModifiedMs || s.lastModifiedMs >= nowMs - 48 * 3_600_000))
      .sort((a, b) => Number(b.isRunning) - Number(a.isRunning) || (b.lastModifiedMs ?? 0) - (a.lastModifiedMs ?? 0))
      .slice(0, 5)
      .map((s) => {
        const peers = jointPeersForSession(s);
        const viewedInWindow = Boolean(s.lastUserViewMs !== undefined && s.lastModifiedMs !== undefined && s.lastUserViewMs >= s.lastModifiedMs);
        const surface: AntigravitySurface = s.surface === "cli" || s.surface === "ide" ? s.surface : "app";
        const inspected = opts.homeDir
          ? inspectSessionPauseAndSummary(opts.homeDir, { conversationId: s.conversationId, surface, isRunning: s.isRunning, stepCount: s.stepCount, lastUserInputStepIndex: s.lastUserInputStepIndex, hasError: s.hasError })
          : { runState: (s.isRunning ? "running" : s.hasError ? "error_blocked" : "idle_completed") as EdgeRecentSessionSummary["runState"], ...(s.hasError ? { pauseKind: "error" as const } : {}) };
        return {
          conversationId: s.conversationId,
          title: redactLocalPaths(s.title || s.conversationId.slice(0, 8)),
          runState: inspected.runState,
          ...(inspected.pauseKind ? { pauseKind: inspected.pauseKind } : {}),
          stepCount: s.stepCount,
          activeSubagentCount: s.activeSubagentCount,
          ...(s.lastModifiedMs !== undefined ? { lastModifiedMs: s.lastModifiedMs } : {}),
          ...(s.lastUserViewMs !== undefined ? { lastUserViewMs: s.lastUserViewMs } : {}),
          viewedInWindow,
          nodeId: opts.nodeId,
          ...(peers.length > 0 ? { jointRepoPeers: peers } : {}),
          ...(inspected.taskProgressText ? { taskProgressText: redactLocalPaths(inspected.taskProgressText) } : {}),
          ...(inspected.latestSummarySnippet ? { latestSummarySnippet: redactLocalPaths(inspected.latestSummarySnippet) } : {}),
          ...(inspected.pendingQuestion ? { pendingQuestion: { question: redactLocalPaths(inspected.pendingQuestion.question), options: inspected.pendingQuestion.options.map(redactLocalPaths) } } : {}),
          ...(inspected.previewScreenshots?.length ? { previewScreenshots: inspected.previewScreenshots.map(redactLocalPaths) } : {}),
        };
      });

    const summaryParts = [sanitizedGoal, landed[0], nextActions[0]].filter(Boolean);
    out.push({
      projectKey: rawKey,
      displayName: redactLocalPaths(displayName),
      nodeId: opts.nodeId,
      nodes: [opts.nodeId],
      tier: 2,
      privacyTier: 2,
      domain,
      stage,
      boardStatus,
      boardStatusReason,
      status: runningSessions.length > 0 ? "running" : "idle",
      ...(summaryParts.length > 0 ? { sanitizedSummary: summaryParts.join(" · ").slice(0, 280) } : {}),
      updatedAtIso: lastActiveIso,
      lastActiveAt: lastActiveIso,
      ...(parsedStatus || runningSessions.length > 0 || sanitizedGoal
        ? {
            statusCard: {
              ...(sanitizedGoal ? { stageGoal: sanitizedGoal } : {}),
              landed,
              inflight,
              nextActions,
              blockers,
              reviewState: hasStatusMd ? (parsedStatus?.reviewState ?? "pending_review") : "untracked",
              ...(parsedStatus?.updatedBy ? { updatedBy: redactLocalPaths(parsedStatus.updatedBy) } : {}),
              updatedAt: parsedStatus?.updatedAt || lastActiveIso,
              source: hasStatusMd ? "status_md" : (parsedRoadmap ? "roadmap" : "workspace"),
            },
            executiveSummary: {
              ...(sanitizedGoal ? { goalText: sanitizedGoal } : {}),
              ...(landed[0] ? { progressText: landed[0] } : {}),
              ...(nextActions[0] ? { nextActionText: nextActions[0] } : {}),
              updatedAt: parsedStatus?.updatedAt || lastActiveIso,
            },
          }
        : {}),
      ...(parsedRoadmap ? { roadmapSummary: parsedRoadmap } : {}),
      ...(recentPlans.length > 0 ? { recentPlans } : {}),
      ...(gitSync ? { gitSync } : {}),
      ...(tasksSummary ? { tasksSummary } : {}),
      ...(runningSessions.length > 0
        ? {
            runningSessions: runningSessions.slice(0, 6).map((s) => {
              const peers = jointPeersForSession(s);
              return {
                conversationId: s.conversationId,
                title: redactLocalPaths(s.title || s.conversationId.slice(0, 8)),
                stepCount: s.stepCount,
                activeSubagentCount: s.activeSubagentCount,
                ...(s.subagentCount !== undefined ? { subagentCount: s.subagentCount } : {}),
                ...(s.lastModifiedMs !== undefined ? { lastModifiedMs: s.lastModifiedMs } : {}),
                nodeId: opts.nodeId,
                ...(peers.length > 0 ? { jointRepoPeers: peers } : {}),
              };
            }),
          }
        : {}),
      ...(recentSessionItems.length > 0 ? { recentSessions: recentSessionItems } : {}),
    });
  }

  out.sort(
    (a, b) =>
      Number(b.status === "running") - Number(a.status === "running") ||
      (KANBAN_LANE_ORDER[a.boardStatus ?? "idle_untracked"] ?? 6) - (KANBAN_LANE_ORDER[b.boardStatus ?? "idle_untracked"] ?? 6) ||
      (KANBAN_STAGE_ORDER[a.stage ?? "incubating"] ?? 3) - (KANBAN_STAGE_ORDER[b.stage ?? "incubating"] ?? 3) ||
      (parseIsoMs(b.lastActiveAt ?? b.updatedAtIso) - parseIsoMs(a.lastActiveAt ?? a.updatedAtIso)),
  );

  return out.slice(0, maxProjects);
}

export function verifyEdgeToken(
  providedToken: string | undefined,
  expectedTokens: readonly string[],
): boolean {
  const cleanProvided = String(providedToken ?? "").trim();
  if (!cleanProvided) return false;
  const providedDigest = crypto.createHash("sha256").update(cleanProvided).digest();
  let matched = false;
  for (const rawExpected of expectedTokens) {
    const cleanExpected = String(rawExpected ?? "").trim();
    if (!cleanExpected) continue;
    const expectedDigest = crypto.createHash("sha256").update(cleanExpected).digest();
    if (crypto.timingSafeEqual(providedDigest, expectedDigest)) {
      matched = true;
    }
  }
  return matched;
}

function writeJsonAtomic600(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, filePath);
}

function parseIsoMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export class EdgeTentacleHub {
  private readonly statePath: string;
  private readonly staleAfterMs: number;
  private readonly commandLeaseMs: number;
  private readonly maxCommandHistory: number;
  private readonly nowFn: () => number;
  private edgeTokens: string[];
  private state: PersistedEdgeFleetState;

  constructor(opts: EdgeTentacleHubOptions) {
    this.statePath = path.join(opts.dataDir, "sugent-stewardship", "edge-fleet-state.json");
    this.staleAfterMs = Math.max(10_000, opts.staleAfterMs ?? DEFAULT_STALE_AFTER_MS);
    this.commandLeaseMs = Math.max(10_000, opts.commandLeaseMs ?? DEFAULT_COMMAND_LEASE_MS);
    this.maxCommandHistory = Math.max(20, opts.maxCommandHistory ?? DEFAULT_MAX_COMMAND_HISTORY);
    this.nowFn = opts.now ?? (() => Date.now());
    this.edgeTokens = (opts.edgeTokens ?? []).map((t) => t.trim()).filter(Boolean);
    this.state = this.loadState();
  }

  setEdgeTokens(tokens: readonly string[]): void {
    this.edgeTokens = tokens.map((t) => t.trim()).filter(Boolean);
  }

  hasConfiguredTokens(): boolean {
    return this.edgeTokens.length > 0;
  }

  verifyToken(providedToken: string | undefined): boolean {
    return verifyEdgeToken(providedToken, this.edgeTokens);
  }

  private loadState(): PersistedEdgeFleetState {
    try {
      if (fs.existsSync(this.statePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.statePath, "utf8")) as Partial<PersistedEdgeFleetState>;
        if (parsed && parsed.version === 1) {
          return {
            version: 1,
            updatedAtIso: typeof parsed.updatedAtIso === "string" ? parsed.updatedAtIso : new Date(this.nowFn()).toISOString(),
            nodes: parsed.nodes && typeof parsed.nodes === "object" ? parsed.nodes : {},
            nodeProjects: parsed.nodeProjects && typeof parsed.nodeProjects === "object" ? parsed.nodeProjects : {},
            commands: Array.isArray(parsed.commands) ? parsed.commands : [],
          };
        }
      }
    } catch {
      // fall through to clean initial state
    }
    return {
      version: 1,
      updatedAtIso: new Date(this.nowFn()).toISOString(),
      nodes: {},
      nodeProjects: {},
      commands: [],
    };
  }

  private persist(): void {
    this.state.updatedAtIso = new Date(this.nowFn()).toISOString();
    writeJsonAtomic600(this.statePath, this.state);
  }

  listNodes(nowMs = this.nowFn()): EdgeNodeStatus[] {
    return Object.values(this.state.nodes)
      .map((n) => {
        const seenMs = parseIsoMs(n.lastSeenAtIso);
        return {
          nodeId: n.nodeId,
          ...(n.platform ? { platform: n.platform } : {}),
          ...(n.hostname ? { hostname: n.hostname } : {}),
          lastSeenAtIso: n.lastSeenAtIso,
          online: seenMs > 0 && nowMs - seenMs <= this.staleAfterMs,
          staleAfterMs: this.staleAfterMs,
          projectCount: n.projectCount,
        };
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || parseIsoMs(b.lastSeenAtIso) - parseIsoMs(a.lastSeenAtIso));
  }

  ingestNodePulse(input: EdgeIngestPulseInput): {
    ok: true;
    nodeId: string;
    projectCount: number;
    snapshot: OpsStewardPendingSnapshot;
  } {
    const nodeId = String(input.nodeId ?? "").trim() || "unknown-node";
    const atIso = input.atIso && parseIsoMs(input.atIso) > 0 ? input.atIso : new Date(this.nowFn()).toISOString();
    const sanitizedProjects: EdgeProjectPulseItem[] = (input.projects ?? []).map((p) => ({
      ...p,
      nodeId,
      nodes: [nodeId],
      ...(p.displayName ? { displayName: redactLocalPaths(p.displayName) } : {}),
      ...(p.sanitizedSummary ? { sanitizedSummary: redactLocalPaths(p.sanitizedSummary) } : {}),
      updatedAtIso: p.updatedAtIso || atIso,
    }));

    this.state.nodes[nodeId] = {
      nodeId,
      ...(input.platform ? { platform: input.platform } : {}),
      ...(input.hostname ? { hostname: input.hostname } : {}),
      lastSeenAtIso: atIso,
      projectCount: sanitizedProjects.length,
    };
    this.state.nodeProjects[nodeId] = sanitizedProjects;
    this.persist();

    return {
      ok: true,
      nodeId,
      projectCount: sanitizedProjects.length,
      snapshot: this.toOpsStewardSnapshot(),
    };
  }

  toOpsStewardSnapshot(nowMs = this.nowFn()): OpsStewardPendingSnapshot {
    const mergedByKey = new Map<string, EdgeProjectPulseItem & { _cardMs: number; _pulseMs: number }>();
    const onlineNodes = new Set(this.listNodes(nowMs).filter((n) => n.online).map((n) => n.nodeId));

    for (const [nodeId, projects] of Object.entries(this.state.nodeProjects)) {
      const nodeOnline = onlineNodes.has(nodeId);
      for (const proj of projects) {
        const key = proj.projectKey;
        if (!key) continue;
        const cardMs = parseIsoMs(proj.statusCard?.updatedAt) || parseIsoMs(proj.updatedAtIso);
        const pulseMs = parseIsoMs(proj.updatedAtIso) || parseIsoMs(this.state.nodes[nodeId]?.lastSeenAtIso);
        const effRunning = nodeOnline && proj.status === "running";
        const effBoardStatus = !nodeOnline && proj.status === "running" && proj.boardStatus === "active_executing"
          ? (proj.statusCard?.reviewState === "pending_review" ? "pending_review" : "planned_ready")
          : proj.boardStatus;
        const normProj: EdgeProjectPulseItem = {
          ...proj,
          status: effRunning ? "running" : "idle",
          boardStatus: effBoardStatus,
          ...(!nodeOnline && proj.runningSessions?.length ? { runningSessions: [] } : {}),
        };
        const existing = mergedByKey.get(key);
        if (!existing) {
          mergedByKey.set(key, {
            ...normProj,
            nodeId,
            nodes: Array.from(new Set([...(proj.nodes ?? []), nodeId])),
            _cardMs: cardMs,
            _pulseMs: pulseMs,
          });
          continue;
        }

        const combinedNodes = Array.from(new Set([...(existing.nodes ?? []), ...(proj.nodes ?? []), nodeId]));
        const isRunning = existing.status === "running" || normProj.status === "running";
        const useIncomingCard = cardMs >= existing._cardMs && Boolean(normProj.statusCard);
        const useIncomingBase = pulseMs >= existing._pulseMs;
        const mergedSessions = [
          ...(existing.runningSessions ?? []),
          ...(normProj.runningSessions ?? []),
        ].slice(0, 8);
        const mergedRecentSessions = [
          ...(existing.recentSessions ?? []),
          ...(normProj.recentSessions ?? []),
        ]
          .sort((a, b) => (b.lastModifiedMs ?? 0) - (a.lastModifiedMs ?? 0))
          .slice(0, 8);
        const baseRm = useIncomingCard ? normProj.roadmapSummary ?? existing.roadmapSummary : existing.roadmapSummary ?? normProj.roadmapSummary;
        const mergedNodes = baseRm?.nodes?.length ? baseRm.nodes : (normProj.roadmapSummary?.nodes ?? existing.roadmapSummary?.nodes);
        const mergedRoadmap = baseRm ? { ...baseRm, ...(mergedNodes?.length ? { nodes: mergedNodes } : {}) } : undefined;
        const mergedPlans = normProj.recentPlans?.length ? normProj.recentPlans : existing.recentPlans;
        const mergedGitSync = useIncomingBase ? (normProj.gitSync ?? existing.gitSync) : (existing.gitSync ?? normProj.gitSync);
        const mergedTasks = useIncomingBase ? (normProj.tasksSummary ?? existing.tasksSummary) : (existing.tasksSummary ?? normProj.tasksSummary);

        mergedByKey.set(key, {
          ...(useIncomingBase ? { ...existing, ...normProj } : { ...normProj, ...existing }),
          statusCard: useIncomingCard ? normProj.statusCard : existing.statusCard ?? normProj.statusCard,
          executiveSummary: useIncomingCard
            ? normProj.executiveSummary ?? existing.executiveSummary
            : existing.executiveSummary ?? normProj.executiveSummary,
          ...(mergedRoadmap ? { roadmapSummary: mergedRoadmap } : {}),
          ...(mergedPlans?.length ? { recentPlans: mergedPlans } : {}),
          ...(mergedGitSync ? { gitSync: mergedGitSync } : {}),
          ...(mergedTasks ? { tasksSummary: mergedTasks } : {}),
          nodeId: useIncomingBase ? nodeId : existing.nodeId,
          nodes: combinedNodes,
          status: isRunning ? "running" : (useIncomingBase ? normProj.status : existing.status),
          boardStatus:
            existing.boardStatus === "blocked" || normProj.boardStatus === "blocked"
              ? "blocked"
              : isRunning
                ? "active_executing"
                : (useIncomingBase ? normProj.boardStatus : existing.boardStatus),
          ...(mergedSessions.length > 0 ? { runningSessions: mergedSessions } : {}),
          ...(mergedRecentSessions.length > 0 ? { recentSessions: mergedRecentSessions } : {}),
          _cardMs: Math.max(existing._cardMs, cardMs),
          _pulseMs: Math.max(existing._pulseMs, pulseMs),
        });
      }
    }

    const projects: OpsStewardProjectItem[] = Array.from(mergedByKey.values())
      .sort(
        (a, b) =>
          Number(b.status === "running") - Number(a.status === "running") ||
          (KANBAN_LANE_ORDER[a.boardStatus ?? "idle_untracked"] ?? 6) - (KANBAN_LANE_ORDER[b.boardStatus ?? "idle_untracked"] ?? 6) ||
          (KANBAN_STAGE_ORDER[a.stage ?? "incubating"] ?? 3) - (KANBAN_STAGE_ORDER[b.stage ?? "incubating"] ?? 3) ||
          b._pulseMs - a._pulseMs ||
          b._cardMs - a._cardMs,
      )
      .map(({ _cardMs: _c, _pulseMs: _p, ...rest }) => rest);

    const stageGoals = projects
      .map((p) => p.statusCard?.stageGoal)
      .filter((g): g is string => Boolean(g))
      .slice(0, 8);

    const pendingInbox: OpsInboxItem[] = [];
    return {
      fetchedAtIso: new Date(nowMs).toISOString(),
      projects,
      pendingInbox,
      ...(stageGoals.length > 0 ? { stageGoals } : {}),
    };
  }

  enqueueCommand(input: EdgeEnqueueCommandInput): EdgeQueuedCommand {
    const nowIso = input.createdAtIso ?? new Date(this.nowFn()).toISOString();
    const cmd: EdgeQueuedCommand = {
      id: `ecmd-${this.nowFn().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,
      targetNodeId: String(input.targetNodeId ?? "").trim() || "local-mac",
      action: input.action,
      title: String(input.title ?? "").trim() || input.action,
      ...(input.summary ? { summary: input.summary } : {}),
      ...(input.prompt ? { prompt: input.prompt } : {}),
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      ...(input.projectKey ? { projectKey: input.projectKey } : {}),
      ...(input.workspaceHint ? { workspaceHint: input.workspaceHint } : {}),
      ...(input.additionalWorkspaceHints?.length ? { additionalWorkspaceHints: [...input.additionalWorkspaceHints] } : {}),
      ...(input.delegationMode ? { delegationMode: input.delegationMode } : {}),
      ...(input.executionTarget ? { executionTarget: input.executionTarget } : {}),
      ...(input.remoteProject ? { remoteProject: input.remoteProject } : {}),
      ...(input.docPath ? { docPath: input.docPath } : {}),
      ...(input.docContent !== undefined ? { docContent: input.docContent } : {}),
      ...(input.folderId ? { folderId: input.folderId } : {}),
      ...(input.relativePath ? { relativePath: input.relativePath } : {}),
      ...(input.snapshotId ? { snapshotId: input.snapshotId } : {}),
      status: "pending",
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      pullCount: 0,
    };
    this.state.commands.push(cmd);
    if (this.state.commands.length > this.maxCommandHistory) {
      this.state.commands.splice(0, this.state.commands.length - this.maxCommandHistory);
    }
    this.persist();
    return { ...cmd };
  }

  getCommand(commandId: string): EdgeQueuedCommand | undefined {
    const cleanId = String(commandId ?? "").trim();
    const cmd = cleanId ? this.state.commands.find((c) => c.id === cleanId) : undefined;
    return cmd ? { ...cmd } : undefined;
  }

  listCommands(opts?: { targetNodeId?: string; limit?: number }): EdgeQueuedCommand[] {
    const filtered = opts?.targetNodeId
      ? this.state.commands.filter((c) => c.targetNodeId === opts.targetNodeId)
      : this.state.commands;
    const lim = Math.max(1, opts?.limit ?? 50);
    return filtered.slice(-lim).map((c) => ({ ...c }));
  }

  pullPendingCommands(nodeId: string, nowIso?: string): EdgeQueuedCommand[] {
    const cleanNode = String(nodeId ?? "").trim();
    if (!cleanNode) return [];
    const nowMs = nowIso ? parseIsoMs(nowIso) || this.nowFn() : this.nowFn();
    const stampIso = new Date(nowMs).toISOString();
    const pulled: EdgeQueuedCommand[] = [];

    for (const cmd of this.state.commands) {
      if (cmd.targetNodeId !== cleanNode) continue;
      if (cmd.status !== "pending") continue;
      const lastPulledMs = parseIsoMs(cmd.pulledAtIso);
      if (lastPulledMs > 0 && nowMs - lastPulledMs < this.commandLeaseMs) {
        continue;
      }
      cmd.pulledAtIso = stampIso;
      cmd.updatedAtIso = stampIso;
      cmd.pullCount = (cmd.pullCount ?? 0) + 1;
      pulled.push({ ...cmd });
    }

    if (pulled.length > 0) this.persist();
    return pulled;
  }

  ackCommand(commandId: string, input: EdgeAckCommandInput): EdgeAckCommandResult {
    const cleanId = String(commandId ?? "").trim();
    const cmd = this.state.commands.find((c) => c.id === cleanId);
    if (!cmd) return { ok: false };

    const atIso = input.atIso ?? new Date(this.nowFn()).toISOString();
    if (
      (cmd.status === "completed" || cmd.status === "failed") &&
      cmd.status === input.status
    ) {
      return { ok: true, idempotent: true, command: { ...cmd } };
    }

    const wasTerminal = cmd.status === "completed" || cmd.status === "failed";
    cmd.status = input.status;
    cmd.ackedAtIso = atIso;
    cmd.updatedAtIso = atIso;
    if (input.summary) cmd.summary = redactLocalPaths(input.summary).slice(0, 360);
    if (input.conversationId) cmd.conversationId = input.conversationId;
    if (input.docPath) cmd.docPath = String(input.docPath).slice(0, 240);
    if (typeof input.docContent === "string") {
      cmd.docContent = redactLocalPaths(input.docContent).replace(SECRET_DOC_PATTERNS, "[REDACTED]").slice(0, 24_000);
    }
    if (input.folderSnapshot) {
      cmd.folderSnapshot = input.folderSnapshot;
    }
    this.persist();

    let ownerNotifyText: string | undefined;
    const silentReadOnly =
      cmd.action === "read_repo_doc" ||
      cmd.action === "read_connected_folder_file" ||
      cmd.action === "sync_pulse_now";
    if (!silentReadOnly && !wasTerminal && (input.status === "completed" || input.status === "failed")) {
      const statusLabel = input.status === "completed" ? "已完成" : "执行失败";
      const detail = cmd.summary ? `：${cmd.summary}` : "";
      ownerNotifyText = `【触手执行回执 · ${input.nodeId || cmd.targetNodeId}】${statusLabel}「${cmd.title}」${detail}`;
    }

    return {
      ok: true,
      command: { ...cmd },
      ...(ownerNotifyText ? { ownerNotifyText } : {}),
    };
  }
}

export class EdgeTentacleRunner {
  private readonly hubUrl: string;
  private readonly edgeToken: string;
  private readonly nodeId: string;
  private readonly projectsRootDirs: readonly string[];
  private readonly fetchFn: typeof fetch;
  private readonly nowIsoFn: () => string;
  private readonly intervalMs: number;
  private readonly retryDelaysMs: readonly number[];
  private readonly sleepFn: (ms: number) => Promise<void>;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly opts: EdgeTentacleRunnerOptions) {
    this.hubUrl = opts.hubUrl.trim().replace(/\/+$/, "");
    this.edgeToken = opts.edgeToken.trim();
    this.nodeId = opts.nodeId.trim() || "local-mac";
    this.projectsRootDirs = opts.projectsRootDirs;
    this.fetchFn = opts.fetchImpl ?? globalThis.fetch;
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
    this.intervalMs = Math.max(10_000, opts.intervalMs ?? DEFAULT_RUNNER_INTERVAL_MS);
    this.retryDelaysMs = opts.transientRetryDelaysMs ?? (opts.fetchImpl ? [] : [2_000, 4_000, 6_000]);
    this.sleepFn = opts.sleepImpl ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private async fetchWithTransientRetry(url: string, makeInit: () => RequestInit): Promise<Response> {
    const transient = new Set([502, 503, 504]);
    for (let i = 0; i <= this.retryDelaysMs.length; i += 1) {
      let res: Response | undefined;
      let err: unknown;
      try {
        res = await this.fetchFn(url, makeInit());
      } catch (e) {
        err = e;
      }
      if (!err && res && !transient.has(res.status)) return res;
      if (i >= this.retryDelaysMs.length) {
        if (err) throw err;
        return res!;
      }
      await this.sleepFn(this.retryDelaysMs[i]!);
    }
    return this.fetchFn(url, makeInit());
  }

  private headers(withJson = false): Record<string, string> {
    return {
      ...(withJson ? { "content-type": "application/json" } : {}),
      authorization: `Bearer ${this.edgeToken}`,
      "x-sugent-edge-token": this.edgeToken,
    };
  }

  private formatFetchError(err: unknown): string {
    const e = err as Error & { cause?: { code?: string; message?: string } };
    const base = e?.message || String(err);
    const code = e?.cause?.code ? `[${e.cause.code}] ` : "";
    const detail = e?.cause?.message && e.cause.message !== base ? ` (${e.cause.message})` : "";
    return redactLocalPaths(`${code}${base}${detail}`).slice(0, 280);
  }

  async runCycleOnce(): Promise<EdgeTentacleRunnerCycleResult> {
    const errors: string[] = [];
    const sessions = this.opts.scanSessions ? this.opts.scanSessions() : [];
    const projects = scanLocalProjectsForEdge({
      projectsRootDirs: this.projectsRootDirs,
      ...(this.opts.homeDir ? { homeDir: this.opts.homeDir } : {}),
      nodeId: this.nodeId,
      ...(this.opts.defaultTier !== undefined ? { defaultTier: this.opts.defaultTier } : {}),
      ...(this.opts.resolveTier ? { resolveTier: this.opts.resolveTier } : {}),
      sessions,
      nowIso: this.nowIsoFn(),
      ...(this.opts.maxProjects !== undefined ? { maxProjects: this.opts.maxProjects } : {}),
    });

    const candidateFolders = scanParentRootsForCandidateFolders(
      this.projectsRootDirs,
      this.nodeId,
      this.nowIsoFn(),
    );

    let pulseOk = false;
    const alertsDelivered: EdgeHubSystemAlert[] = [];
    const hostPresence = this.opts.probeHostPresence?.();
    try {
      const pulseRes = await this.fetchWithTransientRetry(`${this.hubUrl}/amb/api/steward/edge/pulse`, () => ({
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify({
          nodeId: this.nodeId,
          platform: this.opts.platform ?? process.platform,
          hostname: this.opts.hostname ?? os.hostname(),
          atIso: this.nowIsoFn(),
          ...(hostPresence ? { hostPresence } : {}),
          projects,
          candidateFolders: candidateFolders.map(({ rootPath: _omitRoot, ...safe }) => safe),
        }),
        signal: AbortSignal.timeout(20_000),
      }));
      pulseOk = pulseRes.ok;
      if (!pulseRes.ok) {
        errors.push(`PULSE_HTTP_${pulseRes.status}`);
      } else if (!hostPresence?.ownerAwayFromDesk) {
        const pulseJson = (await pulseRes.json().catch(() => null)) as { hubAlerts?: EdgeHubSystemAlert[] } | null;
        const incomingAlerts = Array.isArray(pulseJson?.hubAlerts) ? pulseJson.hubAlerts : [];
        if (incomingAlerts.length > 0) {
          const receiptsPath = path.join(this.opts.homeDir || os.homedir(), ".sugent", "edge-alert-receipts.json");
          const cooldownMs = Math.max(60_000, this.opts.alertCooldownMs ?? 12 * 3_600_000);
          const nowMs = Date.parse(this.nowIsoFn()) || Date.now();
          let receipts: Record<string, number> = {};
          try {
            if (fs.existsSync(receiptsPath)) {
              const raw = JSON.parse(fs.readFileSync(receiptsPath, "utf8")) as Record<string, number>;
              if (raw && typeof raw === "object") receipts = raw;
            }
          } catch {
            receipts = {};
          }
          let receiptsDirty = false;
          for (const alert of incomingAlerts) {
            if (!alert?.id || !alert?.title) continue;
            const prevAt = typeof receipts[alert.id] === "number" ? receipts[alert.id]! : 0;
            if (prevAt > 0 && nowMs - prevAt < cooldownMs) continue;
            receipts[alert.id] = nowMs;
            receiptsDirty = true;
            alertsDelivered.push(alert);
            if (this.opts.notifyDesktopAlert) {
              await Promise.resolve(this.opts.notifyDesktopAlert(alert)).catch(() => {});
            } else if ((this.opts.platform ?? process.platform) === "darwin" && !process.env.VITEST) {
              execFile(
                "/usr/bin/osascript",
                [
                  "-e",
                  "on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run",
                  alert.title,
                  alert.message,
                ],
                { timeout: 3_000 },
                () => {},
              );
            }
          }
          if (receiptsDirty) {
            try {
              fs.mkdirSync(path.dirname(receiptsPath), { recursive: true, mode: 0o700 });
              fs.writeFileSync(receiptsPath, `${JSON.stringify(receipts, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
              fs.chmodSync(receiptsPath, 0o600);
            } catch {
              /* ignore receipt write failure */
            }
          }
        }
      }
    } catch (e) {
      errors.push(`PULSE_ERR:${this.formatFetchError(e)}`);
    }

    let commandsExecuted = 0;
    try {
      const cmdRes = await this.fetchWithTransientRetry(
        `${this.hubUrl}/amb/api/steward/edge/commands?nodeId=${encodeURIComponent(this.nodeId)}`,
        () => ({
          method: "GET",
          headers: this.headers(false),
          signal: AbortSignal.timeout(20_000),
        }),
      );
      if (!cmdRes.ok) {
        errors.push(`PULL_HTTP_${cmdRes.status}`);
      } else {
        const payload = (await cmdRes.json()) as { commands?: EdgeQueuedCommand[] };
        const commands = Array.isArray(payload.commands) ? payload.commands : [];
        for (const cmd of commands) {
          let ackBody: EdgeAckCommandInput;
          try {
            if (cmd.action === "sync_pulse_now") {
              ackBody = {
                nodeId: this.nodeId,
                status: "completed",
                summary: `已同步 ${projects.length} 个本地项目脉冲`,
              };
            } else if (cmd.action === "read_connected_folder_file") {
              const target = candidateFolders.find((f) => f.folderId === cmd.folderId);
              const readOut = target && cmd.relativePath
                ? readConnectedFolderFileLocally(target.rootPath, cmd.relativePath)
                : { ok: false as const, errorCode: "FOLDER_NOT_FOUND", message: "未找到激活目录或文件名" };
              ackBody = {
                nodeId: this.nodeId,
                status: readOut.ok ? "completed" : "failed",
                ...(readOut.ok ? { summary: `已读取 ${readOut.relativePath}`, docPath: readOut.relativePath, docContent: readOut.content } : { summary: readOut.message }),
              };
            } else if (cmd.action === "write_connected_folder_doc") {
              const target = candidateFolders.find((f) => f.folderId === cmd.folderId);
              const snapDir = path.join(this.opts.homeDir || os.homedir(), ".sugent", "folder-snapshots");
              const writeOut = target && cmd.relativePath
                ? applyConnectedFolderDocWriteLocally({
                    folderRoot: target.rootPath,
                    folderId: target.folderId,
                    nodeId: this.nodeId,
                    displayName: target.displayName,
                    relativePath: cmd.relativePath,
                    content: cmd.docContent ?? "",
                    summary: cmd.summary,
                    snapshotDir: snapDir,
                    nowIso: this.nowIsoFn(),
                  })
                : { ok: false as const, errorCode: "FOLDER_NOT_FOUND", message: "未找到对应本地目录" };
              ackBody = {
                nodeId: this.nodeId,
                status: writeOut.ok ? "completed" : "failed",
                ...(writeOut.ok
                  ? { summary: `已更新 ${cmd.relativePath}（快照 ${writeOut.snapshot.snapshotId}）`, folderSnapshot: writeOut.snapshot }
                  : { summary: writeOut.message }),
              };
            } else if (cmd.action === "undo_connected_folder_snapshot") {
              const snapDir = path.join(this.opts.homeDir || os.homedir(), ".sugent", "folder-snapshots");
              const undoOut = cmd.snapshotId
                ? undoConnectedFolderSnapshotLocally({ snapshotDir: snapDir, snapshotId: cmd.snapshotId, allowedRoots: this.projectsRootDirs, nowIso: this.nowIsoFn() })
                : { ok: false as const, errorCode: "MISSING_SNAPSHOT_ID", message: "缺少快照 ID" };
              ackBody = {
                nodeId: this.nodeId,
                status: undoOut.ok ? "completed" : "failed",
                ...(undoOut.ok ? { summary: `已回滚 ${undoOut.snapshot.relativePath}`, folderSnapshot: undoOut.snapshot } : { summary: undoOut.message }),
              };
            } else if (cmd.action === "read_repo_doc") {
              if (this.opts.readRepoDoc) {
                const out = await this.opts.readRepoDoc(cmd);
                ackBody = {
                  nodeId: this.nodeId,
                  status: out.ok ? "completed" : "failed",
                  ...(out.summary ? { summary: out.summary } : {}),
                  ...(out.docPath ? { docPath: out.docPath } : {}),
                  ...(out.docContent ? { docContent: out.docContent } : {}),
                };
              } else {
                ackBody = { nodeId: this.nodeId, status: "failed", summary: "READ_REPO_DOC_UNAVAILABLE" };
              }
            } else if (cmd.action === "confirm_repo_status") {
              if (this.opts.confirmRepoStatus) {
                const out = await this.opts.confirmRepoStatus(cmd);
                ackBody = {
                  nodeId: this.nodeId,
                  status: out.ok ? "completed" : "failed",
                  ...(out.summary ? { summary: out.summary } : {}),
                };
              } else {
                ackBody = { nodeId: this.nodeId, status: "failed", summary: "CONFIRM_REPO_STATUS_UNAVAILABLE" };
              }
            } else if (this.opts.dispatchAntigravity) {
              const out = await this.opts.dispatchAntigravity(cmd);
              ackBody = {
                nodeId: this.nodeId,
                status: !out.ok ? "failed" : out.launchedAsync ? "accepted" : "completed",
                ...(out.summary ? { summary: out.summary } : {}),
                ...(out.conversationId ? { conversationId: out.conversationId } : {}),
              };
            } else {
              ackBody = {
                nodeId: this.nodeId,
                status: "failed",
                summary: "当前触手未挂载 Antigravity 调度器",
              };
            }
            commandsExecuted += 1;
          } catch (err) {
            ackBody = {
              nodeId: this.nodeId,
              status: "failed",
              summary: (err as Error).message.slice(0, 240),
            };
          }

          await this.fetchFn(
            `${this.hubUrl}/amb/api/steward/edge/commands/${encodeURIComponent(cmd.id)}/ack`,
            {
              method: "POST",
              headers: this.headers(true),
              body: JSON.stringify(ackBody),
              signal: AbortSignal.timeout(15_000),
            },
          ).catch((ackErr) => {
            errors.push(`ACK_ERR:${this.formatFetchError(ackErr)}`);
          });
        }
      }
    } catch (e) {
      errors.push(`PULL_ERR:${this.formatFetchError(e)}`);
    }

    const result: EdgeTentacleRunnerCycleResult = {
      pulseOk,
      projectCount: projects.length,
      commandsExecuted,
      ...(alertsDelivered.length > 0 ? { alertsDelivered } : {}),
      errors,
    };
    this.opts.onCycle?.(result);
    return result;
  }

  async runOnce() {
    return this.runCycleOnce();
  }

  start(opts?: { keepAlive?: boolean }): void {
    if (this.timer) return;
    void this.runCycleOnce().catch(() => {});
    this.timer = setInterval(() => {
      void this.runCycleOnce().catch(() => {});
    }, this.intervalMs);
    if (!opts?.keepAlive) {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
