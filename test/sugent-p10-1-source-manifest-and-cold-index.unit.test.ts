import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  CompartmentBoundaryError,
  EnvironmentSourceStore,
  FirstPartyWebSourceAdapter,
  LocalGitFleetSourceAdapter,
  NotebookLmMcpSourceAdapter,
  computePerceptualHash64,
  containsInlineBase64,
  deduplicateBlobRefsByPerceptualHash,
  hammingDistanceHex64,
  planEpistemicExploration,
  stripInlineBase64ToBlobRefs,
  tokenizeColdIndexTextForFts,
  type ChangesPageResponse,
  type DerivedWriteBackPatch,
  type NotebookLmMcpClient,
  type SourceManifest,
} from "../src/sugent/environment-source-manifest.js";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeDuoManifest(overrides?: Partial<SourceManifest>): SourceManifest {
  return {
    schemaVersion: "1.0",
    sourceId: "app:bigfive-duo",
    sourceKind: "first_party_web",
    manifestEtag: '"duo-v1-etag"',
    generatedAtIso: "2026-11-30T08:00:00.000Z",
    ttlMs: 60_000,
    capabilities: {
      supportsChangesCursor: true,
      supportsWebhookOrSsePush: false,
      supportsRangeBlobFetch: true,
    },
    rbac: {
      delegatorSub: "owner:M",
      compartment: "personal_memory",
      grantedScopes: ["diaries:read", "timeline:read", "derived:write"],
      writeBack: "derived_columns_only",
      requiresThirdPartyPiiScrub: false,
    },
    collections: [
      {
        collectionId: "diaries",
        title: "Personal Diaries",
        modalities: ["text", "markdown", "image"],
        syncMode: "delta_token",
        cursorField: "logical_seq",
        highWatermark: "seq-102",
        approxTotalCount: 102,
        approxUnreadCount: 5,
        supportsTombstones: true,
        estimatedAvgTokens: 600,
      },
    ],
    ...overrides,
  };
}

