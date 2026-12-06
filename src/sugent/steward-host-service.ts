import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ArtifactComprehensionPipeline, type ArtifactComprehensionInput, type ArtifactComprehensionResult } from "./antigravity-artifacts.js";
import { AntigravityStateReader, FleetPulseReader, ProjectPrivacyRegistry, canonicalizeProjectKey, type AntigravityScanResult, type AntigravitySessionSnapshot, type BridgeFleetCadenceEvent, type PrivacyTier, type ProjectPrivacyPolicy } from "./antigravity-bridge.js";
import { AntigravityDispatcher, PrivacyFilteredOpsProjectionSink, type DispatchOutcome, type PublicCanonPublisher } from "./antigravity-dispatcher.js";
import { DirectorSynergyOrchestrator, type AntigravityDelegationMode } from "./director-synergy-orchestrator.js";
import { CausalLedger, resolveUnifiedCausalLedgerDir } from "./causal-ledger.js";
import { resolveSugentGatewayConfig, selectModelForRole } from "./gateway.js";
import { SugentKnowledgeGraph, type SkillCandidateSummary } from "./knowledge-graph.js";
import { createAttentionBudgetGate, matchActiveDuoProtectedWindow, type OwnerFlowContext, type ProactiveCandidate } from "./proactive-cadence.js";
import { GardenerStateStore, type GardenerCycleInput, type GardenerCycleOutput, type SleepConsolidationOutput } from "./memory-gardener.js";
import { DomainPackRegistry } from "./domain-packs.js";
import { type UnifiedPreflightInput, type UnifiedPreflightVerdict } from "./policy-and-preflight-kernel.js";
import { PostTurnDigester } from "./post-turn-digester.js";
import { StereoscopicAtlas, type AtlasEdge, type AtlasNode, type AtlasPlaneSummary, type AtlasRecallResult, type EpisodeProvenanceResult } from "./stereoscopic-atlas.js";
import { EpistemicDigestionLoop, detectLoyalDissentSignal, type LoyalDissentAlert, type MindJournalSnapshot, type SiliconSurfaceId } from "./silicon-identity-core.js";
import { type OwnerDuoAnchor, type PartnerWeatherCapsule } from "./cognitive-membrane.js";
import { isConsciousOverrideConfirmation, isSelfPortraitInquiry, type DuoOwnerPanoramicView, type HolisticOwnerPortrait } from "./panoramic-confidant.js";
import { SuspendedRoundStore } from "./receipt-protocol.js";
import { StewardshipLedger, StewardshipLedgerError, type AddGuardrailInput, type CallerAccessDomain, type CommitmentItem, type ContextPartition, type GoalNorthStar, type RelationshipProfile, type TrustTier, type UpsertRelationshipInput, type ValueGuardrail } from "./stewardship-ledger.js";
import type { ModelRole } from "./types.js";
import { StewardConversationEngine, type StewardConversationIntent, type StewardConversationResult, type StewardConversationTurnInput } from "./steward-conversation.js";
import { SugentStewardMcpServer } from "./steward-mcp.js";
import { GeminiConnectedMcpServer, GeminiConnectedOAuthBroker } from "./gemini-connected-mcp.js";
import { type ImportGeminiTakeoutResult } from "./gemini-takeout-importer.js";
import { CapabilityAwarenessEngine, STEWARD_CAPABILITY_DESCRIPTORS, type CapabilityAwarenessSnapshot } from "./capability-awareness.js";
import { AuthorizedFileReader, type AuthorizedFileMatch, type AuthorizedProjectRoot, type ReadAuthorizedFileResult } from "./authorized-file-reader.js";
import { UniversalDropzone, type DropzoneChannel, type DropzoneOutcome } from "./universal-dropzone.js";
import { RepoBindingRegistry, type RepoBindingRecord, type UpsertRepoBindingInput } from "./repo-binding.js";
import { SafeRelaunchCoordinator, writeBootHealthyStamp, type PostBootNotice } from "./safe-relauncher.js";
import { LazyDesktopPermissionGate } from "./worktree-and-platform-guard.js";
import { SugentSIMStore, type SimEditAttempt } from "./self-improvement-memory.js";
import { SugentAvatarStudio } from "./avatar-studio.js";
import { ProviderRegistry } from "./provider-registry.js";
import { SugentModelCatalog } from "./model-catalog.js";
import { ModelPoolSyncer, type ProviderSyncResult } from "./model-pool-sync.js";
import { RoutingExperienceStore, type RoutingOperatingMode, type RoutingStrategyPreset } from "./routing-experience-store.js";
import { AdaptiveModelRouter, type AdaptiveRoutingDashboardSnapshot, type RouteDecisionPlan, type StewardLlmEndpoint, type StewardRouteMeta } from "./adaptive-router.js";
import { DuoStewardCrystallizer } from "./duo-steward-crystallizer.js";
import { OpsBridgeClient, type OpsCommitmentStatusUpdate, type OpsHumanCommitmentSyncItem, type OpsInboxItem, type OpsProjectPulseInput, type OpsPublicConciergeDecision, type OpsPublicConciergeItem, type OpsStewardPendingSnapshot, type OpsStewardProjectItem } from "./ops-bridge-client.js";
import { ThinkTankSparksService } from "./think-tank-canon-bridge.js";
import { E2eeOfflineDigestVault, PowerSaveBlockerController, type OfflineLedgerDigest, type PowerGuardMode, type PowerGuardStatus } from "./offline-digest-and-power-guard.js";
import { WeixinAdaptiveQuotaGuard, type IngestForwardedBriefingResult, type ThreeSecondForwardedBriefingResult } from "./weixin-quota-and-briefing.js";
import { EdgeTentacleHub, type EdgeAckCommandInput, type EdgeIngestPulseInput } from "./edge-tentacle-hub.js";
import { ChatTranscriptRecallService, type ChatHistoryRecallResult, type RecallChatHistoryInput } from "./chat-transcript-recall.js";
import { WeChatEnvoyAutonomousCoordinator, WeChatEnvoyPoller, WeChatEnvoySidecarClient, resolveWeChatEnvoyConfig, selectLightweightEnvoyModel, type EnvoyLightweightEndpoint, type WeChatEnvoyActionableInboundEvent, type WeChatEnvoyDmPolicy, type WeChatEnvoyGroupPolicy, type WeChatEnvoyPollCycleResult } from "./wechat-envoy-sidecar.js";
import { GroupChatScribe, type GroupScribeDigestCard } from "./group-chat-scribe.js";
import { AirTokenOpsBridgeClient, buildAirTokenBridgeMethods, type AirTokenOpsToolInput } from "./airtoken-ops-bridge.js";
import { WebDialogThreadRegistry } from "./dialog-threads.js";
import type { SugentDecisionHub } from "./decision-hub.js";
import { AutonomousInitiativeLoop, executeEnvelopedWebSearchBrief, resolveStewardSealWorkspaceDir, type AutonomousTickResult, type HostWebSearchPort, type SearchWebBriefResult } from "./autonomous-initiative-loop.js";
import { DevOpsScratchStore, ScopedCapabilityIssuer } from "./scoped-capability-ifc.js";
import { EnvironmentSourceStore } from "./environment-source-manifest.js";
import { ConnectedFoldersManager } from "./connected-folders.js";
import { MicroSheetService, type MicroSheetMintInput, type MintedMicroSheet } from "./micro-sheet-service.js";
import { OpenLoopSupervisor } from "./open-loop-supervisor.js";
import { completeChatCompletionText, sanitizeStewardVoice } from "./reflex-cortex.js";
import { createRedlineAuditTracker, type DeterministicRedlineId, type RedlineAuditEvent, type RedlineScoreboard } from "./deterministic-redlines.js";
import { DeterministicFanInReconciler, GoalPersistentScheduler } from "./parallel-goal-reconciler.js";
import { isCommitmentWakeupDue, ownerWallClock, resolveFlexibleDueAtIso, resolveOwnerTimeZone } from "./owner-timezone.js";
import { AtlasHostStateStore, readTrustTierStatsFromAtlas } from "./host/atlas-host-store.js";
import { StewardDirectorAndEdgeDomain } from "./host/director-and-edge-domain.js";
import { StewardEnvoyAndStudioDomain } from "./host/envoy-and-studio-domain.js";
import { StewardMemoryAndDuoDomain } from "./host/memory-and-duo-domain.js";
import { StewardOpsAndCommitmentsDomain } from "./host/ops-and-commitments-domain.js";
import { StewardPolicyAndDshFleetDomain } from "./host/policy-and-dsh-fleet-domain.js";
import {
  discoverConfigProjectRoots,
  discoverRegisteredProjectKeys,
  formatDropzoneReply,
  type LastRouteTurnRecord,
  type LocalTaskDelegationInput,
  type LocalTaskDelegationResult,
  type OpsCommitmentMetaEntry,
  type P10ExplorationGoalSummary,
  type P10ExplorationSummary,
  type ProjectPrivacyView,
  type RecentDropRecord,
  type StewardHostCoreContext,
  type StewardScheduleRulePort,
  type StewardWorkbenchSnapshot,
  type SugentStewardHostServiceOptions,
} from "./host/types.js";

export type { LocalTaskDelegationInput, LocalTaskDelegationResult, P10ExplorationGoalSummary, P10ExplorationSummary, ProjectPrivacyView, RecentDropRecord, StewardScheduleRulePort, StewardWorkbenchSnapshot, SugentStewardHostServiceOptions };

export class SugentStewardHostService {
  readonly ledger: StewardshipLedger;
  readonly privacy: ProjectPrivacyRegistry;
  readonly stateReader: AntigravityStateReader;
  readonly fleetReader: FleetPulseReader;
  readonly causalLedger: CausalLedger;
  readonly simStore: SugentSIMStore;
  readonly suspendedStore: SuspendedRoundStore;
  readonly thinkTank: ThinkTankSparksService;
  readonly canonPublisher: PublicCanonPublisher;
  readonly opsSink: PrivacyFilteredOpsProjectionSink;
  readonly artifacts: ArtifactComprehensionPipeline;
  readonly dispatcher: AntigravityDispatcher;
  readonly mcpServer: SugentStewardMcpServer;
  readonly repoBindings: RepoBindingRegistry;
  readonly relauncher: SafeRelaunchCoordinator;
  readonly desktopPermissions: LazyDesktopPermissionGate;
  readonly capabilityAwareness: CapabilityAwarenessEngine;
  readonly authorizedFiles: AuthorizedFileReader;
  readonly avatarStudio: SugentAvatarStudio;
  readonly modelCatalog: SugentModelCatalog;
  readonly modelPoolSync: ModelPoolSyncer;
  readonly routingExperience: RoutingExperienceStore;
  readonly adaptiveRouter: AdaptiveModelRouter;
  readonly powerGuard: PowerSaveBlockerController;
  readonly offlineVault: E2eeOfflineDigestVault;
  readonly weixinQuotaGuard: WeixinAdaptiveQuotaGuard;
  readonly edgeHub: EdgeTentacleHub;
  readonly chatRecall: ChatTranscriptRecallService;
  readonly wechatEnvoyClient: WeChatEnvoySidecarClient;
  readonly wechatEnvoyCoordinator: WeChatEnvoyAutonomousCoordinator;
  readonly wechatEnvoyPoller: WeChatEnvoyPoller;
  readonly groupScribe: GroupChatScribe;
  readonly airtokenOpsClient: AirTokenOpsBridgeClient;
  readonly duoCrystallizer: DuoStewardCrystallizer;
  readonly atlas: StereoscopicAtlas;
  readonly domainPacks: DomainPackRegistry;
  readonly gardenerStore: GardenerStateStore;
  readonly postTurnDigester: PostTurnDigester;
  readonly mindLoop: EpistemicDigestionLoop;
  readonly directorSynergy: DirectorSynergyOrchestrator;
  readonly autonomousLoop: AutonomousInitiativeLoop;
  readonly geminiOAuth: GeminiConnectedOAuthBroker;
  readonly geminiMcpServer: GeminiConnectedMcpServer;
  readonly capabilityIssuer: ScopedCapabilityIssuer;
  readonly devOpsScratch: DevOpsScratchStore;
  readonly envSources: EnvironmentSourceStore;
  readonly fanInReconciler: DeterministicFanInReconciler;
  readonly goalScheduler: GoalPersistentScheduler;
  readonly dialogThreads: WebDialogThreadRegistry;
  readonly ownerTimeZone: string;
  private readonly hostStore: AtlasHostStateStore;
  private readonly kg: SugentKnowledgeGraph;
  private readonly stewardDir: string;
  private decisionHub: SugentDecisionHub | undefined;
  private webSearchPort: HostWebSearchPort | undefined;
  private lastOwnerActivityMs = 0;
  private readonly unsubscribeKgDelta: () => void;
  private readonly airtokenOpsMethods: ReturnType<typeof buildAirTokenBridgeMethods>;
  private readonly homeDir: string;
  private lastBootNotice?: PostBootNotice;
  private lastRouteTurn?: LastRouteTurnRecord;
  private readonly budgetGate: ReturnType<typeof createAttentionBudgetGate>;
  private readonly nowIsoFn: () => string;
  private readonly viewedPath: string;
  private readonly prefsPath: string;
  private readonly pulseStatePath: string;
  private readonly viewedWatermarks: Record<string, number> = {};
  private readonly recentDrops: RecentDropRecord[] = [];
  private readonly conversationEngine: StewardConversationEngine<StewardWorkbenchSnapshot>;
  private quietHoursActive = false;
  private lastScanResult?: AntigravityScanResult;
  private lastCadenceScan?: StewardWorkbenchSnapshot["cadence"]["lastScan"];
  private lastMorningDrain?: StewardWorkbenchSnapshot["cadence"]["lastMorningDrain"];
  private remoteOpsSnapshot?: OpsStewardPendingSnapshot;
  private readonly remoteOpsSnapshotPath: string;
  private readonly stagedOpsInbox = new Map<string, OpsInboxItem>();
  private readonly opsCommitmentsMetaPath: string;
  private opsCommitmentsMeta: Record<string, OpsCommitmentMetaEntry> = {};
  private readonly pendingOpsCommitmentUpdates = new Map<string, OpsCommitmentStatusUpdate>();
  private readonly recentStewardTurns: Array<{ role: "user" | "assistant"; content: string }> = [];
  private readonly tier0DigestedTurnKeys = new Set<string>();
  private readonly dispatchedConversationIds = new Set<string>();
  private readonly pendingConfirmedStatusProjects = new Set<string>();
  private lastLoyalDissent: LoyalDissentAlert | null = null;
  private readonly opsDomainImpl: StewardOpsAndCommitmentsDomain;
  private readonly envoyDomainImpl: StewardEnvoyAndStudioDomain;
  private readonly directorDomainImpl: StewardDirectorAndEdgeDomain;
  private readonly memoryDomainImpl: StewardMemoryAndDuoDomain;
  private readonly policyDomainImpl: StewardPolicyAndDshFleetDomain;
  readonly connectedFolders: ConnectedFoldersManager;
  readonly microSheets: MicroSheetService;
  readonly openLoopSupervisor: OpenLoopSupervisor;
  private readonly redlineAuditTracker: ReturnType<typeof createRedlineAuditTracker>;

