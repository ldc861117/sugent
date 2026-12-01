import crypto from "node:crypto";
import type { AtlasKvStorePort } from "./stereoscopic-atlas.js";

export const PRIMARY_WEB_THREAD_ID = "console";
export const WEB_DIALOG_THREADS_KV_NS = "web_dialog_threads";
export const WEB_DIALOG_THREADS_KV_KEY = "v1";

export interface DialogThreadMeta {
  threadId: string;
  botId: string;
  title: string;
  autoTitled: boolean;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
  deletedAt?: number;
  linkedDecisionId?: string;
  linkedDecisionTitle?: string;
}

export interface WebDialogThreadView {
  threadId: string;
  conversationId: string;
  botId: string;
  title: string;
  isPrimary: boolean;
  autoTitled: boolean;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
  linkedDecisionId?: string;
  linkedDecisionTitle?: string;
  messageCount: number;
  lastMessage: string;
  working: boolean;
  pendingCount: number;
}

export interface WebDialogStorePort {
  ensureConversation(
    botId: string,
    channel: string,
    peerId: string,
    title?: string,
    kind?: "dm" | "group",
  ): { id: string; botId: string; channel: string; peerId: string; title: string; updatedAt: number };
  listConversations(botId?: string): Array<{
    id: string;
    botId: string;
    channel: string;
    peerId: string;
    title: string;
    updatedAt: number;
    messageCount: number;
    lastMessage: string;
  }>;
  getConversation(id: string): {
    id: string;
    botId: string;
    channel: string;
    peerId: string;
    title: string;
    model: string;
    updatedAt: number;
  } | undefined;
}

export function isUserWebThreadId(threadId: string | undefined | null): boolean {
  const id = String(threadId ?? "").trim();
  return id === PRIMARY_WEB_THREAD_ID || /^dlg-[a-zA-Z0-9_-]{1,60}$/.test(id);
}

export function normalizeWebThreadId(threadId?: string | null): string {
  const clean = String(threadId ?? "").trim();
  if (!clean || clean === PRIMARY_WEB_THREAD_ID) return PRIMARY_WEB_THREAD_ID;
  if (isUserWebThreadId(clean)) return clean;
  throw new Error(`Invalid web dialog threadId: ${clean}`);
}

export function webConversationId(
  botId: string,
  threadId?: string | null,
): { threadId: string; conversationId: string } {
  const resolved = normalizeWebThreadId(threadId);
  return { threadId: resolved, conversationId: `${botId}:web:${resolved}` };
}

