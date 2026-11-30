import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AntigravityDispatcher,
  LocalBudgetLedger,
  StereoscopicAtlas,
  SugentKnowledgeGraph,
  SugentStewardHostService,
  WebChatImageError,
  parseWebChatImages,
  type AgentApiRunner,
  type AgyCliRunner,
  type AtlasNodeInput,
} from "../src/sugent/index.js";
import { summarizeCall } from "../src/agent/host.js";
import { inboundImages, storeInbound } from "../src/core/runtime.js";
import { eventText, type InboundEvent } from "../src/core/types.js";
import {
  extractImageFilesFromTransfer,
  serializePendingImagesForApi,
  splitPersistedInboundImages,
  validatePendingChatImageFiles,
} from "../ui/lib/chat-images.js";

const TINY_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=",
  "base64",
);
const TINY_JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const TINY_GIF_BYTES = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "binary");
const TINY_WEBP_BYTES = Buffer.from("RIFF\x10\x00\x00\x00WEBPVP8 \x04\x00\x00\x00\x00\x00\x00\x00", "binary");

const tempDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeHostService(
  dir: string,
  extra: Partial<ConstructorParameters<typeof SugentStewardHostService>[0]> = {},
): SugentStewardHostService {
  return new SugentStewardHostService({
    dataDir: dir,
    homeDir: dir,
    knowledgeGraph: new SugentKnowledgeGraph(path.join(dir, "kg")),
    localBudgets: new LocalBudgetLedger(dir),
    ...extra,
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Wave P9.4 A1: 54k-scale Atlas fast paths, Web DSH cross-year transcript recall & tool summary labels", () => {
  it("serves large-corpus FTS5 recall and empty-query top-K quickly without scanning every haystack", () => {
    const dir = makeTmpDir("sugent-p9-4-atlas-");
    const atlas = new StereoscopicAtlas(path.join(dir, "atlas"));
    try {
      const bulkNodes: AtlasNodeInput[] = [];
      for (let i = 0; i < 3000; i += 1) {
        bulkNodes.push({
          id: `gemini:takeout:bulk-${i}`,
          plane: i % 10 === 0 ? "domain_work:sugent" : "owner_life",
          stratum: "verified_fact",
          kind: "concept",
          name: `归档笔记 ${i}`,
          summary: `常规历史记录批次 ${i}，涉及系统架构与工程复盘。`,
          tags: ["gemini_takeout"],
        });
      }
      bulkNodes.push({
        id: "rel:gillna-trip",
        plane: "relational:duo",
        stratum: "verified_fact",
        kind: "concept",
        name: "Gillna 紫玥 露营约定",
        summary: "和 gillna 紫玥约定周末去海边露营并复盘星晶日笺。",
        tags: ["gillna", "duo"],
      });
      atlas.applyDelta({ nodes: bulkNodes }, "2026-11-29T00:00:00.000Z");

      const t0 = performance.now();
      const hit = atlas.recallStereoscopic("gillna 紫玥 duo 星晶 日笺 合盘 对话", {
        callerPrincipals: ["sugent_self", "owner:M"],
        maxNodes: 12,
        nowIso: "2026-11-29T12:00:00.000Z",
      });
      const lexMs = performance.now() - t0;
      expect(hit.nodes.some((n) => n.id === "rel:gillna-trip")).toBe(true);
      expect(lexMs).toBeLessThan(120);

      const t1 = performance.now();
      const topEmpty = atlas.recallStereoscopic("", {
        callerPrincipals: ["sugent_self", "owner:M"],
        maxNodes: 24,
        nowIso: "2026-11-29T12:00:00.000Z",
      });
      const emptyMs = performance.now() - t1;
      expect(topEmpty.nodes.length).toBe(24);
      expect(emptyMs).toBeLessThan(120);

      const recentDomain = atlas.listRecentNodes({
        planePrefix: "domain_work",
        strata: ["verified_fact", "crystallized_wisdom"],
        limit: 4,
      });
      expect(recentDomain.length).toBe(4);
      expect(recentDomain.every((n) => n.plane.startsWith("domain_work"))).toBe(true);
    } finally {
      atlas.close();
    }
  });

  it("wires ChatTranscriptRecall into Web DSH recall_memory & recall_chat_history and avoids wasteful portrait rebuilds", async () => {
    const dir = makeTmpDir("sugent-p9-4-dsh-recall-");
    const svc = makeHostService(dir);
    try {
      svc.chatRecall.recordDirectStewardTurn({
        channel: "gemini_app",
        peerId: "owner",
        role: "user",
        content: "上周和 gillna 讨论周末去舟山露营的行程安排",
        createdAtMs: Date.parse("2026-11-20T14:00:00.000Z"),
      });
      svc.chatRecall.recordDirectStewardTurn({
        channel: "weixin",
        peerId: "owner",
        role: "assistant",
        content: "已记录你和紫玥关于舟山露营的讨论要点。",
        createdAtMs: Date.parse("2026-11-20T14:01:00.000Z"),
      });

      const portraitSpy = vi.spyOn(svc, "buildHolisticOwnerPortraitSnapshot");
      const memOut = await svc.executeDshStewardFleetOp({
        botId: "default",
        op: "recall_memory",
        args: { query: "gillna 舟山露营" },
      });
      expect(memOut.ok).toBe(true);
      expect(String(memOut.panoramicRecallText)).toContain("跨渠道历史对话原话命中");
      expect(String(memOut.panoramicRecallText)).toContain("舟山露营");
      expect(portraitSpy).toHaveBeenCalledTimes(0);

      const histOut = await svc.executeDshStewardFleetOp({
        botId: "default",
        op: "recall_chat_history",
        args: { query: "gillna", channel: "all", limit: 10 },
      });
      expect(histOut.ok).toBe(true);
      expect(Number(histOut.totalMatched)).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(histOut.items) && histOut.items.length >= 1).toBe(true);

      // Portrait queries still build the portrait on demand
      const portraitRecall = svc.recallOwnerPanoramicForDsh("你了解我吗");
      expect(portraitRecall.length).toBeGreaterThan(20);
      expect(portraitSpy).toHaveBeenCalledTimes(1);
    } finally {
      svc.dispose();
    }
  });

  it("renders clear steward_fleet action summaries in ActivityLog via summarizeCall", () => {
    expect(summarizeCall("steward_fleet", JSON.stringify({ action: "panoramic_portrait" }))).toBe(
      "steward_fleet: panoramic_portrait",
    );
    expect(summarizeCall("steward_fleet", JSON.stringify({ action: "overview" }))).toBe(
      "steward_fleet: overview",
    );
    expect(
      summarizeCall("steward_fleet", JSON.stringify({ action: "recall_memory", query: "gillna 紫玥" })),
    ).toBe("steward_fleet: recall_memory · gillna 紫玥");
    expect(
      summarizeCall(
        "steward_fleet",
        JSON.stringify({ action: "think_tank", subAction: "weekly_brief" }),
      ),
    ).toBe("steward_fleet: think_tank/weekly_brief");
  });
});

