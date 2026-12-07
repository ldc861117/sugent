import fs from "node:fs";
import path from "node:path";
import type { AirTokenOpsBridgeClient, AirTokenOpsToolInput, buildAirTokenBridgeMethods } from "../airtoken-ops-bridge.js";
import type {
  AntigravityScanResult,
  AntigravitySessionSnapshot,
  AntigravityStateReader,
  BridgeFleetCadenceEvent,
  FleetPulseReader,
  PrivacyTier,
  ProjectPrivacyPolicy,
  ProjectPrivacyRegistry,
  SanitizedTierPayloadResult,
} from "../antigravity-bridge.js";
import { canonicalizeProjectKey } from "../antigravity-bridge.js";
import type { ArtifactComprehensionPipeline } from "../antigravity-artifacts.js";
import type { AgentApiRunner, AgyCliRunner, AntigravityDispatcher, DispatchOutcome, PrivacyFilteredOpsProjectionSink, PublicCanonPublisher } from "../antigravity-dispatcher.js";
import type { AdaptiveModelRouter, AdaptiveRoutingDashboardSnapshot, StewardLlmEndpoint, StewardRouteMeta } from "../adaptive-router.js";
import type { AuthorizedFileMatch, AuthorizedFileReader, AuthorizedProjectRoot, ReadAuthorizedFileResult } from "../authorized-file-reader.js";
import type { AutonomousInitiativeLoop, AutonomousInitiativeSnapshot, HostWebSearchPort } from "../autonomous-initiative-loop.js";
import type { AvatarStudioState, SugentAvatarStudio } from "../avatar-studio.js";
import type { BotBudgetStatus, LocalBudgetLedger } from "../local-budget.js";
import type { CapabilityAwarenessEngine, CapabilityAwarenessSnapshot } from "../capability-awareness.js";
import type { CausalLedger } from "../causal-ledger.js";
import type { ChatHistoryRecallResult, ChatTranscriptRecallService } from "../chat-transcript-recall.js";
import type { OwnerDuoAnchor, PartnerWeatherCapsule } from "../cognitive-membrane.js";
import type { ConciergeChannelBridge } from "../concierge-channel-bridge.js";
import type { CustomOpenAIMediaProviderConfig } from "../custom-openai-media.js";
import type { SugentDecisionHub } from "../decision-hub.js";
import type { DirectorSynergyOrchestrator, PendingCompletionReviewRecord, PendingDirectorPauseRecord } from "../director-synergy-orchestrator.js";
import type { DomainPackRegistry } from "../domain-packs.js";
import type { DuoBridgeDiagnostics, DuoPocketPartnerSummary, DuoStewardCrystallizer } from "../duo-steward-crystallizer.js";
import type { EdgeTentacleHub } from "../edge-tentacle-hub.js";
import type { EnvironmentSourceStore } from "../environment-source-manifest.js";
import type { ConnectedFoldersManager } from "../connected-folders.js";
import type { DeterministicRedlineId, RedlineAuditEvent } from "../deterministic-redlines.js";
import type { EnvironmentSourceSummaryItem } from "../environment-source-manifest.js";
import type { GroupChatScribe, GroupScribeDigestCard } from "../group-chat-scribe.js";
import type { KGEdge, SkillCandidateSummary, SugentKnowledgeGraph } from "../knowledge-graph.js";
import type { SugentModelCatalog, ModelTier } from "../model-catalog.js";
import type { ModelPoolSyncer, ProviderSyncResult } from "../model-pool-sync.js";
import type { PowerSaveBlockerController, PowerSaveBlockerDriver } from "../offline-digest-and-power-guard.js";
import type {
  OpsBridgeClient,
  OpsCommitmentStatusUpdate,
  OpsHumanCommitmentSyncItem,
  OpsInboxItem,
  OpsPublicConciergeDecision,
  OpsPublicConciergeItem,
  OpsStewardPendingSnapshot,
  OpsStewardProjectItem,
} from "../ops-bridge-client.js";
import type { DuoOwnerPanoramicView, HolisticOwnerPortrait } from "../panoramic-confidant.js";
import type { GoalState } from "../parallel-goal-reconciler.js";
import type { CadenceBudgetState, ProactiveCandidate, createAttentionBudgetGate } from "../proactive-cadence.js";
import type { PostTurnDigester } from "../post-turn-digester.js";
import type { ProviderRegistry } from "../provider-registry.js";
import type { SuspendedRoundStore } from "../receipt-protocol.js";
import type { RepoBindingRecord, RepoBindingRegistry } from "../repo-binding.js";
import type { RoutingExperienceStore, TaskArchetype } from "../routing-experience-store.js";
import type { PostBootNotice, SafeRelaunchCoordinator } from "../safe-relauncher.js";
import type { SugentSIMStore } from "../self-improvement-memory.js";
import type { EpistemicDigestionLoop, LoyalDissentAlert, MindJournalSnapshot } from "../silicon-identity-core.js";
import type { AtlasPlaneSummary, StereoscopicAtlas } from "../stereoscopic-atlas.js";
import type { StewardConversationIntent, StewardConversationResult, StewardConversationTurnInput } from "../steward-conversation.js";
import type { GardenerCycleOutput, GardenerStateStore, MemoryDisambiguationCard } from "../memory-gardener.js";
import type { CallerAccessDomain, CommitmentItem, ContextPartition, GoalNorthStar, LedgerSnapshot, RelationshipProfile, StewardshipLedger, TrustTier } from "../stewardship-ledger.js";
import type { ThinkTankSparksService } from "../think-tank-canon-bridge.js";
import type { SugentGatewayConfig } from "../types.js";
import type { DropzoneChannel, DropzoneOutcome } from "../universal-dropzone.js";
import type {
  EnvoyPeerCircle,
  EnvoyPeerSession,
  WeChatEnvoyAutonomousCoordinator,
  WeChatEnvoyHealthTransition,
  WeChatEnvoyPoller,
  WeChatEnvoySidecarClient,
} from "../wechat-envoy-sidecar.js";
import type { AtlasHostStateStore, OpsCommitmentMetaEntry } from "./atlas-host-store.js";

