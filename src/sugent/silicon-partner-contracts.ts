/**
 * Wave S1 Silicon Partner shared contracts (types & interfaces across Reflex, MicroSheet,
 * OpenLoopSupervisor, ProactiveCadence, and WeChatEnvoy).
 */

export type SpeakerScope = "owner_dm" | "external_peer_dm" | "managed_group";

export interface HotReflexCapsule {
  scope: SpeakerScope;
  selfGut: {
    personaStamp: string;
    localTimeLabel: string;
    activeInflightHint?: string;
    topOpenLoopHint?: string;
  };
  speakerGut: {
    displayName: string;
    roleOrCircle: string;
    tasteOrTaboos: string[];
    activeTopicHints: string[];
    contactQuickIndex?: string[];
    standingDirective?: string;
    groupAirSummary?: string;
  };
  immediateEcho: Array<{ role: "user" | "assistant" | "peer"; speaker?: string; text: string }>;
  tokenEstimate: number;
}

export interface ReflexDecision {
  mode: "reflex_done" | "handoff_slow" | "silent_ack";
  utterance?: string;
  slowBrainFocus?: string;
  latencyMs: number;
  usedFallback?: boolean;
}

export interface TurnBurstBatch {
  sessionKey: string;
  channel: string;
  peerId: string;
  isGroup: boolean;
  messages: Array<{ id: string; senderId: string; senderName: string; text: string; atMs: number }>;
  mergedText: string;
  flushReason: "debounce_timeout" | "immediate_media_or_forward" | "max_batch";
}

export type MicroSheetKind = "verdict" | "draft_review" | "shared_liaison" | "digest";
export type MicroSheetAudience = "owner_only" | "external_shared";

export interface MicroSheetOption {
  id: string;
  label: string;
  tone?: "primary" | "default" | "danger";
  consequenceHint?: string;
}

export interface MicroSheetParticipantResponse {
  actorId?: string;
  submissionId?: string;
  actorLabel: string;
  optionId: string;
  freeText?: string;
  atMs: number;
}

export interface MicroSheetSpec {
  sheetId: string;
  kind: MicroSheetKind;
  audience: MicroSheetAudience;
  title: string;
  subtitle?: string;
  contextBullets: string[];
  draftOrDiffBody?: string;
  options: MicroSheetOption[];
  allowFreeText?: boolean;
  linkedLoopId?: string;
  linkedDecisionId?: string;
  createdAtMs: number;
  expiresAtMs: number;
  status: "open" | "acted" | "expired";
  actedOptionId?: string;
  actedText?: string;
  participantResponses?: MicroSheetParticipantResponse[];
}

export interface MicroSheetMintInput {
  sheetId?: string;
  kind: MicroSheetKind;
  audience: MicroSheetAudience;
  title: string;
  subtitle?: string;
  contextBullets: string[];
  draftOrDiffBody?: string;
  options: MicroSheetOption[];
  allowFreeText?: boolean;
  linkedLoopId?: string;
  linkedDecisionId?: string;
}

export interface MintedMicroSheet {
  sheet: MicroSheetSpec;
  token: string;
  url?: string;
  offlineTicketText: string;
}

export type OpenLoopKind = "owner_commitment" | "owner_verdict_wait" | "external_envoy_followup";
export type OpenLoopStatus =
  | "prep_drafting"
  | "nudged_work_hours"
  | "escalated_second_ping"
  | "icebox_suggested"
  | "closed";

export interface OpenLoopRecord {
  loopId: string;
  kind: OpenLoopKind;
  targetRefId: string;
  title: string;
  dueAtMs?: number;
  status: OpenLoopStatus;
  prepSheetId?: string;
  preparedDraftBody?: string;
  nudgeCount: number;
  lastNudgedAtMs?: number;
  snoozedUntilMs?: number;
  nextWakeupAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
  preparedSummaryBullets?: string[];
  preparedRecommendedActionLabel?: string;
}

export interface SupervisorSheetOption {
  id: string;
  label: string;
  tone?: "primary" | "default" | "danger";
  consequenceHint?: string;
}

export interface SupervisorSheetPayload {
  kind: "draft_review" | "verdict";
  audience: "owner_only";
  title: string;
  subtitle?: string;
  contextBullets: string[];
  draftOrDiffBody?: string;
  options: SupervisorSheetOption[];
  allowFreeText?: boolean;
  linkedLoopId: string;
}

export interface SupervisorOutboundAction {
  loopId: string;
  voiceText: string;
  sheet: SupervisorSheetPayload;
}

export interface ManagedGroupProfile {
  groupId: string;
  groupName: string;
  claimState: "auto_claimed_by_owner" | "owner_confirmed" | "pending_silent";
  etiquetteMode: "friends_liaison" | "external_project";
  ownerAliasInGroup?: string;
  updatedAtIso: string;
}

export type EnvoyPeerCircle = "trusted_friend" | "regular_collaborator" | "formal_counterparty" | "stranger";

export interface EnvoyFreeSlotResult {
  available: boolean;
  slotLabel?: string;
  publicProgressNote?: string;
  sheetUrl?: string;
}

export type EnvoyFreeSlotResolver = (req: {
  peerId: string;
  peerName: string;
  requestedText: string;
  isProgressCheck: boolean;
}) => Promise<EnvoyFreeSlotResult | undefined> | EnvoyFreeSlotResult | undefined;

export interface EnvoySharedSheetResult {
  url?: string;
  sheetId?: string;
  fallbackText?: string;
}

export type EnvoySharedSheetMinter = (req: {
  groupId?: string;
  peerId?: string;
  title: string;
  subtitle?: string;
  kind: "shared_liaison";
  contextBullets: string[];
  options: Array<{ id: string; label: string; tone?: "primary" | "default" | "danger" }>;
}) => Promise<EnvoySharedSheetResult | undefined> | EnvoySharedSheetResult | undefined;

export interface DualTrackSheetOption {
  id: string;
  label: string;
  tone?: "primary" | "default" | "danger";
}

export interface DualTrackSheetPayload {
  kind: "verdict" | "draft_review" | "digest";
  audience: "owner_only";
  title: string;
  subtitle?: string;
  contextBullets: string[];
  draftOrDiffBody?: string;
  options: DualTrackSheetOption[];
  allowFreeText?: boolean;
  linkedLoopId?: string;
  linkedDecisionId?: string;
}

export interface DualTrackVoiceAndSheetPayload {
  voiceText: string;
  sheet: DualTrackSheetPayload;
}
