// Client-side chat draft + outbox persistence and transient gateway retry shield.

export const CHAT_DRAFT_KEY_PREFIX = "sugent:chat-draft:";
export const CHAT_OUTBOX_KEY_PREFIX = "sugent:chat-outbox:";

export function chatScopeKey(botId, threadId) {
  const b = String(botId || "").trim();
  const t = String(threadId || "").trim();
  if (!b) return "";
  return !t || t === "console" ? b : `${b}:${t}`;
}
export const TRANSIENT_GATEWAY_STATUSES = Object.freeze([502, 503, 504]);
export const DEFAULT_STREAM_RETRY_DELAYS_MS = Object.freeze([1500, 2500, 4000, 5000, 5000, 5000, 5000, 5000]);
export const DEFAULT_GET_RETRY_DELAYS_MS = Object.freeze([1200, 2500, 4000]);
export const DEFAULT_SSE_IDLE_TIMEOUT_MS = 45_000;
export const DEFAULT_STREAM_CONNECT_TIMEOUT_MS = 30_000;
export const DEFAULT_STOP_REQUEST_TIMEOUT_MS = 8_000;
export const DEFAULT_STOP_SETTLE_TIMEOUT_MS = 12_000;

export class SseStreamStalledError extends Error {
  constructor(message = "SSE stream stalled without heartbeat", meta = {}) {
    super(message);
    this.name = "SseStreamStalledError";
    this.code = "SSE_STREAM_STALLED";
    this.phase = meta.phase || "read";
    this.timeoutMs = meta.timeoutMs || 0;
  }
}

export function isSseStreamStalledError(err) {
  return Boolean(
    err &&
      typeof err === "object" &&
      (err instanceof SseStreamStalledError || err.code === "SSE_STREAM_STALLED" || err.name === "SseStreamStalledError"),
  );
}

const MAX_OUTBOX_ENTRIES = 10;
const OUTBOX_TTL_MS = 7 * 86_400_000;
const MATCH_GRACE_MS = 10_000;
const TRANSIENT_SET = new Set(TRANSIENT_GATEWAY_STATUSES);

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return typeof globalThis !== "undefined" && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function safeGet(storage, key) {
  if (!storage || typeof storage.getItem !== "function") return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage, key, val) {
  if (!storage || typeof storage.setItem !== "function") return;
  try {
    storage.setItem(key, val);
  } catch {
    /* ignore storage quota / privacy errors */
  }
}

function safeRemove(storage, key) {
  if (!storage || typeof storage.removeItem !== "function") return;
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function isTransientGatewayError(statusOrErr) {
  if (typeof statusOrErr === "number") return TRANSIENT_SET.has(statusOrErr);
  if (!statusOrErr) return false;
  if (typeof statusOrErr === "string") {
    return /\b(?:HTTP\s*)?(502|503|504)\b/i.test(statusOrErr) || /failed to fetch|networkerror|load failed/i.test(statusOrErr);
  }
  if (typeof statusOrErr === "object") {
    if (isSseStreamStalledError(statusOrErr)) return true;
    if (statusOrErr.name === "AbortError") return false;
    if (typeof statusOrErr.status === "number" && TRANSIENT_SET.has(statusOrErr.status)) return true;
    if (statusOrErr.name === "TypeError") return true;
    if (typeof statusOrErr.message === "string") return isTransientGatewayError(statusOrErr.message);
  }
  return false;
}

function abortErr() {
  if (typeof DOMException === "function") return new DOMException("Aborted", "AbortError");
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function defaultSleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortErr());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortErr());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function fetchWithGatewayRetry(doFetch, opts = {}) {
  const delays = Array.isArray(opts.delaysMs) ? opts.delaysMs : [];
  const signal = opts.signal;
  const sleep = opts.sleepImpl || defaultSleep;

  for (let i = 0; i <= delays.length; i += 1) {
    if (signal?.aborted) throw abortErr();
    let res;
    let thrown = null;
    try {
      res = await doFetch();
    } catch (e) {
      if (e?.name === "AbortError" || signal?.aborted) throw e;
      if (e?.name !== "TypeError") throw e;
      thrown = e;
    }

    if (!thrown && (!res || !TRANSIENT_SET.has(res.status))) return res;
    if (i >= delays.length) {
      if (thrown) throw thrown;
      return res;
    }
    opts.onRetry?.({ attempt: i + 1, totalAttempts: delays.length, ...(res ? { status: res.status } : {}) });
    await sleep(delays[i], signal);
  }
  return doFetch();
}