export type { OpsCommitmentMetaEntry };

export interface StewardScheduleRulePort {
  createRule(input: {
    botId?: string;
    conversationId?: string;
    channelHint?: string;
    title: string;
    instruction: string;
    kind?: "check" | "remind";
    mode?: "observe" | "act";
    message?: string;
    schedule: string;
  }): { ok: boolean; error?: string; rule?: Record<string, unknown> };
  listRules(input?: { conversationId?: string; channelHint?: string }): Array<Record<string, unknown>>;
  updateRule(input: {
    ruleRef: string;
    conversationId?: string;
    channelHint?: string;
    mode?: "observe" | "act" | "off";
    instruction?: string;
    schedule?: string;
    delete?: boolean;
  }): Promise<{ ok: boolean; error?: string; summary?: string }>;
}

export interface LocalTaskDelegationInput {
  title: string;
  instruction: string;
  requireDesktopGui?: boolean;
  workspacePath?: string;
  channel?: DropzoneChannel;
}

export interface LocalTaskDelegationResult {
  ok: boolean;
  taskId?: string;
  status?: string;
  errorCode?: string;
  message?: string;
}

export interface SugentStewardHostServiceOptions {
  dataDir: string;
  knowledgeGraph?: SugentKnowledgeGraph;
  localBudgets: LocalBudgetLedger;
  providerRegistry?: ProviderRegistry;
  modelCatalog?: SugentModelCatalog;
  getGatewayConfig?: () => SugentGatewayConfig;
  conciergeBridge?: ConciergeChannelBridge;
  homeDir?: string;
  nodeId?: string;
  fleetStatePath?: string;
  sidecarsDir?: string;
  agentApiRunner?: AgentApiRunner;
  agyRunner?: AgyCliRunner;
  llmFetch?: typeof fetch;
  recordUsageUsd?: (usd: number) => void;
  nowIso?: () => string;
  requestRelaunchQuit?: () => void;
  hotUpdatePort?: {
    getStatus: () => Record<string, unknown>;
    reloadUi: (file?: string) => Record<string, unknown>;
    reloadCore: (opts?: { reason?: string }) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;
    stageBundle: (bundleBase64: string, opts?: { allowUnsigned?: boolean }) => Promise<Record<string, unknown>>;
    rollbackSlot: () => Promise<Record<string, unknown>>;
    factoryReset: () => Promise<Record<string, unknown>>;
  };
  delegateLocalTask?: (input: LocalTaskDelegationInput) => Promise<LocalTaskDelegationResult>;
  opsBridge?: OpsBridgeClient;
  chatRecall?: ChatTranscriptRecallService;
  edgeTokens?: readonly string[];
  duoBridgeTokens?: readonly string[];
  allowedDuoEnvoyGroupIds?: readonly string[];
  manifestPath?: string;
  workspaceRoot?: string;
  powerSaveBlockerDriver?: PowerSaveBlockerDriver;
  wechatEnvoyEnv?: Record<string, string | undefined>;
  wechatEnvoyFetch?: typeof fetch;
  wechatEnvoyBriefingCoalesceMs?: number;
  onEnvoyHealthChanged?: (transition: WeChatEnvoyHealthTransition) => void;
  onOwnerWeChatEnvoyMessage?: (input: {
    senderId: string;
    senderName: string;
    chatId: string;
    text: string;
  }) => Promise<string | undefined> | string | undefined;
  airtokenEnv?: Record<string, string | undefined>;
  airtokenFetch?: typeof fetch;
  stewardCompleteFn?: (system: string, user: string) => Promise<string>;
  syncBotMemoryEntry?: (text: string, topic?: string) => void;
  readBotMemorySnapshot?: (topic?: string) => string;
  forgetBotMemoryEntry?: (match: string, topic?: string) => void;
  listBotIds?: () => string[];
  demoteProactiveRule?: (ruleId: string) => void;
  notifyOwner?: (text: string, opts?: { urgency?: "normal" | "high" | "urgent"; title?: string }) => Promise<boolean> | boolean | void;
  remoteOnlyDispatcher?: boolean;
  remoteLauncherAvailable?: boolean;
  geminiOAuthEnv?: Record<string, string | undefined>;
  webSearch?: HostWebSearchPort;
  autonomousDailyBudgetUsd?: number;
  autonomousOwnerIdleGraceMs?: number;
  enableFleetAutoCoding?: boolean;
  timeZone?: string;
  scheduleRulePort?: StewardScheduleRulePort;
  onWakeupScheduleChanged?: () => void;
  customMediaProviders?: () => CustomOpenAIMediaProviderConfig[];
  defaultImageModel?: () => string;
  resolveBotWorkspace?: (botId: string) => string;
  onAvatarStudioChanged?: (state: AvatarStudioState) => void;
}

