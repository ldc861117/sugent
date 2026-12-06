import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MembraneError } from "../src/sugent/cognitive-membrane.js";
import { toMicroSheetSpec, type DecisionBriefItem } from "../src/sugent/decision-hub.js";
import {
  MicroSheetService,
  renderOfflineTicketFallback,
  type MicroSheetSpec,
} from "../src/sugent/micro-sheet-service.js";
import { StereoscopicAtlas } from "../src/sugent/stereoscopic-atlas.js";

const ROOT = path.resolve(import.meta.dirname, "..");

describe("Wave S1 Lane B: MicroSheetService, DecisionHub adapter & StewardInlineCard", () => {
  const atlases: StereoscopicAtlas[] = [];

  afterEach(() => {
    while (atlases.length > 0) {
      atlases.pop()!.close();
    }
  });

  function mkAtlas(): StereoscopicAtlas {
    const atlas = new StereoscopicAtlas(":memory:");
    atlases.push(atlas);
    return atlas;
  }

  it("mints compact HMAC-SHA256 tokens, verifies timing-safely, and persists in atlas_kv_store", () => {
    const atlas = mkAtlas();
    let nowMs = 1_765_000_000_000;
    const svc = new MicroSheetService({
      kvStore: atlas,
      hmacSecret: "test-hmac-secret-lane-b",
      nowFn: () => nowMs,
    });

    const minted = svc.mintSheet(
      {
        kind: "verdict",
        audience: "owner_only",
        title: "确认周四发版窗口",
        subtitle: "核心单测已全绿",
        contextBullets: ["已合并 Lane B 与校验补丁", "等待主理人确认发布时机"],
        options: [
          { id: "ship_now", label: "立即发版", tone: "primary", consequenceHint: "触发生产构建" },
          { id: "hold", label: "明早再发", tone: "default" },
        ],
        allowFreeText: true,
        linkedDecisionId: "dec-ship-1",
      },
      { publicBaseUrl: "https://sugent.example.com" },
    );

    expect(minted.token).toMatch(/^[A-Za-z0-9_-]+\.\d+\.[A-Za-z0-9_-]+$/);
    expect(minted.url).toBe(`https://sugent.example.com/s/${minted.token}`);
    expect(minted.sheet.expiresAtMs).toBe(nowMs + 24 * 3_600_000);
    expect(minted.sheet.status).toBe("open");

    const kv = atlas.getKvRecord<MicroSheetSpec>("micro_sheets", minted.sheet.sheetId);
    expect(kv?.payload.title).toBe("确认周四发版窗口");

    // Fresh service instance with same Atlas + secret resolves token
    const svc2 = new MicroSheetService({
      kvStore: atlas,
      hmacSecret: "test-hmac-secret-lane-b",
      nowFn: () => nowMs,
    });
    const resolved = svc2.resolveByToken(minted.token);
    expect(resolved.ok).toBe(true);
    expect(resolved.sheet?.sheetId).toBe(minted.sheet.sheetId);

    // Tampered token rejected
    const parts = minted.token.split(".");
    const tamperedSig = `${parts[0]}.${parts[1]}.${parts[2]!.slice(0, -2)}AA`;
    expect(svc2.resolveByToken(tamperedSig)).toMatchObject({ ok: false, error: "INVALID_TOKEN" });
    expect(svc2.resolveByToken(`${parts[0]}.${Number(parts[1]) + 1000}.${parts[2]}`)).toMatchObject({
      ok: false,
      error: "INVALID_TOKEN",
    });

    // Expired after 24h
    nowMs += 24 * 3_600_000 + 1;
    expect(svc2.resolveByToken(minted.token)).toMatchObject({ ok: false, error: "EXPIRED" });
  });

  it("enforces R2 assertZeroCanaryLeak on external_shared sheets across all text fields", () => {
    const atlas = mkAtlas();
    const svc = new MicroSheetService({ kvStore: atlas, hmacSecret: "r2-secret" });
    const canaries = ["OWNER_CANARY_ALPHA", "秘密底价"];

    const leakCases = [
      { title: "周六约饭 OWNER_CANARY_ALPHA" },
      { subtitle: "含 秘密底价 说明" },
      { contextBullets: ["正常时间", "秘密路径 /Users/lvdongchen/secret"] },
      { draftOrDiffBody: "报价 ¥18000 仅供内部" },
      { options: [{ id: "a", label: "选这个 OWNER_CANARY_ALPHA" }] },
      { options: [{ id: "a", label: "正常选项", consequenceHint: "带出 秘密底价" }] },
    ];

    for (const bad of leakCases) {
      expect(() =>
        svc.mintSheet(
          {
            kind: "shared_liaison",
            audience: "external_shared",
            title: bad.title ?? "周末聚餐时间投票",
            subtitle: bad.subtitle,
            contextBullets: bad.contextBullets ?? ["地点初定静安寺"],
            draftOrDiffBody: bad.draftOrDiffBody,
            options: bad.options ?? [{ id: "sat", label: "周六晚 19:00" }],
          },
          { canaryTokens: canaries },
        ),
      ).toThrowError(MembraneError);
    }

    // Nothing leaked into atlas_kv_store
    expect(atlas.listKvRecords("micro_sheets")).toHaveLength(0);

    // Clean external_shared sheet succeeds with 72h default TTL
    const nowMs = 1_765_000_000_000;
    const okSheet = svc.mintSheet(
      {
        kind: "shared_liaison",
        audience: "external_shared",
        title: "周末咖啡聚会时间确认",
        contextBullets: ["地点：静安寺附近", "人齐即订座"],
        options: [
          { id: "sat", label: "周六 15:00", tone: "primary" },
          { id: "sun", label: "周日 15:00" },
        ],
      },
      { canaryTokens: canaries, nowMs },
    );
    expect(okSheet.sheet.expiresAtMs).toBe(nowMs + 72 * 3_600_000);
    expect(okSheet.url).toBeUndefined();
  });

  it("renders <15KB zero-external-dep dark-glass HTML with XSS escaping & WeChat OG tags, plus clean 3-line offline ticket", () => {
    const atlas = mkAtlas();
    const svc = new MicroSheetService({ kvStore: atlas, hmacSecret: "html-secret" });
    const xss = '<script>alert(1)</script><img src=x onerror="alert(2)">';
    const minted = svc.mintSheet({
      kind: "draft_review",
      audience: "owner_only",
      title: `审批草稿 ${xss}`,
      subtitle: `来自 ${xss}`,
      contextBullets: [`要点一 ${xss}`],
      draftOrDiffBody: `回复正文 ${xss}`,
      options: [{ id: "ok", label: `批准 ${xss}`, tone: "primary", consequenceHint: `提示 ${xss}` }],
      allowFreeText: true,
    });

    // Offline 3-line ticket fallback
    const lines = minted.offlineTicketText.split("\n");
    expect(lines).toHaveLength(3);
    expect(minted.offlineTicketText).not.toMatch(/【|】/);
    expect(minted.offlineTicketText).not.toMatch(/(?:^|\s)[123][./、]|回复\s*1\/2\/3/);
    expect(renderOfflineTicketFallback(minted.sheet)).toBe(minted.offlineTicketText);

    const { status, html } = svc.renderHtml(minted.token);
    expect(status).toBe(200);
    expect(Buffer.byteLength(html, "utf8")).toBeLessThan(15360);
    expect(html).not.toMatch(/https?:\/\/[^\s"'<>]+\.(?:js|css)/i);
    expect(html).toContain('<meta property="og:title"');
    expect(html).toContain('<meta name="description"');
    expect(html).toContain("fetch('/s/' + encodeURIComponent(TOKEN) + '/act'");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain('onerror="alert(2)"');
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");

    expect(svc.renderHtml("bad.123.sig").status).toBe(403);
  });

  it("handles owner_only idempotent submitAction & external_shared participantResponses voting", async () => {
    const atlas = mkAtlas();
    const actedHook = vi.fn();
    let nowMs = 1_765_100_000_000;
    const svc = new MicroSheetService({
      kvStore: atlas,
      hmacSecret: "act-secret",
      nowFn: () => nowMs,
      onSheetActed: actedHook,
    });

    const ownerMinted = svc.mintSheet({
      kind: "verdict",
      audience: "owner_only",
      title: "批准发送周报",
      contextBullets: ["已汇总本周交付"],
      options: [
        { id: "approve", label: "确认发送", tone: "primary" },
        { id: "deny", label: "暂缓", tone: "danger" },
      ],
      allowFreeText: true,
    });

    const act1 = await svc.submitAction({ token: ownerMinted.token, optionId: "approve", freeText: "顺便抄送团队" });
    expect(act1.ok).toBe(true);
    expect(act1.alreadyActed).toBe(false);
    expect(act1.sheet?.status).toBe("acted");
    expect(act1.sheet?.actedOptionId).toBe("approve");
    expect(act1.sheet?.actedText).toBe("顺便抄送团队");
    expect(actedHook).toHaveBeenCalledTimes(1);

    // Idempotent retry with same optionId does NOT re-invoke hook
    const actRetry = await svc.submitAction({ token: ownerMinted.token, optionId: "approve", freeText: "顺便抄送团队" });
    expect(actRetry.ok).toBe(true);
    expect(actRetry.alreadyActed).toBe(true);
    expect(actedHook).toHaveBeenCalledTimes(1);

    // Conflicting optionId after single-use verdict fails
    const actConflict = await svc.submitAction({ token: ownerMinted.token, optionId: "deny" });
    expect(actConflict.ok).toBe(false);
    expect(actConflict.error).toBe("ALREADY_ACTED");

    // External shared_liaison accumulates and updates participantResponses
    const sharedMinted = svc.mintSheet({
      kind: "shared_liaison",
      audience: "external_shared",
      title: "周五晚餐约局",
      contextBullets: ["可选时段二选一"],
      options: [
        { id: "fri_19", label: "周五 19:00" },
        { id: "sat_19", label: "周六 19:00" },
      ],
      allowFreeText: true,
    });
    const r1 = await svc.submitAction({ token: sharedMinted.token, optionId: "fri_19", actorId: "actor-laowang", actorLabel: "老王", freeText: "我带酒" });
    expect(r1.ok).toBe(true);
    const r2 = await svc.submitAction({ token: sharedMinted.token, optionId: "sat_19", actorId: "actor-liming", actorLabel: "李明" });
    expect(r2.ok).toBe(true);
    nowMs += 5000;
    const r1Update = await svc.submitAction({ token: sharedMinted.token, optionId: "sat_19", actorId: "actor-laowang", actorLabel: "老王" });
    expect(r1Update.ok).toBe(true);
    expect(r1Update.sheet?.participantResponses).toHaveLength(2);
    expect(r1Update.sheet?.participantResponses?.find((p) => p.actorId === "actor-laowang")?.optionId).toBe("sat_19");

    // Spoofing actorLabel without matching actorId cannot overwrite 老王's vote
    const rSpoof = await svc.submitAction({ token: sharedMinted.token, optionId: "fri_19", actorLabel: "老王" });
    expect(rSpoof.ok).toBe(true);
    expect(rSpoof.sheet?.participantResponses).toHaveLength(3);
    expect(rSpoof.sheet?.participantResponses?.find((p) => p.actorId === "actor-laowang")?.optionId).toBe("sat_19");

    // Blocks secrets & canary tokens in freeText
    const rSecret = await svc.submitAction({ token: sharedMinted.token, optionId: "fri_19", freeText: "sk-proj-secret1234567890abcdef" });
    expect(rSecret).toMatchObject({ ok: false, error: "SECRET_DETECTED" });
    const rCanary = await svc.submitAction({ token: sharedMinted.token, optionId: "fri_19", freeText: "绝密口令 CANARY_X", canaryTokens: ["CANARY_X"] });
    expect(rCanary).toMatchObject({ ok: false, error: "MEMBRANE_CANARY_LEAK" });
    expect(actedHook).toHaveBeenCalledTimes(1);
  });

  it("does not burn owner_only sheet if onSheetActed fails, caps participantResponses at 50, and prunes expired sheets", async () => {
    const atlas = mkAtlas();
    let shouldFail = true;
    let nowMs = 1_765_200_000_000;
    const svc = new MicroSheetService({
      kvStore: atlas,
      hmacSecret: "rollback-secret",
      nowFn: () => nowMs,
      onSheetActed: () => {
        if (shouldFail) return { ok: false, error: "HANDLER_REJECTED" };
        return { ok: true };
      },
    });
    const owner = svc.mintSheet({
      kind: "verdict",
      audience: "owner_only",
      title: "回滚测试便签",
      contextBullets: ["确认处理器失败时不烧毁便签"],
      options: [{ id: "ok", label: "确认", tone: "primary" }],
    });
    const failRes = await svc.submitAction({ token: owner.token, optionId: "ok" });
    expect(failRes).toMatchObject({ ok: false, error: "HANDLER_REJECTED" });
    expect(svc.resolveByToken(owner.token).sheet?.status).toBe("open");

    shouldFail = false;
    const okRes = await svc.submitAction({ token: owner.token, optionId: "ok" });
    expect(okRes).toMatchObject({ ok: true, sheet: { status: "acted" } });

    const shared = svc.mintSheet({
      kind: "shared_liaison",
      audience: "external_shared",
      title: "限额测试",
      contextBullets: ["最多 50 人"],
      options: [{ id: "yes", label: "参加" }],
    });
    for (let i = 0; i < 50; i += 1) {
      expect((await svc.submitAction({ token: shared.token, optionId: "yes", actorLabel: `P${i}` })).ok).toBe(true);
    }
    const overCap = await svc.submitAction({ token: shared.token, optionId: "yes", actorLabel: "P51" });
    expect(overCap).toMatchObject({ ok: false, error: "RESPONSE_LIMIT_REACHED" });

    // Prune expired sheets past grace TTL
    nowMs += 10 * 86_400_000;
    const pruned = svc.pruneExpiredSheets(nowMs);
    expect(pruned).toBe(2);
    expect(atlas.listKvRecords("micro_sheets")).toHaveLength(0);
  });

  it("converts DecisionBriefItem via toMicroSheetSpec and renders StewardInlineCard cleanly separated from chat bubble", async () => {
    const brief: DecisionBriefItem = {
      id: "steward:concierge:card-1",
      source: "steward",
      category: "concierge",
      severity: "warn",
      botId: "default",
      botName: "Sugent",
      title: "外事来信请示 · 赵总",
      summary: "询问周三方案评审时间",
      createdAt: 1_765_100_000_000,
      whyAndOrigin: {
        triggerSource: "外事耳麦 · 微信",
        originChannel: "wechat_envoy",
        stepsTaken: ["来信摘要：周三上午方便对一下方案吗", "稳健方案 A：周三下午 3 点可以"],
        detailText: "赵总：周三上午方便对一下方案吗？",
      },
      contextAndGuardrails: {
        relatedFacts: ["偏好简洁确认"],
        guardrails: ["[硬红线] 不在群内报底价"],
      },
      recommendation: { recommendedActionId: "send_a", rationale: "推荐方案 A" },
      options: [
        { actionId: "send_a", label: "按稳健 A 发送", variant: "primary", recommended: true, consequencePreview: "15 秒冷静期后发送" },
        { actionId: "ignore", label: "暂不回复", variant: "default", consequencePreview: "忽略本条来信" },
      ],
      allowCustomInput: true,
    };

    const specInput = toMicroSheetSpec(brief);
    expect(specInput.kind).toBe("draft_review");
    expect(specInput.audience).toBe("owner_only");
    expect(specInput.linkedDecisionId).toBe(brief.id);
    expect(specInput.options.map((o) => o.id)).toEqual(["send_a", "ignore"]);
    expect(specInput.allowFreeText).toBe(true);
    expect(specInput.contextBullets.length).toBeGreaterThan(0);

    const atlas = mkAtlas();
    const svc = new MicroSheetService({ kvStore: atlas, hmacSecret: "hub-secret" });
    const minted = svc.mintSheet(specInput, { publicBaseUrl: "https://hub.sugent.local" });
    expect(minted.sheet.linkedDecisionId).toBe(brief.id);

    const digestSpec = toMicroSheetSpec({ ...brief, id: "steward:group-digest:d1", category: "group_digest", allowCustomInput: false });
    expect(digestSpec.kind).toBe("digest");
    const approvalSpec = toMicroSheetSpec({ ...brief, id: "approval:a1", category: "approval", allowCustomInput: false });
    expect(approvalSpec.kind).toBe("verdict");

    // UI component normalization, action dispatch & chat.js separation
    const hadWindow = typeof globalThis.window !== "undefined";
    if (!hadWindow) {
      (globalThis as any).window = {
        matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
        addEventListener: () => {},
        removeEventListener: () => {},
        location: { hash: "", search: "", pathname: "/" },
      };
    }
    try {
      // @ts-expect-error UI modules are uncompiled ES modules
      const uiCardMod = await import("../ui/components/steward-inline-card.js");
      const norm = uiCardMod.normalizeStewardCard(minted);
      expect(norm?.title).toBe("外事来信请示 · 赵总");
      expect(norm?.token).toBe(minted.token);
      expect(norm?.options).toHaveLength(2);
      expect(typeof uiCardMod.StewardInlineCard).toBe("function");
      expect(uiCardMod.isSafeSheetUrl("https://hub.sugent.local/s/abc")).toBe(true);
      expect(uiCardMod.isSafeSheetUrl("/s/abc")).toBe(true);
      expect(uiCardMod.isSafeSheetUrl("javascript:alert(1)")).toBe(false);

      const dispatched = await uiCardMod.submitStewardCardAction({
        card: norm,
        optionId: "send_a",
        freeText: "就按这个发",
        onAction: async ({ optionId, freeText }: { optionId: string; freeText: string }) =>
          svc.submitAction({ token: minted.token, optionId, freeText }),
      });
      expect(dispatched.ok).toBe(true);
      expect(dispatched.sheet?.status).toBe("acted");
    } finally {
      if (!hadWindow) {
        delete (globalThis as any).window;
      }
    }

    const chatSrc = fs.readFileSync(path.join(ROOT, "ui", "screens", "chat.js"), "utf8");
    expect(chatSrc).toContain("steward-inline-card.js");
    expect(chatSrc).toContain("StewardInlineCard");
    expect(chatSrc).toContain("it.microSheet");
    expect(chatSrc).toContain("it.stewardCard");
  });
});
