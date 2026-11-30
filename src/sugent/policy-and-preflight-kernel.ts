/**
 * 刚性策略裁决、动态能力预检与单一 Promotable 状态机微内核（src/sugent/policy-and-preflight-kernel.ts）
 *
 * 内核纯度铁律（Pure Microkernel Invariants）：
 * 1. 零文件 I/O、零网络请求、零系统时钟读取（所有时间由调用方显式传入）、零随机数调用；
 * 2. 零模型供应商、个人人名或私有项目名称硬编码；
 * 3. 统一收口四项核心能力：
 *    - 共享双语分词/Trigram 与高覆盖密钥字面量检测（消除 6 套分词器与 2 套密钥正则分叉）；
 *    - 最小权限交集策略核（PDP）与声明式 DomainPack 单调收紧门禁（只许更严、不许扩权）；
 *    - 正式串联 `salience-gate.ts` 与 `executive-arbiter.ts` 的动态运行态能力预检（READY / DEGRADE_HORIZON / BLOCKED_CAPABILITY）；
 *    - 单一防顺杆爬 `Promotable` 证据门控状态机（主理人显式声明 1x 永久生效 vs AI 推演/习惯跨会话 >= 3 次印证）。
 */
import { looksSecret } from "../agent/memory.js";
import type { FocusGravityLane } from "./clarification-gate.js";
import {
  evaluateExecutionBudgetGate,
  updateToolReliabilityEma,
  type ArbitrationVerdict,
  type ToolErrorCategory,
  type ToolReliabilityRecord,
} from "./executive-arbiter.js";
import type { BotBudgetStatus } from "./local-budget.js";
import type { CadenceBudgetState, OwnerFlowContext } from "./proactive-cadence.js";
import {
  computeEventDelta,
  scoreEventSalience,
  type EventWorldDelta,
  type SalienceVerdict,
} from "./salience-gate.js";
import type { EvolutionRiskLevel } from "./self-evolution.js";
import {
  ALLOWED_MEMBRANE_POLICIES,
  type AtlasDecayPolicy,
  type EpistemicStratum,
  type GraphPlaneId,
  type PrincipalId,
  type SourceTrust,
} from "./stereoscopic-atlas.js";
import type { PrivacySovereigntyTier } from "./antigravity-dispatcher.js";
import type { CallerAccessDomain, LedgerSnapshot, TrustTier } from "./stewardship-ledger.js";
import type { EvalDecision, PersonalTrigger } from "./types.js";

export { computeEventDelta, evaluateExecutionBudgetGate, scoreEventSalience, updateToolReliabilityEma };
export type { ArbitrationVerdict, EventWorldDelta, SalienceVerdict, ToolErrorCategory, ToolReliabilityRecord };

// ============================================================================
// 1. 共享双语分词器与统一高覆盖密钥字面量检测
// ============================================================================

const CJK_STOPWORDS_RE =
  /(请问|帮我查一下|帮我查|查一下|找一下|看一下|一下|什么情况|是什么|怎么|情况|目前|现在|关于|能不能|可以|帮我)/g;

/**
 * 共享双语（ASCII 词元 + 汉字单字/二元/三元切分）分词函数，纯确定性无状态。
 */
