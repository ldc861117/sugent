import { canonicalizeProjectKey } from "../antigravity-bridge.js";
import {
  distillPartnerWeatherCapsule,
  distillRelationalHeuristicToSelfCore,
  projectDuoConsensusToOwnerAnchors,
  projectDuoOwnerPanoramicToAtlas,
  renderWeatherCapsuleForDuoPrompt,
  type OwnerDuoAnchor,
  type PartnerWeatherCapsule,
} from "../cognitive-membrane.js";
import type { DuoStewardCrystallizer } from "../duo-steward-crystallizer.js";
import {
  importGeminiTakeoutArchive,
  importGeminiTakeoutArchiveAsync,
  type ImportGeminiTakeoutResult,
} from "../gemini-takeout-importer.js";
import {
  applyGardenerEffects,
  deriveGardenerHypotheses,
  runAtlasSleepConsolidationAsync,
  runGardenerCycle,
  type GardenerCycleInput,
  type GardenerCycleOutput,
  type SleepConsolidationOutput,
} from "../memory-gardener.js";
import { buildHolisticOwnerPortrait, classifyDuoContextRelevance, type DuoOwnerPanoramicView, type HolisticOwnerPortrait } from "../panoramic-confidant.js";
import type { RecallChannelFilter } from "../chat-transcript-recall.js";
import { buildSiliconCharterPrompt, type LoyalDissentAlert, type MindJournalSnapshot, type SiliconSurfaceId } from "../silicon-identity-core.js";
import type { AtlasEdge, AtlasNode, AtlasPlaneSummary, AtlasRecallResult, EpisodeProvenanceResult, GraphPlaneId, PrincipalId } from "../stereoscopic-atlas.js";
import {
  StewardshipLedgerError,
  type AddGuardrailInput,
  type CallerAccessDomain,
  type RelationshipProfile,
  type UpsertRelationshipInput,
  type ValueGuardrail,
} from "../stewardship-ledger.js";
import { readActiveKgEdgesFromAtlas } from "./atlas-host-store.js";
import type { StewardHostCoreContext, StewardWorkbenchSnapshot } from "./types.js";

export class StewardMemoryAndDuoDomain {
  private takeoutImportChain: Promise<unknown> = Promise.resolve();

  constructor(private readonly ctx: StewardHostCoreContext) {}

  importGeminiTakeout(input: {
    sourcePath: string;
    dryRun?: boolean;
    maxConversations?: number;
    maxAtlasNodes?: number;
  }): ImportGeminiTakeoutResult {
    return importGeminiTakeoutArchive({
      sourcePath: input.sourcePath,
      dataDir: this.ctx.opts.dataDir,
      atlas: this.ctx.atlas,
      chatRecall: this.ctx.chatRecall,
      ...(input.dryRun !== undefined ? { dryRun: input.dryRun } : {}),
      ...(input.maxConversations !== undefined ? { maxConversations: input.maxConversations } : {}),
      ...(input.maxAtlasNodes !== undefined ? { maxAtlasNodes: input.maxAtlasNodes } : {}),
      nowIso: this.ctx.nowIsoFn,
    });
  }

  importGeminiTakeoutAsync(input: {
    sourcePath: string;
    dryRun?: boolean;
    maxConversations?: number;
    maxAtlasNodes?: number;
    workerTimeoutMs?: number;
  }): Promise<ImportGeminiTakeoutResult> {
    const run = () =>
      importGeminiTakeoutArchiveAsync({
        sourcePath: input.sourcePath,
        dataDir: this.ctx.opts.dataDir,
        atlas: this.ctx.atlas,
        chatRecall: this.ctx.chatRecall,
        ...(input.dryRun !== undefined ? { dryRun: input.dryRun } : {}),
        ...(input.maxConversations !== undefined ? { maxConversations: input.maxConversations } : {}),
        ...(input.maxAtlasNodes !== undefined ? { maxAtlasNodes: input.maxAtlasNodes } : {}),
        ...(input.workerTimeoutMs !== undefined ? { workerTimeoutMs: input.workerTimeoutMs } : {}),
        nowIso: this.ctx.nowIsoFn,
      });
    const next = this.takeoutImportChain.then(run, run);
    this.takeoutImportChain = next.catch(() => undefined);
    return next;
  }

  ingestDomainWorkNode(input: {
    id: string;
    projectKey: string;
    kind: AtlasNode["kind"];
    stratum: "verified_fact" | "digested_state" | "crystallized_wisdom";
    name: string;
    summary: string;
    tags: string[];
  }): void {
    const cleanKey = canonicalizeProjectKey({ explicitKey: input.projectKey }).replace(/[^a-z0-9_.-]+/gi, "-").slice(0, 40) || "default";
    try {
      this.ctx.atlas.applyDelta(
        {
          nodes: [
            {
              id: input.id,
              plane: `domain_work:${cleanKey}`,
              stratum: input.stratum,
              kind: input.kind,
              name: input.name,
              summary: input.summary,
              tags: Array.from(new Set(["domain_work", cleanKey, ...input.tags])),
              principalAcl: ["sugent_self", "owner:M"],
              sourceTrust: "deterministic_gate",
              reinforcements: 1,
            },
          ],
        },
        this.ctx.nowIsoFn(),
      );
    } catch {
      /* ignore secret-like content or raw_episodic membrane violations */
    }
  }

