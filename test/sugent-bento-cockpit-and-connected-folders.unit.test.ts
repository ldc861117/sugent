import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  AtlasHostStateStore,
  ConnectedFoldersManager,
  EdgeTentacleRunner,
  OwnerChannelStewardRouter,
  StereoscopicAtlas,
  UnifiedPulseScheduler,
  applyConnectedFolderDocWriteLocally,
  createRedlineAuditTracker,
  scanParentRootsForCandidateFolders,
  signOpsStewardSsoTicket,
  undoConnectedFolderSnapshotLocally,
  verifyOpsStewardSsoTicket,
} from "../src/sugent/index.js";

const HTTP_PROTO = ["http", "://"].join("");
const LOOPBACK = ["127", "0", "0", "1"].join(".");
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function createCockpitApp(opts?: {
  opsNodeToken?: string;
  edgeToken?: string;
  nodeId?: string;
  projectsDirs?: string;
}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-bento-data-"));
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-bento-home-"));
  const uiToken = "bento-ui-secret-token-0001";
  const prevProjectsDirs = process.env.SUGENT_PROJECTS_DIRS;
  if (opts?.projectsDirs !== undefined) process.env.SUGENT_PROJECTS_DIRS = opts.projectsDirs;

  const cfg = loadConfig({
    dataDir,
    env: {
      AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
      AMB_UI_PORT: "0",
      AMB_UI_TOKEN: uiToken,
      AMB_AGENT: "off",
      AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
    },
  });
  const app = new App(cfg, {
    printQrToTerminal: false,
    fileLog: false,
    stewardHomeDir: homeDir,
    opsEnv: {
      OPS_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43999`,
      OPS_NODE_TOKEN: opts?.opsNodeToken ?? "ops-shared-hmac-secret-v3",
      SUGENT_NODE_ID: opts?.nodeId ?? "gce-hub",
      SUGENT_STEWARD_HUB_NODE_ID: "gce-hub",
      ...(opts?.edgeToken ? { SUGENT_EDGE_TOKEN: opts.edgeToken } : {}),
    },
  });
  await app.start();
  cleanups.push(async () => {
    if (prevProjectsDirs === undefined) delete process.env.SUGENT_PROJECTS_DIRS;
    else process.env.SUGENT_PROJECTS_DIRS = prevProjectsDirs;
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(homeDir, { recursive: true, force: true });
  });
  return { app, dataDir, homeDir, uiToken };
}

describe("Bento Runtime Cockpit (`6+1`), Connected Folders & `/ops` SSO Bridge", () => {
  it("1. tracks UnifiedPulseScheduler countdowns and RedlineAuditTracker R4 redaction + persistence", async () => {
    const scheduler = new UnifiedPulseScheduler({
      intervalMs: 60_000,
      startupDelayMs: 25,
      nextWakeupAtMs: (now) => now + 5_000,
      runTick: async () => {},
    });
    scheduler.start();
    cleanups.push(() => scheduler.stop());
    const snapBefore = scheduler.getStatusSnapshot();
    expect(snapBefore.running).toBe(true);
    expect(snapBefore.nextWakeupReason).toBe("startup");
    expect((snapBefore.nextWakeupAtMs ?? 0) > Date.now()).toBe(true);
    scheduler.notifyWakeupChanged();
    const snapAfter = scheduler.getStatusSnapshot();
    expect(snapAfter.nextWakeupReason).toBe("wakeup");

    const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-rl-store-"));
    cleanups.push(() => fs.rmSync(dbDir, { recursive: true, force: true }));
    const atlasPath = path.join(dbDir, "atlas.db");
    const atlas1 = new StereoscopicAtlas(atlasPath);
    const store1 = new AtlasHostStateStore(atlas1, () => new Date().toISOString());
    const tracker1 = createRedlineAuditTracker(store1);
    tracker1.record({
      redlineId: "R4_SECRET_AND_BUDGET_BREAKER",
      action: "blocked",
      reason: "leaked key sk-proj-supersecret1234567890",
      surface: "weixin",
    });
    atlas1.close();

    const atlas2 = new StereoscopicAtlas(atlasPath);
    cleanups.push(() => atlas2.close());
    const store2 = new AtlasHostStateStore(atlas2, () => new Date().toISOString());
    const snap2 = createRedlineAuditTracker(store2).snapshot();
    expect(snap2.counts.R4_SECRET_AND_BUDGET_BREAKER.blocked).toBe(1);
    expect(snap2.recentEvents[0]?.reason).toContain("[REDACTED]");
    expect(snap2.recentEvents[0]?.reason).not.toContain("supersecret1234567890");

    let recorded = 0;
    const router = new OwnerChannelStewardRouter({
      steward: {
        converse: async () => ({ ok: true, reply: "ok" }),
        recordRedlineAudit: () => { recorded += 1; },
      },
    });
    const intercepted = await router.tryHandleInbound({
      channel: "weixin",
      peerId: "owner-1",
      isGroup: false,
      isOwnerPeer: true,
      text: "解锁 airtoken 密码: MyVaultSecret1234",
    });
    expect(intercepted.handled).toBe(true);
    expect(recorded).toBe(1);
  });

  it("2. enforces 60s single-use OPS SSO tickets, renders HTML Auth Gate on GET /, and keeps API routes 401 plain text", async () => {
    const sharedSecret = "ops-sso-test-secret-0123456789";
    const { app, uiToken } = await createCockpitApp({ opsNodeToken: sharedSecret });
    const web = app.web!;

    const htmlGate = await web.inject("/", {
      headers: { accept: "text/html,application/xhtml+xml", "x-amb-token": "" },
    });
    expect(htmlGate.status).toBe(401);
    expect(htmlGate.headers?.["content-type"]).toContain("text/html");
    expect(htmlGate.text).toContain("Sugent 全景运行驾驶舱");
    expect(htmlGate.text).toContain("/api/ops/steward-sso");

    const apiDenied = await web.inject("/amb/api/status", { headers: { "x-amb-token": "" } });
    expect(apiDenied.status).toBe(401);
    expect(apiDenied.headers?.["content-type"]).toContain("text/plain");

    const ticket = signOpsStewardSsoTicket({ secret: sharedSecret, email: "ldc.acm@gmail.com" });
    const ssoRes = await web.inject(`/?ops_ticket=${encodeURIComponent(ticket)}`, {
      headers: { accept: "text/html", "x-amb-token": "", "x-forwarded-proto": "https" },
    });
    expect(ssoRes.status).toBe(302);
    expect(ssoRes.headers?.["set-cookie"]).toContain(`amb_token=${uiToken}`);
    expect(ssoRes.headers?.["set-cookie"]).toContain("HttpOnly");
    expect(ssoRes.headers?.["set-cookie"]).toContain("Secure");
    expect(ssoRes.headers?.location).toBe("/");

    const replayRes = await web.inject(`/?ops_ticket=${encodeURIComponent(ticket)}`, {
      headers: { accept: "text/html", "x-amb-token": "" },
    });
    expect(replayRes.status).toBe(401);
    expect(verifyOpsStewardSsoTicket({ ticket: "bad.ticket.here.now", secret: sharedSecret }).ok).toBe(false);
  });

  it("3. enforces Connected Folders parent-root sandbox, Git code delegation, and byte-exact 1-click snapshot Undo", async () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-cf-sandbox-"));
    cleanups.push(() => fs.rmSync(tmpBase, { recursive: true, force: true }));
    const allowedParent = path.join(tmpBase, "Projects");
    const desktopDir = path.join(tmpBase, "Desktop");
    const repoDir = path.join(allowedParent, "demo-app");
    const snapDir = path.join(tmpBase, "snapshots");
    fs.mkdirSync(path.join(repoDir, ".git"), { recursive: true });
    fs.mkdirSync(desktopDir, { recursive: true });

    const originalMd = "# Notes\nInitial line\n";
    fs.writeFileSync(path.join(repoDir, "NOTES.md"), originalMd, "utf8");
    fs.writeFileSync(path.join(repoDir, ".env"), "SECRET=1\n", "utf8");
    fs.writeFileSync(path.join(repoDir, "index.ts"), "export const x = 1;\n", "utf8");

    const scanned = scanParentRootsForCandidateFolders([allowedParent, desktopDir], "local-mac");
    expect(scanned.some((f) => f.displayName === "demo-app" && f.isGitRepo)).toBe(true);
    expect(scanned.some((f) => f.rootPath.includes("Desktop"))).toBe(false);

    const blockedEnv = applyConnectedFolderDocWriteLocally({
      folderRoot: repoDir,
      folderId: "demo-id",
      nodeId: "local-mac",
      displayName: "demo-app",
      relativePath: ".env",
      content: "HACK=1",
      snapshotDir: snapDir,
    });
    expect(blockedEnv.ok).toBe(false);

    const blockedCode = applyConnectedFolderDocWriteLocally({
      folderRoot: repoDir,
      folderId: "demo-id",
      nodeId: "local-mac",
      displayName: "demo-app",
      relativePath: "index.ts",
      content: "export const x = 2;",
      snapshotDir: snapDir,
    });
    expect(blockedCode.ok).toBe(false);
    if (!blockedCode.ok) expect(blockedCode.policy).toBe("delegate_antigravity");

    const wrote = applyConnectedFolderDocWriteLocally({
      folderRoot: repoDir,
      folderId: "demo-id",
      nodeId: "local-mac",
      displayName: "demo-app",
      relativePath: "NOTES.md",
      content: "# Notes\nUpdated remotely\n",
      summary: "Update project notes",
      snapshotDir: snapDir,
    });
    expect(wrote.ok).toBe(true);
    if (!wrote.ok) throw new Error("expected ok write");
    expect(fs.readFileSync(path.join(repoDir, "NOTES.md"), "utf8")).toBe("# Notes\nUpdated remotely\n");

    const undone = undoConnectedFolderSnapshotLocally({
      snapshotDir: snapDir,
      snapshotId: wrote.snapshot.snapshotId,
      allowedRoots: [allowedParent],
    });
    expect(undone.ok).toBe(true);
    expect(fs.readFileSync(path.join(repoDir, "NOTES.md"), "utf8")).toBe(originalMd);
  });

  it("4. queues offline Mac folder writes into pendingWakeWrites and executes via EdgeTentacleRunner on wake", async () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-cf-edge-"));
    cleanups.push(() => fs.rmSync(tmpBase, { recursive: true, force: true }));
    const remoteProjectsRoot = path.join(tmpBase, "MacProjects");
    const macHomeDir = path.join(tmpBase, "MacHome");
    const docFolder = path.join(remoteProjectsRoot, "client-briefs");
    fs.mkdirSync(docFolder, { recursive: true });
    fs.writeFileSync(path.join(docFolder, "brief.md"), "# Initial Brief\n", "utf8");

    const { app } = await createCockpitApp({ edgeToken: "edge-secret-token-v3", projectsDirs: path.join(tmpBase, "EmptyHubProjects") });
    const runner = new EdgeTentacleRunner({
      hubUrl: app.web!.url.replace(/\/$/, ""),
      edgeToken: "edge-secret-token-v3",
      nodeId: "local-mac",
      projectsRootDirs: [remoteProjectsRoot],
      homeDir: macHomeDir,
    });
    const cycle1 = await runner.runCycleOnce();
    expect(cycle1.pulseOk).toBe(true);

    const foldersBefore = app.stewardService.getConnectedFoldersSnapshot();
    const targetFolder = foldersBefore.candidates.find((c) => c.displayName === "client-briefs");
    expect(targetFolder).toBeDefined();
    app.stewardService.toggleConnectedFolder(targetFolder!.folderId, true);

    const writeRes = await app.stewardService.writeConnectedFolderDoc({
      folderId: targetFolder!.folderId,
      relativePath: "brief.md",
      content: "# Updated On Wake\n",
      summary: "Update brief while lid closed",
    });
    expect(writeRes.ok).toBe(true);
    expect(writeRes.queuedForEdge).toBe(true);

    const cycle2 = await runner.runCycleOnce();
    expect(cycle2.commandsExecuted).toBeGreaterThanOrEqual(1);
    expect(fs.readFileSync(path.join(docFolder, "brief.md"), "utf8")).toBe("# Updated On Wake\n");
    const foldersAfter = app.stewardService.getConnectedFoldersSnapshot();
    expect(foldersAfter.recentSnapshots.some((s) => s.relativePath === "brief.md")).toBe(true);
  });

  it("5. serves GET /steward/runtime-board, connected-folders APIs (toggle/preview/undo), and zero UI i18n issues", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-cf-web-"));
    cleanups.push(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    const projectsParent = path.join(tmpRoot, "Projects");
    const workDir = path.join(projectsParent, "my-notes");
    fs.mkdirSync(workDir, { recursive: true });
    fs.writeFileSync(path.join(workDir, "plan.md"), "# Plan\nv1\n", "utf8");

    const { app } = await createCockpitApp({ projectsDirs: projectsParent });
    const web = app.web!;
    const jsonHdr = { "content-type": "application/json" };

    const boardRes = await web.inject("/amb/api/steward/runtime-board?domain=owner_private");
    expect(boardRes.status).toBe(200);
    const board = JSON.parse(boardRes.text) as Record<string, any>;
    expect(board.ok).toBe(true);
    expect(board.liveness.nodeId).toBe("gce-hub");
    expect(board.liveActions.pulseScheduler).toBeDefined();
    expect(board.safety.redlines.status).toBe("GREEN");
    expect(board.connectedFolders.candidates.some((c: any) => c.displayName === "my-notes")).toBe(true);

    const folder = board.connectedFolders.candidates.find((c: any) => c.displayName === "my-notes");
    const toggleRes = await web.inject("/amb/api/steward/connected-folders/toggle", {
      method: "POST",
      headers: jsonHdr,
      body: JSON.stringify({ folderId: folder.folderId, active: true }),
    });
    expect(toggleRes.status).toBe(200);

    const previewRes = await web.inject("/amb/api/steward/connected-folders/preview", {
      method: "POST",
      headers: jsonHdr,
      body: JSON.stringify({ folderId: folder.folderId, relativePath: "plan.md" }),
    });
    expect(previewRes.status).toBe(200);
    expect(JSON.parse(previewRes.text).content).toBe("# Plan\nv1\n");

    const writeOut = await app.stewardService.writeConnectedFolderDoc({
      folderId: folder.folderId,
      relativePath: "plan.md",
      content: "# Plan\nv2\n",
      summary: "Bump plan v2",
    });
    expect(writeOut.ok).toBe(true);
    expect(fs.readFileSync(path.join(workDir, "plan.md"), "utf8")).toBe("# Plan\nv2\n");

    const snapId = (writeOut.snapshot as any).snapshotId;
    const undoRes = await web.inject("/amb/api/steward/connected-folders/undo", {
      method: "POST",
      headers: jsonHdr,
      body: JSON.stringify({ snapshotId: snapId }),
    });
    expect(undoRes.status).toBe(200);
    expect(fs.readFileSync(path.join(workDir, "plan.md"), "utf8")).toBe("# Plan\nv1\n");

    // @ts-expect-error untyped ESM script
    const { checkDicts, cjkLines, loadDicts, missingKeys } = await import("../scripts/i18n-check.mjs");
    const dicts = await loadDicts();
    expect(cjkLines("ui/components/jarvis-workbench.js")).toEqual([]);
    expect(missingKeys(dicts, ["ui/components/jarvis-workbench.js"])).toEqual([]);
    expect(checkDicts(dicts)).toEqual([]);
  });
});