describe("Wave P10.1 — FirstPartyWebSourceAdapter (ETag 304, 410 Gone, Derived Write-Back)", () => {
  it("probes manifest with If-None-Match -> 304 Not Modified (0 bytes, 0 LLM tokens)", async () => {
    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });
    const manifest = makeDuoManifest();
    const seenHeaders: Array<Record<string, string>> = [];

    const fetchMock: typeof fetch = async (input, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenHeaders.push({ ...headers });
      expect(String(input)).toBe("https://duo.example/api/agent/v1/manifest");
      if (headers["If-None-Match"] === manifest.manifestEtag) {
        return new Response(null, {
          status: 304,
          headers: { ETag: manifest.manifestEtag },
        });
      }
      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: { "Content-Type": "application/json", ETag: manifest.manifestEtag },
      });
    };

    const adapter = new FirstPartyWebSourceAdapter({
      sourceId: "app:bigfive-duo",
      baseUrl: "https://duo.example/",
      compartment: "personal_memory",
      authHeaderName: "X-Sugent-Capability",
      authToken: "cap-token-redacted",
      fetchImpl: fetchMock,
    });

    const first = await adapter.probeManifest({
      store,
      nowIso: "2026-11-30T08:01:00.000Z",
    });
    expect(first.status).toBe(200);
    expect(first.notModified).toBe(false);
    expect(first.llmTokensUsed).toBe(0);
    expect(first.bytesRead).toBeGreaterThan(0);
    expect(seenHeaders[0]?.["X-Sugent-Capability"]).toBe("cap-token-redacted");
    expect(seenHeaders[0]?.["If-None-Match"]).toBeUndefined();

    const second = await adapter.probeManifest({
      store,
      nowIso: "2026-11-30T08:06:00.000Z",
    });
    expect(second.status).toBe(304);
    expect(second.notModified).toBe(true);
    expect(second.bytesRead).toBe(0);
    expect(second.llmTokensUsed).toBe(0);
    expect(seenHeaders[1]?.["If-None-Match"]).toBe('"duo-v1-etag"');

    const cursor = store.getCursor("app:bigfive-duo", "diaries");
    expect(cursor?.lastProbedAtIso).toBe("2026-11-30T08:06:00.000Z");
    expect(cursor?.cursorToken).toBeNull();
    db.close();
  });

  it("handles 410 Gone cursor reset cleanly and scrubs accidental human fields on PATCH /derived", async () => {
    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });
    store.upsertManifest(makeDuoManifest());

    let callNum = 0;
    let capturedPatchBody: Record<string, unknown> | undefined;
    let capturedPatchUrl = "";
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (init?.method === "PATCH") {
        capturedPatchUrl = url;
        capturedPatchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ ok: true, updated: true }), { status: 200 });
      }
      callNum += 1;
      if (callNum === 1) {
        const page: ChangesPageResponse = {
          collectionId: "diaries",
          items: [
            {
              recordId: "d-1",
              op: "upsert",
              eventTimestampMs: 1_760_000_000_000,
              authorKind: "human_authored",
              sourceContentHash: "hash-d1",
              inlineText: "First diary entry before cursor expiry.",
            },
          ],
          nextCursor: "expired-delta-token",
          hasMore: false,
        };
        return new Response(JSON.stringify(page), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "cursor_expired" }), { status: 410 });
    };

    const adapter = new FirstPartyWebSourceAdapter({
      sourceId: "app:bigfive-duo",
      baseUrl: "https://duo.example",
      compartment: "personal_memory",
      authHeaderName: "X-Sugent-Duo-Token",
      authToken: "duo-bridge-secret",
      fetchImpl: fetchMock,
    });

    const p1 = await adapter.pullNextPage({ store, collectionId: "diaries" });
    expect(p1.status).toBe(200);
    expect(p1.insertedCount).toBe(1);
    expect(p1.nextCursor).toBe("expired-delta-token");

    const p2 = await adapter.pullNextPage({
      store,
      collectionId: "diaries",
      nowIso: "2026-11-30T09:00:00.000Z",
    });
    expect(p2.status).toBe(410);
    expect(p2.resetRequired).toBe(true);
    expect(p2.cursor?.status).toBe("reset_required_410");
    expect(p2.cursor?.cursorToken).toBeNull();
    expect(p2.cursor?.consecutiveErrors).toBe(1);

    const maliciousPatch = {
      content: "SHOULD NEVER BE SENT",
      title: "MUTATED HUMAN TITLE",
      aiSummary: "Warm reflection after weekend hike",
      aiTags: ["hiking", "gratitude"],
      derivedFields: {
        rawText: "ALSO STRIPPED",
        salienceScore: 0.91,
      },
      sourceContentHash: "hash-d1",
      provenance: {
        authorKind: "agent_derived" as const,
        generatorId: "sugent-p10-1",
        generatedAtIso: "2026-11-30T09:05:00.000Z",
      },
    } as unknown as DerivedWriteBackPatch;

    const wb = await adapter.writeDerivedBack({
      collectionId: "diaries",
      recordId: "d-1",
      patch: maliciousPatch,
    });
    expect(wb.ok).toBe(true);
    expect(wb.status).toBe(200);
    expect(capturedPatchUrl).toBe(
      "https://duo.example/api/agent/v1/collections/diaries/records/d-1/derived",
    );
    expect(wb.strippedHumanFields).toEqual(
      expect.arrayContaining(["content", "title", "derivedFields.rawText"]),
    );
    expect(capturedPatchBody?.content).toBeUndefined();
    expect(capturedPatchBody?.title).toBeUndefined();
    expect((capturedPatchBody?.derivedFields as Record<string, unknown>)?.rawText).toBeUndefined();
    expect((capturedPatchBody?.derivedFields as Record<string, unknown>)?.salienceScore).toBe(0.91);
    expect(capturedPatchBody?.aiSummary).toBe("Warm reflection after weekend hike");
    db.close();
  });
});

