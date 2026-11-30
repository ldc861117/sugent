import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  attachServerTrailingRetry,
  CHAT_DRAFT_KEY_PREFIX,
  CHAT_OUTBOX_KEY_PREFIX,
  clearChatOutbox,
  DEFAULT_SSE_IDLE_TIMEOUT_MS,
  DEFAULT_STREAM_CONNECT_TIMEOUT_MS,
  enqueueChatOutbox,
  fetchWithGatewayRetry,
  fetchWithTimeout,
  isSseStreamStalledError,
  isTransientGatewayError,
  markChatOutboxFailed,
  readChatDraft,
  readChatOutbox,
  readStreamWithIdleTimeout,
  reconcileChatOutbox,
  removeChatOutbox,
  SseStreamStalledError,
  writeChatDraft,
  type StorageLike,
} from "../ui/lib/chat-outbox.js";
import { EdgeTentacleRunner } from "../src/sugent/edge-tentacle-hub.js";

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

describe("Sugent Rolling-Restart Shield & Persistent Chat Outbox", () => {
  it("persists composer drafts per bot and clears cleanly when sent", () => {
    const store = makeMemoryStorage();
    expect(readChatDraft("default", store)).toBe("");

    writeChatDraft("default", "我想问一下能力规划", store);
    writeChatDraft("ops-bot", "另一条草稿", store);
    expect(store.getItem(`${CHAT_DRAFT_KEY_PREFIX}default`)).toBe("我想问一下能力规划");
    expect(readChatDraft("default", store)).toBe("我想问一下能力规划");
    expect(readChatDraft("ops-bot", store)).toBe("另一条草稿");

    writeChatDraft("default", "", store);
    expect(readChatDraft("default", store)).toBe("");
    expect(store.getItem(`${CHAT_DRAFT_KEY_PREFIX}default`)).toBeNull();
  });

  it("keeps failed outbox messages across refresh, reuses id on retry, and cleans up after delivery", () => {
    const store = makeMemoryStorage();
    const now = 1_764_385_000_000;
    const entry = enqueueChatOutbox("default", { text: "测试 502 后刷新不丢失" }, store, now)!;
    expect(entry.status).toBe("sending");
    markChatOutboxFailed("default", entry.id, "服务暂时不可达", store, now + 500);

    // Case D: Reload when server never received the message (502 blocked at Nginx)
    const reloaded = reconcileChatOutbox(
      "default",
      {
        messages: [{ role: "user", content: "早前的问候", createdAt: now - 60_000 }],
        live: [],
      },
      store,
      now + 10_000,
    );
    expect(reloaded.extraItems).toHaveLength(2);
    expect(reloaded.extraItems[0]).toMatchObject({ kind: "msg", role: "user", text: "测试 502 后刷新不丢失", outboxId: entry.id });
    expect(reloaded.extraItems[1]).toMatchObject({ kind: "error", retry: "测试 502 后刷新不丢失", outboxId: entry.id, text: "服务暂时不可达" });
    // Retry reuses the same entry id without duplicating storage records
    const retried = enqueueChatOutbox("default", { id: entry.id, text: "测试 502 后刷新不丢失" }, store, now + 11_000)!;
    expect(retried.id).toBe(entry.id);
    expect(readChatOutbox("default", store, now + 11_000)).toHaveLength(1);

    // Case B: Once server records user message + assistant reply, reconciliation cleans outbox
    const delivered = reconcileChatOutbox(
      "default",
      {
        messages: [
          { role: "user", content: "测试 502 后刷新不丢失", createdAt: now + 12_000 },
          { role: "assistant", content: "已收到并处理", createdAt: now + 13_000 },
        ],
        live: [],
      },
      store,
      now + 15_000,
    );
    expect(delivered.extraItems).toEqual([]);
    expect(store.getItem(`${CHAT_OUTBOX_KEY_PREFIX}default`)).toBeNull();

    // Case C: Server persisted user message then died mid-turn (no assistant reply, no live turn) -> error only, no dup user bubble
    const orphan = enqueueChatOutbox("default", { text: "重启前刚落库的问题" }, store, now + 20_000)!;
    const orphanRec = reconcileChatOutbox(
      "default",
      {
        messages: [{ role: "user", content: "重启前刚落库的问题", createdAt: now + 20_100 }],
        live: [],
        fallbackErrorText: "连接中断，点重试",
      },
      store,
      now + 25_000,
    );
    expect(orphanRec.extraItems).toHaveLength(1);
    expect(orphanRec.extraItems[0]).toMatchObject({ kind: "error", retry: "重启前刚落库的问题", outboxId: orphan.id, text: "连接中断，点重试" });
    removeChatOutbox("default", orphan.id, store, now + 26_000);
    clearChatOutbox("default", store);
  });

  it("restores retry action on trailing server-persisted error items", () => {
    const messages = [
      { role: "user", content: "为什么这次模型失败了？", createdAt: 1000 },
      { role: "assistant", content: "⚠️ 上游超时", createdAt: 2000 },
    ];
    const items = [
      { kind: "msg", id: "m1", role: "user", text: "为什么这次模型失败了？", at: 1000 },
      { kind: "error", id: "m2", text: "上游超时", at: 2000 },
    ];
    const patched = attachServerTrailingRetry(items, messages);
    expect(patched[1]).toMatchObject({ kind: "error", retry: "为什么这次模型失败了？" });
  });

  it("rides through transient 502/503 gateway errors without retrying 401/500 and stops on abort", async () => {
    expect(isTransientGatewayError(502)).toBe(true);
    expect(isTransientGatewayError("HTTP 503")).toBe(true);
    expect(isTransientGatewayError(401)).toBe(false);

    let calls = 0;
    const statuses: number[] = [];
    const res = await fetchWithGatewayRetry(
      async () => {
        calls += 1;
        if (calls === 1) return new Response("bad gateway", { status: 502 });
        if (calls === 2) return new Response("unavailable", { status: 503 });
        return new Response("ok", { status: 200 });
      },
      {
        delaysMs: [1, 1, 1],
        sleepImpl: async () => {},
        onRetry: (info) => {
          if (info.status) statuses.push(info.status);
        },
      },
    );
    expect(res.status).toBe(200);
    expect(calls).toBe(3);
    expect(statuses).toEqual([502, 503]);

    let authCalls = 0;
    const authRes = await fetchWithGatewayRetry(
      async () => {
        authCalls += 1;
        return new Response("unauthorized", { status: 401 });
      },
      { delaysMs: [1, 1], sleepImpl: async () => {} },
    );
    expect(authRes.status).toBe(401);
    expect(authCalls).toBe(1);

    const ac = new AbortController();
    await expect(
      fetchWithGatewayRetry(
        async () => new Response("bad gateway", { status: 502 }),
        {
          delaysMs: [100, 100],
          signal: ac.signal,
          onRetry: () => ac.abort(),
        },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("EdgeTentacleRunner rides through 502 -> 502 -> 200 during Watchtower rolling restart", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-edge-502-"));
    try {
      let pulseAttempt = 0;
      let cmdAttempt = 0;
      const runner = new EdgeTentacleRunner({
        hubUrl: "https://example.invalid",
        edgeToken: "edge-test-token",
        nodeId: "local-mac",
        projectsRootDirs: [tmpDir],
        homeDir: tmpDir,
        transientRetryDelaysMs: [1, 1],
        sleepImpl: async () => {},
        fetchImpl: (async (url: string | URL) => {
          const u = String(url);
          if (u.endsWith("/amb/api/steward/edge/pulse")) {
            pulseAttempt += 1;
            if (pulseAttempt <= 2) return new Response("bad gateway", { status: 502 });
            return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
          }
          if (u.includes("/amb/api/steward/edge/commands")) {
            cmdAttempt += 1;
            if (cmdAttempt === 1) return new Response("unavailable", { status: 503 });
            return new Response(JSON.stringify({ ok: true, commands: [] }), { status: 200, headers: { "content-type": "application/json" } });
          }
          return new Response("not found", { status: 404 });
        }) as typeof fetch,
      });

      const cycle = await runner.runCycleOnce();
      expect(cycle.pulseOk).toBe(true);
      expect(cycle.errors).toEqual([]);
      expect(pulseAttempt).toBe(3);
      expect(cmdAttempt).toBe(2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("aborts a half-open silent SSE stream after idleTimeoutMs and cancels the reader", async () => {
    expect(DEFAULT_SSE_IDLE_TIMEOUT_MS).toBeGreaterThanOrEqual(30_000);
    expect(DEFAULT_STREAM_CONNECT_TIMEOUT_MS).toBeGreaterThanOrEqual(15_000);

    let canceled = false;
    let reads = 0;
    const reader = {
      read: () => {
        reads += 1;
        if (reads === 1) {
          return Promise.resolve({ value: new TextEncoder().encode(": keep-alive\n\n"), done: false });
        }
        return new Promise<{ value?: Uint8Array; done: boolean }>(() => {
          /* simulates half-open TCP socket that never yields FIN or data */
        });
      },
      cancel: async () => {
        canceled = true;
      },
    };
    const chunks: string[] = [];
    const dec = new TextDecoder();
    let caught: unknown;
    try {
      await readStreamWithIdleTimeout(
        reader,
        (value) => chunks.push(dec.decode(value, { stream: true })),
        { idleTimeoutMs: 40 },
      );
    } catch (e) {
      caught = e;
    }
    expect(chunks).toEqual([": keep-alive\n\n"]);
    expect(canceled).toBe(true);
    expect(caught).toBeInstanceOf(SseStreamStalledError);
    expect(isSseStreamStalledError(caught)).toBe(true);
    expect(isTransientGatewayError(caught)).toBe(true);
  });

  it("resets the SSE idle timer on every keep-alive chunk and completes normally", async () => {
    const enc = new TextEncoder();
    const parts = [": keep-alive\n\n", ": keep-alive\n\n", 'event: text\ndata: {"text":"ok"}\n\n'];
    let idx = 0;
    const reader = {
      read: () =>
        new Promise<{ value?: Uint8Array; done: boolean }>((resolve) => {
          setTimeout(() => {
            if (idx < parts.length) resolve({ value: enc.encode(parts[idx++]), done: false });
            else resolve({ value: undefined, done: true });
          }, 15);
        }),
      cancel: async () => {},
    };
    const received: string[] = [];
    const dec = new TextDecoder();
    await readStreamWithIdleTimeout(
      reader,
      (value) => received.push(dec.decode(value, { stream: true })),
      { idleTimeoutMs: 50 },
    );
    expect(received.join("")).toContain('"text":"ok"');

    // Early stop when onChunk returns false (e.g. terminal SSE event:done with lost TCP FIN)
    let finCanceled = false;
    let finReads = 0;
    const lostFinReader = {
      read: () => {
        finReads += 1;
        if (finReads === 1) return Promise.resolve({ value: enc.encode('event: done\ndata: {"ok":true}\n\n'), done: false });
        return new Promise<{ value?: Uint8Array; done: boolean }>(() => {});
      },
      cancel: async () => {
        finCanceled = true;
      },
    };
    await readStreamWithIdleTimeout(lostFinReader, () => false, { idleTimeoutMs: 500 });
    expect(finCanceled).toBe(true);
  });

  it("propagates caller AbortSignal cleanly and times out hung pre-header fetch", async () => {
    const ac = new AbortController();
    const hungReader = {
      read: () => new Promise<{ value?: Uint8Array; done: boolean }>(() => {}),
      cancel: async () => {},
    };
    setTimeout(() => ac.abort(), 15);
    await expect(
      readStreamWithIdleTimeout(hungReader, () => {}, { idleTimeoutMs: 500, signal: ac.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });

    let capturedSignal: AbortSignal | undefined;
    await expect(
      fetchWithTimeout(
        (sig) => {
          capturedSignal = sig;
          return new Promise<Response>((_resolve, reject) => {
            sig.addEventListener("abort", () => reject(Object.assign(new Error("Aborted"), { name: "AbortError" })), { once: true });
          });
        },
        { timeoutMs: 30 },
      ),
    ).rejects.toBeInstanceOf(SseStreamStalledError);
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("wires SSE idle watchdog into ui/lib/api.js, ui/screens/chat.js, and GCE compose protection", () => {
    const root = path.resolve(import.meta.dirname, "..");
    const apiSrc = fs.readFileSync(path.join(root, "ui/lib/api.js"), "utf8");
    const chatSrc = fs.readFileSync(path.join(root, "ui/screens/chat.js"), "utf8");
    const composeSrc = fs.readFileSync(path.join(root, "deploy/gce-hub/compose.yml"), "utf8");
    expect(apiSrc).toContain("readStreamWithIdleTimeout");
    expect(apiSrc).toContain("fetchWithTimeout");
    expect(chatSrc).toContain("isSseStreamStalledError");
    expect(composeSrc).toContain("mem_reservation:");
    expect(composeSrc).toContain("oom_score_adj:");
    expect(composeSrc).toContain("cpu_shares:");
  });
});