  mutateGuardrail(input: Partial<AddGuardrailInput> & { action?: "add" | "delete"; callerDomain?: CallerAccessDomain }): {
    ok: boolean;
    errorCode?: string;
    message?: string;
    guardrail?: ValueGuardrail;
    removed?: boolean;
    workbench: StewardWorkbenchSnapshot;
  } {
    const callerDomain = input.callerDomain ?? "owner_private";
    if (input.action === "delete") {
      const removed = this.ctx.ledger.removeGuardrail(String(input.id ?? ""), this.ctx.nowIsoFn());
      this.ctx.getDecisionHub()?.invalidateCache();
      return {
        ok: removed,
        removed,
        ...(!removed ? { errorCode: "GUARDRAIL_NOT_FOUND", message: "未找到要删除的价值红线/墓碑" } : {}),
        workbench: this.ctx.getWorkbench(callerDomain),
      };
    }
    try {
      const guardrail = this.ctx.ledger.addGuardrail(
        {
          ...(input.id ? { id: input.id } : {}),
          partition: input.partition ?? "work_project",
          kind: input.kind ?? "hard_redline",
          statement: String(input.statement ?? ""),
          ...(input.enforcement ? { enforcement: input.enforcement } : {}),
          ...(input.evidenceSource ? { evidenceSource: input.evidenceSource } : {}),
        },
        this.ctx.nowIsoFn(),
      );
      return { ok: true, guardrail, workbench: this.ctx.getWorkbench(callerDomain) };
    } catch (err) {
      const code = err instanceof StewardshipLedgerError ? err.code : "GUARDRAIL_ERROR";
      return { ok: false, errorCode: code, message: err instanceof Error ? err.message : String(err), workbench: this.ctx.getWorkbench(callerDomain) };
    }
  }

  mutateRelationship(input: Partial<UpsertRelationshipInput> & { callerDomain?: CallerAccessDomain }): {
    ok: boolean;
    errorCode?: string;
    message?: string;
    relationship?: RelationshipProfile;
    workbench: StewardWorkbenchSnapshot;
  } {
    const callerDomain = input.callerDomain ?? "owner_private";
    try {
      const relationship = this.ctx.ledger.upsertRelationship(
        {
          ...(input.id ? { id: input.id } : {}),
          partition: input.partition ?? "work_project",
          name: String(input.name ?? ""),
          ...(input.subjectType ? { subjectType: input.subjectType } : {}),
          ...(input.roleTag ? { roleTag: input.roleTag } : {}),
          ...(input.trustTier ? { trustTier: input.trustTier } : {}),
          ...(input.verifiedObservations !== undefined ? { verifiedObservations: input.verifiedObservations } : {}),
          ...(input.taboos ? { taboos: input.taboos } : {}),
          ...(input.preferences ? { preferences: input.preferences } : {}),
          ...(input.openFavors ? { openFavors: input.openFavors } : {}),
          ...(input.ownerConfirmed !== undefined ? { ownerConfirmed: input.ownerConfirmed } : {}),
        },
        this.ctx.nowIsoFn(),
      );
      return { ok: true, relationship, workbench: this.ctx.getWorkbench(callerDomain) };
    } catch (err) {
      const code = err instanceof StewardshipLedgerError ? err.code : "RELATIONSHIP_ERROR";
      return { ok: false, errorCode: code, message: err instanceof Error ? err.message : String(err), workbench: this.ctx.getWorkbench(callerDomain) };
    }
  }

  queryAtlas(input: {
    q?: string;
    planes?: string[];
    maxNodes?: number;
    includeSuperseded?: boolean;
    includeGraph?: boolean;
  } = {}): {
    ok: true;
    summary: AtlasPlaneSummary;
    recall?: AtlasRecallResult;
    graph?: { nodes: AtlasNode[]; edges: AtlasEdge[] };
  } {
    const summary = this.ctx.atlas.getPlaneSummary();
    const query = String(input.q ?? "").trim();
    const includeSuperseded = Boolean(input.includeSuperseded);
    const planePrefixes = (input.planes ?? []).map((p) => p.trim()).filter(Boolean);
    const ownerPrincipals = new Set(["public", "sugent_self", "owner:M"]);
    const matchesPlane = (plane: string) =>
      planePrefixes.length === 0 || planePrefixes.some((pf) => plane === pf || plane.startsWith(`${pf}:`));
    const expandedPlanes = planePrefixes.length
      ? (this.ctx.atlas
          .allNodes({ includeSuperseded: true })
          .map((n) => n.plane)
          .filter((pl) => matchesPlane(pl)) as GraphPlaneId[])
      : undefined;
    const uniquePlanes = expandedPlanes?.length ? Array.from(new Set(expandedPlanes)) : undefined;
    const recall =
      query || uniquePlanes?.length
        ? this.ctx.atlas.recallStereoscopic(query, {
            ...(uniquePlanes?.length ? { planes: uniquePlanes } : {}),
            includeSuperseded,
            maxNodes: input.maxNodes ?? 20,
          })
        : undefined;
    let graph: { nodes: AtlasNode[]; edges: AtlasEdge[] } | undefined;
    if (input.includeGraph) {
      const nodes = this.ctx.atlas
        .allNodes({ includeSuperseded })
        .filter((n) => n.principalAcl.some((p) => ownerPrincipals.has(p)) && matchesPlane(n.plane))
        .slice(0, Math.max(1, input.maxNodes ?? 80));
      const ids = new Set(nodes.map((n) => n.id));
      const edges = (includeSuperseded ? this.ctx.atlas.allEdges() : this.ctx.atlas.activeEdges()).filter(
        (e) => (includeSuperseded || !e.supersededAt) && ids.has(e.from) && ids.has(e.to),
      );
      graph = { nodes, edges };
    }
    return { ok: true, summary, ...(recall ? { recall } : {}), ...(graph ? { graph } : {}) };
  }

  getMindJournal(limit = 30): MindJournalSnapshot & { ok: true } {
    return { ok: true, ...this.ctx.mindLoop.getMindJournalSnapshot(limit) };
  }

  reconcileMindJudgment(input: {
    idOrTopic?: string;
    id?: string;
    nodeId?: string;
    outcome: "confirmed" | "falsified";
    evidenceNote?: string;
    ownerEndorsed?: boolean;
  }) {
    const key = String(input.idOrTopic ?? input.id ?? input.nodeId ?? "").trim();
    const res = key ? this.ctx.mindLoop.reconcileOutcome({ idOrTopic: key, outcome: input.outcome, evidenceNote: input.evidenceNote, ownerEndorsed: input.ownerEndorsed }, this.ctx.nowIsoFn()) : null;
    return {
      ok: Boolean(res),
      ...(res ? { entry: res.entry, ...(res.tombstoneLesson ? { tombstoneLesson: res.tombstoneLesson } : {}) } : { errorCode: "JUDGMENT_NOT_FOUND" }),
      ...this.ctx.mindLoop.getMindJournalSnapshot(30),
    };
  }

