import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { ChatTranscriptRecallService } from "../src/sugent/chat-transcript-recall.js";
import { EnvironmentSourceStore } from "../src/sugent/environment-source-manifest.js";
import { buildStoredZipBuffer, importGeminiTakeoutArchive } from "../src/sugent/gemini-takeout-importer.js";
import { LocalBudgetLedger } from "../src/sugent/local-budget.js";
import { runAtlasSleepConsolidation } from "../src/sugent/memory-gardener.js";
import { EpistemicDigestionLoop } from "../src/sugent/silicon-identity-core.js";
import { StereoscopicAtlas } from "../src/sugent/stereoscopic-atlas.js";
import { SugentStewardHostService } from "../src/sugent/steward-host-service.js";

describe("DSH Historical Memory Curation & Envoy Anti-Noise Invariants", () => {
  const dirs: string[] = [];
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
    while (dirs.length > 0) {
      fs.rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  const makeTmp = (prefix: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  };

  it("isolates YouTube/Search Takeout HTML footprints into cold EnvironmentSourceStore without polluting Atlas or Gemini transcripts", () => {
    const dataDir = makeTmp("sugent-hist-data-");
    const zipDir = makeTmp("sugent-hist-zip-");
    const atlas = new StereoscopicAtlas(path.join(dataDir, "atlas"));
    const chatRecall = new ChatTranscriptRecallService({ dataDir, atlas });
    const envSources = new EnvironmentSourceStore({
      db: atlas.getDatabaseHandle(),
      nowMs: () => Date.parse("2026-12-07T04:00:00.000Z"),
    });
    cleanups.push(() => atlas.close());

    const ytHtml = [
      "<html><body>",
      '<div class="outer-cell"><p class="header-cell">YouTube</p>',
      '<div class="content-cell">Watched 20091216天上人間內睡衣秀4MOV<br>Dec 16, 2009, 10:00:00 AM UTC</div></div>',
      '<div class="outer-cell"><p class="header-cell">YouTube</p>',
      '<div class="content-cell">Watched 20091225天上人間耶誕夜內睡衣2人組秀MOV<br>Dec 25, 2009, 10:00:00 AM UTC</div></div>',
      "</body></html>",
    ].join("\n");
    const searchHtml = [
      "<html><body>",
      '<div class="outer-cell"><p class="header-cell">Search</p>',
      '<div class="content-cell">Searched for sqlite fts5 bm25 ranking<br>Nov 20, 2026, 8:00:00 AM UTC</div></div>',
      "</body></html>",
    ].join("\n");
    const geminiHtml = [
      "<html><body>",
      '<div class="outer-cell"><p class="header-cell">Gemini Apps</p>',
      '<div class="content-cell">Prompted 请帮我规划一套适合独立开发者的 Sugent 长期记忆分层方案与架构原则。<br>Dec 1, 2026, 9:00:00 AM UTC<p>建议分三层：原文冷库、摘要索引、与提炼后的 MEMORY.md。</p></div></div>',
      "</body></html>",
    ].join("\n");
    const zipPath = path.join(zipDir, "Takeout.zip");
    fs.writeFileSync(
      zipPath,
      buildStoredZipBuffer([
        { path: "Takeout/YouTube and YouTube Music/history/watch-history.html", content: ytHtml },
        { path: "Takeout/Search/MyActivity.html", content: searchHtml },
        { path: "Takeout/Gemini Apps/MyActivity.html", content: geminiHtml },
      ]),
    );
    const first = importGeminiTakeoutArchive({
      sourcePath: zipPath,
      dataDir,
      atlas,
      chatRecall,
      envSources,
      nowIso: () => "2026-12-07T04:00:00.000Z",
    });
    expect(first.ok).toBe(true);
    expect(first.importedExchanges).toBe(1);
    expect(first.salientAtlasNodesCreated).toBeGreaterThanOrEqual(1);
    expect(first.coldFootprintsIndexed).toBe(3);

    const atlasNodes = atlas.allNodes({ includeSuperseded: true });
    expect(atlasNodes.some((n) => `${n.name} ${n.summary}`.includes("Watched"))).toBe(false);
    expect(atlasNodes.some((n) => `${n.name} ${n.summary}`.includes("Searched for"))).toBe(false);

    const gemTranscripts = chatRecall.recallChatHistory({ channel: "gemini_app", daysBack: 30, ownerOnly: true, limit: 20 });
    expect(gemTranscripts.totalMatched).toBe(2);
    expect(gemTranscripts.items.some((t) => t.snippet.includes("Watched"))).toBe(false);

    const fpHits = envSources.searchColdIndex("天上人間", {
      allowedCompartments: ["personal_memory"],
      sourceId: "google_takeout_footprint",
      limit: 10,
    });
    expect(fpHits.length).toBe(2);

    const second = importGeminiTakeoutArchive({
      sourcePath: zipPath,
      dataDir,
      atlas,
      chatRecall,
      envSources,
      nowIso: () => "2026-12-07T04:01:00.000Z",
    });
    expect(second.ok).toBe(true);
    expect(second.deduplicatedExchanges).toBe(1);
    expect(second.importedExchanges).toBe(0);
    expect(chatRecall.recallChatHistory({ channel: "gemini_app", daysBack: 30, ownerOnly: true, limit: 20 }).totalMatched).toBe(2);
  });

  it("prevents YYYYMMDD/date false numeric conflicts and 4-char CJK prefix syn:* pollution in sleep consolidation", () => {
    const dataDir = makeTmp("sugent-sleep-clean-");
    const atlas = new StereoscopicAtlas(path.join(dataDir, "atlas"));
    const mindLoop = new EpistemicDigestionLoop({ stewardDir: dataDir, atlas, atlasOnly: true });
    cleanups.push(() => atlas.close());

    atlas.applyDelta(
      {
        nodes: [
          {
            id: "gemini:takeout:gem_html_1:ep1",
            plane: "owner_life",
            stratum: "raw_episodic",
            kind: "episode",
            name: "Watched 20091216天上人間內睡衣秀4MOV",
            summary: "Q: Watched 20091216天上人間內睡衣秀4MOV A: wahahaheyhey",
            tags: ["episode", "gemini:takeout:gem_html_1"],
            principalAcl: ["sugent_self", "owner:M"],
            sourceTrust: "llm_inferred",
            reinforcements: 1,
          },
          {
            id: "gemini:takeout:gem_html_2:ep2",
            plane: "owner_life",
            stratum: "raw_episodic",
            kind: "episode",
            name: "Watched 20091225天上人間耶誕夜內睡衣2人組秀MOV",
            summary: "Q: Watched 20091225天上人間耶誕夜內睡衣2人組秀MOV A: wahahaheyhey",
            tags: ["episode", "gemini:takeout:gem_html_2"],
            principalAcl: ["sugent_self", "owner:M"],
            sourceTrust: "llm_inferred",
            reinforcements: 1,
          },
          {
            id: "fact:date_a",
            plane: "owner_life",
            stratum: "verified_fact",
            kind: "preference",
            name: "2017年10月27日直播",
            summary: "文贵报平直播时间：2017年10月27日",
            tags: ["topic:archive_date"],
            principalAcl: ["sugent_self", "owner:M"],
            sourceTrust: "steward_verified",
            reinforcements: 1,
          },
          {
            id: "fact:date_b",
            plane: "owner_life",
            stratum: "verified_fact",
            kind: "preference",
            name: "2017年10月28日直播",
            summary: "文贵报平直播时间：2017年10月28日",
            tags: ["topic:archive_date"],
            principalAcl: ["sugent_self", "owner:M"],
            sourceTrust: "steward_verified",
            reinforcements: 1,
          },
        ],
      },
      "2026-12-07T04:00:00.000Z",
    );
    const out = runAtlasSleepConsolidation({
      atlas,
      mindLoop,
      nowIso: "2026-12-07T04:00:00.000Z",
      surpriseMomentum: 0,
      weeklyCalibrationDue: true,
      force: true,
    });
    expect(out.disambiguationCards).toEqual([]);
    expect(atlas.allNodes().some((n) => n.id.startsWith("syn:"))).toBe(false);
  });
  it("provisions historical-memory SKILL.md and curates transcript_turns + cold footprints via DSH steward role", async () => {
    const dataDir = makeTmp("sugent-curate-data-");
    const homeDir = makeTmp("sugent-curate-home-");
    const synced: Array<{ text: string; topic?: string }> = [];
    const removed: string[] = [];
    let snapshotText = "## 已有记忆\n- 喜欢直接简洁的工程风格。";
    const service = new SugentStewardHostService({
      dataDir,
      homeDir,
      localBudgets: new LocalBudgetLedger(dataDir),
      nowIso: () => "2026-12-07T04:00:00.000Z",
      stewardCompleteFn: async (_sys, user) => {
        if (user.includes("真实对话")) {
          return JSON.stringify({
            add: [{ text: "长期用 TypeScript + SQLite 打造 Sugent，重视注意力经济学与零冗余设计", topic: "项目" }],
            remove: [],
          });
        }
        return JSON.stringify({
          add: [{ text: "日常偏好架构推演与量化复盘类深度内容", topic: "兴趣与审美" }],
          remove: ["喜欢直接简洁的工程风格"],
        });
      },
      readBotMemorySnapshot: () => snapshotText,
      syncBotMemoryEntry: (text, topic) => {
        synced.push({ text, topic });
        snapshotText += `\n- ${text}`;
      },
      forgetBotMemoryEntry: (match) => {
        removed.push(match);
      },
    });
    cleanups.push(() => {
      service.dispose();
    });

    const skillPath = path.join(dataDir, "dsh", "default", "skills", "historical-memory", "SKILL.md");
    expect(fs.existsSync(skillPath)).toBe(true);
    expect(fs.readFileSync(skillPath, "utf8")).toContain("recall_chat_history");

    service.chatRecall.recordDirectStewardTurn({
      channel: "weixin",
      peerId: "owner_wx",
      role: "user",
      content: "Sugent 必须坚持注意力经济学和 Few concepts 架构原则",
      createdAtMs: Date.parse("2026-12-01T08:00:00.000Z"),
    });
    service.envSources.ingestChangeBatchAtomic({
      sourceId: "google_takeout_footprint",
      collectionId: "activity_stream",
      compartment: "personal_memory",
      syncMode: "incremental_watermark",
      nextCursor: "fp1",
      hasMore: false,
      items: [
        {
          recordId: "yt_1",
          op: "upsert",
          originChannel: "youtube",
          authorKind: "external_system",
          sourceContentHash: "yt_1_hash",
          eventTimestampMs: Date.parse("2026-12-02T09:00:00.000Z"),
          inlineText: "Watched 量化因子多周期回测与状态机设计",
        },
      ],
    });

    const b1 = await service.curateHistoricalPortraitBatch({ maxConversations: 5 });
    expect(b1.processedConversations).toBe(1);
    expect(b1.added).toBe(1);

    const b2 = await service.curateHistoricalPortraitBatch({ maxFootprints: 10 });
    expect(b2.processedFootprints).toBe(1);
    expect(b2.added).toBe(1);
    expect(b2.removed).toBe(1);

    const b3 = await service.curateHistoricalPortraitBatch();
    expect(b3.caughtUp).toBe(true);
    const bThrottled = await service.curateHistoricalPortraitBatch({ minIntervalMs: 60_000 });
    expect(bThrottled.throttled).toBe(true);
    expect(synced.length).toBe(2);
    expect(synced[0]?.topic).toBe("项目");
    expect(synced[1]?.topic).toBe("兴趣与审美");
    expect(removed).toEqual(["喜欢直接简洁的工程风格"]);
    expect(service.queryAtlas({ q: "注意力经济学", maxNodes: 10 }).recall?.nodes.some((n) => n.id.startsWith("portrait:"))).toBe(true);

    const fleetFp = await service.executeDshStewardFleetOp({
      op: "recall_chat_history",
      args: { channel: "footprint", query: "量化因子" },
      isGroup: false,
    });
    expect(fleetFp.totalMatched).toBe(1);
    expect((service as any).envoyDomainImpl.ownerBurstAggregator.debounceMs).toBeGreaterThanOrEqual(3_800);
  });

  it("ignores closed iLink quota=0, keeps stable disambig createdAt, and never leaks disambig into live chat tails", async () => {
    const dataDir = makeTmp("sugent-envoy-clean-data-");
    const homeDir = makeTmp("sugent-envoy-clean-home-");
    const sent: Array<{ text?: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const u = String(input);
      if (u.endsWith("/v1/accounts")) {
        return new Response(JSON.stringify({ items: [{ id: "acc_1", authenticated: true, connection: "online", ownUsername: "wxid_bot" }] }), { status: 200 });
      }
      if (u.endsWith("/v1/accounts/acc_1/sends") && init?.method === "POST") {
        sent.push(JSON.parse(String(init.body ?? "{}")) as { text?: string });
        return new Response(JSON.stringify({ id: `snd_${sent.length}`, state: "accepted" }), { status: 200 });
      }
      if (u.includes("/chat/completions")) {
        return new Response(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ mode: "handoff_slow", utterance: "我在，稍微看下上下文。", slowBrainFocus: "正常回复打招呼" }) } }],
        }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    const cfg = loadConfig({
      dataDir,
      env: { AMB_MAGPIE_BASE_URL: "http://127.0.0.1:43199/v1", AMB_MAGPIE_API_KEY: "test-key", AMB_UI_PORT: "0", AMB_AGENT: "off" },
    });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      noWeb: true,
      stewardHomeDir: homeDir,
      opsEnv: {
        SUGENT_WECHAT_ENVOY_ENABLED: "true",
        SUGENT_WECHAT_ENVOY_URL: "http://127.0.0.1:6174",
        SUGENT_WECHAT_ENVOY_TOKEN: "tok",
        SUGENT_WECHAT_ENVOY_OWNER_WXIDS: "owner_wx",
        SUGENT_WECHAT_ENVOY_DEBOUNCE_MS: "25",
        SUGENT_PUBLIC_URL: "https://hub.sugent.example",
      },
      models: { listModels: async () => ["deepseek-chat"], streamChat: async () => "在的，刚这边一切正常。" },
    });
    app.desktop = { autostart: () => ({ supported: false, on: false }), setAutostart: () => {}, applyZoom: () => {}, openDataDir: () => {}, openInBrowser: () => {}, openExternal: () => {}, fetch: mockFetch };
    await app.start();
    cleanups.push(() => app.stop());

    app.channels.set("default", {
      weixin: { ownerQuotaSnapshot: () => ({ ownerUserId: "wx", open: false, connected: false, remaining: 0 }), stop: async () => {} } as never,
    });
    app.stewardService.gardenerStore.save({
      version: 1,
      updatedAtIso: "2026-12-06T00:00:00.000Z",
      lastRunAtIso: "2026-12-06T00:00:00.000Z",
      surpriseMomentum: 0,
      hypotheses: [],
      pendingDisambiguationCards: [{
        cardId: "disambig_test_1",
        plane: "owner_life",
        topicKey: "天上人間",
        nodeA: { id: "a", name: "Watched A", summary: "A", updatedAt: "2026-12-06T00:00:00.000Z" },
        nodeB: { id: "b", name: "Watched B", summary: "B", updatedAt: "2026-12-06T00:00:00.000Z" },
        conflictReason: "noise",
        question: "noise",
        options: ["A", "B"],
        createdAt: "2026-12-06T00:00:00.000Z",
      }],
    });
    app.decisionHub!.invalidateCache();
    const pending = app.decisionHub!.listDecisions().items.filter((i) => i.category === "disambig");
    expect(pending[0]?.createdAt).toBe(Date.parse("2026-12-06T00:00:00.000Z"));

    await app.stewardService.handleWeChatEnvoyInbound({
      isOwnerDm: true,
      message: { messageId: "m1", chatId: "owner_wx", isGroup: false, senderId: "owner_wx", senderName: "冬辰", text: "hey 在吗", timestampMs: Date.now(), fromSelf: false, mentionedIds: [], rawPayload: {} },
      envelope: { source: "wechat_envoy", absoluteFilePath: "" } as never,
      prompt: "",
      sealed: {} as never,
    });
    expect(sent.length).toBe(2);
    expect(sent.every((s) => !String(s.text ?? "").includes("互斥记忆待消歧"))).toBe(true);
  });
});
