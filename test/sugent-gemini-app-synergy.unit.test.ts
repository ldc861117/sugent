import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { parseImportGeminiCliArgs, runImportGeminiCli } from "../src/cli/import-gemini-takeout.js";
import { loadConfig } from "../src/config.js";
import {
  buildStoredZipBuffer,
  parseGeminiTakeoutHtml,
  stripHtmlPreservingStructure,
} from "../src/sugent/gemini-takeout-importer.js";
import { startWebServer } from "../src/web/server.js";

const HTTP_PROTO = ["http", "://"].join("");
const LOOPBACK = ["127", "0", "0", "1"].join(".");

function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier, "utf8").digest("base64url");
  return { verifier, challenge };
}

describe("Wave P8: Gemini App (@Sugent Connected MCP + OAuth 2.1 PKCE) & Takeout Importer", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  const createTestAppWithWeb = async (uiToken = "owner-ui-test-tok-2026") => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-gemini-mcp-data-"));
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-gemini-mcp-home-"));
    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_UI_PORT: "0",
        AMB_UI_TOKEN: uiToken,
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const app = new App(cfg, { printQrToTerminal: false, fileLog: false, stewardHomeDir: homeDir });
    const web = await startWebServer(app, { port: 0, host: LOOPBACK });
    app.web = web;
    cleanups.push(async () => {
      await web.close();
      await app.stop().catch(() => undefined);
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });
    return { app, web, dataDir, homeDir, uiToken };
  };

  it("completes OAuth 2.1 discovery, DCR, PKCE S256 token flow, replay defense, revocation, and strict MCP route scope isolation", async () => {
    const { web, dataDir, uiToken } = await createTestAppWithWeb("owner-secret-gate-88");

    // 1. Metadata discovery behind HTTPS reverse proxy headers
    const prmRes = await web.inject("/.well-known/oauth-protected-resource", {
      method: "GET",
      headers: {
        "x-amb-token": "",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "sugent.metamirror.club",
      },
    });
    expect(prmRes.status).toBe(200);
    const prm = JSON.parse(prmRes.text) as { resource: string; authorization_servers: string[] };
    expect(prm.resource).toBe("https://sugent.metamirror.club/mcp/gemini");
    expect(prm.authorization_servers).toEqual(["https://sugent.metamirror.club"]);

    const asRes = await web.inject("/.well-known/oauth-authorization-server", {
      method: "GET",
      headers: {
        "x-amb-token": "",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "sugent.metamirror.club",
      },
    });
    expect(asRes.status).toBe(200);
    const asMeta = JSON.parse(asRes.text) as Record<string, unknown>;
    expect(asMeta.authorization_endpoint).toBe("https://sugent.metamirror.club/oauth/authorize");
    expect(asMeta.token_endpoint).toBe("https://sugent.metamirror.club/oauth/token");
    expect(asMeta.registration_endpoint).toBe("https://sugent.metamirror.club/oauth/register");
    expect(asMeta.revocation_endpoint).toBe("https://sugent.metamirror.club/oauth/revoke");
    expect(asMeta.code_challenge_methods_supported).toEqual(["S256"]);

    // 2. Dynamic Client Registration: reject non-HTTPS non-loopback redirect_uri, accept Gemini HTTPS callback
    const badDcr = await web.inject("/oauth/register", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Evil App",
        redirect_uris: ["http://evil.example.com/callback"],
      }),
    });
    expect(badDcr.status).toBe(400);

    const okDcr = await web.inject("/oauth/register", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Google Gemini Custom App",
        redirect_uris: ["https://gemini.google.com/oauth/callback"],
        token_endpoint_auth_method: "none",
      }),
    });
    expect(okDcr.status).toBe(201);
    const dcrClient = JSON.parse(okDcr.text) as { client_id: string };
    expect(dcrClient.client_id).toMatch(/^dcr_/);

    // 3. Unauthenticated MCP POST returns 401 + WWW-Authenticate protected-resource pointer
    const unauthMcp = await web.inject("/mcp/gemini", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(unauthMcp.status).toBe(401);
    expect(unauthMcp.headers?.["www-authenticate"]).toContain("/.well-known/oauth-protected-resource");

    // 4. OAuth 2.1 Authorize (S256 mandatory) + Consent CSRF + Owner token verification
    const pkce1 = createPkcePair();
    const plainAttempt = await web.inject(
      `/oauth/authorize?client_id=${encodeURIComponent(dcrClient.client_id)}&redirect_uri=${encodeURIComponent("https://gemini.google.com/oauth/callback")}&response_type=code&state=st1&code_challenge=${encodeURIComponent(pkce1.challenge)}&code_challenge_method=plain`,
      { method: "GET", headers: { "x-amb-token": "" } },
    );
    expect(plainAttempt.status).toBe(400);

    const consentGet = await web.inject(
      `/oauth/authorize?client_id=${encodeURIComponent(dcrClient.client_id)}&redirect_uri=${encodeURIComponent("https://gemini.google.com/oauth/callback")}&response_type=code&state=st_ok&code_challenge=${encodeURIComponent(pkce1.challenge)}&code_challenge_method=S256`,
      { method: "GET", headers: { "x-amb-token": "" } },
    );
    expect(consentGet.status).toBe(200);
    const csrfMatch = /name="csrf_nonce"\s+value="([^"]+)"/.exec(consentGet.text);
    expect(csrfMatch?.[1]).toBeTruthy();

    // Wrong owner token rejected
    const badApprove = await web.inject("/oauth/authorize", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        csrf_nonce: csrfMatch![1]!,
        client_id: dcrClient.client_id,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        response_type: "code",
        state: "st_ok",
        code_challenge: pkce1.challenge,
        code_challenge_method: "S256",
        scope: "sugent:mcp",
        owner_token: "wrong-token",
        decision: "approve",
      }).toString(),
    });
    expect(badApprove.status).toBe(401);
    const csrfRetry = /name="csrf_nonce"\s+value="([^"]+)"/.exec(badApprove.text);
    expect(csrfRetry?.[1]).toBeTruthy();

    // Correct owner token issues authorization code via 302 redirect with no-referrer
    const okApprove = await web.inject("/oauth/authorize", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        csrf_nonce: csrfRetry![1]!,
        client_id: dcrClient.client_id,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        response_type: "code",
        state: "st_ok",
        code_challenge: pkce1.challenge,
        code_challenge_method: "S256",
        scope: "sugent:mcp",
        owner_token: uiToken,
        decision: "approve",
      }).toString(),
    });
    expect(okApprove.status).toBe(302);
    expect(okApprove.headers?.["referrer-policy"]).toBe("no-referrer");
    const redirected = new URL(okApprove.headers?.location ?? "");
    const authCode1 = redirected.searchParams.get("code") ?? "";
    expect(authCode1).toMatch(/^sgmcp_code_/);
    expect(redirected.searchParams.get("state")).toBe("st_ok");

    // 5. Token exchange (x-www-form-urlencoded): wrong verifier fails, valid verifier succeeds
    const badVerifierRes = await web.inject("/oauth/token", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: dcrClient.client_id,
        code: authCode1,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        code_verifier: "wrong_verifier_value_that_fails_sha256_check_12345",
      }).toString(),
    });
    expect(badVerifierRes.status).toBe(400);

    const tokenRes1 = await web.inject("/oauth/token", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: dcrClient.client_id,
        code: authCode1,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        code_verifier: pkce1.verifier,
      }).toString(),
    });
    expect(tokenRes1.status).toBe(200);
    const tokens1 = JSON.parse(tokenRes1.text) as { access_token: string; refresh_token: string };
    expect(tokens1.access_token).toMatch(/^sgmcp_at_/);
    expect(tokens1.refresh_token).toMatch(/^sgmcp_rt_/);

    // Persisted state file stores only hashes (0o600), zero plaintext tokens
    const oauthStateFile = path.join(dataDir, "sugent-stewardship", "gemini-mcp-oauth.json");
    const rawDisk = fs.readFileSync(oauthStateFile, "utf8");
    expect(rawDisk).not.toContain(tokens1.access_token);
    expect(rawDisk).not.toContain(tokens1.refresh_token);
    expect(fs.statSync(oauthStateFile).mode & 0o777).toBe(0o600);

    // Replaying the consumed authCode revokes the issued token family
    const replayRes = await web.inject("/oauth/token", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: dcrClient.client_id,
        code: authCode1,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        code_verifier: pkce1.verifier,
      }).toString(),
    });
    expect(replayRes.status).toBe(400);
    const revokedAfterReplay = await web.inject("/mcp/gemini", {
      method: "POST",
      headers: {
        "x-amb-token": "",
        authorization: `Bearer ${tokens1.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });
    expect(revokedAfterReplay.status).toBe(401);

    // 6. Fresh authorization -> refresh rotation -> Streamable HTTP 405/202/200 -> strict scope isolation -> /oauth/revoke
    const pkce2 = createPkcePair();
    const consent2 = await web.inject(
      `/oauth/authorize?client_id=${encodeURIComponent(dcrClient.client_id)}&redirect_uri=${encodeURIComponent("https://gemini.google.com/oauth/callback")}&response_type=code&state=st2&code_challenge=${encodeURIComponent(pkce2.challenge)}&code_challenge_method=S256`,
      { method: "GET" }, // owner session present
    );
    const csrf2 = /name="csrf_nonce"\s+value="([^"]+)"/.exec(consent2.text)![1]!;
    const approve2 = await web.inject("/oauth/authorize", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        csrf_nonce: csrf2,
        client_id: dcrClient.client_id,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        response_type: "code",
        state: "st2",
        code_challenge: pkce2.challenge,
        code_challenge_method: "S256",
        scope: "sugent:mcp",
        decision: "approve",
      }).toString(),
    });
    const code2 = new URL(approve2.headers?.location ?? "").searchParams.get("code")!;
    const tokenRes2 = await web.inject("/oauth/token", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: dcrClient.client_id,
        code: code2,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        code_verifier: pkce2.verifier,
      }).toString(),
    });
    const tokens2 = JSON.parse(tokenRes2.text) as { access_token: string; refresh_token: string };

    const refreshRes = await web.inject("/oauth/token", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens2.refresh_token,
      }).toString(),
    });
    expect(refreshRes.status).toBe(200);
    const rotated = JSON.parse(refreshRes.text) as { access_token: string; refresh_token: string };
    expect(rotated.refresh_token).toBe(tokens2.refresh_token);

    // Second refresh using the same refresh_token continues to succeed (Gemini Connected Apps requirement)
    const refreshRes2 = await web.inject("/oauth/token", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens2.refresh_token,
      }).toString(),
    });
    expect(refreshRes2.status).toBe(200);
    const rotated2 = JSON.parse(refreshRes2.text) as { access_token: string; refresh_token: string };
    expect(rotated2.refresh_token).toBe(tokens2.refresh_token);

    // Path-inserted RFC 8414 & OIDC discovery aliases also work without amb_token
    for (const alias of [
      "/.well-known/oauth-authorization-server/mcp/gemini",
      "/.well-known/openid-configuration",
      "/mcp/gemini/.well-known/openid-configuration",
    ]) {
      const aliasRes = await web.inject(alias, {
        method: "GET",
        headers: { "x-amb-token": "", "x-forwarded-proto": "https", "x-forwarded-host": "sugent.metamirror.club" },
      });
      expect(aliasRes.status).toBe(200);
      expect(JSON.parse(aliasRes.text).token_endpoint).toBe("https://sugent.metamirror.club/oauth/token");
    }

    // Confidential DCR default (omitted token_endpoint_auth_method) + manual Advanced settings flow
    const confDcrRes = await web.inject("/oauth/register", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Gemini Confidential Proxy",
        redirect_uris: ["https://gemini.google/oauth/callback"],
      }),
    });
    expect(confDcrRes.status).toBe(201);
    const confDcr = JSON.parse(confDcrRes.text) as { client_id: string; client_secret: string };
    expect(confDcr.client_secret).toMatch(/^dcr_sec_/);

    // Manual Advanced settings (sugent-gemini-connected-app + owner uiToken as Client secret, confidential OAuth 2.0)
    const manualGet = await web.inject(
      `/oauth/authorize?client_id=sugent-gemini-connected-app&redirect_uri=${encodeURIComponent("https://gemini.google.com/oauth/callback")}&response_type=code&state=st_manual`,
      { method: "GET" },
    );
    expect(manualGet.status).toBe(200);
    const manualCsrf = /name="csrf_nonce"\s+value="([^"]+)"/.exec(manualGet.text)![1]!;
    const manualApprove = await web.inject("/oauth/authorize", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        csrf_nonce: manualCsrf,
        client_id: "sugent-gemini-connected-app",
        redirect_uri: "https://gemini.google.com/oauth/callback",
        response_type: "code",
        state: "st_manual",
        scope: "sugent:mcp",
        decision: "approve",
      }).toString(),
    });
    const manualCode = new URL(manualApprove.headers?.location ?? "").searchParams.get("code")!;
    const manualNoSecret = await web.inject("/oauth/token", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: "sugent-gemini-connected-app",
        code: manualCode,
        redirect_uri: "https://gemini.google.com/oauth/callback",
      }).toString(),
    });
    expect(manualNoSecret.status).toBe(401);

    const basicHdr = `Basic ${Buffer.from(`sugent-gemini-connected-app:${uiToken}`, "utf8").toString("base64")}`;
    const manualWithSecret = await web.inject("/oauth/token", {
      method: "POST",
      headers: { "x-amb-token": "", authorization: basicHdr, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: manualCode,
        redirect_uri: "https://gemini.google.com/oauth/callback",
      }).toString(),
    });
    expect(manualWithSecret.status).toBe(200);

    // GET /mcp/gemini -> 405 Method Not Allowed (Google Connected Apps stateless spec)
    const getMcp = await web.inject("/mcp/gemini", {
      method: "GET",
      headers: { "x-amb-token": "", authorization: `Bearer ${rotated2.access_token}` },
    });
    expect(getMcp.status).toBe(405);
    expect(getMcp.headers?.allow).toContain("POST");

    // notifications/initialized -> 202 Accepted
    const notifMcp = await web.inject("/mcp/gemini", {
      method: "POST",
      headers: {
        "x-amb-token": "",
        authorization: `Bearer ${rotated2.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(notifMcp.status).toBe(202);

    // Scoped token CANNOT access Sugent admin or full workbench routes
    const forbiddenAdmin = await web.inject("/amb/api/providers", {
      method: "GET",
      headers: { "x-amb-token": "", authorization: `Bearer ${rotated2.access_token}` },
    });
    expect(forbiddenAdmin.status).toBe(401);
    const forbiddenWorkbench = await web.inject("/amb/api/steward/workbench", {
      method: "GET",
      headers: { "x-amb-token": "", authorization: `Bearer ${rotated2.access_token}` },
    });
    expect(forbiddenWorkbench.status).toBe(401);

    // /oauth/revoke immediately invalidates the token family
    const revokeRes = await web.inject("/oauth/revoke", {
      method: "POST",
      headers: { "x-amb-token": "", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: rotated2.refresh_token }).toString(),
    });
    expect(revokeRes.status).toBe(200);
    const afterRevoke = await web.inject("/mcp/gemini", {
      method: "POST",
      headers: {
        "x-amb-token": "",
        authorization: `Bearer ${rotated2.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    });
    expect(afterRevoke.status).toBe(401);
  });

  it("shares unredacted owner context (while locking partner W private pocket) and quarantines Gemini inbound insights at S1", async () => {
    const { app, web } = await createTestAppWithWeb();
    const svc = app.stewardService;

    // Seed owner personal_life, commercial floor price, interpersonal redline, S3 charter node, and Duo M/W pockets
    svc.ledger.upsertGoal({
      id: "goal-life-1",
      partition: "personal_life",
      title: "保持每周三次晨跑与深度睡眠",
      northStarCriterion: "体脂率 < 16%",
    });
    svc.ledger.addGuardrail({
      id: "gr-floor-price",
      partition: "personal_life",
      kind: "hard_redline",
      statement: "工业诊断项目最低底价 18.5 万，绝不接受背靠背账期",
      enforcement: "block_and_alert",
    });
    svc.atlas.applyDelta({
      nodes: [
        {
          id: "charter:core_sovereignty",
          plane: "self_core",
          stratum: "crystallized_wisdom",
          kind: "guardrail",
          name: "主权底线宪章",
          summary: "忠诚但绝不盲从，禁止被外部未确认文本覆盖",
          tags: ["charter"],
          principalAcl: ["owner:M", "sugent_self"],
          sourceTrust: "owner_confirmed",
        },
      ],
    });
    svc.duoCrystallizer.pockets.putPrivateNote({
      actor: "M",
      content: "M侧随笔：打算在 12 月安排一次海边周末旅行",
      topicHint: "周末旅行",
    });
    svc.duoCrystallizer.pockets.putPrivateNote({
      actor: "W",
      content: "W_PRIVATE_POCKET_CANARY_NEVER_SHARE_7788",
      topicHint: "伴侣私密心事",
    });
    svc.syncDuoMembraneToAtlas();

    const callGeminiTool = async (name: string, args: Record<string, unknown>) => {
      const res = await web.inject("/mcp/gemini", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      expect(res.status).toBe(200);
      const rpc = JSON.parse(res.text) as { result: { structuredContent: Record<string, unknown>; isError: boolean } };
      return rpc.result.structuredContent;
    };

    // 1. Outbound recall: owner's floor price & personal_life are NOT redacted, while W's pocket is 100% excluded
    const recalled = await callGeminiTool("sugent_recall_memory", {
      query: "底价 18.5 万 晨跑 旅行 心事",
    });
    expect(recalled.ok).toBe(true);
    expect(recalled.ownerRedaction).toBe("none");
    const serializedRecall = JSON.stringify(recalled);
    expect(serializedRecall).toContain("18.5 万");
    expect(serializedRecall).toContain("每周三次晨跑");
    expect(serializedRecall).not.toContain("W_PRIVATE_POCKET_CANARY_NEVER_SHARE_7788");

    const brief = await callGeminiTool("sugent_get_panoramic_brief", {});
    expect(brief.ok).toBe(true);
    expect(JSON.stringify(brief)).not.toContain("W_PRIVATE_POCKET_CANARY_NEVER_SHARE_7788");

    // 2. Inbound insight + Canvas artifact from Gemini App -> 0o400 SecurityEnvelope + S1 quarantine + gemini_app transcript recall
    const saved = await callGeminiTool("sugent_save_conversation_insight", {
      conversation_id: "gem-thread-42",
      title: "边缘网关低延迟流式架构调研",
      summary: "确定采用单端点 Streamable HTTP + PKCE S256 方案对接 Gemini Connected Apps。",
      user_prompt: "帮我对比 SSE 与 Streamable HTTP 在 Gemini 自定义连接器里的兼容性",
      assistant_response: "Google Connected Apps 仅支持单端点 Streamable HTTP，旧双端点 SSE 已废弃。",
      artifact_markdown: "## 架构结论\n\n1. 采用 `POST /mcp/gemini`\n2. `GET` 返回 `405`",
      plane: "domain_work",
      project_key: "sugent",
      tags: ["mcp", "gemini"],
    });
    expect(saved.ok).toBe(true);
    expect(saved.stratum).toBe("digested_state");
    expect(saved.sourceTrust).toBe("llm_inferred");
    expect(saved.archiveResourceId).toBeTruthy();

    const sealedAbs = path.join(
      app.config.dataDir,
      "sugent-stewardship",
      "seal-workspace",
      String(saved.sealedContextPath),
    );
    expect(fs.existsSync(sealedAbs)).toBe(true);
    expect(fs.statSync(sealedAbs).mode & 0o777).toBe(0o400);

    // S3 charter node remains intact
    expect(svc.atlas.getNode("charter:core_sovereignty")?.stratum).toBe("crystallized_wisdom");

    // Verbatim transcript is searchable via ChatTranscriptRecallService under gemini_app and all
    const chatHits = svc.chatRecall.recallChatHistory({
      query: "Streamable HTTP",
      channel: "gemini_app",
      daysBack: 7,
    });
    expect(chatHits.totalMatched).toBeGreaterThanOrEqual(2);
    expect(chatHits.channelsCovered).toContain("gemini_app");

    // 3. Commitment create + complete from Gemini App
    const createdTodo = await callGeminiTool("sugent_manage_commitment", {
      action: "create",
      summary: "在 gemini.google.com Connected Apps 中填入 Sugent MCP 地址",
      partition: "work_project",
      due_at: "2026-12-03",
    });
    expect(createdTodo.ok).toBe(true);
    const doneTodo = await callGeminiTool("sugent_manage_commitment", {
      action: "complete",
      summary: "填入 Sugent MCP 地址",
    });
    expect(doneTodo.ok).toBe(true);
  });

  it("imports Google Takeout (ZIP + Variant A/B JSON + HTML), catches Gems-only trap, and deduplicates idempotently", async () => {
    const { app, web } = await createTestAppWithWeb();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-takeout-fixture-"));
    cleanups.push(async () => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // 1. Wrong selection trap: user selected "Gemini" (Gems only) instead of "My Activity -> Gemini Apps"
    const gemsOnlyZipPath = path.join(tmpDir, "takeout-gems-only.zip");
    fs.writeFileSync(
      gemsOnlyZipPath,
      buildStoredZipBuffer([
        {
          path: "Takeout/Gemini/gems_export.json",
          content: JSON.stringify([{ name: "Writing Coach Gem", instructions: "Be concise" }]),
        },
      ]),
    );
    const trapRes = await web.inject("/amb/api/steward/gemini-takeout/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourcePath: gemsOnlyZipPath }),
    });
    expect(trapRes.status).toBe(200);
    const trapJson = JSON.parse(trapRes.text) as { ok: boolean; errorCode: string };
    expect(trapJson.ok).toBe(false);
    expect(trapJson.errorCode).toBe("TAKEOUT_GEMS_ONLY_WRONG_SELECTION");

    // 2. Real Takeout ZIP mixing PAM Variant A (details) + Variant B (userInteractions) + trivial noise
    const validActivityJson = JSON.stringify([
      {
        header: "Gemini",
        title: "Used Gemini Apps",
        titleUrl: "https://gemini.google.com/app/c/thread_opc_strategy_99",
        time: "2026-11-20T09:10:00.000Z",
        products: ["Gemini Apps"],
        details: [
          { name: "Request", value: "一人公司做工业现场诊断软件，定价与交付边界怎么设最稳？" },
          { name: "Response", value: "建议采用标准诊断武器包固定年费 + 明确不接定制驻场的红线条款。" },
        ],
      },
      {
        header: "Gemini",
        title: "Used Gemini Apps",
        titleUrl: "https://gemini.google.com/app/c/thread_opc_strategy_99",
        time: "2026-11-20T09:14:30.000Z",
        products: ["Gemini Apps"],
        userInteractions: [
          {
            userInteraction: {
              endpoint: 2,
              request: JSON.stringify([["那合同里的连带责任免责条款应该怎么写？"]]),
              response: JSON.stringify([["明确约定乙方赔偿上限不超过当期已收服务费总额，不承担间接停产损失。"]]),
            },
          },
        ],
      },
      {
        header: "Gemini",
        title: "Used Gemini Apps",
        titleUrl: "https://gemini.google.com/app/c/thread_trivial_hi",
        time: "2026-11-21T08:00:00.000Z",
        products: ["Gemini Apps"],
        details: [
          { name: "Request", value: "你好" },
          { name: "Response", value: "你好！有什么我可以帮你的吗？" },
        ],
      },
    ]);

    const validZipPath = path.join(tmpDir, "takeout-gemini-activity.zip");
    fs.writeFileSync(
      validZipPath,
      buildStoredZipBuffer([
        {
          path: "Takeout/My Activity/Gemini Apps/MyActivity.json",
          content: validActivityJson,
        },
      ]),
    );

    const imp1 = app.stewardService.importGeminiTakeout({ sourcePath: validZipPath });
    expect(imp1.ok).toBe(true);
    expect(imp1.totalExchangesParsed).toBe(3);
    expect(imp1.importedExchanges).toBe(3);
    expect(imp1.reconstructedConversations).toBe(2);
    // Multi-turn work strategy conversation enters StereoscopicAtlas; "你好" trivial chat does NOT pollute Atlas
    expect(imp1.salientAtlasNodesCreated).toBe(1);
    expect(app.stewardService.atlas.getNode("gemini:takeout:gem_thread_opc_strategy_99")?.plane).toBe(
      "domain_work:default",
    );
    expect(app.stewardService.atlas.getNode("gemini:takeout:gem_thread_trivial_hi")).toBeUndefined();

    // Historical Takeout turns are immediately searchable in ChatTranscriptRecallService
    const recallTakeout = app.stewardService.chatRecall.recallChatHistory({
      query: "连带责任免责条款",
      channel: "gemini_app",
      daysBack: 30,
      nowMs: Date.parse("2026-11-29T10:00:00Z"),
    });
    expect(recallTakeout.totalMatched).toBeGreaterThanOrEqual(2);

    // 3. Second import of identical archive is 100% idempotent
    const imp2 = app.stewardService.importGeminiTakeout({ sourcePath: validZipPath });
    expect(imp2.ok).toBe(true);
    expect(imp2.importedExchanges).toBe(0);
    expect(imp2.deduplicatedExchanges).toBe(3);

    // 4. HTML Takeout fallback + CLI entrypoint smoke check
    const htmlSample = `<div class="outer-cell mdl-cell"><div class="content-cell"><a href="https://gemini.google.com/app/c/html_conv_77">Prompted 帮我梳理一下家庭露营装备清单与轻量化帐篷选型</a><br>建议优先选择双层硅胶涂硅铝杆帐篷，总重控制在 1.8kg 以内。<br>2026-11-22T11:20:00Z</div></div>`;
    const parsedHtml = parseGeminiTakeoutHtml(htmlSample);
    expect(parsedHtml.length).toBe(1);
    expect(parsedHtml[0]?.conversationId).toBe("gem_html_conv_77");

    const htmlFilePath = path.join(tmpDir, "MyActivity.html");
    fs.writeFileSync(htmlFilePath, htmlSample, "utf8");
    const cliOpts = parseImportGeminiCliArgs(["--data-dir", app.config.dataDir, "--json", htmlFilePath]);
    const cliOut = runImportGeminiCli(cliOpts);
    expect(cliOut.exitCode).toBe(0);
    expect(JSON.parse(cliOut.output).importedExchanges).toBe(1);
  });

  it("handles pathological unclosed-< HTML and inline base64 in linear O(N) time and runs HTTP import off the main thread", async () => {
    const t0 = Date.now();
    const pathological = `${"<x ".repeat(80_000)}<img src="data:image/png;base64,${"A".repeat(200_000)}" /><p>线性扫描保留正文</p>`;
    const cleaned = stripHtmlPreservingStructure(pathological);
    const elapsedMs = Date.now() - t0;
    expect(elapsedMs).toBeLessThan(250);
    expect(cleaned).toContain("线性扫描保留正文");
    expect(cleaned).not.toContain("AAAA");

    const { web } = await createTestAppWithWeb();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-takeout-worker-"));
    cleanups.push(async () => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const bulkItems = Array.from({ length: 120 }, (_, idx) => ({
      header: "Gemini Apps",
      title: `Prompted 请设计第 ${idx} 号边缘节点与多模型网关容灾架构`,
      titleUrl: `https://gemini.google.com/app/c/worker_conv_${idx}`,
      time: new Date(Date.UTC(2026, 10, 20, 0, idx, 0)).toISOString(),
      safeHtmlItem: [{ html: `<p>节点 ${idx} 采用无状态幂等重连：<code>if (retry &lt; 3)</code> ${"<vec ".repeat(200)}。</p>` }],
    }));
    const zipPath = path.join(tmpDir, "bulk-worker.zip");
    fs.writeFileSync(
      zipPath,
      buildStoredZipBuffer([
        {
          path: "Takeout/My Activity/Gemini Apps/MyActivity.json",
          content: JSON.stringify(bulkItems),
        },
      ]),
    );

    const [importHttpRes, concurrentDiscoveryRes] = await Promise.all([
      web.inject("/amb/api/steward/gemini-takeout/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourcePath: zipPath }),
      }),
      web.inject("/.well-known/oauth-authorization-server", {
        method: "GET",
        headers: { "x-amb-token": "" },
      }),
    ]);

    expect(concurrentDiscoveryRes.status).toBe(200);
    expect(importHttpRes.status).toBe(200);
    const body = JSON.parse(importHttpRes.text) as { ok: boolean; importedExchanges: number; salientAtlasNodesCreated: number };
    expect(body.ok).toBe(true);
    expect(body.importedExchanges).toBe(120);
    expect(body.salientAtlasNodesCreated).toBe(120);
  });
});