  mutateAtlasNode(input: {
    action: "promote_stratum" | "supersede_node" | "tombstone_node";
    nodeId: string;
    reason?: string;
  }): { ok: boolean; errorCode?: string; node?: AtlasNode; summary: AtlasPlaneSummary } {
    const nodeId = String(input.nodeId ?? "").trim();
    const existing = this.ctx.atlas.getNode(nodeId);
    if (!nodeId || !existing) {
      return { ok: false, errorCode: "ATLAS_NODE_NOT_FOUND", summary: this.ctx.atlas.getPlaneSummary() };
    }
    const nowIso = this.ctx.nowIsoFn();
    if (input.action === "promote_stratum") {
      const node = this.ctx.atlas.promoteNodeStratum(nodeId, "crystallized_wisdom", { sourceTrust: "owner_confirmed", nowIso });
      return { ok: Boolean(node), ...(node ? { node } : {}), summary: this.ctx.atlas.getPlaneSummary() };
    }
    if (input.action === "supersede_node") {
      const ok = this.ctx.atlas.supersedeNode(nodeId, undefined, nowIso);
      this.ctx.fallbackKg?.archiveNode(nodeId, nowIso);
      return { ok, ...(this.ctx.atlas.getNode(nodeId) ? { node: this.ctx.atlas.getNode(nodeId) } : {}), summary: this.ctx.atlas.getPlaneSummary() };
    }
    this.ctx.atlas.supersedeNode(nodeId, undefined, nowIso);
    this.ctx.fallbackKg?.archiveNode(nodeId, nowIso);
    const reason = String(input.reason ?? "").trim();
    const stmt = reason ? `${existing.name}（${reason}）` : `已证伪旧认知「${existing.name}」`;
    try {
      this.ctx.ledger.addGuardrail(
        { partition: "work_project", kind: "tombstone", statement: stmt.slice(0, 180), evidenceSource: `atlas:${nodeId}` },
        nowIso,
      );
    } catch {
      /* ignore secret/duplicate guardrail */
    }
    return { ok: true, ...(this.ctx.atlas.getNode(nodeId) ? { node: this.ctx.atlas.getNode(nodeId) } : {}), summary: this.ctx.atlas.getPlaneSummary() };
  }

  traceAtlasProvenance(input: {
    nodeId: string;
    callerDomain?: CallerAccessDomain;
  }): EpisodeProvenanceResult & { ok: boolean } {
    const callerDomain: CallerAccessDomain = input.callerDomain ?? "owner_private";
    const isOwner = callerDomain === "owner_private";
    const callerPrincipals: PrincipalId[] = isOwner ? ["sugent_self", "owner:M"] : ["public"];
    const validChannels = new Set(["all", "weixin", "feishu", "web", "web_ui"]);
    const traced = this.ctx.atlas.traceEpisodeProvenance(String(input.nodeId ?? "").trim(), {
      callerPrincipals,
      lookupTranscript: (hint) => {
        const ch: RecallChannelFilter =
          hint.channel && validChannels.has(hint.channel)
            ? (hint.channel as RecallChannelFilter)
            : "all";
        let queryHint: string | undefined;
        if (hint.summary) {
          const uMatch = /^U:\s*(.+?)(?:\s*\|\s*A:|$)/.exec(hint.summary);
          const candidateHint = (uMatch?.[1] ?? hint.summary).trim();
          if (candidateHint) queryHint = candidateHint;
        }
        const callerPrincipal = isOwner ? "owner:M" : "public";
        const first = this.ctx.chatRecall.lookupEpisodeContext({
          ...(hint.episodeId ? { episodeId: hint.episodeId } : {}),
          ...(hint.atIso ? { atIso: hint.atIso } : {}),
          channel: ch,
          ...(queryHint ? { queryHint } : {}),
          callerPrincipal,
        });
        if (!first.allowed) return [];
        if (first.items.length > 0 || !hint.atIso || !queryHint) {
          return first.items;
        }
        const fallbackWindow = this.ctx.chatRecall.lookupEpisodeContext({
          ...(hint.episodeId ? { episodeId: hint.episodeId } : {}),
          atIso: hint.atIso,
          channel: ch,
          callerPrincipal,
        });
        return fallbackWindow.allowed ? fallbackWindow.items : [];
      },
    });
    return { ok: traced.allowed, ...traced };
  }