export interface RecentDropRecord {
  inputId: string;
  channel: DropzoneChannel;
  callerDomain: CallerAccessDomain;
  text: string;
  outcome: DropzoneOutcome;
  formattedReply: string;
  atIso: string;
}

export interface ProjectPrivacyView {
  projectKey: string;
  displayName: string;
  aliases: string[];
  workspaceRoot?: string;
  title: string;
  sessionCount: number;
  runningSessionCount: number;
  runningSessions: Array<{ conversationId: string; title: string; stepCount: number; activeSubagentCount: number }>;
  subagentCount: number;
  policy: ProjectPrivacyPolicy;
  preview: SanitizedTierPayloadResult;
}

export interface P10ExplorationGoalSummary {
  goalId: string;
  title: string;
  compartment: string;
  sourceId: string;
  state: GoalState;
  priority: number;
  processedItems: number;
  totalEstimatedItems: number;
  progressPct: number;
  tokenBudgetRemaining: number;
  usdMicrosRemaining: number;
  updatedAtMs: number;
}

export interface P10ExplorationSummary {
  capabilityPublicKeyFingerprint: string;
  connectedSources: number;
  totalUnreadDelta: number;
  activeGoals: number;
  convergedGoals: number;
  preemptedGoals: number;
  budgetExceededGoals: number;
  goals: P10ExplorationGoalSummary[];
  sources: EnvironmentSourceSummaryItem[];
}