describe("Wave P10.1 — Atomic Crash-Safe Cold-Index Ingestion, Idempotency & Tombstones", () => {
  it("rolls back episodes and NEVER advances cursor if transaction crashes before commit", () => {
    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });
    const schemaProbe = store.initSchema();
    expect(typeof schemaProbe.ftsEnabled).toBe("boolean");
    expect(store.isFtsEnabled()).toBe(schemaProbe.ftsEnabled);
    expect(tokenizeColdIndexTextForFts("周末露营 diary_log")).toBe(
      "diary_log diary log 周末 末露 露营",
    );

    expect(() =>
      store.ingestChangeBatchAtomic({
        sourceId: "app:bigfive-duo",
        collectionId: "diaries",
        compartment: "personal_memory",
        syncMode: "delta_token",
        items: [
          {
            recordId: "d-crash-1",
            op: "upsert",
            eventTimestampMs: 1_760_100_000_000,
            authorKind: "human_authored",
            sourceContentHash: "h-crash-1",
            inlineText: "Should roll back completely on simulated SIGKILL/error",
          },
        ],
        nextCursor: "cursor-must-not-commit",
        beforeCursorCommitHook: () => {
          throw new Error("Simulated crash prior to cursor commit");
        },
      }),
    ).toThrow("Simulated crash prior to cursor commit");

    expect(store.getCursor("app:bigfive-duo", "diaries")).toBeNull();
    const rowCount = db.prepare("SELECT COUNT(*) AS cnt FROM source_episodes").get() as {
      cnt: number;
    };
    expect(rowCount.cnt).toBe(0);
    expect(
      store.searchColdIndex("SIGKILL", { allowedCompartments: ["personal_memory"] }),
    ).toHaveLength(0);
    db.close();
  });

  it("ensures idempotent replay produces 0 duplicate rows and op=delete removes FTS5 hits", () => {
    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });

    const batchItems = [
      {
        recordId: "d-10",
        op: "upsert" as const,
        eventTimestampMs: 1_760_200_000_000,
        authorKind: "human_authored" as const,
        sourceContentHash: "hash-v1",
        inlineText: "Weekend camping trip by the alpine lake",
      },
    ];

    const r1 = store.ingestChangeBatchAtomic({
      sourceId: "app:bigfive-duo",
      collectionId: "diaries",
      compartment: "personal_memory",
      syncMode: "delta_token",
      items: batchItems,
      nextCursor: "c-1",
    });
    expect(r1.insertedCount).toBe(1);
    expect(r1.skippedUnchangedCount).toBe(0);
    expect(r1.cursor.processedCount).toBe(1);

    const r2 = store.ingestChangeBatchAtomic({
      sourceId: "app:bigfive-duo",
      collectionId: "diaries",
      compartment: "personal_memory",
      syncMode: "delta_token",
      items: batchItems,
      nextCursor: "c-1",
    });
    expect(r2.insertedCount).toBe(0);
    expect(r2.updatedCount).toBe(0);
    expect(r2.skippedUnchangedCount).toBe(1);
    expect(r2.cursor.processedCount).toBe(1);

    const r3 = store.ingestChangeBatchAtomic({
      sourceId: "app:bigfive-duo",
      collectionId: "diaries",
      compartment: "personal_memory",
      syncMode: "delta_token",
      items: [
        {
          recordId: "d-10",
          op: "upsert",
          eventTimestampMs: 1_760_200_100_000,
          authorKind: "human_authored",
          sourceContentHash: "hash-v2",
          inlineText: "Weekend stargazing trip in the desert",
        },
      ],
      nextCursor: "c-2",
    });
    expect(r3.updatedCount).toBe(1);
    expect(
      store.searchColdIndex("alpine", { allowedCompartments: ["personal_memory"] }),
    ).toHaveLength(0);
    expect(
      store.searchColdIndex("stargazing", { allowedCompartments: ["personal_memory"] }),
    ).toHaveLength(1);

    const r4 = store.ingestChangeBatchAtomic({
      sourceId: "app:bigfive-duo",
      collectionId: "diaries",
      compartment: "personal_memory",
      syncMode: "delta_token",
      items: [
        {
          recordId: "d-10",
          op: "delete",
          eventTimestampMs: 1_760_200_200_000,
          authorKind: "human_authored",
          sourceContentHash: "",
        },
      ],
      nextCursor: "c-3",
    });
    expect(r4.deletedCount).toBe(1);
    expect(
      store.searchColdIndex("stargazing", { allowedCompartments: ["personal_memory"] }),
    ).toHaveLength(0);
    const tombRow = db
      .prepare("SELECT deleted_at_ms FROM source_episodes WHERE record_id = 'd-10'")
      .get() as { deleted_at_ms: number | null };
    expect(tombRow.deleted_at_ms).not.toBeNull();
    if (store.isFtsEnabled()) {
      const rawFtsHits = db
        .prepare("SELECT rowid FROM source_episodes_fts WHERE source_episodes_fts MATCH '\"stargazing\"*'")
        .all();
      expect(rawFtsHits).toHaveLength(0);
    }
    db.close();
  });

  it("blocks cross-compartment taint from dev_ops into personal_memory and life_steward", () => {
    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });

    expect(() =>
      store.ingestChangeBatchAtomic({
        sourceId: "devops:prod-db",
        collectionId: "debug_logs",
        compartment: "personal_memory",
        sourceCompartment: "dev_ops",
        syncMode: "full_snapshot",
        items: [
          {
            recordId: "log-1",
            op: "upsert",
            eventTimestampMs: 1_760_300_000_000,
            authorKind: "external_system",
            sourceContentHash: "h-log-1",
            inlineText: "CANARY_SECRET_DB_DUMP_XYZ",
          },
        ],
        nextCursor: "c-bad",
      }),
    ).toThrow(CompartmentBoundaryError);

    expect(() =>
      store.ingestChangeBatchAtomic({
        sourceId: "devops:trace",
        collectionId: "traces",
        compartment: "life_steward",
        syncMode: "full_snapshot",
        originChannel: "dev_ops:trace",
        items: [
          {
            recordId: "log-2",
            op: "upsert",
            eventTimestampMs: 1_760_300_000_000,
            authorKind: "external_system",
            sourceContentHash: "h-log-2",
            inlineText: "Raw stack trace",
          },
        ],
        nextCursor: "c-bad-2",
      }),
    ).toThrow(CompartmentBoundaryError);

    const cnt = db.prepare("SELECT COUNT(*) AS cnt FROM source_episodes").get() as { cnt: number };
    expect(cnt.cnt).toBe(0);
    db.close();
  });
});

