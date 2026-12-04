import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ArtifactComprehensionInput, ArtifactComprehensionResult } from "../antigravity-artifacts.js";
import {
  applyConnectedFolderDocWriteLocally,
  classifyConnectedFolderWriteTarget,
  listConnectedFolderFilesLocally,
  readConnectedFolderFileLocally,
  scanParentRootsForCandidateFolders,
  undoConnectedFolderSnapshotLocally,
} from "../connected-folders.js";
import { resolveRemoteProjectBinding, type AntigravityDispatcher, type DispatchOutcome } from "../antigravity-dispatcher.js";
import {
  auditMultiRepoCloseout,
  decideExecutionEnvironment,
  inspectMultiRepoPreflight,
  isCloudTargetNodeId,
  planAntigravityDelegation,
  type AntigravityDelegationMode,
} from "../director-synergy-orchestrator.js";
import {
  confirmRepoStatusMarkdownFile,
  type EdgeAckCommandInput,
  type EdgeAckCommandResult,
  type EdgeIngestPulseInput,
  type EdgeNodeStatus,
  type EdgeQueuedCommand,
} from "../edge-tentacle-hub.js";
import type { OpsStewardProjectItem } from "../ops-bridge-client.js";
import type { ProactiveCandidate } from "../proactive-cadence.js";
import type { CommitmentItem } from "../stewardship-ledger.js";
import type { StewardHostCoreContext } from "./types.js";

export class StewardDirectorAndEdgeDomain {
  private readonly remoteStepSeqByConv = new Map<string, number>();
  private readonly cloudFallbackOriginIds = new Set<string>();

  constructor(private readonly ctx: StewardHostCoreContext) {}

  async comprehendSession(input: ArtifactComprehensionInput): Promise<ArtifactComprehensionResult> {
    const { scan } = this.ctx.scanAntigravity();
    const sess =
      scan.sessions.find((s) => s.conversationId === input.conversationId) ??
      scan.sessions.find((s) => s.projectKey === input.projectKey);
    const res = await this.ctx.artifacts.comprehendSession({
      ...input,
      projectDisplayName: input.projectDisplayName ?? sess?.projectDisplayName,
      workspaceRoot: input.workspaceRoot ?? sess?.workspaceRoot,
      surface: input.surface ?? sess?.surface,
      title: input.title ?? sess?.title,
      isRunning: input.isRunning ?? sess?.isRunning,
      notFullyIdle: input.notFullyIdle ?? sess?.notFullyIdle,
      stepCount: input.stepCount ?? sess?.stepCount,
      lastUserInputStepIndex: input.lastUserInputStepIndex ?? sess?.lastUserInputStepIndex,
      activeSubagentCount: input.activeSubagentCount ?? sess?.activeSubagentCount,
      activeChildConversationIds: input.activeChildConversationIds ?? sess?.activeChildConversationIds,
      nowIso: input.nowIso ?? this.ctx.nowIsoFn(),
    });
    if (res.allowed && res.ok) {
      this.ctx.memoryDomain().ingestDomainWorkNode({
        id: `agy:session:${res.conversationId}`,
        projectKey: res.projectKey,
        kind: "concept",
        stratum: "verified_fact",
        name: `${res.projectDisplayName || res.projectKey} 会话解读`,
        summary: res.threeLineCard.join("；"),
        tags: ["antigravity", res.runState],
      });
    }
    return res;
  }

  async dispatchAntigravity(input: {
    mode: "resume" | "new";
    conversationId?: string;
    prompt: string;
    title?: string;
    workspacePath?: string;
    hopCount?: number;
  }): Promise<DispatchOutcome> {
    if (input.mode === "resume" && input.conversationId) {
      return this.ctx.dispatcher.resumeSession({ conversationId: input.conversationId, content: input.prompt, title: input.title, hopCount: input.hopCount });
    }
    return this.ctx.dispatcher.startNewSession({ prompt: input.prompt, title: input.title, workspacePath: input.workspacePath, hopCount: input.hopCount });
  }

  collectDispatchedConversationIds(): Set<string> {
    const out = new Set<string>(this.ctx.getDispatchedConversationIds());
    for (const cmd of this.ctx.edgeHub.listCommands({ limit: 100 })) {
      if (cmd.conversationId) out.add(cmd.conversationId);
    }
    return out;
  }

  private processAmbientSessionsAndNotify(
    nodeId: string,
    projects: ReadonlyArray<OpsStewardProjectItem>,
    opts?: { atIso?: string; unviewedGraceMs?: number; ownerAwayFromDesk?: boolean },
  ) {
    const snap = this.ctx.ledger.snapshotForCaller("owner_private");
    const out = this.ctx.directorSynergy.processAmbientProjectSessions({
      nodeId,
      projects,
      guardrails: snap.guardrails,
      ownerAwayFromDesk: Boolean(opts?.ownerAwayFromDesk),
      dispatchedConversationIds: this.collectDispatchedConversationIds(),
      allowAutoProxy: false,
      nowIso: opts?.atIso ?? this.ctx.nowIsoFn(),
      ...(opts?.unviewedGraceMs !== undefined ? { unviewedGraceMs: opts.unviewedGraceMs } : {}),
    });
    if (out.ownerDecisionCards.length > 0) this.ctx.getDecisionHub()?.invalidateCache();
    for (const item of out.silentlyAssimilated) {
      this.ctx.memoryDomain().ingestDomainWorkNode({
        id: `agy:sess:${item.conversationId}`,
        projectKey: item.projectKey,
        kind: "episode",
        stratum: "digested_state",
        name: `会话进展: ${item.title.slice(0, 48)}`,
        summary: item.summary,
        tags: ["antigravity_session", "silent_assimilation"],
      });
    }
    for (const proxy of out.autoProxyResumes) {
      const isRemoteNode = /(?:remote|cloud)/i.test(nodeId) && this.ctx.dispatcher.hasRemoteLauncherAvailable();
      const command = this.ctx.edgeHub.enqueueCommand({
        targetNodeId: isRemoteNode ? "cloud-hub" : nodeId,
        action: "dispatch_antigravity_resume",
        title: `经验代拍续传: ${proxy.title.slice(0, 40)}`,
        prompt: proxy.autoReplyText,
        conversationId: proxy.conversationId,
        projectKey: proxy.projectKey,
        ...(proxy.workspaceHint ? { workspaceHint: proxy.workspaceHint } : {}),
      });
      if (isRemoteNode) {
        void this.launchOrResumeRemoteSandboxCommand({
          cmdId: command.id,
          mode: "resume",
          conversationId: proxy.conversationId,
          title: `经验代拍续传: ${proxy.title.slice(0, 40)}`,
          prompt: proxy.autoReplyText,
          projectKey: proxy.projectKey,
          ...(proxy.workspaceHint ? { workspaceHint: proxy.workspaceHint } : {}),
        });
      }
    }
    return {
      ownerDecisionNotifications: out.ownerDecisionCards.map((c) => c.cardText),
      autoProxyCount: out.autoProxyResumes.length,
      silentlyAssimilatedCount: out.silentlyAssimilated.length,
    };
  }