describe("Wave P9.4 A2: agentapi stderr diagnostics, quiet-hours deferral & local-to-cloud fallback", () => {
  it("surfaces stderr/stdout root causes on agentapi new-conversation and send-message failures", async () => {
    const dir = makeTmpDir("sugent-p9-4-disp-");
    const mockRunner: AgentApiRunner = {
      async getConversationMetadata() {
        return { exists: true, workspaceUris: [`file://${dir}`] };
      },
      async sendMessage() {
        return { ok: false, exitCode: 1, stderr: "dial unix /tmp/antigravity.sock: connection refused" };
      },
      async newConversation() {
        return { exitCode: 1, stderr: "spawn agentapi ENOENT: desktop bridge not running" };
      },
    };
    const dispatcher = new AntigravityDispatcher({
      runner: mockRunner,
      allowedWorkspaceRoots: [dir],
    });
    const newRes = await dispatcher.startNewSession({
      prompt: "网页对话框支持粘贴图片",
      workspacePath: dir,
    });
    expect(newRes.ok).toBe(false);
    expect(newRes.errorCode).toBe("AGENTAPI_FAILED");
    expect(newRes.message).toContain("agentapi new-conversation 退出码 1");
    expect(newRes.message).toContain("desktop bridge not running");

    const sendRes = await dispatcher.resumeSession({
      conversationId: "11111111-1111-4111-8111-111111111111",
      content: "继续",
    });
    expect(sendRes.ok).toBe(false);
    expect(sendRes.errorCode).toBe("AGENTAPI_FAILED");
    expect(sendRes.message).toContain("connection refused");
  });

  it("defers failed edge command notices during quiet hours into morningDigestQueue instead of dropping them", async () => {
    const dir = makeTmpDir("sugent-p9-4-quiet-ack-");
    const svc = makeHostService(dir, {
      nowIso: () => "2026-11-29T23:30:00.000Z",
      remoteLauncherAvailable: false,
    });
    try {
      svc.setQuietHours(true);
      const cmd = svc.edgeHub.enqueueCommand({
        targetNodeId: "local-mac",
        action: "dispatch_antigravity_new",
        title: "网页对话框粘贴图片",
        prompt: "支持 Ctrl+V 贴图",
        executionTarget: "local_antigravity",
      });
      const ack = await svc.handleEdgeCommandAck(cmd.id, {
        nodeId: "local-mac",
        status: "failed",
        summary: "agentapi new-conversation 退出码 1：socket refused",
      });
      expect(ack.ok).toBe(true);
      expect(ack.shouldPushNow).toBe(false);
      expect(ack.deferredToMorning).toBe(true);

      const morning = svc.drainMorning({ nextDateKey: "2026-11-30" });
      expect(morning.emitNow.some((c) => c.title.includes("网页对话框粘贴图片"))).toBe(true);
      expect(morning.emitNow.some((c) => c.threeLineBody[0].includes("socket refused"))).toBe(true);
    } finally {
      svc.dispose();
    }
  });

  it("automatically falls back to Antigravity Remote cloud sandbox on clean-repo local agentapi failure and protects dirty repos", async () => {
    const dir = makeTmpDir("sugent-p9-4-cloud-fallback-");
    const agyCalls: Array<Record<string, unknown>> = [];
    const mockAgy: AgyCliRunner = {
      async runAgySession(params) {
        agyCalls.push({ ...params });
        return {
          ok: true,
          exitCode: 0,
          launchedAsync: true,
          conversationId: "99999999-9999-4999-8999-999999999999",
          stdout: "Created conversation 99999999-9999-4999-8999-999999999999",
          stderr: "",
        };
      },
    };
    const svc = makeHostService(dir, {
      agyRunner: mockAgy,
      remoteLauncherAvailable: true,
    });
    try {
      // 1. Clean repo -> auto fallback to cloud sandbox
      svc.ingestEdgeNodePulse({
        nodeId: "local-mac",
        projects: [
          {
            projectKey: "github:ldc861117/sugent",
            displayName: "sugent",
            status: "idle",
            gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false },
          },
        ],
      });
      const cleanCmd = svc.edgeHub.enqueueCommand({
        targetNodeId: "local-mac",
        action: "dispatch_antigravity_new",
        title: "网页对话框粘贴图片",
        prompt: "实现 Ctrl+V 粘贴截图上传",
        projectKey: "github:ldc861117/sugent",
        workspaceHint: "sugent",
        executionTarget: "local_antigravity",
      });
      const fallbackAck = await svc.handleEdgeCommandAck(cleanCmd.id, {
        nodeId: "local-mac",
        status: "failed",
        summary: "agentapi new-conversation 退出码 1：socket refused",
      });
      expect(fallbackAck.ok).toBe(true);
      expect(fallbackAck.fallbackLaunched).toBe(true);
      expect(fallbackAck.fallbackCommandId).toBeTruthy();
      expect(fallbackAck.ownerNotifyText).toContain("已自动改走云端沙盒接力重派");
      expect(agyCalls.length).toBe(1);
      expect(agyCalls[0]!.remoteAgent).toBe(true);

      // 2. Dirty local repo -> skip auto fallback to protect local unpushed work
      svc.ingestEdgeNodePulse({
        nodeId: "local-mac",
        projects: [
          {
            projectKey: "github:ldc861117/sugent",
            displayName: "sugent",
            status: "idle",
            gitSync: { branch: "main", dirtyCount: 3, aheadCount: 1, behindCount: 0, needsAttention: true },
          },
        ],
      });
      const dirtyCmd = svc.edgeHub.enqueueCommand({
        targetNodeId: "local-mac",
        action: "dispatch_antigravity_new",
        title: "修复本机未推分支",
        prompt: "继续本地修改",
        projectKey: "github:ldc861117/sugent",
        workspaceHint: "sugent",
        executionTarget: "local_antigravity",
      });
      const dirtyAck = await svc.handleEdgeCommandAck(dirtyCmd.id, {
        nodeId: "local-mac",
        status: "failed",
        summary: "agentapi new-conversation 退出码 1：socket refused",
      });
      expect(dirtyAck.fallbackLaunched).toBe(false);
      expect(dirtyAck.fallbackSkippedReason).toBe("LOCAL_DIRTY_OR_UNPUSHED");
      expect(dirtyAck.ownerNotifyText).toContain("未推送改动");
      expect(agyCalls.length).toBe(1);
    } finally {
      svc.dispose();
    }
  });
});

