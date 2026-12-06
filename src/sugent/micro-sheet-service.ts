import crypto from "node:crypto";
import { redactTranscriptSecrets } from "./chat-transcript-recall.js";
import { assertZeroCanaryLeak } from "./cognitive-membrane.js";
import { containsHighCoverageSecret } from "./policy-and-preflight-kernel.js";
import { sanitizeStewardVoice } from "./reflex-cortex.js";
import type {
  MicroSheetAudience,
  MicroSheetKind,
  MicroSheetMintInput,
  MicroSheetOption,
  MicroSheetParticipantResponse,
  MicroSheetSpec,
  MintedMicroSheet,
} from "./silicon-partner-contracts.js";
import type { AtlasKvStorePort } from "./stereoscopic-atlas.js";

export type {
  MicroSheetAudience,
  MicroSheetKind,
  MicroSheetMintInput,
  MicroSheetOption,
  MicroSheetParticipantResponse,
  MicroSheetSpec,
  MintedMicroSheet,
};

export type MicroSheetResolveError = "INVALID_TOKEN" | "EXPIRED" | "NOT_FOUND";

export interface MicroSheetResolveResult {
  ok: boolean;
  error?: MicroSheetResolveError;
  sheet?: MicroSheetSpec;
}

export const MICRO_SHEET_KV_NAMESPACE = "micro_sheets";
const MICRO_SHEET_META_NS = "micro_sheets_meta";
const DEFAULT_OWNER_TTL_MS = 24 * 3_600_000;
const DEFAULT_SHARED_TTL_MS = 72 * 3_600_000;
const DEFAULT_EXPIRED_GRACE_MS = 7 * 86_400_000;
const MAX_PARTICIPANT_RESPONSES = 50;

