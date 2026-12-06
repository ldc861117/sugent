import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalizeProjectKey } from "../antigravity-bridge.js";
import { readSanitizedGovernanceDocFromRepo, redactLocalPaths } from "../edge-tentacle-hub.js";
import type {
  OpsCommitmentStatusUpdate,
  OpsHumanCommitmentSyncItem,
  OpsInboxItem,
  OpsProjectPulseInput,
  OpsPublicConciergeDecision,
  OpsPublicConciergeItem,
  OpsRemoteCommand,
  OpsStewardPendingSnapshot,
  OpsStewardProjectItem,
} from "../ops-bridge-client.js";
import { isCommitmentWakeupDue, ownerWallClock, resolveFlexibleDueAtIso } from "../owner-timezone.js";
import type { MicroSheetActedEvent, MicroSheetService, MintedMicroSheet } from "../micro-sheet-service.js";
import type { OpenLoopSupervisor, PrepareDraftFn, SupervisorTickResult } from "../open-loop-supervisor.js";
import type { DuoProtectedWindowAnchor } from "../proactive-cadence.js";
import { sanitizeStewardVoice } from "../reflex-cortex.js";
import type { CallerAccessDomain, CommitmentItem, ContextPartition } from "../stewardship-ledger.js";
import { discoverConfigProjectRoots, discoverRegisteredProjectKeys, type StewardHostCoreContext } from "./types.js";

export interface OpsOpenLoopDeps {
  openLoopSupervisor?: OpenLoopSupervisor;
  microSheets?: MicroSheetService;
  resolvePublicBaseUrl?: () => string | undefined;
  getOwnerDuoAnchors?: () => readonly DuoProtectedWindowAnchor[];
  prepareDraft?: PrepareDraftFn;
}

export interface OpenLoopDeliveryItem {
  loopId: string;
  voiceText: string;
  sheetId: string;
  sheetUrl?: string;
  offlineTicketText: string;
}

export class StewardOpsAndCommitmentsDomain {
  constructor(
    private readonly ctx: StewardHostCoreContext,
    private readonly s1Deps?: OpsOpenLoopDeps,
  ) {}

  async handleMicroSheetActed(evt: MicroSheetActedEvent): Promise<{ ok: boolean; error?: string }> {
    let handledSomething = false;
    const nowIso = new Date(evt.atMs).toISOString();
    if (evt.sheet.linkedLoopId) {
      const supervisor = this.s1Deps?.openLoopSupervisor;
      const applied = supervisor?.applySheetAction(evt.sheet.linkedLoopId, evt.optionId, evt.atMs, evt.freeText);
      if (applied?.handled) {
        handledSomething = true;
        if (applied.outcome === "icebox" && applied.record?.targetRefId) {
          const hasCmt = this.ctx.ledger.snapshotForCaller("owner_private").commitments.some((c) => c.id === applied.record!.targetRefId);
          if (hasCmt) {
            try { this.ctx.ledger.updateCommitmentStatus(applied.record.targetRefId, "snoozed", nowIso); } catch { /* ignore */ }
          }
        }
        this.ctx.opts.onWakeupScheduleChanged?.();
      } else if (applied?.record) {
        return { ok: false, error: `UNHANDLED_LOOP_OPTION:${evt.optionId}` };
      } else {
        const cmt = this.ctx.ledger.snapshotForCaller("owner_private").commitments.find((c) => c.id === evt.sheet.linkedLoopId || `loop:${c.id}` === evt.sheet.linkedLoopId);
        if (cmt) {
          const nextSt =
            evt.optionId === "approve_send_or_close" || evt.optionId === "confirm_primary"
              ? "closed"
              : evt.optionId === "defer_polite_notice" || evt.optionId === "defer_or_adjust" || evt.optionId === "snooze_topic" || evt.optionId === "move_to_icebox"
                ? "snoozed"
                : evt.optionId === "keep_active"
                  ? "open"
                  : undefined;
          if (!nextSt) return { ok: false, error: `UNHANDLED_COMMITMENT_OPTION:${evt.optionId}` };
          this.ctx.ledger.updateCommitmentStatus(cmt.id, nextSt, nowIso);
          this.ctx.opts.onWakeupScheduleChanged?.();
          handledSomething = true;
        }
      }
    }
    const hub = this.ctx.getDecisionHub();
    if (evt.sheet.linkedDecisionId && hub) {
      const res = await hub.act(evt.sheet.linkedDecisionId, {
        actionId: evt.optionId,
        ...(evt.freeText ? { text: evt.freeText } : {}),
        by: evt.actorLabel,
      });
      if (!res.ok) return { ok: false, error: res.error || "DECISION_ACT_FAILED" };
      handledSomething = true;
    }
    if (evt.sheet.linkedDecisionId && !hub && !handledSomething) {
      return { ok: false, error: "DECISION_HUB_UNAVAILABLE" };
    }
    return { ok: true };
  }

  setRemoteOpsSnapshot(snapshot: OpsStewardPendingSnapshot | undefined): void {
    this.ctx.setRemoteOpsSnapshotRaw(snapshot);
    if (snapshot) {
      try {
        this.ctx.hostStore.saveRemoteOpsSnapshot(snapshot);
      } catch {
        // ignore best-effort persistence error
      }
    }
    const staged = this.ctx.getStagedOpsInbox();
    staged.clear();
    if (snapshot?.pendingInbox) {
      for (const item of snapshot.pendingInbox) {
        if (item?.id) staged.set(item.id, item);
      }
    }
    if (snapshot?.humanCommitments?.length) {
      this.syncOpsHumanCommitments(snapshot.humanCommitments);
    }
  }

  getRemoteOpsSnapshot(): OpsStewardPendingSnapshot | undefined {
    return this.getMergedOpsFleetSnapshot();
  }