  runGardener(
    partial: Partial<Omit<GardenerCycleInput, "nowIso" | "ledger" | "recentRounds">> & {
      forceWeeklyCalibration?: boolean;
    } = {},
  ): GardenerCycleOutput {
    const nowIso = this.ctx.nowIsoFn();
    const prevState = this.ctx.gardenerStore.load();
    const lastCalibMs = prevState.lastWeeklyCalibrationAtIso ? Date.parse(prevState.lastWeeklyCalibrationAtIso) : NaN;
    const nowMs = Date.parse(nowIso);
    const weeklyCalibrationDue =
      partial.forceWeeklyCalibration === true ||
      !Number.isFinite(lastCalibMs) ||
      (Number.isFinite(nowMs) && nowMs - lastCalibMs >= 7 * 86_400_000);
    const ledgerSnap = this.ctx.ledger.snapshotForCaller("owner_private");
    const recentRounds = this.ctx.causalLedger.listRounds();
    const unapprovedWorkflows = this.ctx.kg
      .listSkillCandidates({ threshold: 2 })
      .filter((c) => c.status !== "approved")
      .map((c) => ({ id: c.nodeId, name: c.name, reinforcements: c.reinforcements }));
    const hypotheses = deriveGardenerHypotheses({
      existing: partial.hypotheses ?? prevState.hypotheses,
      ledger: ledgerSnap,
      recentRounds,
      unapprovedWorkflows,
      nowIso,
    });
    const out = runGardenerCycle({
      nowIso,
      ledger: ledgerSnap,
      recentRounds,
      hypotheses,
      sandboxEvents: partial.sandboxEvents,
      activeEdges: partial.activeEdges ?? readActiveKgEdgesFromAtlas(this.ctx.atlas, this.ctx.fallbackKg),
      ruleStats: partial.ruleStats,
      recentMessagesByPeer: partial.recentMessagesByPeer,
      prevSurpriseMomentum: partial.prevSurpriseMomentum ?? prevState.surpriseMomentum,
      currentSurprise: partial.currentSurprise,
      maxStewardTokenBudget: partial.maxStewardTokenBudget ?? 1024,
      windowDays: partial.windowDays,
    });
    const effects = applyGardenerEffects(out, {
      knowledgeGraph: this.ctx.kg,
      ledger: this.ctx.ledger,
      atlas: this.ctx.atlas,
      mindLoop: this.ctx.mindLoop,
      weeklyCalibrationDue,
      onDemoteRule: this.ctx.opts.demoteProactiveRule,
      nowIso,
    });
    const sleep = effects.sleepConsolidation;
    const nextLastWeeklyCalibrationAtIso = weeklyCalibrationDue ? nowIso : prevState.lastWeeklyCalibrationAtIso;
    this.ctx.gardenerStore.save({
      version: 1,
      updatedAtIso: nowIso,
      lastRunAtIso: nowIso,
      ...(nextLastWeeklyCalibrationAtIso ? { lastWeeklyCalibrationAtIso: nextLastWeeklyCalibrationAtIso } : {}),
      surpriseMomentum: out.driftReport.surpriseMomentum,
      hypotheses: out.nextHypotheses,
      lastReport: out.driftReport,
      lastCalibrationLines: out.calibrationCardLines,
      ...(sleep
        ? {
            pendingDisambiguationCards: sleep.disambiguationCards,
            lastSleepConsolidation: {
              triggered: sleep.triggered,
              triggerReason: sleep.triggerReason,
              crystallizedNodeIds: sleep.crystallizedNodes.map((n) => n.id),
              synthesizedEdgesCount: sleep.synthesizedEdgesCount,
              disambiguationCards: sleep.disambiguationCards,
              expiredSandboxIds: sleep.expiredSandboxIds,
              archivedNoiseEdgeIds: sleep.archivedNoiseEdgeIds,
            },
          }
        : prevState.pendingDisambiguationCards
          ? { pendingDisambiguationCards: prevState.pendingDisambiguationCards }
          : {}),
    });
    return out;
  }

  async runGardenerAsync(
    partial: Partial<Omit<GardenerCycleInput, "nowIso" | "ledger" | "recentRounds">> & {
      forceWeeklyCalibration?: boolean;
    } = {},
  ): Promise<GardenerCycleOutput & { sleepConsolidation?: SleepConsolidationOutput }> {
    const prevState = this.ctx.gardenerStore.load();
    const out = this.runGardener(partial);
    const savedState = this.ctx.gardenerStore.load();
    const lastSleep = savedState.lastSleepConsolidation;
    if (!lastSleep?.triggered) {
      return out;
    }
    const nowIso = savedState.updatedAtIso;
    const lastCalibMs = prevState.lastWeeklyCalibrationAtIso ? Date.parse(prevState.lastWeeklyCalibrationAtIso) : NaN;
    const nowMs = Date.parse(nowIso);
    const weeklyCalibrationDue =
      partial.forceWeeklyCalibration === true ||
      !Number.isFinite(lastCalibMs) ||
      (Number.isFinite(nowMs) && nowMs - lastCalibMs >= 7 * 86_400_000);
    const stewardCompleteFn = this.ctx.buildRoleCompleteFn("steward");
    const asyncSleep = await runAtlasSleepConsolidationAsync({
      atlas: this.ctx.atlas,
      mindLoop: this.ctx.mindLoop,
      nowIso,
      surpriseMomentum: out.driftReport.surpriseMomentum,
      weeklyCalibrationDue,
      force: lastSleep.triggerReason === "forced" || weeklyCalibrationDue,
      stewardCompleteFn,
    });
    this.ctx.gardenerStore.setState({
      updatedAtIso: nowIso,
      pendingDisambiguationCards: asyncSleep.disambiguationCards,
      lastSleepConsolidation: {
        triggered: asyncSleep.triggered,
        triggerReason: asyncSleep.triggerReason,
        crystallizedNodeIds: asyncSleep.crystallizedNodes.map((n) => n.id),
        synthesizedEdgesCount: asyncSleep.synthesizedEdgesCount,
        disambiguationCards: asyncSleep.disambiguationCards,
        expiredSandboxIds: asyncSleep.expiredSandboxIds,
        archivedNoiseEdgeIds: asyncSleep.archivedNoiseEdgeIds,
      },
    });
    return { ...out, sleepConsolidation: asyncSleep };
  }

  getOwnerDuoAnchors(spaceId?: string): OwnerDuoAnchor[] {
    const vault = this.ctx.duoCrystallizer.getVaultSnapshot(spaceId);
    return projectDuoConsensusToOwnerAnchors({ vault, nowIso: this.ctx.nowIsoFn() });
  }

  getOwnerDuoPanoramicView(spaceId?: string): DuoOwnerPanoramicView {
    return this.ctx.duoCrystallizer.getOwnerPanoramicView(spaceId);
  }

