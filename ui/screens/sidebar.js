// 侧栏 280（参考 Grok Bot，宽度可以拖右边的分隔条调整）：顶部只有新建按钮，常驻搜索框，
// 机器人行（头像 + 名称 + 时间 + 一行预览；悬停出现"更多"，和右键是同一份菜单），左下角账户（点头像看余额，点齿轮打开设置）。
// 新建在主区的新建页（screens/new-bot.js）；新建页打开时列表顶部有一行占位的"新机器人"。
// 有事在等你时，机器人列表上方多一行「需要你 N」（没事时没有这一行）；机器人行的第二行换成最早那件事。
import { useEffect, useRef, useState } from "preact/hooks";
import { html, Icon, IconButton, Menu, Popover, Skeleton } from "../components/ui.js";
import { BotAvatar, useAvatarStudio } from "../components/avatar.js";
import { GuidePill } from "../components/guide.js";
import { api } from "../lib/api.js";
import { confirmSheet, failed, toast } from "../lib/store.js";
import { fmtAgo } from "../lib/format.js";
import { MF_TOPUP, usd } from "../lib/links.js";
import { t } from "../lib/i18n.js";
import {
  LEGACY_MULTI_BOT_EVENT,
  readLegacyMultiBotPref,
  shouldShowLegacyModelflareBilling,
  shouldShowLegacyMultiBotControls,
} from "../lib/one-jarvis-mode.js";
import { NeedsRow } from "./needs-you.js";

export { shouldShowLegacyModelflareBilling, shouldShowLegacyMultiBotControls };

/**
 * 左下角账户：头像字母 + 名称（登录后是 Modelflare 账户名），旁边是设置齿轮。
 * 余额不常驻：用户反馈一直看到它，会觉得一直在花钱。点头像才弹出来；余额低于提醒线时另有 LowBalance 提示。
 * 没有余额可看时（没登录、不是 Modelflare 托管），点头像和点齿轮一样打开设置。
 */
export function AccountButton({ username, account, settingsOn, onSettings, onModelflare }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const me = ((account && account.state === "signed_in" && account.name) || username || t("sidebar.localUser")).trim();
  const hasBilling = shouldShowLegacyModelflareBilling(account);
  const bal = hasBilling ? usd(account.balanceUsd) : "";
  return html`<button type="button" class=${`account${open ? " on" : ""}`} ref=${ref}
      aria-label=${bal ? t("sidebar.account") : t("sidebar.openSettings")} aria-haspopup=${bal ? "dialog" : undefined} aria-expanded=${bal ? open : undefined}
      onClick=${bal ? () => setOpen((v) => !v) : onSettings}>
      <span class="me" aria-hidden="true">${me.slice(0, 1).toUpperCase()}</span>
      <span class="who">${me}</span>
    </button>
    <${IconButton} icon="gear" iconSize="md" label=${t("sidebar.settingsTitle")} on=${settingsOn} onClick=${onSettings} />
    ${open && bal && html`<${Popover} anchor=${ref.current} prefer="up" width=${240} label=${t("sidebar.account")} onClose=${() => setOpen(false)}>
      <div class="account-pop">
        <div class="account-pop-name">${me}</div>
        <div class="account-pop-bal">
          <div><div class="account-pop-label">${t("sidebar.balance")}</div><div class=${`balance${account.lowBalance ? " low" : ""}`}>${bal}</div></div>
          <a class="btn sm" href=${MF_TOPUP} target="_blank" rel="noopener noreferrer">${t("sidebar.topUp")}</a>
        </div>
      </div>
      <div class="foot"><button type="button" onClick=${() => { setOpen(false); onModelflare(); }}>${t("sidebar.accountDetails")}</button></div>
    <//>`}`;
}