export function tokenizeSharedBilingual(
  rawText: string,
  options?: { includeSingleHan?: boolean; includeHanTrigrams?: boolean; stripConversationalStopwords?: boolean },
): string[] {
  const lower = String(rawText ?? "").toLowerCase().trim();
  if (!lower) return [];
  const normalized = options?.stripConversationalStopwords ? lower.replace(CJK_STOPWORDS_RE, " ") : lower;
  const out = new Set<string>();
  const segments = normalized
    .split(/[\s,.;:!?，。；：！？、()（）【】\[\]{}"'“”‘’<>《》/\\|+=~`@#$%^&*]+/)
    .filter(Boolean);

  for (const seg of segments) {
    for (const ascii of seg.match(/[a-z0-9_-]{2,}/g) ?? []) {
      out.add(ascii);
    }
    const han = Array.from(seg).filter((ch) => /\p{Script=Han}/u.test(ch));
    if (han.length === 1 && (options?.includeSingleHan ?? true)) {
      out.add(han[0]!);
    }
    for (let i = 0; i + 1 < han.length; i++) {
      out.add(han[i]! + han[i + 1]!);
    }
    if (options?.includeHanTrigrams) {
      for (let i = 0; i + 2 < han.length; i++) {
        out.add(han[i]! + han[i + 1]! + han[i + 2]!);
      }
    }
  }
  return Array.from(out);
}

/**
 * 计算两段双语文本的归一化词元重合度 [0, 1]。
 */
export function computeSharedTokenOverlap(queryText: string, candidateText: string): number {
  const qTokens = tokenizeSharedBilingual(queryText, { stripConversationalStopwords: true });
  if (qTokens.length === 0) return 0;
  const candSet = new Set(tokenizeSharedBilingual(candidateText));
  const candLower = String(candidateText ?? "").toLowerCase();
  let hits = 0;
  for (const tok of qTokens) {
    if (candSet.has(tok) || candLower.includes(tok)) {
      hits += tok.length >= 2 ? 1 : 0.5;
    }
  }
  const denom = Math.max(1, Math.min(qTokens.length, 5));
  return Math.max(0, Math.min(1, hits / denom));
}

const EXTRA_SECRET_LITERAL_PATTERNS: readonly RegExp[] = [
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{24,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/,
  /\bsgmcp_(?:at|rt)_[A-Za-z0-9_-]{20,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH |PRIVATE )?PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/,
];

/**
 * 统一高覆盖密钥字面量检测（覆盖上游 `looksSecret` + 主流云厂商/OAuth/MCP 私钥前缀）。
 */
export function containsHighCoverageSecret(text: string): boolean {
  const raw = String(text ?? "");
  if (!raw) return false;
  if (looksSecret(raw)) return true;
  return EXTRA_SECRET_LITERAL_PATTERNS.some((re) => re.test(raw));
}

const BENIGN_CHINESE_METAPHOR_SECRET_WORD_RE =
  /((?:情绪|情感|亲密|相处|沟通|默契|关系|性格|人格|灵魂|心灵|爱意|星轨|宇宙|生命|幸福|成长|安心|治愈|双星|共振|陪伴|吸引|通关|财富|流量|长寿|审美)(?:的)?)(?:密码|口令)(?=\s*(?:是|为|[:：=])\s*(?:(?:\d+[.、]\s*)?[\u4e00-\u9fff「《（]|[A-Za-z]{2,24}\s*[\u4e00-\u9fff「《（]))/g;

/**
 * 面向自然语言记忆/双人关系文本的防误杀密钥检测：
 * - 100% 保持对 API Key / JWT / 私钥 / 高熵凭据 / 15 位数字 / 身份证 / 真实登录或 WiFi 密码与纯数字口令的硬拦截；
 * - 仅豁免“情绪密码：先给安心信号”“相处密码是留白”等中文情感隐喻短语，避免关系合盘与日笺被静默误删。
 */
export function looksDuoSecret(text: string): boolean {
  const raw = String(text ?? "");
  if (!raw.trim()) return false;
  if (!containsHighCoverageSecret(raw)) return false;
  const masked = raw.replace(BENIGN_CHINESE_METAPHOR_SECRET_WORD_RE, "$1规律");
  if (masked === raw) return true;
  return containsHighCoverageSecret(masked);
}

// ============================================================================
// 2. 泛化主体代数与最小权限交集策略微内核（Unified Policy Kernel / PDP）
// ============================================================================

export type PolicyActorPrincipal =
  | { kind: "owner"; slot?: string }
  | { kind: "sugent_self" }
  | { kind: "participant"; slot: string; spaceId?: string }
  | { kind: "space_shared"; spaceId: string }
  | { kind: "external_peer"; peerId: string };

export type PolicyClassification =
  | "public_safe"
  | "style_capsule"
  | "enum_capsule"
  | "domain_scoped"
  | "space_shared"
  | "owner_private"
  | "symmetric_pocket"
  | "hard_secret";

export type PolicyAction =
  | "read"
  | "write_candidate"
  | "write_canonical"
  | "project_membrane"
  | "outbound_send"
  | "cloud_sync"
  | "remote_sandbox_dispatch";

export type RigidMembraneOperatorId =
  | "EnumCapsule"
  | "SymmetricPocket"
  | "DeidentifiedHeuristic"
  | "WhitelistStyleCapsule";

export const RIGID_MEMBRANE_OPERATOR_IDS: ReadonlySet<RigidMembraneOperatorId> = new Set([
  "EnumCapsule",
  "SymmetricPocket",
  "DeidentifiedHeuristic",
  "WhitelistStyleCapsule",
]);

export const TRUST_TIER_RANK: Readonly<Record<TrustTier, number>> = {
  L0_record_only: 0,
  L1_whisper_prompt: 1,
  L2_suspend_approval: 2,
  L3_shadow_autonomous: 3,
};

export interface PolicyEvaluationInput {
  actor: PolicyActorPrincipal;
  resourcePlane: GraphPlaneId | string;
  classification: PolicyClassification;
  action: PolicyAction;
  privacyTier?: PrivacySovereigntyTier;
  membraneOperator?: RigidMembraneOperatorId;
  resourceAcl?: readonly PrincipalId[];
  pocketOwnerSlot?: string;
}

export interface PolicyDecision {
  allowed: boolean;
  reasonCode: string;
  effectivePrincipals: PrincipalId[];
  requiredMinTrustTier: TrustTier;
}

export function policyActorToPrincipalIds(actor: PolicyActorPrincipal): PrincipalId[] {
  switch (actor.kind) {
    case "owner":
      return [actor.slot ? (`owner:${actor.slot}` as PrincipalId) : "owner:M", "sugent_self"];
    case "sugent_self":
      return ["sugent_self"];
    case "participant": {
      const cleanSlot = actor.slot.trim() || "W";
      return [cleanSlot === "M" ? "owner:M" : (`partner:${cleanSlot}` as PrincipalId)];
    }
    case "space_shared":
      return [`space:${actor.spaceId.trim() || "duo-default"}` as PrincipalId];
    case "external_peer":
      return [`peer:${actor.peerId.trim() || "unknown"}` as PrincipalId];
  }
}

export function callerDomainToPolicyActor(domain: CallerAccessDomain, peerId?: string): PolicyActorPrincipal {
  if (domain === "owner_private") return { kind: "owner", slot: "M" };
  if (domain === "work_project") return { kind: "sugent_self" };
  return { kind: "external_peer", peerId: peerId?.trim() || "cowork_peer" };
}

/**
 * 零 I/O 策略裁决函数（Least-Privilege Meet）：所有条件同时满足方可放行。
 */
export function evaluatePolicyDecision(input: PolicyEvaluationInput): PolicyDecision {
  const effectivePrincipals = policyActorToPrincipalIds(input.actor);

  // 1. 原始密钥字面量硬拦截
  if (input.classification === "hard_secret") {
    return {
      allowed: false,
      reasonCode: "POLICY_HARD_SECRET_FORBIDDEN",
      effectivePrincipals,
      requiredMinTrustTier: "L3_shadow_autonomous",
    };
  }

  // 2. Tier 0 (local_only) 物理主权硬锁：禁止云同步与云端沙盒派发
  if (
    input.privacyTier === "local_only" &&
    (input.action === "cloud_sync" || input.action === "remote_sandbox_dispatch")
  ) {
    return {
      allowed: false,
      reasonCode: "POLICY_TIER0_LOCAL_ONLY_LOCKED",
      effectivePrincipals,
      requiredMinTrustTier: "L3_shadow_autonomous",
    };
  }

  // 3. 对称私密口袋隔离（SymmetricPocket）：哪怕主理人本人也不得越权读取另一参与者私密口袋
  if (input.classification === "symmetric_pocket" || input.resourcePlane.startsWith("pocket:")) {
    const ownerSlot =
      input.pocketOwnerSlot ??
      input.resourcePlane.match(/^pocket:([A-Za-z0-9_-]+)_private$/)?.[1];
    const callerSlot =
      input.actor.kind === "owner"
        ? (input.actor.slot ?? "M")
        : input.actor.kind === "participant"
          ? input.actor.slot
          : undefined;
    if (!ownerSlot || !callerSlot || ownerSlot !== callerSlot) {
      return {
        allowed: false,
        reasonCode: "POLICY_SYMMETRIC_POCKET_ISOLATED",
        effectivePrincipals,
        requiredMinTrustTier: "L3_shadow_autonomous",
      };
    }
  }

  // 4. 外部来客（external_peer）铁幕：仅允许读取 public_safe 或经 WhitelistStyleCapsule / EnumCapsule 投射后的安全胶囊
  if (input.actor.kind === "external_peer") {
    if (
      input.action === "write_canonical" ||
      input.action === "cloud_sync" ||
      input.action === "remote_sandbox_dispatch"
    ) {
      return {
        allowed: false,
        reasonCode: "POLICY_EXTERNAL_PRIVILEGED_ACTION_DENIED",
        effectivePrincipals,
        requiredMinTrustTier: "L3_shadow_autonomous",
      };
    }
    const safeViaMembrane =
      input.action === "project_membrane" &&
      (input.membraneOperator === "WhitelistStyleCapsule" || input.membraneOperator === "EnumCapsule");
    const safeRead =
      input.action === "read" &&
      (input.classification === "public_safe" ||
        input.classification === "style_capsule" ||
        input.classification === "enum_capsule");
    const safeCandidateWrite =
      input.action === "write_candidate" && input.resourcePlane.startsWith("relational:peer:");

    if (!safeViaMembrane && !safeRead && !safeCandidateWrite) {
      return {
        allowed: false,
        reasonCode: "POLICY_EXTERNAL_PRIVATE_PLANE_DENIED",
        effectivePrincipals,
        requiredMinTrustTier: "L2_suspend_approval",
      };
    }
  }

  // 5. 关系空间参与者（participant !== M）与共享空间不得直读 owner_life / self_core / domain_work 原始事实
  if (input.actor.kind === "participant" && input.actor.slot !== "M") {
    const isPrivateOwnerPlane =
      input.resourcePlane === "owner_life" ||
      input.resourcePlane === "self_core" ||
      input.resourcePlane === "meta_evolution" ||
      input.resourcePlane.startsWith("domain_work:");
    const allowedViaCapsule =
      input.action === "project_membrane" &&
      (input.membraneOperator === "EnumCapsule" || input.membraneOperator === "SymmetricPocket");
    if (isPrivateOwnerPlane && !allowedViaCapsule && input.classification !== "enum_capsule") {
      return {
        allowed: false,
        reasonCode: "POLICY_PARTICIPANT_OWNER_PLANE_ISOLATED",
        effectivePrincipals,
        requiredMinTrustTier: "L2_suspend_approval",
      };
    }
  }

  // 6. 资源显式 ACL 最小权限交集核验
  if (input.resourceAcl && input.resourceAcl.length > 0 && input.actor.kind !== "owner") {
    const aclSet = new Set<string>(input.resourceAcl);
    const hasIntersection = effectivePrincipals.some((p) => aclSet.has(p));
    if (!hasIntersection) {
      return {
        allowed: false,
        reasonCode: "POLICY_ACL_MEET_EMPTY",
        effectivePrincipals,
        requiredMinTrustTier: "L2_suspend_approval",
      };
    }
  }

  const requiredMinTrustTier: TrustTier =
    input.action === "outbound_send" || input.action === "remote_sandbox_dispatch"
      ? "L2_suspend_approval"
      : "L0_record_only";

  return {
    allowed: true,
    reasonCode: "POLICY_ALLOWED",
    effectivePrincipals,
    requiredMinTrustTier,
  };
}

export interface DeclarativePackPolicyConstraints {
  minTrustTierForOutbound?: TrustTier;
  minTrustTierForAutonomousWrite?: TrustTier;
  allowedMembraneOperators?: readonly string[];
  forbidExternalRawRecall?: boolean;
  requireConfirmedStatusAndAcForMacroCoding?: boolean;
  allowExecutableHooks?: boolean;
  grantPublicPlaneAccess?: boolean;
}

export class PolicyTighteningError extends Error {
  readonly code = "PACK_POLICY_ESCALATION_FORBIDDEN";
  constructor(message: string) {
    super(`PACK_POLICY_ESCALATION_FORBIDDEN: ${message}`);
    this.name = "PolicyTighteningError";
  }
}

/**
 * 校验本地 `pack.json` 策略声明是否严格遵守「单调收紧（Monotonic Tightening）」门禁：
 * 只允许比微内核基线更严格，严禁夹带可执行代码、放开外部/公网直读或调低外发审批阶梯。
 */
export function validatePackPolicyTightening(
  packId: string,
  constraints: DeclarativePackPolicyConstraints | undefined,
): void {
  if (!constraints) return;
  if (constraints.allowExecutableHooks === true) {
    throw new PolicyTighteningError(`Pack '${packId}' attempted to enable executable hooks`);
  }
  if (constraints.grantPublicPlaneAccess === true) {
    throw new PolicyTighteningError(`Pack '${packId}' attempted to grant public access to private planes`);
  }
  if (constraints.forbidExternalRawRecall === false) {
    throw new PolicyTighteningError(`Pack '${packId}' attempted to disable external raw recall protection`);
  }
  if (constraints.minTrustTierForOutbound) {
    const rank = TRUST_TIER_RANK[constraints.minTrustTierForOutbound];
    if (rank === undefined || rank < TRUST_TIER_RANK.L1_whisper_prompt) {
      throw new PolicyTighteningError(
        `Pack '${packId}' cannot lower outbound minTrustTier below L1_whisper_prompt`,
      );
    }
  }
  for (const op of constraints.allowedMembraneOperators ?? []) {
    if (!RIGID_MEMBRANE_OPERATOR_IDS.has(op as RigidMembraneOperatorId) && !ALLOWED_MEMBRANE_POLICIES.has(op)) {
      throw new PolicyTighteningError(`Pack '${packId}' declared unknown membrane operator '${op}'`);
    }
  }
}

// ============================================================================
// 3. 串联 SalienceGate × ExecutiveArbiter × 运行态探针的动态能力预检门
// ============================================================================

export type InitiativeHorizon = "S" | "M" | "L";
export type PreflightVerdictStatus = "READY" | "DEGRADE_HORIZON" | "BLOCKED_CAPABILITY";

export interface RuntimeCapabilitySnapshot {
  modeNoneOffline?: boolean;
  hasLiveLlmEndpoint: boolean;
  searchAvailable: boolean;
  searchAllCoolingDown?: boolean;
  feishuAuthorized?: boolean;
  notionAuthorized?: boolean;
  remoteAgyAvailable: boolean;
  localNodeOnline: boolean;
  gitDirtyCount?: number;
  gitAheadCount?: number;
  statusReviewState?: "confirmed" | "pending_review" | "draft" | string;
  hasExplicitAcceptanceCriteria?: boolean;
  autonomyDailyBudgetRemainingUsd?: number;
  estimatedTaskCostUsd?: number;
}

export interface UnifiedPreflightInput {
  horizon: InitiativeHorizon;
  action: PolicyAction;
  actor: PolicyActorPrincipal;
  resourcePlane: GraphPlaneId | string;
  classification: PolicyClassification;
  privacyTier?: PrivacySovereigntyTier;
  requiresWebSearch?: boolean;
  requiresFeishuOrNotion?: "feishu" | "notion";
  requiresCodingSandbox?: boolean;
  trustTier: TrustTier;
  riskLevel: EvolutionRiskLevel;
  evalDecision?: Pick<EvalDecision, "outcome" | "recommendedRole">;
  focusLane?: FocusGravityLane;
  activeNorthStarSlotCount?: number;
  budgetStatus: Pick<BotBudgetStatus, "enabled" | "lowReserve" | "exhausted">;
  cadenceState: Pick<CadenceBudgetState, "quietHoursActive">;
  flowContext?: OwnerFlowContext;
  activeOwnerTimeWindow?: boolean;
  goalId?: string;
  recentDeliberationsForGoal?: number;
  cooldownRemainingSec?: number;
  toolReliability?: ToolReliabilityRecord;
  salience?: {
    trigger: Pick<PersonalTrigger, "id" | "sourceKind" | "text" | "threadKey" | "createdAt" | "meta">;
    delta: EventWorldDelta;
    ledger: Pick<LedgerSnapshot, "goals" | "commitments" | "guardrails">;
    expectedOutcomeMatch?: number;
  };
  capabilities: RuntimeCapabilitySnapshot;
  nowIso: string;
}

export interface UnifiedPreflightVerdict {
  status: PreflightVerdictStatus;
  effectiveHorizon?: InitiativeHorizon;
  reasonCode: string;
  summary: string;
  policy: PolicyDecision;
  salience?: SalienceVerdict;
  arbitration: ArbitrationVerdict;
  escalationCard?: {
    question: string;
    options: [string, string, string];
  };
}

export function evaluateCapabilityAndPolicyPreflight(input: UnifiedPreflightInput): UnifiedPreflightVerdict {
  const policy = evaluatePolicyDecision({
    actor: input.actor,
    resourcePlane: input.resourcePlane,
    classification: input.classification,
    action: input.action,
    privacyTier: input.privacyTier,
  });

  const arbitration = evaluateExecutionBudgetGate({
    evalDecision: input.evalDecision ?? {
      outcome: "accept_act",
      recommendedRole: input.horizon === "S" ? "steward" : "executor",
    },
    trustTier: input.trustTier,
    riskLevel: input.riskLevel,
    focusLane: input.focusLane,
    activeNorthStarSlotCount: input.activeNorthStarSlotCount,
    budgetStatus: input.budgetStatus,
    cadenceState: input.cadenceState,
    flowContext: input.flowContext,
    activeOwnerTimeWindow: input.activeOwnerTimeWindow ?? false,
    goalId: input.goalId,
    recentDeliberationsForGoal: input.recentDeliberationsForGoal ?? 0,
    cooldownRemainingSec: input.cooldownRemainingSec ?? 0,
    toolReliability: input.toolReliability,
  });

  const salience = input.salience
    ? scoreEventSalience({
        trigger: input.salience.trigger,
        delta: input.salience.delta,
        ledger: input.salience.ledger,
        budgetStatus: input.budgetStatus,
        cadenceState: input.cadenceState,
        expectedOutcomeMatch: input.salience.expectedOutcomeMatch,
        nowIso: input.nowIso,
      })
    : undefined;

  if (!policy.allowed) {
    return {
      status: "BLOCKED_CAPABILITY",
      reasonCode: policy.reasonCode,
      summary: `策略微内核拒绝执行（${policy.reasonCode}）`,
      policy,
      ...(salience ? { salience } : {}),
      arbitration,
    };
  }

  if (salience && (salience.route === "drop_noise" || salience.route === "fast_template_digest")) {
    return {
      status: "DEGRADE_HORIZON",
      effectiveHorizon: "S",
      reasonCode: `SALIENCE_${salience.route.toUpperCase()}`,
      summary: salience.templateDigest ?? "事件显著性低于唤醒阈值，降级为 0-Token 本地摘要归档",
      policy,
      salience,
      arbitration,
    };
  }

  if (arbitration.action === "HALT_COOLDOWN_OR_BUDGET") {
    return {
      status: "BLOCKED_CAPABILITY",
      reasonCode: arbitration.reasonCode,
      summary: `执行仲裁器熔断（${arbitration.reasonCode}）`,
      policy,
      ...(salience ? { salience } : {}),
      arbitration,
    };
  }

  const caps = input.capabilities;
  const estCost = caps.estimatedTaskCostUsd ?? (input.horizon === "L" ? 0.6 : input.horizon === "M" ? 0.15 : 0.02);
  if (
    typeof caps.autonomyDailyBudgetRemainingUsd === "number" &&
    caps.autonomyDailyBudgetRemainingUsd < estCost
  ) {
    if (input.horizon !== "S" && caps.autonomyDailyBudgetRemainingUsd >= 0.03) {
      return {
        status: "DEGRADE_HORIZON",
        effectiveHorizon: "S",
        reasonCode: "AUTONOMY_BUDGET_DEGRADED_TO_MICRO",
        summary: "当日自主探索剩余预算不足以支撑中/长程任务，平稳降级为 S·Micro 轻量整理",
        policy,
        ...(salience ? { salience } : {}),
        arbitration,
      };
    }
    return {
      status: "BLOCKED_CAPABILITY",
      reasonCode: "AUTONOMY_DAILY_BUDGET_EXHAUSTED",
      summary: "当日自主探索预算已触顶熔断",
      policy,
      ...(salience ? { salience } : {}),
      arbitration,
    };
  }

  // mode: "none" 离线主权退路：优雅降级为本地确定性动作
  if (caps.modeNoneOffline || !caps.hasLiveLlmEndpoint) {
    if (input.requiresWebSearch || input.requiresCodingSandbox) {
      return {
        status: "DEGRADE_HORIZON",
        effectiveHorizon: "S",
        reasonCode: "OFFLINE_SOVEREIGNTY_LOCAL_FALLBACK",
        summary: "当前处于离线主权或无网关模式，已自动降级为本地确定性巡检与档案归并",
        policy,
        ...(salience ? { salience } : {}),
        arbitration,
      };
    }
  }

  if (input.requiresFeishuOrNotion === "feishu" && caps.feishuAuthorized === false) {
    return {
      status: "BLOCKED_CAPABILITY",
      reasonCode: "FEISHU_AUTH_REQUIRED",
      summary: "缺少飞书文档读取授权，无法拉取目标在线文档",
      policy,
      ...(salience ? { salience } : {}),
      arbitration,
      escalationCard: {
        question: "任务需读取飞书文档但当前未授权，请问如何处理？",
        options: ["先用本地已有脉络齐套草案（推荐）", "我稍后补齐飞书授权再跑", "跳过该事项"],
      },
    };
  }

  if (input.requiresFeishuOrNotion === "notion" && caps.notionAuthorized === false) {
    return {
      status: "BLOCKED_CAPABILITY",
      reasonCode: "NOTION_AUTH_REQUIRED",
      summary: "缺少 Notion 集成授权，无法读取目标页面",
      policy,
      ...(salience ? { salience } : {}),
      arbitration,
      escalationCard: {
        question: "任务需读取 Notion 页面但当前未授权，请问如何处理？",
        options: ["先基于本地星图脉络整理（推荐）", "我稍后配置 Notion 授权", "跳过该事项"],
      },
    };
  }

  if (input.requiresWebSearch && (!caps.searchAvailable || caps.searchAllCoolingDown)) {
    return {
      status: "DEGRADE_HORIZON",
      effectiveHorizon: "S",
      reasonCode: "SEARCH_COOLING_LOCAL_FALLBACK",
      summary: "公网搜索后端处于冷却或不可达状态，自动降级为仅检索本地星图与历史归档",
      policy,
      ...(salience ? { salience } : {}),
      arbitration,
    };
  }

  // L · Macro 云端施工硬红线：必须 confirmed + 明确 AC + 本地零脏改动 + 具备发射器
  if (input.horizon === "L" || input.requiresCodingSandbox) {
    const dirty = (caps.gitDirtyCount ?? 0) > 0 || (caps.gitAheadCount ?? 0) > 0;
    if (dirty && (!caps.localNodeOnline || input.action === "remote_sandbox_dispatch")) {
      return {
        status: "BLOCKED_CAPABILITY",
        reasonCode: "LOCAL_DIRTY_GIT_PROTECTED",
        summary: "检测到本机存在未提交/未推送改动，已阻断云端分支施工以防覆盖或冲突现场",
        policy,
        ...(salience ? { salience } : {}),
        arbitration,
        escalationCard: {
          question: "本机存在未推送 Git 改动，是否仅在云端做只读方案推演？",
          options: ["仅做只读方案推演不改代码（推荐）", "等我提交推送后再跑", "暂缓此任务"],
        },
      };
    }
    const isConfirmed = caps.statusReviewState === "confirmed";
    const hasAc = caps.hasExplicitAcceptanceCriteria === true;
    if (!isConfirmed || !hasAc) {
      return {
        status: "BLOCKED_CAPABILITY",
        reasonCode: !isConfirmed ? "MACRO_REQUIRES_CONFIRMED_STATUS" : "MACRO_REQUIRES_EXPLICIT_AC",
        summary: "L·Macro 云端自主改代码要求 STATUS.md 已 confirmed 且工单具备明确 AC 门禁",
        policy,
        ...(salience ? { salience } : {}),
        arbitration,
        escalationCard: {
          question: !isConfirmed
            ? "该研发工单所属状态卡尚未 confirmed，是否授权拉起云端隔离分支预跑？"
            : "该研发工单缺少明确 AC 验收标准，请问先补齐方案还是授权预跑？",
          options: ["先产出 S/M 方案草案待我拍板（推荐）", "授权拉起云端隔离分支预跑交 Diff", "暂不处理"],
        },
      };
    }
    if (!caps.remoteAgyAvailable && !caps.localNodeOnline) {
      return {
        status: "DEGRADE_HORIZON",
        effectiveHorizon: "M",
        reasonCode: "NO_CODING_SANDBOX_DEGRADE_TO_MESO_SPEC",
        summary: "云端沙盒与本地编码节点均不可用，降级为 M·Meso 前置实施方案与测试清单齐套",
        policy,
        ...(salience ? { salience } : {}),
        arbitration,
      };
    }
  }

  if (arbitration.action === "SUSPEND_FOR_APPROVAL") {
    return {
      status: "BLOCKED_CAPABILITY",
      reasonCode: arbitration.reasonCode,
      summary: `当前授权阶梯（${input.trustTier}）要求主理人审批后执行`,
      policy,
      ...(salience ? { salience } : {}),
      arbitration,
      escalationCard: {
        question: "该动作触及审批门控，是否授权本次执行？",
        options: ["批准本次执行（推荐）", "降级为只读草案整理", "取消本次动作"],
      },
    };
  }

  if (arbitration.action === "DOWNGRADE_TO_ASSESSOR" && input.horizon === "L") {
    return {
      status: "DEGRADE_HORIZON",
      effectiveHorizon: "M",
      reasonCode: arbitration.reasonCode,
      summary: `依据预算/工具可靠度 EMA（${arbitration.reasonCode}）将长程施工降级为中程齐套`,
      policy,
      ...(salience ? { salience } : {}),
      arbitration,
    };
  }

  return {
    status: "READY",
    effectiveHorizon: input.horizon,
    reasonCode: "PREFLIGHT_READY",
    summary: "策略与运行态能力预检通过",
    policy,
    ...(salience ? { salience } : {}),
    arbitration,
  };
}

// ============================================================================
// 4. 单一防顺杆爬 `Promotable` 证据门控状态机
// ============================================================================

export type PromotableOrigin =
  | "owner_explicit_decree"
  | "ai_inferred_hypothesis"
  | "implicit_habit"
  | "proactive_taste";

export type PromotableStatus = "sandbox" | "crystallized" | "falsified" | "superseded";

export interface PromotableState {
  status: PromotableStatus;
  stratum: EpistemicStratum;
  sourceTrust: SourceTrust;
  decayPolicy: AtlasDecayPolicy;
  confidence: number;
  confirmations: number;
  contradictions: number;
  distinctSessionKeys: string[];
  distinctOriginChannels?: string[];
}

export interface PromotableTransitionInput {
  origin: PromotableOrigin;
  current?: Partial<PromotableState>;
  signal: "record" | "confirm" | "explicit_endorse" | "falsify";
  sessionKey?: string;
  originChannel?: string;
  minDistinctSessions?: number;
  requireDistinctChannels?: boolean;
  minDistinctChannels?: number;
}

export const DEFAULT_PROMOTABLE_MIN_SESSIONS = 3;

/**
 * 单一 `Promotable` 晋升状态机：
 * - 主理人显式声明（事实 / 底价 / 红线）或显式点校准卡确认（`explicit_endorse`）：1 次即刻永久生效，`decayPolicy = "never"`；
 * - AI 推演侧写、品味假设与主动代拍习惯：私聊隐式反馈绝不 1 次顺杆爬秒升，必须跨 `>= 3` 个独立 `sessionKey` 正向印证且零反例方可晋升 `crystallized_wisdom`；
 * - 当开启 `requireDistinctChannels` 时，叠加 TMA-NM `L-c` 独立渠道门控，阻断单一 `originChannel` 伪造多会话刷屏晋升；
 * - 任一证伪信号立即转入 `falsified` 并锁死 `decayPolicy = "never"` 供立碑避坑。
 */
export function evaluatePromotableTransition(input: PromotableTransitionInput): PromotableState {
  const minSessions = Math.max(2, input.minDistinctSessions ?? DEFAULT_PROMOTABLE_MIN_SESSIONS);
  const prevSessions = Array.from(
    new Set((input.current?.distinctSessionKeys ?? []).map((s) => s.trim()).filter(Boolean)),
  );
  const cleanSession = input.sessionKey?.trim();
  if (cleanSession && !prevSessions.includes(cleanSession)) {
    prevSessions.push(cleanSession);
  }
  const prevChannels = Array.from(
    new Set((input.current?.distinctOriginChannels ?? []).map((c) => c.trim()).filter(Boolean)),
  );
  const cleanChannel = input.originChannel?.trim();
  if (cleanChannel && !prevChannels.includes(cleanChannel)) {
    prevChannels.push(cleanChannel);
  }
  const channelPatch =
    prevChannels.length > 0 || input.current?.distinctOriginChannels !== undefined
      ? { distinctOriginChannels: prevChannels }
      : {};

  // 1. 证伪信号：零容忍立即立碑
  if (input.signal === "falsify") {
    return {
      status: "falsified",
      stratum: "crystallized_wisdom",
      sourceTrust: "deterministic_gate",
      decayPolicy: "never",
      confidence: 0.2,
      confirmations: input.current?.confirmations ?? 1,
      contradictions: (input.current?.contradictions ?? 0) + 1,
      distinctSessionKeys: prevSessions,
      ...channelPatch,
    };
  }

  // 2. 主理人显式声明或显式校准拍板：1x 即刻永久生效
  if (input.origin === "owner_explicit_decree" || input.signal === "explicit_endorse") {
    const isRuleOrHypothesis = input.origin !== "owner_explicit_decree";
    return {
      status: "crystallized",
      stratum: isRuleOrHypothesis ? "crystallized_wisdom" : (input.current?.stratum ?? "verified_fact"),
      sourceTrust: "owner_confirmed",
      decayPolicy: "never",
      confidence: Math.max(0.92, input.current?.confidence ?? 0.92),
      confirmations: (input.current?.confirmations ?? 0) + 1,
      contradictions: input.current?.contradictions ?? 0,
      distinctSessionKeys: prevSessions,
      ...channelPatch,
    };
  }

  // 3. AI 推演 / 隐式习惯 / 品味假设：严格考核独立会话印证次数
  const prevConfirmations = input.current?.confirmations ?? 0;
  const nextConfirmations = input.signal === "record" ? Math.max(1, prevConfirmations) : prevConfirmations + 1;
  const contradictions = input.current?.contradictions ?? 0;
  if (input.signal === "confirm" && !cleanSession) {
    const anonKey = `anon:${nextConfirmations}`;
    if (!prevSessions.includes(anonKey)) {
      prevSessions.push(anonKey);
    }
  }

  const effectiveIndependentCount =
    prevSessions.length > 0 ? Math.min(nextConfirmations, prevSessions.length) : nextConfirmations;
  const minChannels = Math.max(2, input.minDistinctChannels ?? 2);
  const channelGateSatisfied =
    !input.requireDistinctChannels || prevChannels.length >= minChannels;

  const baseConf = input.current?.confidence ?? 0.55;
  const nextConf =
    input.signal === "record"
      ? baseConf
      : Math.min(0.95, Number((baseConf + 0.15).toFixed(2)));

  if (contradictions === 0 && effectiveIndependentCount >= minSessions && channelGateSatisfied) {
    return {
      status: "crystallized",
      stratum: "crystallized_wisdom",
      sourceTrust: "deterministic_gate",
      decayPolicy: "never",
      confidence: Math.max(0.85, nextConf),
      confirmations: nextConfirmations,
      contradictions,
      distinctSessionKeys: prevSessions,
      ...channelPatch,
    };
  }

  return {
    status: "sandbox",
    stratum: "digested_state",
    sourceTrust: "llm_inferred",
    decayPolicy: "belief_60d",
    confidence: nextConf,
    confirmations: nextConfirmations,
    contradictions,
    distinctSessionKeys: prevSessions,
    ...channelPatch,
  };
}
