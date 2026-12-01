// 需要你（3b）：所有机器人里在等你的事，一行一件，操作就在行里（回答、批准、重试、加预算继续…）；点标题那一行展开详情。
// 任务问的有默认回答的问题（任务接着在做）：问题下面一句不回复会怎样（「不回复就按中文做」）。
// 没事时侧栏没有这一行，直接打开这一页只有一句「没有需要你处理的事」。状态是"点 + 文字"：黄 = 等你，红 = 失败 / 登录过期。
// 预算（3e）：任务预算用完是一个提问（「已用约 $1.00，再给 $1 继续？」继续 / 停止）；规则本月预算用完可以继续；
// 机器人的预算留给聊天、后台工作停着的，去机器人设置调整预算。
// 观察够了的规则（用户选了观察的）：问要不要改为执行（第二行是最近那次的「本会发送：…」），可以改为执行或继续观察；排在最后，不推送、不发系统通知。
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { html, Icon, Button, Skeleton } from "../components/ui.js";
import { TaskDetail } from "../components/tasks.js";
import { RuleDetail } from "../components/rules.js";
import { api } from "../lib/api.js";
import { failed, toast } from "../lib/store.js";
import { fmtAgo } from "../lib/format.js";
import { t } from "../lib/i18n.js";

/** 侧栏机器人列表上方的「需要你」：只有件数大于 0 时才有 */
export function NeedsRow({ count, on, onClick }) {
  if (!count) return null;
  return html`<button type="button" class=${`needs-row${on ? " sel" : ""}`} aria-current=${on ? "page" : undefined} onClick=${onClick}>
    <span class="mark" aria-hidden="true"><span class="dot warn"></span></span><span class="label">${t("needs.title")}</span><span class="badge count warn">${count}</span>
  </button>`;
}

/** 单选、有选项的一个问题：选项直接是按钮；其余（多选、没有选项、几个问题）写一句话回答 */
function choices(item) {
  const qs = item.questions || [];
  const q = qs.length === 1 ? qs[0] : null;
  return q && !q.multiSelect && (q.options || []).length ? q.options : null;
}

/**
 * 一件事：标题行（一句话和时间：「天天的「GPU 价格调研」在等你回答」；只有一个机器人时不写机器人名）、第二行（问题 / 命令 / 原因）、
 * 行内操作。onAct(action, body) 返回 Promise
 */