  constructor(private readonly opts: SugentStewardHostServiceOptions) {
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
    this.ownerTimeZone = resolveOwnerTimeZone(opts.timeZone);
    const homeDir = opts.homeDir ?? os.homedir();
    this.homeDir = homeDir;
    const nodeId = opts.nodeId ?? "local-mac";
    const nowMs = Date.parse(this.nowIsoFn()) || Date.now();
    const stewardDir = resolveUnifiedCausalLedgerDir(opts.dataDir);
    this.stewardDir = stewardDir;

    this.atlas = new StereoscopicAtlas(path.join(stewardDir, "atlas"));
    this.hostStore = new AtlasHostStateStore(this.atlas, this.nowIsoFn);
    this.connectedFolders = new ConnectedFoldersManager(this.hostStore);
    this.redlineAuditTracker = createRedlineAuditTracker(this.hostStore);
    this.openLoopSupervisor = new OpenLoopSupervisor({ kv: this.atlas, timeZone: this.ownerTimeZone });
    this.microSheets = new MicroSheetService({
      kvStore: this.atlas,
      nowFn: () => Date.parse(this.nowIsoFn()) || Date.now(),
      onSheetActed: (evt) => this.opsDomainImpl.handleMicroSheetActed(evt),
      getCanaryTokens: (sheet) =>
        sheet.audience === "external_shared" ? this.envoyDomainImpl.collectOwnerPrivateCanaryTokens() : [],
    });
    this.kg = opts.knowledgeGraph ?? new SugentKnowledgeGraph(":memory:");
    try {
      this.atlas.migrateLegacyJsonStoresToAtlas({
        dataDir: opts.dataDir,
        stewardDir,
        legacyKnowledgeGraph: opts.knowledgeGraph,
        nowIso: this.nowIsoFn(),
      });
      this.atlas.pruneExpiredMigrationBackups(nowMs);
    } catch {
      /* keep startup resilient if malformed legacy json exists */
    }
    this.unsubscribeKgDelta = opts.knowledgeGraph
      ? opts.knowledgeGraph.subscribeDelta((delta, atIso) => {
          try {
            this.atlas.ingestLegacyDelta(delta, "owner_life", atIso);
          } catch {
            /* ignore malformed legacy delta */
          }
        })
      : () => {};

    const p10DataDir = this.atlas.isMemory ? ":memory:" : opts.dataDir;
    const p10ClockMs = () => Date.parse(this.nowIsoFn()) || Date.now();
    const atlasDb = this.atlas.getDatabaseHandle();
    this.capabilityIssuer = new ScopedCapabilityIssuer({ dataDir: p10DataDir });
    this.devOpsScratch = new DevOpsScratchStore(p10DataDir);
    this.envSources = new EnvironmentSourceStore({ db: atlasDb, nowMs: p10ClockMs });
    this.fanInReconciler = new DeterministicFanInReconciler(atlasDb, { clockMs: p10ClockMs });
    this.goalScheduler = new GoalPersistentScheduler({ db: atlasDb, reconciler: this.fanInReconciler, clockMs: p10ClockMs });

    this.simStore = new SugentSIMStore({ dataDir: opts.dataDir, atlas: this.atlas, atlasOnly: true });
    this.domainPacks = new DomainPackRegistry({
      overridePacksDir: path.join(opts.dataDir, "packs"),
      isPackQuarantined: (packId) => this.simStore.isDomainPackQuarantined(packId),
    });
    this.ledger = new StewardshipLedger({
      dataDir: opts.dataDir,
      knowledgeGraph: opts.knowledgeGraph,
      budgetLedger: opts.localBudgets,
      atlas: this.atlas,
      atlasOnly: true,
    });
    this.privacy = new ProjectPrivacyRegistry({
      dataDir: opts.dataDir,
      registeredProjectKeys: discoverRegisteredProjectKeys(homeDir),
      nowIso: this.nowIsoFn,
    });
    this.causalLedger = new CausalLedger(stewardDir);
    this.suspendedStore = new SuspendedRoundStore(stewardDir);
    this.thinkTank = new ThinkTankSparksService({
      opsBridge: opts.opsBridge ?? new OpsBridgeClient({}),
      stateFilePath: path.join(stewardDir, "think-tank-sparks-and-drafts.json"),
      nowIso: this.nowIsoFn,
    });
    this.canonPublisher = this.thinkTank.canonPublisher;
    this.opsSink = new PrivacyFilteredOpsProjectionSink(this.privacy);
    this.artifacts = new ArtifactComprehensionPipeline({
      homeDir,
      sealWorkspaceDir: path.join(stewardDir, "seal-workspace"),
      privacyRegistry: this.privacy,
      ledger: this.ledger,
      getGatewayConfig: opts.getGatewayConfig,
      suspendedStore: this.suspendedStore,
    });
    const remoteOnlyDispatcher =
      opts.remoteOnlyDispatcher ?? (nodeId === "gce-hub" || process.env.SUGENT_REMOTE_AGENT_ONLY === "1");
    this.dispatcher = new AntigravityDispatcher({
      homeDir,
      runner: opts.agentApiRunner,
      ...(opts.agyRunner ? { agyRunner: opts.agyRunner } : {}),
      ...(opts.homeDir && !opts.agentApiRunner
        ? { binPath: path.join(homeDir, ".gemini", "antigravity", "bin", "agentapi") }
        : {}),
      causalLedger: this.causalLedger,
      sidecarsDir: opts.sidecarsDir ?? path.join(homeDir, ".gemini", "config", "sidecars"),
      ...(remoteOnlyDispatcher ? { remoteOnly: true } : {}),
      ...(typeof opts.remoteLauncherAvailable === "boolean" ? { remoteLauncherAvailable: opts.remoteLauncherAvailable } : {}),
      nowIso: this.nowIsoFn,
    });
    this.mcpServer = new SugentStewardMcpServer({
      ledger: this.ledger,
      privacyRegistry: this.privacy,
      suspendedStore: this.suspendedStore,
      canonPublisher: this.canonPublisher,
      opsSink: this.opsSink,
      nowIso: this.nowIsoFn,
    });
    this.stateReader = new AntigravityStateReader({
      homeDir,
      nodeId,
      bootstrappedAtMs: nowMs - 48 * 3_600_000,
      cutoverHours: 48,
    });
    this.fleetReader = new FleetPulseReader({
      stateFilePath: opts.fleetStatePath ?? path.join(stewardDir, ".ops_fleet_state.json"),
      fallbackNodeId: nodeId,
      nowIso: this.nowIsoFn,
    });
    this.budgetGate = createAttentionBudgetGate(
      this.hostStore.createCadenceBudgetPort(path.join(stewardDir, "cadence-budget.json")),
      0,
    );
    this.viewedPath = path.join(stewardDir, "viewed-sessions.json");
    this.prefsPath = path.join(stewardDir, "steward-prefs.json");
    this.pulseStatePath = path.join(stewardDir, "pulse-state.json");
    this.opsCommitmentsMetaPath = path.join(stewardDir, "ops-human-commitments-meta.json");
    this.remoteOpsSnapshotPath = path.join(stewardDir, "ops-remote-snapshot.json");
    this.opsCommitmentsMeta = this.hostStore.loadOpsCommitmentsMeta(this.opsCommitmentsMetaPath);
    const savedSnap = this.hostStore.loadRemoteOpsSnapshot(this.remoteOpsSnapshotPath);
    if (savedSnap) this.remoteOpsSnapshot = savedSnap;
    Object.assign(this.viewedWatermarks, this.hostStore.loadViewedWatermarks(this.viewedPath));
    this.quietHoursActive = Boolean(this.hostStore.loadPrefs(this.prefsPath).quietHoursActive);

    this.repoBindings = new RepoBindingRegistry({ dataDir: opts.dataDir, nowIso: this.nowIsoFn });
    this.relauncher = new SafeRelaunchCoordinator({ dataDir: opts.dataDir, requestGracefulQuit: opts.requestRelaunchQuit });
    this.desktopPermissions = new LazyDesktopPermissionGate();
    this.desktopPermissions.onAppBoot();
    this.powerGuard = new PowerSaveBlockerController({
      ...(opts.powerSaveBlockerDriver ? { driver: opts.powerSaveBlockerDriver } : {}),
    });
    this.offlineVault = new E2eeOfflineDigestVault({ dataDir: opts.dataDir });
    this.weixinQuotaGuard = new WeixinAdaptiveQuotaGuard();
    this.edgeHub = new EdgeTentacleHub({
      dataDir: opts.dataDir,
      edgeTokens: opts.edgeTokens,
      now: () => Date.parse(this.nowIsoFn()) || Date.now(),
    });
    this.chatRecall = opts.chatRecall ?? new ChatTranscriptRecallService({
      dataDir: opts.dataDir,
      atlas: this.atlas,
      nowMs: () => Date.parse(this.nowIsoFn()) || Date.now(),
    });
    this.chatRecall.attachAtlas(this.atlas);
    const wechatEnvoyCfg = resolveWeChatEnvoyConfig(opts.wechatEnvoyEnv ?? process.env);
    this.groupScribe = new GroupChatScribe({
      dataDir: opts.dataDir,
      atlas: this.atlas,
      atlasOnly: true,
      whitelistedGroupIds: wechatEnvoyCfg.allowedGroupIds,
      nowIso: this.nowIsoFn,
    });
    this.wechatEnvoyClient = new WeChatEnvoySidecarClient(wechatEnvoyCfg, {
      ...(opts.wechatEnvoyFetch ?? opts.llmFetch ? { fetchFn: opts.wechatEnvoyFetch ?? opts.llmFetch } : {}),
    });
    this.wechatEnvoyCoordinator = new WeChatEnvoyAutonomousCoordinator({
      dataDir: opts.dataDir,
      ownerDisplayName:
        (opts.conciergeBridge?.getStatus().ownerDisplayName &&
        opts.conciergeBridge.getStatus().ownerDisplayName !== "主理人"
          ? opts.conciergeBridge.getStatus().ownerDisplayName
          : opts.wechatEnvoyEnv?.SUGENT_OWNER_DISPLAY_NAME?.trim()) || "东辰",
      client: this.wechatEnvoyClient,
      resolveLightweightEndpoint: () => this.resolveLightweightEnvoyEndpoint(),
      recallPeerContext: (peerId) => this.recallWeChatEnvoyPeerContext(peerId),
      notifyOwner: (text, urgent) => this.notifyOwnerFromWeChatEnvoy(text, urgent),
      getSelfAliases: () => this.wechatEnvoyPoller.getConfig().selfAliases,
      resolveOwnerFreeSlot: (req) => this.envoyDomainImpl.resolveOwnerFreeSlot(req),
      mintSharedLiaisonSheet: (req) => this.envoyDomainImpl.mintSharedLiaisonSheet(req),
      ...(opts.llmFetch ? { fetchFn: opts.llmFetch } : {}),
      ...(opts.wechatEnvoyBriefingCoalesceMs !== undefined ? { briefingCoalesceMs: opts.wechatEnvoyBriefingCoalesceMs } : {}),
    });
    this.airtokenOpsClient = new AirTokenOpsBridgeClient({
      ...(opts.airtokenEnv ? { env: opts.airtokenEnv } : {}),
      ...(opts.airtokenFetch ?? opts.llmFetch ? { fetchFn: opts.airtokenFetch ?? opts.llmFetch } : {}),
      homeDir,
    });
    this.airtokenOpsMethods = buildAirTokenBridgeMethods(this.airtokenOpsClient);
    this.wechatEnvoyPoller = new WeChatEnvoyPoller({
      config: wechatEnvoyCfg,
      client: this.wechatEnvoyClient,
      dataDir: opts.dataDir,
      atlas: this.atlas,
      atlasOnly: true,
      onGroupAutoClaimed: (ev) => this.envoyDomainImpl.handleWeChatEnvoyAutoClaimed(ev),
      onGroupSilentMessage: (m) => this.envoyDomainImpl.handleWeChatEnvoySilentGroupMessage(m),
      onActionableInbound: (ev) => this.envoyDomainImpl.dispatchWeChatEnvoyPollerInbound(ev),
    });
    for (const mg of this.wechatEnvoyPoller.listManagedGroups()) {
      this.groupScribe.allowGroup(mg.groupId);
    }
    this.capabilityAwareness = new CapabilityAwarenessEngine({
      dataDir: opts.dataDir,
      manifestPath: opts.manifestPath,
      workspaceRoot: opts.workspaceRoot,
      knowledgeGraph: opts.knowledgeGraph,
      tools: STEWARD_CAPABILITY_DESCRIPTORS,
      nowIso: this.nowIsoFn,
    });
    this.authorizedFiles = new AuthorizedFileReader({
      homeDir,
      getProjectRoots: () => this.getAuthorizedProjectRoots(),
      privacyRegistry: this.privacy,
      ledger: this.ledger,
    });
    this.avatarStudio = new SugentAvatarStudio(opts.dataDir, {
      providerRegistry: opts.providerRegistry,
      customProviders: opts.customMediaProviders,
      defaultImageModel: opts.defaultImageModel,
      onStateMutated: opts.onAvatarStudioChanged,
      fetchImpl: opts.llmFetch,
    });
    this.conversationEngine = new StewardConversationEngine({
      getWorkbench: (d) => this.getWorkbench(d),
      getHolisticOwnerPortrait: () => this.buildHolisticOwnerPortraitSnapshot(),
      submitDropzone: (i) => this.submitDropzone(i),
      mutateTrust: (i) => this.mutateTrust(i),
      mutateGoal: (i) => this.mutateGoal(i),
      mutateCommitment: (i) => this.mutateCommitment(i),
      scanCadence: (i) => this.scanCadence(i),
      setQuietHours: (active, d) => this.setQuietHours(active, d),
      setProjectTier: (i) => this.setProjectTier(i),
      markSessionViewed: (i) => this.markSessionViewed(i),
      bindSelfRepo: (o) => this.bindSelfRepo(o),
      upsertRepoBinding: (i) => this.upsertRepoBinding(i),
      searchAuthorizedFiles: (i) => this.searchAuthorizedFiles(i),
      readAuthorizedFile: (i) => this.readAuthorizedFile(i),
      handleAirTokenShortcut: (t, d) => (d === "owner_private" ? this.handleAirTokenShortcut(t) : Promise.resolve({ handled: false })),
      ...(opts.conciergeBridge ? { executeConciergeCommand: (cmd, ch) => opts.conciergeBridge!.executeOwnerCommand(cmd, ch) } : {}),
    });
    this.modelCatalog = opts.modelCatalog ?? new SugentModelCatalog(opts.dataDir);
    const registryForPool = opts.providerRegistry ?? new ProviderRegistry(opts.dataDir);
    this.modelPoolSync = new ModelPoolSyncer({
      dataDir: opts.dataDir,
      providers: registryForPool,
      catalog: this.modelCatalog,
      fetchImpl: opts.llmFetch,
    });
    this.routingExperience = new RoutingExperienceStore({ dataDir: opts.dataDir });
    this.adaptiveRouter = new AdaptiveModelRouter({
      pool: this.modelPoolSync,
      experience: this.routingExperience,
      providers: registryForPool,
      catalog: this.modelCatalog,
      localBudgets: opts.localBudgets,
      causalLedger: this.causalLedger,
      getFallbackEndpoint: () => this.resolveLiveLlmEndpoint(),
    });
    this.webSearchPort = opts.webSearch;
    this.duoCrystallizer = new DuoStewardCrystallizer({
      dataDir: opts.dataDir,
      atlas: this.atlas,
      atlasOnly: true,
      getGatewayConfig: opts.getGatewayConfig,
      resolveRoleEndpoint: (role) => this.resolveLiveRoleEndpoint(role),
      fetchImpl: opts.llmFetch,
      ...(opts.duoBridgeTokens ? { bridgeTokens: opts.duoBridgeTokens } : {}),
      ...(opts.allowedDuoEnvoyGroupIds ? { allowedEnvoyGroupIds: opts.allowedDuoEnvoyGroupIds } : {}),
      onVaultUpdated: (sid) => {
        try {
          this.syncDuoMembraneToAtlas(sid);
        } catch {
          /* keep background duo distillation resilient */
        }
      },
      nowIso: this.nowIsoFn,
    });
    this.gardenerStore = new GardenerStateStore({ stewardDir, atlas: this.atlas, atlasOnly: true });
    this.dialogThreads = new WebDialogThreadRegistry(this.atlas);
    opts.conciergeBridge?.attachAtlas(this.atlas);
    this.mindLoop = new EpistemicDigestionLoop({ stewardDir, atlas: this.atlas, atlasOnly: true, nowIso: this.nowIsoFn });
    this.directorSynergy = new DirectorSynergyOrchestrator({ dataDir: opts.dataDir, mindLoop: this.mindLoop, nowIso: this.nowIsoFn });
    this.autonomousLoop = new AutonomousInitiativeLoop({
      dataDir: opts.dataDir,
      atlas: this.atlas,
      mindLoop: this.mindLoop,
      enableFleetAutoCoding: opts.enableFleetAutoCoding ?? process.env.SUGENT_ENABLE_AUTO_CODING === "1",
      ...(opts.autonomousDailyBudgetUsd !== undefined ? { dailyBudgetUsd: opts.autonomousDailyBudgetUsd } : {}),
      ...(opts.autonomousOwnerIdleGraceMs !== undefined ? { ownerIdleGraceMs: opts.autonomousOwnerIdleGraceMs } : {}),
      nowIso: this.nowIsoFn,
      getLedgerSnapshot: () => this.ledger.snapshotForCaller("owner_private"),
      getFleetProjects: () => this.getMergedOpsFleetSnapshot()?.projects ?? [],
      getProjectPrivacyTier: (projectKey) => {
        const tier = this.privacy.resolveProjectPolicy({ projectKey, title: projectKey }).tier;
        return tier === 0 ? "local_only" : tier === 1 ? "metadata_only" : "summary_allowed";
      },
      getRuntimeCapabilities: (project) => {
        const gw = this.opts.getGatewayConfig?.() ?? resolveSugentGatewayConfig(undefined, {});
        const hasLiveLlm = Boolean(this.resolveLiveLlmEndpoint()) || this.getRoutingDashboard().pool.healthyChatModels > 0;
        const localOnline = this.edgeHub.listNodes().some((n) => n.nodeId === "local-mac" && n.online);
        return {
          modeNoneOffline: !hasLiveLlm && !gw.baseUrl,
          hasLiveLlmEndpoint: hasLiveLlm,
          searchAvailable: Boolean(this.webSearchPort),
          remoteAgyAvailable: this.dispatcher.hasRemoteLauncherAvailable() || localOnline,
          localNodeOnline: localOnline,
          gitDirtyCount: project?.gitSync?.dirtyCount ?? 0,
          gitAheadCount: project?.gitSync?.aheadCount ?? 0,
          statusReviewState: project?.statusCard?.reviewState,
        };
      },
      isProtectedWindowOrQuiet: (checkIso) => ({
        quietHoursActive: this.quietHoursActive,
        inDuoProtectedWindow: matchActiveDuoProtectedWindow(checkIso, this.getOwnerDuoAnchors()).active,
      }),
      getLastOwnerActivityMs: () => this.lastOwnerActivityMs,
      searchWebBrief: (query, maxResults) =>
        executeEnvelopedWebSearchBrief({
          query,
          maxResults,
          callerDomain: "owner_private",
          sealWorkspaceDir: resolveStewardSealWorkspaceDir(this.opts.dataDir),
          searchPort: this.webSearchPort,
        }),
      recordAutonomousSpendUsd: (usd) => this.opts.recordUsageUsd?.(usd),
      dispatchRemoteBranchCoding: async (req) => {
        const out = await this.dispatchDirectorCoding({
          mode: req.conversationId ? "resume" : "new",
          ...(req.conversationId ? { conversationId: req.conversationId } : {}),
          title: req.title,
          prompt: req.prompt,
          projectQuery: req.projectDisplayName || req.projectKey,
          workspaceHint: req.projectDisplayName,
        });
        if (!out.ok) return { ok: false, reason: "errorCode" in out ? String(out.errorCode) : "dispatch_failed" };
        return { ok: true, commandId: out.command.id, ...(req.conversationId ? { conversationId: req.conversationId } : {}) };
      },
      ...(opts.delegateLocalTask
        ? {
            delegateDeepDiveTask: async (taskReq) => {
              const del = await opts.delegateLocalTask!({ title: taskReq.title, instruction: taskReq.instruction, channel: "web_ui" });
              return { ok: del.ok, ...(del.taskId ? { taskId: del.taskId } : {}) };
            },
          }
        : {}),
      synthesizeWithStewardLlm: (system, user) => {
        const fn = this.buildRoleCompleteFn("steward");
        return fn ? fn(system, user) : Promise.resolve("");
      },
      ...(opts.notifyOwner ? { notifyOwner: opts.notifyOwner } : {}),
      notifyOwnerSheet: async (payload) => {
        if (!opts.notifyOwner) return;
        const publicBaseUrl = this.resolvePublicBaseUrl();
        const minted = this.microSheets.mintSheet(payload.sheet, { ...(publicBaseUrl ? { publicBaseUrl } : {}) });
        const voice = sanitizeStewardVoice(payload.voiceText);
        const outbound = minted.url ? `${voice}\n${minted.url}` : minted.offlineTicketText;
        await Promise.resolve(opts.notifyOwner(outbound, { urgency: "normal", title: payload.sheet.title })).catch(() => undefined);
      },
    });
    this.postTurnDigester = new PostTurnDigester({
      knowledgeGraph: this.kg,
      ledger: this.ledger,
      atlas: this.atlas,
      assessorDigestHook: async (turn, nowIso) => {
        if (turn.channel === "concierge" || turn.channel === "wechat_envoy" || turn.peerId.startsWith("peer:")) return;
        const turnKey = `${turn.channel}:${turn.userText.trim()}`;
        if (this.tier0DigestedTurnKeys.delete(turnKey)) return;
        const surface: SiliconSurfaceId = turn.channel === "weixin" || turn.channel === "feishu" ? "im_owner" : "steward_hub";
        await this.mindLoop.digestTurnFeedbackDualTrack(
          { userText: turn.userText, assistantReply: turn.assistantReply, surface, assessorCompleteFn: this.buildRoleCompleteFn("assessor") },
          nowIso,
        );
      },
      ...(opts.syncBotMemoryEntry ? { syncMemoryEntry: opts.syncBotMemoryEntry } : {}),
      ...(opts.stewardCompleteFn ? { completeFn: opts.stewardCompleteFn } : {}),
      nowIso: this.nowIsoFn,
    });
    this.geminiOAuth = new GeminiConnectedOAuthBroker({
      dataDir: opts.dataDir,
      ...(opts.geminiOAuthEnv ? { env: opts.geminiOAuthEnv } : {}),
      nowMs: () => Date.parse(this.nowIsoFn()) || Date.now(),
    });
    this.geminiMcpServer = new GeminiConnectedMcpServer({
      dataDir: opts.dataDir,
      ledger: this.ledger,
      atlas: this.atlas,
      chatRecall: this.chatRecall,
      syncAtlasFromKnowledgeGraph: () => { this.syncDuoMembraneToAtlas(); },
      getPanoramicBrief: async (focusQuery) => {
        const [portraitOut, fleetOut] = await Promise.all([
          this.executeDshStewardFleetOp({ op: "panoramic_portrait", args: {}, isGroup: false, isObserveRule: false }),
          this.executeDshStewardFleetOp({ op: "overview", args: focusQuery ? { projectQuery: focusQuery } : {}, isGroup: false, isObserveRule: false }),
        ]);
        const localProjects = this.getWorkbench("owner_private").antigravity.projects.map((p) => ({
          projectKey: p.projectKey,
          displayName: p.displayName,
          tier: p.policy.tier,
          title: p.title,
          runningSessionCount: p.runningSessionCount,
        }));
        return { portrait: portraitOut.portrait, fleetOverview: fleetOut, localProjects };
      },
      completeCommitmentByRef: async (refText) => ({ ...(await this.completeCommitmentByRef(refText)) }),
      dispatchCodingTask: (args) =>
        this.executeDshStewardFleetOp({
          op: "dispatch_coding",
          args: {
            title: args.title,
            prompt: args.prompt,
            ...(args.projectQuery ? { projectQuery: args.projectQuery } : {}),
            ...(args.nodeId ? { targetNodeId: args.nodeId } : {}),
            ...(args.remoteProject ? { remoteProject: args.remoteProject } : {}),
          },
          isGroup: false,
          isObserveRule: false,
        }),
      onConversationDigest: async (turn) => {
        await this.postTurnDigester.digestTurnNow({
          channel: "gemini_app",
          peerId: turn.conversationId,
          userText: turn.userText,
          assistantReply: turn.assistantReply,
          plane: turn.plane,
          ...(turn.episodeId ? { episodeId: turn.episodeId } : {}),
        });
      },
      onCaptureTopicSpark: async (sparkInput) =>
        this.thinkTank.captureSpark({
          title: sparkInput.title,
          counterIntuitiveHook: sparkInput.counterIntuitiveHook,
          evidenceAnchor: sparkInput.evidenceAnchor,
          sourceKind: "gemini_drop",
          targetKind: sparkInput.targetKind ?? "insight_essay",
          ...(sparkInput.sourceRef ? { sourceRef: sparkInput.sourceRef } : {}),
        }),
      nowIso: this.nowIsoFn,
    });
    const ctx: StewardHostCoreContext = {
      opts,
      hostStore: this.hostStore,
      kg: this.kg,
      hasExplicitKnowledgeGraph: Boolean(opts.knowledgeGraph),
      fallbackKg: opts.knowledgeGraph,
      ownerTimeZone: this.ownerTimeZone,
      homeDir,
      stewardDir,
      nowIsoFn: this.nowIsoFn,
      atlas: this.atlas,
      ledger: this.ledger,
      privacy: this.privacy,
      stateReader: this.stateReader,
      fleetReader: this.fleetReader,
      causalLedger: this.causalLedger,
      simStore: this.simStore,
      suspendedStore: this.suspendedStore,
      thinkTank: this.thinkTank,
      canonPublisher: this.canonPublisher,
      opsSink: this.opsSink,
      artifacts: this.artifacts,
      dispatcher: this.dispatcher,
      repoBindings: this.repoBindings,
      relauncher: this.relauncher,
      capabilityAwareness: this.capabilityAwareness,
      authorizedFiles: this.authorizedFiles,
      avatarStudio: this.avatarStudio,
      modelCatalog: this.modelCatalog,
      modelPoolSync: this.modelPoolSync,
      routingExperience: this.routingExperience,
      adaptiveRouter: this.adaptiveRouter,
      powerGuard: this.powerGuard,
      edgeHub: this.edgeHub,
      chatRecall: this.chatRecall,
      wechatEnvoyClient: this.wechatEnvoyClient,
      wechatEnvoyCoordinator: this.wechatEnvoyCoordinator,
      wechatEnvoyPoller: this.wechatEnvoyPoller,
      groupScribe: this.groupScribe,
      airtokenOpsClient: this.airtokenOpsClient,
      airtokenOpsMethods: this.airtokenOpsMethods,
      duoCrystallizer: this.duoCrystallizer,
      domainPacks: this.domainPacks,
      gardenerStore: this.gardenerStore,
      postTurnDigester: this.postTurnDigester,
      mindLoop: this.mindLoop,
      directorSynergy: this.directorSynergy,
      autonomousLoop: this.autonomousLoop,
      budgetGate: this.budgetGate,
      connectedFolders: this.connectedFolders,
      opsCommitmentsMetaPath: this.opsCommitmentsMetaPath,
      remoteOpsSnapshotPath: this.remoteOpsSnapshotPath,
      pulseStatePath: this.pulseStatePath,
      recordRedlineAudit: (ev) => this.recordRedlineAudit(ev),
      writeConnectedFolderDoc: (input) => this.writeConnectedFolderDoc(input),
      previewConnectedFolderFile: (input) => this.previewConnectedFolderFile(input),
      undoConnectedFolderSnapshot: (snapshotId) => this.undoConnectedFolderSnapshot(snapshotId),
      getQuietHoursActive: () => this.quietHoursActive,
      getRecentDrops: () => this.recentDrops,
      getLastScanResult: () => this.lastScanResult,
      setLastCadenceScan: (v) => { this.lastCadenceScan = v; },
      setLastMorningDrain: (v) => { this.lastMorningDrain = v; },
      getOpsCommitmentsMeta: () => this.opsCommitmentsMeta,
      setOpsCommitmentsMeta: (v) => { this.opsCommitmentsMeta = v; },
      getPendingOpsCommitmentUpdates: () => this.pendingOpsCommitmentUpdates,
      getRemoteOpsSnapshot: () => this.remoteOpsSnapshot,
      setRemoteOpsSnapshotRaw: (v) => { this.remoteOpsSnapshot = v; },
      getStagedOpsInbox: () => this.stagedOpsInbox,
      getPendingConfirmedStatusProjects: () => this.pendingConfirmedStatusProjects,
      getDispatchedConversationIds: () => this.dispatchedConversationIds,
      getRecentStewardTurns: () => this.recentStewardTurns,
      getDecisionHub: () => this.decisionHub,
      getWebSearchPort: () => this.webSearchPort,
      getLastRouteTurn: () => this.lastRouteTurn,
      setLastRouteTurn: (v) => { this.lastRouteTurn = v; },
      currentDateKey: (iso) => this.currentDateKey(iso),
      localDateKeyFromIso: (iso) => ownerWallClock(Date.parse(iso) || Date.now(), this.ownerTimeZone).dateKey,
      scanAntigravity: () => this.scanAntigravity(),
      buildProjectViews: (sessions) => this.buildProjectViews(sessions),
      getAuthorizedProjectRoots: (scanOverride) => this.getAuthorizedProjectRoots(scanOverride),
      getWorkbench: (callerDomain) => this.getWorkbench(callerDomain),
      getP10ExplorationSummary: () => this.getP10ExplorationSummary(),
      resolveLiveRoleEndpoint: (role) => this.resolveLiveRoleEndpoint(role),
      buildRoleCompleteFn: (role) => this.buildRoleCompleteFn(role),
      resolveLiveLlmEndpoint: () => this.resolveLiveLlmEndpoint(),
      mutateGoal: (i) => this.mutateGoal(i),
      mutateCommitment: (i) => this.mutateCommitment(i),
      searchAuthorizedFiles: (i) => this.searchAuthorizedFiles(i),
      readAuthorizedFile: (i) => this.readAuthorizedFile(i),
      searchWebBrief: (i) => this.searchWebBrief(i),
      recallChatHistory: (i) => this.recallChatHistory(i as RecallChatHistoryInput),
      converse: (i) => this.converse(i),
      getTier0DigestedTurnKeys: () => this.tier0DigestedTurnKeys,
      getLastLoyalDissent: () => this.lastLoyalDissent ?? undefined,
      converseDeterministic: (i) => this.conversationEngine.converse(i),
      buildHolisticOwnerPortraitSnapshot: () => this.buildHolisticOwnerPortraitSnapshot(),
      hasLiveLlmEndpoint: () => this.hasLiveLlmEndpoint(),
      opsDomain: () => this.opsDomainImpl,
      envoyDomain: () => this.envoyDomainImpl,
      directorDomain: () => this.directorDomainImpl,
      memoryDomain: () => this.memoryDomainImpl,
      policyDomain: () => this.policyDomainImpl,
    };
    this.opsDomainImpl = new StewardOpsAndCommitmentsDomain(ctx, { openLoopSupervisor: this.openLoopSupervisor, microSheets: this.microSheets, resolvePublicBaseUrl: () => this.resolvePublicBaseUrl(), getOwnerDuoAnchors: () => this.getOwnerDuoAnchors() });
    this.envoyDomainImpl = new StewardEnvoyAndStudioDomain(ctx, { microSheets: this.microSheets, assembleOwnerCapsule: (o) => this.memoryDomainImpl.assembleOwnerHotReflexCapsule(o), recordOwnerStewardTurn: (t) => this.chatRecall.recordDirectStewardTurn(t), ingestOwnerTurn: (t) => this.ingestExternalOwnerTurn(t) });
    this.directorDomainImpl = new StewardDirectorAndEdgeDomain(ctx);
    this.memoryDomainImpl = new StewardMemoryAndDuoDomain(ctx);
    this.policyDomainImpl = new StewardPolicyAndDshFleetDomain(ctx);
    this.syncDuoMembraneToAtlas();
  }

