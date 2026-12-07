import crypto from "node:crypto";
import path from "node:path";
import type { AdaptiveRoutingDashboardSnapshot } from "../adaptive-router.js";
import type { AirTokenOpsToolInput } from "../airtoken-ops-bridge.js";
import { resolveActiveDshSkillDirs, type SkillCandidateSummary } from "../knowledge-graph.js";
import type { ModelTier } from "../model-catalog.js";
import type { ProviderSyncResult } from "../model-pool-sync.js";
import type { OpsPublicConciergeDecision } from "../ops-bridge-client.js";
import { isConsciousOverrideConfirmation } from "../panoramic-confidant.js";
import { evaluateCapabilityAndPolicyPreflight, type UnifiedPreflightInput, type UnifiedPreflightVerdict } from "../policy-and-preflight-kernel.js";
import { MAX_MORNING_DIGEST_ITEMS } from "../autonomous-initiative-loop.js";
import { matchActiveDuoProtectedWindow, scanLedgerImbalances, type OwnerFlowContext, type ProactiveCandidate } from "../proactive-cadence.js";
import type { GardenerCycleOutput } from "../memory-gardener.js";
import type { RoutingOperatingMode, RoutingStrategyPreset } from "../routing-experience-store.js";
import { quarantineSelfEvolutionArtifact } from "../self-evolution.js";
import type { SimEditAttempt } from "../self-improvement-memory.js";
import { detectLoyalDissentSignal } from "../silicon-identity-core.js";
import type { CallerAccessDomain, CommitmentItem, TrustTier } from "../stewardship-ledger.js";
import type { ModelRole } from "../types.js";
import { ownerWallClock } from "../owner-timezone.js";
import type { StewardHostCoreContext, StewardWorkbenchSnapshot } from "./types.js";

export class StewardPolicyAndDshFleetDomain {
  constructor(private readonly ctx: StewardHostCoreContext) {}

  async syncModelPool(opts?: { providerId?: string; force?: boolean }): Promise<ProviderSyncResult[]> {
    if (opts?.providerId) return [await this.ctx.modelPoolSync.syncProvider(opts.providerId, { force: opts.force })];
    return (await this.ctx.modelPoolSync.syncAllEnabled({ force: opts?.force })).results;
  }

  getRoutingDashboard(): AdaptiveRoutingDashboardSnapshot {
    return this.ctx.adaptiveRouter.getDashboardSnapshot();
  }

  updateRoutingPolicy(patch: {
    strategy?: RoutingStrategyPreset;
    mode?: RoutingOperatingMode;
    pinnedModel?: string | null;
    blockedModels?: string[];
    unblockModel?: string;
    resetBoosts?: boolean;
    directive?: string;
  }) {
    const hasDirectPatch =
      patch.strategy !== undefined ||
      patch.mode !== undefined ||
      patch.pinnedModel !== undefined ||
      patch.blockedModels !== undefined ||
      patch.unblockModel !== undefined ||
      patch.resetBoosts !== undefined;
    if (hasDirectPatch) this.ctx.routingExperience.updatePolicy(patch);
    if (patch.directive) {
      const known = this.ctx.modelPoolSync.listChatCandidates().map((e) => e.targetId);
      const res = this.ctx.routingExperience.applyNaturalLanguageDirective(patch.directive, known);
      return { ...res, dashboard: this.getRoutingDashboard() };
    }
    return { matched: true, policy: this.ctx.routingExperience.getPolicy(), dashboard: this.getRoutingDashboard() };
  }

  flagModelSwitchOnSim(role: ModelRole, prevModelId: string, nextModelId: string): SimEditAttempt[] {
    return this.ctx.simStore.flagOnModelSwitch(role, prevModelId, nextModelId, this.ctx.nowIsoFn());
  }

  quarantineDomainPack(packId: string, reason: string): void {
    this.ctx.simStore.quarantineDomainPack(packId, reason, this.ctx.nowIsoFn());
  }

  restoreDomainPack(packId: string): boolean {
    return this.ctx.simStore.restoreDomainPack(packId, this.ctx.nowIsoFn());
  }

  scanCadence(input: {
    quietHoursActive?: boolean;
    calibrationDue?: boolean;
    injectCollisionDemo?: boolean;
    callerDomain?: CallerAccessDomain;
  } = {}): {
    emitNow: ProactiveCandidate[];
    holdForBoundary?: ProactiveCandidate[];
    foldToMorningDigest: ProactiveCandidate[];
    suppressedIds: string[];
    workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.ctx.nowIsoFn();
    const dateKey = this.ctx.currentDateKey(nowIso);
    const { scan, fleetEvents } = this.ctx.scanAntigravity();
    const allFleet = [...scan.cadenceEvents, ...fleetEvents];
    if (input.injectCollisionDemo) {
      const sampleProj = scan.sessions[0]?.projectKey ?? "repo:workspace/demo";
      allFleet.unshift({
        id: `demo-red-${crypto.randomBytes(2).toString("hex")}`,
        dedupeKey: `demo_red_collision:${sampleProj}:${dateKey}`,
        kind: "red_collision",
        projectKey: sampleProj,
        nodeId: "remote-vps",
        summary: `远端节点正在同分支 main 并发修改 ${sampleProj}`,
        actionHint: "暂停本机写操作或切独立 worktree 分支避免冲突",
        urgency: "urgent",
        updatedAtIso: nowIso,
      });
    }
    const candidates = scanLedgerImbalances(this.ctx.ledger.snapshotForCaller("owner_private"), nowIso, {
      ...(input.calibrationDue ? { calibrationDue: true } : {}),
      fleetPulses: allFleet,
    });
    const gated = this.ctx.budgetGate.evaluateAndRecord(candidates, dateKey, Boolean(input.quietHoursActive ?? this.ctx.getQuietHoursActive()), {
      nowIso,
      duoProtectedAnchors: this.ctx.memoryDomain().getOwnerDuoAnchors(),
    });
    this.ctx.setLastCadenceScan({ atIso: nowIso, emitNow: gated.emitNow, foldToMorningDigest: gated.foldToMorningDigest, suppressedIds: gated.suppressedIds });
    return {
      emitNow: gated.emitNow,
      holdForBoundary: gated.holdForBoundary ?? [],
      foldToMorningDigest: gated.foldToMorningDigest,
      suppressedIds: gated.suppressedIds,
      workbench: this.ctx.getWorkbench(input.callerDomain ?? "owner_private"),
    };
  }