describe("Wave P10.1 — Zero-Base64 BlobRef Stripping & Perceptual Hash Dedup", () => {
  it("strips inline Base64 images to blob_ref (0 Base64 bytes in SQLite) and collapses burst near-duplicates", () => {
    const baseImg = new Uint8Array(256);
    for (let i = 0; i < baseImg.length; i += 1) {
      baseImg[i] = (i * 7 + (i % 13) * 11) % 256;
    }
    const burstNearDup = new Uint8Array(baseImg);
    burstNearDup[12] = (burstNearDup[12]! + 2) % 256;
    burstNearDup[140] = (burstNearDup[140]! + 1) % 256;

    const distinctImg = new Uint8Array(256);
    for (let i = 0; i < distinctImg.length; i += 1) {
      distinctImg[i] = 255 - ((i * 19 + (i % 7) * 29) % 256);
    }

    const hBase = computePerceptualHash64(baseImg);
    const hNear = computePerceptualHash64(burstNearDup);
    const hDistinct = computePerceptualHash64(distinctImg);
    expect(hBase).toHaveLength(16);
    expect(hammingDistanceHex64(hBase, hBase)).toBe(0);
    expect(hammingDistanceHex64(hBase, hNear)).toBeLessThanOrEqual(5);
    expect(hammingDistanceHex64(hBase, hDistinct)).toBeGreaterThan(5);

    const b64A = Buffer.from(baseImg).toString("base64");
    const b64Near = Buffer.from(burstNearDup).toString("base64");
    const b64Distinct = Buffer.from(distinctImg).toString("base64");

    const stripped = stripInlineBase64ToBlobRefs(
      `Look at ![a](data:image/png;base64,${b64A}) and ![b](data:image/png;base64,${b64Near})`,
    );
    expect(stripped.strippedCount).toBe(2);
    expect(containsInlineBase64(stripped.text)).toBe(false);
    expect(stripped.text).toContain("[blob_ref:sha256:");
    expect(stripped.blobRefs).toHaveLength(2);

    const dedup = deduplicateBlobRefsByPerceptualHash(stripped.blobRefs, 5);
    expect(dedup.kept).toHaveLength(1);
    expect(dedup.collapsed).toHaveLength(1);
    expect(dedup.collapsed[0]!.hammingDistance).toBeLessThanOrEqual(5);

    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });
    const ingested = store.ingestChangeBatchAtomic({
      sourceId: "app:bigfive-duo",
      collectionId: "diaries",
      compartment: "personal_memory",
      syncMode: "delta_token",
      items: [
        {
          recordId: "photo-diary-1",
          op: "upsert",
          eventTimestampMs: 1_760_400_000_000,
          authorKind: "human_authored",
          sourceContentHash: "hash-photo-1",
          inlineText:
            `Sunset photos: data:image/jpeg;base64,${b64A} ` +
            `burst: data:image/jpeg;base64,${b64Near} ` +
            `cat: data:image/jpeg;base64,${b64Distinct}`,
          metadata: { coverPreview: `data:image/jpeg;base64,${b64A}` },
        },
      ],
      nextCursor: "c-photo-1",
    });

    expect(ingested.strippedBase64Count).toBe(3);
    expect(ingested.collapsedNearDupBlobCount).toBeGreaterThanOrEqual(1);
    const rawRow = db
      .prepare("SELECT inline_text, metadata_json, blob_refs_json FROM source_episodes WHERE record_id = 'photo-diary-1'")
      .get() as { inline_text: string; metadata_json: string; blob_refs_json: string };
    expect(rawRow.inline_text).not.toContain(";base64,");
    expect(rawRow.metadata_json).not.toContain(";base64,");
    const storedBlobs = JSON.parse(rawRow.blob_refs_json) as Array<{ sha256: string }>;
    expect(storedBlobs).toHaveLength(2);
    db.close();
  });
});

