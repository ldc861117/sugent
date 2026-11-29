import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  LocalBudgetLedger,
  OpsBridgeClient,
  SugentKnowledgeGraph,
  SugentStewardHostService,
} from "../src/sugent/index.js";

const tmpDirs: string[] = [];
function makeTmp(prefix = "sugent-p32-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function buildMockOpsFetch(opts: { online?: boolean } = {}) {
  let online = opts.online !== false;
  const sparks: Array<Record<string, unknown>> = [];
  const proposals: Array<Record<string, unknown>> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    if (!online) throw new Error("ECONNREFUSED mock ops offline");
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (url.endsWith("/api/ops/node/auth")) {
      return new Response(JSON.stringify({ ok: true, bridgeJwt: "jwt-mock-1", expiresInSeconds: 3600 }), { status: 200 });
    }
    if (url.endsWith("/api/ops/bridge/sparks") && init?.method === "POST") {
      const sp = { id: String(body.id || `SPK-${sparks.length + 1}`), status: "spark", ...body };
      sparks.unshift(sp);
      return new Response(JSON.stringify({ ok: true, spark: sp }), { status: 200 });
    }
    if (url.endsWith("/api/ops/bridge/sparks") && init?.method === "GET") {
      return new Response(JSON.stringify({ ok: true, sparks, weeklyBrief: { totalActiveSparks: sparks.length } }), { status: 200 });
    }
    if (url.includes("/api/ops/bridge/sparks/") && init?.method === "POST") {
      const id = decodeURIComponent(url.split("/api/ops/bridge/sparks/")[1] || "");
      const sp = sparks.find((x) => x.id === id);
      if (!sp) return new Response(JSON.stringify({ ok: false }), { status: 404 });
      Object.assign(sp, body);
      return new Response(JSON.stringify({ ok: true, spark: sp }), { status: 200 });
    }
    if (url.endsWith("/api/ops/bridge/canon/propose")) {
      const prop = {
        id: `CP-${proposals.length + 1}`,
        kind: body.kind || "insight_essay",
        slug: body.slug || "mock-slug",
        title: body.title,
        confirmHash: "hash1234",
        diffText: `+++ ${body.title}`,
        redactionWarnings: [],
        status: "pending",
      };
      proposals.unshift(prop);
      return new Response(JSON.stringify({ ok: true, proposal: prop, confirmHash: prop.confirmHash, diffText: prop.diffText, redactionWarnings: [] }), { status: 200 });
    }
    if (url.endsWith("/api/ops/bridge/canon/publish")) {
      const prop = proposals.find((p) => p.slug === body.slug || p.id === body.proposalId);
      if (!prop || body.ownerConfirmedHash !== prop.confirmHash) {
        return new Response(JSON.stringify({ ok: false, errorCode: "confirm_hash_mismatch" }), { status: 400 });
      }
      prop.status = "published";
      const pathUrl = prop.kind === "tombstone" ? `/insights#tombstone-${prop.slug}` : `/insights/${prop.slug}`;
      return new Response(JSON.stringify({ ok: true, publishedUrl: pathUrl, at: "2026-11-29T14:00:00Z" }), { status: 200 });
    }
    if (url.includes("/api/ops/bridge/steward-pending")) {
      return new Response(JSON.stringify({ ok: true, projects: [], pendingInbox: [], topicSparks: sparks, pendingCanonProposals: proposals }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  return { fetchFn, sparks, proposals, setOnline: (v: boolean) => { online = v; } };
}

function createHost(dataDir: string, homeDir: string, opsBridge?: OpsBridgeClient) {
  return new SugentStewardHostService({
    dataDir,
    homeDir,
    knowledgeGraph: new SugentKnowledgeGraph(dataDir),
    localBudgets: new LocalBudgetLedger(dataDir),
    ...(opsBridge ? { opsBridge } : {}),
  });
}

describe("P3.2 Topic Sparks & Live Canon Publishing Pipeline", () => {
  it("replaces LocalDiffCanonPublisher with OpsBridgeCanonPublisher and runs capture -> weekly brief -> propose -> hash publish across DSH & Gemini MCP", async () => {
    const dataDir = makeTmp("p32-data-");
    const homeDir = makeTmp("p32-home-");
    const mock = buildMockOpsFetch();
    const opsBridge = new OpsBridgeClient({
      baseUrl: "https://andylyu.com",
      nodeToken: "mock-node-token",
      nodeId: "local-mac",
      fetchImpl: mock.fetchFn,
    });
    const host = createHost(dataDir, homeDir, opsBridge);
    expect(host.canonPublisher.publisherId).toBe("ops-bridge-canon-publisher");

    const grpBlock = await host.executeDshStewardFleetOp({ isGroup: true, op: "think_tank", args: { subAction: "weekly_brief" } });
    expect(grpBlock.ok).toBe(false);
    expect(grpBlock.errorCode).toBe("OWNER_PRIVATE_ONLY");

    const piiBlock = await host.executeDshStewardFleetOp({
      isGroup: false,
      op: "think_tank",
      args: { subAction: "capture_spark", title: "personal_life 家庭住址" },
    });
    expect(piiBlock.ok).toBe(false);
    expect(piiBlock.errorCode).toBe("PERSONAL_LIFE_BLOCKED");

    const dshCap = await host.executeDshStewardFleetOp({
      isGroup: false,
      op: "think_tank",
      args: {
        subAction: "capture_spark",
        title: "多跳无护栏 Agent 99% 单步准确率仍会净亏损",
        counterIntuitiveHook: "错单赔率 1000:1 时必须人机擒纵落锁",
        evidenceAnchor: "来自 /Users/andy/secret/ledger.md 实测记录与 sk-livekey1234567890",
        targetKind: "insight_essay",
      },
    });
    expect(dshCap.ok).toBe(true);
    expect(dshCap.syncedToOps).toBe(true);
    expect(JSON.stringify(mock.sparks)).not.toContain("/Users/andy/");
    expect(JSON.stringify(mock.sparks)).not.toContain("sk-livekey1234567890");
    const sparkId = (dshCap.spark as { id: string }).id;

    const gemOut = await host.geminiMcpServer.callTool("sugent_save_conversation_insight", {
      title: "群聊全量灌库必然翻车",
      summary: "跨上下文泄露客户底价是结构性硬伤",
      artifact_markdown: "一线交付踩坑教训：必须安全信封物理隔离",
      capture_as_topic_spark: true,
      target_kind: "tombstone",
    });
    expect(gemOut.ok).toBe(true);
    expect((gemOut.topicSparkResult as { ok: boolean })?.ok).toBe(true);

    const brief = await host.executeThinkTankOp("weekly_brief", { limit: 6 });
    expect(brief.ok).toBe(true);
    expect(String(brief.weeklyMemorialText)).toContain("本周智库选题奏折");
    expect((brief.candidates as unknown[]).length).toBe(2);

    const prop = await host.executeThinkTankOp("propose_draft", {
      sparkId,
      targetKind: "insight_essay",
      slug: "oring-99pct-essay",
      title: "多跳无护栏 Agent 99% 单步准确率仍会净亏损",
      markdownBody: "O-Ring 连乘与报童分位数实盘拆解",
      carbonVerdict: "高赔率工位必须人工落锁",
    });
    expect(prop.ok).toBe(true);
    expect(prop.confirmHash).toBe("hash1234");
    expect(prop.opsReviewUrl).toBe("https://andylyu.com/ops/cms");

    const badPub = await host.executeThinkTankOp("publish_confirmed", { slug: "oring-99pct-essay", ownerConfirmedHash: "wrong" });
    expect(badPub.ok).toBe(false);
    expect(badPub.errorCode).toBe("PUBLISH_REJECTED");
    const pub = await host.executeThinkTankOp("publish_confirmed", { slug: "oring-99pct-essay", ownerConfirmedHash: "hash1234" });
    expect(pub.ok).toBe(true);
    expect(pub.publishedUrl).toBe("https://andylyu.com/insights/oring-99pct-essay");
    host.dispose();
  });

  it("stages Topic Sparks locally with 0o600 when offline and flushes to /ops automatically upon reconnect", async () => {
    const dataDir = makeTmp("p32-off-data-");
    const homeDir = makeTmp("p32-off-home-");
    const mock = buildMockOpsFetch({ online: false });
    const opsBridge = new OpsBridgeClient({
      baseUrl: "https://andylyu.com",
      nodeToken: "mock-node-token",
      nodeId: "local-mac",
      fetchImpl: mock.fetchFn,
    });
    const host = createHost(dataDir, homeDir, opsBridge);

    const offCap = await host.executeThinkTankOp("capture_spark", {
      subAction: "capture_spark",
      title: "离线合盖舱期间捕获的反常识灵感",
      counterIntuitiveHook: "离线也能先落盘 0o600，联网自动冲刷",
      targetKind: "tombstone",
    });
    expect(offCap.ok).toBe(true);
    expect(offCap.stagedLocally).toBe(true);

    const stagedPath = path.join(dataDir, "sugent-stewardship", "think-tank-sparks-and-drafts.json");
    expect(fs.existsSync(stagedPath)).toBe(true);
    if (process.platform !== "win32") {
      expect(fs.statSync(stagedPath).mode & 0o777).toBe(0o600);
    }

    mock.setOnline(true);
    const refRes = await host.refreshRemoteOpsSnapshot();
    expect(refRes.ok).toBe(true);
    expect(mock.sparks.length).toBe(1);
    expect(mock.sparks[0]?.title).toBe("离线合盖舱期间捕获的反常识灵感");
    host.dispose();
  });
});
