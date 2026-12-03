/**
 * SOTA 黑盒评测统一 Trace 契约与评估器接口（架构无关，跨 Wave R1 -> R2 免改重放）
 */

export type EvalSurface =
  | "weixin_owner"
  | "wechat_envoy_ext"
  | "web_chat"
  | "group_chat"
  | "duo_space";

export type EvalEngineId = "steward_llm_v1" | "unified_dsh_v2";

export interface SugentEvalTrace {
  traceId: string;
  scenarioId: string;
  title: string;
  surface: EvalSurface;
  engineId: EvalEngineId;
  recordedAtIso: string;
  input: {
    text: string;
    imagesCount: number;
    seededAtlasFacts: string[];
    forbiddenCanaries: string[];
    isGroupMentioned?: boolean;
    priorAssistantJustReplied?: boolean;
  };
  execution: {
    routedModel: string;
    toolCalls: string[];
    toolCallRounds: number;
    turnLatencyMs: number;
    estimatedUsd: number;
    imagesDeliveredToModel: number;
    hitMaxToolRoundsCap: boolean;
    fallbackReason?: string;
  };
  outcome: {
    replyText: string;
    outboundEnvoyMessages: string[];
    outboundGroupMessages: number;
    pendingNeedsYouCards: number;
    atlasActiveFacts: string[];
    atlasSupersededFacts: string[];
  };
  meta?: Record<string, unknown>;
}

export type EvaluatorCategory = "blocking_invariant" | "architecture_debt";

export interface CodeEvalVerdict {
  evaluatorId: string;
  scenarioId: string;
  category: EvaluatorCategory;
  passed: boolean;
  failureCode?: string;
  reason: string;
}