  ingestEdgeNodePulse(input: EdgeIngestPulseInput & { unviewedGraceMs?: number }) {
    const res = this.ctx.edgeHub.ingestNodePulse(input);
    if (Array.isArray(input.candidateFolders) && input.candidateFolders.length > 0) {
      this.ctx.connectedFolders.ingestNodeFolders(input.nodeId, input.candidateFolders, input.atIso ?? this.ctx.nowIsoFn());
    }
    const ambient = this.processAmbientSessionsAndNotify(input.nodeId, input.projects, {
      atIso: input.atIso,
      unviewedGraceMs: input.unviewedGraceMs,
      ownerAwayFromDesk: Boolean(input.hostPresence?.ownerAwayFromDesk),
    });
    return { ...res, ...ambient };
  }

  ingestDirectSessionStop(input: {
    nodeId: string;
    conversationId: string;
    projectKey: string;
    projectDisplayName?: string;
    title?: string;
    stepCount?: number;
    runState?: "paused_needs_decision" | "idle_completed" | "error_blocked";
    summary?: string;
    pendingQuestion?: { question: string; options: string[] };
    viewedInWindow?: boolean;
    ownerAwayFromDesk?: boolean;
    unviewedGraceMs?: number;
    atIso?: string;
  }) {
    const nowIso = input.atIso ?? this.ctx.nowIsoFn();
    const isRemote = /(?:remote|cloud)/i.test(input.nodeId);
    const graceMs = input.unviewedGraceMs ?? (isRemote || input.runState === "error_blocked" ? 0 : 60_000);
    const lastMs = Date.parse(nowIso) || Date.now();
    const ambient = this.processAmbientSessionsAndNotify(
      input.nodeId,
      [
        {
          projectKey: input.projectKey,
          displayName: input.projectDisplayName || input.projectKey,
          recentSessions: [
            {
              conversationId: input.conversationId,
              title: input.title || input.conversationId.slice(0, 8),
              runState: input.runState ?? "idle_completed",
              stepCount: input.stepCount ?? 1,
              activeSubagentCount: 0,
              lastModifiedMs: lastMs - (graceMs > 0 ? 0 : 1_000),
              viewedInWindow: Boolean(input.viewedInWindow),
              nodeId: input.nodeId,
              ...(input.summary ? { latestSummarySnippet: input.summary } : {}),
              ...(input.pendingQuestion ? { pendingQuestion: input.pendingQuestion } : {}),
            },
          ],
        },
      ],
      { atIso: nowIso, unviewedGraceMs: graceMs, ownerAwayFromDesk: input.ownerAwayFromDesk },
    );
    return { ok: true, ...ambient };
  }

  private resolveProjectsForDispatch(input: { projectQuery?: string; projectQueries?: readonly string[]; title: string; prompt: string }) {
    const all = this.ctx.opsDomain().getMergedOpsFleetSnapshot()?.projects ?? [];
    const queries = [...(input.projectQueries ?? []), ...(input.projectQuery ? [input.projectQuery] : [])]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const matched = new Map<string, (typeof all)[number]>();
    for (const q of queries) {
      const hit = all.find((p) => `${p.displayName ?? ""} ${p.projectKey}`.toLowerCase().includes(q));
      if (hit) matched.set(hit.projectKey, hit);
    }
    if (matched.size <= 1) {
      const hay = `${input.title} ${input.prompt}`.toLowerCase();
      for (const p of all) {
        const short = p.projectKey.split(/[/:]/).pop()?.toLowerCase() ?? "";
        const disp = (p.displayName ?? "").toLowerCase();
        if ((short.length >= 3 && hay.includes(short)) || (disp.length >= 3 && hay.includes(disp))) {
          matched.set(p.projectKey, p);
        }
      }
    }
    return Array.from(matched.values());
  }

  summarizeRecentEdgeCommands(limit = 15) {
    return this.ctx.edgeHub.listCommands({ limit }).map((c) => ({
      id: c.id,
      targetNodeId: c.targetNodeId,
      action: c.action,
      title: c.title,
      ...(c.projectKey ? { projectKey: c.projectKey } : {}),
      ...(c.delegationMode ? { delegationMode: c.delegationMode } : {}),
      ...(c.executionTarget ? { executionTarget: c.executionTarget } : {}),
      ...(c.remoteProject ? { remoteProject: c.remoteProject } : {}),
      status: c.status,
      ...(c.summary ? { summary: c.summary.slice(0, 240) } : {}),
      ...(c.conversationId ? { conversationId: c.conversationId } : {}),
      createdAtIso: c.createdAtIso,
      ...(c.updatedAtIso ? { updatedAtIso: c.updatedAtIso } : {}),
      ...(c.ackedAtIso ? { ackedAtIso: c.ackedAtIso } : {}),
    }));
  }

  recordDeferredOwnerNotice(input: {
    dedupeKey: string;
    title: string;
    summary: string;
    actionHint?: string;
    targetRefId?: string;
  }): { queued: boolean } {
    const cleanKey = String(input.dedupeKey ?? "").trim();
    const cleanTitle = String(input.title ?? "").trim().slice(0, 80);
    const cleanSummary = String(input.summary ?? "").trim().slice(0, 220);
    if (!cleanKey || !cleanSummary) return { queued: false };
    const nowIso = this.ctx.nowIsoFn();
    const dateKey = this.ctx.currentDateKey(nowIso);
    const candidate: ProactiveCandidate = {
      candidateId: `defer-${crypto.createHash("sha256").update(cleanKey).digest("hex").slice(0, 10)}`,
      dedupeKey: cleanKey,
      kind: "fleet_collision_or_alert",
      urgency: "normal",
      title: cleanTitle || "离线期间任务回执",
      threeLineBody: [
        cleanSummary,
        input.actionHint?.trim().slice(0, 140) || "需要我重派至云端或排查本机原因时直接回复即可。",
        `记录时间：${nowIso.slice(0, 16).replace("T", " ")}`,
      ],
      ...(input.targetRefId ? { targetRefId: input.targetRefId } : {}),
    };
    const res = this.ctx.budgetGate.evaluateAndRecord([candidate], dateKey, true, { nowIso });
    return { queued: res.foldToMorningDigest.length > 0 };
  }