export interface StewardWorkbenchSnapshot {
  callerDomain: CallerAccessDomain;
  quietHoursActive: boolean;
  activeModel: string;
  llmLive: boolean;
  ledger: LedgerSnapshot;
  budgetStatus?: BotBudgetStatus;
  trustKgStats: { activeTierEdges: number; supersededTierEdges: number };
  cadence: {
    dateKey: string;
    state: CadenceBudgetState;
    lastScan?: {
      atIso: string;
      emitNow: ProactiveCandidate[];
      foldToMorningDigest: ProactiveCandidate[];
      suppressedIds: string[];
    };
    lastMorningDrain?: {
      atIso: string;
      dateKey: string;
      emitNow: ProactiveCandidate[];
      supersededIds: string[];
    };
  };
  antigravity: {
    scannedAtIso: string;
    surfacesScanned: string[];
    totalSessions: number;
    totalSubagentsFolded: number;
    sessions: AntigravitySessionSnapshot[];
    projects: ProjectPrivacyView[];
    fleetEvents: BridgeFleetCadenceEvent[];
  };
  concierge?: ReturnType<ConciergeChannelBridge["getWorkbench"]>;
  recentDrops: RecentDropRecord[];
  vibeCoding: {
    bindings: RepoBindingRecord[];
    pipelines: unknown[];
    lastBootNotice?: PostBootNotice;
  };
  capabilities: CapabilityAwarenessSnapshot;
  skillCandidates?: SkillCandidateSummary[];
  routing?: AdaptiveRoutingDashboardSnapshot;
  hotUpdate?: Record<string, unknown>;
  opsFleet?: OpsStewardPendingSnapshot;
  groupDigests?: GroupScribeDigestCard[];
  publicConciergeQueue?: OpsPublicConciergeItem[];
  wechatEnvoyThreads?: EnvoyPeerSession[];
  atlasStats?: AtlasPlaneSummary;
  mindJournal?: MindJournalSnapshot;
  duoAnchors?: OwnerDuoAnchor[];
  loyalDissent?: LoyalDissentAlert | null;
  disambiguationCards?: MemoryDisambiguationCard[];
  duoSummary?: {
    spaceId: string;
    activeCrystalCount: number;
    candidateCrystalCount?: number;
    commitmentCount: number;
    weather: PartnerWeatherCapsule;
    pocketSummary?: {
      M: DuoPocketPartnerSummary;
      W: DuoPocketPartnerSummary;
    };
    bridge?: DuoBridgeDiagnostics;
  };
  autonomousInitiative?: AutonomousInitiativeSnapshot;
  p10Exploration?: P10ExplorationSummary;
  awayBridge?: {
    pendingPauses: PendingDirectorPauseRecord[];
    pendingCompletionReviews: PendingCompletionReviewRecord[];
  };
}

export interface LastRouteTurnRecord {
  text: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  channel?: DropzoneChannel;
  decisionId: string;
  targetId: string;
  archetype: TaskArchetype;
  tier: ModelTier;
  atMs: number;
}

interface ScannedProjectResource {
  projectKey: string;
  fsPath: string;
  exists: boolean;
}

function scanProjectConfigResources(homeDir: string): ScannedProjectResource[] {
  const dir = path.join(homeDir, ".gemini", "config", "projects");
  const out: ScannedProjectResource[] = [];
  try {
    if (!fs.existsSync(dir)) return out;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as {
          projectResources?: { resources?: Array<{ gitFolder?: { folderUri?: string } }> };
        };
        for (const res of parsed.projectResources?.resources ?? []) {
          const uri = res.gitFolder?.folderUri;
          if (!uri) continue;
          const fsPath = uri.startsWith("file://") ? decodeURIComponent(uri.slice(7)) : uri;
          let remoteUrl: string | undefined;
          try {
            const gitCfg = path.join(fsPath, ".git", "config");
            if (fs.existsSync(gitCfg)) {
              const m = /^\s*url\s*=\s*(.+?)\s*$/m.exec(fs.readFileSync(gitCfg, "utf8"));
              if (m?.[1]) remoteUrl = m[1];
            }
          } catch { /* ignore */ }
          out.push({
            projectKey: canonicalizeProjectKey({ folderPath: fsPath, remoteUrl }),
            fsPath,
            exists: Boolean(fsPath && fs.existsSync(fsPath)),
          });
        }
      } catch { /* ignore malformed file */ }
    }
  } catch { /* ignore missing config directory */ }
  return out;
}