describe("Wave P9.4 A3: Web Chat image paste/upload validation, storage & frontend helpers", () => {
  it("validates PNG/JPEG/GIF/WebP images strictly by MIME + magic bytes and rejects SVG/spoofed/oversized inputs", () => {
    const parsed = parseWebChatImages([
      { mimeType: "image/png", data: TINY_PNG_BYTES.toString("base64"), name: "shot.png" },
      { dataUrl: `data:image/jpeg;base64,${TINY_JPEG_BYTES.toString("base64")}`, name: "a/b/../photo.jpg" },
      { mime: "image/gif", data: TINY_GIF_BYTES.toString("base64") },
      { mimeType: "image/webp", data: TINY_WEBP_BYTES.toString("base64") },
    ]);
    expect(parsed.length).toBe(4);
    expect(parsed[0]!.mime).toBe("image/png");
    expect(parsed[1]!.name).toBe("photo.jpg");
    expect(parsed[3]!.mime).toBe("image/webp");

    // Reject > 4 images
    expect(() =>
      parseWebChatImages(Array.from({ length: 5 }, () => ({ mimeType: "image/png", data: TINY_PNG_BYTES.toString("base64") }))),
    ).toThrow(WebChatImageError);

    // Reject SVG
    expect(() =>
      parseWebChatImages([{ mimeType: "image/svg+xml", data: Buffer.from("<svg/>").toString("base64") }]),
    ).toThrow(WebChatImageError);

    // Reject spoofed magic bytes
    expect(() =>
      parseWebChatImages([{ mimeType: "image/png", data: Buffer.from("not a png at all").toString("base64") }]),
    ).toThrow(WebChatImageError);
  });

  it("integrates parsed web images seamlessly with BotRuntime storeInbound + inboundImages + eventText", () => {
    const ws = makeTmpDir("sugent-p9-4-ws-");
    const parsed = parseWebChatImages([{ mimeType: "image/png", data: TINY_PNG_BYTES.toString("base64"), name: "clip.png" }]);
    const ev: InboundEvent = {
      id: "ev-1",
      channel: "web",
      botId: "default",
      conversation: { kind: "dm", id: "console" },
      sender: { id: "owner", name: "控制台" },
      parts: [
        { type: "text", text: "看看这张截图里的问题" },
        { type: "image", data: parsed[0]!.data, mime: parsed[0]!.mime, name: parsed[0]!.name },
      ],
      replyHandle: {},
      receivedAt: Date.now(),
    };
    storeInbound(ws, ev, new Date("2026-11-29T16:00:00.000Z"));
    const inline = inboundImages(ev);
    expect(inline.length).toBe(1);
    expect(inline[0]!.mimeType).toBe("image/png");
    const persistedText = eventText(ev);
    expect(persistedText).toContain("看看这张截图里的问题");
    expect(persistedText).toMatch(/inbox\/\d{8}-\d{6}-[0-9a-f]{6}\.png/);

    const split = splitPersistedInboundImages(persistedText);
    expect(split.text).toBe("看看这张截图里的问题");
    expect(split.inboundImagePaths.length).toBe(1);
    expect(fs.existsSync(path.join(ws, split.inboundImagePaths[0]!))).toBe(true);
  });

  it("extracts clipboard images, enforces client limits, and strips data URL prefixes in ui/lib/chat-images.js", () => {
    const fakePng = { type: "image/png", size: 2048, name: "paste.png" };
    const fakeSvg = { type: "image/svg+xml", size: 256, name: "bad.svg" };
    const fakeHuge = { type: "image/jpeg", size: 12 * 1024 * 1024, name: "huge.jpg" };

    const extracted = extractImageFilesFromTransfer({
      items: [
        { kind: "file", type: "image/png", getAsFile: () => fakePng },
        { kind: "file", type: "image/svg+xml", getAsFile: () => fakeSvg },
      ],
    });
    expect(extracted).toEqual([fakePng]);

    const checked = validatePendingChatImageFiles([fakePng, fakeSvg, fakeHuge], 3);
    expect(checked.accepted.length).toBe(1);
    expect(checked.rejected.map((r) => r.reason)).toEqual(["unsupported_type", "too_large"]);

    const serialized = serializePendingImagesForApi([
      { mimeType: "image/png", dataUrl: `data:image/png;base64,${TINY_PNG_BYTES.toString("base64")}`, name: "paste.png" },
    ]);
    expect(serialized).toEqual([
      { mimeType: "image/png", data: TINY_PNG_BYTES.toString("base64"), name: "paste.png" },
    ]);
  });
});

describe("Wave P9.4 A4: Prompt hygiene and LLM proxy headers timeout contract", () => {
  it("forbids leaking internal jargon and unsolicited overview piggybacking in buildOwnerAgentBrief", () => {
    const dir = makeTmpDir("sugent-p9-4-brief-");
    const svc = makeHostService(dir);
    try {
      const brief = svc.buildOwnerAgentBrief();
      expect(brief).toContain("recall_chat_history");
      expect(brief).toContain("表达自然度铁律");
      expect(brief).toContain("不要顺手调用 `overview`");
      expect(brief).not.toContain("回环桥");
    } finally {
      svc.dispose();
    }
  });

  it("includes configurable headers timeout guard in src/agent/bridge.ts", () => {
    const bridgeSrc = fs.readFileSync(path.join(process.cwd(), "src/agent/bridge.ts"), "utf8");
    expect(bridgeSrc).toContain("SUGENT_LLM_HEADERS_TIMEOUT_MS");
    expect(bridgeSrc).toContain("clearTimeout(headersTimer)");
  });
});
