import { useState } from "preact/hooks";
import { html, Badge } from "./ui.js";
import { api } from "../lib/api.js";
import { t } from "../lib/i18n.js";
import { failed } from "../lib/store.js";

const KIND_LABEL_KEYS = {
  verdict: "steward.inlineCard.kindVerdict",
  draft_review: "steward.inlineCard.kindDraftReview",
  shared_liaison: "steward.inlineCard.kindSharedLiaison",
  digest: "steward.inlineCard.kindDigest",
};

export function normalizeStewardCard(raw) {
  if (!raw || typeof raw !== "object") return null;
  const sheet = raw.sheet && typeof raw.sheet === "object" ? raw.sheet : raw;
  const title = String(sheet.title || raw.title || "").trim();
  if (!title && !(sheet.options || raw.options)?.length) return null;

  const bullets = Array.isArray(sheet.contextBullets)
    ? sheet.contextBullets
    : Array.isArray(raw.bullets)
      ? raw.bullets
      : raw.summary
        ? [raw.summary]
        : [];

  const options = (Array.isArray(sheet.options) ? sheet.options : Array.isArray(raw.options) ? raw.options : []).map((o) => ({
    id: String(o.id || o.actionId || "").trim(),
    label: String(o.label || "").trim(),
    tone: o.tone || o.variant || (o.recommended ? "primary" : "default"),
    consequenceHint: String(o.consequenceHint || o.consequencePreview || "").trim(),
  }));

  return {
    id: String(sheet.sheetId || raw.id || "").trim(),
    kind: String(sheet.kind || raw.kind || raw.category || "verdict"),
    audience: String(sheet.audience || "owner_only"),
    title,
    subtitle: String(sheet.subtitle || raw.subtitle || raw.whyAndOrigin?.triggerSource || "").trim(),
    contextBullets: bullets.map((b) => String(b || "").trim()).filter(Boolean),
    draftOrDiffBody: String(sheet.draftOrDiffBody || raw.draftOrDiffBody || raw.draftBody || "").trim(),
    options,
    allowFreeText: Boolean(sheet.allowFreeText ?? raw.allowFreeText ?? raw.allowCustomInput),
    status: String(sheet.status || raw.status || "open"),
    actedOptionId: String(sheet.actedOptionId || raw.actedOptionId || "").trim(),
    actedText: String(sheet.actedText || raw.actedText || "").trim(),
    linkedDecisionId: String(sheet.linkedDecisionId || raw.linkedDecisionId || raw.decisionId || "").trim(),
    token: String(raw.token || sheet.token || "").trim(),
    url: String(raw.url || sheet.url || "").trim(),
    offlineTicketText: String(raw.offlineTicketText || "").trim(),
  };
}

export async function submitStewardCardAction({ card, optionId, freeText = "", onAction }) {
  if (typeof onAction === "function") {
    return await onAction({ optionId, freeText, card });
  }
  if (card.token) {
    const res = await fetch(`/s/${encodeURIComponent(card.token)}/act`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ optionId, freeText }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }
  if (card.linkedDecisionId) {
    return await api(`/steward/decisions/${encodeURIComponent(card.linkedDecisionId)}/act`, {
      method: "POST",
      body: { actionId: optionId, text: freeText },
    });
  }
  return { ok: true, localOnly: true };
}

export function isSafeSheetUrl(url) {
  return /^(?:\/s\/|https?:\/\/)/i.test(String(url || "").trim());
}

export function StewardInlineCard({ card: rawCard, onAction, onActed }) {
  const initial = normalizeStewardCard(rawCard);
  const [override, setOverride] = useState(null);
  const [freeText, setFreeText] = useState("");
  const [busy, setBusy] = useState(false);

  const current = initial && override && override.id === initial.id ? { ...initial, ...override } : initial;
  if (!current) return null;

  const isOpen = current.status === "open";
  const kindKey = KIND_LABEL_KEYS[current.kind];
  const kindLabel = kindKey ? t(kindKey) : t("steward.inlineCard.kindFallback");
  const safeUrl = isSafeSheetUrl(current.url) ? current.url : "";

  const act = async (optionId) => {
    if (!isOpen || busy) return;
    setBusy(true);
    try {
      const res = await submitStewardCardAction({ card: current, optionId, freeText: freeText.trim(), onAction });
      const nextSheet = res?.sheet ? normalizeStewardCard(res.sheet) : null;
      setOverride({
        id: current.id,
        ...(nextSheet || {}),
        status: nextSheet?.status || (current.audience === "owner_only" ? "acted" : current.status),
        actedOptionId: nextSheet?.actedOptionId || optionId,
        actedText: nextSheet?.actedText || freeText.trim(),
      });
      onActed?.(res);
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  return html`<div class=${`card sg-steward-inline-card${isOpen ? "" : " done"}`} data-sheet-id=${current.id || undefined}>
    <div class="meta">
      <span>${kindLabel}${current.subtitle ? ` · ${current.subtitle}` : ""}</span>
      ${!isOpen && html`<${Badge} s=${current.status} />`}
      ${safeUrl && html`<a class="text" href=${safeUrl} target="_blank" rel="noopener noreferrer">${t("steward.inlineCard.openSheet")}</a>`}
    </div>
    <div class="q">${current.title}</div>
    ${current.contextBullets.length > 0 && html`<ul class="q-detail">${current.contextBullets.map((b, i) => html`<li key=${i}>${b}</li>`)}</ul>`}
    ${current.draftOrDiffBody && html`<pre class="cmd">${current.draftOrDiffBody}</pre>`}
    ${isOpen && current.allowFreeText && html`<div class="answer">
      <input class="field" placeholder=${t("steward.inlineCard.freeTextPlaceholder")} value=${freeText}
        onInput=${(e) => setFreeText(e.target.value)} />
    </div>`}
    ${isOpen && current.options.length > 0 && html`<div class="actions">
      ${current.options.map((o) => html`<button type="button" key=${o.id}
        class=${`btn${o.tone === "primary" ? " primary" : o.tone === "danger" ? " danger" : ""}`}
        title=${o.consequenceHint || undefined} disabled=${busy} onClick=${() => act(o.id)}>${o.label}</button>`)}
    </div>`}
  </div>`;
}