function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clipLine(raw: unknown, maxLen: number): string {
  const s = String(raw ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function stripRoboticDecorators(raw: string): string {
  return sanitizeStewardVoice(raw).replace(/\s+/g, " ").trim();
}

/**
 * 离线 / 无公网域名的 3 行纯净纯文本小票降级渲染（零方括号、零 1/2/3 机械菜单）。
 */
export function renderOfflineTicketFallback(sheet: MicroSheetSpec): string {
  const titlePart = stripRoboticDecorators(clipLine(sheet.title, 48));
  const subPart = sheet.subtitle ? stripRoboticDecorators(clipLine(sheet.subtitle, 32)) : "";
  const line1 = subPart ? `${titlePart} — ${subPart}` : titlePart || "待确认事项";

  const bullets = (sheet.contextBullets ?? [])
    .map((b) => stripRoboticDecorators(clipLine(b, 42)))
    .filter(Boolean)
    .slice(0, 2);
  const draftHint = sheet.draftOrDiffBody ? stripRoboticDecorators(clipLine(sheet.draftOrDiffBody, 72)) : "";
  const line2 = bullets.join("；") || draftHint || "请查看以上摘要并给出处理方向";

  const optLabels = (sheet.options ?? [])
    .map((o) => stripRoboticDecorators(clipLine(o.label, 24)))
    .filter(Boolean)
    .slice(0, 4);
  const line3 = `可直接回复：${optLabels.join(" / ") || "确认"}${sheet.allowFreeText ? "（或直接补充说明）" : ""}`;

  return [line1, line2, line3].join("\n");
}

function resolveOrInitHmacSecret(kvStore: AtlasKvStorePort, explicit?: string): string {
  const clean = String(explicit ?? "").trim();
  if (clean) return clean;
  const existing = kvStore.getKvRecord<{ secret?: string }>(MICRO_SHEET_META_NS, "hmac_secret_v1");
  if (existing?.payload?.secret) return existing.payload.secret;
  const generated = crypto.randomBytes(32).toString("hex");
  kvStore.upsertKvRecord(MICRO_SHEET_META_NS, "hmac_secret_v1", { secret: generated }, new Date().toISOString(), false);
  return generated;
}

export interface MicroSheetActedEvent {
  sheet: MicroSheetSpec;
  optionId: string;
  freeText?: string;
  actorLabel: string;
  atMs: number;
}

export type MicroSheetActedHookResult = void | boolean | { ok: boolean; error?: string };

export interface MicroSheetServiceDeps {
  kvStore: AtlasKvStorePort;
  hmacSecret?: string;
  nowFn?: () => number;
  onSheetActed?: (evt: MicroSheetActedEvent) => MicroSheetActedHookResult | Promise<MicroSheetActedHookResult>;
  getCanaryTokens?: (sheet: MicroSheetSpec) => readonly string[];
}

/**
 * 免密签名轻便签引擎（`/s/:token`）：持久化于 `atlas_kv_store`（`micro_sheets`），
 * 强制执行 R2 外部共享金丝雀零泄露门禁与离线 3 行小票降级。
 */
export class MicroSheetService {
  private readonly kvStore: AtlasKvStorePort;
  private readonly hmacSecret: string;
  private readonly nowFn: () => number;
  private readonly onSheetActed?: MicroSheetServiceDeps["onSheetActed"];
  private readonly getCanaryTokens?: MicroSheetServiceDeps["getCanaryTokens"];
  private readonly inflightSheetIds = new Set<string>();

  constructor(deps: MicroSheetServiceDeps) {
    this.kvStore = deps.kvStore;
    this.hmacSecret = resolveOrInitHmacSecret(deps.kvStore, deps.hmacSecret);
    this.nowFn = deps.nowFn ?? (() => Date.now());
    this.onSheetActed = deps.onSheetActed;
    this.getCanaryTokens = deps.getCanaryTokens;
  }

  pruneExpiredSheets(nowMs = this.nowFn(), graceMs = DEFAULT_EXPIRED_GRACE_MS): number {
    let deleted = 0;
    const records = this.kvStore.listKvRecords<MicroSheetSpec>(MICRO_SHEET_KV_NAMESPACE);
    for (const rec of records) {
      const exp = rec.payload?.expiresAtMs;
      if (typeof exp !== "number" || !Number.isFinite(exp) || nowMs >= exp + Math.max(0, graceMs)) {
        if (this.kvStore.deleteKvRecord(MICRO_SHEET_KV_NAMESPACE, rec.key)) deleted += 1;
      }
    }
    return deleted;
  }

  getCardPayload(sheetId: string, publicBaseUrl?: string): MintedMicroSheet | undefined {
    const rec = this.kvStore.getKvRecord<MicroSheetSpec>(MICRO_SHEET_KV_NAMESPACE, sheetId);
    if (!rec?.payload) return undefined;
    const sheet = rec.payload;
    const token = this.signToken(sheet.sheetId, sheet.expiresAtMs);
    const base = String(publicBaseUrl ?? "").trim().replace(/\/+$/, "");
    const url = base ? `${base}/s/${token}` : undefined;
    return {
      sheet,
      token,
      ...(url ? { url } : {}),
      offlineTicketText: renderOfflineTicketFallback(sheet),
    };
  }

  listOpenSheets(nowMs = this.nowFn()): MicroSheetSpec[] {
    return this.kvStore
      .listKvRecords<MicroSheetSpec>(MICRO_SHEET_KV_NAMESPACE)
      .map((r) => r.payload)
      .filter((s): s is MicroSheetSpec => Boolean(s && s.sheetId && s.status === "open" && nowMs < s.expiresAtMs));
  }

  private signToken(sheetId: string, expiresAtMs: number): string {
    const payload = `${sheetId}.${expiresAtMs}`;
    const sig = crypto.createHmac("sha256", this.hmacSecret).update(payload, "utf8").digest("base64url");
    return `${payload}.${sig}`;
  }

  mintSheet(
    input: MicroSheetMintInput,
    opts?: {
      publicBaseUrl?: string;
      canaryTokens?: readonly string[];
      nowMs?: number;
      ttlMs?: number;
    },
  ): MintedMicroSheet {
    const nowMs = Number.isFinite(opts?.nowMs) ? Number(opts!.nowMs) : this.nowFn();
    this.pruneExpiredSheets(nowMs);
    const defaultTtl = input.audience === "external_shared" ? DEFAULT_SHARED_TTL_MS : DEFAULT_OWNER_TTL_MS;
    const ttlMs = Math.max(1000, Number(opts?.ttlMs ?? defaultTtl));
    const expiresAtMs = Math.floor(nowMs + ttlMs);

    if (input.audience === "external_shared") {
      const corpus = [
        input.title,
        input.subtitle ?? "",
        ...(input.contextBullets ?? []),
        input.draftOrDiffBody ?? "",
        ...(input.options ?? []).flatMap((o) => [o.label, o.consequenceHint ?? ""]),
      ].join("\n");
      assertZeroCanaryLeak(corpus, opts?.canaryTokens ?? []);
    }

    const sanitizedId = String(input.sheetId ?? "")
      .replace(/[^A-Za-z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 64);
    const sheetId = sanitizedId || `ms_${Math.floor(nowMs).toString(36)}_${crypto.randomBytes(5).toString("hex")}`;

    const sheet: MicroSheetSpec = {
      sheetId,
      kind: input.kind,
      audience: input.audience,
      title: String(input.title ?? "").trim() || "待确认事项",
      ...(input.subtitle?.trim() ? { subtitle: input.subtitle.trim() } : {}),
      contextBullets: (input.contextBullets ?? []).map((b) => String(b ?? "").trim()).filter(Boolean),
      ...(input.draftOrDiffBody?.trim() ? { draftOrDiffBody: input.draftOrDiffBody.trim() } : {}),
      options: (input.options ?? []).map((o) => ({
        id: String(o.id ?? "").trim(),
        label: String(o.label ?? "").trim(),
        ...(o.tone ? { tone: o.tone } : {}),
        ...(o.consequenceHint?.trim() ? { consequenceHint: o.consequenceHint.trim() } : {}),
      })),
      ...(input.allowFreeText ? { allowFreeText: true } : {}),
      ...(input.linkedLoopId?.trim() ? { linkedLoopId: input.linkedLoopId.trim() } : {}),
      ...(input.linkedDecisionId?.trim() ? { linkedDecisionId: input.linkedDecisionId.trim() } : {}),
      createdAtMs: nowMs,
      expiresAtMs,
      status: "open",
    };

    this.kvStore.upsertKvRecord(MICRO_SHEET_KV_NAMESPACE, sheetId, sheet, new Date(nowMs).toISOString(), false);
    const token = this.signToken(sheetId, expiresAtMs);
    const base = String(opts?.publicBaseUrl ?? "").trim().replace(/\/+$/, "");
    const url = base ? `${base}/s/${token}` : undefined;

    return {
      sheet,
      token,
      ...(url ? { url } : {}),
      offlineTicketText: renderOfflineTicketFallback(sheet),
    };
  }

  resolveByToken(token: string, nowMs?: number): MicroSheetResolveResult {
    const clean = String(token ?? "").trim();
    const parts = clean.split(".");
    if (parts.length !== 3) return { ok: false, error: "INVALID_TOKEN" };
    const [sheetId, expStr, sig] = parts;
    if (!/^[A-Za-z0-9_-]{3,80}$/.test(sheetId) || !/^\d{10,16}$/.test(expStr) || !/^[A-Za-z0-9_-]{16,128}$/.test(sig)) {
      return { ok: false, error: "INVALID_TOKEN" };
    }
    const expMs = Number(expStr);
    if (!Number.isFinite(expMs) || expMs <= 0) return { ok: false, error: "INVALID_TOKEN" };

    const expectedSig = crypto.createHmac("sha256", this.hmacSecret).update(`${sheetId}.${expStr}`, "utf8").digest("base64url");
    const sigBuf = Buffer.from(sig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return { ok: false, error: "INVALID_TOKEN" };
    }

    const now = Number.isFinite(nowMs) ? Number(nowMs) : this.nowFn();
    const rec = this.kvStore.getKvRecord<MicroSheetSpec>(MICRO_SHEET_KV_NAMESPACE, sheetId);
    if (!rec?.payload) {
      return now >= expMs ? { ok: false, error: "EXPIRED" } : { ok: false, error: "NOT_FOUND" };
    }

    const sheet = rec.payload;
    if (now >= expMs || now >= sheet.expiresAtMs || sheet.status === "expired") {
      const expiredSheet: MicroSheetSpec = sheet.status === "expired" ? sheet : { ...sheet, status: "expired" };
      if (sheet.status === "open") {
        this.kvStore.upsertKvRecord(MICRO_SHEET_KV_NAMESPACE, sheetId, expiredSheet, new Date(now).toISOString(), false);
      }
      return { ok: false, error: "EXPIRED", sheet: expiredSheet };
    }
    return { ok: true, sheet };
  }

  async submitAction(params: {
    token: string;
    optionId: string;
    freeText?: string;
    actorLabel?: string;
    actorId?: string;
    canaryTokens?: readonly string[];
    nowMs?: number;
  }): Promise<{ ok: boolean; error?: string; alreadyActed?: boolean; sheet?: MicroSheetSpec }> {
    const now = Number.isFinite(params.nowMs) ? Number(params.nowMs) : this.nowFn();
    const resolved = this.resolveByToken(params.token, now);
    if (!resolved.ok || !resolved.sheet) {
      return { ok: false, error: resolved.error, ...(resolved.sheet ? { sheet: resolved.sheet } : {}) };
    }

    const sheet = resolved.sheet;
    const optionId = String(params.optionId ?? "").trim();
    const rawFreeText = String(params.freeText ?? "").trim();
    if (rawFreeText && containsHighCoverageSecret(rawFreeText)) {
      return { ok: false, error: "SECRET_DETECTED", sheet };
    }
    const canaries = params.canaryTokens ?? (sheet.audience === "external_shared" ? this.getCanaryTokens?.(sheet) : undefined) ?? [];
    if (rawFreeText && canaries.length > 0) {
      try {
        assertZeroCanaryLeak(rawFreeText, canaries);
      } catch {
        return { ok: false, error: "MEMBRANE_CANARY_LEAK", sheet };
      }
    }
    const freeText = rawFreeText
      ? redactTranscriptSecrets(rawFreeText.replace(/(?:\/Users\/|\/home\/|[A-Za-z]:\\)[^\s"'，。；;)]+/g, "[已脱敏]")).slice(0, 500).trim() || undefined
      : undefined;

    const hasOption = sheet.options.some((o) => o.id === optionId);
    const allowCustom = Boolean(sheet.allowFreeText && freeText && (optionId === "custom" || !optionId));
    if (!hasOption && !allowCustom) {
      return { ok: false, error: "INVALID_OPTION", sheet };
    }
    const finalOptionId = hasOption ? optionId : "custom";

    if (sheet.audience === "owner_only") {
      if (sheet.status === "acted") {
        if (sheet.actedOptionId === finalOptionId) {
          return { ok: true, alreadyActed: true, sheet };
        }
        return { ok: false, alreadyActed: true, error: "ALREADY_ACTED", sheet };
      }
      if (this.inflightSheetIds.has(sheet.sheetId)) {
        return { ok: false, error: "ACTION_IN_FLIGHT", sheet };
      }
      const updated: MicroSheetSpec = {
        ...sheet,
        status: "acted",
        actedOptionId: finalOptionId,
        ...(freeText ? { actedText: freeText } : {}),
      };
      this.inflightSheetIds.add(sheet.sheetId);
      try {
        const hookRes = await this.onSheetActed?.({
          sheet: updated,
          optionId: finalOptionId,
          ...(freeText ? { freeText } : {}),
          actorLabel: String(params.actorLabel ?? "").trim() || "owner",
          atMs: now,
        });
        if (hookRes === false || (hookRes && typeof hookRes === "object" && hookRes.ok === false)) {
          const errMsg = hookRes && typeof hookRes === "object" && hookRes.error ? hookRes.error : "ACTION_FAILED";
          return { ok: false, error: errMsg, sheet };
        }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : "ACTION_FAILED", sheet };
      } finally {
        this.inflightSheetIds.delete(sheet.sheetId);
      }
      this.kvStore.upsertKvRecord(MICRO_SHEET_KV_NAMESPACE, sheet.sheetId, updated, new Date(now).toISOString(), false);
      return { ok: true, alreadyActed: false, sheet: updated };
    }

    const actorLabel = String(params.actorLabel ?? "").trim().slice(0, 48) || "参与者";
    const actorId = String(params.actorId ?? "").trim().slice(0, 64) || undefined;
    const responses = [...(sheet.participantResponses ?? [])];
    const idx = actorId ? responses.findIndex((r) => r.actorId && r.actorId === actorId) : -1;
    if (idx < 0 && responses.length >= MAX_PARTICIPANT_RESPONSES) {
      return { ok: false, error: "RESPONSE_LIMIT_REACHED", sheet };
    }
    const entry: MicroSheetParticipantResponse = {
      ...(actorId ? { actorId } : {}),
      submissionId: `sub_${now.toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
      actorLabel,
      optionId: finalOptionId,
      ...(freeText ? { freeText } : {}),
      atMs: now,
    };
    if (idx >= 0) responses[idx] = entry;
    else responses.push(entry);

    const updated: MicroSheetSpec = { ...sheet, participantResponses: responses };
    this.kvStore.upsertKvRecord(MICRO_SHEET_KV_NAMESPACE, sheet.sheetId, updated, new Date(now).toISOString(), false);
    return { ok: true, alreadyActed: false, sheet: updated };
  }

  renderHtml(token: string, nowMs?: number): { status: number; html: string } {
    const resolved = this.resolveByToken(token, nowMs);
    const css = [
      ":root{color-scheme:dark}",
      "*{box-sizing:border-box}",
      "body{margin:0;min-height:100dvh;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC',sans-serif;background:radial-gradient(circle at 20% 0%,#1a2234,#090b10 65%);color:#f3f5f9;padding:16px;display:flex;align-items:center;justify-content:center}",
      ".card{width:100%;max-width:480px;background:rgba(20,24,33,.78);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.45)}",
      ".pill{display:inline-block;font-size:12px;color:#9eb3d6;background:rgba(120,160,255,.14);padding:3px 10px;border-radius:999px;margin-bottom:10px}",
      "h1{margin:0 0 6px;font-size:20px;line-height:1.3}",
      ".sub{margin:0 0 14px;font-size:13px;color:#9aa4b5}",
      "ul{margin:0 0 14px;padding-left:18px;color:#d6dce8;font-size:14px;line-height:1.55}",
      ".draft{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px;font-size:13px;line-height:1.55;white-space:pre-wrap;word-break:break-word;margin:0 0 14px}",
      ".field{width:100%;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:10px;color:#f3f5f9;padding:10px 12px;font-size:14px;margin-bottom:10px}",
      ".opts{display:flex;flex-direction:column;gap:8px}",
      ".btn{min-height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#f3f5f9;font-size:15px;font-weight:600;padding:10px 14px;cursor:pointer;text-align:left}",
      ".btn.primary{background:#2f6bff;border-color:#4d82ff;color:#fff}",
      ".btn.danger{background:rgba(235,77,75,.2);border-color:rgba(235,77,75,.45);color:#ff9b99}",
      ".btn:disabled{opacity:.55;cursor:default}.hint{display:block;font-size:12px;font-weight:400;opacity:.8;margin-top:2px}",
      ".msg{margin-top:12px;font-size:13px;color:#8ee5b5}.err{color:#ff9b99}.resp{margin-top:12px;font-size:12px;color:#9aa4b5;border-top:1px solid rgba(255,255,255,.08);padding-top:10px}",
    ].join("");

    if (!resolved.ok || !resolved.sheet) {
      const status = resolved.error === "INVALID_TOKEN" ? 403 : resolved.error === "EXPIRED" ? 410 : 404;
      const msg = resolved.error === "EXPIRED" ? "此轻便签已过期，请联系发起人重新发送。" : "链接无效或便签不存在。";
      const errTitle = resolved.error === "EXPIRED" ? "便签已过期" : "无法打开便签";
      const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta property="og:title" content="${escapeHtml(errTitle)}"><meta name="description" content="${escapeHtml(msg)}"><title>${escapeHtml(errTitle)}</title><style>${css}</style></head><body><main class="card"><span class="pill">Sugent 轻便签</span><h1>${escapeHtml(errTitle)}</h1><p class="sub">${escapeHtml(msg)}</p></main></body></html>`;
      return { status, html };
    }

    const sheet = resolved.sheet;
    const ogTitle = escapeHtml(clipLine(sheet.title, 72));
    const ogDesc = escapeHtml(clipLine(sheet.subtitle || sheet.contextBullets[0] || "点击查看并确认", 120));
    const bulletsHtml = sheet.contextBullets.slice(0, 6).map((b) => `<li>${escapeHtml(clipLine(b, 220))}</li>`).join("");
    const draftHtml = sheet.draftOrDiffBody
      ? `<pre class="draft">${escapeHtml(sheet.draftOrDiffBody.slice(0, 2400))}</pre>`
      : "";
    const acted = sheet.audience === "owner_only" && sheet.status === "acted";
    const optsHtml = sheet.options
      .map((o) => {
        const cls = o.tone === "primary" ? "btn primary" : o.tone === "danger" ? "btn danger" : "btn";
        const hint = o.consequenceHint ? `<span class="hint">${escapeHtml(o.consequenceHint)}</span>` : "";
        return `<button type="button" class="${cls}" data-opt="${escapeHtml(o.id)}"${acted ? " disabled" : ""}>${escapeHtml(o.label)}${hint}</button>`;
      })
      .join("");
    const actorInput = sheet.audience === "external_shared"
      ? `<input id="actor" class="field" maxlength="40" placeholder="你的称呼（选填）">`
      : "";
    const freeInput = sheet.allowFreeText && !acted
      ? `<textarea id="free" class="field" rows="2" maxlength="500" placeholder="补充说明（选填）"></textarea>`
      : "";
    const respHtml = (sheet.participantResponses ?? []).length > 0
      ? `<div class="resp">${sheet.participantResponses!.slice(-12).map((r) => `<div>${escapeHtml(r.actorLabel)}：${escapeHtml(sheet.options.find((o) => o.id === r.optionId)?.label || r.optionId)}${r.freeText ? `（${escapeHtml(redactTranscriptSecrets(r.freeText))}）` : ""}</div>`).join("")}</div>`
      : "";
    const statusLine = acted ? `<p id="st" class="msg">已确认：${escapeHtml(sheet.options.find((o) => o.id === sheet.actedOptionId)?.label || sheet.actedOptionId || "")}</p>` : `<p id="st" class="msg"></p>`;
    const safeTokenJson = JSON.stringify(token).replace(/</g, "\\u003c");
    const script = `<script>(function(){var TOKEN=${safeTokenJson};var aid='';try{var k='sg_aid_'+TOKEN.slice(0,16);aid=localStorage.getItem(k)||'';if(!aid){aid=Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem(k,aid);}}catch(e){}var st=document.getElementById('st');document.querySelectorAll('[data-opt]').forEach(function(b){b.addEventListener('click',function(){var oid=b.getAttribute('data-opt');var ft=(document.getElementById('free')||{}).value||'';var ac=(document.getElementById('actor')||{}).value||'';document.querySelectorAll('[data-opt]').forEach(function(x){x.disabled=true;});st.className='msg';st.textContent='提交中…';fetch('/s/' + encodeURIComponent(TOKEN) + '/act',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({optionId:oid,freeText:ft,actorLabel:ac,actorId:aid})}).then(function(r){return r.json().then(function(d){return{ok:r.ok,d:d};});}).then(function(res){if(!res.ok||!res.d.ok)throw new Error((res.d&&res.d.error)||'提交失败');st.textContent='已记录：'+b.textContent.trim();}).catch(function(e){st.className='msg err';st.textContent=e.message||'提交失败';document.querySelectorAll('[data-opt]').forEach(function(x){x.disabled=false;});});});});})();</script>`;

    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta property="og:title" content="${ogTitle}"><meta name="description" content="${ogDesc}"><title>${ogTitle}</title><style>${css}</style></head><body><main class="card"><span class="pill">${escapeHtml(sheet.kind)}</span><h1>${escapeHtml(sheet.title)}</h1>${sheet.subtitle ? `<p class="sub">${escapeHtml(sheet.subtitle)}</p>` : ""}${bulletsHtml ? `<ul>${bulletsHtml}</ul>` : ""}${draftHtml}${actorInput}${freeInput}<div class="opts">${optsHtml}</div>${statusLine}${respHtml}</main>${script}</body></html>`;
    return { status: 200, html };
  }
}