  attachWebSearch(port: HostWebSearchPort | undefined): void { this.webSearchPort = port; }
  attachDecisionHub(hub: SugentDecisionHub): void { this.decisionHub = hub; }

  async searchWebBrief(input: { query: string; maxResults?: number; callerDomain?: CallerAccessDomain }): Promise<SearchWebBriefResult & Record<string, unknown>> {
    const res = await executeEnvelopedWebSearchBrief({
      query: input.query,
      maxResults: input.maxResults,
      callerDomain: input.callerDomain ?? "owner_private",
      sealWorkspaceDir: resolveStewardSealWorkspaceDir(this.opts.dataDir),
      searchPort: this.webSearchPort,
    });
    return { ...res };
  }

  async runAutonomousIdleTick(opts?: { nowIso?: string; forceIgnoreIdleGrace?: boolean }): Promise<AutonomousTickResult> {
    return this.autonomousLoop.runIdleTick(opts);
  }

  dispose(): void {
    this.unsubscribeKgDelta();
    this.envoyDomainImpl.dispose();
    this.wechatEnvoyCoordinator.dispose();
    this.postTurnDigester.dispose();
    this.duoCrystallizer.dispose();
    this.chatRecall.close();
    try { this.devOpsScratch.close(); } catch { /* ignore */ }
    try { this.atlas.close(); } catch { /* ignore */ }
  }