export async function fetchWithTimeout(doFetch, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : DEFAULT_STREAM_CONNECT_TIMEOUT_MS;
  const parentSignal = opts.signal;
  if (parentSignal?.aborted) throw abortErr();
  const ac = new AbortController();
  let timedOut = false;
  const onParentAbort = () => ac.abort();
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, timeoutMs);
  try {
    return await doFetch(ac.signal);
  } catch (e) {
    if (timedOut && !parentSignal?.aborted) {
      throw new SseStreamStalledError(`Stream header timed out after ${timeoutMs}ms`, { phase: "connect", timeoutMs });
    }
    throw e;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onParentAbort);
  }
}

export async function readStreamWithIdleTimeout(reader, onChunk, opts = {}) {
  const idleTimeoutMs = Number(opts.idleTimeoutMs) > 0 ? Number(opts.idleTimeoutMs) : DEFAULT_SSE_IDLE_TIMEOUT_MS;
  const signal = opts.signal;
  if (signal?.aborted) {
    await reader.cancel?.().catch(() => {});
    throw abortErr();
  }
  for (;;) {
    let timer;
    let onAbort;
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new SseStreamStalledError(`SSE stream idle for ${idleTimeoutMs}ms`, { phase: "read", timeoutMs: idleTimeoutMs }));
      }, idleTimeoutMs);
      onAbort = () => reject(abortErr());
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    let result;
    try {
      result = await Promise.race([reader.read(), guard]);
    } catch (e) {
      await reader.cancel?.().catch(() => {});
      throw e;
    } finally {
      clearTimeout(timer);
      if (onAbort) signal?.removeEventListener("abort", onAbort);
    }
    if (result?.done) break;
    if (result?.value !== undefined && onChunk(result.value) === false) {
      await reader.cancel?.().catch(() => {});
      break;
    }
  }
}

export function readChatDraft(botId, storage) {
  if (!botId) return "";
  const store = resolveStorage(storage);
  return safeGet(store, CHAT_DRAFT_KEY_PREFIX + botId) || "";
}

export function writeChatDraft(botId, text, storage) {
  if (!botId) return;
  const store = resolveStorage(storage);
  const key = CHAT_DRAFT_KEY_PREFIX + botId;
  if (!text) safeRemove(store, key);
  else safeSet(store, key, String(text));
}

function writeOutboxRaw(botId, entries, storage) {
  if (!botId) return;
  const store = resolveStorage(storage);
  const key = CHAT_OUTBOX_KEY_PREFIX + botId;
  if (!entries.length) safeRemove(store, key);
  else safeSet(store, key, JSON.stringify(entries.slice(-MAX_OUTBOX_ENTRIES)));
}

export function readChatOutbox(botId, storage, nowMs = Date.now()) {
  if (!botId) return [];
  const store = resolveStorage(storage);
  const raw = safeGet(store, CHAT_OUTBOX_KEY_PREFIX + botId);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (e) =>
        e &&
        typeof e.id === "string" &&
        typeof e.text === "string" &&
        e.text.trim().length > 0 &&
        typeof e.at === "number" &&
        nowMs - e.at <= OUTBOX_TTL_MS,
    );
    if (valid.length !== parsed.length) writeOutboxRaw(botId, valid, store);
    return valid.slice(-MAX_OUTBOX_ENTRIES);
  } catch {
    return [];
  }
}