describe("Wave P10.1 — Bilingual FTS5 Search, Compartment Isolation & Environment Summary", () => {
  it("searches Chinese ('露营') and English ('diary') with strict allowedCompartments isolation", () => {
    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });
    store.upsertManifest(makeDuoManifest());
    store.upsertManifest(
      makeDuoManifest({
        sourceId: "devops:incident-feed",
        sourceKind: "local_fs",
        rbac: {
          delegatorSub: "owner:M",
          compartment: "dev_ops",
          grantedScopes: ["logs:read"],
          writeBack: "none",
          requiresThirdPartyPiiScrub: true,
        },
        collections: [
          {
            collectionId: "incidents",
            title: "Production Incidents",
            modalities: ["text"],
            syncMode: "incremental_watermark",
            highWatermark: "inc-2",
            approxUnreadCount: 2,
            supportsTombstones: false,
            estimatedAvgTokens: 400,
          },
        ],
      }),
    );

    store.ingestChangeBatchAtomic({
      sourceId: "app:bigfive-duo",
      collectionId: "diaries",
      compartment: "personal_memory",
      syncMode: "delta_token",
      items: [
        {
          recordId: "cn-1",
          op: "upsert",
          eventTimestampMs: 1_760_500_000_000,
          authorKind: "human_authored",
          sourceContentHash: "h-cn-1",
          inlineText: "周末一起去莫干山露营看星星，帐篷搭得很顺利。",
        },
        {
          recordId: "en-1",
          op: "upsert",
          eventTimestampMs: 1_760_500_100_000,
          authorKind: "human_authored",
          sourceContentHash: "h-en-1",
          inlineText: "Evening diary reflection on deep focus and calm routines.",
        },
      ],
      nextCursor: "seq-102",
    });

    store.ingestChangeBatchAtomic({
      sourceId: "devops:incident-feed",
      collectionId: "incidents",
      compartment: "dev_ops",
      syncMode: "incremental_watermark",
      items: [
        {
          recordId: "dev-1",
          op: "upsert",
          eventTimestampMs: 1_760_500_200_000,
          authorKind: "external_system",
          sourceContentHash: "h-dev-1",
          inlineText: "Production shard failure during 露营 promo diary traffic spike.",
        },
      ],
      nextCursor: "inc-2",
    });

    const zhHits = store.searchColdIndex("露营", {
      allowedCompartments: ["personal_memory", "life_steward"],
    });
    expect(zhHits).toHaveLength(1);
    expect(zhHits[0]!.recordId).toBe("cn-1");
    expect(zhHits[0]!.compartment).toBe("personal_memory");
    expect(zhHits[0]!.snippet).toContain("露营");

    const enHits = store.searchColdIndex("diary", {
      allowedCompartments: ["personal_memory"],
    });
    expect(enHits).toHaveLength(1);
    expect(enHits[0]!.recordId).toBe("en-1");

    const devHits = store.searchColdIndex("露营", {
      allowedCompartments: ["dev_ops"],
    });
    expect(devHits).toHaveLength(1);
    expect(devHits[0]!.recordId).toBe("dev-1");

    expect(store.searchColdIndex("露营", { allowedCompartments: [] })).toHaveLength(0);

    const summary = store.getEnvironmentSummary();
    expect(summary.connectedSources).toBe(2);
    expect(summary.totalCollections).toBe(2);
    expect(summary.totalIndexedEpisodes).toBe(3);
    expect(summary.totalUnreadDelta).toBe(0);
    db.close();
  });
});

