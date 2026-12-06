/**
 * Wave S1 Lane A: Fast-Brain HotReflexCortex, 2s Burst Debounce, and Steward Voice Hygiene.
 * Pure in-memory reflex capsule assembly (<= 500 tokens), sliding turn burst aggregation,
 * and deterministic voice sanitization separating spoken bubbles from structured cards.
 */

import type {
  HotReflexCapsule,
  ReflexDecision,
  SpeakerScope,
  TurnBurstBatch,
} from "./silicon-partner-contracts.js";

export type { HotReflexCapsule, ReflexDecision, SpeakerScope, TurnBurstBatch };

export interface TurnBurstMessageInput {
  sessionKey: string;
  channel: string;
  peerId: string;
  isGroup: boolean;
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  atMs?: number;
  hasMediaOrForward?: boolean;
}

export interface TurnBurstAggregatorOptions {
  debounceMs?: number;
  maxMessages?: number;
  maxChars?: number;
  onFlush?: (batch: TurnBurstBatch) => void | Promise<void>;
}

const DEFAULT_DEBOUNCE_MS = 2000;
const DEFAULT_MAX_MESSAGES = 6;
const DEFAULT_MAX_CHARS = 1200;
const MAX_CAPSULE_TOKENS = 500;
const SILENT_ACK_WINDOW_MS = 10 * 60_000;
const SHORT_CLOSER_RE =
  /^(?:好的|好哒|好滴|好|收到|明白|了解|行|嗯|嗯嗯|哦|哦哦|ok|okay|got it|thx|thanks|谢谢|辛苦了|👌|👍|🙏|✅|🤝)[!！。.~～\s]*$/i;

interface PendingBurstBuffer {
  channel: string;
  peerId: string;
  isGroup: boolean;
  messages: TurnBurstBatch["messages"];
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * 2s sliding debounce aggregator per sessionKey; flushes immediately on media/forward
 * or when message count / character thresholds are reached.
 */
export class TurnBurstAggregator {
  private readonly debounceMs: number;
  private readonly maxMessages: number;
  private readonly maxChars: number;
  private readonly onFlush?: (batch: TurnBurstBatch) => void | Promise<void>;
  private readonly buffers = new Map<string, PendingBurstBuffer>();
  private disposed = false;

  constructor(opts: TurnBurstAggregatorOptions = {}) {
    this.debounceMs = Math.max(0, opts.debounceMs ?? DEFAULT_DEBOUNCE_MS);
    this.maxMessages = Math.max(1, opts.maxMessages ?? DEFAULT_MAX_MESSAGES);
    this.maxChars = Math.max(1, opts.maxChars ?? DEFAULT_MAX_CHARS);
    this.onFlush = opts.onFlush;
  }

  push(input: TurnBurstMessageInput): TurnBurstBatch | undefined {
    if (this.disposed) return undefined;
    let buf = this.buffers.get(input.sessionKey);
    if (!buf) {
      buf = {
        channel: input.channel,
        peerId: input.peerId,
        isGroup: input.isGroup,
        messages: [],
      };
      this.buffers.set(input.sessionKey, buf);
    }
    buf.messages.push({
      id: input.id,
      senderId: input.senderId,
      senderName: input.senderName,
      text: input.text,
      atMs: input.atMs ?? Date.now(),
    });
    const mergedLen = buf.messages
      .map((m) => m.text.trim())
      .filter(Boolean)
      .join("\n").length;

    if (input.hasMediaOrForward) {
      return this.flush(input.sessionKey, "immediate_media_or_forward");
    }
    if (buf.messages.length >= this.maxMessages || mergedLen >= this.maxChars) {
      return this.flush(input.sessionKey, "max_batch");
    }
    if (buf.timer) clearTimeout(buf.timer);
    buf.timer = setTimeout(() => {
      this.flush(input.sessionKey, "debounce_timeout");
    }, this.debounceMs);
    return undefined;
  }