  getMergedOpsFleetSnapshot(): OpsStewardPendingSnapshot | undefined {
    const edgeSnap = this.ctx.edgeHub.toOpsStewardSnapshot();
    const hasEdge = edgeSnap.projects.length > 0 || this.ctx.edgeHub.listNodes().length > 0;
    const remote = this.ctx.getRemoteOpsSnapshot();
    if (!hasEdge && !remote) return undefined;
    if (!remote) {
      return { ...edgeSnap, pendingInbox: Array.from(this.ctx.getStagedOpsInbox().values()) };
    }
    if (!hasEdge) return remote;

    const laneRank: Record<string, number> = {
      blocked: 1,
      active_executing: 2,
      pending_review: 3,
      monitoring: 4,
      planned_ready: 5,
      idle_untracked: 6,
    };
    const stageRank: Record<string, number> = { focus: 1, autopilot: 2, incubating: 3, archived: 4 };
    const byKey = new Map<string, OpsStewardPendingSnapshot["projects"][number]>();
    const onlineNodes = new Set(this.ctx.edgeHub.listNodes().filter((n) => n.online).map((n) => n.nodeId));
    const cardTs = (it: OpsStewardProjectItem | undefined): number =>
      Date.parse(it?.statusCard?.updatedAt ?? it?.lastActiveAt ?? it?.updatedAtIso ?? "") || 0;
    for (const p of remote.projects) {
      if (p?.projectKey) byKey.set(p.projectKey, p);
    }
    for (const ep of edgeSnap.projects) {
      if (!ep?.projectKey) continue;
      const prev = byKey.get(ep.projectKey);
      if (!prev) {
        byKey.set(ep.projectKey, ep);
        continue;
      }
      const combinedNodes = Array.from(
        new Set([...(prev.nodes ?? (prev.nodeId ? [prev.nodeId] : [])), ...(ep.nodes ?? (ep.nodeId ? [ep.nodeId] : []))]),
      );
      const keepUserDomain = prev.domainSource === "user_override" && Boolean(prev.domain);
      const keepUserStage = prev.stageSource === "user_override" && Boolean(prev.stage);
      const keepUserBoard = prev.boardStatusSource === "user_override" && Boolean(prev.boardStatus);
      const epNodeOnline = ep.nodeId ? onlineNodes.has(ep.nodeId) : false;
      const isRunning = (epNodeOnline && ep.status === "running") || prev.status === "running";
      const epMs = cardTs(ep);
      const prevMs = cardTs(prev);
      const preferPrevCard = prevMs > epMs && Boolean(prev.statusCard);
      const chosenCard = preferPrevCard
        ? (prev.statusCard ?? ep.statusCard)
        : (prevMs === epMs && prev.statusCard?.reviewState === "confirmed" && ep.statusCard
            ? { ...ep.statusCard, reviewState: "confirmed" }
            : (ep.statusCard ?? prev.statusCard));
      const baseRm = preferPrevCard ? (prev.roadmapSummary ?? ep.roadmapSummary) : (ep.roadmapSummary ?? prev.roadmapSummary);
      const mergedNodes = baseRm?.nodes?.length ? baseRm.nodes : (ep.roadmapSummary?.nodes ?? prev.roadmapSummary?.nodes);
      const mergedRoadmap = baseRm ? { ...baseRm, ...(mergedNodes?.length ? { nodes: mergedNodes } : {}) } : undefined;
      const mergedPlans = ep.recentPlans?.length ? ep.recentPlans : prev.recentPlans;
      const mergedRecentSessions = ep.recentSessions?.length ? ep.recentSessions : prev.recentSessions;
      const mergedGitSync = epNodeOnline ? (ep.gitSync ?? prev.gitSync) : (prev.gitSync ?? ep.gitSync);
      const mergedTasks = ep.tasksSummary ?? prev.tasksSummary;
      byKey.set(ep.projectKey, {
        ...prev,
        ...ep,
        nodes: combinedNodes,
        status: isRunning ? "running" : "idle",
        ...(keepUserDomain ? { domain: prev.domain, domainSource: "user_override" } : {}),
        ...(keepUserStage ? { stage: prev.stage, stageSource: "user_override" } : {}),
        ...(keepUserBoard
          ? { boardStatus: prev.boardStatus, boardStatusReason: prev.boardStatusReason, boardStatusSource: "user_override" }
          : isRunning && ep.boardStatus !== "blocked" && prev.boardStatus !== "blocked"
            ? { boardStatus: "active_executing", boardStatusReason: "当前存在活跃运行中的会话" }
            : preferPrevCard && prev.boardStatus
              ? { boardStatus: prev.boardStatus, ...(prev.boardStatusReason ? { boardStatusReason: prev.boardStatusReason } : {}) }
              : {}),
        statusCard: chosenCard,
        ...(mergedRoadmap ? { roadmapSummary: mergedRoadmap } : {}),
        ...(mergedPlans?.length ? { recentPlans: mergedPlans } : {}),
        ...(mergedRecentSessions?.length ? { recentSessions: mergedRecentSessions } : {}),
        ...(mergedGitSync ? { gitSync: mergedGitSync } : {}),
        ...(mergedTasks ? { tasksSummary: mergedTasks } : {}),
        executiveSummary: preferPrevCard ? (prev.executiveSummary ?? ep.executiveSummary) : (ep.executiveSummary ?? prev.executiveSummary),
      });
    }
    const mergedProjects = Array.from(byKey.values()).sort((a, b) => {
      const runDiff = Number(b.status === "running") - Number(a.status === "running");
      if (runDiff !== 0) return runDiff;
      const lDiff = (laneRank[a.boardStatus ?? "idle_untracked"] ?? 6) - (laneRank[b.boardStatus ?? "idle_untracked"] ?? 6);
      if (lDiff !== 0) return lDiff;
      const sDiff = (stageRank[a.stage ?? "incubating"] ?? 3) - (stageRank[b.stage ?? "incubating"] ?? 3);
      if (sDiff !== 0) return sDiff;
      const msA = Date.parse(a.lastActiveAt ?? a.updatedAtIso ?? "") || 0;
      const msB = Date.parse(b.lastActiveAt ?? b.updatedAtIso ?? "") || 0;
      return msB - msA;
    });
    return {
      fetchedAtIso: edgeSnap.fetchedAtIso ?? remote.fetchedAtIso,
      projects: mergedProjects,
      pendingInbox: remote.pendingInbox.length > 0 ? remote.pendingInbox : Array.from(this.ctx.getStagedOpsInbox().values()),
      ...(remote.publicConciergeQueue ? { publicConciergeQueue: remote.publicConciergeQueue } : {}),
      ...(remote.weeklyFocus ? { weeklyFocus: remote.weeklyFocus } : {}),
      ...(edgeSnap.stageGoals ?? remote.stageGoals ? { stageGoals: edgeSnap.stageGoals ?? remote.stageGoals } : {}),
    };
  }

  peekPendingConfirmedStatusProjects(): string[] {
    return Array.from(this.ctx.getPendingConfirmedStatusProjects());
  }