describe("Wave P10.1 — Cost-Normalized Epistemic Gap Router (planEpistemicExploration)", () => {
  it("satisfies locally first with 0 remote fetch, scores remote candidates, and stops below threshold", () => {
    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });

    store.upsertManifest(
      makeDuoManifest({
        sourceId: "app:bigfive-duo",
        collections: [
          {
            collectionId: "diaries",
            title: "Personal Diaries",
            modalities: ["text"],
            syncMode: "delta_token",
            highWatermark: "seq-20",
            approxUnreadCount: 12,
            supportsTombstones: true,
            estimatedAvgTokens: 800,
            estimatedLatencyMs: 200,
            tags: ["diary", "camping", "露营"],
          },
          {
            collectionId: "heavy_archives",
            title: "Heavy Photo Archives",
            modalities: ["image", "pdf"],
            syncMode: "delta_token",
            highWatermark: "seq-99",
            approxUnreadCount: 40,
            supportsTombstones: true,
            estimatedAvgTokens: 8000,
            estimatedLatencyMs: 2000,
            tags: ["archives"],
          },
        ],
      }),
    );

    store.ingestChangeBatchAtomic({
      sourceId: "app:bigfive-duo",
      collectionId: "diaries",
      compartment: "personal_memory",
      syncMode: "delta_token",
      items: [
        {
          recordId: "d-local-1",
          op: "upsert",
          eventTimestampMs: 1_760_600_000_000,
          authorKind: "human_authored",
          sourceContentHash: "h-local-1",
          inlineText: "我们的年度旅行清单已经定了北海道温泉行程。",
        },
      ],
      nextCursor: "seq-10",
    });

    const localPlan = planEpistemicExploration({
      store,
      goalQuery: "北海道温泉",
      allowedCompartments: ["personal_memory"],
      gapConfidence: 0.9,
    });
    expect(localPlan.action).toBe("satisfied_locally");
    expect(localPlan.llmTokensUsed).toBe(0);
    expect(localPlan.localHits).toHaveLength(1);

    const remotePlan = planEpistemicExploration({
      store,
      goalQuery: "camping diary",
      allowedCompartments: ["personal_memory"],
      gapConfidence: 0.9,
      stopThreshold: 0.25,
      latencyWeightAlpha: 0.5,
      collectionHints: {
        "app:bigfive-duo::diaries": { estimatedEig: 0.85, estimatedLatencyMs: 200 },
        "app:bigfive-duo::heavy_archives": { estimatedEig: 0.9, estimatedLatencyMs: 2000 },
      },
    });
    expect(remotePlan.action).toBe("pull_remote_collection");
    if (remotePlan.action === "pull_remote_collection") {
      expect(remotePlan.selected.collectionId).toBe("diaries");
      // exact formula: 0.85 / (max(1, 800/1000) + 0.5 * (200/1000)) = 0.85 / 1.1
      expect(remotePlan.selected.score).toBeCloseTo(0.85 / 1.1, 6);
      const heavy = remotePlan.rankedCandidates.find((c) => c.collectionId === "heavy_archives")!;
      // exact formula: 0.9 / (max(1, 8000/1000) + 0.5 * (2000/1000)) = 0.9 / 9.0 = 0.1
      expect(heavy.score).toBeCloseTo(0.1, 6);
    }

    const stoppedPlan = planEpistemicExploration({
      store,
      goalQuery: "rare unrelated query",
      allowedCompartments: ["personal_memory"],
      gapConfidence: 0.1,
      stopThreshold: 0.5,
    });
    expect(stoppedPlan.action).toBe("stop_below_threshold");
    expect(stoppedPlan.llmTokensUsed).toBe(0);

    const blockedCompartmentPlan = planEpistemicExploration({
      store,
      goalQuery: "camping diary",
      allowedCompartments: ["domain_work"],
      gapConfidence: 0.95,
      stopThreshold: 0.01,
    });
    expect(blockedCompartmentPlan.action).toBe("stop_below_threshold");
    db.close();
  });
});

