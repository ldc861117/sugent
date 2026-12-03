import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AntigravityDispatcher,
  ensureGitExcludeEntry,
  ensureVibeWorkerSkill,
  GitWorktreeManager,
  RepoBindingRegistry,
} from "../src/sugent/index.js";

describe("RepoBindingRegistry & GitWorktreeManager", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  const makeTmp = (prefix: string) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    dirs.push(d);
    return d;
  };

  it("passes workspace cwd to AgentApiRunner.newConversation", async () => {
    const tmpRepo = makeTmp("sugent-cwd-");
    let seenCwd: string | undefined;
    const dispatcher = new AntigravityDispatcher({
      runner: {
        async getConversationMetadata() { return { exists: false }; },
        async sendMessage() { return { ok: true, exitCode: 0 }; },
        async newConversation(params) { seenCwd = params.cwd; return { conversationId: "11111111-1111-1111-1111-111111111111", exitCode: 0 }; },
      },
    });
    const out = await dispatcher.startNewSession({ prompt: "hello", workspacePath: tmpRepo });
    expect(out.ok).toBe(true);
    expect(seenCwd).toBe(fs.realpathSync(tmpRepo).replace(/^\/private(?=\/var\/)/, "") ? path.resolve(tmpRepo) : path.resolve(tmpRepo));
  });

  it("binds local & self repos, creates isolated git worktrees, and excludes handoff/skill files cleanly", async () => {
    const dataDir = makeTmp("sugent-bind-data-");
    const repoDir = makeTmp("sugent-tmp-git-");
    execFileSync("git", ["init", "-b", "main"], { cwd: repoDir });
    execFileSync("git", ["config", "user.email", "test@sugent.local"], { cwd: repoDir });
    execFileSync("git", ["config", "user.name", "Sugent Test"], { cwd: repoDir });
    fs.writeFileSync(path.join(repoDir, "README.md"), "# Demo\n");
    execFileSync("git", ["add", "README.md"], { cwd: repoDir });
    execFileSync("git", ["commit", "-m", "init"], { cwd: repoDir });

    const reg = new RepoBindingRegistry({ dataDir });
    const selfBinding = reg.bindSugentSelfRepo({ repoRoot: process.cwd() });
    expect(selfBinding.isSelfRepo).toBe(true);
    const bizBinding = reg.upsertBinding({ alias: "计费后端", keywords: ["billing", "报价"], repoRoot: repoDir, restartMode: "process_reload" });
    expect(reg.getBinding("报价")?.bindingId).toBe(bizBinding.bindingId);

    const wtMgr = new GitWorktreeManager();
    const prep = await wtMgr.prepareWorktree({ binding: bizBinding, taskId: "task-wt-1" });
    expect(prep.isolatedWorktree).toBe(true);
    expect(fs.statSync(path.join(prep.worktreePath, ".git")).isFile()).toBe(true);
    const ex = ensureGitExcludeEntry(prep.worktreePath, ".sugent-handoff/");
    expect(ex.excludeFile).toBeTruthy();
    ensureVibeWorkerSkill(prep.worktreePath);
    fs.mkdirSync(path.join(prep.worktreePath, ".sugent-handoff", "inbox", "r1"), { recursive: true });
    fs.writeFileSync(path.join(prep.worktreePath, ".sugent-handoff", "inbox", "r1", "SPEC.md"), "hi");
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: prep.worktreePath, encoding: "utf8" }).trim();
    expect(dirty).toBe("");
    expect(await wtMgr.cleanupWorktree({ repoRoot: repoDir, worktreePath: prep.worktreePath })).toBe(true);
  });
});