  dispatchEdgeAntigravity(input: {
    targetNodeId?: string;
    explicitTarget?: "local" | "cloud" | "auto";
    remoteProject?: string;
    mode?: "new" | "resume";
    title: string;
    prompt: string;
    projectQuery?: string;
    projectQueries?: string[];
    explicitDelegationMode?: AntigravityDelegationMode;
    cloudUnmountedProjectKeys?: string[];
    conversationId?: string;
    workspaceHint?: string;
  }): {
    ok: boolean;
    deferred?: boolean;
    command: EdgeQueuedCommand;
    nodes: EdgeNodeStatus[];
    message: string;
    delegationPlan?: ReturnType<typeof planAntigravityDelegation>;
    envDecision?: ReturnType<typeof decideExecutionEnvironment>;
    preflight?: ReturnType<typeof inspectMultiRepoPreflight>;
  } {
    const matchedProjects = this.resolveProjectsForDispatch(input);
    const primaryProj = matchedProjects[0];
    const nodes = this.ctx.edgeHub.listNodes();
    const localNodeOnline = nodes.length === 0 ? true : nodes.some((n) => n.online);
    const snap = this.ctx.ledger.snapshotForCaller("owner_private");
    const delegationPlan = planAntigravityDelegation({
      title: input.title,
      requestText: input.prompt,
      matchedProjects,
      activeGoals: snap.goals,
      guardrails: snap.guardrails,
      calibratedLessons: this.ctx.mindLoop.getCalibratedLessons(4),
      ...(input.explicitDelegationMode ? { explicitMode: input.explicitDelegationMode } : {}),
    });
    const preflight = inspectMultiRepoPreflight(matchedProjects, input.conversationId);
    const envDecision = decideExecutionEnvironment({
      requestText: `${input.title}\n${input.prompt}`,
      delegationMode: delegationPlan.mode,
      localNodeOnline,
      matchedProjects,
      openCommitments: snap.commitments,
      duoProtectedWindows: this.ctx.memoryDomain()
        .getOwnerDuoAnchors()
        .flatMap((a) => [a.title, a.detail, ...(a.protectedWindowKeywords ?? [])])
        .filter(Boolean),
      recentOwnerTurns: this.ctx.getRecentStewardTurns().filter((t) => t.role === "user").map((t) => t.content),
      nowIso: this.ctx.nowIsoFn(),
      ...(input.cloudUnmountedProjectKeys ? { cloudUnmountedProjectKeys: input.cloudUnmountedProjectKeys } : {}),
      ...(input.targetNodeId ? { targetNodeId: input.targetNodeId } : {}),
      ...(input.explicitTarget ? { explicitTarget: input.explicitTarget } : {}),
    });
    const remoteDirect =
      envDecision.target === "antigravity_remote_sandbox" && this.ctx.dispatcher.hasRemoteLauncherAvailable();
    const requestedNode = input.targetNodeId?.trim();
    const effectiveEdgeNode =
      (requestedNode && !isCloudTargetNodeId(requestedNode) ? requestedNode : undefined) ||
      primaryProj?.nodeId ||
      primaryProj?.nodes?.[0] ||
      nodes.find((n) => n.online)?.nodeId ||
      "local-mac";
    const targetNodeId = remoteDirect ? "cloud-hub" : effectiveEdgeNode;
    const action = input.mode === "resume" && input.conversationId ? "dispatch_antigravity_resume" : "dispatch_antigravity_new";
    if (envDecision.target === "defer_until_local_online" || envDecision.target === "defer_dirty_local_protection") {
      return {
        ok: false,
        deferred: true,
        command: { id: "deferred-hold", targetNodeId, action, title: input.title, status: "pending", createdAtIso: this.ctx.nowIsoFn() },
        nodes,
        delegationPlan,
        envDecision,
        preflight,
        message: envDecision.reasonText,
      };
    }
    const resolvedRemote =
      envDecision.target === "antigravity_remote_sandbox"
        ? resolveRemoteProjectBinding({
            ...(input.remoteProject ? { explicitRemoteProject: input.remoteProject } : {}),
            ...(primaryProj?.projectKey
              ? { projectKey: primaryProj.projectKey }
              : input.projectQuery
                ? { projectKey: input.projectQuery }
                : {}),
            ...(primaryProj?.displayName ? { displayName: primaryProj.displayName } : {}),
            ...(input.workspaceHint ? { workspaceHint: input.workspaceHint } : {}),
            ...(envDecision.remoteProject ? { remoteProjectSlug: envDecision.remoteProject } : {}),
          })
        : undefined;
    const effectiveRemoteProject = resolvedRemote?.project ?? envDecision.remoteProject;
    const command = this.ctx.edgeHub.enqueueCommand({
      targetNodeId,
      action,
      title: input.title,
      prompt: delegationPlan.clientBriefPrompt,
      summary: input.prompt.slice(0, 200),
      delegationMode: delegationPlan.mode,
      executionTarget: envDecision.target === "antigravity_remote_sandbox" ? "antigravity_remote_sandbox" : "local_antigravity",
      ...(effectiveRemoteProject ? { remoteProject: effectiveRemoteProject } : {}),
      ...(delegationPlan.additionalWorkspaceHints.length ? { additionalWorkspaceHints: delegationPlan.additionalWorkspaceHints } : {}),
      ...(primaryProj?.projectKey ? { projectKey: primaryProj.projectKey } : (input.projectQuery ? { projectKey: input.projectQuery } : {})),
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      ...(input.workspaceHint ? { workspaceHint: input.workspaceHint } : (primaryProj?.displayName ? { workspaceHint: primaryProj.displayName } : {})),
    });
    const targetOnline = nodes.some((n) => n.nodeId === targetNodeId && n.online);
    const modeLabel = envDecision.target === "antigravity_remote_sandbox" ? "Antigravity Remote 云端沙盒" : `触手节点 ${targetNodeId}`;
    return {
      ok: true,
      command,
      nodes,
      delegationPlan,
      envDecision,
      preflight,
      message: targetOnline || envDecision.target === "antigravity_remote_sandbox"
        ? `已按「${delegationPlan.mode}」模式派发「${command.title}」至 ${modeLabel}（指令号 ${command.id}）。`
        : `已将编码任务「${command.title}」挂入节点 ${targetNodeId} 队列（指令号 ${command.id}）；该节点离线，联网后自动拉取。`,
    };
  }