export function discoverRegisteredProjectKeys(homeDir: string): string[] {
  return scanProjectConfigResources(homeDir).map((r) => r.projectKey);
}

export function discoverConfigProjectRoots(homeDir: string): AuthorizedProjectRoot[] {
  return scanProjectConfigResources(homeDir)
    .filter((r) => r.exists)
    .map((r) => ({
      projectKey: r.projectKey,
      displayName: path.basename(r.fsPath),
      rootPath: path.resolve(r.fsPath),
      sourceKind: "project_workspace" as const,
    }));
}

export function formatDropzoneReply(outcome: DropzoneOutcome): string {
  switch (outcome.intent) {
    case "capture":
      return `【随手暂存 · ${outcome.selectedModel}】\n${outcome.receiptLine}`;
    case "recall":
      return [
        `【秒翻家底 · ${outcome.selectedModel}】`,
        outcome.answer,
        outcome.matchedRefs.length ? `关联索引：${outcome.matchedRefs.join(" | ")}` : "",
      ].filter(Boolean).join("\n");
    case "advise":
      return [
        `【利害参谋 · ${outcome.selectedModel}】`,
        ...outcome.guardrailWarnings,
        outcome.tradeOffBrief,
      ].filter(Boolean).join("\n");
    case "delegate":
      if (outcome.mode === "automated_trigger") {
        return `【交代跑腿 · 自动立项 (${outcome.selectedModel})】\n已生成执行触发器：${outcome.trigger.sourceKind} · ${outcome.trigger.threadKey}`;
      }
      return [
        `【交代跑腿 · 无工具前 80% 准备包 (${outcome.selectedModel})】`,
        `任务：${outcome.bundle.taskTitle}`,
        `人工边界：${outcome.bundle.missingAutomationReason}`,
        "办理清单：",
        ...outcome.bundle.checklist.map((step, i) => `${i + 1}. ${step}`),
        outcome.bundle.localMaterials.length
          ? `已翻齐本地材料：\n${outcome.bundle.localMaterials.map((m) => `- ${m.label} (${m.localPath})`).join("\n")}`
          : "已翻齐本地材料：暂无匹配档案（可在投递口拖入证件/合同补充）",
        outcome.bundle.readyToCopyDrafts[0] ? `可直接复制的话术：\n${outcome.bundle.readyToCopyDrafts[0].text}` : "",
        `已自动挂账跟进事项：${outcome.followupCommitmentId}`,
      ].filter(Boolean).join("\n");
    case "clarify":
      return [
        `【先查后问 · 单点确认 (${outcome.selectedModel})】`,
        ...outcome.nonBlockingPrepSteps.map((s) => `- [前置已备] ${s}`),
        outcome.question,
        ...outcome.options,
        `默认兜底：${outcome.defaultFallbackAction}`,
      ].filter(Boolean).join("\n");
  }
}