/** 余额低于提醒线时，侧栏底部常驻一条提示 */
function LowBalance({ account }) {
  if (!shouldShowLegacyModelflareBilling(account) || !account.lowBalance) return null;
  return html`<a class="low-balance" href=${MF_TOPUP} target="_blank" rel="noopener noreferrer" role="status">
    ${t("sidebar.lowBalance", { amount: usd(account.balanceUsd) })}
  </a>`;
}

export function Sidebar({ bots, botsError, reloadBots, selectedId, view, previews, pending, working, needs = { n: 0, bots: {} }, username, account, dialogs = [], activeThreadId = "console", busyConversations = [], onNewDialog, onSelectDialog, onRenameDialog, onDeleteDialog, drawerMode = false, drawerOpen = false, onCloseDrawer, onNew, onSelect, onNeeds, onSteward, onAtlas, onStudio, onDeleted, onOpenSettings, onBotSettings, onGuide }) {
  const studio = useAvatarStudio(false);
  const [q, setQ] = useState("");
  const [ctx, setCtx] = useState(null); // 行的操作菜单：右键 { bot, x, y }，或者"更多"按钮 { bot, el }
  const [renaming, setRenaming] = useState("");
  const [renameText, setRenameText] = useState("");
  const [renamingDlg, setRenamingDlg] = useState("");
  const [renameDlgText, setRenameDlgText] = useState("");
  const [specialistsOpen, setSpecialistsOpen] = useState(false);
  const [legacyMultiBot, setLegacyMultiBot] = useState(() => readLegacyMultiBotPref());
  const [companion, setCompanion] = useState({ supported: false, visible: false });
  const root = useRef(null);
  const searchRef = useRef(null);
  const renameRef = useRef(null);
  const renameDlgRef = useRef(null);
  useEffect(() => {
    if (renaming) requestAnimationFrame(() => (renameRef.current?.focus(), renameRef.current?.select()));
  }, [renaming]);
  useEffect(() => {
    if (renamingDlg) requestAnimationFrame(() => (renameDlgRef.current?.focus(), renameDlgRef.current?.select()));
  }, [renamingDlg]);
  useEffect(() => {
    const sync = () => setLegacyMultiBot(readLegacyMultiBotPref());
    window.addEventListener(LEGACY_MULTI_BOT_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(LEGACY_MULTI_BOT_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    api("/steward/companion").then((d) => d && setCompanion(d)).catch(() => {});
  }, []);
  const toggleCompanion = () =>
    api("/steward/companion", { method: "POST", body: {} }).then((d) => d && setCompanion(d)).catch(failed);

  const rename = async (bot) => {
    const n = renameText.trim();
    setRenaming("");
    if (!n || n === bot.name) return;
    try {
      await api(`/bots/${bot.id}`, { method: "PUT", body: { name: n } });
      reloadBots();
      toast(t("sidebar.renamed"));
    } catch (e) {
      failed(e);
    }
  };
  const del = async (bot) => {
    if (!(await confirmSheet({ title: t("sidebar.delete.title", { name: bot.name }), body: t("sidebar.delete.body"), confirmLabel: t("sidebar.delete.confirm"), danger: true }))) return;
    try {
      await api(`/bots/${bot.id}`, { method: "DELETE" });
      onDeleted(bot.id);
    } catch (e) {
      failed(e);
    }
  };

  const needle = q.trim().toLowerCase();
  const list = (bots || []).filter((b) => !needle || b.name.toLowerCase().includes(needle) || (previews[b.id]?.text || "").toLowerCase().includes(needle));
  const primary = (bots || []).find((b) => b.id === "default") || (bots || [])[0];
  const primaryNeeds = primary ? (needs.bots[primary.id]?.n || pending[primary.id] || 0) : 0;
  const primaryWorking = !!(primary && working[primary.id]);
  const showLegacyMultiBot = shouldShowLegacyMultiBotControls({
    botCount: (bots || []).length,
    legacyMultiBotEnabled: legacyMultiBot,
    view,
    searchQuery: q,
  });
  const showBotSection = showLegacyMultiBot || !!botsError || !bots || bots.length === 0;
  const showSpecialists = showBotSection && (specialistsOpen || !!needle || (bots && bots.length > 1) || view === "new" || view === "bot-settings" || !bots || !bots.length || !!botsError);

  return html`<aside id="sugent-side-drawer" class="side" ref=${root} role=${drawerMode ? "dialog" : undefined} aria-modal=${drawerMode && drawerOpen ? "true" : undefined} aria-label=${t("sidebar.bots")}>
    <div class="side-top">
      <span class="side-brand"><img src="/amb/static/assets/favicon-64.png" alt="" /><span>${t("steward.nav.brand")}</span></span>
      ${(showLegacyMultiBot || (bots && bots.length === 0)) && html`<${IconButton} icon="plus" iconSize="md" label=${t("sidebar.newShortcut")} on=${view === "new"} onClick=${onNew} />`}
      ${onCloseDrawer && html`<${IconButton} class="side-close-btn" icon="close" iconSize="md" label=${t("app.closeNav")} onClick=${onCloseDrawer} />`}
    </div>
    ${primary && html`<div class="side-hero">
      <${BotAvatar} bot=${primary} useActivePack=${primary.id === "default" || (bots && bots.length === 1)} size=${40} state=${primaryNeeds > 0 ? "waiting" : primaryWorking ? "working" : "idle"} />
      <div class="side-hero-info">
        <div class="side-hero-name">${studio?.activePack?.name || primary.name}</div>
        <div class="side-hero-sub">${t("steward.nav.primaryBadge")}</div>
      </div>
      ${companion.supported && html`<${IconButton} icon="spark" iconSize="sm" on=${companion.visible}
        label=${t(companion.visible ? "steward.nav.companionOn" : "steward.nav.companionOff")} onClick=${toggleCompanion} />`}
    </div>`}
    <div class="side-list">
      <div class="side-nav-group">
        <div class="sg-nav-chat-head">
          <button type="button" class=${`nav-item sg-nav-chat-btn${view === "chat" && activeThreadId === "console" ? " sel" : ""}`} onClick=${() => onSelect(primary?.id, "console")}>
            <${Icon} name="chat" size="md" /><span>${t("steward.nav.chat")}</span>
          </button>
          ${onNewDialog && html`<${IconButton} icon="plus" iconSize="sm" label=${t("sidebar.newDialog")} onClick=${onNewDialog} />`}
        </div>
        ${(dialogs.length > 0 ? dialogs : [{ threadId: "console", conversationId: `${primary?.id || "default"}:web:console`, title: t("sidebar.mainDialog"), isPrimary: true }]).map((d) => {
          const selDlg = view === "chat" && d.threadId === activeThreadId;
          const isBusy = Boolean(d.working || busyConversations.includes(d.conversationId));
          const titleLabel = d.isPrimary ? t("sidebar.mainDialog") : (d.title || t("sidebar.dialogUntitled"));
          if (renamingDlg === d.threadId) {
            return html`<div class="sg-dialog-row sel" key=${d.threadId}>
              <input ref=${renameDlgRef} class="field" value=${renameDlgText} aria-label=${t("sidebar.renameDialog")}
                onInput=${(e) => setRenameDlgText(e.target.value)}
                onBlur=${() => { const n = renameDlgText.trim(); setRenamingDlg(""); if (n && n !== titleLabel) onRenameDialog?.(d.threadId, n); }}
                onKeyDown=${(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.stopPropagation(); setRenamingDlg(""); } }} />
            </div>`;
          }
          return html`<div class=${`sg-dialog-row${selDlg ? " sel" : ""}`} key=${d.threadId}>
            <button type="button" class="sg-dialog-btn" onClick=${() => (onSelectDialog ? onSelectDialog(d.threadId) : onSelect(primary?.id, d.threadId))}>
              <span class=${`dot ${isBusy ? "ok" : d.linkedDecisionId || d.pendingCount > 0 ? "warn" : "muted"}`} aria-hidden="true"></span>
              <span class="sg-dialog-title">${titleLabel}</span>
              ${d.linkedDecisionId && html`<span class="sg-dialog-tag">${t("sidebar.dialogLinkedDecision")}</span>`}
            </button>
            ${!d.isPrimary && html`<div class="sg-dialog-actions">
              <button type="button" class="icon-btn sm" title=${t("sidebar.renameDialog")} aria-label=${t("sidebar.renameDialog")}
                onClick=${(e) => { e.stopPropagation(); setRenameDlgText(titleLabel); setRenamingDlg(d.threadId); }}><${Icon} name="compose" size="xs" /></button>
              <button type="button" class="icon-btn sm" title=${t("sidebar.deleteDialog")} aria-label=${t("sidebar.deleteDialog")}
                onClick=${async (e) => {
                  e.stopPropagation();
                  if (await confirmSheet({ title: t("sidebar.deleteDialogTitle", { title: titleLabel }), body: t("sidebar.deleteDialogBody"), confirmLabel: t("common.delete"), danger: true })) {
                    onDeleteDialog?.(d.threadId);
                  }
                }}><${Icon} name="close" size="xs" /></button>
            </div>`}
          </div>`;
        })}
        <button type="button" class=${`nav-item${view === "steward" ? " sel" : ""}`} onClick=${onSteward}>
          <${Icon} name="pulse" size="md" /><span>${t("steward.nav.hub")}</span>
        </button>
        <button type="button" class=${`nav-item${view === "atlas" ? " sel" : ""}`} onClick=${onAtlas}>
          <${Icon} name="globe" size="md" /><span>${t("steward.nav.atlas")}</span>
        </button>
        <button type="button" class=${`nav-item${view === "studio" ? " sel" : ""}`} onClick=${onStudio}>
          <${Icon} name="palette" size="md" /><span>${t("steward.nav.studio")}</span>
        </button>
        <${NeedsRow} count=${needs.n} on=${view === "needs"} onClick=${onNeeds} />
      </div>
      ${showBotSection && html`<label class="side-search">
        <${Icon} name="search" size="sm" />
        <input ref=${searchRef} type="search" placeholder=${t("common.search")} aria-label=${t("sidebar.search")} value=${q} onInput=${(e) => setQ(e.target.value)}
          onKeyDown=${(e) => e.key === "Escape" && q && (e.stopPropagation(), setQ(""))} />
      </label>
      <button type="button" class="side-specialists-toggle" aria-expanded=${showSpecialists} onClick=${() => setSpecialistsOpen((v) => !v)}>
        <span>${t("steward.nav.specialists", { count: list.length })}</span>
        <${Icon} name=${showSpecialists ? "chevDown" : "chevRight"} size="xs" />
      </button>`}
      ${showSpecialists && html`<nav aria-label=${t("sidebar.list")}>
      ${view === "new" && html`<div class="thread sel" aria-current="page"><${BotAvatar} neutral size=${38} />
        <span class="body"><span class="line"><span class="title">${t("sidebar.newBot")}</span></span><span class="line"><span class="snip">${t("sidebar.creating")}</span></span></span></div>`}
      ${botsError && html`<div class="side-empty"><span>${t("sidebar.loadFailed")}</span><button type="button" class="btn" onClick=${reloadBots}>${t("common.retry")}</button></div>`}
      ${!bots && !botsError && [0, 1, 2].map((k) => html`<div class="thread" key=${k}><${Skeleton} w="38px" circle /><span class="thread-skel"><${Skeleton} w="50%" /><${Skeleton} w="75%" /></span></div>`)}
      ${bots && !bots.length && view !== "new" && html`<div class="side-empty"><span>${t("sidebar.empty")}</span><button type="button" class="btn primary" onClick=${onNew}>${t("sidebar.create")}</button></div>`}
      ${bots && needle && !list.length && html`<p class="hint">${t("sidebar.noMatch")}</p>`}
      ${list.map((b) => {
        const sel = (view === "chat" || view === "bot-settings") && b.id === selectedId;
        // 等你的：「需要你」里这个机器人的件数和最早那件（没有时退回待审批数）
        const nd = needs.bots[b.id];
        const n = nd?.n || pending[b.id] || 0;
        if (renaming === b.id)
          return html`<div class="thread sel" key=${b.id}><${BotAvatar} bot=${b} size=${38} />
            <input class="field" value=${renameText} aria-label=${t("sidebar.newName")} ref=${renameRef}
              onInput=${(e) => setRenameText(e.target.value)} onBlur=${() => rename(b)}
              onKeyDown=${(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.stopPropagation(); setRenaming(""); } }} /></div>`;
        const pv = previews[b.id];
        const menuOpen = !!(ctx && ctx.el && ctx.bot.id === b.id);
        return html`<div class="thread-item" key=${b.id}>
          <button type="button" class=${`thread bot-hover${sel ? " sel" : ""}`} aria-current=${sel ? "page" : undefined}
            onClick=${() => onSelect(b.id)} onContextMenu=${(e) => { e.preventDefault(); setCtx({ bot: b, x: e.clientX, y: e.clientY }); }}>
            <span class="avatar-wrap"><${BotAvatar} bot=${b} useActivePack=${b.id === "default" || (primary && b.id === primary.id)} size=${38} state=${n > 0 ? "waiting" : working[b.id] ? "working" : "idle"} />${working[b.id] && html`<span class="working-dot" title=${t("sidebar.working")}></span>`}</span>
            <span class="body">
              <span class="line"><span class="title">${b.name}</span>${pv?.at && html`<span class="when num">${fmtAgo(pv.at)}</span>`}</span>
              <span class="line"><span class="snip">${nd?.line || (working[b.id] ? t("sidebar.workingNow") : pv?.text || t("sidebar.noChats"))}</span>${n > 0 && html`<span class="badge count" title=${t("sidebar.needs", { count: n })}>${n}</span>`}</span>
            </span>
          </button>
          <${IconButton} icon="more" class="thread-more" label=${t("sidebar.moreFor", { name: b.name })} aria-haspopup="menu" aria-expanded=${menuOpen}
            onClick=${(e) => { const el = e.currentTarget; setCtx((c) => (c && c.el && c.bot.id === b.id ? null : { bot: b, el })); }} />
        </div>`;
      })}
      </nav>`}
    </div>
    <${LowBalance} account=${account} />
    ${bots && bots.length > 0 && html`<${GuidePill} onGo=${onGuide} />`}
    <div class="side-foot"><${AccountButton} username=${username} account=${account} onSettings=${() => onOpenSettings()} onModelflare=${() => onOpenSettings("modelflare")} /></div>
    ${ctx && html`<${Menu} anchor=${ctx.el || { left: ctx.x, right: ctx.x, top: ctx.y, bottom: ctx.y, width: 0 }} align=${ctx.el ? "right" : undefined}
      width=${200} label=${t("sidebar.actionsFor", { name: ctx.bot.name })} onClose=${() => setCtx(null)}
      items=${[
        ...(onBotSettings ? [{ label: t("sidebar.menu.settings"), onSelect: () => onBotSettings(ctx.bot.id) }, { sep: true }] : []),
        { label: t("common.rename"), onSelect: () => { setRenameText(ctx.bot.name); setRenaming(ctx.bot.id); } },
        { label: t("sidebar.menu.copyId"), onSelect: () => navigator.clipboard?.writeText(ctx.bot.id).then(() => toast(t("common.copied"))).catch(failed) },
        { sep: true },
        { label: t("sidebar.menu.delete"), danger: true, onSelect: () => del(ctx.bot) },
      ]} />`}
  </aside>`;
}