  hasLiveLlmEndpoint(): boolean { return Boolean(this.resolveLiveLlmEndpoint()); }
  private resolveLiveLlmEndpoint(): StewardLlmEndpoint | undefined { return this.resolveLiveRoleEndpoint("steward"); }

  private buildRoleCompleteFn(role: "assessor" | "steward"): ((system: string, user: string) => Promise<string>) | undefined {
    const ep = this.resolveLiveRoleEndpoint(role);
    const fetchFn = this.opts.llmFetch ?? globalThis.fetch;
    if (!ep && !this.opts.stewardCompleteFn) return undefined;
    return async (system: string, user: string): Promise<string> => {
      if (ep?.baseUrl && ep.apiKey && typeof fetchFn === "function") {
        try {
          const text = await completeChatCompletionText({
            baseUrl: ep.baseUrl,
            apiKey: ep.apiKey,
            model: ep.model,
            system,
            user,
            temperature: 0.1,
            fetchFn,
            signal: AbortSignal.timeout(30_000),
          });
          if (text?.trim()) return text.trim();
        } catch { /* fallback */ }
      }
      return this.opts.stewardCompleteFn ? this.opts.stewardCompleteFn(system, user) : "";
    };
  }

  private resolveLiveRoleEndpoint(role: "assessor" | "executor" | "computer_use" | "steward"): StewardLlmEndpoint | undefined {
    const gw = this.opts.getGatewayConfig?.() ?? resolveSugentGatewayConfig(undefined, {});
    if (gw.baseUrl && gw.apiKey) return { baseUrl: gw.baseUrl, apiKey: gw.apiKey, model: selectModelForRole(gw, role) };
    const def = this.opts.providerRegistry?.getDefaultProvider();
    if (def?.enabled && def.baseUrl) {
      const routingKey = role === "computer_use" ? "computerUse" : role;
      const explicitRoleModel = this.opts.providerRegistry?.routing?.[routingKey];
      const fallback = def.defaultModel || def.models?.[0] || selectModelForRole(gw, role);
      const picked = role === "assessor" ? selectLightweightEnvoyModel(explicitRoleModel, def.models ?? [], fallback) : explicitRoleModel || fallback;
      return { baseUrl: def.baseUrl, apiKey: def.apiKey, model: picked };
    }
    return undefined;
  }

  private resolveLightweightEnvoyEndpoint(): EnvoyLightweightEndpoint | undefined {
    const ep = this.resolveLiveRoleEndpoint("assessor");
    if (!ep) return undefined;
    const def = this.opts.providerRegistry?.getDefaultProvider();
    const explicitAssessor = this.opts.providerRegistry?.routing?.assessor;
    const poolModels = this.modelPoolSync.listChatCandidates().map((m) => m.rawModelId);
    return { ...ep, model: selectLightweightEnvoyModel(explicitAssessor, Array.from(new Set([...(def?.models ?? []), ...poolModels])), ep.model) };
  }

  setQuietHours(active: boolean, callerDomain: CallerAccessDomain = "owner_private"): { quietHoursActive: boolean; workbench: StewardWorkbenchSnapshot } {
    this.quietHoursActive = Boolean(active);
    this.hostStore.savePrefs({ quietHoursActive: this.quietHoursActive });
    return { quietHoursActive: this.quietHoursActive, workbench: this.getWorkbench(callerDomain) };
  }

