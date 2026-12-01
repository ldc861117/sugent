export const CHAT_DRAFT_KEY_PREFIX: string;
export const CHAT_OUTBOX_KEY_PREFIX: string;
export function chatScopeKey(botId: string, threadId?: string | null): string;
export const TRANSIENT_GATEWAY_STATUSES: readonly number[];
export const DEFAULT_STREAM_RETRY_DELAYS_MS: readonly number[];
export const DEFAULT_GET_RETRY_DELAYS_MS: readonly number[];
export const DEFAULT_SSE_IDLE_TIMEOUT_MS: number;
export const DEFAULT_STREAM_CONNECT_TIMEOUT_MS: number;
export const DEFAULT_STOP_REQUEST_TIMEOUT_MS: number;
export const DEFAULT_STOP_SETTLE_TIMEOUT_MS: number;

export class SseStreamStalledError extends Error {
  code: "SSE_STREAM_STALLED";
  phase: string;
  timeoutMs: number;
  constructor(message?: string, meta?: { phase?: string; timeoutMs?: number });
}

export function isSseStreamStalledError(err: unknown): boolean;

export interface StreamReaderLike<T = Uint8Array> {
  read(): Promise<{ value?: T; done: boolean }>;
  cancel?(reason?: unknown): Promise<void>;
}

export function fetchWithTimeout(
  doFetch: (signal: AbortSignal) => Promise<Response>,
  opts?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<Response>;

export function readStreamWithIdleTimeout<T = Uint8Array>(
  reader: StreamReaderLike<T>,
  onChunk: (value: T) => unknown,
  opts?: { idleTimeoutMs?: number; signal?: AbortSignal },
): Promise<void>;

export interface ChatOutboxEntry {
  id: string;
  text: string;
  at: number;
  status: "sending" | "failed";
  errorText?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface GatewayRetryInfo {
  attempt: number;
  totalAttempts: number;
  status?: number;
}

export interface FetchWithGatewayRetryOptions {
  delaysMs?: readonly number[];
  signal?: AbortSignal;
  onRetry?: (info: GatewayRetryInfo) => void;
  sleepImpl?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export function isTransientGatewayError(statusOrErr: unknown): boolean;
export function fetchWithGatewayRetry(
  doFetch: () => Promise<Response>,
  opts?: FetchWithGatewayRetryOptions,
): Promise<Response>;

export function readChatDraft(botId: string, storage?: StorageLike | null): string;
export function writeChatDraft(botId: string, text: string, storage?: StorageLike | null): void;

export function readChatOutbox(botId: string, storage?: StorageLike | null, nowMs?: number): ChatOutboxEntry[];
export function enqueueChatOutbox(
  botId: string,
  input: { id?: string; text: string; at?: number },
  storage?: StorageLike | null,
  nowMs?: number,
): ChatOutboxEntry | null;
export function markChatOutboxFailed(
  botId: string,
  id: string,
  errorText: string,
  storage?: StorageLike | null,
  nowMs?: number,
): void;
export function removeChatOutbox(botId: string, id: string, storage?: StorageLike | null, nowMs?: number): void;
export function clearChatOutbox(botId: string, storage?: StorageLike | null): void;

export function attachServerTrailingRetry<T extends Record<string, unknown>>(
  items: T[],
  messages: ReadonlyArray<{ role?: string; content?: string }>,
): T[];

export function reconcileChatOutbox(
  botId: string,
  opts?: {
    messages?: ReadonlyArray<{ role?: string; content?: string; createdAt?: number }>;
    live?: ReadonlyArray<{ userText?: string }>;
    activeLocalOutboxIds?: readonly string[];
    fallbackErrorText?: string;
  },
  storage?: StorageLike | null,
  nowMs?: number,
): { extraItems: Array<Record<string, unknown>> };