export interface StewardHostCoreContext {
  readonly opts: SugentStewardHostServiceOptions;
  readonly hostStore: AtlasHostStateStore;
  readonly kg: SugentKnowledgeGraph;
  readonly hasExplicitKnowledgeGraph: boolean;
  readonly fallbackKg: SugentKnowledgeGraph | undefined;
  readonly ownerTimeZone: string;
  readonly homeDir: string;
  readonly stewardDir: string;
  readonly nowIsoFn: () => string;
  readonly atlas: StereoscopicAtlas;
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
  readonly repoBindings: RepoBindingRegistry;
  readonly relauncher: SafeRelaunchCoordinator;
  readonly capabilityAwareness: CapabilityAwarenessEngine;
  readonly authorizedFiles: AuthorizedFileReader;
  readonly avatarStudio: SugentAvatarStudio;
  readonly modelCatalog: SugentModelCatalog;
  readonly modelPoolSync: ModelPoolSyncer;
  readonly routingExperience: RoutingExperienceStore;
  readonly adaptiveRouter: AdaptiveModelRouter;
  readonly powerGuard: PowerSaveBlockerController;
  readonly edgeHub: EdgeTentacleHub;
  readonly chatRecall: ChatTranscriptRecallService;
  readonly wechatEnvoyClient: WeChatEnvoySidecarClient;
  readonly wechatEnvoyCoordinator: WeChatEnvoyAutonomousCoordinator;
  readonly wechatEnvoyPoller: WeChatEnvoyPoller;
  readonly groupScribe: GroupChatScribe;
  readonly airtokenOpsClient: AirTokenOpsBridgeClient;
  readonly airtokenOpsMethods: ReturnType<typeof buildAirTokenBridgeMethods>;
  readonly duoCrystallizer: DuoStewardCrystallizer;
  readonly domainPacks: DomainPackRegistry;
  readonly gardenerStore: GardenerStateStore;
  readonly envSources?: EnvironmentSourceStore;
  readonly postTurnDigester: PostTurnDigester;
  readonly mindLoop: EpistemicDigestionLoop;
  readonly directorSynergy: DirectorSynergyOrchestrator;
  readonly autonomousLoop: AutonomousInitiativeLoop;
  readonly budgetGate: ReturnType<typeof createAttentionBudgetGate>;
  readonly connectedFolders: ConnectedFoldersManager;
  readonly opsCommitmentsMetaPath: string;
  readonly remoteOpsSnapshotPath: string;
  readonly pulseStatePath: string;
  recordRedlineAudit(ev: Omit<RedlineAuditEvent, "id" | "atIso">): void;
  writeConnectedFolderDoc(input: { folderId: string; relativePath: string; content: string; summary?: string }): Promise<Record<string, unknown>>;
  previewConnectedFolderFile(input: { folderId: string; relativePath: string }): Promise<Record<string, unknown>>;
  undoConnectedFolderSnapshot(snapshotId: string): Promise<Record<string, unknown>>;
  getQuietHoursActive(): boolean;
  getRecentDrops(): RecentDropRecord[];
  getLastScanResult(): AntigravityScanResult | undefined;
  setLastCadenceScan(v: StewardWorkbenchSnapshot["cadence"]["lastScan"]): void;
  setLastMorningDrain(v: StewardWorkbenchSnapshot["cadence"]["lastMorningDrain"]): void;
  getOpsCommitmentsMeta(): Record<string, OpsCommitmentMetaEntry>;
  setOpsCommitmentsMeta(v: Record<string, OpsCommitmentMetaEntry>): void;
  getPendingOpsCommitmentUpdates(): Map<string, OpsCommitmentStatusUpdate>;
  getRemoteOpsSnapshot(): OpsStewardPendingSnapshot | undefined;
  setRemoteOpsSnapshotRaw(v: OpsStewardPendingSnapshot | undefined): void;
  getStagedOpsInbox(): Map<string, OpsInboxItem>;
  getPendingConfirmedStatusProjects(): Set<string>;
  getDispatchedConversationIds(): Set<string>;
  getRecentStewardTurns(): Array<{ role: "user" | "assistant"; content: string }>;
  getDecisionHub(): SugentDecisionHub | undefined;
  getWebSearchPort(): HostWebSearchPort | undefined;
  getLastRouteTurn(): LastRouteTurnRecord | undefined;
  setLastRouteTurn(v: LastRouteTurnRecord | undefined): void;
  currentDateKey(iso?: string): string;
  localDateKeyFromIso(iso: string): string;
  scanAntigravity(): { scan: AntigravityScanResult; fleetEvents: BridgeFleetCadenceEvent[] };
  buildProjectViews(sessions: readonly AntigravitySessionSnapshot[]): ProjectPrivacyView[];
  getAuthorizedProjectRoots(scanOverride?: AntigravityScanResult): AuthorizedProjectRoot[];
  getWorkbench(callerDomain?: CallerAccessDomain): StewardWorkbenchSnapshot;
  getP10ExplorationSummary(): P10ExplorationSummary;
  resolveLiveRoleEndpoint(role: "assessor" | "executor" | "computer_use" | "steward"): StewardLlmEndpoint | undefined;
  buildRoleCompleteFn(role: "assessor" | "steward"): ((system: string, user: string) => Promise<string>) | undefined;
  resolveLiveLlmEndpoint(): StewardLlmEndpoint | undefined;
  mutateGoal(input: { action: "upsert" | "status"; id?: string; partition?: ContextPartition; title?: string; northStarCriterion?: string; status?: GoalNorthStar["status"]; supersedeGoalId?: string; callerDomain?: CallerAccessDomain }): { ok: boolean; errorCode?: string; message?: string; goal?: GoalNorthStar; activeGoals?: GoalNorthStar[]; workbench: StewardWorkbenchSnapshot };
  mutateCommitment(input: { action: "upsert" | "status"; id?: string; partition?: ContextPartition; direction?: CommitmentItem["direction"]; summary?: string; counterpartyOrRef?: string; dueAt?: string; snoozeUntil?: string; remindLeadDays?: number; status?: CommitmentItem["status"]; callerDomain?: CallerAccessDomain }): { ok: true; commitment: CommitmentItem; workbench: StewardWorkbenchSnapshot; roadmapItemId?: string; nextAiHint?: string };
  searchAuthorizedFiles(input?: { query?: string; projectQuery?: string; conversationId?: string; callerDomain?: CallerAccessDomain; limit?: number }): AuthorizedFileMatch[];
  readAuthorizedFile(input: { filePath?: string; fileQuery?: string; projectQuery?: string; conversationId?: string; offsetChars?: number; maxChars?: number; callerDomain?: CallerAccessDomain }): ReadAuthorizedFileResult;
  searchWebBrief(input: { query: string; maxResults?: number; callerDomain?: CallerAccessDomain }): Promise<Record<string, unknown>>;
  recallChatHistory(input?: Record<string, unknown>): ChatHistoryRecallResult;
  converse(input: StewardConversationTurnInput & { history?: Array<{ role: "user" | "assistant"; content: string }> }): Promise<StewardConversationResult<StewardWorkbenchSnapshot> & { modelUsed?: string; toolCallsExecuted?: string[]; routeMeta?: StewardRouteMeta }>;
  getTier0DigestedTurnKeys(): Set<string>;
  getLastLoyalDissent(): LoyalDissentAlert | undefined;
  converseDeterministic(input: StewardConversationTurnInput): Promise<StewardConversationResult<StewardWorkbenchSnapshot>>;
  buildHolisticOwnerPortraitSnapshot(): HolisticOwnerPortrait;
  hasLiveLlmEndpoint(): boolean;
  opsDomain(): StewardOpsPort;
  envoyDomain(): StewardEnvoyPort;
  directorDomain(): StewardDirectorPort;
  memoryDomain(): StewardMemoryPort;
  policyDomain(): StewardPolicyPort;
}