  ackConfirmedStatusProjects(projectKeys: readonly string[]): void {
    const pending = this.ctx.getPendingConfirmedStatusProjects();
    for (const k of projectKeys) pending.delete(k);
  }

  async refreshRemoteOpsSnapshot(): Promise<{ ok: boolean; configured: boolean; snapshot?: OpsStewardPendingSnapshot; reason?: string }> {
    const bridge = this.ctx.opts.opsBridge;
    if (!bridge || !bridge.isConfigured()) {
      const merged = this.getMergedOpsFleetSnapshot();
      if (merged) return { ok: true, configured: true, snapshot: merged };
      return { ok: false, configured: this.ctx.edgeHub.hasConfiguredTokens(), snapshot: undefined, reason: "OPS_BRIDGE_UNCONFIGURED" };
    }
    const res = await bridge.fetchFleetSnapshot();
    if (res.ok && res.snapshot) {
      this.setRemoteOpsSnapshot(res.snapshot);
      await this.ctx.thinkTank.flushStagedToOps().catch(() => undefined);
      return { ok: true, configured: true, snapshot: this.getMergedOpsFleetSnapshot() ?? res.snapshot };
    }
    const fallback = this.getMergedOpsFleetSnapshot();
    return { ok: Boolean(fallback), configured: true, snapshot: fallback, ...(res.reason ? { reason: res.reason } : {}) };
  }

  stageOpsInboxProposal(item: OpsInboxItem): void {
    if (!item?.id) return;
    this.ctx.getStagedOpsInbox().set(item.id, item);
  }

