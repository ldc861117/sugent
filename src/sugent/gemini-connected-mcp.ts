/**
 * Sugent ↔ Google Gemini App (`@Sugent` Connected Apps) 远端 MCP 与 OAuth 2.1 授权中枢
 *
 * 对齐 Google Connected Apps Platform 规范：
 * 1. Streamable HTTP 单端点 MCP（`POST /mcp/gemini` 处理 JSON-RPC，`notifications/*` 返回 `202`，`GET` 返回 `405`）；
 * 2. OAuth 2.1 + PKCE (`S256`) 委托授权（含 RFC 9728 受保护资源元数据、RFC 8414 授权服务元数据、RFC 7591 动态客户端注册 DCR 与 RFC 7009 `/oauth/revoke` 即时吊销）；
 * 3. 主理人全量免脱敏反向共享（完整开放 `owner:M` / `owner_private` 五平面图谱与账本，但硬性锁死伴侣 `W` 的 `pocket:W_private` 与原始 API 密钥）；
 * 4. Gemini → Sugent 入站经 `sealExternalEvent` (`0o400`) 密封，记入 `gemini_app` 对话检索，并以 `S1` (`llm_inferred`) 候选态沉淀图谱，绝不覆盖 `S3` 核心准则。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { looksSecret } from "../agent/memory.js";
import {
  buildEpisodeAnchorId,
  redactTranscriptSecrets,
  type ChatTranscriptRecallService,
} from "./chat-transcript-recall.js";
import { sealExternalEvent } from "./security-envelope.js";
import type { StewardshipLedger } from "./stewardship-ledger.js";
import type { GraphPlaneId, StereoscopicAtlas } from "./stereoscopic-atlas.js";

const SUPPORTED_MCP_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
const DEFAULT_MCP_PROTOCOL = "2025-03-26";
const AUTH_CODE_TTL_MS = 5 * 60_000;
const ACCESS_TOKEN_TTL_SEC = 3_600;
const REFRESH_TOKEN_TTL_SEC = 90 * 86_400;
const MAX_RECALL_TEXT_CHARS = 12_000;
const DEFAULT_MANUAL_CLIENT_ID = "sugent-gemini-connected-app";

export interface RegisteredOAuthClientRecord {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: "none" | "client_secret_post" | "client_secret_basic";
  clientSecretSha256?: string;
  createdAtIso: string;
}

interface PendingAuthCodeRecord {
  codeSha256: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  scope: string;
  expiresAtMs: number;
  consumedAtMs?: number;
  issuedFamilyId?: string;
}

export interface IssuedTokenFamilyRecord {
  familyId: string;
  clientId: string;
  scope: string;
  accessTokenSha256: string;
  accessExpiresAtMs: number;
  refreshTokenSha256: string;
  refreshExpiresAtMs: number;
  createdAtIso: string;
  updatedAtIso: string;
  revokedAtIso?: string;
}

interface PersistedGeminiOAuthState {
  version: 1;
  clients: RegisteredOAuthClientRecord[];
  tokenFamilies: IssuedTokenFamilyRecord[];
}

export interface GeminiConnectedOAuthBrokerOptions {
  dataDir: string;
  env?: Record<string, string | undefined>;
  nowMs?: () => number;
}

export interface OAuthClientRegistrationInput {
  client_name?: string;
  redirect_uris?: unknown;
  grant_types?: unknown;
  response_types?: unknown;
  token_endpoint_auth_method?: string;
}

export interface OAuthAuthorizeValidateResult {
  ok: boolean;
  error?: string;
  errorDescription?: string;
  client?: RegisteredOAuthClientRecord;
  redirectUri?: string;
  state?: string;
  codeChallenge?: string;
  scope?: string;
}

export interface OAuthTokenExchangeInput {
  grantType: string;
  code?: string;
  redirectUri?: string;
  codeVerifier?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  basicAuthHeader?: string;
}

export type OAuthTokenExchangeResult =
  | {
      ok: true;
      status: 200;
      body: {
        access_token: string;
        token_type: "Bearer";
        expires_in: number;
        refresh_token: string;
        scope: string;
      };
    }
  | {
      ok: false;
      status: 400 | 401;
      body: {
        error: string;
        error_description: string;
      };
    };

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function sha256Base64Url(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("base64url");
}

function constantTimeHexEqual(hexA: string, hexB: string): boolean {
  if (!hexA || !hexB || hexA.length !== hexB.length) return false;
  const bufA = Buffer.from(hexA, "utf8");
  const bufB = Buffer.from(hexB, "utf8");
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return a.length === b.length && crypto.timingSafeEqual(hashA, hashB);
}

export function isAllowedOAuthRedirectUri(rawUri: string): boolean {
  const trimmed = String(rawUri ?? "").trim();
  if (!trimmed) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.hash) return false;
  if (parsed.protocol === "https:") {
    return Boolean(parsed.hostname && parsed.hostname.includes("."));
  }
  if (parsed.protocol === "http:") {
    const h = parsed.hostname.toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "[::1]";
  }
  return false;
}

function isTrustedDefaultGoogleCallback(rawUri: string): boolean {
  if (!isAllowedOAuthRedirectUri(rawUri)) return false;
  const parsed = new URL(rawUri);
  const h = parsed.hostname.toLowerCase();
  if (parsed.protocol === "http:") {
    return h === "127.0.0.1" || h === "localhost" || h === "[::1]";
  }
  return (
    h === "gemini.google.com" ||
    h === "gemini.google" ||
    h.endsWith(".google") ||
    h.endsWith(".google.com") ||
    h.endsWith(".googleusercontent.com") ||
    h.endsWith(".googleapis.com") ||
    h.endsWith(".gstatic.com")
  );
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function parseBasicAuthHeader(rawHeader?: string): { clientId: string; clientSecret: string } | undefined {
  const trimmed = String(rawHeader ?? "").trim();
  if (!/^Basic\s+/i.test(trimmed)) return undefined;
  try {
    const decoded = Buffer.from(trimmed.replace(/^Basic\s+/i, "").trim(), "base64").toString("utf8");
    const colon = decoded.indexOf(":");
    if (colon < 0) return undefined;
    return {
      clientId: decodeURIComponent(decoded.slice(0, colon)),
      clientSecret: decodeURIComponent(decoded.slice(colon + 1)),
    };
  } catch {
    return undefined;
  }
}

export class GeminiConnectedOAuthBroker {
  private readonly stateFilePath: string;
  private readonly nowMsFn: () => number;
  private readonly staticBearerHash?: string;
  private readonly manualClientId: string;
  private readonly manualClientSecretHash?: string;
  private fallbackOwnerSecretHash?: string;
  private readonly manualAllowedRedirects: string[];
  private readonly clients = new Map<string, RegisteredOAuthClientRecord>();
  private readonly tokenFamilies = new Map<string, IssuedTokenFamilyRecord>();
  private readonly authCodes = new Map<string, PendingAuthCodeRecord>();
  private readonly csrfNonces = new Map<string, number>();

  constructor(opts: GeminiConnectedOAuthBrokerOptions) {
    this.nowMsFn = opts.nowMs ?? (() => Date.now());
    const env = opts.env ?? process.env;
    const stewardDir = path.join(opts.dataDir, "sugent-stewardship");
    fs.mkdirSync(stewardDir, { recursive: true, mode: 0o700 });
    this.stateFilePath = path.join(stewardDir, "gemini-mcp-oauth.json");

    const staticBearer = String(env.SUGENT_GEMINI_MCP_BEARER_TOKEN ?? "").trim();
    if (staticBearer) {
      this.staticBearerHash = sha256Hex(staticBearer);
    }
    this.manualClientId = String(env.SUGENT_GEMINI_MCP_CLIENT_ID ?? "").trim() || DEFAULT_MANUAL_CLIENT_ID;
    const manualSecret = String(env.SUGENT_GEMINI_MCP_CLIENT_SECRET ?? "").trim();
    if (manualSecret) {
      this.manualClientSecretHash = sha256Hex(manualSecret);
    }
    this.manualAllowedRedirects = String(env.SUGENT_GEMINI_MCP_REDIRECT_URIS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((u) => isAllowedOAuthRedirectUri(u));

    this.loadPersisted();
    this.ensureDefaultManualClient();
  }

  setFallbackOwnerToken(ownerUiToken?: string): void {
    const trimmed = String(ownerUiToken ?? "").trim();
    this.fallbackOwnerSecretHash = trimmed ? sha256Hex(trimmed) : undefined;
  }

  private ensureDefaultManualClient(): void {
    const existing = this.clients.get(this.manualClientId);
    const record: RegisteredOAuthClientRecord = {
      clientId: this.manualClientId,
      clientName: existing?.clientName ?? "Google Gemini Connected App (@Sugent)",
      redirectUris: this.manualAllowedRedirects.length > 0 ? [...this.manualAllowedRedirects] : (existing?.redirectUris ?? []),
      tokenEndpointAuthMethod: this.manualClientSecretHash ? "client_secret_post" : "none",
      ...(this.manualClientSecretHash ? { clientSecretSha256: this.manualClientSecretHash } : {}),
      createdAtIso: existing?.createdAtIso ?? new Date(this.nowMsFn()).toISOString(),
    };
    this.clients.set(record.clientId, record);
  }

  private loadPersisted(): void {
    if (!fs.existsSync(this.stateFilePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFilePath, "utf8")) as Partial<PersistedGeminiOAuthState>;
      for (const c of parsed.clients ?? []) {
        if (c && typeof c.clientId === "string" && Array.isArray(c.redirectUris)) {
          this.clients.set(c.clientId, c);
        }
      }
      for (const f of parsed.tokenFamilies ?? []) {
        if (f && typeof f.familyId === "string") {
          this.tokenFamilies.set(f.familyId, f);
        }
      }
    } catch {
      // ignore corrupted state file
    }
  }

  private savePersisted(): void {
    const payload: PersistedGeminiOAuthState = {
      version: 1,
      clients: Array.from(this.clients.values()),
      tokenFamilies: Array.from(this.tokenFamilies.values()),
    };
    const tmpPath = `${this.stateFilePath}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, this.stateFilePath);
    try {
      fs.chmodSync(this.stateFilePath, 0o600);
    } catch {
      // ignore chmod on unsupported fs
    }
  }

  private pruneExpired(): void {
    const now = this.nowMsFn();
    for (const [k, rec] of this.authCodes.entries()) {
      if (now > rec.expiresAtMs + 60_000) this.authCodes.delete(k);
    }
    for (const [nonce, exp] of this.csrfNonces.entries()) {
      if (now > exp) this.csrfNonces.delete(nonce);
    }
  }

  buildProtectedResourceMetadata(baseOrigin: string, resourcePath = "/mcp/gemini"): Record<string, unknown> {
    const origin = baseOrigin.replace(/\/+$/, "");
    const cleanPath = resourcePath.startsWith("/") ? resourcePath : `/${resourcePath}`;
    return {
      resource: `${origin}${cleanPath}`,
      authorization_servers: [origin],
      scopes_supported: ["sugent:mcp"],
      bearer_methods_supported: ["header"],
    };
  }

  buildAuthorizationServerMetadata(baseOrigin: string): Record<string, unknown> {
    const origin = baseOrigin.replace(/\/+$/, "");
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
      revocation_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
      scopes_supported: ["sugent:mcp"],
    };
  }

  getStatusSnapshot(baseOrigin?: string): {
    manualClientId: string;
    requiresClientSecret: boolean;
    staticBearerConfigured: boolean;
    registeredClientsCount: number;
    activeTokenFamiliesCount: number;
    mcpEndpointUrl?: string;
  } {
    const now = this.nowMsFn();
    let activeCount = 0;
    for (const f of this.tokenFamilies.values()) {
      if (!f.revokedAtIso && f.refreshExpiresAtMs > now) activeCount++;
    }
    const cleanOrigin = baseOrigin ? baseOrigin.replace(/\/+$/, "") : undefined;
    return {
      manualClientId: this.manualClientId,
      requiresClientSecret: Boolean(this.manualClientSecretHash),
      staticBearerConfigured: Boolean(this.staticBearerHash),
      registeredClientsCount: this.clients.size,
      activeTokenFamiliesCount: activeCount,
      ...(cleanOrigin ? { mcpEndpointUrl: `${cleanOrigin}/mcp/gemini` } : {}),
    };
  }

  registerDynamicClient(input: OAuthClientRegistrationInput):
    | { ok: true; status: 201; body: Record<string, unknown> }
    | { ok: false; status: 400; body: { error: string; error_description: string } } {
    const rawUris = Array.isArray(input.redirect_uris) ? input.redirect_uris.map((u) => String(u ?? "").trim()).filter(Boolean) : [];
    if (rawUris.length === 0) {
      return {
        ok: false,
        status: 400,
        body: { error: "invalid_redirect_uri", error_description: "redirect_uris must be a non-empty array" },
      };
    }
    for (const uri of rawUris) {
      if (!isAllowedOAuthRedirectUri(uri)) {
        return {
          ok: false,
          status: 400,
          body: {
            error: "invalid_redirect_uri",
            error_description: `Disallowed redirect_uri (must be HTTPS or loopback HTTP without fragment): ${uri}`,
          },
        };
      }
    }

    // Per RFC 7591 §2, omitted token_endpoint_auth_method defaults to confidential client (client_secret_basic)
    const rawAuthMethod = String(input.token_endpoint_auth_method ?? "client_secret_basic").trim();
    const authMethod: RegisteredOAuthClientRecord["tokenEndpointAuthMethod"] =
      rawAuthMethod === "none"
        ? "none"
        : rawAuthMethod === "client_secret_post"
          ? "client_secret_post"
          : "client_secret_basic";

    const clientId = `dcr_${crypto.randomBytes(12).toString("hex")}`;
    const issuedSecret = authMethod === "none" ? undefined : `dcr_sec_${crypto.randomBytes(24).toString("hex")}`;
    const clientName = String(input.client_name ?? "Gemini Connected App").trim().slice(0, 120) || "Gemini Connected App";
    const createdAtIso = new Date(this.nowMsFn()).toISOString();

    const record: RegisteredOAuthClientRecord = {
      clientId,
      clientName,
      redirectUris: Array.from(new Set(rawUris)),
      tokenEndpointAuthMethod: authMethod,
      ...(issuedSecret ? { clientSecretSha256: sha256Hex(issuedSecret) } : {}),
      createdAtIso,
    };
    this.clients.set(clientId, record);
    this.savePersisted();

    return {
      ok: true,
      status: 201,
      body: {
        client_id: clientId,
        ...(issuedSecret ? { client_secret: issuedSecret, client_secret_expires_at: 0 } : {}),
        client_id_issued_at: Math.floor(this.nowMsFn() / 1000),
        client_name: clientName,
        redirect_uris: record.redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: authMethod,
      },
    };
  }

  validateAuthorizeParams(params: URLSearchParams): OAuthAuthorizeValidateResult {
    this.pruneExpired();
    const clientId = String(params.get("client_id") ?? "").trim();
    const redirectUri = String(params.get("redirect_uri") ?? "").trim();
    const responseType = String(params.get("response_type") ?? "").trim();
    const state = String(params.get("state") ?? "");
    const codeChallenge = String(params.get("code_challenge") ?? "").trim();
    const codeChallengeMethod = String(params.get("code_challenge_method") ?? "S256").trim();
    const scope = String(params.get("scope") ?? "sugent:mcp").trim() || "sugent:mcp";

    const client = this.clients.get(clientId);
    if (!client) {
      return { ok: false, error: "unauthorized_client", errorDescription: "Unknown client_id" };
    }
    if (!isAllowedOAuthRedirectUri(redirectUri)) {
      return { ok: false, error: "invalid_request", errorDescription: "Invalid or insecure redirect_uri" };
    }
    if (client.redirectUris.length > 0) {
      if (!client.redirectUris.includes(redirectUri)) {
        return { ok: false, error: "invalid_request", errorDescription: "redirect_uri does not match registered client URIs" };
      }
    } else if (client.clientId !== this.manualClientId || !isTrustedDefaultGoogleCallback(redirectUri)) {
      return {
        ok: false,
        error: "invalid_request",
        errorDescription: "Unregistered redirect_uri is not a recognized Google/Gemini callback",
      };
    }
    if (responseType !== "code") {
      return { ok: false, error: "unsupported_response_type", errorDescription: "Only response_type=code is supported" };
    }
    const canAuthenticateConfidentially =
      Boolean(client.clientSecretSha256) ||
      (client.clientId === this.manualClientId && Boolean(this.fallbackOwnerSecretHash));
    if (codeChallenge) {
      if (codeChallenge.length < 43 || codeChallenge.length > 128) {
        return { ok: false, error: "invalid_request", errorDescription: "PKCE code_challenge must be 43-128 chars" };
      }
      if (codeChallengeMethod !== "S256") {
        return { ok: false, error: "invalid_request", errorDescription: "OAuth 2.1 requires code_challenge_method=S256" };
      }
    } else if (!canAuthenticateConfidentially) {
      return { ok: false, error: "invalid_request", errorDescription: "PKCE code_challenge (43-128 chars) is required" };
    } else if (params.has("code_challenge_method") && codeChallengeMethod && codeChallengeMethod !== "S256") {
      return { ok: false, error: "invalid_request", errorDescription: "OAuth 2.1 requires code_challenge_method=S256" };
    }

    return {
      ok: true,
      client,
      redirectUri,
      state,
      codeChallenge,
      scope,
    };
  }

  issueCsrfNonce(): string {
    this.pruneExpired();
    const nonce = crypto.randomBytes(16).toString("hex");
    this.csrfNonces.set(nonce, this.nowMsFn() + AUTH_CODE_TTL_MS);
    return nonce;
  }

  consumeCsrfNonce(nonce: string): boolean {
    this.pruneExpired();
    const trimmed = String(nonce ?? "").trim();
    const exp = this.csrfNonces.get(trimmed);
    if (!exp || this.nowMsFn() > exp) return false;
    this.csrfNonces.delete(trimmed);
    return true;
  }

  renderAuthorizeConsentHtml(input: {
    client: RegisteredOAuthClientRecord;
    redirectUri: string;
    state: string;
    codeChallenge: string;
    scope: string;
    alreadyOwnerAuthenticated: boolean;
    requiresOwnerTokenInput: boolean;
    errorBanner?: string;
  }): string {
    const csrfNonce = this.issueCsrfNonce();
    const errBlock = input.errorBanner
      ? `<p style="background:#fee2e2;color:#991b1b;padding:10px 12px;border-radius:8px;font-size:14px">${escapeHtml(input.errorBanner)}</p>`
      : "";
    const tokenInputBlock =
      !input.alreadyOwnerAuthenticated && input.requiresOwnerTokenInput
        ? `<label style="display:block;text-align:left;margin:14px 0;font-size:14px">
             <span style="display:block;margin-bottom:6px;font-weight:600">Sugent 主理人访问令牌 (UI Token)</span>
             <input type="password" name="owner_token" required autocomplete="current-password"
               style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-size:15px" />
           </label>`
        : "";

    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>授权 Gemini App 连接 Sugent (@Sugent)</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;margin:0;padding:24px;display:grid;place-items:center;min-height:90vh">
  <main style="max-width:440px;width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;box-shadow:0 8px 24px rgba(15,23,42,0.06)">
    <h1 style="margin:0 0 8px;font-size:20px">连接 @Sugent 幕僚主脑</h1>
    <p style="margin:0 0 16px;color:#475569;font-size:14px;line-height:1.5">
      应用 <strong>${escapeHtml(input.client.clientName)}</strong> 请求以主理人身份连接你的 Sugent 实例（全量记忆召回、对话归档、待办管理与编码派单；伴侣私密口袋保持物理隔离）。
    </p>
    ${errBlock}
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="csrf_nonce" value="${escapeHtml(csrfNonce)}" />
      <input type="hidden" name="client_id" value="${escapeHtml(input.client.clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(input.redirectUri)}" />
      <input type="hidden" name="response_type" value="code" />
      <input type="hidden" name="state" value="${escapeHtml(input.state)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(input.codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="S256" />
      <input type="hidden" name="scope" value="${escapeHtml(input.scope)}" />
      ${tokenInputBlock}
      <div style="display:flex;gap:10px;margin-top:18px">
        <button type="submit" name="decision" value="approve"
          style="flex:1;background:#0f172a;color:#fff;border:none;border-radius:10px;padding:11px 16px;font-size:15px;font-weight:600;cursor:pointer">
          确认授权连接
        </button>
        <button type="submit" name="decision" value="deny" formnovalidate
          style="background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;border-radius:10px;padding:11px 16px;font-size:15px;cursor:pointer">
          取消
        </button>
      </div>
    </form>
  </main>
</body>
</html>`;
  }

  issueAuthorizationCode(input: {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    scope: string;
  }): string {
    this.pruneExpired();
    const rawCode = `sgmcp_code_${crypto.randomBytes(24).toString("base64url")}`;
    const codeSha256 = sha256Hex(rawCode);
    this.authCodes.set(codeSha256, {
      codeSha256,
      clientId: input.clientId,
      redirectUri: input.redirectUri,
      codeChallenge: input.codeChallenge,
      codeChallengeMethod: "S256",
      scope: input.scope,
      expiresAtMs: this.nowMsFn() + AUTH_CODE_TTL_MS,
    });
    return rawCode;
  }

  private verifyClientCredentials(
    client: RegisteredOAuthClientRecord,
    providedSecret?: string,
  ): boolean {
    if (!client.clientSecretSha256) {
      // Manual client without explicit env secret accepts either empty secret (PKCE public) or owner UI token
      if (client.clientId === this.manualClientId && providedSecret && this.fallbackOwnerSecretHash) {
        const trimmed = providedSecret.trim();
        return !trimmed || constantTimeHexEqual(sha256Hex(trimmed), this.fallbackOwnerSecretHash);
      }
      return true;
    }
    const trimmed = String(providedSecret ?? "").trim();
    if (!trimmed) return false;
    return constantTimeHexEqual(sha256Hex(trimmed), client.clientSecretSha256);
  }

  exchangeToken(input: OAuthTokenExchangeInput): OAuthTokenExchangeResult {
    this.pruneExpired();
    const basic = parseBasicAuthHeader(input.basicAuthHeader);
    const clientId = String(basic?.clientId ?? input.clientId ?? "").trim();
    const clientSecret = basic?.clientSecret ?? input.clientSecret;

    if (input.grantType === "authorization_code") {
      const rawCode = String(input.code ?? "").trim();
      const redirectUri = String(input.redirectUri ?? "").trim();
      const codeVerifier = String(input.codeVerifier ?? "").trim();
      if (!rawCode || !redirectUri) {
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_request", error_description: "code and redirect_uri are required" },
        };
      }
      const codeHash = sha256Hex(rawCode);
      const codeRec = this.authCodes.get(codeHash);
      if (!codeRec) {
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_grant", error_description: "Unknown or expired authorization code" },
        };
      }
      if (codeRec.consumedAtMs !== undefined) {
        if (codeRec.issuedFamilyId) {
          const fam = this.tokenFamilies.get(codeRec.issuedFamilyId);
          if (fam && !fam.revokedAtIso) {
            fam.revokedAtIso = new Date(this.nowMsFn()).toISOString();
            this.savePersisted();
          }
        }
        this.authCodes.delete(codeHash);
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_grant", error_description: "Authorization code replay detected; issued tokens revoked" },
        };
      }
      if (this.nowMsFn() > codeRec.expiresAtMs) {
        this.authCodes.delete(codeHash);
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_grant", error_description: "Authorization code expired" },
        };
      }
      const effectiveClientId = clientId || codeRec.clientId;
      if (effectiveClientId !== codeRec.clientId) {
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_grant", error_description: "client_id mismatch" },
        };
      }
      const client = this.clients.get(effectiveClientId);
      if (!client || !this.verifyClientCredentials(client, clientSecret)) {
        return {
          ok: false,
          status: 401,
          body: { error: "invalid_client", error_description: "Client authentication failed" },
        };
      }
      if (!codeRec.codeChallenge && !String(clientSecret ?? "").trim()) {
        return {
          ok: false,
          status: 401,
          body: { error: "invalid_client", error_description: "client_secret is required when PKCE code_challenge was omitted" },
        };
      }
      if (redirectUri !== codeRec.redirectUri) {
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_grant", error_description: "redirect_uri mismatch" },
        };
      }
      if (codeRec.codeChallenge) {
        if (!codeVerifier) {
          return {
            ok: false,
            status: 400,
            body: { error: "invalid_request", error_description: "code_verifier is required for PKCE authorization code" },
          };
        }
        const computedChallenge = sha256Base64Url(codeVerifier);
        if (!constantTimeStringEqual(computedChallenge, codeRec.codeChallenge)) {
          return {
            ok: false,
            status: 400,
            body: { error: "invalid_grant", error_description: "PKCE S256 code_verifier check failed" },
          };
        }
      }

      const nowMs = this.nowMsFn();
      const nowIso = new Date(nowMs).toISOString();
      const familyId = `fam_${crypto.randomBytes(12).toString("hex")}`;
      const accessToken = `sgmcp_at_${crypto.randomBytes(28).toString("base64url")}`;
      const refreshToken = `sgmcp_rt_${crypto.randomBytes(32).toString("base64url")}`;

      codeRec.consumedAtMs = nowMs;
      codeRec.issuedFamilyId = familyId;

      this.tokenFamilies.set(familyId, {
        familyId,
        clientId: client.clientId,
        scope: codeRec.scope,
        accessTokenSha256: sha256Hex(accessToken),
        accessExpiresAtMs: nowMs + ACCESS_TOKEN_TTL_SEC * 1000,
        refreshTokenSha256: sha256Hex(refreshToken),
        refreshExpiresAtMs: nowMs + REFRESH_TOKEN_TTL_SEC * 1000,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      });
      this.savePersisted();

      return {
        ok: true,
        status: 200,
        body: {
          access_token: accessToken,
          token_type: "Bearer",
          expires_in: ACCESS_TOKEN_TTL_SEC,
          refresh_token: refreshToken,
          scope: codeRec.scope,
        },
      };
    }

    if (input.grantType === "refresh_token") {
      const rawRefresh = String(input.refreshToken ?? "").trim();
      if (!rawRefresh) {
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_request", error_description: "refresh_token is required" },
        };
      }
      const refreshHash = sha256Hex(rawRefresh);
      const nowMs = this.nowMsFn();
      let matched: IssuedTokenFamilyRecord | undefined;
      for (const fam of this.tokenFamilies.values()) {
        if (constantTimeHexEqual(refreshHash, fam.refreshTokenSha256)) {
          matched = fam;
          break;
        }
      }
      if (!matched || matched.revokedAtIso || nowMs > matched.refreshExpiresAtMs) {
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_grant", error_description: "Invalid, expired, or revoked refresh_token" },
        };
      }
      if (clientId && clientId !== matched.clientId) {
        return {
          ok: false,
          status: 400,
          body: { error: "invalid_grant", error_description: "client_id mismatch for refresh_token" },
        };
      }
      const client = this.clients.get(matched.clientId);
      if (client && !this.verifyClientCredentials(client, clientSecret)) {
        return {
          ok: false,
          status: 401,
          body: { error: "invalid_client", error_description: "Client authentication failed" },
        };
      }

      // Google Connected Apps proxy keeps its initial refresh_token across refreshes;
      // preserve refreshTokenSha256 (zero plaintext on disk) and return the same refresh_token
      // while extending sliding 180-day expiration until /oauth/revoke is called.
      const nextAccess = `sgmcp_at_${crypto.randomBytes(28).toString("base64url")}`;
      matched.accessTokenSha256 = sha256Hex(nextAccess);
      matched.accessExpiresAtMs = nowMs + ACCESS_TOKEN_TTL_SEC * 1000;
      matched.refreshExpiresAtMs = nowMs + 180 * 86_400 * 1000;
      matched.updatedAtIso = new Date(nowMs).toISOString();
      this.savePersisted();

      return {
        ok: true,
        status: 200,
        body: {
          access_token: nextAccess,
          token_type: "Bearer",
          expires_in: ACCESS_TOKEN_TTL_SEC,
          refresh_token: rawRefresh,
          scope: matched.scope,
        },
      };
    }

    return {
      ok: false,
      status: 400,
      body: { error: "unsupported_grant_type", error_description: "Supported grant_types: authorization_code, refresh_token" },
    };
  }

  verifyAccessToken(rawToken: string): boolean {
    const trimmed = String(rawToken ?? "").trim();
    if (!trimmed) return false;
    const candidateHash = sha256Hex(trimmed);
    if (this.staticBearerHash && constantTimeHexEqual(candidateHash, this.staticBearerHash)) {
      return true;
    }
    const nowMs = this.nowMsFn();
    for (const fam of this.tokenFamilies.values()) {
      if (fam.revokedAtIso) continue;
      if (nowMs > fam.accessExpiresAtMs) continue;
      if (constantTimeHexEqual(candidateHash, fam.accessTokenSha256)) {
        return true;
      }
    }
    return false;
  }

  revokeToken(rawToken: string): { ok: true; revoked: boolean } {
    const trimmed = String(rawToken ?? "").trim();
    if (!trimmed) return { ok: true, revoked: false };
    const hash = sha256Hex(trimmed);
    let revoked = false;
    const nowIso = new Date(this.nowMsFn()).toISOString();
    for (const fam of this.tokenFamilies.values()) {
      if (
        !fam.revokedAtIso &&
        (constantTimeHexEqual(hash, fam.accessTokenSha256) || constantTimeHexEqual(hash, fam.refreshTokenSha256))
      ) {
        fam.revokedAtIso = nowIso;
        fam.updatedAtIso = nowIso;
        revoked = true;
      }
    }
    if (revoked) {
      this.savePersisted();
    }
    return { ok: true, revoked };
  }
}

export interface GeminiConnectedMcpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const GEMINI_MCP_TOOLS: readonly GeminiConnectedMcpToolDef[] = [
  {
    name: "sugent_recall_memory",
    description:
      "Recall the owner's Sugent stereoscopic memory graph (self_core, owner_life, relational, domain_work, meta_evolution), private five-dimensional ledger, and cross-channel chat transcripts (WeChat, Web, Gemini App).",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Topic, person, project, or keyword to search across memory planes and chat transcripts.",
        },
        planes: {
          type: "array",
          items: { type: "string" },
          description: "Optional plane prefixes (e.g. owner_life, domain_work, relational, self_core, meta_evolution).",
        },
        include_chat_history: {
          type: "boolean",
          description: "Whether to include matching cross-channel conversation snippets (default true).",
        },
        days_back: {
          type: "number",
          description:
            "Optional day window for chat history; omit to search full multi-year FTS5 history (including Google Takeout archives) when query has keywords.",
        },
        max_nodes: {
          type: "number",
          description: "Maximum memory nodes to return (default 15, max 30).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "sugent_get_panoramic_brief",
    description:
      "Fetch the owner's current holistic portrait, active North Star goals, open/due commitments, and multi-repository R&D fleet status.",
    inputSchema: {
      type: "object",
      properties: {
        focus_query: {
          type: "string",
          description: "Optional focus topic or project name to highlight.",
        },
      },
    },
  },
  {
    name: "sugent_save_conversation_insight",
    description:
      "Save conclusions, decisions, conversation turns, or Canvas/Deep Research Markdown artifacts from the current Gemini App session into Sugent's memory graph and searchable transcript archive.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Concise title of the Gemini discussion or artifact.",
        },
        summary: {
          type: "string",
          description: "Key conclusions, decisions, or takeaways to remember in Sugent.",
        },
        conversation_id: {
          type: "string",
          description: "Optional Gemini conversation ID or thread slug.",
        },
        user_prompt: {
          type: "string",
          description: "Optional user question/prompt from this turn for verbatim transcript recall.",
        },
        assistant_response: {
          type: "string",
          description: "Optional Gemini response excerpt for verbatim transcript recall.",
        },
        artifact_markdown: {
          type: "string",
          description: "Optional full Markdown body (e.g. Canvas document or Deep Research report) to archive.",
        },
        plane: {
          type: "string",
          enum: ["owner_life", "domain_work", "self_core", "relational", "meta_evolution"],
          description: "Target memory plane (defaults to domain_work when project_key is set, otherwise owner_life).",
        },
        project_key: {
          type: "string",
          description: "Optional project identifier when plane is domain_work (e.g. sugent).",
        },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Optional semantic tags.",
        },
        capture_as_topic_spark: {
          type: "boolean",
          description: "Set true when this discussion contains a counter-intuitive architecture/business insight worth saving into Andy's /ops Topic Sparks candidate pool.",
        },
        target_kind: {
          type: "string",
          enum: ["insight_essay", "tombstone", "radio_log"],
          description: "Optional target publication genre on andylyu.com when capture_as_topic_spark is true.",
        },
      },
      required: ["title", "summary"],
    },
  },
  {
    name: "sugent_manage_commitment",
    description:
      "Create a new personal/work commitment (todo, follow-up, waiting_for) or mark an existing commitment completed in Sugent's ledger.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["create", "complete"],
          description: "Whether to create a new commitment or complete an existing one.",
        },
        summary: {
          type: "string",
          description: "Commitment description when creating, or ID/keyword reference when completing.",
        },
        direction: {
          type: "string",
          enum: ["i_owe", "waiting_for", "expiring"],
          description: "Commitment direction when creating (default i_owe).",
        },
        partition: {
          type: "string",
          enum: ["personal_life", "work_project"],
          description: "Ledger partition when creating (default personal_life).",
        },
        counterparty_or_ref: {
          type: "string",
          description: "Optional counterparty name or project reference.",
        },
        due_at: {
          type: "string",
          description: "Optional due date in YYYY-MM-DD format.",
        },
      },
      required: ["action", "summary"],
    },
  },
  {
    name: "sugent_dispatch_coding_task",
    description:
      "Delegate a finalized engineering task or plan from Gemini App to Sugent's Director Synergy / Antigravity coding fleet.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Concise task title.",
        },
        prompt: {
          type: "string",
          description: "Detailed requirements and acceptance criteria.",
        },
        project_key: {
          type: "string",
          description: "Optional target repository/project name.",
        },
        node_id: {
          type: "string",
          description: "Optional target execution node (e.g. local-mac or antigravity_remote).",
        },
        remote_project: {
          type: "string",
          description: "Optional exact Antigravity Cloud project Name or UUID when dispatching to cloud.",
        },
      },
      required: ["title", "prompt"],
    },
  },
];

export interface GeminiConnectedMcpServerOptions {
  dataDir: string;
  ledger: StewardshipLedger;
  atlas: StereoscopicAtlas;
  chatRecall: ChatTranscriptRecallService;
  syncAtlasFromKnowledgeGraph?: () => void;
  getPanoramicBrief?: (focusQuery?: string) => Promise<Record<string, unknown>> | Record<string, unknown>;
  completeCommitmentByRef?: (refText: string) => Promise<Record<string, unknown>> | Record<string, unknown>;
  dispatchCodingTask?: (args: {
    title: string;
    prompt: string;
    projectQuery?: string;
    nodeId?: string;
    remoteProject?: string;
  }) => Promise<Record<string, unknown>>;
  onConversationDigest?: (input: {
    conversationId: string;
    userText: string;
    assistantReply: string;
    plane: GraphPlaneId;
    episodeId?: string;
  }) => Promise<void> | void;
  onCaptureTopicSpark?: (input: {
    title: string;
    counterIntuitiveHook: string;
    evidenceAnchor: string;
    targetKind?: "insight_essay" | "tombstone" | "radio_log";
    sourceRef?: string;
  }) => Promise<Record<string, unknown>> | Record<string, unknown>;
  nowIso?: () => string;
}

export type StreamableMcpDispatchOutcome =
  | { kind: "json_response"; status: 200; body: Record<string, unknown> }
  | { kind: "notification_ack"; status: 202 }
  | { kind: "json_error"; status: 400; body: Record<string, unknown> };

function sanitizeNodeTextForAtlas(raw: string, maxChars: number): string {
  const redacted = redactTranscriptSecrets(String(raw ?? "").trim());
  const clipped = redacted.length > maxChars ? `${redacted.slice(0, maxChars)}…` : redacted;
  return looksSecret(clipped) ? "[REDACTED_CREDENTIAL_LIKE_TEXT]" : clipped;
}

function toSafeSlug(input: string, fallback: string): string {
  const slug = String(input ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || fallback;
}

export class GeminiConnectedMcpServer {
  private readonly nowIsoFn: () => string;
  private readonly sealWorkspaceDir: string;
  private readonly artifactsDir: string;

  constructor(private readonly opts: GeminiConnectedMcpServerOptions) {
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
    const stewardDir = path.join(opts.dataDir, "sugent-stewardship");
    this.sealWorkspaceDir = path.join(stewardDir, "seal-workspace");
    this.artifactsDir = path.join(stewardDir, "gemini-artifacts");
    fs.mkdirSync(this.sealWorkspaceDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.artifactsDir, { recursive: true, mode: 0o700 });
  }

  listTools(): readonly GeminiConnectedMcpToolDef[] {
    return GEMINI_MCP_TOOLS;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const nowIso = this.nowIsoFn();
    const nowMs = Date.parse(nowIso) || Date.now();
    const ownerAllowedPrincipals = new Set(["public", "sugent_self", "owner:M"]);

    if (name === "sugent_recall_memory") {
      const query = String(args.query ?? "").trim();
      if (!query) {
        return { ok: false, errorCode: "MISSING_QUERY", message: "query is required" };
      }
      this.opts.syncAtlasFromKnowledgeGraph?.();

      const maxNodes = Math.min(30, Math.max(1, Number(args.max_nodes ?? 15) || 15));
      const planePrefixes = Array.isArray(args.planes)
        ? args.planes.map((p) => String(p ?? "").trim()).filter(Boolean)
        : [];
      const matchesPlane = (pl: string) =>
        planePrefixes.length === 0 || planePrefixes.some((pf) => pl === pf || pl.startsWith(`${pf}:`));
      const candidatePlanes = planePrefixes.length
        ? (Array.from(
            new Set(
              this.opts.atlas
                .allNodes({ includeSuperseded: false })
                .map((n) => n.plane)
                .filter((pl) => matchesPlane(pl)),
            ),
          ) as GraphPlaneId[])
        : undefined;

      const atlasHit = this.opts.atlas.recallStereoscopic(query, {
        callerPrincipals: ["public", "sugent_self", "owner:M"],
        ...(candidatePlanes?.length ? { planes: candidatePlanes } : {}),
        maxNodes,
      });
      const safeNodes = atlasHit.nodes
        .filter(
          (n) =>
            n.principalAcl.some((p) => ownerAllowedPrincipals.has(p)) &&
            !n.plane.includes("pocket:W_private"),
        )
        .map((n) => ({
          id: n.id,
          plane: n.plane,
          stratum: n.stratum,
          kind: n.kind,
          name: redactTranscriptSecrets(n.name),
          summary: redactTranscriptSecrets(n.summary).slice(0, 600),
          tags: n.tags,
          sourceTrust: n.sourceTrust,
          updatedAt: n.updatedAt,
        }));

      // Owner-equivalent full recall (ownerRedaction = "none"): includes personal_life, work_project, floor prices & redlines
      const ledgerCtx = this.opts.ledger.queryContext(query, "owner_private");
      const ledgerSnap = this.opts.ledger.snapshotForCaller("owner_private");
      const includeChats = args.include_chat_history !== false;
      const explicitDaysBack =
        args.days_back !== undefined && Number.isFinite(Number(args.days_back))
          ? Math.min(36_500, Math.max(1, Number(args.days_back)))
          : undefined;
      const chatHistory = includeChats
        ? this.opts.chatRecall.recallChatHistory({
            query,
            ...(explicitDaysBack !== undefined ? { daysBack: explicitDaysBack } : {}),
            channel: "all",
            limit: 12,
            ownerOnly: true,
            nowMs,
          })
        : undefined;

      const responseObj: Record<string, unknown> = {
        ok: true,
        query,
        ownerRedaction: "none",
        partnerPrivatePocketIsolated: true,
        atlasNodes: safeNodes,
        ledgerMatches: {
          goals: (ledgerCtx.goals.length ? ledgerCtx.goals : ledgerSnap.goals.filter((g) => g.status === "active")).slice(0, 8),
          guardrails: (ledgerCtx.guardrails.length ? ledgerCtx.guardrails : ledgerSnap.guardrails).slice(0, 12),
          relationships: ledgerCtx.relationships.slice(0, 8),
          commitments: ledgerCtx.commitments.slice(0, 12),
          resources: ledgerCtx.resources.slice(0, 10),
        },
        ...(chatHistory
          ? {
              chatTranscripts: {
                totalMatched: chatHistory.totalMatched,
                channelsCovered: chatHistory.channelsCovered,
                items: chatHistory.items,
              },
            }
          : {}),
      };

      const serialized = JSON.stringify(responseObj);
      if (serialized.length > MAX_RECALL_TEXT_CHARS && Array.isArray(responseObj.atlasNodes)) {
        responseObj.atlasNodes = (responseObj.atlasNodes as unknown[]).slice(0, 8);
      }
      return responseObj;
    }

    if (name === "sugent_get_panoramic_brief") {
      const focusQuery = typeof args.focus_query === "string" ? args.focus_query.trim() : undefined;
      this.opts.syncAtlasFromKnowledgeGraph?.();
      if (this.opts.getPanoramicBrief) {
        const hostBrief = await this.opts.getPanoramicBrief(focusQuery);
        return {
          ok: true,
          ownerRedaction: "none",
          partnerPrivatePocketIsolated: true,
          ...hostBrief,
        };
      }
      const snap = this.opts.ledger.snapshotForCaller("owner_private");
      return {
        ok: true,
        ownerRedaction: "none",
        partnerPrivatePocketIsolated: true,
        activeGoals: snap.goals.filter((g) => g.status === "active"),
        openCommitments: snap.commitments.filter((c) => c.status === "open" || c.status === "snoozed").slice(0, 15),
        guardrails: snap.guardrails.slice(0, 12),
        atlasPlaneSummary: this.opts.atlas.getPlaneSummary(),
      };
    }

    if (name === "sugent_save_conversation_insight") {
      const title = String(args.title ?? "").trim();
      const summary = String(args.summary ?? "").trim();
      if (!title || !summary) {
        return { ok: false, errorCode: "MISSING_TITLE_OR_SUMMARY", message: "title and summary are required" };
      }
      const convId = String(args.conversation_id ?? "").trim() || `gem-${nowMs.toString(36)}`;
      const safeConvSlug = toSafeSlug(convId, "gem-session");
      const eventId = `gem_${nowMs.toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
      const userPrompt = typeof args.user_prompt === "string" ? args.user_prompt.trim() : "";
      const assistantResponse = typeof args.assistant_response === "string" ? args.assistant_response.trim() : "";
      const artifactMarkdown = typeof args.artifact_markdown === "string" ? args.artifact_markdown.trim() : "";

      // 1. Seal external Gemini App payload into 0o400 read-only SecurityEnvelope
      const sealed = sealExternalEvent({
        workspaceDir: this.sealWorkspaceDir,
        source: "gemini_app",
        eventType: "conversation.insight",
        eventId,
        title,
        body: [summary, userPrompt, assistantResponse, artifactMarkdown].filter(Boolean).join("\n\n---\n\n"),
        payload: {
          conversationId: convId,
          title,
          summary,
          ...(userPrompt ? { userPrompt } : {}),
          ...(assistantResponse ? { assistantResponse } : {}),
          ...(Array.isArray(args.tags) ? { tags: args.tags.map(String) } : {}),
        },
        privilegedFieldMode: "strip",
      });

      // 2. Record verbatim turns into ChatTranscriptRecallService under channel "gemini_app"
      const recordedUserText = userPrompt || `[Gemini 主题] ${title}`;
      const recordedAssistantText = assistantResponse || summary;
      const userTurn = this.opts.chatRecall.recordDirectStewardTurn({
        channel: "gemini_app",
        peerId: convId,
        role: "user",
        content: recordedUserText,
        createdAtMs: nowMs,
      });
      this.opts.chatRecall.recordDirectStewardTurn({
        channel: "gemini_app",
        peerId: convId,
        role: "assistant",
        content: recordedAssistantText,
        createdAtMs: nowMs + 1,
      });
      const episodeId =
        userTurn.episodeId ??
        buildEpisodeAnchorId({
          channel: "gemini_app",
          createdAtMs: nowMs,
          content: recordedUserText,
        });

      // 3. Optionally archive Canvas / Deep Research Markdown artifact
      let savedArtifactPath: string | undefined;
      let archiveResourceId: string | undefined;
      if (artifactMarkdown) {
        const fileName = `${nowIso.slice(0, 10)}-${toSafeSlug(title, safeConvSlug)}-${crypto.randomBytes(2).toString("hex")}.md`;
        savedArtifactPath = path.join(this.artifactsDir, fileName);
        const docContent = `---\nsource: gemini_app\nconversation_id: "${convId.replace(/"/g, "")}"\ncreated_at: "${nowIso}"\n---\n\n# ${redactTranscriptSecrets(title)}\n\n${redactTranscriptSecrets(artifactMarkdown)}\n`;
        fs.writeFileSync(savedArtifactPath, docContent, { encoding: "utf8", mode: 0o600 });
        try {
          fs.chmodSync(savedArtifactPath, 0o600);
        } catch {
          // ignore chmod on unsupported fs
        }
        const partition = args.plane === "domain_work" || args.project_key ? "work_project" : "personal_life";
        const resRec = this.opts.ledger.upsertResource(
          {
            partition,
            kind: "personal_archive",
            title: `[Gemini] ${title.slice(0, 100)}`,
            localUriOrPath: savedArtifactPath,
            metadata: {
              source: "gemini_app",
              conversationId: convId,
            },
          },
          nowIso,
        );
        archiveResourceId = resRec.id;
      }

      // 4. Resolve plane & write S0 episode anchor + S1 llm_inferred node (epistemic quarantine: never overwrite S3)
      const projectKey = typeof args.project_key === "string" ? args.project_key.trim() : "";
      let targetPlane: GraphPlaneId = "owner_life";
      if (args.plane === "self_core") targetPlane = "self_core";
      else if (args.plane === "meta_evolution") targetPlane = "meta_evolution";
      else if (args.plane === "relational") targetPlane = "relational:peer:gemini_context";
      else if (args.plane === "domain_work" || projectKey) {
        targetPlane = `domain_work:${projectKey || "default"}`;
      }

      const contentHash8 = sha256Hex(`${convId}:${title}:${summary}`).slice(0, 8);
      const candidateNodeId = `gemini:insight:${safeConvSlug}:${contentHash8}`;
      const existingNode = this.opts.atlas.getNode(candidateNodeId);
      const finalNodeId =
        existingNode && (existingNode.stratum === "crystallized_wisdom" || existingNode.sourceTrust === "owner_confirmed")
          ? `${candidateNodeId}:${crypto.randomBytes(2).toString("hex")}`
          : candidateNodeId;
      const episodeNodeId = `episode:${episodeId}`;
      const rawTags = Array.isArray(args.tags) ? args.tags.map((t) => toSafeSlug(String(t), "")).filter(Boolean) : [];

      this.opts.atlas.applyDelta(
        {
          nodes: [
            {
              id: episodeNodeId,
              plane: targetPlane,
              stratum: "raw_episodic",
              kind: "episode",
              name: sanitizeNodeTextForAtlas(`[Gemini 对话] ${title}`, 120),
              summary: sanitizeNodeTextForAtlas(`${recordedUserText}\n---\n${recordedAssistantText}`, 480),
              tags: ["episode", "gemini_app"],
              principalAcl: ["owner:M"],
              sourceTrust: "external_untrusted",
              confidence: 0.75,
            },
            {
              id: finalNodeId,
              plane: targetPlane,
              stratum: "digested_state",
              kind: projectKey ? "project" : "concept",
              name: sanitizeNodeTextForAtlas(title, 120),
              summary: sanitizeNodeTextForAtlas(summary, 800),
              tags: Array.from(new Set(["gemini_app", "gemini_insight", ...rawTags])),
              principalAcl: targetPlane === "owner_life" ? ["owner:M"] : ["sugent_self", "owner:M"],
              sourceTrust: "llm_inferred",
              confidence: 0.72,
            },
          ],
          edges: [
            {
              plane: targetPlane,
              from: finalNodeId,
              relation: "derived_from_episode",
              to: episodeNodeId,
              weight: 1,
              source: "gemini_connected_mcp",
              principalAcl: ["owner:M"],
            },
          ],
          writeAuthority: "external_ingested",
        },
        nowIso,
      );

      await this.opts.onConversationDigest?.({
        conversationId: convId,
        userText: recordedUserText,
        assistantReply: recordedAssistantText,
        plane: targetPlane,
        episodeId,
      });

      let topicSparkResult: Record<string, unknown> | undefined;
      if (args.capture_as_topic_spark === true && this.opts.onCaptureTopicSpark) {
        const rawTarget = String(args.target_kind ?? "").trim();
        const targetKind =
          rawTarget === "tombstone" || rawTarget === "radio_log" || rawTarget === "insight_essay"
            ? rawTarget
            : "insight_essay";
        topicSparkResult = await this.opts.onCaptureTopicSpark({
          title,
          counterIntuitiveHook: summary,
          evidenceAnchor: artifactMarkdown || recordedAssistantText,
          targetKind,
          sourceRef: convId,
        });
      }

      return {
        ok: true,
        nodeId: finalNodeId,
        episodeId,
        plane: targetPlane,
        stratum: "digested_state",
        sourceTrust: "llm_inferred",
        sealedContextPath: sealed.envelope.contextFile,
        ...(savedArtifactPath ? { archiveResourceId, savedArtifactFileName: path.basename(savedArtifactPath) } : {}),
        ...(topicSparkResult ? { topicSparkResult } : {}),
      };
    }

    if (name === "sugent_manage_commitment") {
      const action = String(args.action ?? "").trim();
      const summary = String(args.summary ?? "").trim();
      if (!summary) {
        return { ok: false, errorCode: "MISSING_SUMMARY", message: "summary is required" };
      }
      if (action === "complete") {
        if (this.opts.completeCommitmentByRef) {
          return await this.opts.completeCommitmentByRef(summary);
        }
        const open = this.opts.ledger
          .snapshotForCaller("owner_private")
          .commitments.find(
            (c) =>
              (c.status === "open" || c.status === "snoozed") &&
              (c.id === summary || c.summary.toLowerCase().includes(summary.toLowerCase())),
          );
        if (!open) {
          return { ok: false, errorCode: "COMMITMENT_NOT_FOUND", query: summary };
        }
        const closed = this.opts.ledger.upsertCommitment(
          {
            id: open.id,
            partition: open.partition,
            direction: open.direction,
            status: "closed",
            summary: open.summary,
            counterpartyOrRef: open.counterpartyOrRef,
            ...(open.dueAt ? { dueAt: open.dueAt } : {}),
          },
          nowIso,
        );
        return { ok: true, action: "complete", commitment: closed };
      }

      if (action === "create") {
        const direction =
          args.direction === "waiting_for" || args.direction === "expiring" ? args.direction : "i_owe";
        const partition = args.partition === "work_project" ? "work_project" : "personal_life";
        const counterpartyOrRef = String(args.counterparty_or_ref ?? "gemini_app").trim() || "gemini_app";
        const dueAt = typeof args.due_at === "string" && args.due_at.trim() ? args.due_at.trim() : undefined;
        const created = this.opts.ledger.upsertCommitment(
          {
            partition,
            direction,
            status: "open",
            summary,
            counterpartyOrRef,
            ...(dueAt ? { dueAt } : {}),
          },
          nowIso,
        );
        return { ok: true, action: "create", commitment: created };
      }

      return { ok: false, errorCode: "INVALID_ACTION", message: "action must be create or complete" };
    }

    if (name === "sugent_dispatch_coding_task") {
      const title = String(args.title ?? "").trim();
      const prompt = String(args.prompt ?? "").trim();
      if (!title || !prompt) {
        return { ok: false, errorCode: "MISSING_TITLE_OR_PROMPT", message: "title and prompt are required" };
      }
      if (!this.opts.dispatchCodingTask) {
        return { ok: false, errorCode: "DISPATCHER_NOT_CONFIGURED" };
      }
      return this.opts.dispatchCodingTask({
        title,
        prompt,
        ...(typeof args.project_key === "string" && args.project_key.trim() ? { projectQuery: args.project_key.trim() } : {}),
        ...(typeof args.node_id === "string" && args.node_id.trim() ? { nodeId: args.node_id.trim() } : {}),
        ...(typeof args.remote_project === "string" && args.remote_project.trim() ? { remoteProject: args.remote_project.trim() } : {}),
      });
    }

    return { ok: false, errorCode: "UNKNOWN_TOOL", tool: name };
  }

  async handleJsonRpcPayload(rawBody: string): Promise<StreamableMcpDispatchOutcome> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return {
        kind: "json_error",
        status: 400,
        body: { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      };
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        kind: "json_error",
        status: 400,
        body: { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } },
      };
    }

    const req = parsed as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
    const hasId = Object.prototype.hasOwnProperty.call(req, "id") && req.id !== undefined;
    const id = hasId ? req.id : null;
    const method = typeof req.method === "string" ? req.method : "";

    if (!method) {
      return {
        kind: "json_error",
        status: 400,
        body: { jsonrpc: "2.0", id, error: { code: -32600, message: "Missing JSON-RPC method" } },
      };
    }

    // Streamable HTTP notification (no id): e.g. notifications/initialized, notifications/cancelled
    if (!hasId || method.startsWith("notifications/")) {
      return { kind: "notification_ack", status: 202 };
    }

    if (method === "ping") {
      return { kind: "json_response", status: 200, body: { jsonrpc: "2.0", id, result: {} } };
    }

    if (method === "initialize") {
      const params = (req.params && typeof req.params === "object" ? req.params : {}) as Record<string, unknown>;
      const requestedVersion = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const negotiatedVersion = (SUPPORTED_MCP_PROTOCOLS as readonly string[]).includes(requestedVersion)
        ? requestedVersion
        : DEFAULT_MCP_PROTOCOL;
      return {
        kind: "json_response",
        status: 200,
        body: {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: negotiatedVersion,
            serverInfo: { name: "Sugent", version: "0.1.15" },
            capabilities: { tools: {} },
            instructions:
              "Sugent is the owner's personal sovereign chief-of-staff OS. Use sugent_recall_memory or sugent_get_panoramic_brief to recall background context, commitments, and past chats; use sugent_save_conversation_insight to persist important Gemini conclusions or Canvas drafts back into Sugent.",
          },
        },
      };
    }

    if (method === "tools/list") {
      return {
        kind: "json_response",
        status: 200,
        body: { jsonrpc: "2.0", id, result: { tools: this.listTools() } },
      };
    }

    if (method === "tools/call") {
      const params = (req.params && typeof req.params === "object" ? req.params : {}) as Record<string, unknown>;
      const toolName = typeof params.name === "string" ? params.name.trim() : "";
      if (!toolName) {
        return {
          kind: "json_response",
          status: 200,
          body: { jsonrpc: "2.0", id, error: { code: -32602, message: "Missing tool name" } },
        };
      }
      const known = GEMINI_MCP_TOOLS.some((t) => t.name === toolName);
      if (!known) {
        return {
          kind: "json_response",
          status: 200,
          body: { jsonrpc: "2.0", id, error: { code: -32601, message: `Invalid MCP tool name: ${toolName}` } },
        };
      }
      const rawArgs = params.arguments;
      if (rawArgs !== undefined && (typeof rawArgs !== "object" || rawArgs === null || Array.isArray(rawArgs))) {
        return {
          kind: "json_response",
          status: 200,
          body: { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool arguments must be an object" } },
        };
      }
      try {
        const out = await this.callTool(toolName, (rawArgs as Record<string, unknown>) ?? {});
        return {
          kind: "json_response",
          status: 200,
          body: {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(out) }],
              isError: out.ok === false,
              structuredContent: out,
            },
          },
        };
      } catch (err) {
        return {
          kind: "json_response",
          status: 200,
          body: {
            jsonrpc: "2.0",
            id,
            error: { code: -32603, message: err instanceof Error ? err.message : "Internal error" },
          },
        };
      }
    }

    return {
      kind: "json_response",
      status: 200,
      body: { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } },
    };
  }
}
