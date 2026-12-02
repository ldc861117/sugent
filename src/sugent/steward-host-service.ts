import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ArtifactComprehensionPipeline,
  type ArtifactComprehensionInput,
  type ArtifactComprehensionResult,
} from "./antigravity-artifacts.js";
import {
  AntigravityStateReader,
  FleetPulseReader,
  ProjectPrivacyRegistry,
  canonicalizeProjectKey,
  type AntigravityScanResult,
  type AntigravitySessionSnapshot,
  type BridgeFleetCadenceEvent,
  type PrivacyTier,
  type ProjectPrivacyPolicy,
  type SanitizedTierPayloadResult,
} from "./antigravity-bridge.js";
import {
  AntigravityDispatcher,
  PrivacyFilteredOpsProjectionSink,
  resolveRemoteProjectBinding,
  type AgentApiRunner,
  type AgyCliRunner,
  type DispatchOutcome,
  type PublicCanonPublisher,
} from "./antigravity-dispatcher.js";
import {
  DirectorSynergyOrchestrator,
  auditMultiRepoCloseout,
  decideExecutionEnvironment,
  inspectMultiRepoPreflight,
  isCloudTargetNodeId,
  planAntigravityDelegation,
  type AntigravityDelegationMode,
  type PendingCompletionReviewRecord,
  type PendingDirectorPauseRecord,
} from "./director-synergy-orchestrator.js";
import { CausalLedger, resolveUnifiedCausalLedgerDir } from "./causal-ledger.js";
import { resolveSugentGatewayConfig, selectModelForRole } from "./gateway.js";
import {
  resolveActiveDshSkillDirs,
  type KGDelta,
  type SkillCandidateSummary,
  type SugentKnowledgeGraph,
} from "./knowledge-graph.js";
import type { BotBudgetStatus, LocalBudgetLedger } from "./local-budget.js";
import {
  createAttentionBudgetGate,
  matchActiveDuoProtectedWindow,
  scanLedgerImbalances,
  type CadenceBudgetState,
  type CadenceBudgetStoragePort,
  type OwnerFlowContext,
  type ProactiveCandidate,
} from "./proactive-cadence.js";
import {
  GardenerStateStore,
  applyGardenerEffects,
  deriveGardenerHypotheses,
  runAtlasSleepConsolidationAsync,
  runGardenerCycle,
  type GardenerCycleInput,
  type GardenerCycleOutput,
  type MemoryDisambiguationCard,
  type SleepConsolidationOutput,
} from "./memory-gardener.js";
import { DomainPackRegistry } from "./domain-packs.js";
import {
  evaluateCapabilityAndPolicyPreflight,
  type UnifiedPreflightInput,
  type UnifiedPreflightVerdict,
} from "./policy-and-preflight-kernel.js";
import { PostTurnDigester } from "./post-turn-digester.js";
import { quarantineSelfEvolutionArtifact } from "./self-evolution.js";
import {
  StereoscopicAtlas,
  type AtlasEdge,
  type AtlasNode,
  type AtlasPlaneSummary,
  type AtlasRecallResult,
  type EpisodeProvenanceResult,
  type GraphPlaneId,
  type PrincipalId,
} from "./stereoscopic-atlas.js";
import {
  EpistemicDigestionLoop,
  buildSiliconCharterPrompt,
  detectLoyalDissentSignal,
  type LoyalDissentAlert,
  type MindJournalSnapshot,
  type SiliconSurfaceId,
} from "./silicon-identity-core.js";
import {
  distillPartnerWeatherCapsule,
  distillRelationalHeuristicToSelfCore,
  projectDuoConsensusToOwnerAnchors,
  projectDuoOwnerPanoramicToAtlas,
  renderWeatherCapsuleForDuoPrompt,
  type OwnerDuoAnchor,
  type PartnerWeatherCapsule,
} from "./cognitive-membrane.js";
import {
  buildHolisticOwnerPortrait,
  type DuoOwnerPanoramicView,
  type HolisticOwnerPortrait,
} from "./panoramic-confidant.js";
import { SuspendedRoundStore } from "./receipt-protocol.js";
import {
  StewardshipLedger,
  StewardshipLedgerError,
  type AddGuardrailInput,
  type CallerAccessDomain,
  type CommitmentItem,
  type ContextPartition,
  type GoalNorthStar,
  type LedgerSnapshot,
  type RelationshipProfile,
  type TrustTier,
  type UpsertRelationshipInput,
  type ValueGuardrail,
} from "./stewardship-ledger.js";
import type { ModelRole, SugentGatewayConfig } from "./types.js";
import type { ConciergeChannelBridge } from "./concierge-channel-bridge.js";
import {
  StewardConversationEngine,
  type StewardConversationResult,
  type StewardConversationTurnInput,
} from "./steward-conversation.js";
import {
  StewardLlmAgent,
  STEWARD_CAPABILITY_DESCRIPTORS,
  type LocalTaskDelegationInput,
  type LocalTaskDelegationResult,
  type StewardLlmEndpoint,
  type StewardRouteMeta,
} from "./steward-llm-agent.js";
import { SugentStewardMcpServer } from "./steward-mcp.js";
import { GeminiConnectedMcpServer, GeminiConnectedOAuthBroker } from "./gemini-connected-mcp.js";
import {
  importGeminiTakeoutArchive,
  importGeminiTakeoutArchiveAsync,
  type ImportGeminiTakeoutResult,
} from "./gemini-takeout-importer.js";
import { CapabilityAwarenessEngine, type CapabilityAwarenessSnapshot } from "./capability-awareness.js";
import { AuthorizedFileReader, type AuthorizedFileMatch, type AuthorizedProjectRoot, type ReadAuthorizedFileResult } from "./authorized-file-reader.js";
import {
  UniversalDropzone,
  type DropzoneChannel,
  type DropzoneOutcome,
} from "./universal-dropzone.js";
import { HandoffFileBridge, type InboundAttachmentInput, type VibeIngressChannel } from "./handoff-file-bridge.js";
import { AcpCodingHarness, DualTrackCodingBudget } from "./acp-coding-harness.js";
import { completeColdStartApprovalDemo, ingestColdStartDrop, probeColdStartReadiness, type ColdStartReadinessReport } from "./cold-start-onboarding.js";
import { GitRefCheckpointManager } from "./git-checkpoint-and-pr-feed.js";
import { AntigravityCodingHarness, CodingHarnessRegistry, RepoBindingRegistry, type RepoBindingRecord, type UpsertRepoBindingInput } from "./repo-binding.js";
import { SafeRelaunchCoordinator, writeBootHealthyStamp, type PostBootNotice } from "./safe-relauncher.js";
import { LazyDesktopPermissionGate } from "./worktree-and-platform-guard.js";
import { SugentSIMStore, type SimEditAttempt } from "./self-improvement-memory.js";
import { VibeCodingPipelineOrchestrator, type CommandExecPort, type VibeNotificationEvent, type VibePipelineRecord } from "./vibe-coding-pipeline.js";
import { SugentAvatarStudio, type AvatarStudioState } from "./avatar-studio.js";
import type { AvatarEyeStyle, AvatarMotionPersonality } from "./avatar-rig.js";
import type { PoseSheetLayoutMode } from "./avatar-pose-rig.js";
import type { CustomOpenAIMediaProviderConfig } from "./custom-openai-media.js";
import { ProviderRegistry } from "./provider-registry.js";
import { SugentModelCatalog, type ModelTier } from "./model-catalog.js";
import { ModelPoolSyncer, type ProviderSyncResult } from "./model-pool-sync.js";
import { RoutingExperienceStore, type RoutingOperatingMode, type RoutingPolicyState, type RoutingStrategyPreset, type TaskArchetype } from "./routing-experience-store.js";
import { AdaptiveModelRouter, type AdaptiveRoutingDashboardSnapshot } from "./adaptive-router.js";
import {
  DuoStewardCrystallizer,
  type DuoBridgeDiagnostics,
  type DuoPocketPartnerSummary,
} from "./duo-steward-crystallizer.js";
import {
  OpsBridgeClient,
  type OpsCommitmentStatusUpdate,
  type OpsHumanCommitmentSyncItem,
  type OpsInboxItem,
  type OpsProjectPulseInput,
  type OpsPublicConciergeDecision,
  type OpsPublicConciergeItem,
  type OpsRemoteCommand,
  type OpsStewardPendingSnapshot,
  type OpsStewardProjectItem,
  type OpsTopicSparkSourceKind,
  type OpsTopicSparkTargetKind,
} from "./ops-bridge-client.js";
import { ThinkTankSparksService } from "./think-tank-canon-bridge.js";
import {
  E2eeOfflineDigestVault,
  PowerSaveBlockerController,
  buildOfflineLedgerDigest,
  type OfflineLedgerDigest,
  type PowerGuardMode,
  type PowerGuardStatus,
  type PowerSaveBlockerDriver,
} from "./offline-digest-and-power-guard.js";
import {
  WeixinAdaptiveQuotaGuard,
  buildThreeSecondForwardedBriefing,
  ingestForwardedBriefingToLedger,
  type IngestForwardedBriefingResult,
  type ThreeSecondForwardedBriefingResult,
} from "./weixin-quota-and-briefing.js";
import {
  WeaponSoakTelemetryLedger,
  listWeaponPackages,
  runContractQuoteGuardPack,
  runIndustrialFdeDiagnosticPack,
  type CommercialProofSummary,
  type IndustrialExceptionRecord,
  type IndustrialFdeDiagnosticResult,
  type RedlineDiffCard,
  type WeaponPackageManifest,
} from "./weapon-packages.js";
import {
  EdgeTentacleHub,
  confirmRepoStatusMarkdownFile,
  readSanitizedGovernanceDocFromRepo,
  redactLocalPaths,
  type EdgeAckCommandInput,
  type EdgeAckCommandResult,
  type EdgeIngestPulseInput,
  type EdgeNodeStatus,
  type EdgeQueuedCommand,
} from "./edge-tentacle-hub.js";
import {
  ChatTranscriptRecallService,
  type ChatHistoryRecallResult,
  type RecallChannelFilter,
  type RecallChatHistoryInput,
} from "./chat-transcript-recall.js";
import {
  WeChatEnvoyAutonomousCoordinator,
  WeChatEnvoyPoller,
  WeChatEnvoySidecarClient,
  isWeChatEnvoyOwner,
  resolveWeChatEnvoyConfig,
  selectLightweightEnvoyModel,
  type EnvoyLightweightEndpoint,
  type EnvoyPeerSession,
  type WeChatEnvoyActionableInboundEvent,
  type WeChatEnvoyDmPolicy,
  type WeChatEnvoyGroupPolicy,
  type WeChatEnvoyPollCycleResult,
} from "./wechat-envoy-sidecar.js";
import {
  GroupChatScribe,
  type GroupScribeDigestCard,
} from "./group-chat-scribe.js";
import {
  AirTokenOpsBridgeClient,
  buildAirTokenBridgeMethods,
  type AirTokenOpsToolInput,
} from "./airtoken-ops-bridge.js";
import { WebDialogThreadRegistry } from "./dialog-threads.js";
import type { SugentDecisionHub } from "./decision-hub.js";
import {
  AutonomousInitiativeLoop,
  executeEnvelopedWebSearchBrief,
  MAX_MORNING_DIGEST_ITEMS,
  resolveStewardSealWorkspaceDir,
  type AutonomousInitiativeSnapshot,
  type AutonomousTickResult,
  type HostWebSearchPort,
  type SearchWebBriefResult,
} from "./autonomous-initiative-loop.js";
import {
  DevOpsScratchStore,
  ScopedCapabilityIssuer,
} from "./scoped-capability-ifc.js";
import {
  EnvironmentSourceStore,
  type EnvironmentSourceSummaryItem,
} from "./environment-source-manifest.js";
import {
  DeterministicFanInReconciler,
  GoalPersistentScheduler,
  type GoalState,
} from "./parallel-goal-reconciler.js";
import {
  isCommitmentWakeupDue,
  ownerWallClock,
  resolveFlexibleDueAtIso,
  resolveOwnerTimeZone,
} from "./owner-timezone.js";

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

export interface SugentStewardHostServiceOptions {
  dataDir: string;
  knowledgeGraph: SugentKnowledgeGraph;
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
  vibeNotifyChannel?: (ev: VibeNotificationEvent) => Promise<void> | void;
  requestRelaunchQuit?: () => void;
  hotUpdatePort?: {
    getStatus: () => Record<string, unknown>;
    reloadUi: (file?: string) => Record<string, unknown>;
    reloadCore: (opts?: { reason?: string }) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;
    stageBundle: (bundleBase64: string, opts?: { allowUnsigned?: boolean }) => Promise<Record<string, unknown>>;
    rollbackSlot: () => Promise<Record<string, unknown>>;
    factoryReset: () => Promise<Record<string, unknown>>;
  };
  vibeCommandRunner?: CommandExecPort;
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
    pipelines: VibePipelineRecord[];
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

function writeJsonAtomic600(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, filePath);
}

function createFileBudgetStorage(filePath: string): CadenceBudgetStoragePort {
  return {
    load(): CadenceBudgetState | undefined {
      try {
        if (!fs.existsSync(filePath)) return undefined;
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as CadenceBudgetState;
        return parsed && typeof parsed.dateKey === "string" ? parsed : undefined;
      } catch {
        return undefined;
      }
    },
    save(state: CadenceBudgetState): void {
      writeJsonAtomic600(filePath, state);
    },
  };
}

function discoverRegisteredProjectKeys(homeDir: string): string[] {
  const dir = path.join(homeDir, ".gemini", "config", "projects");
  const keys: string[] = [];
  try {
    if (!fs.existsSync(dir)) return keys;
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
          } catch {
            // ignore git config read error
          }
          keys.push(canonicalizeProjectKey({ folderPath: fsPath, remoteUrl }));
        }
      } catch {
        // ignore single malformed project file
      }
    }
  } catch {
    // ignore missing config directory
  }
  return keys;
}

function discoverConfigProjectRoots(homeDir: string): AuthorizedProjectRoot[] {
  const dir = path.join(homeDir, ".gemini", "config", "projects");
  const out: AuthorizedProjectRoot[] = [];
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
          if (!fsPath || !fs.existsSync(fsPath)) continue;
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
            displayName: path.basename(fsPath),
            rootPath: path.resolve(fsPath),
            sourceKind: "project_workspace",
          });
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return out;
}