export function enqueueChatOutbox(botId, input, storage, nowMs = Date.now()) {
  if (!botId) return null;
  const text = String(input?.text ?? "").trim();
  if (!text) return null;
  const store = resolveStorage(storage);
  const entries = readChatOutbox(botId, store, nowMs);
  const at = typeof input?.at === "number" ? input.at : nowMs;
  const id = input?.id || `ob_${at}_${Math.random().toString(36).slice(2, 8)}`;
  const entry = { id, text, at, status: "sending" };
  const idx = entries.findIndex((x) => x.id === id);
  const next = idx >= 0 ? entries.map((x, i) => (i === idx ? entry : x)) : [...entries, entry];
  writeOutboxRaw(botId, next, store);
  return entry;
}

export function markChatOutboxFailed(botId, id, errorText, storage, nowMs = Date.now()) {
  if (!botId || !id) return;
  const store = resolveStorage(storage);
  const entries = readChatOutbox(botId, store, nowMs);
  if (!entries.length) return;
  const next = entries.map((e) => (e.id === id ? { ...e, status: "failed", errorText: String(errorText || "") } : e));
  writeOutboxRaw(botId, next, store);
}

export function removeChatOutbox(botId, id, storage, nowMs = Date.now()) {
  if (!botId || !id) return;
  const store = resolveStorage(storage);
  const entries = readChatOutbox(botId, store, nowMs);
  writeOutboxRaw(botId, entries.filter((e) => e.id !== id), store);
}

export function clearChatOutbox(botId, storage) {
  if (!botId) return;
  safeRemove(resolveStorage(storage), CHAT_OUTBOX_KEY_PREFIX + botId);
}

export function attachServerTrailingRetry(items, messages) {
  if (!Array.isArray(items) || !items.length || !Array.isArray(messages) || messages.length < 2) return items;
  const lastItem = items[items.length - 1];
  const lastMsg = messages[messages.length - 1];
  const prevMsg = messages[messages.length - 2];
  if (!lastItem || lastItem.kind !== "error" || lastItem.retry) return items;
  if (lastMsg?.role !== "assistant" || typeof lastMsg.content !== "string" || !lastMsg.content.startsWith("⚠️")) {
    return items;
  }
  const prevText = typeof prevMsg?.content === "string" ? prevMsg.content.trim() : "";
  if (prevMsg?.role !== "user" || !prevText || prevText.startsWith("/")) return items;
  return [...items.slice(0, -1), { ...lastItem, retry: prevText }];
}

export function reconcileChatOutbox(botId, opts = {}, storage, nowMs = Date.now()) {
  const store = resolveStorage(storage);
  const entries = readChatOutbox(botId, store, nowMs);
  if (!entries.length) return { extraItems: [] };

  const messages = Array.isArray(opts.messages) ? opts.messages : [];
  const live = Array.isArray(opts.live) ? opts.live : [];
  const activeSet = new Set(Array.isArray(opts.activeLocalOutboxIds) ? opts.activeLocalOutboxIds : []);
  const fallback = String(opts.fallbackErrorText || "Connection interrupted");

  const kept = [];
  const extraItems = [];
  let mutated = false;

  for (const entry of entries) {
    if (activeSet.has(entry.id) || live.some((t) => typeof t?.userText === "string" && t.userText.trim() === entry.text)) {
      kept.push(entry);
      continue;
    }

    let matchIdx = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (
        m?.role === "user" &&
        String(m.content || "").trim() === entry.text &&
        (typeof m.createdAt !== "number" || m.createdAt >= entry.at - MATCH_GRACE_MS)
      ) {
        matchIdx = i;
        break;
      }
    }

    if (matchIdx >= 0 && matchIdx < messages.length - 1) {
      mutated = true;
      continue;
    }

    const updated = entry.status === "failed" ? entry : { ...entry, status: "failed" };
    if (updated !== entry) mutated = true;
    kept.push(updated);

    if (matchIdx < 0) {
      extraItems.push({ kind: "msg", id: "ob-u-" + entry.id, role: "user", text: entry.text, at: entry.at, outboxId: entry.id });
    }
    extraItems.push({
      kind: "error",
      id: "ob-e-" + entry.id,
      outboxId: entry.id,
      text: entry.errorText || fallback,
      retry: entry.text,
      at: entry.at,
    });
  }

  if (mutated) writeOutboxRaw(botId, kept, store);
  return { extraItems };
}