  async proposeOpsInbox(input: {
    title: string;
    summary?: string;
    targetNodeId?: string;
    commandAction?: string;
    projectKey?: string;
    requiresDashboardConfirm?: boolean;
    weeklyFocus?: string[];
  }): Promise<Record<string, unknown>> {
    const id = `inb-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
    const highRiskText = `${input.title} ${input.summary ?? ""}`;
    const highRisk = Boolean(
      input.requiresDashboardConfirm || /(资金|转账|付款|打款|合同|签约|协议|对外发言|公开发布|群发)/.test(highRiskText),
    );
    const item: OpsInboxItem = {
      id,
      title: input.title,
      ...(input.summary ? { summary: input.summary } : {}),
      targetNodeId: input.targetNodeId || "local-mac",
      commandAction: input.commandAction || "sync_weekly_plan",
      ...(input.projectKey ? { projectKey: input.projectKey } : {}),
      requiresDashboardConfirm: highRisk,
      createdAtIso: this.ctx.nowIsoFn(),
    };
    this.stageOpsInboxProposal(item);
    const remote = this.ctx.getRemoteOpsSnapshot();
    if (remote) {
      this.ctx.setRemoteOpsSnapshotRaw({
        ...remote,
        pendingInbox: [item, ...remote.pendingInbox],
        ...(input.weeklyFocus?.length ? { weeklyFocus: input.weeklyFocus } : {}),
      });
    }
    if (this.ctx.opts.opsBridge?.isConfigured() && this.ctx.opts.opsBridge.isStewardHub()) {
      const syncRes = await this.ctx.opts.opsBridge.stewardSync({
        inboxItems: [item],
        ...(input.weeklyFocus?.length ? { weeklyFocus: input.weeklyFocus } : {}),
      });
      if (!syncRes.ok) {
        return {
          ok: false,
          inboxId: id,
          errorCode: syncRes.reason ?? "OPS_SYNC_FAILED",
          message: `草案已暂存本机，但同步 /ops 失败（${syncRes.reason ?? "network_error"}）。`,
        };
      }
    }
    return {
      ok: true,
      inboxId: id,
      item,
      confirmInstruction: highRisk
        ? `该事项涉及资金/合同/对外发言高风险边界，请前往 /ops 看板二次确认（编号 ${id}）。`
        : `回复「同意」或「/ok ${id}」即可签批并下发至 ${item.targetNodeId}。`,
    };
  }

  collectLocalOpsProjectPulses(): OpsProjectPulseInput[] {
    const nowIso = this.ctx.nowIsoFn();
    const { scan } = this.ctx.scanAntigravity();
    const sortedSessions = [...scan.sessions].sort(
      (a, b) =>
        ((b.isRunning ? 1 : 0) - (a.isRunning ? 1 : 0)) ||
        ((b.effectiveLastModifiedMs ?? b.lastModifiedMs ?? 0) - (a.effectiveLastModifiedMs ?? a.lastModifiedMs ?? 0)),
    );
    return this.ctx.buildProjectViews(sortedSessions).map((p) => ({
      projectKey: p.projectKey,
      displayName: p.displayName,
      aliases: p.aliases,
      tier: p.policy.tier,
      status: p.runningSessionCount > 0 ? "running" : "idle",
      summary: p.title,
      updatedAtIso: nowIso,
      sessionCount: p.sessionCount,
      runningSessionCount: p.runningSessionCount,
      subagentCount: p.subagentCount,
      ...(p.workspaceRoot ? { workspaceRoot: p.workspaceRoot } : {}),
      runningSessions: p.runningSessions,
    }));
  }

  async approveOpsInbox(approvalId?: string): Promise<{ ok: boolean; handled: boolean; reply?: string }> {
    const staged = this.ctx.getStagedOpsInbox();
    const candidates = Array.from(staged.values());
    const trimmedId = String(approvalId ?? "").trim();
    let target: OpsInboxItem | undefined;
    if (trimmedId) {
      target = staged.get(trimmedId) ?? candidates.find((c) => c.id === trimmedId);
      if (!target) {
        return { ok: false, handled: true, reply: `未找到待签批事项「${trimmedId}」，可能已完成或已过期。` };
      }
    } else {
      if (candidates.length === 0) return { ok: false, handled: false };
      if (candidates.length > 1) {
        const list = candidates.slice(0, 5).map((c) => `${c.id}（${c.title}）`).join("、");
        return {
          ok: false,
          handled: true,
          reply: `当前有 ${candidates.length} 条待签批派单，请附带编号确认（例如 /ok ${candidates[0]!.id}）：${list}`,
        };
      }
      target = candidates[0];
    }
    if (!target) return { ok: false, handled: false };
    if (target.requiresDashboardConfirm) {
      return {
        ok: false,
        handled: true,
        reply: `事项「${target.title}」（${target.id}）涉及高危变更，需前往 /ops 面板完成二次确认。`,
      };
    }
    const cmd: OpsRemoteCommand = {
      id: `cmd-${target.id}-${Date.now().toString(36)}`,
      targetNodeId: target.targetNodeId || "local-mac",
      action: target.commandAction || "execute_approved_inbox",
      title: target.title,
      ...(target.summary ? { summary: target.summary } : {}),
      ...(target.projectKey ? { projectKey: target.projectKey } : {}),
      createdAtIso: this.ctx.nowIsoFn(),
    };

    this.ctx.edgeHub.enqueueCommand({
      targetNodeId: cmd.targetNodeId,
      action: "execute_approved_inbox",
      title: target.title,
      ...(target.summary ? { prompt: target.summary, summary: target.summary } : {}),
      ...(target.projectKey ? { projectKey: target.projectKey } : {}),
      createdAtIso: cmd.createdAtIso,
    });
    if (this.ctx.opts.opsBridge?.isConfigured() && this.ctx.opts.opsBridge.isStewardHub()) {
      const syncRes = await this.ctx.opts.opsBridge.stewardSync({
        approvedInboxIds: [target.id],
        commands: [cmd],
      });
      if (!syncRes.ok) {
        return {
          ok: false,
          handled: true,
          reply: `签批「${target.title}」（${target.id}）同步 /ops 失败（${syncRes.reason ?? "network_error"}），请稍后重试。`,
        };
      }
    }
    staged.delete(target.id);
    const curRemote = this.ctx.getRemoteOpsSnapshot();
    if (curRemote) {
      const nextRemote = {
        ...curRemote,
        pendingInbox: curRemote.pendingInbox.filter((i) => i.id !== target.id),
      };
      this.ctx.setRemoteOpsSnapshotRaw(nextRemote);
      try {
        this.ctx.hostStore.saveRemoteOpsSnapshot(nextRemote);
      } catch {
        // ignore best-effort persistence error
      }
    }
    return {
      ok: true,
      handled: true,
      reply: `已签批「${target.title}」（${target.id}），指令已写入队列并下发至节点 ${cmd.targetNodeId}。`,
    };
  }

  getPublicConciergeQueue(): OpsPublicConciergeItem[] {
    return [...(this.ctx.getRemoteOpsSnapshot()?.publicConciergeQueue ?? [])];
  }

  matchFleetProject(
    projects: readonly OpsStewardProjectItem[],
    projectQuery: string,
  ): OpsStewardProjectItem | undefined {
    const q = String(projectQuery ?? "").trim().toLowerCase();
    if (!q) return undefined;
    const aliases = this.ctx.domainPacks.resolveProjectAliases(q);
    return projects.find((pr) => {
      const short = pr.projectKey.split(/[/:]/).pop()?.toLowerCase() ?? "";
      const hay = `${pr.displayName ?? ""} ${short} ${pr.projectKey}`.toLowerCase();
      return aliases.some((a) => hay === a || short === a || hay.includes(a) || (short && a.includes(short)));
    });
  }

  unsnoozeDueCommitments(input: { nowIso?: string; localDateKey?: string } = {}): CommitmentItem[] {
    const nowIso = input.nowIso ?? this.ctx.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const targetDateKey = input.localDateKey?.trim() || this.ctx.localDateKeyFromIso(nowIso);
    const wakeups: CommitmentItem[] = [];
    for (const c of this.ctx.ledger.snapshotForCaller("owner_private").commitments) {
      if (c.status !== "snoozed" || !c.dueAt) continue;
      if (isCommitmentWakeupDue(c.dueAt, nowMs, targetDateKey).due) {
        wakeups.push(this.ctx.ledger.updateCommitmentStatus(c.id, "open", nowIso));
      }
    }
    return wakeups;
  }

  async replyPublicConcierge(decision: OpsPublicConciergeDecision): Promise<{
    ok: boolean;
    synced: boolean;
    sessionId: string;
    action: OpsPublicConciergeDecision["action"];
    message: string;
  }> {
    const sessionId = String(decision.sessionId ?? "").trim();
    if (!sessionId) {
      return { ok: false, synced: false, sessionId: "", action: decision.action, message: "缺少访客会话编号 sessionId。" };
    }
    if (this.ctx.opts.opsBridge?.isConfigured() && this.ctx.opts.opsBridge.isStewardHub()) {
      const syncRes = await this.ctx.opts.opsBridge.stewardSync({
        conciergeDecisions: [decision],
      });
      if (!syncRes.ok) {
        return {
          ok: false,
          synced: false,
          sessionId,
          action: decision.action,
          message: `同步官网公域接待回复失败（${syncRes.reason ?? "network_error"}），请稍后重试。`,
        };
      }
    }
    const curRemote = this.ctx.getRemoteOpsSnapshot();
    if (curRemote?.publicConciergeQueue) {
      const nextRemote = {
        ...curRemote,
        publicConciergeQueue: curRemote.publicConciergeQueue.filter(
          (it) => it.sessionId !== sessionId && it.id !== sessionId,
        ),
      };
      this.ctx.setRemoteOpsSnapshotRaw(nextRemote);
      try {
        this.ctx.hostStore.saveRemoteOpsSnapshot(nextRemote);
      } catch {
        // ignore best-effort persistence error
      }
    }
    return {
      ok: true,
      synced: Boolean(this.ctx.opts.opsBridge?.isConfigured() && this.ctx.opts.opsBridge.isStewardHub()),
      sessionId,
      action: decision.action,
      message:
        decision.action === "approve_reply"
          ? `已将您的回复同步至官网数字分身访客会话（${sessionId}）。`
          : `已对官网访客会话（${sessionId}）执行 ${decision.action}。`,
    };
  }

  private resolveLocalRepoRootForProject(proj: OpsStewardProjectItem | undefined, projectQuery: string): string | undefined {
    const slugs = new Set<string>();
    const rawSlug = proj?.projectKey.split(/[/:]/).pop();
    if (rawSlug) slugs.add(rawSlug);
    if (proj?.displayName) slugs.add(proj.displayName);
    if (projectQuery.trim()) slugs.add(projectQuery.trim());
    for (const seed of Array.from(slugs)) {
      for (const alias of this.ctx.domainPacks.resolveProjectAliases(seed)) {
        slugs.add(alias);
      }
    }
    for (const b of this.ctx.repoBindings.listBindings()) {
      const hay = `${b.alias} ${path.basename(b.repoRoot)}`.toLowerCase();
      if (Array.from(slugs).some((s) => hay.includes(s.toLowerCase())) && fs.existsSync(b.repoRoot)) {
        return b.repoRoot;
      }
    }
    const projectsRoot = path.join(this.ctx.homeDir, "Projects");
    if (fs.existsSync(projectsRoot)) {
      try {
        const dirs = fs.readdirSync(projectsRoot);
        for (const slug of slugs) {
          const hit = dirs.find((d) => d.toLowerCase() === slug.toLowerCase());
          if (hit && fs.existsSync(path.join(projectsRoot, hit))) return path.join(projectsRoot, hit);
        }
      } catch { /* ignore unreadable projects root */ }
    }
    return undefined;
  }

  private synthesizeSyncedGovernanceDoc(proj: OpsStewardProjectItem, requestedPath: string): string | undefined {
    const lines: string[] = [];
    const wantStatus = /status\.md$/i.test(requestedPath);
    const wantTasks = /tasks\.md$/i.test(requestedPath);
    const title = proj.displayName || proj.projectKey;
    if (wantTasks && proj.tasksSummary) {
      const c = proj.tasksSummary.counts;
      lines.push(
        `# ${title} TASKS (synced snapshot)`,
        `- 统计：进行中 ${c.inProgress} · 待办 ${c.todo} · 阻塞 ${c.blocked} · 已完成 ${c.done} · 暂缓 ${c.backlog}${proj.tasksSummary.needsArchive ? `（共 ${proj.tasksSummary.totalLines} 行，建议归档已完成阶段）` : ""}`,
        "",
        "## Active & Dispatchable Queue",
      );
      for (const it of proj.tasksSummary.activeItems) {
        const box = it.status === "in_progress" ? "[/]" : it.status === "blocked" ? "[!]" : "[ ]";
        const ph = it.phaseCode ? `[${it.phaseCode}] ` : "";
        const sl = it.slug ? ` #${it.slug}` : "";
        lines.push(`- ${box} ${ph}${it.title}${sl}`);
        if (it.ac) lines.push(`    AC: ${it.ac}`);
      }
      return lines.join("\n");
    }
    if (wantStatus && proj.statusCard) {
      lines.push(`# ${title} STATUS (synced snapshot)`, `- review_state: ${proj.statusCard.reviewState ?? "unknown"}`, `- updated_at: ${proj.statusCard.updatedAt ?? proj.lastActiveAt ?? ""}`);
      if (proj.statusCard.stageGoal) lines.push("", `## 阶段目标`, proj.statusCard.stageGoal);
      if (proj.statusCard.landed?.length) lines.push("", `## 最近完成`, ...proj.statusCard.landed.map((x) => `- ${x}`));
      if (proj.statusCard.nextActions?.length) lines.push("", `## 下一步`, ...proj.statusCard.nextActions.map((x, i) => `${i + 1}. ${x}`));
      if (proj.statusCard.blockers?.length) lines.push("", `## 卡点`, ...proj.statusCard.blockers.map((x) => `- ${x}`));
      return lines.join("\n");
    }
    const rm = proj.roadmapSummary;
    if (rm?.nodes?.length) {
      lines.push(`# ${rm.title || `${title} ROADMAP`} (synced snapshot)`);
      if (rm.overallProgress) {
        lines.push(`总进度：${rm.overallProgress.done ?? 0}/${rm.overallProgress.total ?? 0} (${rm.overallProgress.pct ?? 0}%)`);
      }
      for (const n of rm.nodes) {
        const p = n.progress;
        const stat = p ? ` (${p.done ?? 0}/${p.total ?? 0} · ${n.status})` : ` (${n.status})`;
        lines.push("", `### ${n.code ? `${n.code}: ` : ""}${n.title}${stat}`);
        for (const it of n.items ?? []) {
          const box = it.status === "done" ? "[x]" : it.status === "in_progress" ? "[/]" : it.status === "blocked" ? "[!]" : "[ ]";
          lines.push(`- ${box} ${it.id} (${it.actor ?? "agent"}): ${it.title}`);
        }
      }
      if (proj.recentPlans?.length) {
        lines.push("", `## Recent Plans`, ...proj.recentPlans.map((pl) => `- \`${pl.path}\`: ${pl.title}`));
      }
      return lines.join("\n");
    }
    return undefined;
  }

  nextCommitmentWakeupAtMs(nowMs = Date.now()): number | undefined {
    const wall = ownerWallClock(nowMs, this.ctx.ownerTimeZone);
    let earliest: number | undefined;
    for (const c of this.ctx.ledger.snapshotForCaller("owner_private").commitments) {
      if ((c.status !== "open" && c.status !== "snoozed") || !c.dueAt) continue;
      const check = isCommitmentWakeupDue(c.dueAt, nowMs, wall.dateKey);
      if (!check.exactTimestamp || typeof check.dueMs !== "number") continue;
      if (check.dueMs <= nowMs) return nowMs;
      if (earliest === undefined || check.dueMs < earliest) earliest = check.dueMs;
    }
    const loopWake = this.s1Deps?.openLoopSupervisor?.nextWakeupAtMs(nowMs);
    if (typeof loopWake === "number" && Number.isFinite(loopWake) && loopWake > 0) {
      const clampedLoop = loopWake <= nowMs ? nowMs : loopWake;
      if (earliest === undefined || clampedLoop < earliest) earliest = clampedLoop;
    }
    return earliest;
  }

  async evaluateOpenLoopsTick(input?: {
    nowMs?: number;
    quietHoursActive?: boolean;
    duoProtectedWindowActive?: boolean;
    notify?: boolean;
  }): Promise<SupervisorTickResult & { deliveries: OpenLoopDeliveryItem[] }> {
    const nowMs = input?.nowMs ?? Date.now();
    const supervisor = this.s1Deps?.openLoopSupervisor;
    if (!supervisor) {
      return { nowMs, inWorkHours: true, actions: [], preparedCount: 0, escalatedCount: 0, iceboxSuggestedCount: 0, closedCount: 0, deliveries: [] };
    }
    const microSheets = this.s1Deps?.microSheets;
    const publicBaseUrl = this.s1Deps?.resolvePublicBaseUrl?.();
    const mintedByLoopId = new Map<string, MintedMicroSheet>();
    const res = await supervisor.evaluateTick({
      nowMs,
      ledger: this.ctx.ledger.snapshotForCaller("owner_private"),
      quietHoursActive: input?.quietHoursActive ?? this.ctx.getQuietHoursActive(),
      ...(input?.duoProtectedWindowActive !== undefined ? { duoProtectedWindowActive: input.duoProtectedWindowActive } : {}),
      ...(this.s1Deps?.getOwnerDuoAnchors ? { duoProtectedAnchors: this.s1Deps.getOwnerDuoAnchors() } : {}),
      timeZone: this.ctx.ownerTimeZone,
      ...(this.s1Deps?.prepareDraft ? { prepareDraft: this.s1Deps.prepareDraft } : {}),
      ...(microSheets
        ? {
            mintPrepSheet: (sheet) => {
              const minted = microSheets.mintSheet(
                {
                  kind: sheet.kind,
                  audience: sheet.audience,
                  title: sheet.title,
                  ...(sheet.subtitle ? { subtitle: sheet.subtitle } : {}),
                  contextBullets: sheet.contextBullets,
                  ...(sheet.draftOrDiffBody ? { draftOrDiffBody: sheet.draftOrDiffBody } : {}),
                  options: sheet.options,
                  ...(sheet.allowFreeText ? { allowFreeText: true } : {}),
                  linkedLoopId: sheet.linkedLoopId,
                },
                { nowMs, ...(publicBaseUrl ? { publicBaseUrl } : {}) },
              );
              mintedByLoopId.set(sheet.linkedLoopId, minted);
              return { sheetId: minted.sheet.sheetId };
            },
          }
        : {}),
    });

    const deliveries: OpenLoopDeliveryItem[] = [];
    for (const action of res.actions) {
      const minted = mintedByLoopId.get(action.loopId);
      const voiceText = sanitizeStewardVoice(action.voiceText);
      const sheetId = minted?.sheet.sheetId ?? "";
      const sheetUrl = minted?.url;
      const offlineTicketText = minted?.offlineTicketText ?? "";
      deliveries.push({ loopId: action.loopId, voiceText, sheetId, ...(sheetUrl ? { sheetUrl } : {}), offlineTicketText });
      if (input?.notify !== false && this.ctx.opts.notifyOwner) {
        const outbound = sheetUrl ? `${voiceText}\n${sheetUrl}` : offlineTicketText ? `${voiceText}\n${offlineTicketText}` : voiceText;
        await Promise.resolve(this.ctx.opts.notifyOwner(outbound, { urgency: "normal", title: action.sheet.title })).catch(() => undefined);
      }
    }
    return { ...res, deliveries };
  }

  peekPendingOpsCommitmentUpdates(): OpsCommitmentStatusUpdate[] {
    return Array.from(this.ctx.getPendingOpsCommitmentUpdates().values());
  }

  ackOpsCommitmentUpdates(ids: readonly string[]): void {
    const pending = this.ctx.getPendingOpsCommitmentUpdates();
    for (const id of ids) pending.delete(id);
  }

  drainPendingOpsCommitmentUpdates(): OpsCommitmentStatusUpdate[] {
    const out = this.peekPendingOpsCommitmentUpdates();
    this.ctx.getPendingOpsCommitmentUpdates().clear();
    return out;
  }

  collectDueExactOpenCommitments(
    nowMs = Date.now(),
    alreadyNotified: ReadonlySet<string> = new Set(),
  ): { items: CommitmentItem[]; wakeupKeys: string[] } {
    const wall = ownerWallClock(nowMs, this.ctx.ownerTimeZone);
    const items: CommitmentItem[] = [];
    const wakeupKeys: string[] = [];
    for (const c of this.ctx.ledger.snapshotForCaller("owner_private").commitments) {
      if (c.status !== "open" || !c.dueAt) continue;
      const check = isCommitmentWakeupDue(c.dueAt, nowMs, wall.dateKey);
      if (!check.exactTimestamp || !check.due) continue;
      const key = `${c.id}@${c.dueAt}`;
      if (alreadyNotified.has(key)) continue;
      items.push(c);
      wakeupKeys.push(key);
    }
    return { items, wakeupKeys };
  }

  async readProjectGovernanceDoc(input: {
    projectQuery: string;
    docPath?: string;
    timeoutMs?: number;
    callerDomain?: CallerAccessDomain;
  }): Promise<Record<string, unknown>> {
    const domain = input.callerDomain ?? "owner_private";
    if (domain !== "owner_private") {
      return { ok: false, errorCode: "OWNER_ONLY_TOOL", error: "仅主理人私域可读取项目治理文档" };
    }
    const projectQuery = String(input.projectQuery ?? "").trim();
    if (!projectQuery) return { ok: false, errorCode: "MISSING_PROJECT_QUERY", error: "请提供 projectQuery" };
    const docPath = String(input.docPath ?? "ROADMAP.md").trim() || "ROADMAP.md";
    if (!this.ctx.getRemoteOpsSnapshot() && this.ctx.opts.opsBridge?.isConfigured()) {
      await this.refreshRemoteOpsSnapshot().catch(() => undefined);
    }
    const fleet = this.getMergedOpsFleetSnapshot();
    const proj = fleet ? this.matchFleetProject(fleet.projects, projectQuery) : undefined;
    if (proj && (proj.privacyTier ?? proj.tier ?? 1) <= 0) {
      return { ok: false, errorCode: "TIER_0_LOCAL_ONLY", projectKey: proj.projectKey, error: "该项目为 Tier 0 隐私隔离，禁止跨端读取" };
    }
    const localRepo = this.resolveLocalRepoRootForProject(proj, projectQuery);
    if (localRepo) {
      const localRes = readSanitizedGovernanceDocFromRepo(localRepo, docPath);
      if (localRes.ok && localRes.content) {
        return {
          ok: true,
          source: "local_disk",
          projectKey: proj?.projectKey ?? projectQuery,
          displayName: proj?.displayName ?? path.basename(localRepo),
          docPath: localRes.docPath,
          content: localRes.content,
        };
      }
      if (localRes.errorCode && localRes.errorCode !== "DOC_NOT_FOUND") {
        return { ok: false, errorCode: localRes.errorCode, error: `文档路径受限: ${localRes.errorCode}` };
      }
    }
    const nodes = this.ctx.edgeHub.listNodes();
    const onlineNode =
      nodes.find((n) => n.online && (proj?.nodeId === n.nodeId || proj?.nodes?.includes(n.nodeId))) ??
      nodes.find((n) => n.online);
    if (onlineNode) {
      const cmd = this.ctx.edgeHub.enqueueCommand({
        targetNodeId: onlineNode.nodeId,
        action: "read_repo_doc",
        title: `只读读取 ${proj?.displayName || projectQuery} · ${docPath}`,
        ...(proj?.projectKey ? { projectKey: proj.projectKey } : {}),
        ...(proj?.displayName ? { workspaceHint: proj.displayName } : { workspaceHint: projectQuery }),
        docPath,
      });
      const deadline = Date.now() + Math.max(1_000, Math.min(25_000, input.timeoutMs ?? 18_000));
      while (Date.now() < deadline) {
        const cur = this.ctx.edgeHub.getCommand(cmd.id);
        if (cur?.status === "completed" && cur.docContent) {
          return {
            ok: true,
            source: "edge_live",
            nodeId: onlineNode.nodeId,
            projectKey: proj?.projectKey ?? projectQuery,
            displayName: proj?.displayName ?? projectQuery,
            docPath: cur.docPath ?? docPath,
            content: cur.docContent,
          };
        }
        if (cur?.status === "failed") break;
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    if (proj) {
      const synthesized = this.synthesizeSyncedGovernanceDoc(proj, docPath);
      if (synthesized) {
        return {
          ok: true,
          source: "synced_snapshot_fallback",
          projectKey: proj.projectKey,
          displayName: proj.displayName ?? proj.projectKey,
          docPath,
          content: synthesized,
        };
      }
    }
    return {
      ok: false,
      errorCode: onlineNode ? "DOC_READ_TIMEOUT_OR_NOT_FOUND" : "EDGE_OFFLINE_AND_NO_SNAPSHOT",
      projectKey: proj?.projectKey ?? projectQuery,
    };
  }

  syncOpsHumanCommitments(items: readonly OpsHumanCommitmentSyncItem[], nowIso = this.ctx.nowIsoFn()): { synced: number; closed: number } {
    if (!Array.isArray(items) || items.length === 0) return { synced: 0, closed: 0 };
    const localDateKey = this.ctx.localDateKeyFromIso(nowIso);
    const existingById = new Map(
      this.ctx.ledger.snapshotForCaller("owner_private").commitments.map((c) => [c.id, c]),
    );
    const meta = this.ctx.getOpsCommitmentsMeta();
    const pendingUpdates = this.ctx.getPendingOpsCommitmentUpdates();
    let synced = 0;
    let closed = 0;
    let metaDirty = false;
    for (const item of items) {
      if (!item?.id || !item.title) continue;
      const existing = existingById.get(item.id);
      const prevMeta = meta[item.id];
      const incomingMs = Date.parse(item.updatedAt || nowIso) || 0;
      const localMs = existing ? Date.parse(existing.updatedAt || prevMeta?.updatedAt || "") || 0 : 0;
      meta[item.id] = {
        updatedAt: existing && localMs > incomingMs ? existing.updatedAt : (item.updatedAt || nowIso),
        ...(item.projectKey ? { projectKey: item.projectKey } : prevMeta?.projectKey ? { projectKey: prevMeta.projectKey } : {}),
        ...(item.projectName ? { projectName: item.projectName } : prevMeta?.projectName ? { projectName: prevMeta.projectName } : {}),
        ...(item.roadmapItemId ? { roadmapItemId: item.roadmapItemId } : prevMeta?.roadmapItemId ? { roadmapItemId: prevMeta.roadmapItemId } : {}),
        ...(item.nextAiHint ? { nextAiHint: item.nextAiHint } : prevMeta?.nextAiHint ? { nextAiHint: prevMeta.nextAiHint } : {}),
        status: existing?.status === "closed" && localMs > incomingMs ? "closed" : item.stage === "done" ? "closed" : "open",
      };
      metaDirty = true;

      if (existing?.status === "closed" && localMs > incomingMs) {
        if (item.stage !== "done") {
          pendingUpdates.set(item.id, { id: item.id, status: "closed", updatedAt: existing.updatedAt });
        }
        continue;
      }
      if (item.stage === "done") {
        if (existing && existing.status !== "closed") {
          this.ctx.ledger.updateCommitmentStatus(item.id, "closed", item.updatedAt || nowIso);
          closed += 1;
        }
        continue;
      }
      const nowMs = Date.parse(nowIso) || Date.now();
      const rawSnooze = item.snoozeUntil
        ? (resolveFlexibleDueAtIso(item.snoozeUntil, this.ctx.ownerTimeZone, nowMs) ?? item.snoozeUntil)
        : undefined;
      const shouldSnooze = Boolean(
        rawSnooze && !isCommitmentWakeupDue(rawSnooze, nowMs, localDateKey).due,
      );
      const targetStatus: CommitmentItem["status"] = shouldSnooze ? "snoozed" : "open";
      const safeSummary = redactLocalPaths(item.title).slice(0, 180) || "项目待办";
      const refParts = [item.projectName || item.projectKey, item.roadmapItemId ? `#${item.roadmapItemId}` : ""].filter(Boolean);
      const counterpartyOrRef = redactLocalPaths(refParts.join(" · ")) || "项目待办";
      const rawDue = item.dueAt || rawSnooze;
      const dueAt = rawDue
        ? (resolveFlexibleDueAtIso(rawDue, this.ctx.ownerTimeZone, nowMs) ?? rawDue)
        : undefined;
      const remindLeadDays = item.snoozeUntil ? 0 : 1;
      const unchanged =
        existing &&
        existing.status === targetStatus &&
        existing.summary === safeSummary &&
        existing.dueAt === dueAt &&
        existing.counterpartyOrRef === counterpartyOrRef;
      if (!unchanged) {
        try {
          this.ctx.ledger.upsertCommitment(
            {
              id: item.id,
              partition: "work_project",
              direction: item.direction === "waiting_for" || item.direction === "expiring" ? item.direction : "i_owe",
              status: targetStatus,
              summary: safeSummary,
              counterpartyOrRef,
              ...(dueAt ? { dueAt } : {}),
              remindLeadDays,
            },
            item.updatedAt || nowIso,
          );
          synced += 1;
        } catch {
          // ignore invalid/secret-like external summary
        }
      }
    }
    if (metaDirty) this.ctx.hostStore.saveOpsCommitmentsMeta(meta);
    return { synced, closed };
  }

  async completeCommitmentByRef(
    refText: string,
  ): Promise<{ ok: boolean; handled: boolean; reply?: string; commitment?: CommitmentItem; roadmapItemId?: string }> {
    const q = String(refText ?? "").trim().replace(/^#/, "");
    if (!q) return { ok: false, handled: false };
    const qLower = q.toLowerCase();
    const meta = this.ctx.getOpsCommitmentsMeta();
    const pendingUpdates = this.ctx.getPendingOpsCommitmentUpdates();
    const openList = this.ctx.ledger
      .snapshotForCaller("owner_private")
      .commitments.filter((c) => c.status === "open" || c.status === "snoozed" || c.status === "waiting_review");
    let target =
      openList.find((c) => c.id.toLowerCase() === qLower || c.id.toLowerCase().endsWith(`:${qLower}`)) ??
      openList.find((c) => meta[c.id]?.roadmapItemId?.toLowerCase() === qLower) ??
      openList.find((c) => c.counterpartyOrRef.toLowerCase().includes(`#${qLower}`));
    if (!target && q.length >= 2) {
      const subMatches = openList.filter((c) => c.summary.toLowerCase().includes(qLower));
      if (subMatches.length === 1) target = subMatches[0];
    }
    if (!target) return { ok: false, handled: false };

    const nowIso = this.ctx.nowIsoFn();
    const closed = this.ctx.ledger.updateCommitmentStatus(target.id, "closed", nowIso);
    const prevMeta = meta[target.id];
    if (prevMeta) {
      meta[target.id] = { ...prevMeta, updatedAt: closed.updatedAt, status: "closed" };
      this.ctx.hostStore.saveOpsCommitmentsMeta(meta);
    }
    const update: OpsCommitmentStatusUpdate = { id: target.id, status: "closed", updatedAt: closed.updatedAt };
    pendingUpdates.set(target.id, update);
    if (this.ctx.opts.opsBridge?.isConfigured() && this.ctx.opts.opsBridge.isStewardHub()) {
      const syncRes = await this.ctx.opts.opsBridge.stewardSync({ commitmentUpdates: [update] });
      if (syncRes.ok) pendingUpdates.delete(target.id);
    }
    const hints: string[] = [`✅ 已销账「${closed.summary}」`];
    if (prevMeta?.roadmapItemId) hints.push(`已安排回勾路线图 ${prevMeta.roadmapItemId}`);
    if (prevMeta?.nextAiHint) hints.push(`下一步 AI 提示：${prevMeta.nextAiHint}`);
    this.ctx.opts.onWakeupScheduleChanged?.();
    return {
      ok: true,
      handled: true,
      reply: hints.join("；") + "。",
      commitment: closed,
      ...(prevMeta?.roadmapItemId ? { roadmapItemId: prevMeta.roadmapItemId } : {}),
    };
  }

  mutateCommitment(input: {
    action: "upsert" | "status"; id?: string; partition?: ContextPartition; direction?: CommitmentItem["direction"];
    summary?: string; counterpartyOrRef?: string; dueAt?: string; snoozeUntil?: string; remindLeadDays?: number;
    status?: CommitmentItem["status"]; callerDomain?: CallerAccessDomain;
  }): { ok: true; commitment: CommitmentItem; workbench: ReturnType<StewardHostCoreContext["getWorkbench"]>; roadmapItemId?: string; nextAiHint?: string } {
    const callerDomain = input.callerDomain ?? "owner_private";
    const nowIso = this.ctx.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const localDateKey = ownerWallClock(nowMs, this.ctx.ownerTimeZone).dateKey;
    const rawDue = input.snoozeUntil ?? input.dueAt;
    const normalizedDueAt = rawDue ? (resolveFlexibleDueAtIso(rawDue, this.ctx.ownerTimeZone, nowMs) ?? rawDue.trim()) : undefined;
    let derivedStatus = input.status;
    if (input.action === "upsert" && !derivedStatus && input.snoozeUntil && normalizedDueAt) {
      derivedStatus = isCommitmentWakeupDue(normalizedDueAt, nowMs, localDateKey).due ? "open" : "snoozed";
    }
    const commitment = input.action === "status" && input.id && input.status
      ? this.ctx.ledger.updateCommitmentStatus(input.id, input.status, nowIso)
      : this.ctx.ledger.upsertCommitment({
          ...(input.id ? { id: input.id } : {}),
          partition: input.partition ?? "personal_life",
          direction: input.direction ?? "i_owe",
          summary: input.summary ?? "跟进待办事项",
          counterpartyOrRef: input.counterpartyOrRef ?? "待办",
          ...(normalizedDueAt ? { dueAt: normalizedDueAt } : {}),
          ...(input.remindLeadDays !== undefined ? { remindLeadDays: input.remindLeadDays } : input.snoozeUntil ? { remindLeadDays: 0 } : {}),
          ...(derivedStatus ? { status: derivedStatus } : {}),
        }, nowIso);
    let roadmapItemId: string | undefined;
    let nextAiHint: string | undefined;
    if (input.action === "status" && input.status === "closed") {
      this.ctx.autonomousLoop.recordCommitmentCompleted(commitment.id, nowIso);
      const ownerRel = this.ctx.ledger.snapshotForCaller("owner_private").relationships.find((r) => r.subjectType === "owner_trust");
      if (ownerRel) this.ctx.ledger.recordVerifiedObservation(ownerRel.id, nowIso);
      const meta = this.ctx.getOpsCommitmentsMeta();
      const prevMeta = meta[commitment.id];
      if (commitment.id.startsWith("todo:") || prevMeta) {
        roadmapItemId = prevMeta?.roadmapItemId;
        nextAiHint = prevMeta?.nextAiHint;
        if (prevMeta) {
          meta[commitment.id] = { ...prevMeta, updatedAt: commitment.updatedAt, status: "closed" };
          this.ctx.hostStore.saveOpsCommitmentsMeta(meta);
        }
        const upd: OpsCommitmentStatusUpdate = { id: commitment.id, status: "closed", updatedAt: commitment.updatedAt };
        const pendingUpdates = this.ctx.getPendingOpsCommitmentUpdates();
        pendingUpdates.set(commitment.id, upd);
        if (this.ctx.opts.opsBridge?.isConfigured() && this.ctx.opts.opsBridge.isStewardHub()) {
          void this.ctx.opts.opsBridge.stewardSync({ commitmentUpdates: [upd] }).then((r) => { if (r.ok) pendingUpdates.delete(commitment.id); }).catch(() => {});
        }
      }
    }
    this.ctx.opts.onWakeupScheduleChanged?.();
    return { ok: true, commitment, workbench: this.ctx.getWorkbench(callerDomain), ...(roadmapItemId ? { roadmapItemId } : {}), ...(nextAiHint ? { nextAiHint } : {}) };
  }
}