export interface StewardOpsPort {
  setRemoteOpsSnapshot(snapshot: OpsStewardPendingSnapshot | undefined): void;
  getMergedOpsFleetSnapshot(): OpsStewardPendingSnapshot | undefined;
  refreshRemoteOpsSnapshot(): Promise<{ ok: boolean; configured: boolean; snapshot?: OpsStewardPendingSnapshot; reason?: string }>;
  approveOpsInbox(approvalId?: string): Promise<{ ok: boolean; handled: boolean; reply?: string }>;
  syncOpsHumanCommitments(items: readonly OpsHumanCommitmentSyncItem[], nowIso?: string): { synced: number; closed: number };
  unsnoozeDueCommitments(input?: { nowIso?: string; localDateKey?: string }): CommitmentItem[];
  collectDueExactOpenCommitments(nowMs?: number, alreadyNotified?: ReadonlySet<string>): { items: CommitmentItem[]; wakeupKeys: string[] };
  drainPendingOpsCommitmentUpdates(): OpsCommitmentStatusUpdate[];
  nextCommitmentWakeupAtMs(nowMs?: number): number | undefined;
  completeCommitmentByRef(refText: string): Promise<{ ok: boolean; handled: boolean; reply?: string; commitment?: CommitmentItem; roadmapItemId?: string }>;
  matchFleetProject(projects: readonly OpsStewardProjectItem[], projectQuery: string): OpsStewardProjectItem | undefined;
  readProjectGovernanceDoc(input: { projectQuery: string; docPath?: string; timeoutMs?: number; callerDomain?: CallerAccessDomain }): Promise<Record<string, unknown>>;
  getPublicConciergeQueue(): OpsPublicConciergeItem[];
  replyPublicConcierge(decision: OpsPublicConciergeDecision): Promise<{ ok: boolean; synced: boolean; sessionId: string; action: OpsPublicConciergeDecision["action"]; message: string }>;
  collectLocalOpsProjectPulses(): unknown[];
}