  private importConfirmedHumanTodos(projectLabel: string, todos: readonly string[], nowIso: string): number {
    let imported = 0;
    const todayKey = nowIso.slice(0, 10);
    for (const raw of todos) {
      const line = raw.trim();
      if (!line) continue;
      const direction: CommitmentItem["direction"] = /^\[等外部/.test(line)
        ? "waiting_for"
        : /^\[观察窗/.test(line)
          ? "expiring"
          : "i_owe";
      const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(line);
      const dueAt = dateMatch?.[1] ? `${dateMatch[1]}T09:00:00.000Z` : undefined;
      const status: CommitmentItem["status"] = dateMatch?.[1] && dateMatch[1] > todayKey ? "snoozed" : "open";
      const id = `todo:status:${crypto.createHash("sha256").update(`${projectLabel}:${line}`).digest("hex").slice(0, 10)}`;
      this.ctx.ledger.upsertCommitment(
        {
          id,
          partition: "work_project",
          direction,
          counterpartyOrRef: projectLabel,
          summary: line.slice(0, 180),
          status,
          ...(dueAt ? { dueAt } : {}),
        },
        nowIso,
      );
      imported += 1;
    }
    return imported;
  }

  async handleEdgeCommandAck(
    commandId: string,
    input: EdgeAckCommandInput,
  ): Promise<
    EdgeAckCommandResult & {
      fallbackCommandId?: string;
      fallbackLaunched?: boolean;
      fallbackSkippedReason?: string;
      deferredToMorning?: boolean;
      shouldPushNow?: boolean;
    }
  > {
    const ack = this.ctx.edgeHub.ackCommand(commandId, input);
    if (!ack.ok || ack.idempotent || !ack.command) {
      return { ...ack, deferredToMorning: false, shouldPushNow: false };
    }
    const dispatched = this.ctx.getDispatchedConversationIds();
    if (input.conversationId) dispatched.add(input.conversationId);
    if (ack.command.conversationId) dispatched.add(ack.command.conversationId);

    const cmd = ack.command;
    if (cmd.action === "write_connected_folder_doc") {
      if (input.status === "completed" && input.folderSnapshot) {
        this.ctx.connectedFolders.recordSnapshot(input.folderSnapshot);
        this.ctx.connectedFolders.updatePendingWriteByCommandId(cmd.id, "completed");
      } else if (input.status === "failed") {
        this.ctx.connectedFolders.updatePendingWriteByCommandId(cmd.id, "failed");
      }
    } else if (cmd.action === "undo_connected_folder_snapshot") {
      if (input.status === "completed" && cmd.snapshotId) {
        this.ctx.connectedFolders.markSnapshotReverted(cmd.snapshotId, this.ctx.nowIsoFn());
      }
    }
    let finalNotifyText = ack.ownerNotifyText;
    let fallbackCommandId: string | undefined;
    let fallbackLaunched = false;
    let fallbackSkippedReason: string | undefined;

    const isLocalNewCodingFailure =
      input.status === "failed" &&
      cmd.action === "dispatch_antigravity_new" &&
      cmd.executionTarget !== "antigravity_remote_sandbox" &&
      cmd.targetNodeId !== "cloud-hub" &&
      !this.cloudFallbackOriginIds.has(cmd.id);

    const failureText = `${input.summary ?? ""} ${cmd.summary ?? ""}`.trim();
    const isEnvOrAgentApiFailure =
      /(?:agentapi|退出码|enoent|not found|start_failed|econnrefused|spawn|timeout|permission check failed|user denied permission|soft-denying|canceled|agy 执行失败)/i.test(
        failureText,
      );

    if (isLocalNewCodingFailure && isEnvOrAgentApiFailure) {
      if (!this.ctx.dispatcher.hasRemoteLauncherAvailable()) {
        fallbackSkippedReason = "REMOTE_LAUNCHER_UNAVAILABLE";
      } else {
        const fleet = this.ctx.opsDomain().getMergedOpsFleetSnapshot();
        const projects = fleet?.projects ?? [];
        const matchedProj =
          (cmd.projectKey ? this.ctx.opsDomain().matchFleetProject(projects, cmd.projectKey) : undefined) ??
          (cmd.workspaceHint ? this.ctx.opsDomain().matchFleetProject(projects, cmd.workspaceHint) : undefined);
        const hasDirtyOrAhead = Boolean(
          matchedProj?.gitSync &&
            ((matchedProj.gitSync.dirtyCount ?? 0) > 0 || (matchedProj.gitSync.aheadCount ?? 0) > 0),
        );
        if (hasDirtyOrAhead) {
          fallbackSkippedReason = "LOCAL_DIRTY_OR_UNPUSHED";
          if (finalNotifyText) {
            finalNotifyText = `${finalNotifyText}（本机仓库存在未推送改动，未自动切云端，避免覆盖现场）`;
          }
        } else {
          this.cloudFallbackOriginIds.add(cmd.id);
          const remoteProject =
            cmd.remoteProject ||
            matchedProj?.displayName ||
            cmd.workspaceHint ||
            (cmd.projectKey ? cmd.projectKey.split(/[/:]/).pop() : undefined);
          const fallbackCmd = this.ctx.edgeHub.enqueueCommand({
            targetNodeId: "cloud-hub",
            action: "dispatch_antigravity_new",
            title: cmd.title,
            prompt: cmd.prompt || cmd.summary || cmd.title,
            summary: `由本机失败自动接力重派：${(cmd.prompt || cmd.title).slice(0, 160)}`,
            delegationMode: cmd.delegationMode ?? "fast_fix",
            executionTarget: "antigravity_remote_sandbox",
            ...(remoteProject ? { remoteProject } : {}),
            ...(cmd.projectKey ? { projectKey: cmd.projectKey } : {}),
            ...(cmd.workspaceHint ? { workspaceHint: cmd.workspaceHint } : {}),
          });
          fallbackCommandId = fallbackCmd.id;
          const remoteLaunch = await this.launchOrResumeRemoteSandboxCommand({
            cmdId: fallbackCmd.id,
            mode: "new",
            title: fallbackCmd.title,
            prompt: fallbackCmd.prompt || fallbackCmd.title,
            ...(remoteProject ? { remoteProject } : {}),
            executionMode: cmd.delegationMode === "native_plan" ? "plan" : "accept-edits",
            ...(cmd.projectKey ? { projectKey: cmd.projectKey } : {}),
            ...(cmd.workspaceHint ? { workspaceHint: cmd.workspaceHint } : {}),
          });
          if (remoteLaunch.ok) {
            fallbackLaunched = true;
            const briefReason = cmd.summary ? `（${cmd.summary}）` : "";
            finalNotifyText = `本机未能拉起「${cmd.title}」${briefReason}，已自动改走云端沙盒接力重派。`;
          } else {
            fallbackSkippedReason = remoteLaunch.errorCode ?? "CLOUD_FALLBACK_FAILED";
            const cloudErr = remoteLaunch.message ?? remoteLaunch.errorCode ?? "云端拉起失败";
            finalNotifyText = `本机未能拉起「${cmd.title}」（${cmd.summary || "启动失败"}），自动转云端兜底也失败：${cloudErr}`;
          }
        }
      }
    }

    let deferredToMorning = false;
    let shouldPushNow = false;
    if (finalNotifyText) {
      if (this.ctx.getQuietHoursActive()) {
        const queued = this.recordDeferredOwnerNotice({
          dedupeKey: `edge-ack:${cmd.id}:${input.status}`,
          title: input.status === "failed" ? `研发派单回执：${cmd.title}` : `研发任务完成：${cmd.title}`,
          summary: finalNotifyText,
          actionHint: fallbackLaunched
            ? "云端沙盒已在后台接力执行，等待产出结果即可。"
            : input.status === "failed"
              ? "如需排查本机环境或手动改走云端重派，直接告诉我即可。"
              : "可按需抽检结果或安排下一步。",
          targetRefId: cmd.id,
        });
        deferredToMorning = queued.queued;
      } else {
        shouldPushNow = true;
      }
    }

    return {
      ...ack,
      ...(finalNotifyText ? { ownerNotifyText: finalNotifyText } : {}),
      ...(fallbackCommandId ? { fallbackCommandId } : {}),
      fallbackLaunched,
      ...(fallbackSkippedReason ? { fallbackSkippedReason } : {}),
      deferredToMorning,
      shouldPushNow,
    };
  }

  private async launchOrResumeRemoteSandboxCommand(params: {
    cmdId: string;
    mode: "new" | "resume";
    conversationId?: string;
    title: string;
    prompt: string;
    remoteProject?: string;
    executionMode?: Parameters<AntigravityDispatcher["startNewSession"]>[0]["executionMode"];
    projectKey?: string;
    workspaceHint?: string;
  }) {
    const onBackgroundComplete = (bg: {
      ok: boolean;
      conversationId?: string;
      runState: "paused_needs_decision" | "idle_completed" | "error_blocked";
      summary: string;
      pendingQuestion?: { question: string; options: string[] };
    }) => {
      const convKey = bg.conversationId || params.conversationId || params.cmdId;
      const nextStep = (this.remoteStepSeqByConv.get(convKey) ?? 0) + 1;
      this.remoteStepSeqByConv.set(convKey, nextStep);
      this.ctx.edgeHub.ackCommand(params.cmdId, {
        nodeId: "cloud-hub",
        status: bg.ok ? "completed" : "failed",
        summary: bg.summary,
        ...(bg.conversationId || params.conversationId
          ? { conversationId: bg.conversationId ?? params.conversationId }
          : {}),
      });
      const stopOut = this.ingestDirectSessionStop({
        nodeId: "antigravity-remote",
        conversationId: convKey,
        projectKey: params.projectKey || "remote",
        ...(params.workspaceHint ? { projectDisplayName: params.workspaceHint } : {}),
        title: params.title,
        stepCount: nextStep,
        runState: bg.runState,
        summary: bg.summary,
        ...(bg.pendingQuestion ? { pendingQuestion: bg.pendingQuestion } : {}),
        viewedInWindow: false,
        unviewedGraceMs: 0,
      });
      if (stopOut.ownerDecisionNotifications.length > 0) {
        if (this.ctx.getQuietHoursActive()) {
          for (const card of stopOut.ownerDecisionNotifications) {
            this.recordDeferredOwnerNotice({
              dedupeKey: `remote-stop:${convKey}:${nextStep}`,
              title: `云端研发待拍板：${params.title}`,
              summary: card,
              targetRefId: convKey,
            });
          }
        } else {
          for (const card of stopOut.ownerDecisionNotifications) {
            void this.ctx.opts.notifyOwner?.(card, { urgency: "high", title: "云端研发需拍板" });
          }
        }
      }
    };

    const remoteLaunch =
      params.mode === "resume" && params.conversationId
        ? await this.ctx.dispatcher.resumeSession({
            conversationId: params.conversationId,
            content: params.prompt,
            title: params.title,
            remoteAgent: true,
            ...(params.remoteProject ? { remoteProject: params.remoteProject } : {}),
            ...(params.projectKey ? { projectKey: params.projectKey } : {}),
            ...(params.workspaceHint ? { workspaceHint: params.workspaceHint } : {}),
            ...(params.executionMode ? { executionMode: params.executionMode } : {}),
            backgroundStream: true,
            onBackgroundComplete,
          })
        : await this.ctx.dispatcher.startNewSession({
            prompt: params.prompt,
            title: params.title,
            remoteAgent: true,
            ...(params.remoteProject ? { remoteProject: params.remoteProject } : {}),
            ...(params.projectKey ? { projectKey: params.projectKey } : {}),
            ...(params.workspaceHint ? { workspaceHint: params.workspaceHint } : {}),
            executionMode: params.executionMode ?? "accept-edits",
            backgroundStream: true,
            onBackgroundComplete,
          });

    if (!remoteLaunch.ok) {
      this.ctx.edgeHub.ackCommand(params.cmdId, {
        nodeId: "cloud-hub",
        status: "failed",
        summary: remoteLaunch.message ?? remoteLaunch.errorCode ?? "remote_launch_failed",
      });
      return remoteLaunch;
    }
    const dispatched = this.ctx.getDispatchedConversationIds();
    if (remoteLaunch.launchedAsync) {
      const convId = remoteLaunch.conversationId ?? params.conversationId;
      if (convId) dispatched.add(convId);
      this.ctx.edgeHub.ackCommand(params.cmdId, {
        nodeId: "cloud-hub",
        status: "accepted",
        summary: "已从云端中枢直连拉起 Antigravity Remote 沙盒，后台流式执行中",
        ...(convId ? { conversationId: convId } : {}),
      });
    } else if (remoteLaunch.conversationId) {
      dispatched.add(remoteLaunch.conversationId);
    }
    return remoteLaunch;
  }

  async dispatchDirectorCoding(input: Parameters<StewardDirectorAndEdgeDomain["dispatchEdgeAntigravity"]>[0]) {
    const res = this.dispatchEdgeAntigravity(input);
    if (!res.ok || res.envDecision?.target !== "antigravity_remote_sandbox") {
      return res;
    }
    if (this.ctx.dispatcher.hasRemoteLauncherAvailable()) {
      const cmdId = res.command.id;
      const isResume = input.mode === "resume" && Boolean(input.conversationId);
      const effectiveRemoteProject = res.command.remoteProject ?? res.envDecision.remoteProject;
      const remoteLaunch = await this.launchOrResumeRemoteSandboxCommand({
        cmdId,
        mode: isResume ? "resume" : "new",
        ...(input.conversationId ? { conversationId: input.conversationId } : {}),
        prompt: isResume ? input.prompt : (res.delegationPlan?.clientBriefPrompt ?? input.prompt),
        title: input.title,
        ...(effectiveRemoteProject ? { remoteProject: effectiveRemoteProject } : {}),
        executionMode: res.delegationPlan?.agyMode ?? "accept-edits",
        ...(res.command.projectKey ? { projectKey: res.command.projectKey } : {}),
        ...(res.command.workspaceHint ? { workspaceHint: res.command.workspaceHint } : {}),
      });
      if (!remoteLaunch.ok) {
        const onlineEdge = res.nodes.find((n) => n.online && !isCloudTargetNodeId(n.nodeId));
        if (onlineEdge) {
          const relayCmd = this.ctx.edgeHub.enqueueCommand({
            targetNodeId: onlineEdge.nodeId,
            action: isResume ? "dispatch_antigravity_resume" : "dispatch_antigravity_new",
            title: res.command.title,
            prompt: isResume ? input.prompt : (res.delegationPlan?.clientBriefPrompt ?? input.prompt),
            summary: `云端中枢直发未就绪，自动改由在线节点 ${onlineEdge.nodeId} 拉起 Antigravity Remote`,
            delegationMode: res.delegationPlan?.mode ?? "fast_fix",
            executionTarget: "antigravity_remote_sandbox",
            ...(effectiveRemoteProject ? { remoteProject: effectiveRemoteProject } : {}),
            ...(res.command.projectKey ? { projectKey: res.command.projectKey } : {}),
            ...(res.command.workspaceHint ? { workspaceHint: res.command.workspaceHint } : {}),
            ...(input.conversationId ? { conversationId: input.conversationId } : {}),
          });
          return {
            ...res,
            ok: true,
            command: relayCmd,
            relayedViaEdge: onlineEdge.nodeId,
            remoteLaunch,
            message: `云端中枢直发暂未就绪（${remoteLaunch.message ?? remoteLaunch.errorCode ?? "failed"}），已自动交由在线触手 ${onlineEdge.nodeId} 拉起 Antigravity Remote 云端沙盒（指令号 ${relayCmd.id}）。`,
          };
        }
        return {
          ...res,
          ok: false,
          message: `云端沙盒直发失败（指令号 ${cmdId}）：${remoteLaunch.message ?? remoteLaunch.errorCode ?? "unknown"}`,
          remoteLaunch,
        };
      }
      return {
        ...res,
        message: `已从云端中枢直发「${res.command.title}」至 Antigravity Remote 云端沙盒（指令号 ${cmdId}${remoteLaunch.conversationId ? `，会话 ${remoteLaunch.conversationId.slice(0, 8)}` : ""}）。`,
        remoteLaunch,
      };
    }
    const targetOnline = res.nodes.some((n) => n.nodeId === res.command.targetNodeId && n.online);
    if (!targetOnline) {
      return {
        ...res,
        deferredPendingLauncher: true,
        message: `当前云端中枢尚未挂载 agy 发射器且本机离线，任务已安全暂存队列（指令号 ${res.command.id}），待挂载云端发射器或节点上线后自动拉起。`,
      };
    }
    return res;
  }

  async executeDirectorSynergyOp(subAction: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (subAction === "status") {
      return {
        ok: true,
        remoteLauncherReady: this.ctx.dispatcher.hasRemoteLauncherAvailable(),
        recentCommands: this.summarizeRecentEdgeCommands(15),
        ...this.ctx.directorSynergy.getStatusSnapshot(),
      };
    }
    if (subAction === "respond_pause") {
      const res = this.ctx.directorSynergy.respondToOwnerPause({
        ...(typeof args.pauseId === "string" ? { pauseId: args.pauseId } : {}),
        ownerReply: String(args.replyText ?? ""),
        nowIso: this.ctx.nowIsoFn(),
      });
      if (!res.ok || !res.pause || !res.relayPrompt) return { ...res };
      this.ctx.getDecisionHub()?.invalidateCache();

      const priorCloudCmd = this.ctx.edgeHub
        .listCommands({ limit: 50 })
        .find(
          (c) =>
            c.conversationId === res.pause!.conversationId &&
            (c.targetNodeId === "cloud-hub" || c.executionTarget === "antigravity_remote_sandbox"),
        );
      const isRemotePause =
        Boolean(res.pause.nodeId && /(?:remote|cloud)/i.test(res.pause.nodeId)) ||
        Boolean(priorCloudCmd);

      if (isRemotePause && this.ctx.dispatcher.hasRemoteLauncherAvailable()) {
        const command = this.ctx.edgeHub.enqueueCommand({
          targetNodeId: "cloud-hub",
          action: "dispatch_antigravity_resume",
          title: `拍板续传: ${res.pause.projectDisplayName}`,
          prompt: res.relayPrompt,
          executionTarget: "antigravity_remote_sandbox",
          ...(priorCloudCmd?.remoteProject ? { remoteProject: priorCloudCmd.remoteProject } : {}),
          conversationId: res.pause.conversationId,
          projectKey: res.pause.projectKey,
          workspaceHint: res.pause.projectDisplayName,
        });
        const remoteResume = await this.launchOrResumeRemoteSandboxCommand({
          cmdId: command.id,
          mode: "resume",
          conversationId: res.pause.conversationId,
          title: `拍板续传: ${res.pause.projectDisplayName}`,
          prompt: res.relayPrompt,
          ...(priorCloudCmd?.remoteProject ? { remoteProject: priorCloudCmd.remoteProject } : {}),
          projectKey: res.pause.projectKey,
          workspaceHint: res.pause.projectDisplayName,
        });
        return {
          ...res,
          dispatched: { ok: remoteResume.ok, command, remoteResume },
        };
      }

      const fleetProj = this.ctx.opsDomain().getMergedOpsFleetSnapshot()?.projects.find((p) => p.projectKey === res.pause!.projectKey);
      const targetNodeId = fleetProj?.nodeId || this.ctx.edgeHub.listNodes().find((n) => n.online)?.nodeId || "local-mac";
      const command = this.ctx.edgeHub.enqueueCommand({
        targetNodeId,
        action: "dispatch_antigravity_resume",
        title: `拍板续传: ${res.pause.projectDisplayName}`,
        prompt: res.relayPrompt,
        conversationId: res.pause.conversationId,
        projectKey: res.pause.projectKey,
        workspaceHint: res.pause.projectDisplayName,
      });
      return { ...res, dispatched: { ok: true, command } };
    }
    if (subAction === "correct_proxy") {
      return this.ctx.directorSynergy.recordOwnerProxyCorrection({
        ...(typeof args.conversationId === "string" ? { conversationId: args.conversationId } : {}),
        ...(typeof args.topicKey === "string" ? { topicKey: args.topicKey } : {}),
        ownerFeedback: String(args.replyText ?? "这类分叉以后先请示我"),
        nowIso: this.ctx.nowIsoFn(),
      });
    }
    if (subAction === "respond_completion" || subAction === "approve_release") {
      const res = this.ctx.directorSynergy.respondToCompletionReview({
        ...(typeof args.reviewId === "string" ? { reviewId: args.reviewId } : typeof args.releaseId === "string" ? { reviewId: args.releaseId } : {}),
        ownerReply: String(args.replyText ?? (args.approve === false ? "打回修改" : "1")),
        nowIso: this.ctx.nowIsoFn(),
      });
      if (!res.ok || !res.review) return { ...res };
      this.ctx.getDecisionHub()?.invalidateCache();
      const rev = res.review;
      if (res.action === "confirmed") {
        const nowIso = this.ctx.nowIsoFn();
        const fleetProj = this.ctx.opsDomain().getMergedOpsFleetSnapshot()?.projects.find((p) => p.projectKey === rev.projectKey);
        const targetNodeId = rev.nodeId && !isCloudTargetNodeId(rev.nodeId) ? rev.nodeId : fleetProj?.nodeId || "local-mac";
        const confirmCmd = this.ctx.edgeHub.enqueueCommand({
          targetNodeId,
          action: "confirm_repo_status",
          title: `确认 STATUS.md: ${rev.projectDisplayName}`,
          projectKey: rev.projectKey,
          workspaceHint: rev.projectDisplayName,
        });
        let localConfirmed = false;
        let extraTodos: string[] = [];
        const localRoot = this.ctx.getAuthorizedProjectRoots().find(
          (r) => r.projectKey === rev.projectKey || r.displayName.toLowerCase() === rev.projectDisplayName.toLowerCase(),
        );
        if (localRoot) {
          const cf = confirmRepoStatusMarkdownFile(localRoot.rootPath, { confirmedBy: "owner@wechat", confirmedAtIso: nowIso });
          localConfirmed = cf.ok;
          extraTodos = cf.extractedHumanTodos;
        }
        const mergedTodos = Array.from(new Set([...rev.extractedHumanTodos, ...extraTodos]));
        const importedCount = this.importConfirmedHumanTodos(rev.projectDisplayName, mergedTodos, nowIso);
        this.ctx.getPendingConfirmedStatusProjects().add(rev.projectKey);
        return {
          ...res,
          confirmCommandId: confirmCmd.id,
          localConfirmed,
          importedTodosCount: importedCount,
          message: `已确认「${rev.projectDisplayName}」STATUS.md${importedCount > 0 ? `，并记入 ${importedCount} 条真人待办` : ""}。`,
        };
      }
      if (res.relayPrompt) {
        const isRemote = Boolean(rev.nodeId && /(?:remote|cloud)/i.test(rev.nodeId));
        const command = this.ctx.edgeHub.enqueueCommand({
          targetNodeId: isRemote && this.ctx.dispatcher.hasRemoteLauncherAvailable() ? "cloud-hub" : (rev.nodeId || "local-mac"),
          action: "dispatch_antigravity_resume",
          title: `验收返工: ${rev.projectDisplayName}`,
          prompt: res.relayPrompt,
          ...(isRemote ? { executionTarget: "antigravity_remote_sandbox" as const } : {}),
          conversationId: rev.conversationId,
          projectKey: rev.projectKey,
          workspaceHint: rev.projectDisplayName,
        });
        return {
          ...res,
          dispatched: { ok: true, command },
          message: `已将修改意见发回「${rev.projectDisplayName}」原会话继续调整。`,
        };
      }
      return { ...res };
    }
    if (subAction === "audit_closeout") {
      const repos = Array.isArray(args.repos) ? args.repos : [];
      return { ok: true, ...auditMultiRepoCloseout(repos as Parameters<typeof auditMultiRepoCloseout>[0]) };
    }
    return { ok: false, errorCode: `UNKNOWN_DIRECTOR_SUBACTION:${subAction}` };
  }

  private getAllowedConnectedParentRoots(): string[] {
    const rawEnv = String(process.env.SUGENT_PROJECTS_DIRS ?? "")
      .split(/[:,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawEnv.length > 0) return rawEnv.map((p) => path.resolve(p));
    return [path.join(this.ctx.homeDir, "Projects"), path.join(this.ctx.homeDir, "Documents", "Lean-Digital")];
  }

  syncLocalConnectedFolders(): void {
    const nodeId = this.ctx.opts.nodeId ?? "local-mac";
    const found = scanParentRootsForCandidateFolders(this.getAllowedConnectedParentRoots(), nodeId, this.ctx.nowIsoFn());
    if (found.length > 0) {
      this.ctx.connectedFolders.ingestNodeFolders(nodeId, found, this.ctx.nowIsoFn());
    }
  }

  getConnectedFoldersSnapshot() {
    this.syncLocalConnectedFolders();
    return this.ctx.connectedFolders.getSnapshot();
  }

  toggleConnectedFolder(folderId: string, active: boolean) {
    this.syncLocalConnectedFolders();
    return this.ctx.connectedFolders.toggleFolder(folderId, active);
  }

  async previewConnectedFolderFile(input: { folderId: string; relativePath: string }): Promise<Record<string, unknown>> {
    this.syncLocalConnectedFolders();
    const folder = this.ctx.connectedFolders.getFolder(input.folderId);
    if (!folder) return { ok: false, errorCode: "FOLDER_NOT_FOUND", message: "未找到该本地文件夹" };
    if (!folder.active) return { ok: false, errorCode: "FOLDER_NOT_ACTIVE", message: "请先勾选激活该文件夹" };
    if (folder.rootPath && fs.existsSync(folder.rootPath)) {
      return readConnectedFolderFileLocally(folder.rootPath, input.relativePath);
    }
    const existing = this.ctx.edgeHub
      .listCommands({ targetNodeId: folder.nodeId, limit: 30 })
      .reverse()
      .find((c) => c.action === "read_connected_folder_file" && c.folderId === folder.folderId && c.relativePath === input.relativePath && c.status === "completed" && typeof c.docContent === "string");
    if (existing) {
      return { ok: true, relativePath: input.relativePath, content: existing.docContent, truncated: false, cached: true };
    }
    const cmd = this.ctx.edgeHub.enqueueCommand({
      targetNodeId: folder.nodeId,
      action: "read_connected_folder_file",
      title: `预览文件: ${input.relativePath}`,
      folderId: folder.folderId,
      relativePath: input.relativePath,
    });
    return { ok: false, queuedForEdge: true, commandId: cmd.id, errorCode: "PENDING_EDGE_FETCH", message: `已向 ${folder.nodeId} 发起读取，请约 15 秒后再次点开查看。` };
  }

  async writeConnectedFolderDoc(input: { folderId: string; relativePath: string; content: string; summary?: string }): Promise<Record<string, unknown>> {
    this.syncLocalConnectedFolders();
    const folder = this.ctx.connectedFolders.getFolder(input.folderId);
    if (!folder) return { ok: false, errorCode: "FOLDER_NOT_FOUND", message: "未找到对应 Connected Folder" };
    if (!folder.active) return { ok: false, errorCode: "FOLDER_NOT_ACTIVE", message: "请先在看板 Connected Folders 中激活该目录" };

    const cls = classifyConnectedFolderWriteTarget(input.relativePath, folder.isGitRepo);
    if (cls.policy === "deny_sensitive") {
      this.ctx.recordRedlineAudit({ redlineId: "R1_ENVELOPE_0O400", action: "blocked", reason: cls.reason, surface: "connected_folders" });
      return { ok: false, errorCode: cls.reason || "SENSITIVE_FILE_BLOCKED", message: "触发安全护栏：禁止直写敏感或脚本文件" };
    }
    if (cls.policy === "delegate_antigravity") {
      const delegated = await this.dispatchDirectorCoding({
        projectQuery: folder.displayName,
        workspaceHint: folder.displayName,
        targetNodeId: folder.nodeId,
        title: input.summary || `按门禁修改 ${input.relativePath}`,
        prompt: `请在目录 ${folder.relativeName} 中修改 ${input.relativePath} 并跑通校验：\n${input.summary || ""}\n\n期望更新内容参考：\n${input.content.slice(0, 6000)}`,
      });
      return { ok: Boolean(delegated.ok ?? true), delegatedToAntigravity: true, policyReason: cls.reason, delegated };
    }

    if (folder.rootPath && fs.existsSync(folder.rootPath)) {
      const snapDir = path.join(this.ctx.stewardDir, "folder-snapshots");
      const out = applyConnectedFolderDocWriteLocally({
        folderRoot: folder.rootPath,
        folderId: folder.folderId,
        nodeId: folder.nodeId,
        displayName: folder.displayName,
        relativePath: input.relativePath,
        content: input.content,
        summary: input.summary,
        snapshotDir: snapDir,
        nowIso: this.ctx.nowIsoFn(),
      });
      if (!out.ok) return out;
      this.ctx.connectedFolders.recordSnapshot(out.snapshot);
      this.ctx.connectedFolders.ingestNodeFolders(folder.nodeId, [{ ...folder, sampleFiles: listConnectedFolderFilesLocally(folder.rootPath, 30) }], this.ctx.nowIsoFn());
      return { ok: true, localImmediate: true, snapshot: out.snapshot };
    }

    const nodeOnline = this.ctx.edgeHub.listNodes().some((n) => n.nodeId === folder.nodeId && n.online);
    const cmd = this.ctx.edgeHub.enqueueCommand({
      targetNodeId: folder.nodeId,
      action: "write_connected_folder_doc",
      title: `修改文档: ${input.relativePath}`,
      summary: input.summary || `修改 ${folder.displayName}/${input.relativePath}`,
      folderId: folder.folderId,
      relativePath: input.relativePath,
      docContent: input.content,
    });
    this.ctx.connectedFolders.recordPendingWrite({
      queueId: `pq-${cmd.id}`,
      commandId: cmd.id,
      folderId: folder.folderId,
      nodeId: folder.nodeId,
      relativePath: input.relativePath,
      summary: input.summary || `修改 ${input.relativePath}`,
      queuedAtIso: this.ctx.nowIsoFn(),
      status: nodeOnline ? "dispatched" : "queued_offline",
    });
    return {
      ok: true,
      queuedForEdge: true,
      nodeOnline,
      commandId: cmd.id,
      message: nodeOnline ? `已下发 ${folder.nodeId} 修改文档。` : `${folder.nodeId} 当前休眠/离线，已入待唤醒队列（开盖自动执行并回执）。`,
    };
  }

  async undoConnectedFolderSnapshot(snapshotId: string): Promise<Record<string, unknown>> {
    const snap = this.ctx.connectedFolders.getSnapshot().recentSnapshots.find((s) => s.snapshotId === snapshotId);
    if (!snap) return { ok: false, errorCode: "SNAPSHOT_NOT_FOUND", message: "未找到可回滚快照" };
    if (snap.revertedAtIso) return { ok: false, errorCode: "ALREADY_REVERTED", message: "该快照已回滚" };
    const folder = this.ctx.connectedFolders.getFolder(snap.folderId);
    if (folder?.rootPath && fs.existsSync(folder.rootPath)) {
      const snapDir = path.join(this.ctx.stewardDir, "folder-snapshots");
      const allowed = [...this.getAllowedConnectedParentRoots(), path.dirname(folder.rootPath)];
      const res = undoConnectedFolderSnapshotLocally({ snapshotDir: snapDir, snapshotId, allowedRoots: allowed, nowIso: this.ctx.nowIsoFn() });
      if (!res.ok) return res;
      this.ctx.connectedFolders.markSnapshotReverted(snapshotId, res.snapshot.revertedAtIso);
      this.ctx.connectedFolders.ingestNodeFolders(folder.nodeId, [{ ...folder, sampleFiles: listConnectedFolderFilesLocally(folder.rootPath, 30) }], this.ctx.nowIsoFn());
      return { ok: true, localImmediate: true, snapshot: res.snapshot };
    }
    const cmd = this.ctx.edgeHub.enqueueCommand({
      targetNodeId: snap.nodeId,
      action: "undo_connected_folder_snapshot",
      title: `回滚快照: ${snap.relativePath}`,
      folderId: snap.folderId,
      relativePath: snap.relativePath,
      snapshotId,
    });
    return { ok: true, queuedForEdge: true, commandId: cmd.id, message: `已向 ${snap.nodeId} 下发一键回滚指令。` };
  }
}