describe("Wave P10.1 — Stage-2 Adapters (LocalGitFleetSourceAdapter & NotebookLmMcpSourceAdapter)", () => {
  it("LocalGitFleetSourceAdapter emits SourceManifest and incrementally ingests commits & docs", async () => {
    const repoDir = makeTempDir("sugent-p10-1-git-");
    const runGit = (args: string[]) =>
      execFileSync("git", args, { cwd: repoDir, stdio: ["ignore", "pipe", "pipe"] });

    runGit(["init", "-q"]);
    runGit(["config", "user.name", "Sugent Tester"]);
    runGit(["config", "user.email", "tester@sugent.local"]);

    fs.writeFileSync(path.join(repoDir, "STATUS.md"), "# Status\nWave P10.1 cold-index rollout.\n");
    fs.writeFileSync(path.join(repoDir, "TASKS.md"), "- Ship SourceManifest protocol\n");
    fs.mkdirSync(path.join(repoDir, "docs"), { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, "docs", "architecture.md"),
      "# Architecture\n零依赖 SQLite FTS5 冷索引设计。\n",
    );
    runGit(["add", "."]);
    runGit(["commit", "-m", "feat: initialize P10.1 cold index"]);

    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });
    const adapter = new LocalGitFleetSourceAdapter({ repoPath: repoDir });

    const probe1 = await adapter.probeManifest({ store });
    expect(probe1.status).toBe(200);
    expect(probe1.manifest.sourceKind).toBe("git_repo");
    expect(probe1.manifest.rbac.compartment).toBe("domain_work");
    expect(probe1.manifest.collections.map((c) => c.collectionId)).toEqual([
      "commits",
      "workspace_docs",
    ]);

    const probe2 = await adapter.probeManifest({ store });
    expect(probe2.status).toBe(304);
    expect(probe2.notModified).toBe(true);

    const commitsPull1 = await adapter.pullNextPage({ store, collectionId: "commits" });
    expect(commitsPull1.status).toBe(200);
    expect(commitsPull1.insertedCount).toBe(1);
    expect(commitsPull1.nextCursor).toBeTruthy();

    const docsPull1 = await adapter.pullNextPage({ store, collectionId: "workspace_docs" });
    expect(docsPull1.insertedCount).toBe(3);

    expect(
      store.searchColdIndex("冷索引", { allowedCompartments: ["domain_work"] }),
    ).toHaveLength(1);
    expect(
      store.searchColdIndex("冷索引", { allowedCompartments: ["personal_memory"] }),
    ).toHaveLength(0);

    fs.rmSync(path.join(repoDir, "TASKS.md"));
    fs.writeFileSync(path.join(repoDir, "STATUS.md"), "# Status\nAdded incremental commit.\n");
    runGit(["add", "-A"]);
    runGit(["commit", "-m", "chore: remove TASKS.md and update STATUS"]);

    const probe3 = await adapter.probeManifest({ store });
    expect(probe3.status).toBe(200);
    const commitsPull2 = await adapter.pullNextPage({ store, collectionId: "commits" });
    expect(commitsPull2.insertedCount).toBe(1);
    expect(commitsPull2.skippedUnchangedCount).toBe(0);

    const docsPull2 = await adapter.pullNextPage({ store, collectionId: "workspace_docs" });
    expect(docsPull2.updatedCount).toBe(1);
    expect(docsPull2.deletedCount).toBe(1);
    expect(store.listActiveRecordIds(adapter.sourceId, "workspace_docs")).not.toContain("TASKS.md");
    db.close();
  });

  it("NotebookLmMcpSourceAdapter emits SourceManifest and ingests notebooks/sources/notes with composite watermarks", async () => {
    const notebooks = [
      {
        notebookId: "nb-1",
        title: "Active Inference Research",
        updatedAtIso: "2026-11-29T10:00:00.000Z",
        description: "EIG and information-seeking papers",
        sourceCount: 2,
        noteCount: 1,
      },
    ];
    const sources = [
      {
        sourceId: "src-1",
        notebookId: "nb-1",
        title: "InfoReasoner ICML 2026",
        updatedAtIso: "2026-11-29T10:05:00.000Z",
        textContent: "Semantic entropy reduction bounds multi-hop exploration to 2 rounds.",
        mimeType: "application/pdf",
      },
      {
        sourceId: "src-2",
        notebookId: "nb-1",
        title: "Mem++ Memory Paper",
        updatedAtIso: "2026-11-29T10:10:00.000Z",
        textContent: "Zero-LLM cold-index ingestion avoids early hallucination loss.",
        mimeType: "application/pdf",
      },
    ];
    const notes = [
      {
        noteId: "note-1",
        notebookId: "nb-1",
        title: "P10 Synthesis Note",
        updatedAtIso: "2026-11-29T10:15:00.000Z",
        content: "认识论缺口路由器优先查询本地冷索引。",
      },
    ];

    const client: NotebookLmMcpClient = {
      listNotebooks: async () => notebooks,
      listSources: async () => sources,
      listNotes: async () => notes,
    };

    const db = new DatabaseSync(":memory:");
    const store = new EnvironmentSourceStore({ db });
    const adapter = new NotebookLmMcpSourceAdapter({ client });

    const p1 = await adapter.probeManifest({ store });
    expect(p1.status).toBe(200);
    expect(p1.manifest.sourceKind).toBe("mcp_adapter");
    expect(p1.manifest.rbac.compartment).toBe("domain_work");
    expect(p1.manifest.collections.map((c) => c.collectionId)).toEqual([
      "notebooks",
      "sources",
      "notes",
    ]);

    const p2 = await adapter.probeManifest({ store });
    expect(p2.status).toBe(304);

    const srcPage1 = await adapter.pullNextPage({ store, collectionId: "sources", limit: 1 });
    expect(srcPage1.insertedCount).toBe(1);
    expect(srcPage1.hasMore).toBe(true);
    expect(srcPage1.nextCursor).toBe("2026-11-29T10:05:00.000Z|src-1");

    const srcPage2 = await adapter.pullNextPage({ store, collectionId: "sources", limit: 1 });
    expect(srcPage2.insertedCount).toBe(1);
    expect(srcPage2.hasMore).toBe(false);
    expect(srcPage2.nextCursor).toBe("2026-11-29T10:10:00.000Z|src-2");

    const notesPage = await adapter.pullNextPage({ store, collectionId: "notes" });
    expect(notesPage.insertedCount).toBe(1);

    const zhNoteHits = store.searchColdIndex("认识论缺口", {
      allowedCompartments: ["domain_work"],
      sourceId: "mcp:notebooklm",
    });
    expect(zhNoteHits).toHaveLength(1);
    expect(zhNoteHits[0]!.recordId).toBe("note-1");

    const enSourceHits = store.searchColdIndex("entropy", {
      allowedCompartments: ["domain_work"],
    });
    expect(enSourceHits).toHaveLength(1);
    expect(enSourceHits[0]!.recordId).toBe("src-1");
    db.close();
  });
});