export function deriveDialogTitleFromText(text: string): string {
  const clean = String(text ?? "")
    .replace(/^\/[a-z0-9_-]+\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "新议题";
  return clean.length > 26 ? `${clean.slice(0, 25)}…` : clean;
}

interface PersistedDialogState {
  threads: Record<string, DialogThreadMeta>;
}

export class WebDialogThreadRegistry {
  private storePort?: WebDialogStorePort;

  constructor(
    private readonly kv: AtlasKvStorePort,
    storePort?: WebDialogStorePort,
    private readonly nowFn: () => number = () => Date.now(),
  ) {
    this.storePort = storePort;
  }

  attachStore(storePort: WebDialogStorePort): void {
    this.storePort = storePort;
  }

  private keyOf(botId: string, threadId: string): string {
    return `${botId}:web:${threadId}`;
  }

  private loadState(): PersistedDialogState {
    const rec = this.kv.getKvRecord<Partial<PersistedDialogState>>(
      WEB_DIALOG_THREADS_KV_NS,
      WEB_DIALOG_THREADS_KV_KEY,
    );
    const raw = rec?.payload?.threads;
    if (!raw || typeof raw !== "object") return { threads: {} };
    return { threads: { ...raw } };
  }

  private saveState(state: PersistedDialogState): void {
    const nowIso = new Date(this.nowFn()).toISOString();
    this.kv.upsertKvRecord(
      WEB_DIALOG_THREADS_KV_NS,
      WEB_DIALOG_THREADS_KV_KEY,
      state,
      nowIso,
      false,
    );
  }

  getMeta(botId: string, threadId: string): DialogThreadMeta | undefined {
    const clean = normalizeWebThreadId(threadId);
    return this.loadState().threads[this.keyOf(botId, clean)];
  }

  mapActiveThreadsByDecision(
    botId: string,
  ): Map<string, { threadId: string; conversationId: string; title: string }> {
    const cleanBot = String(botId || "default").trim() || "default";
    const state = this.loadState();
    const out = new Map<string, { threadId: string; conversationId: string; title: string }>();
    for (const m of Object.values(state.threads)) {
      if (m.botId !== cleanBot || !m.linkedDecisionId || m.archivedAt || m.deletedAt) continue;
      out.set(m.linkedDecisionId, {
        threadId: m.threadId,
        conversationId: this.keyOf(cleanBot, m.threadId),
        title: m.title,
      });
    }
    return out;
  }

  findThreadByDecision(botId: string, decisionId: string): WebDialogThreadView | undefined {
    const cleanDecision = String(decisionId ?? "").trim();
    if (!cleanDecision) return undefined;
    const hit = this.mapActiveThreadsByDecision(botId).get(cleanDecision);
    if (!hit) return undefined;
    return this.listThreads(botId, { includeArchived: true }).find((t) => t.threadId === hit.threadId);
  }

  createThread(input: {
    botId: string;
    threadId?: string;
    title?: string;
    linkedDecisionId?: string;
    linkedDecisionTitle?: string;
  }): WebDialogThreadView {
    const botId = String(input.botId || "default").trim() || "default";
    const now = this.nowFn();
    const requested = typeof input.threadId === "string" ? input.threadId.trim() : "";
    if (requested && !/^dlg-[a-zA-Z0-9_-]{3,60}$/.test(requested)) {
      throw new Error(`Invalid web dialog threadId: ${requested}`);
    }
    const threadId = requested || `dlg-${now.toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
    const key = this.keyOf(botId, threadId);
    const state = this.loadState();
    const existing = state.threads[key];
    if (existing && !existing.deletedAt) {
      this.storePort?.ensureConversation(botId, "web", threadId, existing.title, "dm");
      return this.toView(existing);
    }
    const rawTitle = String(input.title ?? "").trim();
    const title = rawTitle || (input.linkedDecisionTitle ? `研讨：${input.linkedDecisionTitle.slice(0, 22)}` : "新议题");
    const autoTitled = !rawTitle && !input.linkedDecisionTitle;
    const meta: DialogThreadMeta = {
      threadId,
      botId,
      title,
      autoTitled,
      createdAt: now,
      updatedAt: now,
      ...(input.linkedDecisionId ? { linkedDecisionId: input.linkedDecisionId } : {}),
      ...(input.linkedDecisionTitle ? { linkedDecisionTitle: input.linkedDecisionTitle } : {}),
    };
    state.threads[key] = meta;
    this.saveState(state);
    this.storePort?.ensureConversation(botId, "web", threadId, title, "dm");
    return this.toView(meta);
  }

  recordUserMessage(botId: string, threadId: string, text: string): void {
    const resolved = normalizeWebThreadId(threadId);
    const now = this.nowFn();
    const state = this.loadState();
    const key = this.keyOf(botId, resolved);
    let meta = state.threads[key];
    if (!meta) {
      meta = {
        threadId: resolved,
        botId,
        title: resolved === PRIMARY_WEB_THREAD_ID ? "主对话" : deriveDialogTitleFromText(text),
        autoTitled: resolved !== PRIMARY_WEB_THREAD_ID,
        createdAt: now,
        updatedAt: now,
      };
    } else {
      meta.updatedAt = Math.max(meta.updatedAt, now);
      delete meta.deletedAt;
      if (resolved !== PRIMARY_WEB_THREAD_ID && meta.autoTitled && text.trim() && !text.trim().startsWith("/")) {
        meta.title = deriveDialogTitleFromText(text);
        meta.autoTitled = false;
      }
    }
    state.threads[key] = meta;
    this.saveState(state);
    this.storePort?.ensureConversation(botId, "web", resolved, meta.title, "dm");
  }

  updateThread(
    botId: string,
    threadId: string,
    patch: { title?: string; archived?: boolean },
  ): WebDialogThreadView | undefined {
    const resolved = normalizeWebThreadId(threadId);
    const state = this.loadState();
    const key = this.keyOf(botId, resolved);
    const existing = state.threads[key] ?? (resolved === PRIMARY_WEB_THREAD_ID
      ? {
          threadId: resolved,
          botId,
          title: "主对话",
          autoTitled: false,
          createdAt: this.nowFn(),
          updatedAt: this.nowFn(),
        }
      : undefined);
    if (!existing || existing.deletedAt) return undefined;
    const now = this.nowFn();
    const next: DialogThreadMeta = {
      ...existing,
      updatedAt: now,
      ...(typeof patch.title === "string" && patch.title.trim()
        ? { title: patch.title.trim().slice(0, 60), autoTitled: false }
        : {}),
      ...(patch.archived === true && resolved !== PRIMARY_WEB_THREAD_ID
        ? { archivedAt: now }
        : patch.archived === false
          ? { archivedAt: undefined }
          : {}),
    };
    state.threads[key] = next;
    this.saveState(state);
    return this.listThreads(botId, { includeArchived: true }).find((t) => t.threadId === resolved);
  }

  deleteThread(
    botId: string,
    threadId: string,
    onCleanupConv?: (conversationId: string) => void,
  ): boolean {
    const resolved = normalizeWebThreadId(threadId);
    if (resolved === PRIMARY_WEB_THREAD_ID) return false;
    const state = this.loadState();
    const key = this.keyOf(botId, resolved);
    const existing = state.threads[key];
    const conv = this.storePort?.getConversation(key);
    if (!existing && !conv) return false;
    const now = this.nowFn();
    state.threads[key] = {
      ...(existing ?? {
        threadId: resolved,
        botId,
        title: conv?.title || "已删除议题",
        autoTitled: false,
        createdAt: now,
      }),
      updatedAt: now,
      deletedAt: now,
    };
    this.saveState(state);
    onCleanupConv?.(key);
    return true;
  }

  listThreads(
    botId: string,
    opts?: {
      includeArchived?: boolean;
      busyConversations?: ReadonlySet<string>;
      pendingByConv?: ReadonlyMap<string, number>;
    },
  ): WebDialogThreadView[] {
    const cleanBot = String(botId || "default").trim() || "default";
    const state = this.loadState();
    const convs = this.storePort?.listConversations(cleanBot) ?? [];
    const convByPeer = new Map<string, (typeof convs)[number]>();
    for (const c of convs) {
      if (c.channel === "web" && isUserWebThreadId(c.peerId)) {
        convByPeer.set(c.peerId, c);
      }
    }
    const metaByThread = new Map<string, DialogThreadMeta>();
    for (const m of Object.values(state.threads)) {
      if (m.botId === cleanBot) metaByThread.set(m.threadId, m);
    }
    const allThreadIds = new Set<string>([PRIMARY_WEB_THREAD_ID]);
    for (const tid of convByPeer.keys()) allThreadIds.add(tid);
    for (const [tid, m] of metaByThread.entries()) {
      if (!m.deletedAt) allThreadIds.add(tid);
    }

    const out: WebDialogThreadView[] = [];
    for (const tid of allThreadIds) {
      const meta = metaByThread.get(tid);
      if (meta?.deletedAt && tid !== PRIMARY_WEB_THREAD_ID) continue;
      if (!opts?.includeArchived && meta?.archivedAt && tid !== PRIMARY_WEB_THREAD_ID) continue;
      const conv = convByPeer.get(tid);
      const isPrimary = tid === PRIMARY_WEB_THREAD_ID;
      const fallbackTitle = isPrimary ? "主对话" : conv?.title || "新议题";
      const view = this.toView(
        meta ?? {
          threadId: tid,
          botId: cleanBot,
          title: fallbackTitle,
          autoTitled: false,
          createdAt: conv?.updatedAt ?? this.nowFn(),
          updatedAt: conv?.updatedAt ?? this.nowFn(),
        },
        conv,
        opts,
      );
      out.push(view);
    }
    out.sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
    return out;
  }

  private toView(
    meta: DialogThreadMeta,
    conv?: {
      id: string;
      updatedAt: number;
      messageCount: number;
      lastMessage: string;
    },
    opts?: {
      busyConversations?: ReadonlySet<string>;
      pendingByConv?: ReadonlyMap<string, number>;
    },
  ): WebDialogThreadView {
    const conversationId = this.keyOf(meta.botId, meta.threadId);
    const isPrimary = meta.threadId === PRIMARY_WEB_THREAD_ID;
    return {
      threadId: meta.threadId,
      conversationId,
      botId: meta.botId,
      title: meta.title || (isPrimary ? "主对话" : "新议题"),
      isPrimary,
      autoTitled: meta.autoTitled,
      createdAt: meta.createdAt,
      updatedAt: Math.max(meta.updatedAt, conv?.updatedAt ?? 0),
      ...(meta.archivedAt ? { archivedAt: meta.archivedAt } : {}),
      ...(meta.linkedDecisionId ? { linkedDecisionId: meta.linkedDecisionId } : {}),
      ...(meta.linkedDecisionTitle ? { linkedDecisionTitle: meta.linkedDecisionTitle } : {}),
      messageCount: conv?.messageCount ?? 0,
      lastMessage: conv?.lastMessage ?? "",
      working: Boolean(opts?.busyConversations?.has(conversationId)),
      pendingCount: opts?.pendingByConv?.get(conversationId) ?? 0,
    };
  }
}