export function NeedItem({ item, multiBot, onAct, onOpenChat, onRelogin, onOpenBotSettings }) {
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const input = useRef(null);
  const opts = item.kind === "question" ? choices(item) : null;
  const can = (a) => (item.actions || []).includes(a);
  useEffect(() => {
    if (writing) requestAnimationFrame(() => input.current?.focus());
  }, [writing]);
  const act = async (action, body = {}, key = action) => {
    setBusy(key);
    let ok = false;
    try {
      await onAct(action, body);
      ok = true;
    } catch (e) {
      failed(e);
    }
    setBusy("");
    return ok;
  };
  const send = () => text.trim() && act("answer", { text: text.trim() }, "text");
  // 详情一下就能看到：任务的展开处理过程，规则的展开运行记录；网页对话里的去对话
  const expands = !!item.taskId || !!item.ruleId;
  const canOpen = expands || item.channel === "web";
  const head = () => (expands ? setOpen((v) => !v) : onOpenChat?.(item.botId));
  // 几个机器人时前面加上名字；那一句以数字、字母开头时中间空一格（「天天的 1 条结果…」）
  const who = multiBot ? t(/^[0-9A-Za-z]/.test(item.head) ? "needs.headSpaced" : "needs.head", { bot: html`<b>${item.botName}</b>`, what: item.head }) : item.head;
  const headIn = html`<span class="need-who">${who}</span>
    <span class="need-when num">${fmtAgo(item.since)}</span>
    ${expands && html`<${Icon} name="chevRight" size=${12} class="chev" />`}`;
  return html`<div class=${`need${open ? " open" : ""}`}>
    <span class=${`dot ${item.severity === "err" ? "err" : "warn"}`} aria-hidden="true"></span>
    ${canOpen
      ? html`<button type="button" class="need-head" aria-expanded=${expands ? open : undefined} title=${expands ? (open ? t("needs.collapse") : item.ruleId ? t("needs.viewRule") : t("needs.viewTask")) : t("needs.openChat")} onClick=${head}>${headIn}</button>`
      : html`<div class="need-head">${headIn}</div>`}
    ${item.line && html`<div class=${`need-line selectable${item.kind === "approval" ? " mono" : ""}`}>${item.line}</div>`}
    ${item.note && html`<div class="need-note">${item.note}</div>`}
    <div class="need-actions">
      ${opts && opts.map((o, i) => html`<${Button} loading=${busy === `o${i}`} disabled=${!!busy} onClick=${() => act("answer", { text: String(i + 1) }, `o${i}`)}>${o.label}<//>`)}
      ${item.kind === "question" && !writing && html`<button type="button" class="text" disabled=${!!busy} onClick=${() => setWriting(true)}>${t("needs.reply")}</button>`}
      ${item.kind === "approval" && html`<${Button} variant="primary" loading=${busy === "approve"} disabled=${!!busy} onClick=${() => act("approve")}>${t("needs.approveOnce")}<//>
        <${Button} loading=${busy === "deny"} disabled=${!!busy} onClick=${() => act("deny")}>${t("needs.deny")}<//>`}
      ${item.kind === "failed" && (can("continue")
        ? html`<${Button} variant="primary" loading=${busy === "continue"} disabled=${!!busy} onClick=${() => act("continue")}>${t("needs.continue")}<//>`
        : html`<${Button} loading=${busy === "retry"} disabled=${!!busy} onClick=${() => act("retry")}>${t("common.retry")}<//>`)}
      ${item.kind === "failed" && html`<button type="button" class="text danger" disabled=${!!busy} onClick=${() => act("stop")}>${t("needs.stop")}</button>`}
      ${item.kind === "rule" && (can("continue")
        ? html`<${Button} variant="primary" loading=${busy === "continue"} disabled=${!!busy} onClick=${() => act("continue")}>${t("needs.continue")}<//>`
        : html`<${Button} loading=${busy === "retry"} disabled=${!!busy} onClick=${() => act("retry")}>${t("common.retry")}<//>`)}
      ${item.kind === "budget" && html`<${Button} onClick=${() => onOpenBotSettings?.(item.botId, "budget")}>${t("needs.raiseBudget")}<//>`}
      ${item.kind === "delivery" && item.actions.includes("retry") && html`<${Button} loading=${busy === "retry"} disabled=${!!busy} onClick=${() => act("retry")}>${t("common.retry")}<//>`}
      ${item.kind === "delivery" && item.actions.includes("dismiss") && html`<button type="button" class="text" disabled=${!!busy} onClick=${() => act("dismiss")}>${t("needs.dismiss")}</button>`}
      ${item.kind === "login" && html`<${Button} onClick=${() => onRelogin?.(item.botId)}>${t("needs.relogin")}<//>`}
      ${item.kind === "suggest" && html`<${Button} loading=${busy === "act"} disabled=${!!busy} onClick=${async () => (await act("act")) && toast(t("rules.nowActs", { title: item.ruleTitle }))}>${t("needs.toAct")}<//>
        <button type="button" class="text" disabled=${!!busy} onClick=${() => act("dismiss")}>${t("needs.keepObserving")}</button>`}
    </div>
    ${writing && html`<div class="need-reply">
      <input ref=${input} class="field" placeholder=${t("needs.answerPlaceholder")} value=${text} disabled=${busy === "text"}
        onInput=${(e) => setText(e.target.value)} onKeyDown=${(e) => {
          if (e.key === "Enter" && !e.isComposing) send();
          if (e.key === "Escape") (e.stopPropagation(), setWriting(false));
        }} />
      <${Button} variant="primary" loading=${busy === "text"} disabled=${!text.trim()} onClick=${send}>${t("needs.send")}<//>
    </div>`}
    ${open && item.taskId && html`<div class="need-detail"><${TaskDetail} task=${{ id: item.taskId, title: item.subject, stage: { group: "needs" } }} question=${false} /></div>`}
    ${open && item.ruleId && html`<div class="need-detail"><${RuleOpen} id=${item.ruleId} /></div>`}
  </div>`;
}

/** 「需要你」里展开的规则：取到最新的规则再画详情（运行记录、模式、重试） */
function RuleOpen({ id }) {
  const [rule, setRule] = useState(null);
  const load = useCallback(() => api(`/rules/${encodeURIComponent(id)}`).then((d) => setRule(d.rule)).catch(() => setRule(false)), [id]);
  useEffect(() => void load(), [load]);
  if (rule === false) return html`<span class="hint">${t("rules.gone")}</span>`;
  return rule ? html`<${RuleDetail} rule=${rule} onChanged=${load} />` : html`<${Skeleton} w="60%" />`;
}

/** 呈批五要素决策卡：前因与来源 · 关联记忆与红线 · 幕僚建议 · 动作后果预览 · 先聊聊 */
function DecisionCard({ item, multiBot, onAct, onDiscuss, onOpenChat, onOpenHash, onRelogin, onOpenBotSettings }) {
  const [busy, setBusy] = useState("");
  const [hovered, setHovered] = useState("");
  const [openDetail, setOpenDetail] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customText, setCustomText] = useState(item.initialCustomText || "");
  const opts = item.options || [];
  const recId = item.recommendation?.recommendedActionId;
  const activePreview = (opts.find((o) => o.actionId === hovered) || opts.find((o) => o.actionId === recId) || opts[0])?.consequencePreview || "";
  const catKey = `needs.categories.${item.category || "approval"}`;
  const customActionId = item.category === "concierge" ? "edit" : item.category === "ag_pause" ? "opt_1" : "answer";

  const triggerOpt = async (opt) => {
    if (opt.opensSettingsTab === "connections") return onRelogin?.(item.botId);
    if (opt.opensSettingsTab === "budget") return onOpenBotSettings?.(item.botId, "budget");
    if (opt.requiresText && !customText.trim()) return setCustomOpen(true);
    setBusy(opt.actionId);
    try { await onAct(item.id, { actionId: opt.actionId, ...(customText.trim() ? { text: customText.trim() } : {}) }); }
    catch (e) { failed(e); }
    setBusy("");
  };
  const submitCustom = async () => {
    if (!customText.trim()) return;
    setBusy("custom");
    try {
      await onAct(item.id, { actionId: customActionId, text: customText.trim() });
      setCustomOpen(false);
    } catch (e) { failed(e); }
    setBusy("");
  };
  const discuss = async () => {
    setBusy("discuss");
    try { await onDiscuss(item); } catch (e) { failed(e); }
    setBusy("");
  };

  return html`<article class="sg-decision-card">
    <div class="sg-decision-head">
      <div class="sg-decision-title-row">
        <span class=${`dot ${item.severity === "err" ? "err" : item.severity === "info" ? "ok" : "warn"}`} aria-hidden="true"></span>
        <span class="badge">${t(catKey)}</span>
        ${multiBot && html`<span class="badge">${item.botName}</span>`}
        <strong class="sg-decision-title">${item.title}</strong>
      </div>
      <div class="sg-decision-meta">
        <span class="num">${fmtAgo(item.createdAt)}</span>
        ${item.whyAndOrigin?.originHash && onOpenHash && html`<button type="button" class="text" onClick=${() => onOpenHash(item.whyAndOrigin.originHash)}>${t("needs.openOrigin")}</button>`}
        ${item.linkedThreadId && html`<button type="button" class="text" onClick=${() => onOpenChat?.(item.botId, item.linkedThreadId)}>${t("needs.openThread")}</button>`}
        ${(item.taskId || item.ruleId) && html`<button type="button" class="text" onClick=${() => setOpenDetail((v) => !v)}>${t(openDetail ? "needs.collapse" : item.ruleId ? "needs.viewRule" : "needs.viewTask")}</button>`}
      </div>
    </div>
    <div class="sg-decision-block">
      <div class="sg-decision-k">${t("needs.whyLabel")} · ${item.whyAndOrigin?.triggerSource || ""}</div>
      ${item.summary && html`<div class="sg-decision-summary">${item.summary}</div>`}
      ${(item.whyAndOrigin?.stepsTaken || []).length > 0 && html`<ul class="sg-decision-steps">
        ${item.whyAndOrigin.stepsTaken.map((s, i) => html`<li key=${i}>${s}</li>`)}
      </ul>`}
      ${item.note && html`<div class="sg-card-hint">${item.note}</div>`}
    </div>
    ${((item.contextAndGuardrails?.guardrails || []).length > 0 || (item.contextAndGuardrails?.relatedFacts || []).length > 0) && html`<div class="sg-decision-block">
      <div class="sg-decision-k">${t("needs.contextLabel")}</div>
      <div class="sg-decision-pills">
        ${(item.contextAndGuardrails.guardrails || []).map((g, i) => html`<span class="badge warn" key=${`g${i}`}>${g}</span>`)}
      </div>
      ${(item.contextAndGuardrails.relatedFacts || []).map((f, i) => html`<div class="sg-decision-fact" key=${`f${i}`}>${f}</div>`)}
    </div>`}
    ${item.recommendation?.rationale && html`<div class="sg-decision-rec">
      <span class="badge ok">${t("needs.recommendBadge")}</span>
      <span>${item.recommendation.rationale}</span>
    </div>`}
    <div class="sg-decision-actions">
      ${opts.map((opt) => html`<${Button} key=${opt.actionId} variant=${opt.variant === "danger" ? "danger" : opt.recommended || opt.variant === "primary" ? "primary" : undefined}
        loading=${busy === opt.actionId} disabled=${!!busy}
        onMouseEnter=${() => setHovered(opt.actionId)} onMouseLeave=${() => setHovered("")}
        onClick=${() => triggerOpt(opt)}>${opt.label}${opt.reversibleWindowSec ? ` (${t("needs.reversibleHint", { sec: opt.reversibleWindowSec })})` : ""}<//>`)}
      ${item.allowCustomInput && html`<button type="button" class="btn sm" disabled=${!!busy} onClick=${() => setCustomOpen((v) => !v)}>${t("needs.customEditBtn")}</button>`}
      <button type="button" class="btn sm" disabled=${!!busy} onClick=${discuss}>${busy === "discuss" ? t("needs.discussingBtn") : t("needs.discussBtn")}</button>
    </div>
    ${activePreview && html`<div class="sg-decision-consequence"><span>${t("needs.nextActionLabel")}: </span><span>${activePreview}</span></div>`}
    ${customOpen && html`<div class="need-reply">
      <input class="field" placeholder=${item.customInputPlaceholder || t("needs.customPlaceholder")} value=${customText} disabled=${busy === "custom"}
        onInput=${(e) => setCustomText(e.target.value)} onKeyDown=${(e) => e.key === "Enter" && !e.isComposing && submitCustom()} />
      <${Button} variant="primary" loading=${busy === "custom"} disabled=${!customText.trim()} onClick=${submitCustom}>${t("needs.submitCustomBtn")}<//>
    </div>`}
    ${openDetail && item.taskId && html`<div class="need-detail"><${TaskDetail} task=${{ id: item.taskId, title: item.title, stage: { group: "needs" } }} question=${false} /></div>`}
    ${openDetail && item.ruleId && html`<div class="need-detail"><${RuleOpen} id=${item.ruleId} /></div>`}
  </article>`;
}


/** 已决事项执行回执：拍板后保留结果与状态追踪 */
function ReceiptRow({ receipt, onOpenChat, onOpenHash }) {
  const cls = receipt.status === "failed" ? "badge err" : receipt.status === "cooling" ? "badge warn" : "badge ok";
  const stKey = receipt.status === "failed" ? "needs.receiptFailed" : receipt.status === "cooling" ? "needs.receiptCooling" : "needs.receiptSucceeded";
  return html`<div class="sg-receipt-row">
    <div class="sg-receipt-main">
      <div class="sg-decision-title-row">
        <span class=${cls}>${t(stKey)}</span>
        <strong>${receipt.title}</strong>
        <span class="badge">${receipt.actionLabel}</span>
      </div>
      <div class="sg-card-hint">${receipt.resultSummary}${receipt.nextStateHint ? ` · ${receipt.nextStateHint}` : ""}</div>
    </div>
    <div class="sg-decision-meta">
      <span class="num">${fmtAgo(receipt.actedAt)}</span>
      ${receipt.linkedThreadId && html`<button type="button" class="text" onClick=${() => onOpenChat?.("default", receipt.linkedThreadId)}>${t("needs.openThread")}</button>`}
      ${receipt.targetHash && onOpenHash && html`<button type="button" class="text" onClick=${() => onOpenHash(receipt.targetHash)}>${t("needs.openOrigin")}</button>`}
    </div>
  </div>`;
}

/** 主区的「需要你」：统一参谋呈批台，收口全部待决策事项与执行回执 */
export function NeedsYouScreen({ multiBot, onChanged, onOpenChat, onOpenHash, onRelogin, onOpenBotSettings }) {
  const [items, setItems] = useState(null);
  const [receipts, setReceipts] = useState([]);
  const [showReceipts, setShowReceipts] = useState(true);
  const inFlightRef = useRef(false);
  const load = useCallback(() => {
    if (inFlightRef.current) return Promise.resolve();
    inFlightRef.current = true;
    return api("/steward/decisions")
      .then((d) => {
        setItems(d.items || []);
        setReceipts(d.receipts || []);
      })
      .catch(() => api("/attention").then((d) => setItems(d.items || [])).catch(() => setItems((v) => v || [])))
      .finally(() => { inFlightRef.current = false; });
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 4000);
    return () => clearInterval(timer);
  }, [load]);

  const onAct = async (id, body) => {
    const d = await api(`/steward/decisions/${encodeURIComponent(id)}/act`, { method: "POST", body });
    if (Array.isArray(d?.items)) setItems(d.items);
    if (Array.isArray(d?.receipts)) setReceipts(d.receipts);
    if (d?.receipt?.resultSummary) toast(d.receipt.resultSummary);
    onChanged?.();
  };

  const onDiscuss = async (item) => {
    const d = await api(`/steward/decisions/${encodeURIComponent(item.id)}/discuss`, {
      method: "POST",
      body: { botId: item.botId },
    });
    onChanged?.();
    if (d?.thread?.threadId) {
      onOpenChat?.(d.thread.botId || item.botId, d.thread.threadId);
    }
  };

  return html`<div class="settings needs view" data-screen="needs">
    <div class="set-head">
      <h1 class="set-title">${t("needs.title")}</h1>
      <p class="set-sub">${t("needs.subtitle")}</p>
    </div>
    <div class="set-body">
      ${!items && html`<div class="list needs-list"><div class="need"><${Skeleton} w="50%" /><${Skeleton} w="70%" /></div></div>`}
      ${items && !items.length && html`<p class="set-none">${t("needs.none")}</p>`}
      ${items && items.length > 0 && html`<div class="sg-decision-list">
        ${items.map((it) => it.whyAndOrigin
          ? html`<${DecisionCard} key=${it.id} item=${it} multiBot=${multiBot} onAct=${onAct} onDiscuss=${onDiscuss} onOpenChat=${onOpenChat} onOpenHash=${onOpenHash} onRelogin=${onRelogin} onOpenBotSettings=${onOpenBotSettings} />`
          : html`<${NeedItem} key=${it.id} item=${it} multiBot=${multiBot} onAct=${(action, body) => onAct(it.id, { actionId: action, ...(body || {}) })} onOpenChat=${onOpenChat} onRelogin=${onRelogin} onOpenBotSettings=${onOpenBotSettings} />`)}
      </div>`}
      ${receipts.length > 0 && html`<section class="sg-receipts-section">
        <button type="button" class="sg-receipts-toggle" aria-expanded=${showReceipts} onClick=${() => setShowReceipts((v) => !v)}>
          <span>${t("needs.receiptsTitle", { count: receipts.length })}</span>
          <${Icon} name=${showReceipts ? "chevDown" : "chevRight"} size="xs" />
        </button>
        ${showReceipts && html`<div class="sg-receipts-list">
          ${receipts.map((r) => html`<${ReceiptRow} key=${r.receiptId} receipt=${r} onOpenChat=${onOpenChat} onOpenHash=${onOpenHash} />`)}
        </div>`}
      </section>`}
    </div>
  </div>`;
}