  markSessionViewed(input: { conversationId: string; callerDomain?: CallerAccessDomain }): { ok: true; watermarkMs: number; workbench: StewardWorkbenchSnapshot } {
    const watermarkMs = Date.now() + 60_000;
    this.viewedWatermarks[input.conversationId] = watermarkMs;
    this.hostStore.saveViewedWatermarks(this.viewedWatermarks);
    return { ok: true, watermarkMs, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  setProjectTier(input: { projectKey: string; tier: PrivacyTier; callerDomain?: CallerAccessDomain }): { policy: ProjectPrivacyPolicy; workbench: StewardWorkbenchSnapshot } {
    return { policy: this.privacy.setProjectTier(input.projectKey, input.tier, "user_override"), workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  upsertRepoBinding(input: UpsertRepoBindingInput, callerDomain: CallerAccessDomain = "owner_private"): { ok: true; binding: RepoBindingRecord; workbench: StewardWorkbenchSnapshot } {
    return { ok: true, binding: this.repoBindings.upsertBinding(input), workbench: this.getWorkbench(callerDomain) };
  }

  bindSelfRepo(opts: { repoRoot?: string; targetAppBundlePath?: string; pinnedConversationId?: string } = {}, callerDomain: CallerAccessDomain = "owner_private"): { ok: true; binding: RepoBindingRecord; workbench: StewardWorkbenchSnapshot } {
    return { ok: true, binding: this.repoBindings.bindSugentSelfRepo(opts), workbench: this.getWorkbench(callerDomain) };
  }

  removeRepoBinding(bindingId: string, callerDomain: CallerAccessDomain = "owner_private"): { ok: boolean; workbench: StewardWorkbenchSnapshot } {
    return { ok: this.repoBindings.removeBinding(bindingId), workbench: this.getWorkbench(callerDomain) };
  }

  async markBootHealthy(pid: number, version: string): Promise<PostBootNotice | undefined> {
    const nowMs = Date.now();
    writeBootHealthyStamp(this.opts.dataDir, { pid, version, startedAtMs: nowMs, startedAtIso: new Date(nowMs).toISOString() });
    const notice = this.relauncher.reconcilePostBootTransaction(this.nowIsoFn());
    if (notice) this.lastBootNotice = notice;
    return notice;
  }

  prepareOwnerInteractiveTurn(input: {
    text: string;
    channel?: DropzoneChannel;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
  }): RouteDecisionPlan | undefined {
    if (
      this.lastRouteTurn &&
      this.routingExperience.detectImplicitUserCorrection(
        { userText: this.lastRouteTurn.text, atMs: this.lastRouteTurn.atMs },
        input.text,
      )
    ) {
      this.adaptiveRouter.recordAttemptOutcome({
        decisionId: this.lastRouteTurn.decisionId,
        targetId: this.lastRouteTurn.targetId,
        archetype: this.lastRouteTurn.archetype,
        ok: false,
        signalSource: "user_correction",
      });
    }
    this.goalScheduler.preemptForInteractiveTurn();
    this.lastOwnerActivityMs = Date.parse(this.nowIsoFn()) || Date.now();
    try {
      const tier0Hit = this.mindLoop.digestUserFeedbackTurn(
        { userText: input.text, surface: input.channel === "weixin" || input.channel === "feishu" ? "im_owner" : "steward_hub" },
        this.nowIsoFn(),
      );
      if (tier0Hit) {
        if (this.tier0DigestedTurnKeys.size > 64) this.tier0DigestedTurnKeys.clear();
        this.tier0DigestedTurnKeys.add(`${input.channel ?? "web_ui"}:${input.text.trim()}`);
      }
    } catch { /* ignore */ }
    try { this.autonomousLoop.ingestTurnForCuriosity({ userText: input.text, channel: input.channel, nowIso: this.nowIsoFn() }); } catch { /* ignore */ }
    const snap = this.ledger.snapshotForCaller("owner_private");
    this.lastLoyalDissent = detectLoyalDissentSignal({
      userText: input.text,
      activeGoals: snap.goals,
      openCommitments: snap.commitments,
      guardrails: snap.guardrails,
      duoAnchors: this.getOwnerDuoAnchors(),
      nowIso: this.nowIsoFn(),
    });
    const routePlan = this.adaptiveRouter.planRoute({ role: "steward", text: input.text });
    if (routePlan) {
      this.lastRouteTurn = {
        text: input.text,
        ...(input.history ? { history: input.history } : {}),
        ...(input.channel ? { channel: input.channel } : {}),
        decisionId: routePlan.decisionId,
        targetId: routePlan.primary.targetId,
        archetype: routePlan.archetype,
        tier: routePlan.primary.tier,
        atMs: Date.now(),
      };
    }
    return routePlan;
  }

  async tryHandleDeterministicOwnerTurn(input: { text: string; channel?: DropzoneChannel }): Promise<{ handled: true; intent: StewardConversationIntent; reply: string } | { handled: false }> {
    this.goalScheduler.preemptForInteractiveTurn();
    this.lastOwnerActivityMs = Date.parse(this.nowIsoFn()) || Date.now();
    const trimmedTurn = input.text.trim();
    const groupModeRes = this.envoyDomainImpl.tryHandleOwnerGroupModeReply(trimmedTurn);
    if (groupModeRes.handled && groupModeRes.reply) {
      return { handled: true, intent: "wechat_envoy_group_mode", reply: groupModeRes.reply };
    }
    if (/^(?:深挖|继续深挖|\/deepdive)(?:\s+[\s\S]+)?$/i.test(trimmedTurn)) {
      const deepRes = await this.autonomousLoop.triggerDeepDiveFromWhisper({ replyText: trimmedTurn, nowIso: this.nowIsoFn() });
      if (deepRes.ok) return { handled: true, intent: "curiosity_deep_dive", reply: deepRes.replyMarkdown };
    }
    const synSnap = this.directorSynergy.getStatusSnapshot();
    if (Object.keys(synSnap.proxyTrails).length > 0 && /(?:代拍错了|不该替我选|以后先请示)/.test(trimmedTurn)) {
      this.directorSynergy.recordOwnerProxyCorrection({ ownerFeedback: trimmedTurn, nowIso: this.nowIsoFn() });
    }
    if (synSnap.pendingPauses.length > 0 && /^(?:[1-3]|\/pse\s+[\s\S]+)$/i.test(trimmedTurn)) {
      const cleanReply = trimmedTurn.replace(/^\/pse\s+/i, "").trim();
      const resolved = await this.executeDirectorSynergyOp("respond_pause", { replyText: cleanReply });
      if (resolved.ok) {
        const pauseObj = resolved.pause as { ownerReply?: string; projectDisplayName?: string } | undefined;
        return { handled: true, intent: "director_pause_reply", reply: `已把你的决策「${pauseObj?.ownerReply ?? cleanReply}」发回「${pauseObj?.projectDisplayName ?? "当前项目"}」原会话继续推进。` };
      }
    }
    if (synSnap.pendingPauses.length === 0 && synSnap.pendingCompletionReviews.length > 0 && (/^(?:1|验收通过)[！!。\s]*$/i.test(trimmedTurn) || /^(?:2\s*[:：]\s*[\s\S]+|\/revise\s+[\s\S]+|(?:打回|返工)\s*[:：]\s*[\s\S]+)$/i.test(trimmedTurn))) {
      const revOut = await this.executeDirectorSynergyOp("respond_completion", { replyText: trimmedTurn });
      if (revOut.ok && typeof revOut.message === "string") {
        return { handled: true, intent: revOut.action === "confirmed" ? "director_completion_confirmed" : "director_completion_revise", reply: revOut.message };
      }
    }
    if (synSnap.pendingPauses.length === 0 && /^(?:[1-3]|\/auto\s+[1-3]|取消自驱|暂缓自驱)[！!。\s]*$/i.test(trimmedTurn)) {
      const autoResolved = await this.autonomousLoop.resolveEscalationReply({ replyText: trimmedTurn, nowIso: this.nowIsoFn() });
      if (autoResolved.handled) return { handled: true, intent: "autonomous_escalation_reply", reply: autoResolved.replyText };
    }
    return { handled: false };
  }

  async converse(
    input: StewardConversationTurnInput & { history?: Array<{ role: "user" | "assistant"; content: string }> },
  ): Promise<StewardConversationResult<StewardWorkbenchSnapshot> & { modelUsed?: string; toolCallsExecuted?: string[]; routeMeta?: StewardRouteMeta }> {
    const callerDomain: CallerAccessDomain = input.callerDomain ?? "owner_private";
    let routePlan: RouteDecisionPlan | undefined;
    if (callerDomain === "owner_private") {
      const det = await this.tryHandleDeterministicOwnerTurn(input);
      if (det.handled) {
        this.recentStewardTurns.push({ role: "user", content: input.text });
        this.recentStewardTurns.push({ role: "assistant", content: det.reply });
        return { ok: true, intent: det.intent, reply: det.reply, workbench: this.getWorkbench(callerDomain) };
      }
      routePlan = this.prepareOwnerInteractiveTurn(input);
      if (isSelfPortraitInquiry(input.text)) {
        const portrait = this.buildHolisticOwnerPortraitSnapshot();
        const reply = `${portrait.renderedBriefForLlm}\n\n（如需进一步修正偏好，直接告诉我就好）`;
        this.recentStewardTurns.push({ role: "user", content: input.text });
        this.recentStewardTurns.push({ role: "assistant", content: reply });
        return { ok: true, intent: "holistic_portrait", reply, workbench: this.getWorkbench(callerDomain) };
      }
      if (
        this.lastLoyalDissent?.kind === "impulsive_overdrive" &&
        this.lastLoyalDissent.requiresConsciousConfirm &&
        !isConsciousOverrideConfirmation(input.text)
      ) {
        this.ledger.upsertResource(
          { partition: "work_project", kind: "personal_archive", title: `暂存备忘（劝阻暂缓执行）：${input.text.trim().slice(0, 80)}`, metadata: { source: "earnest_pushback_hold" } },
          this.nowIsoFn(),
        );
        const reply = [this.lastLoyalDissent.mirrorMessage, this.lastLoyalDissent.alternativeProposal].filter(Boolean).join("\n\n");
        this.recentStewardTurns.push({ role: "user", content: input.text });
        this.recentStewardTurns.push({ role: "assistant", content: reply });
        return { ok: true, intent: "earnest_pushback", reply, workbench: this.getWorkbench(callerDomain) };
      }
    }
    const out: StewardConversationResult<StewardWorkbenchSnapshot> & { modelUsed?: string; toolCallsExecuted?: string[]; routeMeta?: StewardRouteMeta } =
      await this.conversationEngine.converse({ ...input, callerDomain });
    if (out.ok && callerDomain === "owner_private") {
      this.recentStewardTurns.push({ role: "user", content: input.text });
      this.recentStewardTurns.push({ role: "assistant", content: out.reply });
      if (this.recentStewardTurns.length > 12) this.recentStewardTurns.splice(0, this.recentStewardTurns.length - 12);
      this.postTurnDigester.scheduleTurnDigest({ userText: input.text, assistantReply: out.reply, channel: input.channel ?? "web_ui", peerId: "owner" });
      try {
        this.mindLoop.extractTurnJudgmentDeterministically(
          { userText: input.text, assistantReply: out.reply, surface: input.channel === "weixin" || input.channel === "feishu" ? "im_owner" : "steward_hub" },
          this.nowIsoFn(),
        );
      } catch { /* ignore */ }
      out.workbench.mindJournal = this.mindLoop.getMindJournalSnapshot(12);
      out.workbench.loyalDissent = this.lastLoyalDissent;
      if (routePlan) {
        this.adaptiveRouter.recordAttemptOutcome({ decisionId: routePlan.decisionId, targetId: routePlan.primary.targetId, archetype: routePlan.archetype, ok: true, signalSource: "turn_complete" });
      }
    }
    return { ...out, ...(routePlan && out.ok ? { modelUsed: routePlan.primary.rawModelId } : {}) };
  }

  private makeDropzone(): UniversalDropzone {
    const live = this.resolveLiveLlmEndpoint();
    return new UniversalDropzone({
      ledger: this.ledger,
      knowledgeGraph: this.opts.knowledgeGraph,
      atlasRecall: (q, recallOpts) => ({
        nodes: this.queryAtlas({ q, ...(recallOpts?.planes ? { planes: recallOpts.planes } : {}), maxNodes: recallOpts?.maxNodes ?? 12 }).recall?.nodes ?? [],
      }),
      gatewayConfig: this.opts.getGatewayConfig?.() ?? resolveSugentGatewayConfig(undefined, {}),
      ...(live
        ? {
            adviseGenerator: async ({ input, contextSummary, model }) => {
              const f = this.opts.llmFetch ?? fetch;
              try {
                const res = await f(`${live.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${live.apiKey}`, "User-Agent": "Sugent/0.1" },
                  body: JSON.stringify({ model: model || live.model, messages: [{ role: "system", content: "你是主人的贴身参谋，请结合下方目标、忌讳与红线上下文，直接用自然精炼的中文给出利弊判断与可落地的建议。" }, { role: "user", content: `问题：${input.text}\n\n账本参考：\n${contextSummary}` }] }),
                  signal: AbortSignal.timeout(45_000),
                });
                if (!res.ok) return "";
                const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
                return String(json.choices?.[0]?.message?.content ?? "").trim();
              } catch { return ""; }
            },
          }
        : {}),
    });
  }

  private currentDateKey(iso = this.nowIsoFn()): string {
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) ? ownerWallClock(parsed, this.ownerTimeZone).dateKey : iso.slice(0, 10);
  }

  private scanAntigravity(): { scan: AntigravityScanResult; fleetEvents: BridgeFleetCadenceEvent[] } {
    const nowMs = Date.parse(this.nowIsoFn()) || Date.now();
    const scan = this.stateReader.scan({
      nowMs,
      bootstrappedAtMs: nowMs - 48 * 3_600_000,
      externalReadWatermarkMs: this.viewedWatermarks,
    });
    this.lastScanResult = scan;
    return { scan, fleetEvents: this.fleetReader.read() };
  }

  private buildProjectViews(sessions: readonly AntigravitySessionSnapshot[]): ProjectPrivacyView[] {
    const grouped = new Map<string, {
      workspaceRoot?: string;
      displayName: string;
      aliases: Set<string>;
      title: string;
      latestMs: number;
      sessionCount: number;
      runningSessions: Array<{ conversationId: string; title: string; stepCount: number; activeSubagentCount: number }>;
      subagentCount: number;
      volumeOffline: boolean;
    }>();
    for (const s of sessions) {
      const prev = grouped.get(s.projectKey);
      const ms = s.effectiveLastModifiedMs ?? s.lastModifiedMs ?? 0;
      const slug = s.projectKey.replace(/^repo:[^/]+\//, "").replace(/^local:[^:]+:/, "");
      const folderBase = s.workspaceRoot ? path.basename(s.workspaceRoot) : "";
      const runningEntry = s.isRunning ? { conversationId: s.conversationId, title: s.title || s.conversationId.slice(0, 8), stepCount: s.stepCount, activeSubagentCount: s.activeSubagentCount } : null;
      if (!prev) {
        grouped.set(s.projectKey, {
          ...(s.workspaceRoot ? { workspaceRoot: s.workspaceRoot } : {}),
          displayName: s.projectDisplayName || slug,
          aliases: new Set([s.projectDisplayName, slug, folderBase, s.projectKey].filter(Boolean)),
          title: s.title || s.projectDisplayName || slug,
          latestMs: ms,
          sessionCount: 1,
          runningSessions: runningEntry ? [runningEntry] : [],
          subagentCount: s.subagentCount,
          volumeOffline: s.volumeOffline,
        });
      } else {
        prev.sessionCount += 1;
        prev.subagentCount += s.subagentCount;
        if (s.projectDisplayName) prev.aliases.add(s.projectDisplayName);
        if (slug) prev.aliases.add(slug);
        if (folderBase) prev.aliases.add(folderBase);
        if (runningEntry) prev.runningSessions.push(runningEntry);
        if (ms > prev.latestMs) {
          prev.latestMs = ms;
          if (s.title) prev.title = s.title;
          if (s.projectDisplayName && s.sessionRole === "interactive") prev.displayName = s.projectDisplayName;
        }
      }
    }
    return Array.from(grouped.entries())
      .sort((a, b) => ((b[1].runningSessions.length > 0 ? 1 : 0) - (a[1].runningSessions.length > 0 ? 1 : 0)) || (b[1].latestMs - a[1].latestMs))
      .slice(0, 24)
      .map(([projectKey, meta]) => {
        const policy = this.privacy.resolveProjectPolicy({ projectKey, ...(meta.workspaceRoot ? { workspaceRoot: meta.workspaceRoot } : {}), title: meta.title, isExternalVolume: meta.volumeOffline });
        const preview = this.privacy.sanitizeForProjectTier(
          { projectKey, title: meta.title, summary: `最近根会话：${meta.title}（含 ${meta.subagentCount} 个子代理）`, markdown: `## 治理摘要\n- 项目：${meta.displayName}\n- 根会话数：${meta.sessionCount}`, workspaceRoot: meta.workspaceRoot ?? "" },
          projectKey,
          policy.tierEpoch,
        );
        return { projectKey, displayName: meta.displayName, aliases: Array.from(meta.aliases), ...(meta.workspaceRoot ? { workspaceRoot: meta.workspaceRoot } : {}), title: meta.title, sessionCount: meta.sessionCount, runningSessionCount: meta.runningSessions.length, runningSessions: meta.runningSessions.slice(0, 3), subagentCount: meta.subagentCount, policy, preview };
      });
  }

  private getAuthorizedProjectRoots(scanOverride?: AntigravityScanResult): AuthorizedProjectRoot[] {
    const byPath = new Map<string, AuthorizedProjectRoot>();
    for (const r of discoverConfigProjectRoots(this.homeDir)) {
      byPath.set(path.resolve(r.rootPath), r);
    }
    const scan = scanOverride ?? this.lastScanResult ?? this.scanAntigravity().scan;
    for (const s of scan.sessions) {
      if (!s.workspaceRoot) continue;
      const p = path.resolve(s.workspaceRoot);
      if (!byPath.has(p) && fs.existsSync(p)) {
        byPath.set(p, { projectKey: s.projectKey, displayName: s.projectDisplayName || path.basename(p), rootPath: p, sourceKind: "project_workspace" });
      }
    }
    for (const b of this.repoBindings.listBindings()) {
      const p = path.resolve(b.repoRoot);
      if (!byPath.has(p) && fs.existsSync(p)) {
        byPath.set(p, { projectKey: b.projectKey, displayName: b.alias, rootPath: p, sourceKind: "bound_repo" });
      }
    }
    return Array.from(byPath.values());
  }

  searchAuthorizedFiles(input: { query?: string; projectQuery?: string; conversationId?: string; callerDomain?: CallerAccessDomain; limit?: number } = {}): AuthorizedFileMatch[] {
    return this.authorizedFiles.searchFiles(input);
  }

  readAuthorizedFile(input: { filePath?: string; fileQuery?: string; projectQuery?: string; conversationId?: string; offsetChars?: number; maxChars?: number; callerDomain?: CallerAccessDomain }): ReadAuthorizedFileResult {
    return this.authorizedFiles.readFile(input);
  }

  getCapabilitySnapshot(): CapabilityAwarenessSnapshot {
    return this.capabilityAwareness.snapshot(this.getAuthorizedProjectRoots().length);
  }

  recallChatHistory(input: RecallChatHistoryInput = {}): ChatHistoryRecallResult {
    return this.chatRecall.recallChatHistory(input);
  }

  getP10ExplorationSummary(): P10ExplorationSummary {
    const capabilityPublicKeyFingerprint = crypto.createHash("sha256").update(this.capabilityIssuer.getPublicKeyPem(), "utf8").digest("hex").slice(0, 16);
    const envSummary = this.envSources.getEnvironmentSummary();
    const rawGoals = this.goalScheduler.listGoals();
    let activeGoals = 0;
    let convergedGoals = 0;
    let preemptedGoals = 0;
    let budgetExceededGoals = 0;
    const goals: P10ExplorationGoalSummary[] = rawGoals.map((g) => {
      if (g.state === "ACTIVE") activeGoals += 1;
      else if (g.state === "CONVERGED") convergedGoals += 1;
      else if (g.state === "PREEMPTED") preemptedGoals += 1;
      else if (g.state === "BUDGET_EXCEEDED") budgetExceededGoals += 1;
      const progressPct =
        g.state === "CONVERGED" ? 100 : g.totalEstimatedItems > 0 ? Math.min(100, Math.max(0, Math.round((g.processedItems / g.totalEstimatedItems) * 100))) : 0;
      return {
        goalId: g.goalId,
        title: g.title,
        compartment: g.compartment,
        sourceId: g.sourceId,
        state: g.state,
        priority: g.priority,
        processedItems: g.processedItems,
        totalEstimatedItems: g.totalEstimatedItems,
        progressPct,
        tokenBudgetRemaining: g.tokenBudgetRemaining,
        usdMicrosRemaining: g.usdMicrosRemaining,
        updatedAtMs: g.updatedAtMs,
      };
    });
    return {
      capabilityPublicKeyFingerprint,
      connectedSources: envSummary.connectedSources,
      totalUnreadDelta: envSummary.totalUnreadDelta,
      activeGoals,
      convergedGoals,
      preemptedGoals,
      budgetExceededGoals,
      goals,
      sources: envSummary.sources,
    };
  }

  getWorkbench(callerDomain: CallerAccessDomain = "owner_private"): StewardWorkbenchSnapshot {
    const nowIso = this.nowIsoFn();
    const dateKey = this.currentDateKey(nowIso);
    const ledger = this.ledger.snapshotForCaller(callerDomain);
    const budgetStatus = this.ledger.queryContext("", callerDomain, Date.parse(nowIso) || Date.now()).budgetStatus;
    const { scan, fleetEvents } = this.scanAntigravity();
    const sortedSessions = [...scan.sessions].sort(
      (a, b) => ((b.isRunning ? 1 : 0) - (a.isRunning ? 1 : 0)) || ((b.effectiveLastModifiedMs ?? b.lastModifiedMs ?? 0) - (a.effectiveLastModifiedMs ?? a.lastModifiedMs ?? 0)),
    );
    const totalSubagentsFolded = scan.sessions.reduce((acc, s) => acc + s.subagentCount, 0);
    const { activeTierEdges, supersededTierEdges } = readTrustTierStatsFromAtlas(this.atlas, this.opts.knowledgeGraph);
    const live = this.resolveLiveLlmEndpoint();
    const gw = this.opts.getGatewayConfig?.() ?? resolveSugentGatewayConfig(undefined, {});
    const routing = this.getRoutingDashboard();
    const latestDecision = routing.recentDecisions[0];
    return {
      callerDomain,
      quietHoursActive: this.quietHoursActive,
      activeModel: latestDecision?.rawModelId ?? live?.model ?? selectModelForRole(gw, "steward"),
      llmLive: Boolean(live) || routing.pool.healthyChatModels > 0,
      ledger,
      ...(budgetStatus ? { budgetStatus } : {}),
      trustKgStats: { activeTierEdges, supersededTierEdges },
      cadence: {
        dateKey,
        state: this.budgetGate.getState(dateKey),
        ...(this.lastCadenceScan ? { lastScan: this.lastCadenceScan } : {}),
        ...(this.lastMorningDrain ? { lastMorningDrain: this.lastMorningDrain } : {}),
      },
      antigravity: {
        scannedAtIso: scan.scannedAtIso,
        surfacesScanned: scan.surfacesScanned,
        totalSessions: scan.sessions.length,
        totalSubagentsFolded,
        sessions: sortedSessions.slice(0, 30),
        projects: this.buildProjectViews(sortedSessions),
        fleetEvents,
      },
      ...(this.opts.conciergeBridge ? { concierge: this.opts.conciergeBridge.getWorkbench(Date.now()) } : {}),
      recentDrops: this.recentDrops.slice(0, 12),
      vibeCoding: {
        bindings: this.repoBindings.listBindings(),
        pipelines: [],
        ...(this.lastBootNotice ? { lastBootNotice: this.lastBootNotice } : {}),
      },
      capabilities: this.capabilityAwareness.snapshot(this.getAuthorizedProjectRoots(scan).length),
      ...(callerDomain === "owner_private"
        ? {
            skillCandidates: this.kg.listSkillCandidates({ threshold: 3 }),
            atlasStats: this.atlas.getPlaneSummary(),
            mindJournal: this.mindLoop.getMindJournalSnapshot(12),
            duoAnchors: this.getOwnerDuoAnchors(),
            loyalDissent: this.lastLoyalDissent,
            disambiguationCards: this.gardenerStore.getState().pendingDisambiguationCards ?? [],
            autonomousInitiative: this.autonomousLoop.getStatusSnapshot(nowIso),
            p10Exploration: this.getP10ExplorationSummary(),
            duoSummary: (() => {
              const vault = this.duoCrystallizer.getVaultSnapshot();
              return {
                spaceId: vault.spaceId,
                activeCrystalCount: vault.crystals.crystallized.length,
                candidateCrystalCount: vault.crystals.candidates.length,
                commitmentCount: vault.commitments.filter((c) => c.status === "active" || c.status === "echoed").length,
                weather: this.getDuoWeatherCapsule(vault.spaceId),
                ...(vault.pocketSummary ? { pocketSummary: vault.pocketSummary } : {}),
                bridge: this.duoCrystallizer.getBridgeDiagnostics(),
              };
            })(),
            ...(() => {
              const mergedFleet = this.getMergedOpsFleetSnapshot();
              const pendingGroupDigests = this.groupScribe.listDigests({ status: "pending_approval" });
              const pubQueue = this.getPublicConciergeQueue();
              const envoyThreads = this.wechatEnvoyCoordinator.listThreads(5);
              const synSnap = this.directorSynergy.getStatusSnapshot();
              return {
                ...(mergedFleet ? { opsFleet: mergedFleet } : {}),
                ...(pendingGroupDigests.length ? { groupDigests: pendingGroupDigests } : {}),
                ...(pubQueue.length ? { publicConciergeQueue: pubQueue } : {}),
                ...(envoyThreads.length ? { wechatEnvoyThreads: envoyThreads } : {}),
                awayBridge: { pendingPauses: synSnap.pendingPauses, pendingCompletionReviews: synSnap.pendingCompletionReviews },
              };
            })(),
          }
        : {}),
      routing,
      ...(this.opts.hotUpdatePort ? { hotUpdate: this.getHotUpdateStatus() } : {}),
    };
  }

  async submitDropzone(input: { text: string; channel?: DropzoneChannel; partition?: ContextPartition; callerDomain?: CallerAccessDomain; filePaths?: string[] }): Promise<{
    ok: true; outcome: DropzoneOutcome; formattedReply: string; workbench: StewardWorkbenchSnapshot;
  }> {
    const callerDomain: CallerAccessDomain = input.callerDomain ?? "owner_private";
    const defaultPartition: ContextPartition = input.partition ?? (callerDomain === "owner_private" ? "personal_life" : callerDomain);
    const nowIso = this.nowIsoFn();
    const inputId = `drop-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
    const outcome = await this.makeDropzone().handle({
      inputId,
      channel: input.channel ?? "web_ui",
      partition: defaultPartition,
      callerDomain,
      text: String(input.text ?? ""),
      ...(input.filePaths?.length ? { filePaths: input.filePaths } : {}),
      receivedAtIso: nowIso,
    });
    const formattedReply = formatDropzoneReply(outcome);
    this.recentDrops.unshift({ inputId, channel: input.channel ?? "web_ui", callerDomain, text: String(input.text ?? ""), outcome, formattedReply, atIso: nowIso });
    if (this.recentDrops.length > 24) this.recentDrops.length = 24;
    return { ok: true, outcome, formattedReply, workbench: this.getWorkbench(callerDomain) };
  }

  mutateTrust(input: { id: string; action: "observe" | "promote_l3" | "downgrade"; ownerConfirmed?: boolean; targetTier?: TrustTier; directiveText?: string; callerDomain?: CallerAccessDomain }): {
    ok: boolean; errorCode?: string; message?: string; profile?: RelationshipProfile; canSuggestPromotion?: boolean; workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.nowIsoFn();
    try {
      if (input.action === "observe") {
        const res = this.ledger.recordVerifiedObservation(input.id, nowIso);
        return { ok: true, profile: res.profile, canSuggestPromotion: res.canSuggestPromotion, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
      }
      if (input.action === "promote_l3") {
        const profile = this.ledger.promoteTrustTier(input.id, "L3_shadow_autonomous", { ownerConfirmed: Boolean(input.ownerConfirmed), nowIso });
        return { ok: true, profile, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
      }
      const profile = input.directiveText?.trim()
        ? this.ledger.applyOwnerTrustDirective(input.id, input.directiveText, nowIso)
        : this.ledger.downgradeTrustTier(input.id, input.targetTier ?? "L1_whisper_prompt", "manual_ui_downgrade", nowIso);
      return { ok: true, profile, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
    } catch (err) {
      const code = err instanceof StewardshipLedgerError ? err.code : "TRUST_ERROR";
      return { ok: false, errorCode: code, message: err instanceof Error ? err.message : String(err), workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
    }
  }

  mutateGoal(input: { action: "upsert" | "status"; id?: string; partition?: ContextPartition; title?: string; northStarCriterion?: string; status?: GoalNorthStar["status"]; supersedeGoalId?: string; callerDomain?: CallerAccessDomain }): {
    ok: boolean; errorCode?: string; message?: string; goal?: GoalNorthStar; activeGoals?: GoalNorthStar[]; workbench: StewardWorkbenchSnapshot;
  } {
    const callerDomain = input.callerDomain ?? "owner_private";
    const nowIso = this.nowIsoFn();
    try {
      const goal = input.action === "status" && input.id && input.status
        ? this.ledger.updateGoalStatus(input.id, input.status, nowIso)
        : this.ledger.upsertGoal(
            { ...(input.id ? { id: input.id } : {}), partition: input.partition ?? "work_project", title: input.title ?? "未命名主目标", northStarCriterion: input.northStarCriterion ?? "按时验收通过", ...(input.status ? { status: input.status } : {}) },
            { ...(input.supersedeGoalId ? { supersedeGoalId: input.supersedeGoalId } : {}), nowIso },
          );
      return { ok: true, goal, workbench: this.getWorkbench(callerDomain) };
    } catch (err) {
      const code = err instanceof StewardshipLedgerError ? err.code : "GOAL_ERROR";
      const activeGoals = this.ledger.snapshotForCaller("owner_private").goals.filter((g) => g.status === "active");
      return { ok: false, errorCode: code, message: err instanceof Error ? err.message : String(err), activeGoals, workbench: this.getWorkbench(callerDomain) };
    }
  }

  mutateCommitment(input: {
    action: "upsert" | "status"; id?: string; partition?: ContextPartition; direction?: CommitmentItem["direction"];
    summary?: string; counterpartyOrRef?: string; dueAt?: string; snoozeUntil?: string; remindLeadDays?: number;
    status?: CommitmentItem["status"]; callerDomain?: CallerAccessDomain;
  }): { ok: true; commitment: CommitmentItem; workbench: StewardWorkbenchSnapshot; roadmapItemId?: string; nextAiHint?: string } {
    const callerDomain = input.callerDomain ?? "owner_private";
    const nowIso = this.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const localDateKey = ownerWallClock(nowMs, this.ownerTimeZone).dateKey;
    const rawDue = input.snoozeUntil ?? input.dueAt;
    const normalizedDueAt = rawDue ? (resolveFlexibleDueAtIso(rawDue, this.ownerTimeZone, nowMs) ?? rawDue.trim()) : undefined;
    let derivedStatus = input.status;
    if (input.action === "upsert" && !derivedStatus && input.snoozeUntil && normalizedDueAt) {
      derivedStatus = isCommitmentWakeupDue(normalizedDueAt, nowMs, localDateKey).due ? "open" : "snoozed";
    }
    const commitment = input.action === "status" && input.id && input.status
      ? this.ledger.updateCommitmentStatus(input.id, input.status, nowIso)
      : this.ledger.upsertCommitment({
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
      this.autonomousLoop.recordCommitmentCompleted(commitment.id, nowIso);
      const ownerRel = this.ledger.snapshotForCaller("owner_private").relationships.find((r) => r.subjectType === "owner_trust");
      if (ownerRel) this.ledger.recordVerifiedObservation(ownerRel.id, nowIso);
      const prevMeta = this.opsCommitmentsMeta[commitment.id];
      if (commitment.id.startsWith("todo:") || prevMeta) {
        roadmapItemId = prevMeta?.roadmapItemId;
        nextAiHint = prevMeta?.nextAiHint;
        if (prevMeta) {
          this.opsCommitmentsMeta[commitment.id] = { ...prevMeta, updatedAt: commitment.updatedAt, status: "closed" };
          this.hostStore.saveOpsCommitmentsMeta(this.opsCommitmentsMeta);
        }
        const upd: OpsCommitmentStatusUpdate = { id: commitment.id, status: "closed", updatedAt: commitment.updatedAt };
        this.pendingOpsCommitmentUpdates.set(commitment.id, upd);
        if (this.opts.opsBridge?.isConfigured() && this.opts.opsBridge.isStewardHub()) {
          void this.opts.opsBridge.stewardSync({ commitmentUpdates: [upd] }).then((r) => { if (r.ok) this.pendingOpsCommitmentUpdates.delete(commitment.id); }).catch(() => {});
        }
      }
    }
    this.opts.onWakeupScheduleChanged?.();
    return { ok: true, commitment, workbench: this.getWorkbench(callerDomain), ...(roadmapItemId ? { roadmapItemId } : {}), ...(nextAiHint ? { nextAiHint } : {}) };
  }

  importGeminiTakeout(input: Parameters<StewardMemoryAndDuoDomain["importGeminiTakeout"]>[0]): ImportGeminiTakeoutResult { return this.memoryDomainImpl.importGeminiTakeout(input); }
  importGeminiTakeoutAsync(input: Parameters<StewardMemoryAndDuoDomain["importGeminiTakeoutAsync"]>[0]): Promise<ImportGeminiTakeoutResult> { return this.memoryDomainImpl.importGeminiTakeoutAsync(input); }
  ingestDomainWorkNode(input: { id: string; projectKey: string; kind: AtlasNode["kind"]; stratum: "verified_fact" | "digested_state" | "crystallized_wisdom"; name: string; summary: string; tags: string[] }): void { this.memoryDomainImpl.ingestDomainWorkNode(input); }
  mutateGuardrail(input: Partial<AddGuardrailInput> & { action?: "add" | "delete"; callerDomain?: CallerAccessDomain }) { return this.memoryDomainImpl.mutateGuardrail(input); }
  mutateRelationship(input: Partial<UpsertRelationshipInput> & { callerDomain?: CallerAccessDomain }) { return this.memoryDomainImpl.mutateRelationship(input); }
  queryAtlas(input?: Parameters<StewardMemoryAndDuoDomain["queryAtlas"]>[0]) { return this.memoryDomainImpl.queryAtlas(input); }
  mutateAtlasNode(input: { action: "promote_stratum" | "supersede_node" | "tombstone_node"; nodeId: string; reason?: string }): { ok: boolean; errorCode?: string; node?: AtlasNode; summary: AtlasPlaneSummary } { return this.memoryDomainImpl.mutateAtlasNode(input); }
  traceAtlasProvenance(input: { nodeId: string; callerDomain?: CallerAccessDomain }): EpisodeProvenanceResult & { ok: boolean } { return this.memoryDomainImpl.traceAtlasProvenance(input); }
  getMindJournal(limit = 30): MindJournalSnapshot & { ok: true } { return this.memoryDomainImpl.getMindJournal(limit); }
  reconcileMindJudgment(input: Parameters<StewardMemoryAndDuoDomain["reconcileMindJudgment"]>[0]) { return this.memoryDomainImpl.reconcileMindJudgment(input); }
  runGardener(partial: Partial<Omit<GardenerCycleInput, "nowIso" | "ledger" | "recentRounds">> & { forceWeeklyCalibration?: boolean } = {}): GardenerCycleOutput { return this.memoryDomainImpl.runGardener(partial); }
  runGardenerAsync(partial: Partial<Omit<GardenerCycleInput, "nowIso" | "ledger" | "recentRounds">> & { forceWeeklyCalibration?: boolean } = {}): Promise<GardenerCycleOutput & { sleepConsolidation?: SleepConsolidationOutput }> { return this.memoryDomainImpl.runGardenerAsync(partial); }
  getOwnerDuoAnchors(spaceId?: string): OwnerDuoAnchor[] { return this.memoryDomainImpl.getOwnerDuoAnchors(spaceId); }
  getOwnerDuoPanoramicView(spaceId?: string): DuoOwnerPanoramicView { return this.memoryDomainImpl.getOwnerDuoPanoramicView(spaceId); }
  syncDuoMembraneToAtlas(spaceId?: string) { return this.memoryDomainImpl.syncDuoMembraneToAtlas(spaceId); }
  getDuoWeatherCapsule(spaceId?: string): PartnerWeatherCapsule { return this.memoryDomainImpl.getDuoWeatherCapsule(spaceId); }
  converseDuoWithMembrane(params: Parameters<DuoStewardCrystallizer["converseAsDuoSteward"]>[0]) { return this.memoryDomainImpl.converseDuoWithMembrane(params); }
  streamConverseDuoWithMembrane(params: Parameters<DuoStewardCrystallizer["streamConverseAsDuoSteward"]>[0]) { return this.memoryDomainImpl.streamConverseDuoWithMembrane(params); }
  buildHolisticOwnerPortraitSnapshot(): HolisticOwnerPortrait { return this.memoryDomainImpl.buildHolisticOwnerPortraitSnapshot(); }
  recallOwnerPanoramicForDsh(query = ""): string { return this.memoryDomainImpl.recallOwnerPanoramicForDsh(query); }
  ingestExternalOwnerTurn(turn: { channel: string; userText: string; assistantReply: string }): void { this.memoryDomainImpl.ingestExternalOwnerTurn(turn); }
  setPublicBaseUrl(url: string | undefined): void { this.envoyDomainImpl.setPublicBaseUrl(url); }
  resolvePublicBaseUrl(): string | undefined { return this.envoyDomainImpl.resolvePublicBaseUrl(); }
  mintOwnerSheet(spec: MicroSheetMintInput): MintedMicroSheet {
    const publicBaseUrl = this.resolvePublicBaseUrl();
    return this.microSheets.mintSheet(spec, { ...(publicBaseUrl ? { publicBaseUrl } : {}) });
  }
  setWeixinRemainingQuotaProvider(fn: (() => number | undefined) | undefined): void { this.envoyDomainImpl.setWeixinRemainingQuotaProvider(fn); }
  buildOwnerAgentBrief(conversationId?: string, userText?: string, handoff?: { alreadySaidUtterance?: string; slowBrainFocus?: string }): string {
    return this.memoryDomainImpl.buildOwnerAgentBrief(conversationId, userText, handoff ?? this.envoyDomainImpl.getSlowBrainHandoff(conversationId));
  }

  comprehendSession(input: ArtifactComprehensionInput): Promise<ArtifactComprehensionResult> { return this.directorDomainImpl.comprehendSession(input); }
  dispatchAntigravity(input: Parameters<StewardDirectorAndEdgeDomain["dispatchAntigravity"]>[0]): Promise<DispatchOutcome> { return this.directorDomainImpl.dispatchAntigravity(input); }
  ingestEdgeNodePulse(input: EdgeIngestPulseInput & { unviewedGraceMs?: number }) { return this.directorDomainImpl.ingestEdgeNodePulse(input); }
  ingestDirectSessionStop(input: Parameters<StewardDirectorAndEdgeDomain["ingestDirectSessionStop"]>[0]) { return this.directorDomainImpl.ingestDirectSessionStop(input); }
  dispatchEdgeAntigravity(input: Parameters<StewardDirectorAndEdgeDomain["dispatchEdgeAntigravity"]>[0]) { return this.directorDomainImpl.dispatchEdgeAntigravity(input); }
  recordDeferredOwnerNotice(input: Parameters<StewardDirectorAndEdgeDomain["recordDeferredOwnerNotice"]>[0]) { return this.directorDomainImpl.recordDeferredOwnerNotice(input); }
  handleEdgeCommandAck(commandId: string, input: EdgeAckCommandInput) { return this.directorDomainImpl.handleEdgeCommandAck(commandId, input); }
  dispatchDirectorCoding(input: Parameters<StewardDirectorAndEdgeDomain["dispatchEdgeAntigravity"]>[0]) { return this.directorDomainImpl.dispatchDirectorCoding(input); }
  executeDirectorSynergyOp(subAction: string, args: Record<string, unknown>) { return this.directorDomainImpl.executeDirectorSynergyOp(subAction, args); }

  setRemoteOpsSnapshot(snapshot: OpsStewardPendingSnapshot | undefined): void { this.opsDomainImpl.setRemoteOpsSnapshot(snapshot); }
  getRemoteOpsSnapshot(): OpsStewardPendingSnapshot | undefined { return this.opsDomainImpl.getRemoteOpsSnapshot(); }
  getMergedOpsFleetSnapshot(): OpsStewardPendingSnapshot | undefined { return this.opsDomainImpl.getMergedOpsFleetSnapshot(); }
  peekPendingConfirmedStatusProjects(): string[] { return this.opsDomainImpl.peekPendingConfirmedStatusProjects(); }
  ackConfirmedStatusProjects(projectKeys: readonly string[]): void { this.opsDomainImpl.ackConfirmedStatusProjects(projectKeys); }
  refreshRemoteOpsSnapshot() { return this.opsDomainImpl.refreshRemoteOpsSnapshot(); }
  stageOpsInboxProposal(item: OpsInboxItem): void { this.opsDomainImpl.stageOpsInboxProposal(item); }
  proposeOpsInbox(input: Parameters<StewardOpsAndCommitmentsDomain["proposeOpsInbox"]>[0]) { return this.opsDomainImpl.proposeOpsInbox(input); }
  collectLocalOpsProjectPulses(): OpsProjectPulseInput[] { return this.opsDomainImpl.collectLocalOpsProjectPulses(); }
  approveOpsInbox(approvalId?: string) { return this.opsDomainImpl.approveOpsInbox(approvalId); }
  getPublicConciergeQueue(): OpsPublicConciergeItem[] { return this.opsDomainImpl.getPublicConciergeQueue(); }
  replyPublicConcierge(decision: OpsPublicConciergeDecision) { return this.opsDomainImpl.replyPublicConcierge(decision); }
  readProjectGovernanceDoc(input: Parameters<StewardOpsAndCommitmentsDomain["readProjectGovernanceDoc"]>[0]) { return this.opsDomainImpl.readProjectGovernanceDoc(input); }
  syncOpsHumanCommitments(items: readonly OpsHumanCommitmentSyncItem[], nowIso?: string) { return this.opsDomainImpl.syncOpsHumanCommitments(items, nowIso); }
  unsnoozeDueCommitments(input?: { nowIso?: string; localDateKey?: string }): CommitmentItem[] { return this.opsDomainImpl.unsnoozeDueCommitments(input); }
  collectDueExactOpenCommitments(nowMs?: number, alreadyNotified?: ReadonlySet<string>) { return this.opsDomainImpl.collectDueExactOpenCommitments(nowMs, alreadyNotified); }
  nextCommitmentWakeupAtMs(nowMs?: number): number | undefined { return this.opsDomainImpl.nextCommitmentWakeupAtMs(nowMs); }
  evaluateOpenLoopsTick(input?: Parameters<StewardOpsAndCommitmentsDomain["evaluateOpenLoopsTick"]>[0]) { return this.opsDomainImpl.evaluateOpenLoopsTick(input); }
  peekPendingOpsCommitmentUpdates(): OpsCommitmentStatusUpdate[] { return this.opsDomainImpl.peekPendingOpsCommitmentUpdates(); }
  ackOpsCommitmentUpdates(ids: readonly string[]): void { this.opsDomainImpl.ackOpsCommitmentUpdates(ids); }
  drainPendingOpsCommitmentUpdates(): OpsCommitmentStatusUpdate[] { return this.opsDomainImpl.drainPendingOpsCommitmentUpdates(); }
  completeCommitmentByRef(refText: string) { return this.opsDomainImpl.completeCommitmentByRef(refText); }

  setPowerGuardMode(mode: PowerGuardMode, durationMs?: number): PowerGuardStatus { return this.envoyDomainImpl.setPowerGuardMode(mode, durationMs); }
  getPowerGuardStatus(): PowerGuardStatus { return this.envoyDomainImpl.getPowerGuardStatus(); }
  buildOfflineDigest(dueSoonHours = 48): OfflineLedgerDigest { return this.envoyDomainImpl.buildOfflineDigest(dueSoonHours); }
  briefForwardedWeixinChat(input: { rawForwardedText: string; ownerName?: string }): ThreeSecondForwardedBriefingResult { return this.envoyDomainImpl.briefForwardedWeixinChat(input); }
  ingestForwardedWeixinChat(input: Parameters<StewardEnvoyAndStudioDomain["ingestForwardedWeixinChat"]>[0]): IngestForwardedBriefingResult { return this.envoyDomainImpl.ingestForwardedWeixinChat(input); }
  isWeChatEnvoyOwnerPeer(peerOrSenderId: string): boolean { return this.envoyDomainImpl.isWeChatEnvoyOwnerPeer(peerOrSenderId); }
  notifyOwnerViaWeChatEnvoy(text: string): Promise<boolean> { return this.envoyDomainImpl.notifyOwnerViaWeChatEnvoy(text); }
  notifyOwnerFromWeChatEnvoy(text: string, urgent: boolean): Promise<void> { return this.envoyDomainImpl.notifyOwnerFromWeChatEnvoy(text, urgent); }
  recallWeChatEnvoyPeerContext(peerId: string) { return this.envoyDomainImpl.recallWeChatEnvoyPeerContext(peerId); }
  handleWeChatEnvoyInbound(ev: WeChatEnvoyActionableInboundEvent): Promise<void> { return this.envoyDomainImpl.handleWeChatEnvoyInbound(ev); }
  getWeChatEnvoyOverview() { return this.envoyDomainImpl.getWeChatEnvoyOverview(); }
  pollWeChatEnvoyOnce(): Promise<WeChatEnvoyPollCycleResult> { return this.envoyDomainImpl.pollWeChatEnvoyOnce(); }
  updateWeChatEnvoyAllowlist(patch: Parameters<StewardEnvoyAndStudioDomain["updateWeChatEnvoyAllowlist"]>[0]) { return this.envoyDomainImpl.updateWeChatEnvoyAllowlist(patch); }
  distillGroupScribeDigest(input: Parameters<StewardEnvoyAndStudioDomain["distillGroupScribeDigest"]>[0]): Promise<GroupScribeDigestCard> { return this.envoyDomainImpl.distillGroupScribeDigest(input); }
  decideGroupScribeDigest(input: Parameters<StewardEnvoyAndStudioDomain["decideGroupScribeDigest"]>[0]) { return this.envoyDomainImpl.decideGroupScribeDigest(input); }
  executeWeChatEnvoyToolAction(input: Parameters<StewardEnvoyAndStudioDomain["executeWeChatEnvoyToolAction"]>[0]) { return this.envoyDomainImpl.executeWeChatEnvoyToolAction(input); }
  autoDistillGroupScribeTick(opts?: Parameters<StewardEnvoyAndStudioDomain["autoDistillGroupScribeTick"]>[0]) { return this.envoyDomainImpl.autoDistillGroupScribeTick(opts); }
  handleAirTokenShortcut(text: string) { return this.envoyDomainImpl.handleAirTokenShortcut(text); }
  executeAirTokenOpsToolAction(input: AirTokenOpsToolInput) { return this.envoyDomainImpl.executeAirTokenOpsToolAction(input); }
  executeAvatarStudioOp(params: Parameters<StewardEnvoyAndStudioDomain["executeAvatarStudioOp"]>[0]) { return this.envoyDomainImpl.executeAvatarStudioOp(params); }
  executeThinkTankOp(subAction: string, args?: Record<string, unknown>) { return this.envoyDomainImpl.executeThinkTankOp(subAction, args); }

  syncModelPool(opts?: { providerId?: string; force?: boolean }): Promise<ProviderSyncResult[]> { return this.policyDomainImpl.syncModelPool(opts); }
  getRoutingDashboard(): AdaptiveRoutingDashboardSnapshot { return this.policyDomainImpl.getRoutingDashboard(); }
  updateRoutingPolicy(patch: Parameters<StewardPolicyAndDshFleetDomain["updateRoutingPolicy"]>[0]) { return this.policyDomainImpl.updateRoutingPolicy(patch); }
  retryLastTurnStronger(callerDomain: CallerAccessDomain = "owner_private") { return this.policyDomainImpl.retryLastTurnStronger(callerDomain); }
  flagModelSwitchOnSim(role: ModelRole, prevModelId: string, nextModelId: string): SimEditAttempt[] { return this.policyDomainImpl.flagModelSwitchOnSim(role, prevModelId, nextModelId); }
  quarantineDomainPack(packId: string, reason: string): void { this.policyDomainImpl.quarantineDomainPack(packId, reason); }
  restoreDomainPack(packId: string): boolean { return this.policyDomainImpl.restoreDomainPack(packId); }
  scanCadence(input?: Parameters<StewardPolicyAndDshFleetDomain["scanCadence"]>[0]) { return this.policyDomainImpl.scanCadence(input); }
  drainMorning(input?: { nextDateKey?: string; callerDomain?: CallerAccessDomain }) { return this.policyDomainImpl.drainMorning(input); }
  evaluateFlowCadence(input: { flow: OwnerFlowContext; quietHoursActive?: boolean; calibrationDue?: boolean; callerDomain?: CallerAccessDomain }) { return this.policyDomainImpl.evaluateFlowCadence(input); }
  drainFlowBoundary(input?: { callerDomain?: CallerAccessDomain }) { return this.policyDomainImpl.drainFlowBoundary(input); }
  runScheduledPulse(input?: Parameters<StewardPolicyAndDshFleetDomain["runScheduledPulse"]>[0]) { return this.policyDomainImpl.runScheduledPulse(input); }
  getHotUpdateStatus(): Record<string, unknown> { return this.policyDomainImpl.getHotUpdateStatus(); }
  triggerHotReloadUi(file?: string): Record<string, unknown> { return this.policyDomainImpl.triggerHotReloadUi(file); }
  triggerHotReloadCore(opts?: { reason?: string }): Promise<Record<string, unknown>> { return this.policyDomainImpl.triggerHotReloadCore(opts); }
  stageHotBundle(bundleBase64: string, opts?: { allowUnsigned?: boolean }): Promise<Record<string, unknown>> { return this.policyDomainImpl.stageHotBundle(bundleBase64, opts); }
  rollbackHotSlot(): Promise<Record<string, unknown>> { return this.policyDomainImpl.rollbackHotSlot(); }
  factoryResetHotSlot(): Promise<Record<string, unknown>> { return this.policyDomainImpl.factoryResetHotSlot(); }
  executeHotUpdateAction(input: Parameters<StewardPolicyAndDshFleetDomain["executeHotUpdateAction"]>[0]) { return this.policyDomainImpl.executeHotUpdateAction(input); }
  listSkillCandidates(threshold = 3): { ok: true; candidates: SkillCandidateSummary[]; skillsRootDir: string } { return this.policyDomainImpl.listSkillCandidates(threshold); }
  decideSkillCandidate(input: Parameters<StewardPolicyAndDshFleetDomain["decideSkillCandidate"]>[0]) { return this.policyDomainImpl.decideSkillCandidate(input); }
  evaluatePreflight(input: Parameters<StewardPolicyAndDshFleetDomain["evaluatePreflight"]>[0]): UnifiedPreflightVerdict { return this.policyDomainImpl.evaluatePreflight(input); }
  executeDshStewardFleetOp(params: Parameters<StewardPolicyAndDshFleetDomain["executeDshStewardFleetOp"]>[0]) { return this.policyDomainImpl.executeDshStewardFleetOp(params); }

  recordRedlineAudit(ev: Omit<RedlineAuditEvent, "id" | "atIso"> & { atIso?: string }): RedlineScoreboard { return this.redlineAuditTracker.record(ev); }
  getRedlineScoreboard(): RedlineScoreboard { return this.redlineAuditTracker.snapshot(); }
  syncLocalConnectedFolders(): void { this.directorDomainImpl.syncLocalConnectedFolders(); }
  getConnectedFoldersSnapshot() { return this.directorDomainImpl.getConnectedFoldersSnapshot(); }
  toggleConnectedFolder(folderId: string, active: boolean) { return this.directorDomainImpl.toggleConnectedFolder(folderId, active); }
  previewConnectedFolderFile(input: { folderId: string; relativePath: string }): Promise<Record<string, unknown>> { return this.directorDomainImpl.previewConnectedFolderFile(input); }
  writeConnectedFolderDoc(input: { folderId: string; relativePath: string; content: string; summary?: string }): Promise<Record<string, unknown>> { return this.directorDomainImpl.writeConnectedFolderDoc(input); }
  undoConnectedFolderSnapshot(snapshotId: string): Promise<Record<string, unknown>> { return this.directorDomainImpl.undoConnectedFolderSnapshot(snapshotId); }
}