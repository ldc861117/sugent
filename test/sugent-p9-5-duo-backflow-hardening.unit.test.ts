import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { looksDuoSecret } from "../src/sugent/index.js";

const HTTP_PROTO = ["http", "://"].join("");
const LOOPBACK = ["127", "0", "0", "1"].join(".");

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function createDuoTestApp(opts?: { duoBridgeToken?: string }) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p9-5-duo-"));
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p9-5-home-"));
  const adminUiToken = "admin-owner-ui-token-p95-0001";
  const cfg = loadConfig({
    dataDir,
    env: {
      AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
      AMB_UI_PORT: "0",
      AMB_UI_TOKEN: adminUiToken,
      AMB_AGENT: "off",
      AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
    },
  });
  const app = new App(cfg, {
    printQrToTerminal: false,
    fileLog: false,
    stewardHomeDir: homeDir,
    opsEnv: opts?.duoBridgeToken ? { SUGENT_DUO_BRIDGE_TOKEN: opts.duoBridgeToken } : {},
  });
  await app.start();
  cleanups.push(async () => {
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(homeDir, { recursive: true, force: true });
  });
  return { app, dataDir, homeDir, adminUiToken };
}

describe("Wave P9.5 — Duo Backflow Hardening, Passive Sync & Bridge Diagnostics", () => {
  it("1. prevents P9.1 false-positive MEMBRANE_CANARY_LEAK when owner ledger mentions partner label while still blocking confidential canaries and keeping SSE clean", async () => {
    const duoToken = "duo-p95-bridge-token-andy-gillna-01";
    const { app } = await createDuoTestApp({ duoBridgeToken: duoToken });

    // Seed an owner commitment referencing partner label "Andy" (triggered P9.1 crash) AND a real confidential canary
    app.stewardService.ledger.upsertCommitment({
      partition: "work_project",
      direction: "i_owe",
      counterpartyOrRef: "Andy",
      summary: "整理个人周度架构笔记",
    });
    app.stewardService.ledger.upsertCommitment({
      partition: "work_project",
      direction: "i_owe",
      counterpartyOrRef: "ProjectApolloSecret",
      summary: "确认底价 ¥880000 合同",
    });

    const sseRes = await app.web!.inject("/amb/api/steward/duo/converse", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-amb-token": "",
        "x-sugent-duo-token": duoToken,
        accept: "text/event-stream",
      },
      body: JSON.stringify({
        spaceId: "andy-gillna",
        speaker: "M",
        stream: true,
        partnerLabels: { M: "Andy", W: "Gillna" },
        messages: [{ role: "user", content: "这周收尾有点累，怎么温和对齐周末安排？" }],
      }),
    });

    expect(sseRes.status).toBe(200);
    expect(sseRes.text).toContain('"type":"delta"');
    expect(sseRes.text).toContain('"type":"done"');
    expect(sseRes.text).toContain("data: [DONE]");
    expect(sseRes.text).not.toContain("ProjectApolloSecret");
    expect(sseRes.text).not.toContain("880000");

    const diag = app.stewardService.duoCrystallizer.getBridgeDiagnostics();
    expect(diag.bridgeTokenConfigured).toBe(true);
    expect(diag.configuredTokenCount).toBe(1);
    expect(diag.totalRequestsAccepted).toBeGreaterThanOrEqual(1);
    expect(diag.totalRequestsRejected).toBe(0);
  });

  it("2. verifies X-Sugent-Duo-Token independently of proxy Authorization headers and logs rejected auth reasons without leaking secrets", async () => {
    const duoToken = "duo-p95-bridge-token-header-check-02";
    const { app } = await createDuoTestApp({ duoBridgeToken: duoToken });

    // Proxy Basic auth header alongside valid X-Sugent-Duo-Token must succeed on /duo/*
    const okBasicShadow = await app.web!.inject("/amb/api/steward/duo/vault?spaceId=andy-gillna", {
      method: "GET",
      headers: {
        "x-amb-token": "",
        authorization: "Basic dXNlcjpwYXNz",
        "x-sugent-duo-token": duoToken,
      },
    });
    expect(okBasicShadow.status).toBe(200);

    // Unrelated Bearer header alongside valid X-Sugent-Duo-Token must also succeed on /duo/*
    const okBearerShadow = await app.web!.inject("/amb/api/steward/duo/vault?spaceId=andy-gillna", {
      method: "GET",
      headers: {
        "x-amb-token": "",
        authorization: "Bearer unrelated-gateway-jwt",
        "x-sugent-duo-token": duoToken,
      },
    });
    expect(okBearerShadow.status).toBe(200);

    // Still strictly 401-blocked from owner_private workbench (zero privilege escalation)
    const blockedWorkbench = await app.web!.inject("/amb/api/steward/workbench", {
      method: "GET",
      headers: {
        "x-amb-token": "",
        "x-sugent-duo-token": duoToken,
      },
    });
    expect(blockedWorkbench.status).toBe(401);

    // Wrong token is rejected with 401 and recorded in bridge diagnostics
    const wrongRes = await app.web!.inject("/amb/api/steward/duo/vault", {
      method: "GET",
      headers: {
        "x-amb-token": "",
        "x-sugent-duo-token": "wrong-duo-token-secret-99999",
      },
    });
    expect(wrongRes.status).toBe(401);

    const diag = app.stewardService.duoCrystallizer.getBridgeDiagnostics();
    expect(diag.totalRequestsRejected).toBe(1);
    expect(diag.lastErrorReason).toBe("auth_token_mismatch");
    expect(JSON.stringify(diag)).not.toContain(duoToken);
    expect(JSON.stringify(diag)).not.toContain("wrong-duo-token-secret-99999");

    // When bridge token is not configured at all, 401 reports bridge_token_not_configured
    const unconfigured = await createDuoTestApp();
    const uncfgRes = await unconfigured.app.web!.inject("/amb/api/steward/duo/vault", {
      method: "GET",
      headers: { "x-amb-token": "", "x-sugent-duo-token": "any-token-123456" },
    });
    expect(uncfgRes.status).toBe(401);
    const uncfgDiag = unconfigured.app.stewardService.duoCrystallizer.getBridgeDiagnostics();
    expect(uncfgDiag.bridgeTokenConfigured).toBe(false);
    expect(uncfgDiag.lastErrorReason).toBe("bridge_token_not_configured");
  });

  it("3. distinguishes benign Chinese emotional metaphors from real secrets in looksDuoSecret across vault and Atlas", () => {
    expect(looksDuoSecret("两人的情绪密码：先给安心信号再展开理性讨论")).toBe(false);
    expect(looksDuoSecret("我们的相处密码是周五晚留白散步")).toBe(false);
    expect(looksDuoSecret("双方安心口令：我在认真想方案，稍后回你")).toBe(false);
    expect(looksDuoSecret("合盘性格密码：1. 高开放性探索 2. 强边界守护")).toBe(false);

    // Real secrets must remain 100% blocked
    expect(looksDuoSecret("sk-proj-1234567890abcdefghijklmnop")).toBe(true);
    expect(looksDuoSecret("我的登录密码是 Abc12345!")).toBe(true);
    expect(looksDuoSecret("WiFi密码：884812")).toBe(true);
    expect(looksDuoSecret("情绪密码：123456")).toBe(true);
    expect(looksDuoSecret("情绪密码：sk-1234567890abcdefghijklmnop")).toBe(true);
    expect(looksDuoSecret("银行卡密码：六个八")).toBe(true);
  });

  it("4. ingests shared synastrySummary during W-speaker /duo/converse while strictly isolating W chat turns from M reflections", async () => {
    const duoToken = "duo-p95-bridge-token-w-synastry-04";
    const { app } = await createDuoTestApp({ duoBridgeToken: duoToken });

    const res = await app.web!.inject("/amb/api/steward/duo/converse", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-amb-token": "",
        "x-sugent-duo-token": duoToken,
      },
      body: JSON.stringify({
        spaceId: "andy-gillna",
        speaker: "W",
        stream: false,
        baselineContext: "合盘情绪密码：Pluto 偏压缩自稳，Charon 偏敏锐感知，先给温柔信标即可同频。",
        messages: [
          {
            role: "user",
            content: "W_PRIVATE_CHAT_MESSAGE_MUST_NOT_ENTER_OWNER_REFLECTIONS",
          },
        ],
      }),
    });
    expect(res.status).toBe(200);

    const pano = app.stewardService.getOwnerDuoPanoramicView();
    expect(pano.synastrySummary).toContain("合盘情绪密码");
    expect(JSON.stringify(pano.ownerReflections)).not.toContain(
      "W_PRIVATE_CHAT_MESSAGE_MUST_NOT_ENTER_OWNER_REFLECTIONS",
    );

    const portrait = app.stewardService.buildHolisticOwnerPortraitSnapshot();
    expect(portrait.tier2AbductivePortrait.relationalGrounding.hasDuoMemory).toBe(true);
    expect(portrait.tier2AbductivePortrait.relationalGrounding.synastrySummary).toContain("合盘情绪密码");
  });

  it("5. supports idempotent zero-LLM POST /amb/api/steward/duo/sync with strict W-diary isolation, candidate sovereignty, and panoramic_portrait bridge telemetry", async () => {
    const duoToken = "duo-p95-bridge-token-passive-sync-05";
    const { app } = await createDuoTestApp({ duoBridgeToken: duoToken });

    const syncPayload = {
      spaceId: "andy-gillna",
      partnerLabels: { M: "Andy", W: "Gillna" },
      synastrySummary: "双星相处密码：理性架构与感性温存互为锚点，高压期先给在场确认再留白。",
      diaries: [
        {
          id: "d-m-101",
          date: "2026-11-28",
          author: "M",
          title: "初冬散步记",
          content: "把工作收口后一起散步，我们的安心口令：先放下手机聊生活。",
          mood: "calm",
        },
        {
          id: "d-m-secret",
          date: "2026-11-28",
          author: "M",
          title: "误贴密钥",
          content: "测试密钥 sk-proj-9999999999abcdefghijklm 不应入库",
        },
        {
          id: "d-w-202",
          date: "2026-11-28",
          author: "W",
          title: "W单方私密日志",
          content: "W_UNSHARED_DIARY_CANARY_998877_NEVER_LEAK",
        },
      ],
      reconciles: [
        {
          targetMonth: "2026-11",
          author: "M",
          summaryText: "11月沟通顺畅，减少深夜谈难题",
          actionKeep: "每周五晚留白散步",
          actionAdjust: "忙时先发安心信号再静音处理",
        },
      ],
      crystals: [
        {
          id: "crys-synced-coendorsed",
          topicKey: "friday-walk",
          kind: "consensus_tacit",
          status: "crystallized",
          title: "周五晚留白散步默契",
          summary: "周五下班后收起工作议题，留出完整散步与晚餐窗口",
          endorsedBy: ["M", "W"],
        },
        {
          id: "crys-synced-single",
          topicKey: "morning-coffee",
          kind: "consensus_tacit",
          status: "crystallized", // Only single-endorsed -> MUST stay candidate!
          title: "周日早间咖啡闲聊",
          summary: "周日上午一起手冲咖啡轻松聊天",
          endorsedBy: ["M"],
        },
      ],
      commitments: [
        {
          id: "dcom-synced-1",
          category: "quality_time",
          title: "周五晚散步不谈工作",
          detail: "把晚饭后 1 小时完全留给彼此",
          proposer: "both",
          status: "echoed",
          echoCount: 2,
          lastEchoNote: "上周五很轻松",
        },
      ],
      reports: [
        {
          id: "dsyn-synced-1",
          scopeType: "30d",
          scopeLabel: "11月双星复盘",
          requestedBy: "M",
          headline: "秩序与温柔同频的十一月",
          orbitPulseSummary: "双方在高压推进与周末留白之间找到了更舒服的节奏。",
          createdAt: "2026-11-28T12:00:00Z",
        },
      ],
    };

    // Call /duo/sync 3 consecutive times to prove strict idempotency & no accidental candidate promotion
    let lastSyncJson: any = null;
    for (let i = 0; i < 3; i++) {
      const syncRes = await app.web!.inject("/amb/api/steward/duo/sync", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-amb-token": "",
          "x-sugent-duo-token": duoToken,
        },
        body: JSON.stringify(syncPayload),
      });
      expect(syncRes.status).toBe(200);
      lastSyncJson = JSON.parse(syncRes.text);
      expect(lastSyncJson.ok).toBe(true);
      expect(lastSyncJson.skippedSecretCount).toBe(1);
    }

    const vault = app.stewardService.duoCrystallizer.getVaultSnapshot("andy-gillna");
    expect(vault.crystals.crystallized.map((c) => c.id)).toContain("crys-synced-coendorsed");
    expect(vault.crystals.crystallized.map((c) => c.id)).not.toContain("crys-synced-single");
    const singleCand = vault.crystals.candidates.find((c) => c.id === "crys-synced-single");
    expect(singleCand?.status).toBe("candidate");
    expect(singleCand?.reinforcements).toBe(1);
    expect(vault.recentReports.filter((r) => r.id === "dsyn-synced-1")).toHaveLength(1);

    // Panoramic portrait via DSH steward_fleet must show rich Duo memory + bridge telemetry + 0% W diary leak
    const dshPano = await app.stewardService.executeDshStewardFleetOp({
      op: "panoramic_portrait",
      isGroup: false,
    });
    expect(dshPano.ok).toBe(true);
    const serialized = JSON.stringify(dshPano);
    expect(serialized).not.toContain("W_UNSHARED_DIARY_CANARY_998877_NEVER_LEAK");
    expect(serialized).not.toContain("sk-proj-9999999999abcdefghijklm");
    expect(serialized).not.toContain(duoToken);

    const grounding = (dshPano.portrait as any).tier2AbductivePortrait.relationalGrounding;
    expect(grounding.hasDuoMemory).toBe(true);
    expect(grounding.synastrySummary).toContain("双星相处密码");
    expect(grounding.keyTacitCrystals.length).toBeGreaterThanOrEqual(1);
    expect(grounding.activeDuoAgreements.length).toBeGreaterThanOrEqual(1);
    expect(grounding.ownerReflections.some((r: string) => r.includes("初冬散步记"))).toBe(true);

    const bridge = (dshPano as any).duoBridge;
    expect(bridge.bridgeTokenConfigured).toBe(true);
    expect(bridge.storedSpaceIds).toContain("andy-gillna");
    expect(bridge.primarySpaceId).toBe("andy-gillna");
    expect(bridge.totalSecretFilteredDrops).toBe(3);
    expect(bridge.lastSyncCounts.crystalsUpserted).toBe(2);
    expect(bridge.lastSyncCounts.reportsUpserted).toBe(1);

    // Also verify workbench duoSummary.bridge matches and Atlas has synced nodes
    const wb = app.stewardService.getWorkbench("owner_private");
    expect(wb.duoSummary?.bridge?.primarySpaceId).toBe("andy-gillna");
    expect(wb.duoSummary?.activeCrystalCount).toBe(1);
    expect(app.stewardService.atlas.getNode("duo-synastry:andy-gillna")?.summary).toContain("双星相处密码");
  });
});