function formatDropzoneReply(outcome: DropzoneOutcome): string {
  switch (outcome.intent) {
    case "capture":
      return `【随手暂存 · ${outcome.selectedModel}】\n${outcome.receiptLine}`;
    case "recall":
      return [
        `【秒翻家底 · ${outcome.selectedModel}】`,
        outcome.answer,
        outcome.matchedRefs.length ? `关联索引：${outcome.matchedRefs.join(" | ")}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    case "advise":
      return [
        `【利害参谋 · ${outcome.selectedModel}】`,
        ...outcome.guardrailWarnings,
        outcome.tradeOffBrief,
      ]
        .filter(Boolean)
        .join("\n");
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
        outcome.bundle.readyToCopyDrafts[0]
          ? `可直接复制的话术：\n${outcome.bundle.readyToCopyDrafts[0].text}`
          : "",
        `已自动挂账跟进事项：${outcome.followupCommitmentId}`,
      ]
        .filter(Boolean)
        .join("\n");
    case "clarify":
      return [
        `【先查后问 · 单点确认 (${outcome.selectedModel})】`,
        ...outcome.nonBlockingPrepSteps.map((s) => `- [前置已备] ${s}`),
        outcome.question,
        ...outcome.options,
        `默认兜底：${outcome.defaultFallbackAction}`,
      ]
        .filter(Boolean)
        .join("\n");
  }
}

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
  readonly llmAgent: StewardLlmAgent<StewardWorkbenchSnapshot>;
  readonly repoBindings: RepoBindingRegistry;
  readonly fileBridge: HandoffFileBridge;
  readonly relauncher: SafeRelaunchCoordinator;
  readonly codingHarnesses: CodingHarnessRegistry;
  readonly dualTrackCodingBudget: DualTrackCodingBudget;
  readonly gitCheckpoints: GitRefCheckpointManager;
  readonly desktopPermissions: LazyDesktopPermissionGate;
  readonly vibePipeline: VibeCodingPipelineOrchestrator;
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
  readonly weaponSoakLedger: WeaponSoakTelemetryLedger;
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
  private decisionHub: SugentDecisionHub | undefined;
  private webSearchPort: HostWebSearchPort | undefined;
  private lastOwnerActivityMs = 0;
  private readonly unsubscribeKgDelta: () => void;
  private readonly airtokenOpsMethods: ReturnType<typeof buildAirTokenBridgeMethods>;
  private readonly homeDir: string;
  private lastBootNotice?: PostBootNotice;
  private lastRouteTurn?: {
    text: string;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
    channel?: DropzoneChannel;
    decisionId: string;
    targetId: string;
    archetype: TaskArchetype;
    tier: ModelTier;
    atMs: number;
  };
  private readonly budgetGate: ReturnType<typeof createAttentionBudgetGate>;
  private readonly nowIsoFn: () => string;
  readonly ownerTimeZone: string;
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
  private opsCommitmentsMeta: Record<
    string,
    { updatedAt: string; projectKey?: string; projectName?: string; roadmapItemId?: string; nextAiHint?: string; status: string }
  > = {};
  private readonly pendingOpsCommitmentUpdates = new Map<string, OpsCommitmentStatusUpdate>();
  private readonly recentStewardTurns: Array<{ role: "user" | "assistant"; content: string }> = [];
  private readonly tier0DigestedTurnKeys = new Set<string>();
  private readonly dispatchedConversationIds = new Set<string>();
  private readonly pendingConfirmedStatusProjects = new Set<string>();
  private lastLoyalDissent: LoyalDissentAlert | null = null;

  constructor(private readonly opts: SugentStewardHostServiceOptions) {
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
    this.ownerTimeZone = resolveOwnerTimeZone(opts.timeZone);
    const homeDir = opts.homeDir ?? os.homedir();
    this.homeDir = homeDir;
    const nodeId = opts.nodeId ?? "local-mac";
    const nowMs = Date.parse(this.nowIsoFn()) || Date.now();
    const stewardDir = resolveUnifiedCausalLedgerDir(opts.dataDir);

    this.atlas = new StereoscopicAtlas(path.join(stewardDir, "atlas"));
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
    this.unsubscribeKgDelta = opts.knowledgeGraph.subscribeDelta((delta, atIso) => {
      try {
        this.atlas.ingestLegacyDelta(delta, "owner_life", atIso);
      } catch {
        /* ignore malformed legacy delta */
      }
    });

    const p10DataDir = this.atlas.isMemory ? ":memory:" : opts.dataDir;
    const p10ClockMs = () => Date.parse(this.nowIsoFn()) || Date.now();
    const atlasDb = this.atlas.getDatabaseHandle();
    this.capabilityIssuer = new ScopedCapabilityIssuer({ dataDir: p10DataDir });
    this.devOpsScratch = new DevOpsScratchStore(p10DataDir);
    this.envSources = new EnvironmentSourceStore({ db: atlasDb, nowMs: p10ClockMs });
    this.fanInReconciler = new DeterministicFanInReconciler(atlasDb, { clockMs: p10ClockMs });
    this.goalScheduler = new GoalPersistentScheduler({
      db: atlasDb,
      reconciler: this.fanInReconciler,
      clockMs: p10ClockMs,
    });

    this.simStore = new SugentSIMStore({
      dataDir: opts.dataDir,
      atlas: this.atlas,
      atlasOnly: true,
    });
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
    this.budgetGate = createAttentionBudgetGate(createFileBudgetStorage(path.join(stewardDir, "cadence-budget.json")), 0);
    this.viewedPath = path.join(stewardDir, "viewed-sessions.json");
    this.prefsPath = path.join(stewardDir, "steward-prefs.json");
    this.pulseStatePath = path.join(stewardDir, "pulse-state.json");
    this.opsCommitmentsMetaPath = path.join(stewardDir, "ops-human-commitments-meta.json");
    this.remoteOpsSnapshotPath = path.join(stewardDir, "ops-remote-snapshot.json");
    this.loadOpsCommitmentsMeta();
    this.loadRemoteOpsSnapshot();
    this.loadViewedWatermarks();
    this.loadPrefs();
    this.repoBindings = new RepoBindingRegistry({ dataDir: opts.dataDir, nowIso: this.nowIsoFn });
    this.fileBridge = new HandoffFileBridge({ dataDir: opts.dataDir, ledger: this.ledger });
    this.relauncher = new SafeRelaunchCoordinator({ dataDir: opts.dataDir, requestGracefulQuit: opts.requestRelaunchQuit });
    this.dualTrackCodingBudget = new DualTrackCodingBudget();
    this.gitCheckpoints = new GitRefCheckpointManager();
    this.desktopPermissions = new LazyDesktopPermissionGate();
    this.desktopPermissions.onAppBoot();
    this.powerGuard = new PowerSaveBlockerController({
      ...(opts.powerSaveBlockerDriver ? { driver: opts.powerSaveBlockerDriver } : {}),
    });
    this.offlineVault = new E2eeOfflineDigestVault({ dataDir: opts.dataDir });
    this.weixinQuotaGuard = new WeixinAdaptiveQuotaGuard();
    this.weaponSoakLedger = new WeaponSoakTelemetryLedger(opts.dataDir);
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
      ...(opts.llmFetch ? { fetchFn: opts.llmFetch } : {}),
      ...(opts.wechatEnvoyBriefingCoalesceMs !== undefined
        ? { briefingCoalesceMs: opts.wechatEnvoyBriefingCoalesceMs }
        : {}),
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
      onGroupSilentMessage: (m) => {
        this.groupScribe.recordGroupMessage({
          groupId: m.chatId,
          messageId: m.messageId,
          senderId: m.senderId,
          senderName: m.senderName,
          content: m.text,
          createdAtMs: m.timestampMs,
        });
      },
      onActionableInbound: async (ev) => {
        await this.handleWeChatEnvoyInbound(ev);
      },
    });
    this.codingHarnesses = new CodingHarnessRegistry([
      new AntigravityCodingHarness(this.dispatcher),
      new AcpCodingHarness({ backend: "claude_code" }),
      new AcpCodingHarness({ backend: "codex" }),
      new AcpCodingHarness({ backend: "opencode" }),
      new AcpCodingHarness({ backend: "pi" }),
    ]);
    this.vibePipeline = new VibeCodingPipelineOrchestrator({
      dataDir: opts.dataDir,
      bindings: this.repoBindings,
      fileBridge: this.fileBridge,
      harnesses: this.codingHarnesses,
      ledger: this.ledger,
      suspendedStore: this.suspendedStore,
      causalLedger: this.causalLedger,
      relauncher: this.relauncher,
      commandRunner: opts.vibeCommandRunner,
      notifyChannel: opts.vibeNotifyChannel,
      ...(opts.hotUpdatePort ? { requestCoreHotReload: (o) => opts.hotUpdatePort!.reloadCore(o) } : {}),
      nowIso: this.nowIsoFn,
    });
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
      startVibeTask: (i) => this.startVibeTask(i),
      decideVibeTask: (i) => this.decideVibeTask(i),
      searchAuthorizedFiles: (i) => this.searchAuthorizedFiles(i),
      readAuthorizedFile: (i) => this.readAuthorizedFile(i),
      handleAirTokenShortcut: (t, d) => (d === "owner_private" ? this.handleAirTokenShortcut(t) : Promise.resolve({ handled: false })),
      ...(opts.conciergeBridge
        ? {
            executeConciergeCommand: (cmd, ch) => opts.conciergeBridge!.executeOwnerCommand(cmd, ch),
          }
        : {}),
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
    this.llmAgent = new StewardLlmAgent({
      getEndpoint: () => this.resolveLiveLlmEndpoint(),
      fetchImpl: opts.llmFetch,
      domainPacks: this.domainPacks,
      recordUsageUsd: opts.recordUsageUsd,
      resolveRoutePlan: (ctx) => this.adaptiveRouter.planRoute(ctx),
      estimateCostUsd: (model, usage) => this.modelCatalog.estimateCostUsd(model, usage),
      onRouteAttemptOutcome: (ev) => this.adaptiveRouter.recordAttemptOutcome(ev),
      toolsPort: {
        getWorkbench: (d) => this.getWorkbench(d),
        getHolisticOwnerPortrait: () => this.buildHolisticOwnerPortraitSnapshot(),
        getOwnerDuoPanoramicView: () => this.getOwnerDuoPanoramicView(),
        queryLedger: (q, d) => this.ledger.queryContext(q, d),
        findArchiveResources: (q, d) => this.ledger.findArchiveResources(q, d),
        recallKnowledgeSubgraph: (q) => {
          const res = this.atlas.recallStereoscopic(q, {
            callerPrincipals: ["sugent_self", "owner:M"],
            maxHops: 2,
            maxNodes: 15,
          });
          const edgeStrs = Array.from(
            new Set(
              [...res.edges, ...res.crossPlaneBridges].map(
                (e) => `${e.from} -[${e.relation}${e.isMembraneEdge ? ":membrane" : ""}]-> ${e.to}`,
              ),
            ),
          );
          return {
            nodes: res.nodes.map((n) => ({
              name: `[${n.plane}|${n.stratum}] ${n.name}`,
              kind: n.kind,
              summary: n.summary,
            })),
            edges: edgeStrs,
          };
        },
        upsertArchiveResource: (i) => {
          if (i.filePaths?.length) {
            return i.filePaths.map((fp) =>
              this.ledger.upsertResource({ partition: i.partition, kind: "personal_archive", title: i.title, localUriOrPath: fp, ...(i.dueAt ? { expiresAt: i.dueAt } : {}), metadata: { source: "llm_agent" } }, this.nowIsoFn()),
            );
          }
          return [this.ledger.upsertResource({ partition: i.partition, kind: "personal_archive", title: i.title, ...(i.dueAt ? { expiresAt: i.dueAt } : {}), metadata: { source: "llm_agent" } }, this.nowIsoFn())];
        },
        mutateCommitment: (i) => this.mutateCommitment(i),
        mutateGoal: (i) => this.mutateGoal(i),
        mutateTrust: (i) => this.mutateTrust(i),
        submitDropzone: (i) => this.submitDropzone(i),
        scanCadence: (i) => this.scanCadence(i),
        setQuietHours: (a, d) => this.setQuietHours(a, d),
        setProjectTier: (i) => this.setProjectTier(i),
        markSessionViewed: (i) => this.markSessionViewed(i),
        comprehendSession: (i) => this.comprehendSession(i),
        dispatchAntigravity: (i) => this.dispatchAntigravity(i),
        bindSelfRepo: (o) => this.bindSelfRepo(o),
        upsertRepoBinding: (i) => this.upsertRepoBinding(i),
        startVibeTask: (i) => this.startVibeTask(i),
        decideVibeTask: (i) => this.decideVibeTask(i),
        searchAuthorizedFiles: (i) => this.searchAuthorizedFiles(i),
        readAuthorizedFile: (i) => this.readAuthorizedFile(i),
        getRoutingDashboard: () => this.getRoutingDashboard(),
        syncModelPool: (o) => this.syncModelPool(o),
        updateRoutingPolicy: (patch) => this.updateRoutingPolicy(patch),
        manageHotUpdate: (input) => this.executeHotUpdateAction(input),
        refreshOpsFleet: () => this.refreshRemoteOpsSnapshot(),
        readProjectGovernanceDoc: (input) => this.readProjectGovernanceDoc(input),
        proposeOpsInbox: (input) => this.proposeOpsInbox(input),
        recallChatHistory: (input) => this.recallChatHistory(input),
        dispatchEdgeAntigravity: (input) => this.dispatchDirectorCoding(input),
        executeDirectorSynergyOp: (sub, args) => this.executeDirectorSynergyOp(sub, args),
        executeThinkTankOp: (sub, args) => this.executeThinkTankOp(sub, args),
        analyzeForwardedChat: (input) => this.ingestForwardedWeixinChat(input),
        manageWeChatEnvoy: (input) => this.executeWeChatEnvoyToolAction(input),
        manageAirTokenOps: (input) => this.executeAirTokenOpsToolAction(input),
        searchWebBrief: (input) => this.searchWebBrief(input),
        executeAvatarStudioOp: (input) => this.executeAvatarStudioOp(input),
        getOwnerTimeZone: () => this.ownerTimeZone,
        ...(opts.scheduleRulePort ? { scheduleRulePort: opts.scheduleRulePort } : {}),
        ...(opts.delegateLocalTask ? { delegateLocalTask: opts.delegateLocalTask } : {}),
        ...(opts.conciergeBridge ? { executeConciergeCommand: (cmd, ch) => opts.conciergeBridge!.executeOwnerCommand(cmd, ch) } : {}),
      },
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
    this.gardenerStore = new GardenerStateStore({
      stewardDir,
      atlas: this.atlas,
      atlasOnly: true,
    });
    this.dialogThreads = new WebDialogThreadRegistry(this.atlas);
    this.llmAgent.attachGateStore(this.atlas);
    opts.conciergeBridge?.attachAtlas(this.atlas);
    this.mindLoop = new EpistemicDigestionLoop({
      stewardDir,
      atlas: this.atlas,
      atlasOnly: true,
      nowIso: this.nowIsoFn,
    });
    this.directorSynergy = new DirectorSynergyOrchestrator({
      dataDir: opts.dataDir,
      mindLoop: this.mindLoop,
      nowIso: this.nowIsoFn,
    });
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
        const localOnline = this.edgeHub
          .listNodes()
          .some((n) => n.nodeId === "local-mac" && n.online);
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
        if (!out.ok) {
          return { ok: false, reason: "errorCode" in out ? String(out.errorCode) : "dispatch_failed" };
        }
        return {
          ok: true,
          commandId: out.command.id,
          ...(req.conversationId ? { conversationId: req.conversationId } : {}),
        };
      },
      ...(opts.delegateLocalTask
        ? {
            delegateDeepDiveTask: async (taskReq) => {
              const del = await opts.delegateLocalTask!({
                title: taskReq.title,
                instruction: taskReq.instruction,
                channel: "web_ui",
              });
              return { ok: del.ok, ...(del.taskId ? { taskId: del.taskId } : {}) };
            },
          }
        : {}),
      synthesizeWithStewardLlm: (system, user) => {
        const fn = this.buildRoleCompleteFn("steward");
        return fn ? fn(system, user) : Promise.resolve("");
      },
      ...(opts.notifyOwner ? { notifyOwner: opts.notifyOwner } : {}),
    });
    this.postTurnDigester = new PostTurnDigester({
      knowledgeGraph: opts.knowledgeGraph,
      ledger: this.ledger,
      atlas: this.atlas,
      assessorDigestHook: async (turn, nowIso) => {
        if (
          turn.channel === "concierge" ||
          turn.channel === "wechat_envoy" ||
          turn.peerId.startsWith("peer:")
        ) {
          return;
        }
        const turnKey = `${turn.channel}:${turn.userText.trim()}`;
        if (this.tier0DigestedTurnKeys.delete(turnKey)) {
          return;
        }
        const surface: SiliconSurfaceId =
          turn.channel === "weixin" || turn.channel === "feishu" ? "im_owner" : "steward_hub";
        await this.mindLoop.digestTurnFeedbackDualTrack(
          {
            userText: turn.userText,
            assistantReply: turn.assistantReply,
            surface,
            assessorCompleteFn: this.buildRoleCompleteFn("assessor"),
          },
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
      syncAtlasFromKnowledgeGraph: () => {
        this.syncDuoMembraneToAtlas();
      },
      getPanoramicBrief: async (focusQuery) => {
        const [portraitOut, fleetOut] = await Promise.all([
          this.executeDshStewardFleetOp({
            op: "panoramic_portrait",
            args: {},
            isGroup: false,
            isObserveRule: false,
          }),
          this.executeDshStewardFleetOp({
            op: "overview",
            args: focusQuery ? { projectQuery: focusQuery } : {},
            isGroup: false,
            isObserveRule: false,
          }),
        ]);
        const localProjects = this.getWorkbench("owner_private").antigravity.projects.map((p) => ({
          projectKey: p.projectKey,
          displayName: p.displayName,
          tier: p.policy.tier,
          title: p.title,
          runningSessionCount: p.runningSessionCount,
        }));
        return {
          portrait: portraitOut.portrait,
          fleetOverview: fleetOut,
          localProjects,
        };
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
      onCaptureTopicSpark: async (sparkInput) => {
        return this.thinkTank.captureSpark({
          title: sparkInput.title,
          counterIntuitiveHook: sparkInput.counterIntuitiveHook,
          evidenceAnchor: sparkInput.evidenceAnchor,
          sourceKind: "gemini_drop",
          targetKind: sparkInput.targetKind ?? "insight_essay",
          ...(sparkInput.sourceRef ? { sourceRef: sparkInput.sourceRef } : {}),
        });
      },
      nowIso: this.nowIsoFn,
    });
    this.syncDuoMembraneToAtlas();
  }

  private takeoutImportChain: Promise<unknown> = Promise.resolve();

  importGeminiTakeout(input: {
    sourcePath: string;
    dryRun?: boolean;
    maxConversations?: number;
    maxAtlasNodes?: number;
  }): ImportGeminiTakeoutResult {
    return importGeminiTakeoutArchive({
      sourcePath: input.sourcePath,
      dataDir: this.opts.dataDir,
      atlas: this.atlas,
      chatRecall: this.chatRecall,
      ...(input.dryRun !== undefined ? { dryRun: input.dryRun } : {}),
      ...(input.maxConversations !== undefined ? { maxConversations: input.maxConversations } : {}),
      ...(input.maxAtlasNodes !== undefined ? { maxAtlasNodes: input.maxAtlasNodes } : {}),
      nowIso: this.nowIsoFn,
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
        dataDir: this.opts.dataDir,
        atlas: this.atlas,
        chatRecall: this.chatRecall,
        ...(input.dryRun !== undefined ? { dryRun: input.dryRun } : {}),
        ...(input.maxConversations !== undefined ? { maxConversations: input.maxConversations } : {}),
        ...(input.maxAtlasNodes !== undefined ? { maxAtlasNodes: input.maxAtlasNodes } : {}),
        ...(input.workerTimeoutMs !== undefined ? { workerTimeoutMs: input.workerTimeoutMs } : {}),
        nowIso: this.nowIsoFn,
      });
    const next = this.takeoutImportChain.then(run, run);
    this.takeoutImportChain = next.catch(() => undefined);
    return next;
  }

  attachWebSearch(port: HostWebSearchPort | undefined): void {
    this.webSearchPort = port;
  }

  async searchWebBrief(input: {
    query: string;
    maxResults?: number;
    callerDomain?: CallerAccessDomain;
  }): Promise<SearchWebBriefResult & Record<string, unknown>> {
    const res = await executeEnvelopedWebSearchBrief({
      query: input.query,
      maxResults: input.maxResults,
      callerDomain: input.callerDomain ?? "owner_private",
      sealWorkspaceDir: resolveStewardSealWorkspaceDir(this.opts.dataDir),
      searchPort: this.webSearchPort,
    });
    return { ...res };
  }

  async runAutonomousIdleTick(opts?: {
    nowIso?: string;
    forceIgnoreIdleGrace?: boolean;
  }): Promise<AutonomousTickResult> {
    return this.autonomousLoop.runIdleTick(opts);
  }

  dispose(): void {
    this.unsubscribeKgDelta();
    this.wechatEnvoyCoordinator.dispose();
    this.postTurnDigester.dispose();
    this.duoCrystallizer.dispose();
    this.chatRecall.close();
    try {
      this.devOpsScratch.close();
    } catch {
      /* ignore close errors */
    }
    try {
      this.atlas.close();
    } catch {
      /* ignore close errors */
    }
  }

  private buildRoleCompleteFn(
    role: "assessor" | "steward",
  ): ((system: string, user: string) => Promise<string>) | undefined {
    const ep = this.resolveLiveRoleEndpoint(role);
    const fetchFn = this.opts.llmFetch ?? globalThis.fetch;
    if (!ep && !this.opts.stewardCompleteFn) return undefined;
    return async (system: string, user: string): Promise<string> => {
      if (ep?.baseUrl && ep.apiKey && typeof fetchFn === "function") {
        const base = ep.baseUrl.replace(/\/+$/, "");
        const url = base.endsWith("/chat/completions")
          ? base
          : base.endsWith("/v1")
            ? `${base}/chat/completions`
            : `${base}/v1/chat/completions`;
        try {
          const res = await fetchFn(url, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${ep.apiKey}`,
            },
            body: JSON.stringify({
              model: ep.model,
              temperature: 0.1,
              messages: [
                { role: "system", content: system },
                { role: "user", content: user },
              ],
            }),
            signal: AbortSignal.timeout(30_000),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
            };
            const text = String(json.choices?.[0]?.message?.content ?? "").trim();
            if (text) return text;
          }
        } catch {
          /* fallback to stewardCompleteFn if configured */
        }
      }
      if (this.opts.stewardCompleteFn) {
        return this.opts.stewardCompleteFn(system, user);
      }
      return "";
    };
  }

  hasLiveLlmEndpoint(): boolean {
    return Boolean(this.resolveLiveLlmEndpoint());
  }

  private resolveLiveRoleEndpoint(role: "assessor" | "executor" | "computer_use" | "steward"): StewardLlmEndpoint | undefined {
    const gw = this.opts.getGatewayConfig?.() ?? resolveSugentGatewayConfig(undefined, {});
    if (gw.baseUrl && gw.apiKey) return { baseUrl: gw.baseUrl, apiKey: gw.apiKey, model: selectModelForRole(gw, role) };
    const def = this.opts.providerRegistry?.getDefaultProvider();
    if (def?.enabled && def.baseUrl) {
      const routingKey = role === "computer_use" ? "computerUse" : role;
      const explicitRoleModel = this.opts.providerRegistry?.routing?.[routingKey];
      const fallback = def.defaultModel || def.models?.[0] || selectModelForRole(gw, role);
      const picked =
        role === "assessor"
          ? selectLightweightEnvoyModel(explicitRoleModel, def.models ?? [], fallback)
          : explicitRoleModel || fallback;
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
    const mergedModels = Array.from(new Set([...(def?.models ?? []), ...poolModels]));
    return {
      ...ep,
      model: selectLightweightEnvoyModel(explicitAssessor, mergedModels, ep.model),
    };
  }

  private resolveLiveLlmEndpoint(): StewardLlmEndpoint | undefined {
    return this.resolveLiveRoleEndpoint("steward");
  }

  private ingestDomainWorkNode(input: {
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
      this.atlas.applyDelta(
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
        this.nowIsoFn(),
      );
    } catch {
      /* ignore secret-like content or raw_episodic membrane violations */
    }
  }

  async comprehendSession(input: ArtifactComprehensionInput): Promise<ArtifactComprehensionResult> {
    const { scan } = this.scanAntigravity();
    const sess = scan.sessions.find((s) => s.conversationId === input.conversationId) ??
      scan.sessions.find((s) => s.projectKey === input.projectKey);
    const res = await this.artifacts.comprehendSession({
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
      nowIso: input.nowIso ?? this.nowIsoFn(),
    });
    if (res.allowed && res.ok) {
      this.ingestDomainWorkNode({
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
      return this.dispatcher.resumeSession({ conversationId: input.conversationId, content: input.prompt, title: input.title, hopCount: input.hopCount });
    }
    return this.dispatcher.startNewSession({ prompt: input.prompt, title: input.title, workspacePath: input.workspacePath, hopCount: input.hopCount });
  }

  private loadPrefs(): void {
    try {
      if (!fs.existsSync(this.prefsPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.prefsPath, "utf8")) as { quietHoursActive?: unknown };
      if (typeof parsed?.quietHoursActive === "boolean") this.quietHoursActive = parsed.quietHoursActive;
    } catch {
      // ignore corrupted prefs cache
    }
  }

  setQuietHours(
    active: boolean,
    callerDomain: CallerAccessDomain = "owner_private",
  ): { quietHoursActive: boolean; workbench: StewardWorkbenchSnapshot } {
    this.quietHoursActive = Boolean(active);
    writeJsonAtomic600(this.prefsPath, { quietHoursActive: this.quietHoursActive });
    return { quietHoursActive: this.quietHoursActive, workbench: this.getWorkbench(callerDomain) };
  }

  async syncModelPool(opts?: { providerId?: string; force?: boolean }): Promise<ProviderSyncResult[]> {
    if (opts?.providerId) return [await this.modelPoolSync.syncProvider(opts.providerId, { force: opts.force })];
    return (await this.modelPoolSync.syncAllEnabled({ force: opts?.force })).results;
  }

  getRoutingDashboard(): AdaptiveRoutingDashboardSnapshot {
    return this.adaptiveRouter.getDashboardSnapshot();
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
    if (hasDirectPatch) this.routingExperience.updatePolicy(patch);
    if (patch.directive) {
      const known = this.modelPoolSync.listChatCandidates().map((e) => e.targetId);
      const res = this.routingExperience.applyNaturalLanguageDirective(patch.directive, known);
      return { ...res, dashboard: this.getRoutingDashboard() };
    }
    return { matched: true, policy: this.routingExperience.getPolicy(), dashboard: this.getRoutingDashboard() };
  }

  async retryLastTurnStronger(callerDomain: CallerAccessDomain = "owner_private") {
    const prev = this.lastRouteTurn;
    if (!prev) return { ok: false as const, errorCode: "NO_PREVIOUS_TURN", workbench: this.getWorkbench(callerDomain) };
    this.adaptiveRouter.recordAttemptOutcome({ decisionId: prev.decisionId, targetId: prev.targetId, archetype: prev.archetype, ok: false, signalSource: "explicit_retry_stronger" });
    const tierUp: ModelTier = prev.tier === "fast" ? "balanced" : prev.tier === "balanced" ? "frontier" : "reasoning";
    const out = await this.llmAgent.runTurn({ text: prev.text, history: prev.history, callerDomain, channel: prev.channel, excludeTargetIds: [prev.targetId], forceMinTier: tierUp });
    if (!out.ok) return { ok: false as const, errorCode: out.fallbackReason, workbench: this.getWorkbench(callerDomain) };
    const entry = out.routeMeta ? this.modelPoolSync.getEntry(out.routeMeta.targetId) : undefined;
    this.lastRouteTurn = { ...prev, decisionId: out.routeMeta?.decisionId ?? prev.decisionId, targetId: out.routeMeta?.targetId ?? prev.targetId, tier: entry?.profile.tier ?? tierUp, atMs: Date.now() };
    return { ok: true as const, intent: "llm_agent" as const, reply: out.reply, modelUsed: out.modelUsed, routeMeta: out.routeMeta, workbench: out.workbench };
  }

  async converse(
    input: StewardConversationTurnInput & { history?: Array<{ role: "user" | "assistant"; content: string }> },
  ): Promise<StewardConversationResult<StewardWorkbenchSnapshot> & { modelUsed?: string; toolCallsExecuted?: string[]; routeMeta?: StewardRouteMeta }> {
    const callerDomain: CallerAccessDomain = input.callerDomain ?? "owner_private";
    const hydratedHistory =
      input.history && input.history.length > 0
        ? input.history
        : callerDomain === "owner_private" && this.recentStewardTurns.length > 0
          ? this.recentStewardTurns.slice(-12)
          : undefined;
    if (this.lastRouteTurn && this.routingExperience.detectImplicitUserCorrection({ userText: this.lastRouteTurn.text, atMs: this.lastRouteTurn.atMs }, input.text)) {
      this.adaptiveRouter.recordAttemptOutcome({ decisionId: this.lastRouteTurn.decisionId, targetId: this.lastRouteTurn.targetId, archetype: this.lastRouteTurn.archetype, ok: false, signalSource: "user_correction" });
    }
    if (callerDomain === "owner_private") {
      this.goalScheduler.preemptForInteractiveTurn();
      this.lastOwnerActivityMs = Date.parse(this.nowIsoFn()) || Date.now();
      try {
        const tier0Hit = this.mindLoop.digestUserFeedbackTurn(
          {
            userText: input.text,
            surface: input.channel === "weixin" || input.channel === "feishu" ? "im_owner" : "steward_hub",
          },
          this.nowIsoFn(),
        );
        if (tier0Hit) {
          if (this.tier0DigestedTurnKeys.size > 64) {
            this.tier0DigestedTurnKeys.clear();
          }
          this.tier0DigestedTurnKeys.add(`${input.channel ?? "web_ui"}:${input.text.trim()}`);
        }
      } catch {
        /* ignore secret-like content */
      }
      try {
        this.autonomousLoop.ingestTurnForCuriosity({
          userText: input.text,
          channel: input.channel,
          nowIso: this.nowIsoFn(),
        });
      } catch {
        /* ignore curiosity ingestion errors */
      }
      const snap = this.ledger.snapshotForCaller("owner_private");
      this.lastLoyalDissent = detectLoyalDissentSignal({
        userText: input.text,
        activeGoals: snap.goals,
        openCommitments: snap.commitments,
        guardrails: snap.guardrails,
        duoAnchors: this.getOwnerDuoAnchors(),
        nowIso: this.nowIsoFn(),
      });
      const trimmedTurn = input.text.trim();
      if (/^(?:深挖|展开聊聊|深入查查|继续深挖)(?:\s+[\s\S]+)?$/i.test(trimmedTurn)) {
        const deepRes = await this.autonomousLoop.triggerDeepDiveFromWhisper({
          replyText: trimmedTurn,
          nowIso: this.nowIsoFn(),
        });
        if (deepRes.ok) {
          this.recentStewardTurns.push({ role: "user", content: input.text });
          this.recentStewardTurns.push({ role: "assistant", content: deepRes.replyMarkdown });
          return {
            ok: true,
            intent: "curiosity_deep_dive",
            reply: deepRes.replyMarkdown,
            workbench: this.getWorkbench(callerDomain),
          };
        }
      }
      const synSnap = this.directorSynergy.getStatusSnapshot();
      if (
        Object.keys(synSnap.proxyTrails).length > 0 &&
        /(?:代拍错了|选错了.*先问我|以后这种.*问我|不该替我选|以后先请示)/i.test(trimmedTurn)
      ) {
        this.directorSynergy.recordOwnerProxyCorrection({ ownerFeedback: trimmedTurn, nowIso: this.nowIsoFn() });
      }
      const hasPendingVibe = this.vibePipeline
        .listPipelines()
        .some((p) => p.stage === "awaiting_plan_approval" || p.stage === "awaiting_restart_approval");
      if (
        !hasPendingVibe &&
        synSnap.pendingPauses.length > 0 &&
        /^(?:[1-3]|\/pse\s+[\s\S]+|(?:选|就按|采用)\s*[1-3].*)$/i.test(trimmedTurn)
      ) {
        const cleanReply = trimmedTurn.replace(/^\/pse\s+/i, "").trim();
        const resolved = await this.executeDirectorSynergyOp("respond_pause", { replyText: cleanReply });
        if (resolved.ok) {
          const pauseObj = resolved.pause as { ownerReply?: string; projectDisplayName?: string } | undefined;
          const replyMsg = `已把你的决策「${pauseObj?.ownerReply ?? cleanReply}」发回「${pauseObj?.projectDisplayName ?? "当前项目"}」原会话继续推进。`;
          this.recentStewardTurns.push({ role: "user", content: input.text });
          this.recentStewardTurns.push({ role: "assistant", content: replyMsg });
          return { ok: true, intent: "director_pause_reply", reply: replyMsg, workbench: this.getWorkbench(callerDomain) };
        }
      }
      if (
        !hasPendingVibe &&
        synSnap.pendingPauses.length === 0 &&
        synSnap.pendingCompletionReviews.length > 0 &&
        (/^(?:1|确认|验收|验收通过|通过|ok|同意|没问题)[！!。\s]*$/i.test(trimmedTurn) ||
          /^(?:2\s*[:：]?\s*[\s\S]+|(?:打回|驳回|返工|继续改|修改|调整|再改|补一|把|将|请把|改成|加上|去掉|删掉|换用|\/revise)\s*[:：,，-]?\s*[\s\S]+)$/i.test(trimmedTurn))
      ) {
        const revOut = await this.executeDirectorSynergyOp("respond_completion", { replyText: trimmedTurn });
        if (revOut.ok && typeof revOut.message === "string") {
          this.recentStewardTurns.push({ role: "user", content: input.text });
          this.recentStewardTurns.push({ role: "assistant", content: revOut.message });
          return {
            ok: true,
            intent: revOut.action === "confirmed" ? "director_completion_confirmed" : "director_completion_revise",
            reply: revOut.message,
            workbench: this.getWorkbench(callerDomain),
          };
        }
      }
      if (
        !hasPendingVibe &&
        synSnap.pendingPauses.length === 0 &&
        /^(?:[1-3]|\/auto\s+[1-3]|(?:选|就按|采用)\s*[1-3].*|(?:叫停|别弄了|忽略|取消自驱|暂缓吧)[！!。\s]*)$/i.test(trimmedTurn)
      ) {
        const autoResolved = await this.autonomousLoop.resolveEscalationReply({
          replyText: trimmedTurn,
          nowIso: this.nowIsoFn(),
        });
        if (autoResolved.handled) {
          this.recentStewardTurns.push({ role: "user", content: input.text });
          this.recentStewardTurns.push({ role: "assistant", content: autoResolved.replyText });
          return {
            ok: true,
            intent: "autonomous_escalation_reply",
            reply: autoResolved.replyText,
            workbench: this.getWorkbench(callerDomain),
          };
        }
      }
    }
    const llmOut = await this.llmAgent.runTurn({
      text: input.text,
      history: hydratedHistory,
      callerDomain: input.callerDomain,
      channel: input.channel,
    });
    const out: StewardConversationResult<StewardWorkbenchSnapshot> & {
      modelUsed?: string;
      toolCallsExecuted?: string[];
      routeMeta?: StewardRouteMeta;
    } = llmOut.ok
      ? (() => {
          if (llmOut.routeMeta) {
            const entry = this.modelPoolSync.getEntry(llmOut.routeMeta.targetId);
            this.lastRouteTurn = { text: input.text, history: hydratedHistory, channel: input.channel, decisionId: llmOut.routeMeta.decisionId, targetId: llmOut.routeMeta.targetId, archetype: llmOut.routeMeta.archetype, tier: entry?.profile.tier ?? "balanced", atMs: Date.now() };
          }
          return {
            ok: true,
            intent: "llm_agent",
            reply: llmOut.reply,
            workbench: llmOut.workbench,
            modelUsed: llmOut.modelUsed,
            toolCallsExecuted: llmOut.toolCallsExecuted,
            ...(llmOut.routeMeta ? { routeMeta: llmOut.routeMeta } : {}),
          };
        })()
      : await this.conversationEngine.converse({ ...input, callerDomain });
    if (out.ok && callerDomain === "owner_private") {
      this.recentStewardTurns.push({ role: "user", content: input.text });
      this.recentStewardTurns.push({ role: "assistant", content: out.reply });
      if (this.recentStewardTurns.length > 12) {
        this.recentStewardTurns.splice(0, this.recentStewardTurns.length - 12);
      }
      this.postTurnDigester.scheduleTurnDigest({
        userText: input.text,
        assistantReply: out.reply,
        channel: input.channel ?? "web_ui",
        peerId: "owner",
      });
      try {
        this.mindLoop.extractTurnJudgmentDeterministically(
          {
            userText: input.text,
            assistantReply: out.reply,
            surface: input.channel === "weixin" || input.channel === "feishu" ? "im_owner" : "steward_hub",
          },
          this.nowIsoFn(),
        );
      } catch {
        /* ignore secret-like content in judgment extraction */
      }
      out.workbench.mindJournal = this.mindLoop.getMindJournalSnapshot(12);
      out.workbench.loyalDissent = this.lastLoyalDissent;
    }
    return out;
  }

  private loadViewedWatermarks(): void {
    try {
      if (!fs.existsSync(this.viewedPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.viewedPath, "utf8")) as Record<string, number>;
      for (const [k, v] of Object.entries(parsed ?? {})) {
        if (typeof v === "number" && Number.isFinite(v)) this.viewedWatermarks[k] = v;
      }
    } catch {
      // ignore corrupted watermark cache
    }
  }

  private makeDropzone(): UniversalDropzone {
    const live = this.resolveLiveLlmEndpoint();
    return new UniversalDropzone({
      ledger: this.ledger,
      knowledgeGraph: this.opts.knowledgeGraph,
      atlasRecall: (q, recallOpts) => ({
        nodes:
          this.queryAtlas({
            q,
            ...(recallOpts?.planes ? { planes: recallOpts.planes } : {}),
            maxNodes: recallOpts?.maxNodes ?? 12,
          }).recall?.nodes ?? [],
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
                  body: JSON.stringify({
                    model: model || live.model,
                    messages: [
                      { role: "system", content: "你是主人的贴身参谋，请结合下方目标、忌讳与红线上下文，直接用自然精炼的中文给出利弊判断与可落地的建议。" },
                      { role: "user", content: `问题：${input.text}\n\n账本参考：\n${contextSummary}` },
                    ],
                  }),
                  signal: AbortSignal.timeout(45_000),
                });
                if (!res.ok) return "";
                const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
                return String(json.choices?.[0]?.message?.content ?? "").trim();
              } catch {
                return "";
              }
            },
          }
        : {}),
    });
  }

  private currentDateKey(iso = this.nowIsoFn()): string {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) {
      return ownerWallClock(parsed, this.ownerTimeZone).dateKey;
    }
    return iso.slice(0, 10);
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
      const runningEntry = s.isRunning
        ? { conversationId: s.conversationId, title: s.title || s.conversationId.slice(0, 8), stepCount: s.stepCount, activeSubagentCount: s.activeSubagentCount }
        : null;
      if (!prev) {
        const aliases = new Set([s.projectDisplayName, slug, folderBase, s.projectKey].filter(Boolean));
        grouped.set(s.projectKey, {
          ...(s.workspaceRoot ? { workspaceRoot: s.workspaceRoot } : {}),
          displayName: s.projectDisplayName || slug,
          aliases,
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
    const entries = Array.from(grouped.entries())
      .sort((a, b) => ((b[1].runningSessions.length > 0 ? 1 : 0) - (a[1].runningSessions.length > 0 ? 1 : 0)) || (b[1].latestMs - a[1].latestMs))
      .slice(0, 24);
    return entries.map(([projectKey, meta]) => {
      const policy = this.privacy.resolveProjectPolicy({
        projectKey,
        ...(meta.workspaceRoot ? { workspaceRoot: meta.workspaceRoot } : {}),
        title: meta.title,
        isExternalVolume: meta.volumeOffline,
      });
      const preview = this.privacy.sanitizeForProjectTier(
        {
          projectKey,
          title: meta.title,
          summary: `最近根会话：${meta.title}（含 ${meta.subagentCount} 个子代理）`,
          markdown: `## 治理摘要\n- 项目：${meta.displayName}\n- 根会话数：${meta.sessionCount}`,
          workspaceRoot: meta.workspaceRoot ?? "",
        },
        projectKey,
        policy.tierEpoch,
      );
      return {
        projectKey,
        displayName: meta.displayName,
        aliases: Array.from(meta.aliases),
        ...(meta.workspaceRoot ? { workspaceRoot: meta.workspaceRoot } : {}),
        title: meta.title,
        sessionCount: meta.sessionCount,
        runningSessionCount: meta.runningSessions.length,
        runningSessions: meta.runningSessions.slice(0, 3),
        subagentCount: meta.subagentCount,
        policy,
        preview,
      };
    });
  }

  getP10ExplorationSummary(): P10ExplorationSummary {
    const capabilityPublicKeyFingerprint = crypto
      .createHash("sha256")
      .update(this.capabilityIssuer.getPublicKeyPem(), "utf8")
      .digest("hex")
      .slice(0, 16);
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
        g.state === "CONVERGED"
          ? 100
          : g.totalEstimatedItems > 0
            ? Math.min(100, Math.max(0, Math.round((g.processedItems / g.totalEstimatedItems) * 100)))
            : 0;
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
    const allTierEdges = this.opts.knowledgeGraph.allEdges().filter((e) => e.relation === "has_trust_tier");
    const activeTierEdges = allTierEdges.filter((e) => !e.supersededAt).length;
    const supersededTierEdges = allTierEdges.filter((e) => Boolean(e.supersededAt)).length;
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
        pipelines: this.vibePipeline.listPipelines().slice(0, 12),
        ...(this.lastBootNotice ? { lastBootNotice: this.lastBootNotice } : {}),
      },
      capabilities: this.capabilityAwareness.snapshot(this.getAuthorizedProjectRoots(scan).length),
      ...(callerDomain === "owner_private"
        ? {
            skillCandidates: this.opts.knowledgeGraph.listSkillCandidates({ threshold: 3 }),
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
          }
        : {}),
      ...(callerDomain === "owner_private"
        ? (() => {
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
              awayBridge: {
                pendingPauses: synSnap.pendingPauses,
                pendingCompletionReviews: synSnap.pendingCompletionReviews,
              },
            };
          })()
        : {}),
      routing,
      ...(this.opts.hotUpdatePort ? { hotUpdate: this.getHotUpdateStatus() } : {}),
    };
  }

  async submitDropzone(input: {
    text: string;
    channel?: DropzoneChannel;
    partition?: ContextPartition;
    callerDomain?: CallerAccessDomain;
    filePaths?: string[];
  }): Promise<{
    ok: true;
    outcome: DropzoneOutcome;
    formattedReply: string;
    workbench: StewardWorkbenchSnapshot;
  }> {
    const callerDomain: CallerAccessDomain = input.callerDomain ?? "owner_private";
    const defaultPartition: ContextPartition =
      input.partition ?? (callerDomain === "owner_private" ? "personal_life" : callerDomain);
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
    this.recentDrops.unshift({
      inputId,
      channel: input.channel ?? "web_ui",
      callerDomain,
      text: String(input.text ?? ""),
      outcome,
      formattedReply,
      atIso: nowIso,
    });
    if (this.recentDrops.length > 24) this.recentDrops.length = 24;
    return { ok: true, outcome, formattedReply, workbench: this.getWorkbench(callerDomain) };
  }

  mutateTrust(input: {
    id: string;
    action: "observe" | "promote_l3" | "downgrade";
    ownerConfirmed?: boolean;
    targetTier?: TrustTier;
    directiveText?: string;
    callerDomain?: CallerAccessDomain;
  }): {
    ok: boolean;
    errorCode?: string;
    message?: string;
    profile?: RelationshipProfile;
    canSuggestPromotion?: boolean;
    workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.nowIsoFn();
    try {
      if (input.action === "observe") {
        const res = this.ledger.recordVerifiedObservation(input.id, nowIso);
        return {
          ok: true,
          profile: res.profile,
          canSuggestPromotion: res.canSuggestPromotion,
          workbench: this.getWorkbench(input.callerDomain ?? "owner_private"),
        };
      }
      if (input.action === "promote_l3") {
        const profile = this.ledger.promoteTrustTier(input.id, "L3_shadow_autonomous", {
          ownerConfirmed: Boolean(input.ownerConfirmed),
          nowIso,
        });
        return { ok: true, profile, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
      }
      const profile = input.directiveText?.trim()
        ? this.ledger.applyOwnerTrustDirective(input.id, input.directiveText, nowIso)
        : this.ledger.downgradeTrustTier(input.id, input.targetTier ?? "L1_whisper_prompt", "manual_ui_downgrade", nowIso);
      return { ok: true, profile, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
    } catch (err) {
      const code = err instanceof StewardshipLedgerError ? err.code : "TRUST_ERROR";
      return {
        ok: false,
        errorCode: code,
        message: err instanceof Error ? err.message : String(err),
        workbench: this.getWorkbench(input.callerDomain ?? "owner_private"),
      };
    }
  }

  mutateGoal(input: {
    action: "upsert" | "status";
    id?: string;
    partition?: ContextPartition;
    title?: string;
    northStarCriterion?: string;
    status?: GoalNorthStar["status"];
    supersedeGoalId?: string;
    callerDomain?: CallerAccessDomain;
  }): {
    ok: boolean;
    errorCode?: string;
    message?: string;
    goal?: GoalNorthStar;
    activeGoals?: GoalNorthStar[];
    workbench: StewardWorkbenchSnapshot;
  } {
    const callerDomain = input.callerDomain ?? "owner_private";
    const nowIso = this.nowIsoFn();
    try {
      const goal =
        input.action === "status" && input.id && input.status
          ? this.ledger.updateGoalStatus(input.id, input.status, nowIso)
          : this.ledger.upsertGoal(
              {
                ...(input.id ? { id: input.id } : {}),
                partition: input.partition ?? "work_project",
                title: input.title ?? "未命名主目标",
                northStarCriterion: input.northStarCriterion ?? "按时验收通过",
                ...(input.status ? { status: input.status } : {}),
              },
              {
                ...(input.supersedeGoalId ? { supersedeGoalId: input.supersedeGoalId } : {}),
                nowIso,
              },
            );
      return { ok: true, goal, workbench: this.getWorkbench(callerDomain) };
    } catch (err) {
      const code = err instanceof StewardshipLedgerError ? err.code : "GOAL_ERROR";
      const activeGoals = this.ledger.snapshotForCaller("owner_private").goals.filter((g) => g.status === "active");
      return {
        ok: false,
        errorCode: code,
        message: err instanceof Error ? err.message : String(err),
        activeGoals,
        workbench: this.getWorkbench(callerDomain),
      };
    }
  }

  mutateCommitment(input: {
    action: "upsert" | "status";
    id?: string;
    partition?: ContextPartition;
    direction?: CommitmentItem["direction"];
    summary?: string;
    counterpartyOrRef?: string;
    dueAt?: string;
    snoozeUntil?: string;
    remindLeadDays?: number;
    status?: CommitmentItem["status"];
    callerDomain?: CallerAccessDomain;
  }): { ok: true; commitment: CommitmentItem; workbench: StewardWorkbenchSnapshot; roadmapItemId?: string; nextAiHint?: string } {
    const callerDomain = input.callerDomain ?? "owner_private";
    const nowIso = this.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const localDateKey = ownerWallClock(nowMs, this.ownerTimeZone).dateKey;
    const rawDue = input.snoozeUntil ?? input.dueAt;
    const normalizedDueAt = rawDue
      ? (resolveFlexibleDueAtIso(rawDue, this.ownerTimeZone, nowMs) ?? rawDue.trim())
      : undefined;
    let derivedStatus = input.status;
    if (input.action === "upsert" && !derivedStatus && input.snoozeUntil && normalizedDueAt) {
      derivedStatus = isCommitmentWakeupDue(normalizedDueAt, nowMs, localDateKey).due ? "open" : "snoozed";
    }
    const commitment =
      input.action === "status" && input.id && input.status
        ? this.ledger.updateCommitmentStatus(input.id, input.status, nowIso)
        : this.ledger.upsertCommitment(
            {
              ...(input.id ? { id: input.id } : {}),
              partition: input.partition ?? "personal_life",
              direction: input.direction ?? "i_owe",
              summary: input.summary ?? "跟进待办事项",
              counterpartyOrRef: input.counterpartyOrRef ?? "待办",
              ...(normalizedDueAt ? { dueAt: normalizedDueAt } : {}),
              ...(input.remindLeadDays !== undefined
                ? { remindLeadDays: input.remindLeadDays }
                : input.snoozeUntil
                  ? { remindLeadDays: 0 }
                  : {}),
              ...(derivedStatus ? { status: derivedStatus } : {}),
            },
            nowIso,
          );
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
          this.saveOpsCommitmentsMeta();
        }
        const upd: OpsCommitmentStatusUpdate = { id: commitment.id, status: "closed", updatedAt: commitment.updatedAt };
        this.pendingOpsCommitmentUpdates.set(commitment.id, upd);
        if (this.opts.opsBridge?.isConfigured() && this.opts.opsBridge.isStewardHub()) {
          void this.opts.opsBridge
            .stewardSync({ commitmentUpdates: [upd] })
            .then((r) => {
              if (r.ok) this.pendingOpsCommitmentUpdates.delete(commitment.id);
            })
            .catch(() => {});
        }
      }
    }
    this.opts.onWakeupScheduleChanged?.();
    return {
      ok: true,
      commitment,
      workbench: this.getWorkbench(callerDomain),
      ...(roadmapItemId ? { roadmapItemId } : {}),
      ...(nextAiHint ? { nextAiHint } : {}),
    };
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
    const nowIso = this.nowIsoFn();
    const dateKey = this.currentDateKey(nowIso);
    const { scan, fleetEvents } = this.scanAntigravity();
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
    const candidates = scanLedgerImbalances(this.ledger.snapshotForCaller("owner_private"), nowIso, {
      ...(input.calibrationDue ? { calibrationDue: true } : {}),
      fleetPulses: allFleet,
    });
    const gated = this.budgetGate.evaluateAndRecord(
      candidates,
      dateKey,
      Boolean(input.quietHoursActive ?? this.quietHoursActive),
      {
        nowIso,
        duoProtectedAnchors: this.getOwnerDuoAnchors(),
      },
    );
    this.lastCadenceScan = {
      atIso: nowIso,
      emitNow: gated.emitNow,
      foldToMorningDigest: gated.foldToMorningDigest,
      suppressedIds: gated.suppressedIds,
    };
    return {
      emitNow: gated.emitNow,
      holdForBoundary: gated.holdForBoundary ?? [],
      foldToMorningDigest: gated.foldToMorningDigest,
      suppressedIds: gated.suppressedIds,
      workbench: this.getWorkbench(input.callerDomain ?? "owner_private"),
    };
  }

  drainMorning(input: { nextDateKey?: string; callerDomain?: CallerAccessDomain } = {}): {
    emitNow: ProactiveCandidate[];
    supersededIds: string[];
    workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const targetDateKey = input.nextDateKey?.trim() || new Date(nowMs + 86_400_000).toISOString().slice(0, 10);
    const closedCommitIds = new Set(
      this.ledger
        .snapshotForCaller("owner_private")
        .commitments.filter((c) => c.status === "closed" || c.status === "superseded")
        .map((c) => c.id),
    );
    const { scan } = this.scanAntigravity();
    const supersededConvIds = new Set(scan.sessions.filter((s) => s.superseded).map((s) => s.conversationId));
    const drained = this.budgetGate.drainMorningDigest(targetDateKey, (c) => {
      const ref = c.targetRefId ?? "";
      return closedCommitIds.has(ref) || supersededConvIds.has(ref);
    });
    const boundedMorning = this.autonomousLoop.composeBoundedMorningDigest(drained.emitNow, nowIso);
    this.lastMorningDrain = {
      atIso: nowIso,
      dateKey: targetDateKey,
      emitNow: boundedMorning.emitNow,
      supersededIds: drained.supersededIds,
    };
    return {
      emitNow: boundedMorning.emitNow,
      supersededIds: drained.supersededIds,
      workbench: this.getWorkbench(input.callerDomain ?? "owner_private"),
    };
  }

  setProjectTier(input: {
    projectKey: string;
    tier: PrivacyTier;
    callerDomain?: CallerAccessDomain;
  }): { policy: ProjectPrivacyPolicy; workbench: StewardWorkbenchSnapshot } {
    const policy = this.privacy.setProjectTier(input.projectKey, input.tier, "user_override");
    return { policy, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  markSessionViewed(input: {
    conversationId: string;
    callerDomain?: CallerAccessDomain;
  }): { ok: true; watermarkMs: number; workbench: StewardWorkbenchSnapshot } {
    const watermarkMs = Date.now() + 60_000;
    this.viewedWatermarks[input.conversationId] = watermarkMs;
    writeJsonAtomic600(this.viewedPath, this.viewedWatermarks);
    return { ok: true, watermarkMs, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  upsertRepoBinding(input: UpsertRepoBindingInput, callerDomain: CallerAccessDomain = "owner_private"): { ok: true; binding: RepoBindingRecord; workbench: StewardWorkbenchSnapshot } {
    const binding = this.repoBindings.upsertBinding(input);
    return { ok: true, binding, workbench: this.getWorkbench(callerDomain) };
  }

  bindSelfRepo(opts: { repoRoot?: string; targetAppBundlePath?: string; pinnedConversationId?: string } = {}, callerDomain: CallerAccessDomain = "owner_private"): { ok: true; binding: RepoBindingRecord; workbench: StewardWorkbenchSnapshot } {
    const binding = this.repoBindings.bindSugentSelfRepo(opts);
    return { ok: true, binding, workbench: this.getWorkbench(callerDomain) };
  }

  removeRepoBinding(bindingId: string, callerDomain: CallerAccessDomain = "owner_private"): { ok: boolean; workbench: StewardWorkbenchSnapshot } {
    const ok = this.repoBindings.removeBinding(bindingId);
    return { ok, workbench: this.getWorkbench(callerDomain) };
  }

  async startVibeTask(input: {
    text: string;
    bindingQuery?: string;
    channel?: VibeIngressChannel;
    peerId?: string;
    filePaths?: string[];
    attachments?: InboundAttachmentInput[];
    pullArchiveQuery?: string;
    allowUnlistedPaths?: boolean;
    useWorktree?: boolean;
    callerDomain?: CallerAccessDomain;
  }): Promise<{ ok: boolean; message: string; needsBindingClarification?: boolean; requiresPathApproval?: boolean; blockedPaths?: string[]; pipeline?: VibePipelineRecord; workbench: StewardWorkbenchSnapshot }> {
    const mappedPaths: InboundAttachmentInput[] = (input.filePaths ?? []).map((p) => ({ sourcePath: p, name: path.basename(p), originTrust: "owner_direct" }));
    const res = await this.vibePipeline.startTask({
      ...input,
      attachments: [...(input.attachments ?? []), ...mappedPaths],
    });
    return { ...res, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  private recordVibeSimOutcome(pipeline: VibePipelineRecord): void {
    const passed = pipeline.stage !== "failed" && pipeline.lastVerification?.passed !== false;
    if (passed) return;
    const nowIso = this.nowIsoFn();
    const modelId = this.resolveLiveRoleEndpoint("executor")?.model || "unknown";
    const failedCheck = pipeline.lastVerification?.checks.find((c) => !c.passed)?.name;
    this.simStore.recordAttempt(
      { problemId: `vibe:${pipeline.repoAlias || pipeline.projectKey}`, title: `Vibe 门禁失败: ${pipeline.repoAlias || pipeline.projectKey}` },
      {
        attemptId: `sim-vibe-${pipeline.pipelineId}-${Date.now().toString(36)}`,
        roundId: pipeline.currentRoundId,
        atIso: nowIso,
        artifactKind: "skill_md",
        artifactPathOrId: pipeline.pipelineId,
        portabilityClass: "threshold_tunable",
        rationale: `Vibe verification failed (${pipeline.stage})`,
        hypothesis: "Fix verification gate failure in repository pipeline",
        accepted: false,
        revalidationStatus: "verified",
        outcomeDelta: { predictedOutcomes: ["verify_pass"], fixed: [], missed: [failedCheck || pipeline.stage], ownerRejectedCount: 0, regressionDetected: true },
        provenance: { modelRole: "executor", resolvedModelId: modelId },
      },
    );
  }

  async decideVibeTask(input: {
    pipelineId?: string;
    rawReplyText?: string;
    action?: "approve" | "revise" | "cancel" | "verify_now" | "relaunch_now";
    feedback?: string;
    dryRunRelaunch?: boolean;
    callerDomain?: CallerAccessDomain;
  }): Promise<{ ok: boolean; message: string; pipeline?: VibePipelineRecord; workbench: StewardWorkbenchSnapshot }> {
    const res = await this.vibePipeline.decide(input);
    if (input.action === "verify_now" && res.pipeline) {
      this.adaptiveRouter.recordVibeGateFeedback(res.pipeline.stage !== "failed" && res.pipeline.lastVerification?.passed !== false);
      this.recordVibeSimOutcome(res.pipeline);
      if (res.pipeline.stage === "completed" || res.pipeline.stage === "awaiting_restart_approval" || res.pipeline.stage === "failed") {
        this.ingestDomainWorkNode({
          id: `vibe:pipe:${res.pipeline.pipelineId}`,
          projectKey: res.pipeline.repoAlias || res.pipeline.projectKey,
          kind: res.pipeline.stage === "failed" ? "tombstone" : "decision",
          stratum: res.pipeline.stage === "failed" ? "crystallized_wisdom" : "verified_fact",
          name: `Vibe ${res.pipeline.repoAlias} (${res.pipeline.stage})`,
          summary: res.pipeline.requirementText.slice(0, 140),
          tags: ["vibe_coding", res.pipeline.stage],
        });
      }
    }
    return { ...res, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  async advanceVibePipeline(input: {
    pipelineId?: string;
    conversationId?: string;
    extraArtifactPaths?: string[];
    changedFilesOverride?: string[];
    callerDomain?: CallerAccessDomain;
  }): Promise<{ ok: boolean; pipeline?: VibePipelineRecord; workbench: StewardWorkbenchSnapshot }> {
    const target = input.pipelineId
      ? this.vibePipeline.getPipeline(input.pipelineId)
      : this.vibePipeline.listPipelines().find((p) => p.conversationId === input.conversationId);
    if (!target) return { ok: false, workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
    let updated: VibePipelineRecord | undefined;
    if (target.stage === "planning") {
      const comp = target.conversationId ? await this.comprehendSession({ conversationId: target.conversationId, projectKey: target.projectKey, title: target.repoAlias }) : undefined;
      updated = await this.vibePipeline.onHarnessIdle(target.pipelineId, comp);
    } else if (target.stage === "developing") {
      updated = await this.vibePipeline.runVerificationAndPackage(target.pipelineId, { extraArtifactPaths: input.extraArtifactPaths, changedFilesOverride: input.changedFilesOverride });
      if (updated && (updated.stage === "completed" || updated.stage === "awaiting_restart_approval" || updated.stage === "failed" || updated.lastVerification)) {
        this.adaptiveRouter.recordVibeGateFeedback(updated.stage !== "failed" && updated.lastVerification?.passed !== false);
        this.recordVibeSimOutcome(updated);
        this.ingestDomainWorkNode({
          id: `vibe:pipe:${updated.pipelineId}`,
          projectKey: updated.repoAlias || updated.projectKey,
          kind: updated.stage === "failed" ? "tombstone" : "decision",
          stratum: updated.stage === "failed" ? "crystallized_wisdom" : "verified_fact",
          name: `Vibe ${updated.repoAlias} (${updated.stage})`,
          summary: updated.requirementText.slice(0, 140),
          tags: ["vibe_coding", updated.stage],
        });
      }
    } else {
      updated = target;
    }
    return { ok: Boolean(updated), ...(updated ? { pipeline: updated } : {}), workbench: this.getWorkbench(input.callerDomain ?? "owner_private") };
  }

  resolveVibeArtifact(pipelineId: string, fileName: string): string | undefined {
    return this.vibePipeline.resolveSafeArtifactPath(pipelineId, fileName);
  }

  async markBootHealthy(pid: number, version: string): Promise<PostBootNotice | undefined> {
    const nowMs = Date.now();
    writeBootHealthyStamp(this.opts.dataDir, { pid, version, startedAtMs: nowMs, startedAtIso: new Date(nowMs).toISOString() });
    const notice = this.relauncher.reconcilePostBootTransaction(this.nowIsoFn());
    if (notice) {
      this.lastBootNotice = notice;
      await this.vibePipeline.reconcileBootOutcome(notice);
    }
    return notice;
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
        byPath.set(p, {
          projectKey: s.projectKey,
          displayName: s.projectDisplayName || path.basename(p),
          rootPath: p,
          sourceKind: "project_workspace",
        });
      }
    }
    for (const b of this.repoBindings.listBindings()) {
      const p = path.resolve(b.repoRoot);
      if (!byPath.has(p) && fs.existsSync(p)) {
        byPath.set(p, {
          projectKey: b.projectKey,
          displayName: b.alias,
          rootPath: p,
          sourceKind: "bound_repo",
        });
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

  evaluateFlowCadence(input: {
    flow: OwnerFlowContext;
    quietHoursActive?: boolean;
    calibrationDue?: boolean;
    callerDomain?: CallerAccessDomain;
  }): {
    emitNow: ProactiveCandidate[];
    holdForBoundary: ProactiveCandidate[];
    foldToMorningDigest: ProactiveCandidate[];
    suppressedIds: string[];
    workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.nowIsoFn();
    const dateKey = this.currentDateKey(nowIso);
    const { scan, fleetEvents } = this.scanAntigravity();
    const candidates = scanLedgerImbalances(this.ledger.snapshotForCaller("owner_private"), nowIso, {
      ...(input.calibrationDue ? { calibrationDue: true } : {}),
      fleetPulses: [...scan.cadenceEvents, ...fleetEvents],
    });
    const duoProtectedAnchors = input.flow.duoProtectedAnchors ?? this.getOwnerDuoAnchors();
    const res = this.budgetGate.evaluateFlowAndRecord(
      candidates,
      dateKey,
      Boolean(input.quietHoursActive ?? this.quietHoursActive),
      {
        ...input.flow,
        duoProtectedAnchors,
      },
      nowIso,
    );
    return {
      emitNow: res.emitNow,
      holdForBoundary: res.holdForBoundary,
      foldToMorningDigest: res.foldToMorningDigest,
      suppressedIds: res.suppressedIds,
      workbench: this.getWorkbench(input.callerDomain ?? "owner_private"),
    };
  }

  drainFlowBoundary(input: { callerDomain?: CallerAccessDomain } = {}): {
    emitNow: ProactiveCandidate[];
    supersededIds: string[];
    workbench: StewardWorkbenchSnapshot;
  } {
    const nowIso = this.nowIsoFn();
    const dateKey = this.currentDateKey(nowIso);
    const closedCommitIds = new Set(
      this.ledger
        .snapshotForCaller("owner_private")
        .commitments.filter((c) => c.status === "closed" || c.status === "superseded")
        .map((c) => c.id),
    );
    const { scan } = this.scanAntigravity();
    const supersededConvIds = new Set(scan.sessions.filter((s) => s.superseded).map((s) => s.conversationId));
    const drained = this.budgetGate.drainBoundaryQueueForDate(dateKey, (c) => {
      const ref = c.targetRefId ?? "";
      return closedCommitIds.has(ref) || supersededConvIds.has(ref);
    });
    return {
      emitNow: drained.emitNow,
      supersededIds: drained.supersededIds,
      workbench: this.getWorkbench(input.callerDomain ?? "owner_private"),
    };
  }

  runGardener(
    partial: Partial<Omit<GardenerCycleInput, "nowIso" | "ledger" | "recentRounds">> & {
      forceWeeklyCalibration?: boolean;
    } = {},
  ): GardenerCycleOutput {
    const nowIso = this.nowIsoFn();
    const prevState = this.gardenerStore.load();
    const lastCalibMs = prevState.lastWeeklyCalibrationAtIso
      ? Date.parse(prevState.lastWeeklyCalibrationAtIso)
      : NaN;
    const nowMs = Date.parse(nowIso);
    const weeklyCalibrationDue =
      partial.forceWeeklyCalibration === true ||
      !Number.isFinite(lastCalibMs) ||
      (Number.isFinite(nowMs) && nowMs - lastCalibMs >= 7 * 86_400_000);

    const ledgerSnap = this.ledger.snapshotForCaller("owner_private");
    const recentRounds = this.causalLedger.listRounds();
    const unapprovedWorkflows = this.opts.knowledgeGraph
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
      activeEdges: partial.activeEdges ?? this.opts.knowledgeGraph.activeEdges(),
      ruleStats: partial.ruleStats,
      recentMessagesByPeer: partial.recentMessagesByPeer,
      prevSurpriseMomentum: partial.prevSurpriseMomentum ?? prevState.surpriseMomentum,
      currentSurprise: partial.currentSurprise,
      maxStewardTokenBudget: partial.maxStewardTokenBudget ?? 1024,
      windowDays: partial.windowDays,
    });
    const effects = applyGardenerEffects(out, {
      knowledgeGraph: this.opts.knowledgeGraph,
      ledger: this.ledger,
      atlas: this.atlas,
      mindLoop: this.mindLoop,
      weeklyCalibrationDue,
      onDemoteRule: this.opts.demoteProactiveRule,
      nowIso,
    });
    const sleep = effects.sleepConsolidation;
    const nextLastWeeklyCalibrationAtIso = weeklyCalibrationDue
      ? nowIso
      : prevState.lastWeeklyCalibrationAtIso;
    this.gardenerStore.save({
      version: 1,
      updatedAtIso: nowIso,
      lastRunAtIso: nowIso,
      ...(nextLastWeeklyCalibrationAtIso
        ? { lastWeeklyCalibrationAtIso: nextLastWeeklyCalibrationAtIso }
        : {}),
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
    const prevState = this.gardenerStore.load();
    const out = this.runGardener(partial);
    const savedState = this.gardenerStore.load();
    const lastSleep = savedState.lastSleepConsolidation;
    if (!lastSleep?.triggered) {
      return out;
    }
    const nowIso = savedState.updatedAtIso;
    const lastCalibMs = prevState.lastWeeklyCalibrationAtIso
      ? Date.parse(prevState.lastWeeklyCalibrationAtIso)
      : NaN;
    const nowMs = Date.parse(nowIso);
    const weeklyCalibrationDue =
      partial.forceWeeklyCalibration === true ||
      !Number.isFinite(lastCalibMs) ||
      (Number.isFinite(nowMs) && nowMs - lastCalibMs >= 7 * 86_400_000);
    const stewardCompleteFn = this.buildRoleCompleteFn("steward");
    const asyncSleep = await runAtlasSleepConsolidationAsync({
      atlas: this.atlas,
      mindLoop: this.mindLoop,
      nowIso,
      surpriseMomentum: out.driftReport.surpriseMomentum,
      weeklyCalibrationDue,
      force: lastSleep.triggerReason === "forced" || weeklyCalibrationDue,
      stewardCompleteFn,
    });
    this.gardenerStore.setState({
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

  getHotUpdateStatus(): Record<string, unknown> {
    return this.opts.hotUpdatePort?.getStatus() ?? { supervised: false };
  }

  triggerHotReloadUi(file?: string): Record<string, unknown> {
    return this.opts.hotUpdatePort?.reloadUi(file) ?? { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
  }

  async triggerHotReloadCore(opts?: { reason?: string }): Promise<Record<string, unknown>> {
    if (!this.opts.hotUpdatePort) return { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
    return this.opts.hotUpdatePort.reloadCore(opts);
  }

  async stageHotBundle(bundleBase64: string, opts?: { allowUnsigned?: boolean }): Promise<Record<string, unknown>> {
    if (!this.opts.hotUpdatePort) return { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
    return this.opts.hotUpdatePort.stageBundle(bundleBase64, opts);
  }

  async rollbackHotSlot(): Promise<Record<string, unknown>> {
    if (!this.opts.hotUpdatePort) return { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
    return this.opts.hotUpdatePort.rollbackSlot();
  }

  async factoryResetHotSlot(): Promise<Record<string, unknown>> {
    if (!this.opts.hotUpdatePort) return { ok: false, error: "HOT_UPDATE_UNAVAILABLE" };
    return this.opts.hotUpdatePort.factoryReset();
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
    const skillsRootDir = path.join(this.opts.dataDir, "skills");
    return {
      ok: true,
      candidates: this.opts.knowledgeGraph.listSkillCandidates({ threshold }),
      skillsRootDir,
    };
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
        ? this.opts.knowledgeGraph.approveSkillCandidate(nodeId)
        : this.opts.knowledgeGraph.rejectSkillCandidate(nodeId);
    const skillsRootDir = path.join(this.opts.dataDir, "skills");
    const crystalOpts = {
      gated: true,
      maxActiveSkills: input.maxActiveSkills ?? 12,
      threshold: input.threshold ?? 3,
    };
    const crystallizedPaths = ok ? this.opts.knowledgeGraph.crystallizeSkillsToDir(skillsRootDir, crystalOpts) : [];
    if (ok) {
      for (const dshDir of resolveActiveDshSkillDirs(this.opts.dataDir, this.opts.listBotIds?.() ?? ["default"])) {
        if (path.resolve(dshDir) !== path.resolve(skillsRootDir)) {
          this.opts.knowledgeGraph.crystallizeSkillsToDir(dshDir, crystalOpts);
        }
      }
      if (input.decision === "reject") {
        const nowIso = this.nowIsoFn();
        const problemId = `skill:${nodeId}`;
        const prevRejected = this.simStore
          .listClusters()
          .find((c) => c.problemId === problemId)
          ?.attempts.filter((a) => !a.accepted).length ?? 0;
        const attemptId = `sim-skill-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
        this.simStore.recordAttempt(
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
            provenance: { modelRole: "steward", resolvedModelId: this.resolveLiveRoleEndpoint("steward")?.model || "deterministic" },
          },
        );
        const reg = this.simStore.evaluateRegression(attemptId, nowIso);
        if (reg?.shouldQuarantine) {
          const skillSlug = nodeId.replace(/^wf:/, "");
          quarantineSelfEvolutionArtifact(this.opts.dataDir, { kind: "skill", idOrName: skillSlug, reason: reg.reason, simAttemptId: attemptId, skillsRootDir, atIso: nowIso });
          try {
            this.ledger.addGuardrail({ partition: "work_project", kind: "tombstone", statement: reg.tombstoneStatement, evidenceSource: `sim:${attemptId}` }, nowIso);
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
      candidates: this.opts.knowledgeGraph.listSkillCandidates({ threshold: input.threshold ?? 3 }),
    };
  }

  private loadOpsCommitmentsMeta(): void {
    try {
      if (!fs.existsSync(this.opsCommitmentsMetaPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.opsCommitmentsMetaPath, "utf8")) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        this.opsCommitmentsMeta = parsed as typeof this.opsCommitmentsMeta;
      }
    } catch {
      this.opsCommitmentsMeta = {};
    }
  }

  private saveOpsCommitmentsMeta(): void {
    writeJsonAtomic600(this.opsCommitmentsMetaPath, this.opsCommitmentsMeta);
  }

  private localDateKeyFromIso(iso: string): string {
    const ms = Date.parse(iso);
    return ownerWallClock(Number.isFinite(ms) ? ms : Date.now(), this.ownerTimeZone).dateKey;
  }

  syncOpsHumanCommitments(items: readonly OpsHumanCommitmentSyncItem[], nowIso = this.nowIsoFn()): { synced: number; closed: number } {
    if (!Array.isArray(items) || items.length === 0) return { synced: 0, closed: 0 };
    const localDateKey = this.localDateKeyFromIso(nowIso);
    const existingById = new Map(
      this.ledger.snapshotForCaller("owner_private").commitments.map((c) => [c.id, c]),
    );
    let synced = 0;
    let closed = 0;
    let metaDirty = false;
    for (const item of items) {
      if (!item?.id || !item.title) continue;
      const existing = existingById.get(item.id);
      const prevMeta = this.opsCommitmentsMeta[item.id];
      const incomingMs = Date.parse(item.updatedAt || nowIso) || 0;
      const localMs = existing ? Date.parse(existing.updatedAt || prevMeta?.updatedAt || "") || 0 : 0;
      this.opsCommitmentsMeta[item.id] = {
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
          this.pendingOpsCommitmentUpdates.set(item.id, { id: item.id, status: "closed", updatedAt: existing.updatedAt });
        }
        continue;
      }
      if (item.stage === "done") {
        if (existing && existing.status !== "closed") {
          this.ledger.updateCommitmentStatus(item.id, "closed", item.updatedAt || nowIso);
          closed += 1;
        }
        continue;
      }
      const nowMs = Date.parse(nowIso) || Date.now();
      const rawSnooze = item.snoozeUntil
        ? (resolveFlexibleDueAtIso(item.snoozeUntil, this.ownerTimeZone, nowMs) ?? item.snoozeUntil)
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
        ? (resolveFlexibleDueAtIso(rawDue, this.ownerTimeZone, nowMs) ?? rawDue)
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
          this.ledger.upsertCommitment(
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
    if (metaDirty) this.saveOpsCommitmentsMeta();
    return { synced, closed };
  }

  unsnoozeDueCommitments(input: { nowIso?: string; localDateKey?: string } = {}): CommitmentItem[] {
    const nowIso = input.nowIso ?? this.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const targetDateKey = input.localDateKey?.trim() || this.localDateKeyFromIso(nowIso);
    const wakeups: CommitmentItem[] = [];
    for (const c of this.ledger.snapshotForCaller("owner_private").commitments) {
      if (c.status !== "snoozed" || !c.dueAt) continue;
      if (isCommitmentWakeupDue(c.dueAt, nowMs, targetDateKey).due) {
        wakeups.push(this.ledger.updateCommitmentStatus(c.id, "open", nowIso));
      }
    }
    return wakeups;
  }

  collectDueExactOpenCommitments(
    nowMs = Date.now(),
    alreadyNotified: ReadonlySet<string> = new Set(),
  ): { items: CommitmentItem[]; wakeupKeys: string[] } {
    const wall = ownerWallClock(nowMs, this.ownerTimeZone);
    const items: CommitmentItem[] = [];
    const wakeupKeys: string[] = [];
    for (const c of this.ledger.snapshotForCaller("owner_private").commitments) {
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

  nextCommitmentWakeupAtMs(nowMs = Date.now()): number | undefined {
    const wall = ownerWallClock(nowMs, this.ownerTimeZone);
    let earliest: number | undefined;
    for (const c of this.ledger.snapshotForCaller("owner_private").commitments) {
      if ((c.status !== "open" && c.status !== "snoozed") || !c.dueAt) continue;
      const check = isCommitmentWakeupDue(c.dueAt, nowMs, wall.dateKey);
      if (!check.exactTimestamp || typeof check.dueMs !== "number") continue;
      if (check.dueMs <= nowMs) return nowMs;
      if (earliest === undefined || check.dueMs < earliest) earliest = check.dueMs;
    }
    return earliest;
  }

  peekPendingOpsCommitmentUpdates(): OpsCommitmentStatusUpdate[] {
    return Array.from(this.pendingOpsCommitmentUpdates.values());
  }

  ackOpsCommitmentUpdates(ids: readonly string[]): void {
    for (const id of ids) this.pendingOpsCommitmentUpdates.delete(id);
  }

  drainPendingOpsCommitmentUpdates(): OpsCommitmentStatusUpdate[] {
    const out = this.peekPendingOpsCommitmentUpdates();
    this.pendingOpsCommitmentUpdates.clear();
    return out;
  }

  async completeCommitmentByRef(
    refText: string,
  ): Promise<{ ok: boolean; handled: boolean; reply?: string; commitment?: CommitmentItem }> {
    const q = String(refText ?? "").trim().replace(/^#/, "");
    if (!q) return { ok: false, handled: false };
    const qLower = q.toLowerCase();
    const openList = this.ledger
      .snapshotForCaller("owner_private")
      .commitments.filter((c) => c.status === "open" || c.status === "snoozed" || c.status === "waiting_review");
    let target =
      openList.find((c) => c.id.toLowerCase() === qLower || c.id.toLowerCase().endsWith(`:${qLower}`)) ??
      openList.find((c) => this.opsCommitmentsMeta[c.id]?.roadmapItemId?.toLowerCase() === qLower) ??
      openList.find((c) => c.counterpartyOrRef.toLowerCase().includes(`#${qLower}`));
    if (!target && q.length >= 2) {
      const subMatches = openList.filter((c) => c.summary.toLowerCase().includes(qLower));
      if (subMatches.length === 1) target = subMatches[0];
    }
    if (!target) return { ok: false, handled: false };

    const nowIso = this.nowIsoFn();
    const closed = this.ledger.updateCommitmentStatus(target.id, "closed", nowIso);
    const prevMeta = this.opsCommitmentsMeta[target.id];
    if (prevMeta) {
      this.opsCommitmentsMeta[target.id] = { ...prevMeta, updatedAt: closed.updatedAt, status: "closed" };
      this.saveOpsCommitmentsMeta();
    }
    const update: OpsCommitmentStatusUpdate = { id: target.id, status: "closed", updatedAt: closed.updatedAt };
    this.pendingOpsCommitmentUpdates.set(target.id, update);
    if (this.opts.opsBridge?.isConfigured() && this.opts.opsBridge.isStewardHub()) {
      const syncRes = await this.opts.opsBridge.stewardSync({ commitmentUpdates: [update] });
      if (syncRes.ok) this.pendingOpsCommitmentUpdates.delete(target.id);
    }
    const hints: string[] = [`✅ 已销账「${closed.summary}」`];
    if (prevMeta?.roadmapItemId) hints.push(`已安排回勾路线图 ${prevMeta.roadmapItemId}`);
    if (prevMeta?.nextAiHint) hints.push(`下一步 AI 提示：${prevMeta.nextAiHint}`);
    this.opts.onWakeupScheduleChanged?.();
    return { ok: true, handled: true, reply: hints.join("；") + "。", commitment: closed };
  }

  private readPulseState(): {
    lastMorningDateKey?: string;
    lastGardenerAtMs?: number;
    prevSurpriseMomentum?: number;
    notifiedExactWakeups?: string[];
  } {
    try {
      if (!fs.existsSync(this.pulseStatePath)) return {};
      const raw = JSON.parse(fs.readFileSync(this.pulseStatePath, "utf8")) as Record<string, unknown>;
      const notifiedExactWakeups = Array.isArray(raw.notifiedExactWakeups)
        ? raw.notifiedExactWakeups.filter((x): x is string => typeof x === "string" && x.length > 0).slice(-100)
        : undefined;
      return {
        ...(typeof raw.lastMorningDateKey === "string" ? { lastMorningDateKey: raw.lastMorningDateKey } : {}),
        ...(typeof raw.lastGardenerAtMs === "number" ? { lastGardenerAtMs: raw.lastGardenerAtMs } : {}),
        ...(typeof raw.prevSurpriseMomentum === "number" ? { prevSurpriseMomentum: raw.prevSurpriseMomentum } : {}),
        ...(notifiedExactWakeups && notifiedExactWakeups.length > 0 ? { notifiedExactWakeups } : {}),
      };
    } catch {
      return {};
    }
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
    const nowMs = input.nowMs ?? (Date.parse(this.nowIsoFn()) || Date.now());
    const nowDate = new Date(nowMs);
    const atIso = nowDate.toISOString();
    const wall = ownerWallClock(nowMs, this.ownerTimeZone);
    const dateKey = wall.dateKey;
    const localDateKey = wall.dateKey;
    const localHour = wall.hour;
    const state = this.readPulseState();
    const unsnoozedWakeups = this.unsnoozeDueCommitments({ nowIso: atIso, localDateKey });
    const wakeupIds = new Set(unsnoozedWakeups.map((w) => w.id));
    const exactCheck = this.collectDueExactOpenCommitments(nowMs, new Set(state.notifiedExactWakeups ?? []));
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
    const windowCheckIso = input.nowMs !== undefined ? atIso : this.nowIsoFn();
    const inDuoProtectedWindow = matchActiveDuoProtectedWindow(
      windowCheckIso,
      this.getOwnerDuoAnchors(),
    ).active;
    if (input.drainBoundary !== false && !this.quietHoursActive && !inDuoProtectedWindow) {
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
      gardener = this.runGardener({ prevSurpriseMomentum: state.prevSurpriseMomentum ?? 0 });
      state.lastGardenerAtMs = nowMs;
      state.prevSurpriseMomentum = gardener.driftReport.surpriseMomentum;
    }

    writeJsonAtomic600(this.pulseStatePath, state);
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

  private loadRemoteOpsSnapshot(): void {
    try {
      if (!fs.existsSync(this.remoteOpsSnapshotPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.remoteOpsSnapshotPath, "utf8")) as OpsStewardPendingSnapshot;
      if (parsed && Array.isArray(parsed.projects)) {
        this.remoteOpsSnapshot = parsed;
      }
    } catch {
      // ignore corrupted snapshot cache
    }
  }

  setRemoteOpsSnapshot(snapshot: OpsStewardPendingSnapshot | undefined): void {
    this.remoteOpsSnapshot = snapshot;
    if (snapshot) {
      try {
        writeJsonAtomic600(this.remoteOpsSnapshotPath, snapshot);
      } catch {
        // ignore best-effort persistence error
      }
    }
    this.stagedOpsInbox.clear();
    if (snapshot?.pendingInbox) {
      for (const item of snapshot.pendingInbox) {
        if (item?.id) this.stagedOpsInbox.set(item.id, item);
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
    const edgeSnap = this.edgeHub.toOpsStewardSnapshot();
    const hasEdge = edgeSnap.projects.length > 0 || this.edgeHub.listNodes().length > 0;
    if (!hasEdge && !this.remoteOpsSnapshot) return undefined;
    if (!this.remoteOpsSnapshot) {
      return {
        ...edgeSnap,
        pendingInbox: Array.from(this.stagedOpsInbox.values()),
      };
    }
    if (!hasEdge) return this.remoteOpsSnapshot;

    const laneRank: Record<string, number> = {
      blocked: 1,
      active_executing: 2,
      pending_review: 3,
      monitoring: 4,
      planned_ready: 5,
      idle_untracked: 6,
    };
    const stageRank: Record<string, number> = {
      focus: 1,
      autopilot: 2,
      incubating: 3,
      archived: 4,
    };

    const byKey = new Map<string, OpsStewardPendingSnapshot["projects"][number]>();
    const onlineNodes = new Set(this.edgeHub.listNodes().filter((n) => n.online).map((n) => n.nodeId));
    const cardTs = (it: OpsStewardProjectItem | undefined): number =>
      Date.parse(it?.statusCard?.updatedAt ?? it?.lastActiveAt ?? it?.updatedAtIso ?? "") || 0;
    for (const p of this.remoteOpsSnapshot.projects) {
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
      fetchedAtIso: edgeSnap.fetchedAtIso ?? this.remoteOpsSnapshot.fetchedAtIso,
      projects: mergedProjects,
      pendingInbox:
        this.remoteOpsSnapshot.pendingInbox.length > 0
          ? this.remoteOpsSnapshot.pendingInbox
          : Array.from(this.stagedOpsInbox.values()),
      ...(this.remoteOpsSnapshot.publicConciergeQueue
        ? { publicConciergeQueue: this.remoteOpsSnapshot.publicConciergeQueue }
        : {}),
      ...(this.remoteOpsSnapshot.weeklyFocus ? { weeklyFocus: this.remoteOpsSnapshot.weeklyFocus } : {}),
      ...(edgeSnap.stageGoals ?? this.remoteOpsSnapshot.stageGoals
        ? { stageGoals: edgeSnap.stageGoals ?? this.remoteOpsSnapshot.stageGoals }
        : {}),
    };
  }

  peekPendingConfirmedStatusProjects(): string[] {
    return Array.from(this.pendingConfirmedStatusProjects);
  }

  ackConfirmedStatusProjects(projectKeys: readonly string[]): void {
    for (const k of projectKeys) this.pendingConfirmedStatusProjects.delete(k);
  }

  private collectDispatchedConversationIds(): Set<string> {
    const out = new Set<string>(this.dispatchedConversationIds);
    for (const cmd of this.edgeHub.listCommands({ limit: 100 })) {
      if (cmd.conversationId) out.add(cmd.conversationId);
    }
    return out;
  }

  private processAmbientSessionsAndNotify(
    nodeId: string,
    projects: ReadonlyArray<OpsStewardProjectItem>,
    opts?: { atIso?: string; unviewedGraceMs?: number; ownerAwayFromDesk?: boolean },
  ) {
    const snap = this.ledger.snapshotForCaller("owner_private");
    const out = this.directorSynergy.processAmbientProjectSessions({
      nodeId,
      projects,
      guardrails: snap.guardrails,
      ownerAwayFromDesk: Boolean(opts?.ownerAwayFromDesk),
      dispatchedConversationIds: this.collectDispatchedConversationIds(),
      allowAutoProxy: false,
      nowIso: opts?.atIso ?? this.nowIsoFn(),
      ...(opts?.unviewedGraceMs !== undefined ? { unviewedGraceMs: opts.unviewedGraceMs } : {}),
    });
    if (out.ownerDecisionCards.length > 0) {
      this.decisionHub?.invalidateCache();
    }
    for (const item of out.silentlyAssimilated) {
      this.ingestDomainWorkNode({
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
      const isRemoteNode = /(?:remote|cloud)/i.test(nodeId) && this.dispatcher.hasRemoteLauncherAvailable();
      const command = this.edgeHub.enqueueCommand({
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
    const res = this.edgeHub.ingestNodePulse(input);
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
    const nowIso = input.atIso ?? this.nowIsoFn();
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

  recallChatHistory(input: RecallChatHistoryInput = {}): ChatHistoryRecallResult {
    return this.chatRecall.recallChatHistory(input);
  }

  private resolveProjectsForDispatch(input: { projectQuery?: string; projectQueries?: readonly string[]; title: string; prompt: string }) {
    const all = this.getMergedOpsFleetSnapshot()?.projects ?? [];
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

  private summarizeRecentEdgeCommands(limit = 15) {
    return this.edgeHub.listCommands({ limit }).map((c) => ({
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
    const nodes = this.edgeHub.listNodes();
    const localNodeOnline = nodes.length === 0 ? true : nodes.some((n) => n.online);
    const snap = this.ledger.snapshotForCaller("owner_private");
    const delegationPlan = planAntigravityDelegation({
      title: input.title,
      requestText: input.prompt,
      matchedProjects,
      activeGoals: snap.goals,
      guardrails: snap.guardrails,
      calibratedLessons: this.mindLoop.getCalibratedLessons(4),
      ...(input.explicitDelegationMode ? { explicitMode: input.explicitDelegationMode } : {}),
    });
    const preflight = inspectMultiRepoPreflight(matchedProjects, input.conversationId);
    const envDecision = decideExecutionEnvironment({
      requestText: `${input.title}\n${input.prompt}`,
      delegationMode: delegationPlan.mode,
      localNodeOnline,
      matchedProjects,
      openCommitments: snap.commitments,
      duoProtectedWindows: this.getOwnerDuoAnchors()
        .flatMap((a) => [a.title, a.detail, ...(a.protectedWindowKeywords ?? [])])
        .filter(Boolean),
      recentOwnerTurns: this.recentStewardTurns.filter((t) => t.role === "user").map((t) => t.content),
      nowIso: this.nowIsoFn(),
      ...(input.cloudUnmountedProjectKeys ? { cloudUnmountedProjectKeys: input.cloudUnmountedProjectKeys } : {}),
      ...(input.targetNodeId ? { targetNodeId: input.targetNodeId } : {}),
      ...(input.explicitTarget ? { explicitTarget: input.explicitTarget } : {}),
    });
    const remoteDirect =
      envDecision.target === "antigravity_remote_sandbox" && this.dispatcher.hasRemoteLauncherAvailable();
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
        command: { id: "deferred-hold", targetNodeId, action, title: input.title, status: "pending", createdAtIso: this.nowIsoFn() },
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
    const command = this.edgeHub.enqueueCommand({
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

  async refreshRemoteOpsSnapshot(): Promise<{
    ok: boolean;
    configured: boolean;
    snapshot?: OpsStewardPendingSnapshot;
    reason?: string;
  }> {
    const bridge = this.opts.opsBridge;
    if (!bridge || !bridge.isConfigured()) {
      const merged = this.getMergedOpsFleetSnapshot();
      if (merged) {
        return { ok: true, configured: true, snapshot: merged };
      }
      return { ok: false, configured: this.edgeHub.hasConfiguredTokens(), snapshot: undefined, reason: "OPS_BRIDGE_UNCONFIGURED" };
    }
    const res = await bridge.fetchFleetSnapshot();
    if (res.ok && res.snapshot) {
      this.setRemoteOpsSnapshot(res.snapshot);
      await this.thinkTank.flushStagedToOps().catch(() => undefined);
      return { ok: true, configured: true, snapshot: this.getMergedOpsFleetSnapshot() ?? res.snapshot };
    }
    const fallback = this.getMergedOpsFleetSnapshot();
    return { ok: Boolean(fallback), configured: true, snapshot: fallback, ...(res.reason ? { reason: res.reason } : {}) };
  }

  stageOpsInboxProposal(item: OpsInboxItem): void {
    if (!item?.id) return;
    this.stagedOpsInbox.set(item.id, item);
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
      input.requiresDashboardConfirm ||
        /(资金|转账|付款|打款|合同|签约|协议|对外发言|公开发布|群发)/.test(highRiskText),
    );
    const item: OpsInboxItem = {
      id,
      title: input.title,
      ...(input.summary ? { summary: input.summary } : {}),
      targetNodeId: input.targetNodeId || "local-mac",
      commandAction: input.commandAction || "sync_weekly_plan",
      ...(input.projectKey ? { projectKey: input.projectKey } : {}),
      requiresDashboardConfirm: highRisk,
      createdAtIso: this.nowIsoFn(),
    };
    this.stageOpsInboxProposal(item);
    if (this.remoteOpsSnapshot) {
      this.remoteOpsSnapshot = {
        ...this.remoteOpsSnapshot,
        pendingInbox: [item, ...this.remoteOpsSnapshot.pendingInbox],
        ...(input.weeklyFocus?.length ? { weeklyFocus: input.weeklyFocus } : {}),
      };
    }
    if (this.opts.opsBridge?.isConfigured() && this.opts.opsBridge.isStewardHub()) {
      const syncRes = await this.opts.opsBridge.stewardSync({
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
    const nowIso = this.nowIsoFn();
    const { scan } = this.scanAntigravity();
    const sortedSessions = [...scan.sessions].sort(
      (a, b) =>
        ((b.isRunning ? 1 : 0) - (a.isRunning ? 1 : 0)) ||
        ((b.effectiveLastModifiedMs ?? b.lastModifiedMs ?? 0) - (a.effectiveLastModifiedMs ?? a.lastModifiedMs ?? 0)),
    );
    return this.buildProjectViews(sortedSessions).map((p) => ({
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
    const candidates = Array.from(this.stagedOpsInbox.values());
    const trimmedId = String(approvalId ?? "").trim();
    let target: OpsInboxItem | undefined;

    if (trimmedId) {
      target = this.stagedOpsInbox.get(trimmedId) ?? candidates.find((c) => c.id === trimmedId);
      if (!target) {
        return {
          ok: false,
          handled: true,
          reply: `未找到待签批事项「${trimmedId}」，可能已完成或已过期。`,
        };
      }
    } else {
      if (candidates.length === 0) {
        return { ok: false, handled: false };
      }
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
      createdAtIso: this.nowIsoFn(),
    };

    this.edgeHub.enqueueCommand({
      targetNodeId: cmd.targetNodeId,
      action: "execute_approved_inbox",
      title: target.title,
      ...(target.summary ? { prompt: target.summary, summary: target.summary } : {}),
      ...(target.projectKey ? { projectKey: target.projectKey } : {}),
      createdAtIso: cmd.createdAtIso,
    });

    if (this.opts.opsBridge?.isConfigured() && this.opts.opsBridge.isStewardHub()) {
      const syncRes = await this.opts.opsBridge.stewardSync({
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

    this.stagedOpsInbox.delete(target.id);
    if (this.remoteOpsSnapshot) {
      this.remoteOpsSnapshot = {
        ...this.remoteOpsSnapshot,
        pendingInbox: this.remoteOpsSnapshot.pendingInbox.filter((i) => i.id !== target.id),
      };
    }

    return {
      ok: true,
      handled: true,
      reply: `已签批「${target.title}」（${target.id}），指令已写入队列并下发至节点 ${cmd.targetNodeId}。`,
    };
  }

  getColdStartStatus(): ColdStartReadinessReport {
    return probeColdStartReadiness({
      ledger: this.ledger,
      hasLiveLlm: this.hasLiveLlmEndpoint(),
    });
  }

  ingestColdStart(input: { folderPath?: string; forwardedText?: string; partition?: ContextPartition }) {
    return ingestColdStartDrop({
      ledger: this.ledger,
      suspendedStore: this.suspendedStore,
      ...(input.folderPath ? { folderPath: input.folderPath } : {}),
      ...(input.forwardedText ? { forwardedText: input.forwardedText } : {}),
      ...(input.partition ? { partition: input.partition } : {}),
      nowIso: this.nowIsoFn(),
    });
  }

  completeColdStartDemo(roundId: string, approved: boolean) {
    return completeColdStartApprovalDemo({
      suspendedStore: this.suspendedStore,
      ledger: this.ledger,
      roundId,
      approved,
      nowIso: this.nowIsoFn(),
    });
  }

  setPowerGuardMode(mode: PowerGuardMode, durationMs?: number): PowerGuardStatus {
    return this.powerGuard.enable(mode, durationMs !== undefined ? { durationMs } : undefined);
  }

  getPowerGuardStatus(): PowerGuardStatus {
    return this.powerGuard.getStatus();
  }

  buildOfflineDigest(dueSoonHours = 48): OfflineLedgerDigest {
    return buildOfflineLedgerDigest(this.ledger, { nowIso: this.nowIsoFn(), dueSoonHours });
  }

  briefForwardedWeixinChat(input: {
    rawForwardedText: string;
    ownerName?: string;
  }): ThreeSecondForwardedBriefingResult {
    return buildThreeSecondForwardedBriefing({
      workspaceDir: path.join(this.opts.dataDir, "sugent-stewardship", "weixin-briefings"),
      ledger: this.ledger,
      atlas: this.atlas,
      rawForwardedText: input.rawForwardedText,
      ...(input.ownerName ? { ownerName: input.ownerName } : {}),
    });
  }

  ingestForwardedWeixinChat(input: {
    rawForwardedText: string;
    ownerName?: string;
    autoRecordToLedger?: boolean;
  }): IngestForwardedBriefingResult {
    return ingestForwardedBriefingToLedger({
      workspaceDir: path.join(this.opts.dataDir, "sugent-stewardship", "weixin-briefings"),
      ledger: this.ledger,
      atlas: this.atlas,
      rawForwardedText: input.rawForwardedText,
      ...(input.ownerName ? { ownerName: input.ownerName } : {}),
      ...(input.autoRecordToLedger !== undefined ? { autoRecordToLedger: input.autoRecordToLedger } : {}),
      nowIso: this.nowIsoFn(),
    });
  }

  getPublicConciergeQueue(): OpsPublicConciergeItem[] {
    return [...(this.remoteOpsSnapshot?.publicConciergeQueue ?? [])];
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
    if (this.opts.opsBridge?.isConfigured() && this.opts.opsBridge.isStewardHub()) {
      const syncRes = await this.opts.opsBridge.stewardSync({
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
    if (this.remoteOpsSnapshot?.publicConciergeQueue) {
      this.remoteOpsSnapshot = {
        ...this.remoteOpsSnapshot,
        publicConciergeQueue: this.remoteOpsSnapshot.publicConciergeQueue.filter(
          (it) => it.sessionId !== sessionId && it.id !== sessionId,
        ),
      };
    }
    return {
      ok: true,
      synced: Boolean(this.opts.opsBridge?.isConfigured() && this.opts.opsBridge.isStewardHub()),
      sessionId,
      action: decision.action,
      message:
        decision.action === "approve_reply"
          ? `已将您的回复同步至官网数字分身访客会话（${sessionId}）。`
          : `已对官网访客会话（${sessionId}）执行 ${decision.action}。`,
    };
  }

  isWeChatEnvoyOwnerPeer(peerOrSenderId: string): boolean {
    return isWeChatEnvoyOwner(this.wechatEnvoyPoller.getConfig(), peerOrSenderId);
  }

  async notifyOwnerViaWeChatEnvoy(text: string): Promise<boolean> {
    if (!this.wechatEnvoyClient.isConfigured()) return false;
    const ownerWxid = this.wechatEnvoyPoller.getConfig().ownerWxids?.[0]?.trim();
    if (!ownerWxid) return false;
    const res = await this.wechatEnvoyClient.sendMessage({
      chatId: ownerWxid,
      text,
      isOwnerRecipient: true,
    });
    return res.ok;
  }

  private async notifyOwnerFromWeChatEnvoy(text: string, urgent: boolean): Promise<void> {
    if (await this.notifyOwnerViaWeChatEnvoy(text)) return;
    if (this.opts.notifyOwner) {
      await Promise.resolve(
        this.opts.notifyOwner(text, { urgency: urgent ? "high" : "normal", title: "微信外联实况" }),
      ).catch(() => {});
    }
  }

  private recallWeChatEnvoyPeerContext(peerId: string): {
    peerBrief: string;
    preferences: string[];
    taboos: string[];
    canaryTokens: string[];
  } {
    const rel = this.ledger
      .snapshotForCaller("owner_private")
      .relationships.find((r) => r.id === peerId || r.id === `rel:${peerId}` || r.name === peerId);
    const peerBrief = rel
      ? `${rel.name}${rel.roleTag ? `（${rel.roleTag}）` : ""}`
      : "暂无历史建档记录（首次来访联系人）";
    const canaryTokens = this.opts.conciergeBridge
      ? this.opts.conciergeBridge.collectOwnerPrivateCanaryTokens(peerId)
      : [];
    return {
      peerBrief,
      preferences: rel?.preferences ? [...rel.preferences] : [],
      taboos: rel?.taboos ? [...rel.taboos] : [],
      canaryTokens,
    };
  }

  async handleWeChatEnvoyInbound(ev: WeChatEnvoyActionableInboundEvent): Promise<void> {
    const msg = ev.message;
    const isOwnerDm = !msg.isGroup && (ev.isOwnerDm || this.isWeChatEnvoyOwnerPeer(msg.senderId || msg.chatId));
    if (isOwnerDm) {
      const simMatch = /^(?:演练\s*[:：]|\/sim\s+)([\s\S]+)$/i.exec(msg.text.trim());
      if (simMatch?.[1]) {
        const sim = await this.wechatEnvoyCoordinator.simulateExternalTurn(simMatch[1].trim());
        const preview = [
          `🧪【外联演练 · ${sim.tier}${sim.modelUsed ? ` · ${sim.modelUsed}` : ""}】`,
          sim.replied ? `我会这样回对方：${sim.replyText}` : "判定为礼貌收尾，静默不打扰对方。",
          sim.briefingText ? `---\n同步给你看的简报预览：\n${sim.briefingText}` : "",
        ]
          .filter(Boolean)
          .join("\n");
        await this.wechatEnvoyClient.sendMessage({ chatId: msg.chatId, text: preview, isOwnerRecipient: true });
        return;
      }
      let replyText: string | undefined;
      if (this.opts.onOwnerWeChatEnvoyMessage) {
        replyText = await this.opts.onOwnerWeChatEnvoyMessage({
          senderId: msg.senderId,
          senderName: msg.senderName,
          chatId: msg.chatId,
          text: msg.text,
        });
      }
      if (!replyText) {
        const out = await this.converse({ text: msg.text, callerDomain: "owner_private", channel: "weixin" });
        replyText = out.reply;
      }
      if (replyText?.trim()) {
        await this.wechatEnvoyClient.sendMessage({ chatId: msg.chatId, text: replyText.trim(), isOwnerRecipient: true });
      }
      return;
    }
    if (msg.isGroup && this.opts.conciergeBridge) {
      await this.opts.conciergeBridge.ingestWeChatEnvoyEvent(ev);
      return;
    }
    await this.wechatEnvoyCoordinator.handleExternalInbound({
      message: msg,
      sealedFilePath: ev.envelope.absoluteFilePath,
    });
  }

  getWeChatEnvoyOverview(): {
    configured: boolean;
    pollerRunning: boolean;
    config: Omit<ReturnType<WeChatEnvoyPoller["getConfig"]>, "apiToken"> & { hasToken: boolean };
    whitelistedGroups: string[];
    pendingGroupDigests: GroupScribeDigestCard[];
    publicConciergeQueue: OpsPublicConciergeItem[];
    recentThreads: EnvoyPeerSession[];
  } {
    const cfg = this.wechatEnvoyPoller.getConfig();
    const { apiToken, ...restCfg } = cfg;
    return {
      configured: this.wechatEnvoyClient.isConfigured(),
      pollerRunning: this.wechatEnvoyPoller.isRunning(),
      config: { ...restCfg, hasToken: Boolean(apiToken) },
      whitelistedGroups: this.groupScribe.getWhitelistedGroupIds(),
      pendingGroupDigests: this.groupScribe.listDigests({ status: "pending_approval" }),
      publicConciergeQueue: this.getPublicConciergeQueue(),
      recentThreads: this.wechatEnvoyCoordinator.listThreads(8),
    };
  }

  async pollWeChatEnvoyOnce(): Promise<WeChatEnvoyPollCycleResult> {
    return this.wechatEnvoyPoller.runCycleOnce();
  }

  updateWeChatEnvoyAllowlist(patch: {
    addGroupId?: string;
    removeGroupId?: string;
    addDmPeerId?: string;
    removeDmPeerId?: string;
    dmPolicy?: WeChatEnvoyDmPolicy;
    groupPolicy?: WeChatEnvoyGroupPolicy;
  }) {
    const cur = this.wechatEnvoyPoller.getConfig();
    const groups = new Set(cur.allowedGroupIds);
    const dms = new Set(cur.allowedDmPeerIds);
    if (patch.addGroupId?.trim()) {
      groups.add(patch.addGroupId.trim());
      this.groupScribe.addWhitelistedGroup(patch.addGroupId.trim());
    }
    if (patch.removeGroupId?.trim()) {
      groups.delete(patch.removeGroupId.trim());
      this.groupScribe.removeWhitelistedGroup(patch.removeGroupId.trim());
    }
    if (patch.addDmPeerId?.trim()) dms.add(patch.addDmPeerId.trim());
    if (patch.removeDmPeerId?.trim()) dms.delete(patch.removeDmPeerId.trim());
    this.wechatEnvoyPoller.updateConfig({
      allowedGroupIds: Array.from(groups),
      allowedDmPeerIds: Array.from(dms),
      ...(patch.dmPolicy ? { dmPolicy: patch.dmPolicy } : {}),
      ...(patch.groupPolicy ? { groupPolicy: patch.groupPolicy } : {}),
    });
    return this.getWeChatEnvoyOverview();
  }

  async distillGroupScribeDigest(input: {
    groupId: string;
    groupName?: string;
    projectKey?: string;
    ownerAliases?: string[];
  }): Promise<GroupScribeDigestCard> {
    return this.groupScribe.distillGroupDigest(input);
  }

  decideGroupScribeDigest(input: {
    digestId: string;
    decision: "approve" | "dismiss";
  }): {
    ok: boolean;
    decision: "approve" | "dismiss";
    digest: GroupScribeDigestCard;
    writtenCommitments?: number;
    writtenRelationships?: number;
    message: string;
  } {
    if (input.decision === "approve") {
      const res = this.groupScribe.approveDigest(input.digestId, this.ledger, this.nowIsoFn());
      return {
        ok: true,
        decision: "approve",
        digest: res.digest,
        writtenCommitments: res.writtenCommitments,
        writtenRelationships: res.writtenRelationships,
        message: res.idempotent
          ? `群纪要（${res.digest.digestId}）此前已入账，无需重复写入。`
          : `已批准群纪要「${res.digest.groupName}」（${res.digest.digestId}），写入待办 ${res.writtenCommitments} 项、更新人脉画像 ${res.writtenRelationships} 人。`,
      };
    }
    const dis = this.groupScribe.dismissDigest(input.digestId, this.nowIsoFn());
    return {
      ok: true,
      decision: "dismiss",
      digest: dis.digest,
      message: `已忽略群纪要「${dis.digest.groupName}」（${dis.digest.digestId}），未写入账本。`,
    };
  }

  async executeWeChatEnvoyToolAction(input: {
    action:
      | "status"
      | "poll_now"
      | "list_threads"
      | "steer_peer"
      | "distill_group"
      | "approve_digest"
      | "dismiss_digest"
      | "update_allowlist"
      | "reply_public_visitor";
    peerQuery?: string;
    directive?: string;
    immediateMessage?: string;
    groupId?: string;
    groupName?: string;
    projectKey?: string;
    digestId?: string;
    addGroupId?: string;
    removeGroupId?: string;
    addDmPeerId?: string;
    removeDmPeerId?: string;
    sessionId?: string;
    publicAction?: OpsPublicConciergeDecision["action"];
    ownerReply?: string;
  }): Promise<Record<string, unknown>> {
    if (input.action === "status") {
      const liveStatus = this.wechatEnvoyClient.isConfigured()
        ? await this.wechatEnvoyClient.getStatus()
        : { ok: false, skipped: true };
      return { ok: true, ...this.getWeChatEnvoyOverview(), sidecarStatus: liveStatus };
    }
    if (input.action === "poll_now") {
      return { ok: true, cycle: await this.pollWeChatEnvoyOnce(), ...this.getWeChatEnvoyOverview() };
    }
    if (input.action === "list_threads") {
      return { ok: true, threads: this.wechatEnvoyCoordinator.listThreads(15) };
    }
    if (input.action === "steer_peer") {
      return this.wechatEnvoyCoordinator.steerPeer({
        ...(input.peerQuery ? { peerQuery: input.peerQuery } : {}),
        ...(input.directive ? { directive: input.directive } : {}),
        ...(input.immediateMessage ? { immediateMessage: input.immediateMessage } : {}),
      });
    }
    if (input.action === "distill_group") {
      const gid = String(input.groupId ?? "").trim() || this.groupScribe.getWhitelistedGroupIds()[0] || "";
      if (!gid) return { ok: false, errorCode: "MISSING_GROUP_ID", message: "请指定白名单群聊 ID（如 xxx@chatroom）。" };
      const card = await this.distillGroupScribeDigest({
        groupId: gid,
        ...(input.groupName ? { groupName: input.groupName } : {}),
        ...(input.projectKey ? { projectKey: input.projectKey } : {}),
      });
      return { ok: true, digest: card };
    }
    if (input.action === "approve_digest" || input.action === "dismiss_digest") {
      const did =
        String(input.digestId ?? "").trim() ||
        this.groupScribe.listDigests({ status: "pending_approval" })[0]?.digestId ||
        "";
      if (!did) return { ok: false, errorCode: "NO_PENDING_DIGEST", message: "当前没有待审批的群纪要卡片。" };
      return this.decideGroupScribeDigest({
        digestId: did,
        decision: input.action === "approve_digest" ? "approve" : "dismiss",
      });
    }
    if (input.action === "update_allowlist") {
      return {
        ok: true,
        ...this.updateWeChatEnvoyAllowlist({
          ...(input.addGroupId ? { addGroupId: input.addGroupId } : {}),
          ...(input.removeGroupId ? { removeGroupId: input.removeGroupId } : {}),
          ...(input.addDmPeerId ? { addDmPeerId: input.addDmPeerId } : {}),
          ...(input.removeDmPeerId ? { removeDmPeerId: input.removeDmPeerId } : {}),
        }),
      };
    }
    if (input.action === "reply_public_visitor") {
      const sid =
        String(input.sessionId ?? "").trim() ||
        this.getPublicConciergeQueue()[0]?.sessionId ||
        "";
      if (!sid) return { ok: false, errorCode: "NO_PUBLIC_VISITOR", message: "当前没有待处理的官网访客咨询。" };
      return this.replyPublicConcierge({
        sessionId: sid,
        action: input.publicAction ?? "approve_reply",
        ...(input.ownerReply ? { ownerReply: input.ownerReply } : {}),
      });
    }
    return { ok: false, errorCode: `UNKNOWN_ENVOY_ACTION:${String(input.action)}` };
  }

  listBuiltinWeaponPackages(): WeaponPackageManifest[] {
    return listWeaponPackages();
  }

  runIndustrialFdePack(input: {
    batchId: string;
    records: IndustrialExceptionRecord[];
    coworkWorkspaceId?: string;
    proposerId?: string;
  }): IndustrialFdeDiagnosticResult {
    const out = runIndustrialFdeDiagnosticPack({
      workspaceDir: path.join(this.opts.dataDir, "sugent-weapons", "fde-batches"),
      batchId: input.batchId,
      records: input.records,
      ...(input.coworkWorkspaceId ? { coworkWorkspaceId: input.coworkWorkspaceId } : {}),
      ...(input.proposerId ? { proposerId: input.proposerId } : {}),
      nowIso: this.nowIsoFn(),
    });
    this.ingestDomainWorkNode({
      id: `fde:batch:${out.batchId}`,
      projectKey: "industrial-fde",
      kind: "decision",
      stratum: "verified_fact",
      name: `FDE 批次 ${out.batchId} (${out.severity})`,
      summary: `热点工位: ${out.summary.hotspotStations.join("、") || "无"}；总停机 ${out.summary.totalDowntimeMinutes} 分钟；SLA 超期 ${out.summary.slaBreachCount} 项`,
      tags: ["weapon_pack", "fde", out.severity],
    });
    return out;
  }

  runContractGuardPack(input: {
    inquiryId: string;
    counterparty: string;
    rawContractText: string;
    quotedUnitPrice?: number;
    requestedPaymentDays?: number;
  }): RedlineDiffCard {
    const card = runContractQuoteGuardPack({
      workspaceDir: path.join(this.opts.dataDir, "sugent-weapons", "contract-reviews"),
      inquiryId: input.inquiryId,
      counterparty: input.counterparty,
      rawContractText: input.rawContractText,
      ...(input.quotedUnitPrice !== undefined ? { quotedUnitPrice: input.quotedUnitPrice } : {}),
      ...(input.requestedPaymentDays !== undefined ? { requestedPaymentDays: input.requestedPaymentDays } : {}),
      ledger: this.ledger,
      nowIso: this.nowIsoFn(),
    });
    this.ingestDomainWorkNode({
      id: `contract:review:${card.inquiryId}`,
      projectKey: "contract-guard",
      kind: card.verdict === "block" ? "tombstone" : "decision",
      stratum: "crystallized_wisdom",
      name: `合同审校 ${card.counterparty} (${card.verdict})`,
      summary: `触发护栏: ${card.triggeredGuardrails.join("；") || "无"}${card.paymentTermBreach ? `；账期超限 ${card.paymentTermBreach.requestedDays}天` : ""}`,
      tags: ["weapon_pack", "contract_guard", card.verdict],
    });
    return card;
  }

  getWeaponSoakProof(targetSoakDays = 14): CommercialProofSummary {
    return this.weaponSoakLedger.exportCommercialProofSummary(targetSoakDays);
  }

  async handleAirTokenShortcut(text: string): Promise<{ handled: boolean; reply?: string }> {
    return this.airtokenOpsMethods.handleShortcut(text);
  }

  async executeAirTokenOpsToolAction(input: AirTokenOpsToolInput): Promise<Record<string, unknown>> {
    return this.airtokenOpsMethods.executeAction(input);
  }

  flagModelSwitchOnSim(role: ModelRole, prevModelId: string, nextModelId: string): SimEditAttempt[] {
    return this.simStore.flagOnModelSwitch(role, prevModelId, nextModelId, this.nowIsoFn());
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
      const removed = this.ledger.removeGuardrail(String(input.id ?? ""), this.nowIsoFn());
      this.decisionHub?.invalidateCache();
      return {
        ok: removed,
        removed,
        ...(!removed ? { errorCode: "GUARDRAIL_NOT_FOUND", message: "未找到要删除的价值红线/墓碑" } : {}),
        workbench: this.getWorkbench(callerDomain),
      };
    }
    try {
      const guardrail = this.ledger.addGuardrail(
        {
          ...(input.id ? { id: input.id } : {}),
          partition: input.partition ?? "work_project",
          kind: input.kind ?? "hard_redline",
          statement: String(input.statement ?? ""),
          ...(input.enforcement ? { enforcement: input.enforcement } : {}),
          ...(input.evidenceSource ? { evidenceSource: input.evidenceSource } : {}),
        },
        this.nowIsoFn(),
      );
      return { ok: true, guardrail, workbench: this.getWorkbench(callerDomain) };
    } catch (err) {
      const code = err instanceof StewardshipLedgerError ? err.code : "GUARDRAIL_ERROR";
      return { ok: false, errorCode: code, message: err instanceof Error ? err.message : String(err), workbench: this.getWorkbench(callerDomain) };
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
      const relationship = this.ledger.upsertRelationship(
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
        this.nowIsoFn(),
      );
      return { ok: true, relationship, workbench: this.getWorkbench(callerDomain) };
    } catch (err) {
      const code = err instanceof StewardshipLedgerError ? err.code : "RELATIONSHIP_ERROR";
      return { ok: false, errorCode: code, message: err instanceof Error ? err.message : String(err), workbench: this.getWorkbench(callerDomain) };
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
    const summary = this.atlas.getPlaneSummary();
    const query = String(input.q ?? "").trim();
    const includeSuperseded = Boolean(input.includeSuperseded);
    const planePrefixes = (input.planes ?? []).map((p) => p.trim()).filter(Boolean);
    const ownerPrincipals = new Set(["public", "sugent_self", "owner:M"]);
    const matchesPlane = (plane: string) =>
      planePrefixes.length === 0 || planePrefixes.some((pf) => plane === pf || plane.startsWith(`${pf}:`));
    const expandedPlanes = planePrefixes.length
      ? (this.atlas
          .allNodes({ includeSuperseded: true })
          .map((n) => n.plane)
          .filter((pl) => matchesPlane(pl)) as GraphPlaneId[])
      : undefined;
    const uniquePlanes = expandedPlanes?.length ? Array.from(new Set(expandedPlanes)) : undefined;
    const recall =
      query || uniquePlanes?.length
        ? this.atlas.recallStereoscopic(query, {
            ...(uniquePlanes?.length ? { planes: uniquePlanes } : {}),
            includeSuperseded,
            maxNodes: input.maxNodes ?? 20,
          })
        : undefined;
    let graph: { nodes: AtlasNode[]; edges: AtlasEdge[] } | undefined;
    if (input.includeGraph) {
      const nodes = this.atlas
        .allNodes({ includeSuperseded })
        .filter((n) => n.principalAcl.some((p) => ownerPrincipals.has(p)) && matchesPlane(n.plane))
        .slice(0, Math.max(1, input.maxNodes ?? 80));
      const ids = new Set(nodes.map((n) => n.id));
      const edges = (includeSuperseded ? this.atlas.allEdges() : this.atlas.activeEdges()).filter(
        (e) => (includeSuperseded || !e.supersededAt) && ids.has(e.from) && ids.has(e.to),
      );
      graph = { nodes, edges };
    }
    return { ok: true, summary, ...(recall ? { recall } : {}), ...(graph ? { graph } : {}) };
  }

  mutateAtlasNode(input: {
    action: "promote_stratum" | "supersede_node" | "tombstone_node";
    nodeId: string;
    reason?: string;
  }): { ok: boolean; errorCode?: string; node?: AtlasNode; summary: AtlasPlaneSummary } {
    const nodeId = String(input.nodeId ?? "").trim();
    const existing = this.atlas.getNode(nodeId);
    if (!nodeId || !existing) {
      return { ok: false, errorCode: "ATLAS_NODE_NOT_FOUND", summary: this.atlas.getPlaneSummary() };
    }
    const nowIso = this.nowIsoFn();
    if (input.action === "promote_stratum") {
      const node = this.atlas.promoteNodeStratum(nodeId, "crystallized_wisdom", { sourceTrust: "owner_confirmed", nowIso });
      return { ok: Boolean(node), ...(node ? { node } : {}), summary: this.atlas.getPlaneSummary() };
    }
    if (input.action === "supersede_node") {
      const ok = this.atlas.supersedeNode(nodeId, undefined, nowIso);
      this.opts.knowledgeGraph.archiveNode(nodeId, nowIso);
      return { ok, ...(this.atlas.getNode(nodeId) ? { node: this.atlas.getNode(nodeId) } : {}), summary: this.atlas.getPlaneSummary() };
    }
    this.atlas.supersedeNode(nodeId, undefined, nowIso);
    this.opts.knowledgeGraph.archiveNode(nodeId, nowIso);
    const reason = String(input.reason ?? "").trim();
    const stmt = reason ? `${existing.name}（${reason}）` : `已证伪旧认知「${existing.name}」`;
    try {
      this.ledger.addGuardrail(
        { partition: "work_project", kind: "tombstone", statement: stmt.slice(0, 180), evidenceSource: `atlas:${nodeId}` },
        nowIso,
      );
    } catch {
      /* ignore secret/duplicate guardrail */
    }
    return { ok: true, ...(this.atlas.getNode(nodeId) ? { node: this.atlas.getNode(nodeId) } : {}), summary: this.atlas.getPlaneSummary() };
  }

  traceAtlasProvenance(input: {
    nodeId: string;
    callerDomain?: CallerAccessDomain;
  }): EpisodeProvenanceResult & { ok: boolean } {
    const callerDomain: CallerAccessDomain = input.callerDomain ?? "owner_private";
    const isOwner = callerDomain === "owner_private";
    const callerPrincipals: PrincipalId[] = isOwner ? ["sugent_self", "owner:M"] : ["public"];
    const validChannels = new Set(["all", "weixin", "feishu", "web", "web_ui"]);
    const traced = this.atlas.traceEpisodeProvenance(String(input.nodeId ?? "").trim(), {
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
        const first = this.chatRecall.lookupEpisodeContext({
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
        const fallbackWindow = this.chatRecall.lookupEpisodeContext({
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

  async autoDistillGroupScribeTick(opts?: {
    minUnarchivedCount?: number;
    maxAgeMs?: number;
    nowMs?: number;
  }): Promise<GroupScribeDigestCard[]> {
    return this.groupScribe.autoDistillReadyGroups(opts);
  }

  getMindJournal(limit = 30): MindJournalSnapshot & { ok: true } {
    return { ok: true, ...this.mindLoop.getMindJournalSnapshot(limit) };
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
    const res = key ? this.mindLoop.reconcileOutcome({ idOrTopic: key, outcome: input.outcome, evidenceNote: input.evidenceNote, ownerEndorsed: input.ownerEndorsed }, this.nowIsoFn()) : null;
    return {
      ok: Boolean(res),
      ...(res ? { entry: res.entry, ...(res.tombstoneLesson ? { tombstoneLesson: res.tombstoneLesson } : {}) } : { errorCode: "JUDGMENT_NOT_FOUND" }),
      ...this.mindLoop.getMindJournalSnapshot(30),
    };
  }

  getOwnerDuoAnchors(spaceId?: string): OwnerDuoAnchor[] {
    const vault = this.duoCrystallizer.getVaultSnapshot(spaceId);
    return projectDuoConsensusToOwnerAnchors({ vault, nowIso: this.nowIsoFn() });
  }

  getOwnerDuoPanoramicView(spaceId?: string): DuoOwnerPanoramicView {
    return this.duoCrystallizer.getOwnerPanoramicView(spaceId);
  }

  syncDuoMembraneToAtlas(spaceId?: string): { anchors: OwnerDuoAnchor[]; heuristicsCount: number; ownerPanoramicNodes: number } {
    const nowIso = this.nowIsoFn();
    const vault = this.duoCrystallizer.getVaultSnapshot(spaceId);
    const anchors = projectDuoConsensusToOwnerAnchors({ vault, atlas: this.atlas, nowIso });
    const heuristics = distillRelationalHeuristicToSelfCore({ vault, atlas: this.atlas, nowIso });
    const pano = this.duoCrystallizer.getOwnerPanoramicView(spaceId);
    const ownerPanoramicNodes = projectDuoOwnerPanoramicToAtlas({
      spaceId: pano.spaceId,
      ...(pano.synastrySummary ? { synastrySummary: pano.synastrySummary } : {}),
      ownerReflections: pano.ownerReflections,
      ownerSidePocketNotes: pano.ownerSidePocketNotes,
      atlas: this.atlas,
      nowIso,
    });
    return { anchors, heuristicsCount: heuristics.length, ownerPanoramicNodes };
  }

  getDuoWeatherCapsule(spaceId?: string): PartnerWeatherCapsule {
    const runningSessionCount = (this.lastScanResult?.sessions ?? []).filter((s) => s.isRunning).length;
    return distillPartnerWeatherCapsule({
      spaceId,
      subject: "M",
      ledger: this.ledger.snapshotForCaller("owner_private"),
      runningSessionCount,
      quietHoursActive: this.quietHoursActive,
      recentDropCount: this.recentDrops.length,
      nowIso: this.nowIsoFn(),
    });
  }

  private collectConfidentialCanaryTokens(partnerLabels?: { M?: string; W?: string }): string[] {
    const snap = this.ledger.snapshotForCaller("owner_private");
    const relDefaults = this.domainPacks.getRelationalDefaults();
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
    for (const b of this.repoBindings.listBindings()) {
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
    const relDefaults = this.domainPacks.getRelationalDefaults();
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
      this.duoCrystallizer.recordBridgeEvent({
        route: "/amb/api/steward/duo/converse",
        ok: false,
        ...(spaceId ? { spaceId } : {}),
        reason: err instanceof Error ? err.message : "membrane_canary_leak",
      });
      throw err;
    }
    const anchors = this.getOwnerDuoAnchors(spaceId);
    const duoLessons = this.mindLoop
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
    const out = await this.duoCrystallizer.converseAsDuoSteward({ ...params, ...inj });
    this.syncDuoMembraneToAtlas(params.spaceId);
    return out;
  }

  async streamConverseDuoWithMembrane(
    params: Parameters<DuoStewardCrystallizer["streamConverseAsDuoSteward"]>[0],
  ) {
    const inj = this.buildDuoContextInjections(params.spaceId, params.partnerLabels);
    const out = await this.duoCrystallizer.streamConverseAsDuoSteward({ ...params, ...inj });
    this.syncDuoMembraneToAtlas(params.spaceId);
    return out;
  }

  private matchFleetProject(
    projects: readonly OpsStewardProjectItem[],
    projectQuery: string,
  ): OpsStewardProjectItem | undefined {
    const q = String(projectQuery ?? "").trim().toLowerCase();
    if (!q) return undefined;
    const aliases = this.domainPacks.resolveProjectAliases(q);
    return projects.find((pr) => {
      const short = pr.projectKey.split(/[/:]/).pop()?.toLowerCase() ?? "";
      const hay = `${pr.displayName ?? ""} ${short} ${pr.projectKey}`.toLowerCase();
      return aliases.some((a) => hay === a || short === a || hay.includes(a) || (short && a.includes(short)));
    });
  }

  private resolveLocalRepoRootForProject(proj: OpsStewardProjectItem | undefined, projectQuery: string): string | undefined {
    const slugs = new Set<string>();
    const rawSlug = proj?.projectKey.split(/[/:]/).pop();
    if (rawSlug) slugs.add(rawSlug);
    if (proj?.displayName) slugs.add(proj.displayName);
    if (projectQuery.trim()) slugs.add(projectQuery.trim());
    for (const seed of Array.from(slugs)) {
      for (const alias of this.domainPacks.resolveProjectAliases(seed)) {
        slugs.add(alias);
      }
    }
    for (const b of this.repoBindings.listBindings()) {
      const hay = `${b.alias} ${path.basename(b.repoRoot)}`.toLowerCase();
      if (Array.from(slugs).some((s) => hay.includes(s.toLowerCase())) && fs.existsSync(b.repoRoot)) {
        return b.repoRoot;
      }
    }
    const projectsRoot = path.join(this.homeDir, "Projects");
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
    if (!this.remoteOpsSnapshot && this.opts.opsBridge?.isConfigured()) {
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
    const nodes = this.edgeHub.listNodes();
    const onlineNode =
      nodes.find((n) => n.online && (proj?.nodeId === n.nodeId || proj?.nodes?.includes(n.nodeId))) ??
      nodes.find((n) => n.online);
    if (onlineNode) {
      const cmd = this.edgeHub.enqueueCommand({
        targetNodeId: onlineNode.nodeId,
        action: "read_repo_doc",
        title: `只读读取 ${proj?.displayName || projectQuery} · ${docPath}`,
        ...(proj?.projectKey ? { projectKey: proj.projectKey } : {}),
        ...(proj?.displayName ? { workspaceHint: proj.displayName } : { workspaceHint: projectQuery }),
        docPath,
      });
      const deadline = Date.now() + Math.max(1_000, Math.min(25_000, input.timeoutMs ?? 18_000));
      while (Date.now() < deadline) {
        const cur = this.edgeHub.getCommand(cmd.id);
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

  private resolveAvatarWorkspaceImage(botId: string, rawRelPath: string): { ok: true; buf: Buffer; absPath: string } | { ok: false; errorCode: string; error: string } {
    const cleanRel = rawRelPath.trim().replace(/^workspace(?:-base64)?:/i, "").replace(/^[/\\]+/, "");
    if (!cleanRel) return { ok: false, errorCode: "MISSING_IMAGE_PATH", error: "缺少工作区图片路径" };
    const wsRoot = path.resolve(this.opts.resolveBotWorkspace?.(botId) ?? path.join(this.opts.dataDir, "workspaces", botId || "default"));
    if (!fs.existsSync(wsRoot)) return { ok: false, errorCode: "WORKSPACE_NOT_FOUND", error: "工作区目录不存在" };
    const wsReal = fs.realpathSync(wsRoot);
    const candidate = path.resolve(wsReal, cleanRel);
    if (!candidate.startsWith(wsReal + path.sep) || !fs.existsSync(candidate)) {
      return { ok: false, errorCode: "INVALID_WORKSPACE_PATH", error: "图片路径不存在或越出工作区安全边界" };
    }
    const targetReal = fs.realpathSync(candidate);
    if (!targetReal.startsWith(wsReal + path.sep) || !fs.statSync(targetReal).isFile()) {
      return { ok: false, errorCode: "INVALID_WORKSPACE_PATH", error: "拒绝读取工作区外的符号链接或目录" };
    }
    const buf = fs.readFileSync(targetReal);
    if (!buf.length || buf.length > 20 * 1024 * 1024) {
      return { ok: false, errorCode: "INVALID_IMAGE_SIZE", error: "图片文件为空或超过 20MB 上限" };
    }
    return { ok: true, buf, absPath: targetReal };
  }

  private stageAvatarDeliverables(botId: string, state: AvatarStudioState): { workspacePortraitPath?: string; workspacePoseSheetPath?: string } {
    const wsRoot = this.opts.resolveBotWorkspace?.(botId) ?? path.join(this.opts.dataDir, "workspaces", botId || "default");
    if (!this.opts.resolveBotWorkspace && !fs.existsSync(wsRoot)) return {};
    const portraitSrc = this.avatarStudio.resolveAssetFile(state.activeId, "portrait");
    const posesSrc = this.avatarStudio.resolveAssetFile(state.activeId, "poses");
    if (!portraitSrc && !posesSrc) return {};
    const mediaDir = path.join(path.resolve(wsRoot), "media");
    fs.mkdirSync(mediaDir, { recursive: true });
    const out: { workspacePortraitPath?: string; workspacePoseSheetPath?: string } = {};
    if (portraitSrc) {
      const rel = `media/avatar-${state.activeId}-portrait.png`;
      fs.copyFileSync(portraitSrc, path.join(path.resolve(wsRoot), rel));
      out.workspacePortraitPath = rel;
    }
    if (posesSrc) {
      const rel = `media/avatar-${state.activeId}-poses.png`;
      fs.copyFileSync(posesSrc, path.join(path.resolve(wsRoot), rel));
      out.workspacePoseSheetPath = rel;
    }
    return out;
  }

  async executeAvatarStudioOp(params: {
    botId?: string;
    subAction?: string;
    args?: Record<string, unknown>;
  }): Promise<Record<string, unknown>> {
    const botId = String(params.botId ?? "default").trim() || "default";
    const args = params.args ?? {};
    const subAction = String(params.subAction ?? args.subAction ?? "list").trim().toLowerCase();
    const summarizePack = (p: AvatarStudioState["activePack"]) => ({
      id: p.id, name: p.name, kind: p.kind, schemaVersion: p.schemaVersion ?? "visor_v1", about: p.about,
      accentColor: p.accentColor, eyeStyle: p.eyeStyle, motionPersonality: p.motionPersonality,
    });
    if (subAction === "list") {
      const st = this.avatarStudio.listState();
      return {
        ok: true, action: "list", activeId: st.activeId, activePack: summarizePack(st.activePack),
        imageModelReady: st.imageModelReady, activeImageModel: st.activeImageModel, imageModelSource: st.imageModelSource,
        packs: st.packs.map(summarizePack),
      };
    }
    const pickStr = (...vals: unknown[]) => vals.find((v) => typeof v === "string" && v.trim()) as string | undefined;
    const rawName = pickStr(args.avatarName, args.name, args.title)?.trim();
    const rawPrompt = pickStr(args.prompt, args.customText, args.summary)?.trim() ?? "";
    const stylePatch = {
      ...(typeof args.accentColor === "string" ? { accentColor: args.accentColor } : {}),
      ...(typeof args.eyeStyle === "string" ? { eyeStyle: args.eyeStyle as AvatarEyeStyle } : {}),
      ...(typeof args.eyeColor === "string" ? { eyeColor: args.eyeColor } : {}),
      ...(typeof args.glowColor === "string" ? { glowColor: args.glowColor } : {}),
      ...(typeof args.auraHue === "number" ? { auraHue: args.auraHue } : {}),
      ...(typeof args.motionPersonality === "string" ? { motionPersonality: args.motionPersonality as AvatarMotionPersonality } : {}),
    };
    try {
      if (subAction === "generate") {
        if (!rawPrompt) return { ok: false, errorCode: "MISSING_PROMPT", error: "请提供形象风格描述 prompt" };
        const refPath = pickStr(args.docPath, args.workspaceFile, args.referencePath);
        const referenceImages: Buffer[] = [];
        if (refPath) {
          const ref = this.resolveAvatarWorkspaceImage(botId, refPath);
          if (!ref.ok) return ref;
          referenceImages.push(ref.buf);
        }
        const res = await this.avatarStudio.generateFromBlank({
          ...(rawName ? { name: rawName } : {}),
          prompt: rawPrompt,
          ...(typeof args.model === "string" ? { model: args.model } : {}),
          ...(referenceImages.length > 0 ? { referenceImages } : {}),
          ...stylePatch,
        });
        const files = this.stageAvatarDeliverables(botId, res.state);
        return { ok: true, action: "generate", activeId: res.state.activeId, pack: summarizePack(res.pack), wireProtocol: res.wireProtocol, warnings: res.warnings, ...files };
      }
      if (subAction === "import") {
        const wsPath = pickStr(args.docPath, args.workspaceFile, args.filePath);
        let dataBase64 = typeof args.dataBase64 === "string" ? args.dataBase64.trim() : "";
        if (wsPath) {
          const resolved = this.resolveAvatarWorkspaceImage(botId, wsPath);
          if (!resolved.ok) return resolved;
          dataBase64 = resolved.buf.toString("base64");
        }
        if (!dataBase64) return { ok: false, errorCode: "MISSING_IMAGE_DATA", error: "请提供工作区图片路径 docPath 或 dataBase64" };
        const rawLayout = pickStr(args.layout, args.targetKind);
        const layout = rawLayout === "grid_3x3" || rawLayout === "grid_3x2" || rawLayout === "single" ? (rawLayout as PoseSheetLayoutMode) : undefined;
        const res = await this.avatarStudio.importFromImageAsync({
          ...(rawName ? { name: rawName } : {}),
          dataBase64,
          ...(layout ? { layout } : {}),
          ...(rawPrompt ? { stylePrompt: rawPrompt } : {}),
          ...stylePatch,
        });
        const files = this.stageAvatarDeliverables(botId, res.state);
        return { ok: true, action: "import", activeId: res.state.activeId, pack: summarizePack(res.pack), warnings: res.warnings, ...files };
      }
      if (subAction === "activate") {
        const q = pickStr(args.avatarId, args.id, args.slug, args.targetKind, args.title, args.name)?.replace(/^custom:/, "").trim() ?? "";
        if (!q) return { ok: false, errorCode: "MISSING_AVATAR_ID", error: "请提供要切换的形象 ID 或名称" };
        const packs = this.avatarStudio.listPacks();
        const qLow = q.toLowerCase();
        const target = packs.find((p) => p.id === q) ?? packs.find((p) => p.name.toLowerCase() === qLow) ?? packs.find((p) => p.name.toLowerCase().includes(qLow) || p.id.toLowerCase().includes(qLow));
        if (!target) return { ok: false, errorCode: "AVATAR_NOT_FOUND", error: `未找到形象: ${q}` };
        const state = this.avatarStudio.setActivePack(target.id);
        const files = this.stageAvatarDeliverables(botId, state);
        return { ok: true, action: "activate", activeId: state.activeId, pack: summarizePack(state.activePack), ...files };
      }
      if (subAction === "customize") {
        const id = pickStr(args.avatarId, args.id, args.slug)?.replace(/^custom:/, "").trim() || this.avatarStudio.getActiveId();
        const res = this.avatarStudio.updatePackAppearance({ id, ...(rawName ? { name: rawName } : {}), ...stylePatch });
        return { ok: true, action: "customize", activeId: res.state.activeId, pack: summarizePack(res.pack) };
      }
      if (subAction === "delete") {
        const id = pickStr(args.avatarId, args.id, args.slug)?.replace(/^custom:/, "").trim() ?? "";
        if (!id) return { ok: false, errorCode: "MISSING_AVATAR_ID", error: "请提供要删除的自定义形象 ID" };
        const state = this.avatarStudio.deletePack(id);
        return { ok: true, action: "delete", activeId: state.activeId, packsCount: state.packs.length };
      }
      return { ok: false, errorCode: `UNKNOWN_AVATAR_SUBACTION:${subAction}` };
    } catch (e) {
      return { ok: false, errorCode: "AVATAR_STUDIO_ERROR", error: (e as Error).message };
    }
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
      const refreshed = await this.refreshRemoteOpsSnapshot().catch(() => ({ ok: false, configured: false, snapshot: undefined as undefined, reason: "REFRESH_FAILED" }));
      const fleet = refreshed.snapshot ?? this.getMergedOpsFleetSnapshot();
      const allProjects = fleet?.projects ?? [];
      const q = String(args.projectQuery ?? "").trim().toLowerCase();
      const aliases = q ? this.domainPacks.resolveProjectAliases(q) : [];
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
      const commitments = this.ledger.snapshotForCaller("owner_private").commitments.filter((c) => c.status === "open" || c.status === "snoozed");
      return {
        ok: true,
        opsConfigured: refreshed.configured,
        remoteLauncherReady: this.dispatcher.hasRemoteLauncherAvailable(),
        edgeNodes: this.edgeHub.listNodes(),
        recentCommands: this.summarizeRecentEdgeCommands(15),
        totalProjects: allProjects.length,
        matchedCount: list.length,
        gitSyncAlerts,
        projects: list,
        openCommitments: commitments,
        pendingInbox: fleet?.pendingInbox ?? [],
      };
    }
    if (op === "read_doc") {
      return this.readProjectGovernanceDoc({
        projectQuery: String(args.projectQuery ?? "").trim(),
        ...(typeof args.docPath === "string" && args.docPath.trim() ? { docPath: args.docPath.trim() } : {}),
        callerDomain: "owner_private",
      });
    }
    if (op === "panoramic_portrait") {
      await this.refreshRemoteOpsSnapshot().catch(() => undefined);
      const portrait = this.buildHolisticOwnerPortraitSnapshot();
      return {
        ok: true,
        portrait,
        duoBridge: this.duoCrystallizer.getBridgeDiagnostics(),
      };
    }
    if (op === "exploration_status") {
      return {
        ok: true,
        exploration: this.getP10ExplorationSummary(),
      };
    }
    if (op === "recall_memory") {
      const q = String(args.query ?? args.projectQuery ?? "").trim();
      const panoramicRecallText = this.recallOwnerPanoramicForDsh(q);
      return {
        ok: true,
        query: q,
        panoramicRecallText,
      };
    }
    if (op === "recall_chat_history") {
      const q = String(args.query ?? args.projectQuery ?? "").trim();
      const rawChannel = String(args.channel ?? "all").trim();
      const channel =
        rawChannel === "weixin" || rawChannel === "web" || rawChannel === "feishu" || rawChannel === "gemini_app"
          ? rawChannel
          : "all";
      const daysBack = typeof args.daysBack === "number" && Number.isFinite(args.daysBack) ? args.daysBack : undefined;
      const limit = typeof args.limit === "number" && Number.isFinite(args.limit) ? args.limit : 16;
      const recalled = this.recallChatHistory({
        ...(q ? { query: q } : {}),
        channel,
        ...(daysBack !== undefined ? { daysBack } : {}),
        limit,
        ownerOnly: true,
      });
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
      return this.executeDirectorSynergyOp("status", args);
    }
    if (op === "think_tank" && ["list_sparks", "weekly_brief"].includes(String(args.subAction ?? "weekly_brief"))) {
      return this.executeThinkTankOp(String(args.subAction ?? "weekly_brief"), args);
    }
    if (op === "avatar_studio" && String(args.subAction ?? "list").trim().toLowerCase() === "list") {
      return this.executeAvatarStudioOp({ botId: params.botId, subAction: "list", args });
    }
    if (op === "wechat_envoy" && ["status", "list_threads"].includes(String(args.subAction ?? "list_threads"))) {
      return this.executeWeChatEnvoyToolAction({
        action: (String(args.subAction ?? "list_threads") as "status" | "list_threads"),
      });
    }
    if (params.isObserveRule) {
      return { ok: false, errorCode: "OBSERVE_RULE_READ_ONLY", error: "只读观察规则禁止执行写操作" };
    }
    if (op === "wechat_envoy") {
      return this.executeWeChatEnvoyToolAction({
        action: String(args.subAction ?? "steer_peer") as Parameters<SugentStewardHostService["executeWeChatEnvoyToolAction"]>[0]["action"],
        ...(typeof args.peerQuery === "string" ? { peerQuery: args.peerQuery } : {}),
        ...(typeof args.directive === "string" ? { directive: args.directive } : {}),
        ...(typeof args.immediateMessage === "string" ? { immediateMessage: args.immediateMessage } : {}),
      });
    }
    if (op === "avatar_studio") {
      return this.executeAvatarStudioOp({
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
      const res = this.mutateCommitment({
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
      const snapshot = this.ledger.snapshotForCaller("owner_private");
      const items = snapshot.commitments
        .filter((c) => c.status === "open" || c.status === "snoozed")
        .slice(0, 30);
      return { ok: true, ownerTimeZone: this.ownerTimeZone, items };
    }
    if (op === "complete_todo") {
      const refText = String(args.todoQuery ?? args.projectQuery ?? "").trim();
      if (!refText) return { ok: false, errorCode: "MISSING_TODO_QUERY" };
      return this.completeCommitmentByRef(refText);
    }
    if (op === "dispatch_coding") {
      const title = String(args.title ?? "").trim();
      const prompt = String(args.prompt ?? "").trim();
      if (!title || !prompt) return { ok: false, errorCode: "MISSING_TITLE_OR_PROMPT" };
      const snap = this.ledger.snapshotForCaller("owner_private");
      const dissent = detectLoyalDissentSignal({
        userText: `${title}\n${prompt}`,
        activeGoals: snap.goals,
        openCommitments: snap.commitments,
        guardrails: snap.guardrails,
        duoAnchors: this.getOwnerDuoAnchors(),
        nowIso: this.nowIsoFn(),
      });
      if (dissent?.kind === "impulsive_overdrive" && dissent.requiresConsciousConfirm) {
        this.ledger.upsertResource(
          {
            partition: "work_project",
            kind: "personal_archive",
            title: `暂存备忘（劝阻暂缓执行）：${title.slice(0, 80)}`,
            metadata: { source: "earnest_pushback_hold" },
          },
          this.nowIsoFn(),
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
      return this.dispatchDirectorCoding({
        title,
        prompt,
        ...(projList.length > 0 ? { projectQuery: projList[0], projectQueries: projList } : {}),
        ...(typeof args.targetNodeId === "string" && args.targetNodeId.trim() ? { targetNodeId: args.targetNodeId.trim() } : {}),
        ...(explicitTarget ? { explicitTarget } : {}),
        ...(typeof args.remoteProject === "string" && args.remoteProject.trim() ? { remoteProject: args.remoteProject.trim() } : {}),
      });
    }
    if (op === "director_synergy") {
      return this.executeDirectorSynergyOp(String(args.subAction ?? "status"), args);
    }
    if (op === "think_tank") {
      return this.executeThinkTankOp(String(args.subAction ?? "weekly_brief"), args);
    }
    if (op === "decision_hub") {
      if (!this.decisionHub) return { ok: false, errorCode: "DECISION_HUB_UNAVAILABLE" };
      const subAction = String(args.subAction ?? "list").trim();
      if (subAction === "list") {
        const snap = this.decisionHub.listDecisions();
        return { ok: true, items: snap.items, receipts: snap.receipts.slice(0, 10) };
      }
      if (subAction === "inspect") {
        const decisionId = String(args.decisionId ?? "").trim();
        const snap = this.decisionHub.listDecisions();
        const item = snap.items.find((x) => x.id === decisionId);
        return item ? { ok: true, item } : { ok: false, errorCode: "DECISION_NOT_FOUND" };
      }
      if (subAction === "act") {
        const decisionId = String(args.decisionId ?? "").trim();
        const actionId = String(args.decisionAction ?? "").trim();
        if (!decisionId || !actionId) {
          return { ok: false, errorCode: "MISSING_DECISION_OR_ACTION" };
        }
        return this.decisionHub.act(decisionId, {
          actionId,
          ...(typeof args.customText === "string" && args.customText.trim() ? { text: args.customText.trim() } : {}),
          by: "steward_fleet",
        });
      }
      return { ok: false, errorCode: `UNKNOWN_DECISION_SUBACTION:${subAction}` };
    }
    return { ok: false, errorCode: `UNKNOWN_OP:${op}` };
  }

  private readonly remoteStepSeqByConv = new Map<string, number>();
  private readonly cloudFallbackOriginIds = new Set<string>();

  /**
   * 免打扰时段或即时推送失败时，将重要通知压入 `ProactiveCadence` 晨报队列持久化落盘（绝不静默丢弃），
   * 待次日早报或醒来脉冲时自动汇总推送。
   */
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
    const nowIso = this.nowIsoFn();
    const dateKey = this.currentDateKey(nowIso);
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
    const res = this.budgetGate.evaluateAndRecord([candidate], dateKey, true, { nowIso });
    return { queued: res.foldToMorningDigest.length > 0 };
  }

  /**
   * 统一处理边缘触手指令回执：
   * 1. 写入 `edgeHub.ackCommand`；
   * 2. 若本机 `local_antigravity` 新会话因 `agentapi` / 环境不可用失败，且云端已挂载 `agy` 发射器、目标仓无未推送本地脏改动，
   *    则自动切走 `antigravity_remote_sandbox` 云端沙盒接力重派（单次防环）；
   * 3. 若当前处于免打扰时段，将最终通知落入 `morningDigestQueue` 持久化，确保次日不漏报。
   */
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
    const ack = this.edgeHub.ackCommand(commandId, input);
    if (!ack.ok || ack.idempotent || !ack.command) {
      return { ...ack, deferredToMorning: false, shouldPushNow: false };
    }
    if (input.conversationId) this.dispatchedConversationIds.add(input.conversationId);
    if (ack.command.conversationId) this.dispatchedConversationIds.add(ack.command.conversationId);

    const cmd = ack.command;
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
      if (!this.dispatcher.hasRemoteLauncherAvailable()) {
        fallbackSkippedReason = "REMOTE_LAUNCHER_UNAVAILABLE";
      } else {
        const fleet = this.getMergedOpsFleetSnapshot();
        const projects = fleet?.projects ?? [];
        const matchedProj =
          (cmd.projectKey ? this.matchFleetProject(projects, cmd.projectKey) : undefined) ??
          (cmd.workspaceHint ? this.matchFleetProject(projects, cmd.workspaceHint) : undefined);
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
          const fallbackCmd = this.edgeHub.enqueueCommand({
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
      if (this.quietHoursActive) {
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
      this.edgeHub.ackCommand(params.cmdId, {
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
        if (this.quietHoursActive) {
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
            void this.opts.notifyOwner?.(card, { urgency: "high", title: "云端研发需拍板" });
          }
        }
      }
    };

    const remoteLaunch =
      params.mode === "resume" && params.conversationId
        ? await this.dispatcher.resumeSession({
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
        : await this.dispatcher.startNewSession({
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
      this.edgeHub.ackCommand(params.cmdId, {
        nodeId: "cloud-hub",
        status: "failed",
        summary: remoteLaunch.message ?? remoteLaunch.errorCode ?? "remote_launch_failed",
      });
      return remoteLaunch;
    }
    if (remoteLaunch.launchedAsync) {
      const convId = remoteLaunch.conversationId ?? params.conversationId;
      if (convId) this.dispatchedConversationIds.add(convId);
      this.edgeHub.ackCommand(params.cmdId, {
        nodeId: "cloud-hub",
        status: "accepted",
        summary: "已从云端中枢直连拉起 Antigravity Remote 沙盒，后台流式执行中",
        ...(convId ? { conversationId: convId } : {}),
      });
    } else if (remoteLaunch.conversationId) {
      this.dispatchedConversationIds.add(remoteLaunch.conversationId);
    }
    return remoteLaunch;
  }

  async executeThinkTankOp(subAction: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const act = String(subAction || "weekly_brief").trim();
    if (act === "list_sparks" || act === "weekly_brief") {
      const limit = typeof args.limit === "number" ? args.limit : 6;
      return this.thinkTank.listPoolAndWeeklyBrief(limit);
    }
    if (act === "capture_spark") {
      const targetKind = String(args.targetKind ?? "insight_essay") as OpsTopicSparkTargetKind;
      const sourceKind = String(args.sourceKind ?? "sugent_chat") as OpsTopicSparkSourceKind;
      return this.thinkTank.captureSpark({
        title: String(args.title ?? "").trim(),
        ...(typeof args.counterIntuitiveHook === "string" ? { counterIntuitiveHook: args.counterIntuitiveHook } : {}),
        ...(typeof args.evidenceAnchor === "string" ? { evidenceAnchor: args.evidenceAnchor } : {}),
        ...(typeof args.ownerTake === "string" ? { ownerTake: args.ownerTake } : {}),
        sourceKind,
        targetKind,
        ...(typeof args.sourceRef === "string" ? { sourceRef: args.sourceRef } : {}),
      });
    }
    if (act === "select_spark") {
      return this.thinkTank.selectAndAnnotateSpark({
        sparkId: String(args.sparkId ?? "").trim(),
        ...(typeof args.ownerTake === "string" ? { ownerTake: args.ownerTake } : {}),
        ...(typeof args.targetKind === "string" ? { targetKind: args.targetKind as OpsTopicSparkTargetKind } : {}),
        ...(args.status === "spark" || args.status === "selected" || args.status === "archived" ? { status: args.status } : {}),
        ...(args.promoteToProposal === true ? { promoteToProposal: true } : {}),
      });
    }
    if (act === "propose_draft") {
      const rawKind = String(args.targetKind ?? args.kind ?? "insight_essay");
      const kind =
        rawKind === "tombstone" || rawKind === "radio_log" || rawKind === "axiom_patch" || rawKind === "insight_essay"
          ? rawKind
          : "insight_essay";
      return this.thinkTank.proposeDraft({
        kind,
        ...(typeof args.slug === "string" ? { slug: args.slug } : {}),
        title: String(args.title ?? "").trim(),
        ...(typeof args.markdownBody === "string" ? { markdownBody: args.markdownBody } : {}),
        ...(typeof args.carbonVerdict === "string" ? { carbonVerdict: args.carbonVerdict } : {}),
        ...(typeof args.siliconAnalysis === "string" ? { siliconAnalysis: args.siliconAnalysis } : {}),
        ...(typeof args.sparkId === "string" ? { sourceSparkId: args.sparkId } : {}),
      });
    }
    if (act === "publish_confirmed") {
      return this.thinkTank.publishConfirmed({
        targetIdOrSlug: String(args.slug ?? args.sparkId ?? args.proposalId ?? "").trim(),
        ownerConfirmedHash: String(args.ownerConfirmedHash ?? "").trim(),
      });
    }
    return { ok: false, errorCode: `UNKNOWN_THINK_TANK_SUBACTION:${act}` };
  }

  async dispatchDirectorCoding(input: Parameters<SugentStewardHostService["dispatchEdgeAntigravity"]>[0]) {
    const res = this.dispatchEdgeAntigravity(input);
    if (!res.ok || res.envDecision?.target !== "antigravity_remote_sandbox") {
      return res;
    }
    if (this.dispatcher.hasRemoteLauncherAvailable()) {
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
          const relayCmd = this.edgeHub.enqueueCommand({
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
      this.ledger.upsertCommitment(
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

  async executeDirectorSynergyOp(subAction: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (subAction === "status") {
      return {
        ok: true,
        remoteLauncherReady: this.dispatcher.hasRemoteLauncherAvailable(),
        recentCommands: this.summarizeRecentEdgeCommands(15),
        ...this.directorSynergy.getStatusSnapshot(),
      };
    }
    if (subAction === "respond_pause") {
      const res = this.directorSynergy.respondToOwnerPause({
        ...(typeof args.pauseId === "string" ? { pauseId: args.pauseId } : {}),
        ownerReply: String(args.replyText ?? ""),
        nowIso: this.nowIsoFn(),
      });
      if (!res.ok || !res.pause || !res.relayPrompt) return { ...res };
      this.decisionHub?.invalidateCache();

      const priorCloudCmd = this.edgeHub
        .listCommands({ limit: 50 })
        .find(
          (c) =>
            c.conversationId === res.pause!.conversationId &&
            (c.targetNodeId === "cloud-hub" || c.executionTarget === "antigravity_remote_sandbox"),
        );
      const isRemotePause =
        Boolean(res.pause.nodeId && /(?:remote|cloud)/i.test(res.pause.nodeId)) ||
        Boolean(priorCloudCmd);

      if (isRemotePause && this.dispatcher.hasRemoteLauncherAvailable()) {
        const command = this.edgeHub.enqueueCommand({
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

      const fleetProj = this.getMergedOpsFleetSnapshot()?.projects.find((p) => p.projectKey === res.pause!.projectKey);
      const targetNodeId = fleetProj?.nodeId || this.edgeHub.listNodes().find((n) => n.online)?.nodeId || "local-mac";
      const command = this.edgeHub.enqueueCommand({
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
      return this.directorSynergy.recordOwnerProxyCorrection({
        ...(typeof args.conversationId === "string" ? { conversationId: args.conversationId } : {}),
        ...(typeof args.topicKey === "string" ? { topicKey: args.topicKey } : {}),
        ownerFeedback: String(args.replyText ?? "这类分叉以后先请示我"),
        nowIso: this.nowIsoFn(),
      });
    }
    if (subAction === "respond_completion" || subAction === "approve_release") {
      const res = this.directorSynergy.respondToCompletionReview({
        ...(typeof args.reviewId === "string" ? { reviewId: args.reviewId } : typeof args.releaseId === "string" ? { reviewId: args.releaseId } : {}),
        ownerReply: String(args.replyText ?? (args.approve === false ? "打回修改" : "1")),
        nowIso: this.nowIsoFn(),
      });
      if (!res.ok || !res.review) return { ...res };
      this.decisionHub?.invalidateCache();
      const rev = res.review;
      if (res.action === "confirmed") {
        const nowIso = this.nowIsoFn();
        const fleetProj = this.getMergedOpsFleetSnapshot()?.projects.find((p) => p.projectKey === rev.projectKey);
        const targetNodeId = rev.nodeId && !isCloudTargetNodeId(rev.nodeId) ? rev.nodeId : fleetProj?.nodeId || "local-mac";
        const confirmCmd = this.edgeHub.enqueueCommand({
          targetNodeId,
          action: "confirm_repo_status",
          title: `确认 STATUS.md: ${rev.projectDisplayName}`,
          projectKey: rev.projectKey,
          workspaceHint: rev.projectDisplayName,
        });
        let localConfirmed = false;
        let extraTodos: string[] = [];
        const localRoot = this.getAuthorizedProjectRoots().find(
          (r) => r.projectKey === rev.projectKey || r.displayName.toLowerCase() === rev.projectDisplayName.toLowerCase(),
        );
        if (localRoot) {
          const cf = confirmRepoStatusMarkdownFile(localRoot.rootPath, { confirmedBy: "owner@wechat", confirmedAtIso: nowIso });
          localConfirmed = cf.ok;
          extraTodos = cf.extractedHumanTodos;
        }
        const mergedTodos = Array.from(new Set([...rev.extractedHumanTodos, ...extraTodos]));
        const importedCount = this.importConfirmedHumanTodos(rev.projectDisplayName, mergedTodos, nowIso);
        this.pendingConfirmedStatusProjects.add(rev.projectKey);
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
        const command = this.edgeHub.enqueueCommand({
          targetNodeId: isRemote && this.dispatcher.hasRemoteLauncherAvailable() ? "cloud-hub" : (rev.nodeId || "local-mac"),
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

  buildHolisticOwnerPortraitSnapshot(): HolisticOwnerPortrait {
    this.syncDuoMembraneToAtlas();
    const nowIso = this.nowIsoFn();
    const ledger = this.ledger.snapshotForCaller("owner_private");
    const fleet = this.getMergedOpsFleetSnapshot();
    const duoView = this.getOwnerDuoPanoramicView();
    const duoWeather = this.getDuoWeatherCapsule(duoView.spaceId);
    const atlasRecalled = this.atlas.recallStereoscopic("", {
      callerPrincipals: ["sugent_self", "owner:M"],
      maxNodes: 24,
      nowIso,
    });
    const runningSessionCount = (this.lastScanResult?.sessions ?? []).filter((s) => s.isRunning).length;
    return buildHolisticOwnerPortrait({
      ledger,
      atlasNodes: atlasRecalled.nodes,
      fleetProjects: fleet?.projects ?? [],
      duoView,
      duoWeather,
      mindJournal: this.mindLoop.getMindJournalSnapshot(12),
      runningSessionCount,
      nowIso,
    });
  }

  /**
   * 供 Web/DSH 主理人一对一会话的 `recall` 与 `steward_fleet(action='recall_memory')` 调取全景立体记忆
   * （五维账本 + Atlas + 10.5 万轮跨渠道/跨年原话层 + duo-site M/共创域 + 按需知己侧写）。
   */
  recallOwnerPanoramicForDsh(query = ""): string {
    const q = String(query ?? "").trim();
    if (!q) {
      return this.buildHolisticOwnerPortraitSnapshot().renderedBriefForLlm;
    }
    this.syncDuoMembraneToAtlas();
    const nowIso = this.nowIsoFn();
    const ledgerHits = this.ledger.queryContext(q, "owner_private");
    const atlasHits = this.atlas.recallStereoscopic(q, {
      callerPrincipals: ["sugent_self", "owner:M"],
      maxHops: 2,
      maxNodes: 12,
      nowIso,
    });
    const transcriptHits = this.chatRecall.recallChatHistory({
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
      sections.push(this.buildHolisticOwnerPortraitSnapshot().renderedBriefForLlm);
    }
    return sections.join("\n\n");
  }

  /**
   * 吸收来自网页主对话窗（DSH 1v1 主理人会话）完成的回合，打通回合后异步记忆沉淀与隐式反馈校准。
   */
  ingestExternalOwnerTurn(turn: { channel: string; userText: string; assistantReply: string }): void {
    const userText = String(turn.userText ?? "").trim();
    const assistantReply = String(turn.assistantReply ?? "").trim();
    if (!userText || !assistantReply) return;
    const surface: SiliconSurfaceId =
      turn.channel === "weixin" || turn.channel === "feishu" ? "im_owner" : "steward_hub";
    try {
      const tier0Hit = this.mindLoop.digestUserFeedbackTurn({ userText, surface }, this.nowIsoFn());
      if (tier0Hit) {
        if (this.tier0DigestedTurnKeys.size > 64) this.tier0DigestedTurnKeys.clear();
        this.tier0DigestedTurnKeys.add(`${turn.channel}:${userText}`);
      }
      this.mindLoop.extractTurnJudgmentDeterministically({ userText, assistantReply, surface }, this.nowIsoFn());
    } catch {
      /* ignore secret-like content */
    }
    this.postTurnDigester.scheduleTurnDigest({
      userText,
      assistantReply,
      channel: turn.channel || "web_ui",
      peerId: "owner",
    });
  }

  attachDecisionHub(hub: SugentDecisionHub): void {
    this.decisionHub = hub;
  }

  buildOwnerAgentBrief(conversationId?: string): string {
    const snap = this.ledger.snapshotForCaller("owner_private");
    const anchors = this.getOwnerDuoAnchors();
    const lessons = this.mindLoop.getCalibratedLessons(4);
    const charter = buildSiliconCharterPrompt({
      surface: "im_owner",
      activeGoals: snap.goals.filter((g) => g.status === "active").slice(0, 3),
      openCommitments: snap.commitments.filter((c) => c.status === "open").slice(0, 5),
      duoProtectedWindows: anchors.map((a) => `${a.title}: ${a.detail}`),
      calibratedLessons: lessons,
      loyalDissentSignal: this.lastLoyalDissent,
    });
    const guards = snap.guardrails.filter((g) => g.kind === "hard_redline" || g.kind === "tombstone").slice(0, 5);
    const domainNodes = this.atlas.listRecentNodes({
      planePrefix: "domain_work",
      strata: ["crystallized_wisdom", "verified_fact"],
      limit: 4,
    });
    const duoView = this.getOwnerDuoPanoramicView();
    const parts = [charter];
    if (guards.length) parts.push(`【红线与墓碑】\n${guards.map((g) => `- ${g.statement}`).join("\n")}`);
    if (domainNodes.length) parts.push(`【工程与武器包沉淀 (domain_work)】\n${domainNodes.map((n) => `- [${n.plane}] ${n.name}：${n.summary}`).join("\n")}`);
    if (duoView.synastrySummary || duoView.crystallizedCrystals.length || duoView.activeCommitments.length) {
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
    const fleet = this.getMergedOpsFleetSnapshot();
    const focusLines = (fleet?.projects ?? [])
      .filter((p) => p.stage === "focus" || p.status === "running" || p.boardStatus === "pending_review" || p.gitSync?.needsAttention)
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
      "- 当日常对话或 Gemini 讨论碰撞出反常识洞察或踩坑教训，或主理人审看每周选题时，可调用 `steward_fleet(action='think_tank', subAction='capture_spark'|'weekly_brief'|'select_spark'|'propose_draft'|'publish_confirmed')` 打通公域智库选题与签发流。",
      "- 凡主理人要求新建、导入、微调或切换 Sugent 形象（Avatar），直接调用 `steward_fleet(action='avatar_studio', subAction='generate'|'import'|'activate'|'customize'|'list', title=..., prompt=..., docPath=<可选 inbox/或 media/参考图>)` 一步完成 3×3 姿态生成、自动抠图对齐与全局换装，并用 `present` 交付返回的 `workspacePortraitPath`，严禁先调 `generate_image` 再在 bash 用 `sips`/`PIL` 手工转 JPEG/PNG。",
      `- 主理人标准时区：${this.ownerTimeZone}；设置定时消息/提醒请用 rule_create（相对延迟支持 schedule="in 3m"），写入或查询带定时唤醒的待办请用 steward_fleet(action="upsert_todo"|"list_todos", dueAt="in 3m" | "YYYY-MM-DD HH:MM")。`,
      "- 若主理人对近期微信外联实况下达口径定调或嘱咐向某人传话/回复（如“告诉刚才那个人周五三点有空”或“以后张三问进度按标准版回”），优先调用 `manage_wechat_envoy(action='list_threads' | 'steer_peer', peerQuery=..., directive=..., immediateMessage=...)` 并用自然口吻向主理人反馈结果。",
      "- 表达自然度铁律：面向主理人的最终回复一律使用清晰自然的人话，禁止裸露内部代码字段名、数据结构名、底层通信细节、原始指令编号（如 `ecmd-*`）或裸退出码，除非主理人明确要求排查技术细节。",
    ].join("\n"));
    const recentEnvoyThreads = this.wechatEnvoyCoordinator.listThreads(3);
    if (recentEnvoyThreads.length > 0) {
      const threadLines = recentEnvoyThreads.map((t) => {
        const lastPeer = [...t.recentTurns].reverse().find((x) => x.role === "peer")?.text ?? "";
        const lastEnvoy = [...t.recentTurns].reverse().find((x) => x.role === "envoy")?.text ?? "";
        const dirTag = t.standingDirective ? ` · 已定调:${t.standingDirective.slice(0, 40)}` : "";
        return `- ${t.peerDisplayName} (${t.peerId})${dirTag}：对方「${lastPeer.slice(0, 50)}」 / 已回「${lastEnvoy.slice(0, 50)}」`;
      });
      parts.push(`【微信外联最近实况】\n${threadLines.join("\n")}`);
    }
    const decisionBrief = conversationId ? this.decisionHub?.buildThreadDecisionPromptContext(conversationId) : "";
    if (decisionBrief) parts.push(decisionBrief);
    return parts.join("\n\n");
  }

  evaluatePreflight(
    input: Omit<UnifiedPreflightInput, "trustTier" | "budgetStatus" | "cadenceState" | "nowIso" | "capabilities"> & {
      trustTier?: TrustTier;
      capabilities?: Partial<UnifiedPreflightInput["capabilities"]>;
      nowIso?: string;
    },
  ): UnifiedPreflightVerdict {
    const nowIso = input.nowIso ?? this.nowIsoFn();
    const ledgerSnap = this.ledger.snapshotForCaller("owner_private");
    const ownerRel = ledgerSnap.relationships.find((r) => r.subjectType === "owner_trust");
    const trustTier = input.trustTier ?? ownerRel?.trustTier ?? "L1_whisper_prompt";
    const budgetStatus = this.opts.localBudgets?.getBotBudgetStatus(
      "default",
      Date.parse(nowIso) || Date.now(),
    ) ?? {
      enabled: false,
      lowReserve: false,
      exhausted: false,
    };
    const hasLiveLlmEndpoint = input.capabilities?.hasLiveLlmEndpoint ?? this.hasLiveLlmEndpoint();
    const onlineLocal = this.edgeHub.listNodes().some((n) => n.online);
    const remoteAvailable = this.dispatcher.hasRemoteLauncherAvailable();
    return evaluateCapabilityAndPolicyPreflight({
      ...input,
      trustTier,
      budgetStatus,
      cadenceState: { quietHoursActive: this.quietHoursActive },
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

  quarantineDomainPack(packId: string, reason: string): void {
    this.simStore.quarantineDomainPack(packId, reason, this.nowIsoFn());
  }

  restoreDomainPack(packId: string): boolean {
    return this.simStore.restoreDomainPack(packId, this.nowIsoFn());
  }
}