  syncDuoMembraneToAtlas(spaceId?: string): { anchors: OwnerDuoAnchor[]; heuristicsCount: number; ownerPanoramicNodes: number } {
    const nowIso = this.ctx.nowIsoFn();
    const vault = this.ctx.duoCrystallizer.getVaultSnapshot(spaceId);
    const anchors = projectDuoConsensusToOwnerAnchors({ vault, atlas: this.ctx.atlas, nowIso });
    const heuristics = distillRelationalHeuristicToSelfCore({ vault, atlas: this.ctx.atlas, nowIso });
    const pano = this.ctx.duoCrystallizer.getOwnerPanoramicView(spaceId);
    const ownerPanoramicNodes = projectDuoOwnerPanoramicToAtlas({
      spaceId: pano.spaceId,
      ...(pano.synastrySummary ? { synastrySummary: pano.synastrySummary } : {}),
      ownerReflections: pano.ownerReflections,
      ownerSidePocketNotes: pano.ownerSidePocketNotes,
      atlas: this.ctx.atlas,
      nowIso,
    });
    return { anchors, heuristicsCount: heuristics.length, ownerPanoramicNodes };
  }

  getDuoWeatherCapsule(spaceId?: string): PartnerWeatherCapsule {
    const runningSessionCount = (this.ctx.getLastScanResult()?.sessions ?? []).filter((s) => s.isRunning).length;
    return distillPartnerWeatherCapsule({
      spaceId,
      subject: "M",
      ledger: this.ctx.ledger.snapshotForCaller("owner_private"),
      runningSessionCount,
      quietHoursActive: this.ctx.getQuietHoursActive(),
      recentDropCount: this.ctx.getRecentDrops().length,
      nowIso: this.ctx.nowIsoFn(),
    });
  }

  collectConfidentialCanaryTokens(partnerLabels?: { M?: string; W?: string }): string[] {
    const snap = this.ctx.ledger.snapshotForCaller("owner_private");
    const relDefaults = this.ctx.domainPacks.getRelationalDefaults();
    const excludedRefs = new Set(
      [
        "待办",
        relDefaults.participantLabels.M,
        relDefaults.participantLabels.W,
        partnerLabels?.M,
        partnerLabels?.W,
        ...relDefaults.deidentifyTokens,
      ]
        .filter(Boolean)
        .map((s) => String(s).trim().toLowerCase()),
    );
    const labelLowers = [partnerLabels?.M, partnerLabels?.W]
      .map((s) => String(s ?? "").trim().toLowerCase())
      .filter((s) => s.length >= 2);
    const isPartnerSelfLabel = (candidate: string): boolean => {
      const lower = candidate.trim().toLowerCase();
      if (!lower || excludedRefs.has(lower)) return true;
      return labelLowers.some((lbl) => lbl === lower || lbl.includes(lower));
    };
    const tokens = new Set<string>();
    for (const b of this.ctx.repoBindings.listBindings()) {
      const alias = b.alias.trim();
      if (alias.length >= 3 && !isPartnerSelfLabel(alias)) tokens.add(alias);
    }
    for (const g of snap.goals) {
      const title = g.title.trim();
      if (title.length >= 4 && !isPartnerSelfLabel(title)) tokens.add(title);
    }
    for (const c of snap.commitments) {
      const ref = c.counterpartyOrRef.trim();
      if (ref.length >= 3 && !isPartnerSelfLabel(ref)) tokens.add(ref);
    }
    return Array.from(tokens);
  }

  private buildDuoContextInjections(spaceId: string | undefined, partnerLabels?: { M: string; W: string }) {
    const relDefaults = this.ctx.domainPacks.getRelationalDefaults();
    const labels = partnerLabels ?? {
      M: relDefaults.participantLabels.M || "主理人",
      W: relDefaults.participantLabels.W || "伴侣",
    };
    const weather = this.getDuoWeatherCapsule(spaceId);
    const canaries = this.collectConfidentialCanaryTokens(labels);
    let weatherCapsuleContext: string;
    try {
      weatherCapsuleContext = renderWeatherCapsuleForDuoPrompt(weather, labels.M, canaries);
    } catch (err) {
      this.ctx.duoCrystallizer.recordBridgeEvent({
        route: "/amb/api/steward/duo/converse",
        ok: false,
        ...(spaceId ? { spaceId } : {}),
        reason: err instanceof Error ? err.message : "membrane_canary_leak",
      });
      throw err;
    }
    const anchors = this.getOwnerDuoAnchors(spaceId);
    const duoLessons = this.ctx.mindLoop
      .getCalibratedLessons(4, { surfaces: ["duo_mediator"] })
      .filter((line) => !canaries.some((c) => line.toLowerCase().includes(c.toLowerCase())));
    const siliconCharterBlock = buildSiliconCharterPrompt({
      surface: "duo_mediator",
      duoProtectedWindows: anchors.map((a) => `${a.title}: ${a.detail}`),
      calibratedLessons: duoLessons,
    });
    return { weatherCapsuleContext, siliconCharterBlock };
  }

  async converseDuoWithMembrane(params: Parameters<DuoStewardCrystallizer["converseAsDuoSteward"]>[0]) {
    const inj = this.buildDuoContextInjections(params.spaceId, params.partnerLabels);
    const out = await this.ctx.duoCrystallizer.converseAsDuoSteward({ ...params, ...inj });
    this.syncDuoMembraneToAtlas(params.spaceId);
    return out;
  }

  async streamConverseDuoWithMembrane(
    params: Parameters<DuoStewardCrystallizer["streamConverseAsDuoSteward"]>[0],
  ) {
    const inj = this.buildDuoContextInjections(params.spaceId, params.partnerLabels);
    const out = await this.ctx.duoCrystallizer.streamConverseAsDuoSteward({ ...params, ...inj });
    this.syncDuoMembraneToAtlas(params.spaceId);
    return out;
  }