  flush(
    sessionKey: string,
    flushReason: TurnBurstBatch["flushReason"] = "debounce_timeout",
  ): TurnBurstBatch | undefined {
    const buf = this.buffers.get(sessionKey);
    if (!buf) return undefined;
    if (buf.timer) clearTimeout(buf.timer);
    this.buffers.delete(sessionKey);
    const batch: TurnBurstBatch = {
      sessionKey,
      channel: buf.channel,
      peerId: buf.peerId,
      isGroup: buf.isGroup,
      messages: buf.messages,
      mergedText: buf.messages.map((m) => m.text.trim()).filter(Boolean).join("\n"),
      flushReason,
    };
    if (this.onFlush) {
      Promise.resolve(this.onFlush(batch)).catch(() => undefined);
    }
    return batch;
  }

  pendingCount(sessionKey?: string): number {
    if (sessionKey) return this.buffers.get(sessionKey)?.messages.length ?? 0;
    let total = 0;
    for (const b of this.buffers.values()) total += b.messages.length;
    return total;
  }

  dispose(): void {
    this.disposed = true;
    for (const buf of this.buffers.values()) {
      if (buf.timer) clearTimeout(buf.timer);
    }
    this.buffers.clear();
  }
}

/**
 * Strip work-order bracket headers, trailing 1/2/3 menus, and internal IDs
 * while keeping natural human prose intact.
 */
export function sanitizeStewardVoice(text: string): string {
  let out = String(text ?? "").trim();
  if (!out) return "";

  out = out.replace(/【[^】]{1,32}】[ \t]*(?:\r?\n)?/g, "");
  out = out.replace(
    /(?:\r?\n|\s)+1[.)、]\s+[\s\S]*?(?:[｜|]\s*)?(?:请?直接)?回(?:复)?\s*1\s*[/／、]\s*2(?:\s*[/／、]\s*\d+)?[^\n]*$/m,
    "",
  );
  out = out.replace(
    /(?:\r?\n[ \t]*\d+[.)、]\s+[^\n]+){2,}(?:\r?\n[ \t]*(?:[｜|]\s*)?(?:请?直接)?回(?:复)?[^\n]*)?\s*$/,
    "",
  );
  out = out.replace(/(?:^|\n)[ \t]*[1-3]\.\s*/g, " ");
  out = out.replace(/[｜|]?\s*(?:请?直接)?回(?:复)?\s*\d+(?:\s*[/／、]\s*\d+)*\s*$/gm, "");
  out = out.replace(/\b[1-3]\s*[/／]\s*[1-3](?:\s*[/／]\s*[1-3])?\b/g, "");
  out = out.replace(
    /\b(?:pauseId|releaseId|approvalId|decisionId|loopId|sheetId)(?:\s*[=:]\s*['"]?[A-Za-z0-9_.-]+['"]?)?/gi,
    "",
  );
  out = out.replace(/\b(?:ecmd|dpause|drev)-[A-Za-z0-9_-]+\b/g, "");
  out = out.replace(/\b(?:aesc_[A-Za-z0-9_-]+|loop:[A-Za-z0-9_:-]+)\b/g, "");
  out = out
    .replace(/[【】]/g, "")
    .replace(/[（(]\s*[·|]?\s*[）)]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([，。！？；：、])/g, "$1")
    .replace(/([，、])\s*([，。！？])/g, "$2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return out;
}

export function normalizeChatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  if (base.endsWith("/chat/completions")) return base;
  return base.endsWith("/v1") ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
}

export async function completeChatCompletionText(params: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  system: string;
  user: string;
  temperature?: number;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
}): Promise<string | null> {
  const fetchFn = params.fetchFn ?? globalThis.fetch;
  if (!params.baseUrl || typeof fetchFn !== "function") return null;
  const res = await fetchFn(normalizeChatCompletionsUrl(params.baseUrl), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(params.apiKey ? { authorization: `Bearer ${params.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: params.model,
      temperature: params.temperature ?? 0.1,
      messages: [
        { role: "system", content: params.system },
        { role: "user", content: params.user },
      ],
    }),
    signal: params.signal,
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return typeof json.choices?.[0]?.message?.content === "string" ? json.choices[0].message.content : null;
}

function countEstimatedTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let nonCjk = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
    } else if (!/\s/.test(ch)) {
      nonCjk += 1;
    }
  }
  return Math.ceil(cjk * 1.15 + nonCjk * 0.3);
}

function estimateCapsuleTokens(capsule: Omit<HotReflexCapsule, "tokenEstimate">): number {
  let total = 24;
  total += countEstimatedTokens(capsule.scope);
  total += countEstimatedTokens(capsule.selfGut.personaStamp);
  total += countEstimatedTokens(capsule.selfGut.localTimeLabel);
  if (capsule.selfGut.activeInflightHint) total += countEstimatedTokens(capsule.selfGut.activeInflightHint);
  if (capsule.selfGut.topOpenLoopHint) total += countEstimatedTokens(capsule.selfGut.topOpenLoopHint);
  total += countEstimatedTokens(capsule.speakerGut.displayName);
  total += countEstimatedTokens(capsule.speakerGut.roleOrCircle);
  for (const t of capsule.speakerGut.tasteOrTaboos) total += countEstimatedTokens(t) + 2;
  for (const h of capsule.speakerGut.activeTopicHints) total += countEstimatedTokens(h) + 2;
  for (const c of capsule.speakerGut.contactQuickIndex ?? []) total += countEstimatedTokens(c) + 2;
  if (capsule.speakerGut.standingDirective) total += countEstimatedTokens(capsule.speakerGut.standingDirective);
  if (capsule.speakerGut.groupAirSummary) total += countEstimatedTokens(capsule.speakerGut.groupAirSummary);
  for (const e of capsule.immediateEcho) {
    total += 4 + countEstimatedTokens(e.speaker ?? "") + countEstimatedTokens(e.text);
  }
  return total;
}

function clampText(text: string | undefined, maxChars: number): string {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!s || s.length <= maxChars) return s;
  return maxChars <= 1 ? s.slice(0, maxChars) : `${s.slice(0, maxChars - 1)}…`;
}

export interface AssembleHotReflexCapsuleInput {
  scope: SpeakerScope;
  personaStamp?: string;
  localTimeLabel?: string;
  activeInflightHint?: string;
  topOpenLoopHint?: string;
  displayName?: string;
  roleOrCircle?: string;
  tasteOrTaboos?: readonly string[];
  activeTopicHints?: readonly string[];
  contactQuickIndex?: readonly string[];
  standingDirective?: string;
  groupAirSummary?: string;
  immediateEcho?: ReadonlyArray<{ role: "user" | "assistant" | "peer"; speaker?: string; text: string }>;
  maxTokens?: number;
}

export type FastReflexJsonCompleter = (input: {
  system: string;
  user: string;
  signal: AbortSignal;
}) => Promise<string | Record<string, unknown> | null | undefined>;

export interface EvaluateReflexInput {
  batch: TurnBurstBatch;
  capsule: HotReflexCapsule;
  completeFastJson?: FastReflexJsonCompleter;
  timeoutMs?: number;
  lastAssistantReplyAtMs?: number;
  nowMs?: number;
}

function trimCapsuleToBudget(
  draft: Omit<HotReflexCapsule, "tokenEstimate">,
  maxTokens: number,
): HotReflexCapsule {
  let est = estimateCapsuleTokens(draft);
  const trimArrayTail = (arr: string[] | undefined): boolean => {
    if (!arr || arr.length === 0) return false;
    arr.pop();
    return true;
  };
  while (est > maxTokens) {
    let changed = false;
    if (draft.immediateEcho.length > 0) {
      draft.immediateEcho.shift();
      changed = true;
    } else if (draft.speakerGut.groupAirSummary) {
      delete draft.speakerGut.groupAirSummary;
      changed = true;
    } else if (trimArrayTail(draft.speakerGut.tasteOrTaboos)) {
      changed = true;
    } else if (trimArrayTail(draft.speakerGut.activeTopicHints)) {
      changed = true;
    } else if (trimArrayTail(draft.speakerGut.contactQuickIndex)) {
      changed = true;
    } else if (draft.speakerGut.standingDirective) {
      delete draft.speakerGut.standingDirective;
      changed = true;
    } else if (draft.selfGut.activeInflightHint) {
      delete draft.selfGut.activeInflightHint;
      changed = true;
    } else if (draft.selfGut.topOpenLoopHint) {
      delete draft.selfGut.topOpenLoopHint;
      changed = true;
    } else if (draft.selfGut.personaStamp.length > 16) {
      draft.selfGut.personaStamp = clampText(draft.selfGut.personaStamp, 16);
      changed = true;
    }
    if (!changed) break;
    est = estimateCapsuleTokens(draft);
  }
  return { ...draft, tokenEstimate: Math.min(maxTokens, est) };
}

function parseFastReflexJson(raw: string | Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === "object" && !Array.isArray(raw)) return raw;
  const text = String(raw).trim();
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced ? fenced[1]!.trim() : text;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(candidate.slice(start, end + 1));
        return sliced && typeof sliced === "object" && !Array.isArray(sliced)
          ? (sliced as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildReflexPrompts(batch: TurnBurstBatch, capsule: HotReflexCapsule): { system: string; user: string } {
  const system = [
    "你是 Sugent 的 Fast-Brain 热直觉层（HotReflexCortex）。严格输出合法 JSON，不输出 markdown 解释。",
    "职责：判断本轮消息是否能直接快回（寒暄/状态闲聊/单行随手记 -> reflex_done），还是需要转交慢脑深做（检索/代码/工具/复杂规划 -> handoff_slow），或是无需出声的收尾确认（silent_ack）。",
    "语音纪律：utterance 必须 1–2 句干脆自然的人话，严禁出现【方括号标题】、1/2/3 编号菜单或内部 ID；必须结合 Capsule 中的实时状态与关系背景。",
    'JSON 格式：{"mode":"reflex_done"|"handoff_slow"|"silent_ack","utterance":"...","slowBrainFocus":"..."}',
  ].join("\n");
  const user = JSON.stringify({
    capsule,
    inbound: {
      channel: batch.channel,
      isGroup: batch.isGroup,
      flushReason: batch.flushReason,
      mergedText: clampText(batch.mergedText, 400),
    },
  });
  return { system, user };
}

function deriveFallbackFocus(batch: TurnBurstBatch, capsule: HotReflexCapsule): string {
  const txt = clampText(batch.mergedText, 80);
  const target = capsule.speakerGut.displayName ? `${capsule.speakerGut.displayName}: ` : "";
  return txt ? `${target}${txt}` : `${target}跟进主理人本轮请求`;
}

async function runWithAbortTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const signal = AbortSignal.timeout(Math.max(1, timeoutMs));
  if (signal.aborted) throw new Error("REFLEX_TIMEOUT");
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error("REFLEX_TIMEOUT"));
    signal.addEventListener("abort", onAbort, { once: true });
    fn(signal)
      .then((res) => {
        signal.removeEventListener("abort", onAbort);
        resolve(res);
      })
      .catch((err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      });
  });
}

/**
 * Pure in-memory Fast-Brain cortex that assembles <=500-token HotReflexCapsules
 * and evaluates turns within a strict timeout budget before handing off to Slow Brain.
 */
export class HotReflexCortex {
  static assembleCapsule(input: AssembleHotReflexCapsuleInput): HotReflexCapsule {
    const cap = Math.max(64, Math.min(MAX_CAPSULE_TOKENS, input.maxTokens ?? MAX_CAPSULE_TOKENS));
    const draft: Omit<HotReflexCapsule, "tokenEstimate"> = {
      scope: input.scope,
      selfGut: {
        personaStamp: clampText(input.personaStamp || "Sugent · 私权硅基伙伴", 64),
        localTimeLabel: clampText(input.localTimeLabel || "当下", 32),
        ...(input.activeInflightHint ? { activeInflightHint: clampText(input.activeInflightHint, 72) } : {}),
        ...(input.topOpenLoopHint ? { topOpenLoopHint: clampText(input.topOpenLoopHint, 72) } : {}),
      },
      speakerGut: {
        displayName: clampText(input.displayName || "主理人", 32),
        roleOrCircle: clampText(input.roleOrCircle || "owner_private", 32),
        tasteOrTaboos: (input.tasteOrTaboos ?? []).map((x) => clampText(x, 36)).filter(Boolean).slice(0, 4),
        activeTopicHints: (input.activeTopicHints ?? []).map((x) => clampText(x, 36)).filter(Boolean).slice(0, 4),
        ...(input.contactQuickIndex?.length
          ? { contactQuickIndex: input.contactQuickIndex.map((x) => clampText(x, 28)).filter(Boolean).slice(0, 8) }
          : {}),
        ...(input.standingDirective ? { standingDirective: clampText(input.standingDirective, 80) } : {}),
        ...(input.groupAirSummary ? { groupAirSummary: clampText(input.groupAirSummary, 100) } : {}),
      },
      immediateEcho: (input.immediateEcho ?? [])
        .filter((e) => e && String(e.text ?? "").trim())
        .slice(-4)
        .map((e) => ({
          role: e.role,
          ...(e.speaker ? { speaker: clampText(e.speaker, 24) } : {}),
          text: clampText(e.text, 90),
        })),
    };
    return trimCapsuleToBudget(draft, cap);
  }

  static async evaluateReflex(input: EvaluateReflexInput): Promise<ReflexDecision> {
    const startMs = Date.now();
    const nowMs = input.nowMs ?? startMs;
    const elapsedSinceAssistant =
      typeof input.lastAssistantReplyAtMs === "number" && Number.isFinite(input.lastAssistantReplyAtMs)
        ? nowMs - input.lastAssistantReplyAtMs
        : Number.POSITIVE_INFINITY;
    if (elapsedSinceAssistant >= 0 && elapsedSinceAssistant <= SILENT_ACK_WINDOW_MS) {
      const trimmed = input.batch.mergedText.trim();
      if (trimmed && trimmed.length <= 24 && SHORT_CLOSER_RE.test(trimmed)) {
        return { mode: "silent_ack", latencyMs: Math.max(0, Date.now() - startMs) };
      }
    }

    const fallbackFocus = deriveFallbackFocus(input.batch, input.capsule);
    if (!input.completeFastJson) {
      return {
        mode: "handoff_slow",
        slowBrainFocus: fallbackFocus,
        latencyMs: Math.max(0, Date.now() - startMs),
        usedFallback: true,
      };
    }

    const { system, user } = buildReflexPrompts(input.batch, input.capsule);
    const timeoutMs = Math.max(10, input.timeoutMs ?? 1200);
    try {
      const raw = await runWithAbortTimeout(
        (signal) => input.completeFastJson!({ system, user, signal }),
        timeoutMs,
      );
      const parsed = parseFastReflexJson(raw);
      const mode = parsed?.mode;
      const latencyMs = Math.max(0, Date.now() - startMs);
      if (mode === "silent_ack") return { mode: "silent_ack", latencyMs };
      if (mode === "reflex_done") {
        const utterance = sanitizeStewardVoice(String(parsed?.utterance ?? ""));
        if (utterance) return { mode: "reflex_done", utterance, latencyMs };
      }
      if (mode === "handoff_slow") {
        const utterance = sanitizeStewardVoice(String(parsed?.utterance ?? ""));
        const slowBrainFocus = clampText(String(parsed?.slowBrainFocus ?? ""), 120) || fallbackFocus;
        return { mode: "handoff_slow", ...(utterance ? { utterance } : {}), slowBrainFocus, latencyMs };
      }
      return { mode: "handoff_slow", slowBrainFocus: fallbackFocus, latencyMs, usedFallback: true };
    } catch {
      return {
        mode: "handoff_slow",
        slowBrainFocus: fallbackFocus,
        latencyMs: Math.max(0, Date.now() - startMs),
        usedFallback: true,
      };
    }
  }

  assembleCapsule(input: AssembleHotReflexCapsuleInput): HotReflexCapsule {
    return HotReflexCortex.assembleCapsule(input);
  }

  evaluateReflex(input: EvaluateReflexInput): Promise<ReflexDecision> {
    return HotReflexCortex.evaluateReflex(input);
  }
}
