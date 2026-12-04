/**
 * Wave V1/V3 — Cross-site single-use 60s HMAC SSO ticket for `/ops` -> remote web cockpit
 * + clean dark-glass browser Auth Gate page (replaces raw 401 text on interactive HTML navigation).
 */
import crypto from "node:crypto";

export const OPS_SSO_DEFAULT_TTL_MS = 60_000;
export const OPS_SSO_MAX_FUTURE_MS = 120_000;

export function signOpsStewardSsoTicket(params: {
  secret: string;
  email: string;
  nowMs?: number;
  ttlMs?: number;
  nonce?: string;
}): string {
  const secret = String(params.secret || "").trim();
  if (!secret) throw new Error("Missing shared secret for OPS SSO ticket");
  const now = params.nowMs ?? Date.now();
  const ttl = Math.max(5_000, Math.min(OPS_SSO_MAX_FUTURE_MS, Math.trunc(params.ttlMs ?? OPS_SSO_DEFAULT_TTL_MS)));
  const expMs = Math.trunc(now + ttl);
  const nonce = (params.nonce || crypto.randomBytes(12).toString("hex")).replace(/[^a-zA-Z0-9_-]/g, "");
  const emailB64 = Buffer.from(String(params.email || "owner").trim(), "utf8").toString("base64url");
  const payload = `${expMs}.${nonce}.${emailB64}`;
  const hmac = crypto.createHmac("sha256", secret).update(`sugent-ops-sso-v1:${payload}`, "utf8").digest("base64url");
  return `${payload}.${hmac}`;
}

export function verifyOpsStewardSsoTicket(params: {
  ticket: string;
  secret: string;
  usedNonces?: Map<string, number>;
  nowMs?: number;
}): { ok: true; email: string; expMs: number } | { ok: false; reason: string } {
  const secret = String(params.secret || "").trim();
  const raw = String(params.ticket || "").trim();
  if (!secret || !raw) return { ok: false, reason: "MISSING_SECRET_OR_TICKET" };

  const parts = raw.split(".");
  if (parts.length !== 4) return { ok: false, reason: "MALFORMED_TICKET" };
  const [expRaw, nonce, emailB64, sig] = parts as [string, string, string, string];
  const expMs = Number(expRaw);
  if (!Number.isFinite(expMs) || !nonce || !sig) return { ok: false, reason: "INVALID_FIELDS" };

  const payload = `${expRaw}.${nonce}.${emailB64}`;
  const expected = crypto.createHmac("sha256", secret).update(`sugent-ops-sso-v1:${payload}`, "utf8").digest("base64url");
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expected, "utf8"))) {
    return { ok: false, reason: "INVALID_SIGNATURE" };
  }

  const now = params.nowMs ?? Date.now();
  if (now > expMs) return { ok: false, reason: "EXPIRED_TICKET" };
  if (expMs - now > OPS_SSO_MAX_FUTURE_MS + 5_000) return { ok: false, reason: "TTL_OUT_OF_RANGE" };

  if (params.usedNonces) {
    for (const [k, exp] of params.usedNonces.entries()) {
      if (exp < now) params.usedNonces.delete(k);
    }
    if (params.usedNonces.has(nonce)) {
      return { ok: false, reason: "REPLAYED_TICKET" };
    }
    params.usedNonces.set(nonce, expMs);
  }

  let email = "owner";
  try {
    email = Buffer.from(emailB64, "base64url").toString("utf8") || "owner";
  } catch {
    email = "owner";
  }
  return { ok: true, email, expMs };
}

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function renderSugentAuthGateHtml(opts: {
  opsSsoUrl?: string;
  errorMsg?: string;
}): string {
  const opsBtn = opts.opsSsoUrl
    ? `<a class="btn primary" href="${escHtml(opts.opsSsoUrl)}">通过 /ops Google 账号一键进入驾驶舱</a>`
    : "";
  const errBanner = opts.errorMsg ? `<div class="err" role="alert">${escHtml(opts.errorMsg)}</div>` : "";
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Sugent 运行驾驶舱 · 安全门禁</title>
<style>
  :root{color-scheme:dark;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(circle at top,#181c28,#0a0c11 65%);color:#eceff4;padding:20px;}
  .card{width:100%;max-width:420px;background:rgba(20,24,34,.82);backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:28px;box-shadow:0 24px 60px rgba(0,0,0,.55);}
  h1{margin:0 0 8px;font-size:20px;font-weight:600;letter-spacing:-.02em;}
  p{margin:0 0 20px;font-size:13px;line-height:1.55;color:#9aa3b2;}
  .err{margin:0 0 16px;padding:10px 12px;border-radius:8px;background:rgba(226,109,99,.14);border:1px solid rgba(226,109,99,.4);color:#f3a8a1;font-size:13px;}
  .btn{display:block;width:100%;box-sizing:border-box;text-align:center;padding:11px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#eceff4;font-size:14px;font-weight:500;text-decoration:none;cursor:pointer;}
  .btn.primary{background:linear-gradient(135deg,#2563eb,#1d4ed8);border-color:rgba(96,165,250,.5);margin-bottom:14px;}
  .sep{display:flex;align-items:center;gap:10px;margin:14px 0;font-size:11px;color:#6c7484;text-transform:uppercase;}
  .sep::before,.sep::after{content:"";flex:1;height:1px;background:rgba(255,255,255,.1);}
  form{display:flex;gap:8px;}
  input{flex:1;min-width:0;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(9,11,16,.75);color:#fff;font-size:14px;outline:none;}
  input:focus{border-color:#60a5fa;}
  button.go{padding:0 16px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.1);color:#fff;font-size:13px;font-weight:500;cursor:pointer;}
</style>
</head>
<body>
  <main class="card">
    <h1>Sugent 全景运行驾驶舱</h1>
    <p>云端常驻中枢已启用安全隔离，请通过已授权身份或界面访问口令进入。</p>
    ${errBanner}
    ${opsBtn}
    ${opsBtn ? '<div class="sep">或使用界面访问口令</div>' : ""}
    <form onsubmit="event.preventDefault();var t=document.getElementById('tk').value.trim();if(t)location.href='/?token='+encodeURIComponent(t)+(location.hash||'#/steward');">
      <input id="tk" type="password" placeholder="输入 ui-token" autocomplete="current-password" autofocus />
      <button class="go" type="submit">进入</button>
    </form>
  </main>
</body>
</html>`;
}