  buildHolisticOwnerPortraitSnapshot(): HolisticOwnerPortrait {
    this.syncDuoMembraneToAtlas();
    const nowIso = this.ctx.nowIsoFn();
    const ledger = this.ctx.ledger.snapshotForCaller("owner_private");
    const fleet = this.ctx.opsDomain().getMergedOpsFleetSnapshot();
    const duoView = this.getOwnerDuoPanoramicView();
    const duoWeather = this.getDuoWeatherCapsule(duoView.spaceId);
    const atlasRecalled = this.ctx.atlas.recallStereoscopic("", {
      callerPrincipals: ["sugent_self", "owner:M"],
      maxNodes: 24,
      nowIso,
    });
    const runningSessionCount = (this.ctx.getLastScanResult()?.sessions ?? []).filter((s) => s.isRunning).length;
    return buildHolisticOwnerPortrait({
      ledger,
      atlasNodes: atlasRecalled.nodes,
      fleetProjects: fleet?.projects ?? [],
      duoView,
      duoWeather,
      mindJournal: this.ctx.mindLoop.getMindJournalSnapshot(12),
      runningSessionCount,
      nowIso,
    });
  }

  ingestExternalOwnerTurn(turn: { channel: string; userText: string; assistantReply: string }): void {
    const userText = String(turn.userText ?? "").trim();
    const assistantReply = String(turn.assistantReply ?? "").trim();
    if (!userText || !assistantReply) return;
    const surface: SiliconSurfaceId =
      turn.channel === "weixin" || turn.channel === "feishu" ? "im_owner" : "steward_hub";
    try {
      const tier0Hit = this.ctx.mindLoop.digestUserFeedbackTurn({ userText, surface }, this.ctx.nowIsoFn());
      if (tier0Hit) {
        const keys = this.ctx.getTier0DigestedTurnKeys();
        if (keys.size > 64) keys.clear();
        keys.add(`${turn.channel}:${userText}`);
      }
      this.ctx.mindLoop.extractTurnJudgmentDeterministically({ userText, assistantReply, surface }, this.ctx.nowIsoFn());
    } catch {
      /* ignore secret-like content */
    }
    this.ctx.postTurnDigester.scheduleTurnDigest({
      userText,
      assistantReply,
      channel: turn.channel || "web_ui",
      peerId: "owner",
    });
  }