export interface StewardEnvoyPort {
  notifyOwnerViaWeChatEnvoy(text: string): Promise<boolean>;
  notifyOwnerFromWeChatEnvoy(text: string, urgent: boolean): Promise<void>;
  autoDistillGroupScribeTick(opts?: { minUnarchivedCount?: number; maxAgeMs?: number; nowMs?: number }): Promise<GroupScribeDigestCard[]>;
  recallWeChatEnvoyPeerContext(peerId: string): { peerBrief: string; peerCircle?: EnvoyPeerCircle; preferences: string[]; taboos: string[]; canaryTokens: string[] };
  executeWeChatEnvoyToolAction(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  executeAvatarStudioOp(params: { botId?: string; subAction?: string; args?: Record<string, unknown> }): Promise<Record<string, unknown>>;
  executeThinkTankOp(subAction: string, args?: Record<string, unknown>): Promise<Record<string, unknown>>;
  executeAirTokenOpsToolAction(input: AirTokenOpsToolInput): Promise<Record<string, unknown>>;
}

export interface StewardDirectorPort {
  dispatchDirectorCoding(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  executeDirectorSynergyOp(subAction: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  recordDeferredOwnerNotice(input: { dedupeKey: string; title: string; summary: string; actionHint?: string; targetRefId?: string }): { queued: boolean };
  summarizeRecentEdgeCommands(limit?: number): Array<Record<string, unknown>>;
  ingestDirectSessionStop(input: Record<string, unknown>): { ok: boolean; ownerDecisionNotifications: string[]; autoProxyCount: number; silentlyAssimilatedCount: number };
}

export interface StewardMemoryPort {
  ingestDomainWorkNode(input: { id: string; projectKey: string; kind: string; stratum: "verified_fact" | "digested_state" | "crystallized_wisdom"; name: string; summary: string; tags: string[] }): void;
  runGardener(partial?: Record<string, unknown>): GardenerCycleOutput;
  runGardenerAsync(partial?: Record<string, unknown>): Promise<GardenerCycleOutput>;
  curateHistoricalPortraitBatch(opts?: { maxConversations?: number; maxFootprints?: number; minIntervalMs?: number }): Promise<{
    ok: true;
    processedConversations: number;
    processedFootprints: number;
    added: number;
    removed: number;
    caughtUp: boolean;
    throttled?: boolean;
  }>;
  getOwnerDuoAnchors(spaceId?: string): OwnerDuoAnchor[];
  collectConfidentialCanaryTokens(partnerLabels?: { M?: string; W?: string }): string[];
  getDuoWeatherCapsule(spaceId?: string): PartnerWeatherCapsule;
  getOwnerDuoPanoramicView(spaceId?: string): DuoOwnerPanoramicView;
  syncDuoMembraneToAtlas(spaceId?: string): { anchors: OwnerDuoAnchor[]; heuristicsCount: number; ownerPanoramicNodes: number };
  buildHolisticOwnerPortraitSnapshot(): HolisticOwnerPortrait;
  recallOwnerPanoramicForDsh(query?: string): string;
}

export interface StewardPolicyPort {
  syncModelPool(opts?: { providerId?: string; force?: boolean }): Promise<ProviderSyncResult[]>;
  getRoutingDashboard(): AdaptiveRoutingDashboardSnapshot;
  updateRoutingPolicy(patch: Record<string, unknown>): Record<string, unknown>;
  scanCadence(input?: Record<string, unknown>): { emitNow: ProactiveCandidate[]; holdForBoundary?: ProactiveCandidate[]; foldToMorningDigest: ProactiveCandidate[]; suppressedIds: string[]; workbench: StewardWorkbenchSnapshot };
  drainMorning(input?: { nextDateKey?: string; callerDomain?: CallerAccessDomain }): { emitNow: ProactiveCandidate[]; supersededIds: string[]; workbench: StewardWorkbenchSnapshot };
  executeDshStewardFleetOp(params: { botId?: string; conversationId?: string; isGroup?: boolean; isObserveRule?: boolean; op: string; args?: Record<string, unknown> }): Promise<Record<string, unknown>>;
}