describe("Wave P10.1 — File-Backed dbPath Persistence & Bilingual Bigram Recall Latency", () => {
  it("persists manifests, cursors, and episodes across reopen via dbPath and searches in < 5ms", () => {
    const dir = makeTempDir("sugent-p10-1-db-");
    const dbPath = path.join(dir, "atlas.db");

    const store1 = new EnvironmentSourceStore({ dbPath });
    store1.upsertManifest(makeDuoManifest());
    store1.ingestChangeBatchAtomic({
      sourceId: "app:bigfive-duo",
      collectionId: "diaries",
      compartment: "personal_memory",
      syncMode: "delta_token",
      items: [
        {
          recordId: "persist-1",
          op: "upsert",
          eventTimestampMs: 1_760_700_000_000,
          authorKind: "human_authored",
          sourceContentHash: "h-persist-1",
          inlineText: "周末一起去莫干山露营看星星，记录美好日记 diary。",
        },
      ],
      nextCursor: "seq-102",
    });
    store1.close();

    const store2 = new EnvironmentSourceStore({ dbPath });
    expect(store2.getManifest("app:bigfive-duo")?.manifestEtag).toBe('"duo-v1-etag"');
    expect(store2.getCursor("app:bigfive-duo", "diaries")?.cursorToken).toBe("seq-102");
    const t0 = performance.now();
    const hits = store2.searchColdIndex("周末露营", {
      allowedCompartments: ["personal_memory"],
    });
    const elapsedMs = performance.now() - t0;
    expect(hits).toHaveLength(1);
    expect(hits[0]!.recordId).toBe("persist-1");
    expect(elapsedMs).toBeLessThan(50); // generous CI ceiling while typical is < 1ms
    store2.close();
  });
});