  recallOwnerPanoramicForDsh(query = ""): string {
    const q = String(query ?? "").trim();
    if (!q) {
      return this.ctx.buildHolisticOwnerPortraitSnapshot().renderedBriefForLlm;
    }
    this.syncDuoMembraneToAtlas();
    const nowIso = this.ctx.nowIsoFn();
    const ledgerHits = this.ctx.ledger.queryContext(q, "owner_private");
    const atlasHits = this.ctx.atlas.recallStereoscopic(q, {
      callerPrincipals: ["sugent_self", "owner:M"],
      maxHops: 2,
      maxNodes: 12,
      nowIso,
    });
    const transcriptHits = this.ctx.chatRecall.recallChatHistory({
      query: q,
      channel: "all",
      ownerOnly: true,
      limit: 8,
    });
    const duoView = this.getOwnerDuoPanoramicView();
    const qLower = q.toLowerCase();
    const qTokens = qLower
      .split(/[\s,，、/]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    const matchesTokens = (text: string): boolean => {
      const hay = text.toLowerCase();
      if (hay.includes(qLower)) return true;
      return qTokens.some((tok) => hay.includes(tok));
    };
    const duoMatches = [
      ...(duoView.synastrySummary && (matchesTokens(duoView.synastrySummary) || /duo|双人|星晶|性格|大五|合盘|了解我|懂我|画像/.test(qLower))
        ? [`[双人合盘与性格底色] ${duoView.synastrySummary}`]
        : []),
      ...duoView.crystallizedCrystals
        .filter((c) => matchesTokens(`${c.title} ${c.summary} ${c.gentleAction ?? ""}`) || /duo|双人|星晶|关系|了解我|懂我/.test(qLower))
        .slice(0, 6)
        .map((c) => `[共认星晶·${c.kind}] ${c.title}：${c.summary}${c.gentleAction ? `（${c.gentleAction}）` : ""}`),
      ...duoView.activeCommitments
        .filter((m) => matchesTokens(`${m.title} ${m.detail}`) || /duo|双人|约定|了解我|懂我/.test(qLower))
        .slice(0, 5)
        .map((m) => `[双人微约定] ${m.title}：${m.detail}`),
      ...duoView.ownerReflections
        .filter((r) => matchesTokens(r.summary) || /duo|双人|日笺|复盘|了解我|懂我/.test(qLower))
        .slice(0, 5)
        .map((r) => `[M侧记录·${r.date}] ${r.summary}`),
    ];
    const sections: string[] = [];
    if (atlasHits.nodes.length > 0) {
      sections.push(
        "【宿主机立体图谱命中 (StereoscopicAtlas)】\n" +
          atlasHits.nodes.map((n) => `- [${n.plane}|${n.stratum}] ${n.name}：${n.summary}`).join("\n"),
      );
    }
    if (transcriptHits.items.length > 0) {
      const tLines = transcriptHits.items.map((item) => {
        const day = item.atIso.slice(0, 16).replace("T", " ");
        const who = item.role === "user" ? "主理人" : "Sugent";
        return `- [${day} | ${item.channel} | ${who}] ${item.snippet}`;
      });
      sections.push(
        `【跨渠道历史对话原话命中 (共匹配 ${transcriptHits.totalMatched} 条，展示最近 ${transcriptHits.items.length} 条)】\n` +
          tLines.join("\n"),
      );
    }
    if (ledgerHits.goals.length || ledgerHits.commitments.length || ledgerHits.guardrails.length || ledgerHits.relationships.length) {
      const lLines: string[] = [];
      for (const g of ledgerHits.goals) lLines.push(`- [北极星目标] ${g.title}（${g.northStarCriterion}）`);
      for (const c of ledgerHits.commitments) lLines.push(`- [承诺待办] ${c.summary}（${c.counterpartyOrRef}）`);
      for (const gr of ledgerHits.guardrails) lLines.push(`- [红线/品味] ${gr.statement}`);
      for (const r of ledgerHits.relationships) lLines.push(`- [联系人] ${r.name}（偏好:${r.preferences.join(";") || "无"} | 忌讳:${r.taboos.join(";") || "无"}）`);
      sections.push("【五维生命账本命中】\n" + lLines.join("\n"));
    }
    if (duoMatches.length > 0) {
      sections.push("【双人空间回流命中 (duo-site M+共创域，已物理隔离伴侣私密口袋)】\n" + duoMatches.map((x) => `- ${x}`).join("\n"));
    }
    if (/了解我|懂我|画像|性格|我是怎样/.test(qLower)) {
      sections.push(this.ctx.buildHolisticOwnerPortraitSnapshot().renderedBriefForLlm);
    }
    return sections.join("\n\n");
  }

  buildOwnerAgentBrief(conversationId?: string, userText?: string): string {
    const snap = this.ctx.ledger.snapshotForCaller("owner_private");
    const anchors = this.getOwnerDuoAnchors();
    const lessons = this.ctx.mindLoop.getCalibratedLessons(4);
    const loyalDissent = this.ctx.getLastLoyalDissent();
    const charter = buildSiliconCharterPrompt({
      surface: "im_owner",
      activeGoals: snap.goals.filter((g) => g.status === "active").slice(0, 3),
      openCommitments: snap.commitments.filter((c) => c.status === "open").slice(0, 5),
      duoProtectedWindows: anchors.map((a) => `${a.title}: ${a.detail}`),
      calibratedLessons: lessons,
      loyalDissentSignal: loyalDissent,
    });
    const guards = snap.guardrails.filter((g) => g.kind === "hard_redline" || g.kind === "tombstone").slice(0, 5);
    const domainNodes = this.ctx.atlas.listRecentNodes({
      planePrefix: "domain_work",
      strata: ["crystallized_wisdom", "verified_fact"],
      limit: 4,
    });
    const duoView = this.getOwnerDuoPanoramicView();
    const trimmedUserText = String(userText ?? "").trim();
    const duoRelevance = trimmedUserText
      ? classifyDuoContextRelevance({
          userText: trimmedUserText,
          duoProtectedWindows: anchors.map((a) => `${a.title}: ${a.detail}`),
          activeDuoAgreements: duoView.activeCommitments.map((m) => m.title),
          loyalDissentKind: loyalDissent?.kind ?? null,
        })
      : undefined;
    const parts = [charter];
    if (guards.length) parts.push(`【红线与墓碑】\n${guards.map((g) => `- ${g.statement}`).join("\n")}`);
    if (domainNodes.length) parts.push(`【工程与武器包沉淀 (domain_work)】\n${domainNodes.map((n) => `- [${n.plane}] ${n.name}：${n.summary}`).join("\n")}`);
    if (duoRelevance?.mode === "background_silent_ledger") {
      parts.push(duoRelevance.promptDirective);
    } else if (duoView.synastrySummary || duoView.crystallizedCrystals.length || duoView.activeCommitments.length) {
      const duoLines: string[] = [];
      if (duoView.synastrySummary) duoLines.push(`- 性格与合盘底色：${duoView.synastrySummary}`);
      for (const c of duoView.crystallizedCrystals.slice(0, 4)) {
        duoLines.push(`- 共认星晶「${c.title}」：${c.summary}`);
      }
      for (const m of duoView.activeCommitments.slice(0, 3)) {
        duoLines.push(`- 在途双人微约定「${m.title}」：${m.detail}`);
      }
      parts.push(`【双人空间记忆摘要 (duo-site M+共创域 · 后台算总账，前台看场合不生硬歪楼)】\n${duoLines.join("\n")}`);
    }
    const fleet = this.ctx.opsDomain().getMergedOpsFleetSnapshot();
    const allFleetProjects = fleet?.projects ?? [];
    const prioritizedFleet = allFleetProjects.filter(
      (p) => p.stage === "focus" || p.status === "running" || p.boardStatus === "pending_review" || p.gitSync?.needsAttention,
    );
    const focusLines = (prioritizedFleet.length > 0 ? prioritizedFleet : allFleetProjects)
      .slice(0, 8)
      .map((p) => {
        const rm = p.roadmapSummary?.overallProgress ?? p.roadmapSummary?.totals;
        const rmStr = rm?.total ? ` · 路线图 ${rm.done ?? 0}/${rm.total}` : "";
        const tk = p.tasksSummary?.counts;
        const tkStr = tk && (tk.inProgress + tk.todo) > 0 ? ` · 工单 ${tk.inProgress}在途/${tk.todo}待派` : "";
        const gs = p.gitSync;
        const gsParts: string[] = [];
        if (gs?.aheadCount) gsParts.push(`未push:${gs.aheadCount}`);
        if (gs?.behindCount) gsParts.push(`落后origin:${gs.behindCount}`);
        if (gs?.dirtyCount) gsParts.push(`未提交:${gs.dirtyCount}`);
        if (gs?.unmergedRemoteBranches?.length) gsParts.push(`待合PR分支:${gs.unmergedRemoteBranches.join(",")}`);
        const gsStr = gsParts.length ? ` · ⚠️Git(${gsParts.join(" ")})` : "";
        const goal = p.statusCard?.stageGoal ? `：${p.statusCard.stageGoal.slice(0, 60)}` : "";
        return `- ${p.displayName || p.projectKey} [${p.boardStatus || p.status || "idle"}${rmStr}${tkStr}${gsStr}]${goal}`;
      });
    parts.push([
      "【全域项目脉冲与全景知己工具指引】",
      ...(focusLines.length ? focusLines : ["- 暂无本地脉冲快照，可调用 steward_fleet(action='overview') 实时拉取。"]),
      "- 凡主理人询问你对他的了解/画像/性格/关系共识，按需调用 `steward_fleet(action='panoramic_portrait')` 或无参 `recall()` 实时拉取立体图谱、五维账本与双人空间共创记忆（已全量贯通，严禁声称“读不到 `/data` 图谱”或“了解为空”），并以敏锐知己视角做三阶立体侧写，顺势至多问 1~2 个具体小好奇。",
      "- 凡主理人询问过去聊过什么、某主题/某人历史讨论内容，优先调用 `steward_fleet(action='recall_chat_history', query=...)` 或 `steward_fleet(action='recall_memory', query=...)` 检索全渠道跨年历史原话与图谱，不必重复并发多次同类工具调用。",
      "- 凡主理人询问项目进展、未合入代码、路线图或工单队列（#slug 与 AC），或需跨端派单/销账，优先调用 `steward_fleet`（`overview` / `read_doc` / `dispatch_coding` / `complete_todo`）；未询问项目运维状态时，不要顺手调用 `overview` 把无关的编码工单报错硬插进私人或情感话题的回复里。",
      "- 凡主理人要求读取或检索已授权本机/项目文件或复盘报告，优先调用 `steward_fleet(action='read_authorized_file', subAction='search'|'read', fileQuery=..., filePath=...)`；若需在看板「Connected Folders」已激活本地文件夹中浏览、直接修改文档或回滚快照，调用 `steward_fleet(action='connected_folders', subAction='list'|'read_file'|'write_doc'|'undo_snapshot', folderId=..., relativePath=..., content=..., snapshotId=...)`（Git 代码改动会自动转交 Antigravity 门禁）；若需将本地文档整理或 GUI/重型脚本下沉后台队列执行，可调用 `steward_fleet(action='delegate_local_task', title=..., instruction=...)`。",
      "- 当日常对话或 Gemini 讨论碰撞出反常识洞察或踩坑教训，或主理人审看每周选题时，可调用 `steward_fleet(action='think_tank', subAction='capture_spark'|'weekly_brief'|'select_spark'|'propose_draft'|'publish_confirmed')` 打通公域智库选题与签发流。",
      "- 凡主理人要求新建、导入、微调或切换 Sugent 形象（Avatar），直接调用 `steward_fleet(action='avatar_studio', subAction='generate'|'import'|'activate'|'customize'|'list', title=..., prompt=..., docPath=<可选 inbox/或 media/参考图>)` 一步完成 3×3 姿态生成、自动抠图对齐与全局换装，并用 `present` 交付返回的 `workspacePortraitPath`，严禁先调 `generate_image` 再在 bash 用 `sips`/`PIL` 手工转 JPEG/PNG。",
      `- 主理人标准时区：${this.ctx.ownerTimeZone}；设置定时消息/提醒请用 rule_create（相对延迟支持 schedule="in 3m"），写入或查询带定时唤醒的待办请用 steward_fleet(action="upsert_todo"|"list_todos", dueAt="in 3m" | "YYYY-MM-DD HH:MM")。`,
      "- 若主理人对近期微信外联实况下达口径定调或嘱咐向某人传话/回复（如“告诉刚才那个人周五三点有空”或“以后张三问进度按标准版回”），优先调用 `steward_fleet(action='wechat_envoy', subAction='list_threads'|'steer_peer', peerQuery=..., directive=..., immediateMessage=...)` 并用自然口吻向主理人反馈结果。",
      "- 表达自然度铁律：面向主理人的最终回复一律使用清晰自然的人话，禁止裸露内部代码字段名、数据结构名、底层通信细节、原始指令编号（如 `ecmd-*`）或裸退出码，除非主理人明确要求排查技术细节。",
    ].join("\n"));
    const recentEnvoyThreads = this.ctx.wechatEnvoyCoordinator.listThreads(3);
    if (recentEnvoyThreads.length > 0) {
      const threadLines = recentEnvoyThreads.map((t) => {
        const lastPeer = [...t.recentTurns].reverse().find((x) => x.role === "peer")?.text ?? "";
        const lastEnvoy = [...t.recentTurns].reverse().find((x) => x.role === "envoy")?.text ?? "";
        const dirTag = t.standingDirective ? ` · 已定调:${t.standingDirective.slice(0, 40)}` : "";
        return `- ${t.peerDisplayName} (${t.peerId})${dirTag}：对方「${lastPeer.slice(0, 50)}」 / 已回「${lastEnvoy.slice(0, 50)}」`;
      });
      parts.push(`【微信外联最近实况】\n${threadLines.join("\n")}`);
    }
    const pendingItems: string[] = [];
    const synergySnap = this.ctx.directorSynergy.getStatusSnapshot();
    for (const pause of synergySnap.pendingPauses.slice(0, 2)) {
      pendingItems.push(
        `- [导演暂停·pauseId=${pause.pauseId}] ${pause.projectDisplayName}：${pause.question.slice(0, 60)}（可用 steward_fleet(action='director_synergy', subAction='decide_pause', pauseId='${pause.pauseId}', replyText=...) 处理）`,
      );
    }
    for (const review of synergySnap.pendingCompletionReviews.slice(0, 2)) {
      pendingItems.push(
        `- [收尾待验收·releaseId=${review.reviewId}] ${review.projectDisplayName}：${review.title.slice(0, 50)}（可用 steward_fleet(action='director_synergy', subAction='approve_completion'|'request_revision', releaseId='${review.reviewId}') 处理）`,
      );
    }
    for (const opsItem of Array.from(this.ctx.getStagedOpsInbox().values()).slice(0, 2)) {
      pendingItems.push(
        `- [Ops批件·id=${opsItem.id}] ${opsItem.title}：${(opsItem.summary || "待主理人拍板").slice(0, 50)}（可用 steward_fleet(action='ops_inbox', subAction='approve', approvalId='${opsItem.id}') 或 /ok ${opsItem.id} 处理）`,
      );
    }
    if (pendingItems.length > 0) {
      parts.push(`【当前待拍板事项】\n${pendingItems.slice(0, 4).join("\n")}`);
    }
    const decisionBrief = conversationId ? this.ctx.getDecisionHub()?.buildThreadDecisionPromptContext(conversationId) : "";
    if (decisionBrief) parts.push(decisionBrief);
    return parts.join("\n\n");
  }
}