  drainMorning(input: { nextDateKey?: string; callerDomain?: CallerAccessDomain } = {}): {
    emitNow: ProactiveCandidate[];
    supersededIds: string[];
    workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.ctx.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const targetDateKey = input.nextDateKey?.trim() || new Date(nowMs + 86_400_000).toISOString().slice(0, 10);
    const closedCommitIds = new Set(
      this.ctx.ledger.snapshotForCaller("owner_private").commitments.filter((c) => c.status === "closed" || c.status === "superseded").map((c) => c.id),
    );
    const { scan } = this.ctx.scanAntigravity();
    const supersededConvIds = new Set(scan.sessions.filter((s) => s.superseded).map((s) => s.conversationId));
    const drained = this.ctx.budgetGate.drainMorningDigest(targetDateKey, (c) => {
      const ref = c.targetRefId ?? "";
      return closedCommitIds.has(ref) || supersededConvIds.has(ref);
    });
    const boundedMorning = this.ctx.autonomousLoop.composeBoundedMorningDigest(drained.emitNow, nowIso);
    this.ctx.setLastMorningDrain({ atIso: nowIso, dateKey: targetDateKey, emitNow: boundedMorning.emitNow, supersededIds: drained.supersededIds });
    return { emitNow: boundedMorning.emitNow, supersededIds: drained.supersededIds, workbench: this.ctx.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  evaluateFlowCadence(input: { flow: OwnerFlowContext; quietHoursActive?: boolean; calibrationDue?: boolean; callerDomain?: CallerAccessDomain }): {
    emitNow: ProactiveCandidate[];
    holdForBoundary: ProactiveCandidate[];
    foldToMorningDigest: ProactiveCandidate[];
    suppressedIds: string[];
    workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.ctx.nowIsoFn();
    const dateKey = this.ctx.currentDateKey(nowIso);
    const { scan, fleetEvents } = this.ctx.scanAntigravity();
    const candidates = scanLedgerImbalances(this.ctx.ledger.snapshotForCaller("owner_private"), nowIso, {
      ...(input.calibrationDue ? { calibrationDue: true } : {}),
      fleetPulses: [...scan.cadenceEvents, ...fleetEvents],
    });
    const duoProtectedAnchors = input.flow.duoProtectedAnchors ?? this.ctx.memoryDomain().getOwnerDuoAnchors();
    const res = this.ctx.budgetGate.evaluateFlowAndRecord(
      candidates,
      dateKey,
      Boolean(input.quietHoursActive ?? this.ctx.getQuietHoursActive()),
      { ...input.flow, duoProtectedAnchors },
      nowIso,
    );
    return { emitNow: res.emitNow, holdForBoundary: res.holdForBoundary, foldToMorningDigest: res.foldToMorningDigest, suppressedIds: res.suppressedIds, workbench: this.ctx.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  async retryLastTurnStronger(callerDomain: CallerAccessDomain = "owner_private") {
    const prev = this.ctx.getLastRouteTurn();
    if (!prev) return { ok: false as const, errorCode: "NO_PREVIOUS_TURN", workbench: this.ctx.getWorkbench(callerDomain) };
    this.ctx.adaptiveRouter.recordAttemptOutcome({ decisionId: prev.decisionId, targetId: prev.targetId, archetype: prev.archetype, ok: false, signalSource: "explicit_retry_stronger" });
    const tierUp: ModelTier = prev.tier === "fast" ? "balanced" : prev.tier === "balanced" ? "frontier" : "reasoning";
    const plan = this.ctx.adaptiveRouter.planRoute({ role: "steward", text: prev.text, excludeTargetIds: [prev.targetId], forceMinTier: tierUp });
    if (!plan) return { ok: false as const, errorCode: "NO_UPGRADE_TARGET", workbench: this.ctx.getWorkbench(callerDomain) };
    this.ctx.setLastRouteTurn({ ...prev, decisionId: plan.decisionId, targetId: plan.primary.targetId, tier: plan.primary.tier, atMs: Date.now() });
    const convRes = await this.ctx.converseDeterministic({ text: prev.text, callerDomain, channel: prev.channel });
    return {
      ok: true as const,
      intent: convRes.intent,
      reply: convRes.reply,
      modelUsed: plan.primary.rawModelId,
      workbench: convRes.workbench,
    };
  }

  drainFlowBoundary(input: { callerDomain?: CallerAccessDomain } = {}): {
    emitNow: ProactiveCandidate[];
    supersededIds: string[];
    workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.ctx.nowIsoFn();
    const dateKey = this.ctx.currentDateKey(nowIso);
    const closedCommitIds = new Set(
      this.ctx.ledger
        .snapshotForCaller("owner_private")
        .commitments.filter((c) => c.status === "closed" || c.status === "superseded")
        .map((c) => c.id),
    );
    const { scan } = this.ctx.scanAntigravity();
    const supersededConvIds = new Set(scan.sessions.filter((s) => s.superseded).map((s) => s.conversationId));
    const drained = this.ctx.budgetGate.drainBoundaryQueueForDate(dateKey, (c) => {
      const ref = c.targetRefId ?? "";
      return closedCommitIds.has(ref) || supersededConvIds.has(ref);
    });
    return {
      emitNow: drained.emitNow,
      supersededIds: drained.supersededIds,
      workbench: this.ctx.getWorkbench(input.callerDomain ?? "owner_private"),
    };
  }

  getHotUpdateStatus(): Record<string, unknown> {
    return this.ctx.opts.hotUpdatePort?.getStatus() ?? { supervised: false };
  }

  triggerHotReloadUi(file?: string): Record<string, unknown> {
    return this.ctx.opts.hotUpdatePort?.reloadUi(file) ?? { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
  }

  async triggerHotReloadCore(opts?: { reason?: string }): Promise<Record<string, unknown>> {
    if (!this.ctx.opts.hotUpdatePort) return { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
    return this.ctx.opts.hotUpdatePort.reloadCore(opts);
  }

  async stageHotBundle(bundleBase64: string, opts?: { allowUnsigned?: boolean }): Promise<Record<string, unknown>> {
    if (!this.ctx.opts.hotUpdatePort) return { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
    return this.ctx.opts.hotUpdatePort.stageBundle(bundleBase64, opts);
  }

  async rollbackHotSlot(): Promise<Record<string, unknown>> {
    if (!this.ctx.opts.hotUpdatePort) return { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
    return this.ctx.opts.hotUpdatePort.rollbackSlot();
  }

  async factoryResetHotSlot(): Promise<Record<string, unknown>> {
    if (!this.ctx.opts.hotUpdatePort) return { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
    return this.ctx.opts.hotUpdatePort.factoryReset();
  }

  async executeHotUpdateAction(input: {
    action: "status" | "reload_ui" | "reload_core" | "rollback" | "factory_reset";
    file?: string;
    reason?: string;
  }): Promise<Record<string, unknown>> {
    if (input.action === "status") return this.getHotUpdateStatus();
    if (input.action === "reload_ui") return this.triggerHotReloadUi(input.file);
    if (input.action === "reload_core") return this.triggerHotReloadCore({ reason: input.reason });
    if (input.action === "rollback") return this.rollbackHotSlot();
    if (input.action === "factory_reset") return this.factoryResetHotSlot();
    return { ok: false, error: `UNKNOWN_ACTION:${String(input.action)}` };
  }

  listSkillCandidates(threshold = 3): { ok: true; candidates: SkillCandidateSummary[]; skillsRootDir: string } {
    const skillsRootDir = path.join(this.ctx.opts.dataDir, "skills");
    return {
      ok: true,
      candidates: this.ctx.kg.listSkillCandidates({ threshold }),
      skillsRootDir,
    };
  }

  evaluatePreflight(
    input: Omit<UnifiedPreflightInput, "trustTier" | "budgetStatus" | "cadenceState" | "nowIso" | "capabilities"> & {
      trustTier?: TrustTier;
      capabilities?: Partial<UnifiedPreflightInput["capabilities"]>;
      nowIso?: string;
    },
  ): UnifiedPreflightVerdict {
    const nowIso = input.nowIso ?? this.ctx.nowIsoFn();
    const ledgerSnap = this.ctx.ledger.snapshotForCaller("owner_private");
    const ownerRel = ledgerSnap.relationships.find((r) => r.subjectType === "owner_trust");
    const trustTier = input.trustTier ?? ownerRel?.trustTier ?? "L1_whisper_prompt";
    const budgetStatus = this.ctx.opts.localBudgets?.getBotBudgetStatus(
      "default",
      Date.parse(nowIso) || Date.now(),
    ) ?? {
      enabled: false,
      lowReserve: false,
      exhausted: false,
    };
    const hasLiveLlmEndpoint = input.capabilities?.hasLiveLlmEndpoint ?? this.ctx.hasLiveLlmEndpoint();
    const onlineLocal = this.ctx.edgeHub.listNodes().some((n) => n.online);
    const remoteAvailable = this.ctx.dispatcher.hasRemoteLauncherAvailable();
    return evaluateCapabilityAndPolicyPreflight({
      ...input,
      trustTier,
      budgetStatus,
      cadenceState: { quietHoursActive: this.ctx.getQuietHoursActive() },
      capabilities: {
        modeNoneOffline: input.capabilities?.modeNoneOffline ?? !hasLiveLlmEndpoint,
        hasLiveLlmEndpoint,
        searchAvailable: input.capabilities?.searchAvailable ?? false,
        remoteAgyAvailable: input.capabilities?.remoteAgyAvailable ?? remoteAvailable,
        localNodeOnline: input.capabilities?.localNodeOnline ?? onlineLocal,
        ...input.capabilities,
      },
      nowIso,
    });
  }

  decideSkillCandidate(input: {
    nodeId: string;
    decision: "approve" | "reject";
    maxActiveSkills?: number;
    threshold?: number;
  }): {
    ok: boolean;
    nodeId: string;
    decision: "approve" | "reject";
    crystallizedPaths: string[];
    candidates: SkillCandidateSummary[];
  } {
    const nodeId = String(input.nodeId ?? "").trim();
    const ok =
      input.decision === "approve"
        ? this.ctx.kg.approveSkillCandidate(nodeId)
        : this.ctx.kg.rejectSkillCandidate(nodeId);
    const skillsRootDir = path.join(this.ctx.opts.dataDir, "skills");
    const crystalOpts = {
      gated: true,
      maxActiveSkills: input.maxActiveSkills ?? 12,
      threshold: input.threshold ?? 3,
    };
    const crystallizedPaths = ok ? this.ctx.kg.crystallizeSkillsToDir(skillsRootDir, crystalOpts) : [];
    if (ok) {
      for (const dshDir of resolveActiveDshSkillDirs(this.ctx.opts.dataDir, this.ctx.opts.listBotIds?.() ?? ["default"])) {
        if (path.resolve(dshDir) !== path.resolve(skillsRootDir)) {
          this.ctx.kg.crystallizeSkillsToDir(dshDir, crystalOpts);
        }
      }
      if (input.decision === "reject") {
        const nowIso = this.ctx.nowIsoFn();
        const problemId = `skill:${nodeId}`;
        const prevRejected = this.ctx.simStore
          .listClusters()
          .find((c) => c.problemId === problemId)
          ?.attempts.filter((a) => !a.accepted).length ?? 0;
        const attemptId = `sim-skill-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
        this.ctx.simStore.recordAttempt(
          { problemId, title: `技能候选驳回: ${nodeId}` },
          {
            attemptId,
            roundId: attemptId,
            atIso: nowIso,
            artifactKind: "skill_md",
            artifactPathOrId: nodeId,
            portabilityClass: "threshold_tunable",
            rationale: `Owner rejected crystallized skill ${nodeId}`,
            hypothesis: "Crystallized workflow candidate",
            accepted: false,
            revalidationStatus: "verified",
            outcomeDelta: { predictedOutcomes: ["owner_approval"], fixed: [], missed: ["owner_rejected"], ownerRejectedCount: prevRejected + 1, regressionDetected: false },
            provenance: { modelRole: "steward", resolvedModelId: this.ctx.resolveLiveRoleEndpoint("steward")?.model || "deterministic" },
          },
        );
        const reg = this.ctx.simStore.evaluateRegression(attemptId, nowIso);
        if (reg?.shouldQuarantine) {
          const skillSlug = nodeId.replace(/^wf:/, "");
          quarantineSelfEvolutionArtifact(this.ctx.opts.dataDir, { kind: "skill", idOrName: skillSlug, reason: reg.reason, simAttemptId: attemptId, skillsRootDir, atIso: nowIso });
          try {
            this.ctx.ledger.addGuardrail({ partition: "work_project", kind: "tombstone", statement: reg.tombstoneStatement, evidenceSource: `sim:${attemptId}` }, nowIso);
          } catch {
            /* ignore duplicate/invalid */
          }
        }
      }
    }
    return {
      ok,
      nodeId,
      decision: input.decision,
      crystallizedPaths,
      candidates: this.ctx.kg.listSkillCandidates({ threshold: input.threshold ?? 3 }),
    };
  }

  runScheduledPulse(input: {
    nowMs?: number;
    forceMorningDrain?: boolean;
    drainBoundary?: boolean;
    forceGardener?: boolean;
    gardenerIntervalMs?: number;
  } = {}): {
    atIso: string;
    dateKey: string;
    scan: { emitNow: ProactiveCandidate[]; foldToMorningDigest: ProactiveCandidate[]; suppressedIds: string[] };
    morningDrain?: { emitNow: ProactiveCandidate[]; supersededIds: string[] };
    boundaryDrain?: { emitNow: ProactiveCandidate[]; supersededIds: string[] };
    gardener?: GardenerCycleOutput;
    unsnoozedWakeups?: CommitmentItem[];
    dueExactWakeups?: CommitmentItem[];
  } {
    const nowMs = input.nowMs ?? (Date.parse(this.ctx.nowIsoFn()) || Date.now());
    const atIso = new Date(nowMs).toISOString();
    const wall = ownerWallClock(nowMs, this.ctx.ownerTimeZone);
    const dateKey = wall.dateKey;
    const localDateKey = wall.dateKey;
    const localHour = wall.hour;
    const state = this.ctx.hostStore.loadPulseState(this.ctx.pulseStatePath);
    const unsnoozedWakeups = this.ctx.opsDomain().unsnoozeDueCommitments({ nowIso: atIso, localDateKey });
    const wakeupIds = new Set(unsnoozedWakeups.map((w) => w.id));
    const exactCheck = this.ctx.opsDomain().collectDueExactOpenCommitments(nowMs, new Set(state.notifiedExactWakeups ?? []));
    const dueExactWakeups = exactCheck.items.filter((c) => !wakeupIds.has(c.id));
    if (exactCheck.wakeupKeys.length > 0) {
      const merged = new Set([...(state.notifiedExactWakeups ?? []), ...exactCheck.wakeupKeys]);
      state.notifiedExactWakeups = [...merged].slice(-100);
    }

    let morningDrain: { emitNow: ProactiveCandidate[]; supersededIds: string[] } | undefined;
    const inMorningWindow = localHour >= 7 && localHour < 11;
    if (input.forceMorningDrain || (inMorningWindow && state.lastMorningDateKey !== localDateKey)) {
      const drained = this.drainMorning({ nextDateKey: localDateKey });
      morningDrain = { emitNow: [...drained.emitNow], supersededIds: drained.supersededIds };
      state.lastMorningDateKey = localDateKey;
    }

    let boundaryDrain: { emitNow: ProactiveCandidate[]; supersededIds: string[] } | undefined;
    const windowCheckIso = input.nowMs !== undefined ? atIso : this.ctx.nowIsoFn();
    const inDuoProtectedWindow = matchActiveDuoProtectedWindow(
      windowCheckIso,
      this.ctx.memoryDomain().getOwnerDuoAnchors(),
    ).active;
    if (input.drainBoundary !== false && !this.ctx.getQuietHoursActive() && !inDuoProtectedWindow) {
      const bDrained = this.drainFlowBoundary();
      if (bDrained.emitNow.length > 0 || bDrained.supersededIds.length > 0) {
        boundaryDrain = { emitNow: bDrained.emitNow, supersededIds: bDrained.supersededIds };
      }
    }

    const scanned = this.scanCadence();
    if (morningDrain && wakeupIds.size > 0) {
      const whisperTail = morningDrain.emitNow.filter((c) => c.kind === "curiosity_whisper");
      const regularItems = morningDrain.emitNow.filter((c) => c.kind !== "curiosity_whisper");
      const seenKeys = new Set(morningDrain.emitNow.map((c) => c.dedupeKey));
      for (const cand of [...scanned.emitNow, ...scanned.foldToMorningDigest]) {
        if (cand.targetRefId && wakeupIds.has(cand.targetRefId) && !seenKeys.has(cand.dedupeKey)) {
          regularItems.push(cand);
          seenKeys.add(cand.dedupeKey);
        }
      }
      const regularCap = whisperTail.length > 0 ? MAX_MORNING_DIGEST_ITEMS - 1 : MAX_MORNING_DIGEST_ITEMS;
      morningDrain.emitNow = [...regularItems.slice(0, regularCap), ...whisperTail.slice(0, 1)];
    }
    const scan = {
      emitNow: scanned.emitNow,
      foldToMorningDigest: scanned.foldToMorningDigest,
      suppressedIds: scanned.suppressedIds,
    };

    let gardener: GardenerCycleOutput | undefined;
    const gardenerIntervalMs = Math.max(60_000, input.gardenerIntervalMs ?? 7 * 86_400_000);
    if (input.forceGardener || !state.lastGardenerAtMs || nowMs - state.lastGardenerAtMs >= gardenerIntervalMs) {
      gardener = this.ctx.memoryDomain().runGardener({ prevSurpriseMomentum: state.prevSurpriseMomentum ?? 0 });
      state.lastGardenerAtMs = nowMs;
      state.prevSurpriseMomentum = gardener.driftReport.surpriseMomentum;
    }

    this.ctx.hostStore.savePulseState(state);
    return {
      atIso,
      dateKey,
      scan,
      ...(morningDrain ? { morningDrain } : {}),
      ...(boundaryDrain ? { boundaryDrain } : {}),
      ...(gardener ? { gardener } : {}),
      ...(unsnoozedWakeups.length > 0 ? { unsnoozedWakeups } : {}),
      ...(dueExactWakeups.length > 0 ? { dueExactWakeups } : {}),
    };
  }

  async executeDshStewardFleetOp(params: {
    botId?: string;
    conversationId?: string;
    isGroup?: boolean;
    isObserveRule?: boolean;
    op: string;
    args?: Record<string, unknown>;
  }): Promise<Record<string, unknown>> {
    if (params.isGroup) {
      return { ok: false, errorCode: "OWNER_PRIVATE_ONLY", error: "steward_fleet 仅限主理人私聊会话调用" };
    }
    const op = String(params.op ?? "overview").trim();
    const args = params.args ?? {};
    if (op === "overview") {
      const refreshed = await this.ctx.opsDomain().refreshRemoteOpsSnapshot().catch(() => ({ ok: false, configured: false, snapshot: undefined as undefined, reason: "REFRESH_FAILED" }));
      const fleet = refreshed.snapshot ?? this.ctx.opsDomain().getMergedOpsFleetSnapshot();
      const allProjects = fleet?.projects ?? [];
      const q = String(args.projectQuery ?? "").trim().toLowerCase();
      const aliases = q ? this.ctx.domainPacks.resolveProjectAliases(q) : [];
      const filtered = aliases.length
        ? allProjects.filter((pr) => {
            const short = pr.projectKey.split(/[/:]/).pop()?.toLowerCase() ?? "";
            const hay = `${pr.displayName ?? ""} ${short} ${pr.projectKey}`.toLowerCase();
            return aliases.some((a) => hay.includes(a) || (short && a.includes(short)));
          })
        : allProjects.filter((pr) => pr.status === "running" || ((pr.boardStatus ?? "idle_untracked") !== "idle_untracked" && pr.stage !== "archived"));
      const list = (filtered.length > 0 ? filtered : allProjects).slice(0, q ? 8 : 20);
      const gitSyncAlerts = allProjects
        .filter((pr) => pr.gitSync?.needsAttention)
        .slice(0, 12)
        .map((pr) => ({
          projectKey: pr.projectKey,
          displayName: pr.displayName || pr.projectKey,
          branch: pr.gitSync!.branch,
          dirtyCount: pr.gitSync!.dirtyCount,
          aheadCount: pr.gitSync!.aheadCount,
          behindCount: pr.gitSync!.behindCount,
          ...(pr.gitSync!.unmergedRemoteBranches?.length ? { unmergedRemoteBranches: pr.gitSync!.unmergedRemoteBranches } : {}),
        }));
      const commitments = this.ctx.ledger.snapshotForCaller("owner_private").commitments.filter((c) => c.status === "open" || c.status === "snoozed");
      return {
        ok: true,
        opsConfigured: refreshed.configured,
        remoteLauncherReady: this.ctx.dispatcher.hasRemoteLauncherAvailable(),
        edgeNodes: this.ctx.edgeHub.listNodes(),
        recentCommands: this.ctx.directorDomain().summarizeRecentEdgeCommands(15),
        totalProjects: allProjects.length,
        matchedCount: list.length,
        gitSyncAlerts,
        projects: list,
        openCommitments: commitments,
        pendingInbox: fleet?.pendingInbox ?? [],
      };
    }
    if (op === "read_doc") {
      return this.ctx.opsDomain().readProjectGovernanceDoc({
        projectQuery: String(args.projectQuery ?? "").trim(),
        ...(typeof args.docPath === "string" && args.docPath.trim() ? { docPath: args.docPath.trim() } : {}),
        callerDomain: "owner_private",
      });
    }
    if (op === "panoramic_portrait") {
      await this.ctx.opsDomain().refreshRemoteOpsSnapshot().catch(() => undefined);
      const portrait = this.ctx.memoryDomain().buildHolisticOwnerPortraitSnapshot();
      return {
        ok: true,
        portrait,
        duoBridge: this.ctx.duoCrystallizer.getBridgeDiagnostics(),
      };
    }
    if (op === "exploration_status") {
      return {
        ok: true,
        exploration: this.ctx.getP10ExplorationSummary(),
      };
    }
    if (op === "recall_memory") {
      const q = String(args.query ?? args.projectQuery ?? "").trim();
      const panoramicRecallText = this.ctx.memoryDomain().recallOwnerPanoramicForDsh(q);
      return {
        ok: true,
        query: q,
        panoramicRecallText,
      };
    }
    if (op === "recall_chat_history") {
      const q = String(args.query ?? args.projectQuery ?? "").trim();
      const rawChannel = String(args.channel ?? "all").trim();
      const limit = typeof args.limit === "number" && Number.isFinite(args.limit) ? args.limit : 16;
      if (rawChannel === "footprint") {
        const hits =
          this.ctx.envSources?.searchColdIndex(q, {
            allowedCompartments: ["personal_memory"],
            sourceId: "google_takeout_footprint",
            limit,
          }) ?? [];
        return {
          ok: true,
          query: q,
          channel: "footprint",
          totalMatched: hits.length,
          channelsCovered: ["footprint"],
          items: hits.map((h) => ({
            atIso: new Date(h.eventTimestampMs).toISOString(),
            channel: h.originChannel,
            snippet: h.snippet,
            recordId: h.recordId,
          })),
        };
      }
      const channel =
        rawChannel === "weixin" || rawChannel === "web" || rawChannel === "feishu" || rawChannel === "gemini_app"
          ? rawChannel
          : "all";
      const daysBack = typeof args.daysBack === "number" && Number.isFinite(args.daysBack) ? args.daysBack : undefined;
      const recalled = this.ctx.recallChatHistory({
        ...(q ? { query: q } : {}),
        channel,
        ...(daysBack !== undefined ? { daysBack } : {}),
        limit,
        ownerOnly: true,
      }) as { totalMatched: number; channelsCovered: string[]; windowStartIso: string; windowEndIso: string; items: unknown[] };
      return {
        ok: true,
        query: q,
        channel,
        totalMatched: recalled.totalMatched,
        channelsCovered: recalled.channelsCovered,
        windowStartIso: recalled.windowStartIso,
        windowEndIso: recalled.windowEndIso,
        items: recalled.items,
      };
    }
    if (op === "director_synergy" && String(args.subAction ?? "status") === "status") {
      return this.ctx.directorDomain().executeDirectorSynergyOp("status", args);
    }
    if (op === "think_tank" && ["list_sparks", "weekly_brief"].includes(String(args.subAction ?? "weekly_brief"))) {
      return this.ctx.envoyDomain().executeThinkTankOp(String(args.subAction ?? "weekly_brief"), args);
    }
    if (op === "avatar_studio" && String(args.subAction ?? "list").trim().toLowerCase() === "list") {
      return this.ctx.envoyDomain().executeAvatarStudioOp({ botId: params.botId, subAction: "list", args });
    }
    if (op === "read_authorized_file") {
      if (args.filePath || args.fileQuery || args.query) {
        return {
          ...this.ctx.readAuthorizedFile({
            ...(typeof args.filePath === "string" ? { filePath: args.filePath } : {}),
            ...(typeof args.fileQuery === "string" ? { fileQuery: args.fileQuery } : typeof args.query === "string" ? { fileQuery: args.query } : {}),
            ...(typeof args.projectQuery === "string" ? { projectQuery: args.projectQuery } : {}),
            ...(typeof args.offsetChars === "number" ? { offsetChars: args.offsetChars } : {}),
            ...(typeof args.maxChars === "number" ? { maxChars: args.maxChars } : {}),
            callerDomain: "owner_private",
          }),
        };
      }
      const matches = this.ctx.searchAuthorizedFiles({
        ...(typeof args.query === "string" ? { query: args.query } : {}),
        ...(typeof args.projectQuery === "string" ? { projectQuery: args.projectQuery } : {}),
        callerDomain: "owner_private",
      });
      return { ok: true, count: matches.length, matches };
    }
    if (op === "search_web_brief") {
      return {
        ...(await this.ctx.searchWebBrief({
          query: String(args.query ?? ""),
          ...(typeof args.limit === "number" ? { maxResults: args.limit } : {}),
          callerDomain: "owner_private",
        })),
      };
    }
    if (op === "model_routing" && String(args.subAction ?? "status") === "status") {
      return { ok: true, dashboard: this.getRoutingDashboard() };
    }
    if (op === "concierge_messages" && String(args.subAction ?? "list") === "list") {
      return this.executeDshConciergeOp("list", args);
    }
    if (op === "wechat_envoy" && ["status", "list_threads"].includes(String(args.subAction ?? "list_threads"))) {
      return this.ctx.envoyDomain().executeWeChatEnvoyToolAction({
        action: (String(args.subAction ?? "list_threads") as "status" | "list_threads"),
      });
    }
    if (params.isObserveRule) {
      return { ok: false, errorCode: "OBSERVE_RULE_READ_ONLY", error: "只读观察规则禁止执行写操作" };
    }
    if (op === "curate_historical_memory") {
      return this.ctx.memoryDomain().curateHistoricalPortraitBatch({
        ...(typeof args.limit === "number" && Number.isFinite(args.limit)
          ? { maxConversations: Math.max(1, Math.min(20, Math.trunc(args.limit))) }
          : {}),
      });
    }
    if (op === "wechat_envoy") {
      return this.ctx.envoyDomain().executeWeChatEnvoyToolAction({
        action: String(args.subAction ?? "steer_peer"),
        ...(typeof args.peerQuery === "string" ? { peerQuery: args.peerQuery } : {}),
        ...(typeof args.directive === "string" ? { directive: args.directive } : {}),
        ...(typeof args.immediateMessage === "string" ? { immediateMessage: args.immediateMessage } : {}),
        ...(typeof args.groupId === "string" ? { groupId: args.groupId } : {}),
        ...(typeof args.groupName === "string" ? { groupName: args.groupName } : {}),
        ...(typeof args.projectKey === "string" ? { projectKey: args.projectKey } : {}),
        ...(typeof args.digestId === "string" ? { digestId: args.digestId } : {}),
        ...(typeof args.addGroupId === "string" ? { addGroupId: args.addGroupId } : {}),
        ...(typeof args.removeGroupId === "string" ? { removeGroupId: args.removeGroupId } : {}),
        ...(typeof args.addDmPeerId === "string" ? { addDmPeerId: args.addDmPeerId } : {}),
        ...(typeof args.removeDmPeerId === "string" ? { removeDmPeerId: args.removeDmPeerId } : {}),
        ...(typeof args.sessionId === "string" ? { sessionId: args.sessionId } : {}),
        ...(typeof args.publicAction === "string" ? { publicAction: args.publicAction as OpsPublicConciergeDecision["action"] } : {}),
        ...(typeof args.ownerReply === "string" ? { ownerReply: args.ownerReply } : {}),
      });
    }
    if (op === "avatar_studio") {
      return this.ctx.envoyDomain().executeAvatarStudioOp({
        botId: params.botId,
        subAction: typeof args.subAction === "string" ? args.subAction : undefined,
        args,
      });
    }
    if (op === "upsert_todo") {
      const summary = String(args.summary ?? args.prompt ?? args.title ?? "").trim();
      if (!summary) return { ok: false, errorCode: "MISSING_SUMMARY" };
      const dueAtRaw = typeof args.dueAt === "string" ? args.dueAt.trim() : undefined;
      const snoozeRaw = typeof args.snoozeUntil === "string" ? args.snoozeUntil.trim() : undefined;
      const counterpartyOrRef = typeof args.counterparty === "string" && args.counterparty.trim() ? args.counterparty.trim() : "主理人";
      const rawDir = String(args.direction ?? "");
      const direction: CommitmentItem["direction"] =
        rawDir === "waiting_for" || rawDir === "outbound"
          ? "waiting_for"
          : rawDir === "expiring"
            ? "expiring"
            : "i_owe";
      const res = this.ctx.mutateCommitment({
        action: "upsert",
        summary,
        counterpartyOrRef,
        direction,
        ...(dueAtRaw ? { dueAt: dueAtRaw } : {}),
        ...(snoozeRaw ? { snoozeUntil: snoozeRaw } : {}),
      });
      return { ok: true, item: res.commitment };
    }
    if (op === "list_todos") {
      const snapshot = this.ctx.ledger.snapshotForCaller("owner_private");
      const items = snapshot.commitments
        .filter((c) => c.status === "open" || c.status === "snoozed")
        .slice(0, 30);
      return { ok: true, ownerTimeZone: this.ctx.ownerTimeZone, items };
    }
    if (op === "complete_todo") {
      const refText = String(args.todoQuery ?? args.projectQuery ?? "").trim();
      if (!refText) return { ok: false, errorCode: "MISSING_TODO_QUERY" };
      return this.ctx.opsDomain().completeCommitmentByRef(refText);
    }
    if (op === "dispatch_coding") {
      const title = String(args.title ?? "").trim();
      const prompt = String(args.prompt ?? "").trim();
      if (!title || !prompt) return { ok: false, errorCode: "MISSING_TITLE_OR_PROMPT" };
      const snap = this.ctx.ledger.snapshotForCaller("owner_private");
      const dissent = detectLoyalDissentSignal({
        userText: `${title}\n${prompt}`,
        activeGoals: snap.goals,
        openCommitments: snap.commitments,
        guardrails: snap.guardrails,
        duoAnchors: this.ctx.memoryDomain().getOwnerDuoAnchors(),
        nowIso: this.ctx.nowIsoFn(),
      });
      const overridePushback =
        args.overridePushback === true ||
        isConsciousOverrideConfirmation(String(args.replyText ?? prompt));
      if (!overridePushback && dissent?.kind === "impulsive_overdrive" && dissent.requiresConsciousConfirm) {
        this.ctx.ledger.upsertResource(
          {
            partition: "work_project",
            kind: "personal_archive",
            title: `暂存备忘（劝阻暂缓执行）：${title.slice(0, 80)}`,
            metadata: { source: "earnest_pushback_hold" },
          },
          this.ctx.nowIsoFn(),
        );
        return {
          ok: false,
          errorCode: "EARNEST_PUSHBACK_HOLD",
          reason: dissent.mirrorMessage,
          ...(dissent.alternativeProposal ? { alternativeProposal: dissent.alternativeProposal } : {}),
        };
      }
      const extraProjs = Array.isArray(args.additionalProjects)
        ? args.additionalProjects.map((x) => String(x ?? "").trim()).filter(Boolean)
        : [];
      const projList = [
        ...(typeof args.projectQuery === "string" && args.projectQuery.trim() ? [args.projectQuery.trim()] : []),
        ...extraProjs,
      ];
      const rawTarget = typeof args.executionTarget === "string" ? args.executionTarget.trim().toLowerCase() : "";
      const explicitTarget =
        rawTarget === "cloud" || rawTarget === "local" || rawTarget === "auto"
          ? (rawTarget as "cloud" | "local" | "auto")
          : undefined;
      return this.ctx.directorDomain().dispatchDirectorCoding({
        title,
        prompt,
        ...(projList.length > 0 ? { projectQuery: projList[0], projectQueries: projList } : {}),
        ...(typeof args.targetNodeId === "string" && args.targetNodeId.trim() ? { targetNodeId: args.targetNodeId.trim() } : {}),
        ...(explicitTarget ? { explicitTarget } : {}),
        ...(typeof args.remoteProject === "string" && args.remoteProject.trim() ? { remoteProject: args.remoteProject.trim() } : {}),
      });
    }
    if (op === "director_synergy") {
      return this.ctx.directorDomain().executeDirectorSynergyOp(String(args.subAction ?? "status"), args);
    }
    if (op === "think_tank") {
      return this.ctx.envoyDomain().executeThinkTankOp(String(args.subAction ?? "weekly_brief"), args);
    }
    if (op === "decision_hub") {
      const hub = this.ctx.getDecisionHub();
      if (!hub) return { ok: false, errorCode: "DECISION_HUB_UNAVAILABLE" };
      const subAction = String(args.subAction ?? "list").trim();
      if (subAction === "list") {
        const snap = hub.listDecisions();
        return { ok: true, items: snap.items, receipts: snap.receipts.slice(0, 10) };
      }
      if (subAction === "inspect") {
        const decisionId = String(args.decisionId ?? "").trim();
        const snap = hub.listDecisions();
        const item = snap.items.find((x) => x.id === decisionId);
        return item ? { ok: true, item } : { ok: false, errorCode: "DECISION_NOT_FOUND" };
      }
      if (subAction === "act") {
        const decisionId = String(args.decisionId ?? "").trim();
        const actionId = String(args.decisionAction ?? "").trim();
        if (!decisionId || !actionId) {
          return { ok: false, errorCode: "MISSING_DECISION_OR_ACTION" };
        }
        return hub.act(decisionId, {
          actionId,
          ...(typeof args.customText === "string" && args.customText.trim() ? { text: args.customText.trim() } : {}),
          by: "steward_fleet",
        });
      }
      return { ok: false, errorCode: `UNKNOWN_DECISION_SUBACTION:${subAction}` };
    }
    if (op === "manage_goals") {
      const subAction = String(args.subAction ?? "add").trim();
      const goals = this.ctx.ledger.snapshotForCaller("owner_private").goals.filter((g) => g.status === "active");
      if (subAction === "achieve" || subAction === "pause") {
        const q = String(args.projectQuery ?? args.title ?? args.summary ?? "").trim().toLowerCase();
        const hit = goals.find((g) => g.id === q || g.title.toLowerCase().includes(q));
        if (!hit) return { ok: false, errorCode: "GOAL_NOT_FOUND", activeGoals: goals };
        return this.ctx.mutateGoal({ action: "status", id: hit.id, status: subAction === "achieve" ? "achieved" : "paused", callerDomain: "owner_private" });
      }
      const supersedeHit = typeof args.projectQuery === "string" && args.projectQuery.trim()
        ? goals.find((g) => g.title.toLowerCase().includes(String(args.projectQuery).trim().toLowerCase()))
        : undefined;
      return this.ctx.mutateGoal({
        action: "upsert",
        title: String(args.title ?? args.summary ?? "未命名主目标").trim(),
        ...(typeof args.summary === "string" ? { northStarCriterion: args.summary } : {}),
        ...(subAction === "replace" && supersedeHit ? { supersedeGoalId: supersedeHit.id } : {}),
        callerDomain: "owner_private",
      });
    }
    if (op === "connected_folders") {
      const subAction = String(args.subAction ?? "list").trim();
      if (subAction === "read_file") {
        return this.ctx.previewConnectedFolderFile({
          folderId: String(args.folderId ?? "").trim(),
          relativePath: String(args.relativePath ?? "").trim(),
        });
      }
      if (subAction === "write_doc") {
        return this.ctx.writeConnectedFolderDoc({
          folderId: String(args.folderId ?? "").trim(),
          relativePath: String(args.relativePath ?? "").trim(),
          content: String(args.content ?? ""),
          ...(typeof args.title === "string" ? { summary: args.title } : {}),
        });
      }
      if (subAction === "undo_snapshot") {
        return this.ctx.undoConnectedFolderSnapshot(String(args.snapshotId ?? "").trim());
      }
      return { ok: true, connectedFolders: this.ctx.connectedFolders.getSnapshot() };
    }
    if (op === "concierge_messages") {
      return this.executeDshConciergeOp(String(args.subAction ?? "list"), args);
    }
    if (op === "airtoken_ops") {
      return this.ctx.envoyDomain().executeAirTokenOpsToolAction({
        action: String(args.subAction ?? "status") as AirTokenOpsToolInput["action"],
        ...(typeof args.mode === "string" ? { targetMode: args.mode as AirTokenOpsToolInput["targetMode"] } : {}),
        ...(typeof args.reason === "string" ? { reason: args.reason } : {}),
      });
    }
    if (op === "model_routing") {
      const subAction = String(args.subAction ?? "status").trim();
      if (subAction === "sync") return { ok: true, results: await this.syncModelPool({ force: true }), dashboard: this.getRoutingDashboard() };
      if (subAction === "set_policy") {
        return {
          ok: true,
          ...this.updateRoutingPolicy({
            ...(typeof args.strategy === "string" ? { strategy: args.strategy as RoutingStrategyPreset } : {}),
            ...(typeof args.mode === "string" ? { mode: args.mode as RoutingOperatingMode } : {}),
            ...(typeof args.directive === "string" ? { directive: args.directive } : {}),
          }),
        };
      }
      return { ok: true, dashboard: this.getRoutingDashboard() };
    }
    if (op === "delegate_local_task") {
      if (!this.ctx.opts.delegateLocalTask) return { ok: false, errorCode: "DELEGATION_NOT_AVAILABLE" };
      const res = await this.ctx.opts.delegateLocalTask({
        title: String(args.title ?? "").trim(),
        instruction: String(args.instruction ?? "").trim(),
        ...(typeof args.requireDesktopGui === "boolean" ? { requireDesktopGui: args.requireDesktopGui } : {}),
        channel: "weixin",
      });
      return { ...res };
    }
    return { ok: false, errorCode: `UNKNOWN_OP:${op}` };
  }

  private async executeDshConciergeOp(subAction: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const bridge = this.ctx.opts.conciergeBridge;
    if (!bridge) return { ok: false, errorCode: "CONCIERGE_NOT_AVAILABLE" };
    const cg = bridge.getWorkbench(Date.now());
    const DOUBLE_CONFIRM_GATE_ID = "steward:double_confirm:owner";
    if (subAction === "list") {
      return {
        ok: true,
        pendingCards: cg.cards.map((c) => ({ sender: c.peerDisplayName, channel: c.channel, summary: c.summary, draftA: c.draftA.body, draftB: c.draftB.body })),
        coolingDispatches: cg.pendingDispatches.map((d) => ({ recipient: d.peerDisplayName, remainingSec: Math.ceil(d.remainingMs / 1000) })),
      };
    }
    if (subAction === "undo_last") {
      const d = cg.pendingDispatches[0];
      if (!d) return { ok: false, errorCode: "NOTHING_IN_COOLING_WINDOW" };
      await bridge.executeOwnerCommand(`/undo ${d.dispatchId}`, d.channel);
      return { ok: true, canceledRecipient: d.peerDisplayName };
    }
    const ownerTrust = this.ctx.ledger.snapshotForCaller("owner_private").relationships.find((r) => r.subjectType === "owner_trust")?.trustTier;
    if (ownerTrust === "L0_record_only") {
      return { ok: false, errorCode: "TRUST_TIER_RECORD_ONLY_LOCKED", reason: "当前授权阶梯为 L0 只记不评，已拦截对外代发" };
    }
    if (subAction === "confirm_pending") {
      const gate = this.ctx.atlas.getPendingGate<{ cardId: string; channel: Parameters<typeof bridge.executeOwnerCommand>[1]; peerDisplayName: string; confirmHash: string }>(DOUBLE_CONFIRM_GATE_ID)?.payload;
      if (!gate) return { ok: false, errorCode: "NO_PENDING_DOUBLE_CONFIRM" };
      const res = await bridge.executeOwnerCommand(`/confirm ${gate.cardId} ${gate.confirmHash}`, gate.channel);
      this.ctx.atlas.deletePendingGate(DOUBLE_CONFIRM_GATE_ID);
      return res.status === "cooling_off_scheduled"
        ? { ok: true, recipient: gate.peerDisplayName, coolingWindowSec: Math.round(cg.coolingWindowMs / 1000) }
        : { ok: false, errorCode: res.status, reason: res.reason };
    }
    const q = String(args.peerQuery ?? "").trim().toLowerCase();
    const card = (q ? cg.cards.find((c) => c.peerDisplayName.toLowerCase().includes(q)) : undefined) ?? (cg.cards.length === 1 ? cg.cards[0] : undefined);
    if (!card) return { ok: false, errorCode: "MESSAGE_CARD_NOT_FOUND" };
    if (subAction === "send_preset_a" || subAction === "send_preset_b") {
      const opt = subAction === "send_preset_a" ? "A" : "B";
      const draft = opt === "A" ? card.draftA : card.draftB;
      const res = await bridge.executeOwnerCommand(`/send ${opt} ${card.cardId} ${draft.confirmHash}`, card.channel);
      return res.status === "cooling_off_scheduled" ? { ok: true, recipient: card.peerDisplayName, sentBody: draft.body } : { ok: false, errorCode: res.status, reason: res.reason };
    }
    const body = String(args.customText ?? "").trim();
    if (!body) return { ok: false, errorCode: "EMPTY_CUSTOM_BODY" };
    const res = await bridge.executeOwnerCommand(`/edit ${card.cardId} ${body}`, card.channel);
    if (res.status === "pending_double_confirm" && res.requiredConfirmHash) {
      this.ctx.atlas.upsertPendingGate(DOUBLE_CONFIRM_GATE_ID, "double_confirm", {
        cardId: card.cardId, channel: card.channel, peerDisplayName: card.peerDisplayName, confirmHash: res.requiredConfirmHash,
      });
      return { ok: false, requiresDoubleConfirm: true, recipient: card.peerDisplayName, draftBody: body };
    }
    return res.status === "cooling_off_scheduled" ? { ok: true, recipient: card.peerDisplayName, sentBody: body } : { ok: false, errorCode: res.status, reason: res.reason };
  }
}