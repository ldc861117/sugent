import { useEffect, useRef, useState } from "preact/hooks";
import { html, Notice, Switch } from "./ui.js";
import { api } from "../lib/api.js";
import { failed, toast } from "../lib/store.js";
import { t } from "../lib/i18n.js";

export const STEWARD_DECISION_ENDPOINTS = Object.freeze({
  groupScribeDecide: "/steward/group-scribe/decide",
  skillDecide: "/steward/skill-candidates/decide",
  vibeDecide: "/steward/vibe/decide",
  mindReconcile: "/steward/mind-journal/reconcile",
  dropzone: "/steward/dropzone",
});

const REDLINE_ITEMS = [
  ["R1_ENVELOPE_0O400", "redlineR1"],
  ["R2_MEMBRANE_CANARY_AND_ACL", "redlineR2"],
  ["R3_GROUP_SILENCE_AND_ANTI_PINGPONG", "redlineR3"],
  ["R4_SECRET_AND_BUDGET_BREAKER", "redlineR4"],
];

const DIR_KEYS = { i_owe: "dirIOwe", waiting_for: "dirWaiting", expiring: "dirExpiring" };
const TIER_KEYS = ["tierPrivate", "tierSummary", "tierCollab"];
const TRUST_TIER_KEYS = {
  L0_record_only: "trustL0",
  L1_whisper_prompt: "trustL1",
  L2_suspend_approval: "trustL2",
  L3_shadow_autonomous: "trustL3",
};
const GUARD_KIND_KEYS = {
  hard_redline: "guardKindRedline",
  tombstone: "guardKindTombstone",
  soft_taste: "guardKindTaste",
};
const P10_GOAL_STATE_KEYS = {
  PENDING: "p10StatePending",
  ACTIVE: "p10StateActive",
  PREEMPTED: "p10StatePreempted",
  CONVERGED: "p10StateConverged",
  BUDGET_EXCEEDED: "p10StateBudgetExceeded",
  FAILED: "p10StateFailed",
};
const shortProj = (k) => String(k || "").replace(/^repo:[^/]+\//, "").replace(/^local:[^:]+:/, "");

function isGoalStalled(g) {
  const ms = Date.parse(g.lastProgressAt || "");
  return Number.isFinite(ms) && (Date.now() - ms) > (g.stallThresholdDays || 7) * 86_400_000;
}

function HubCard({ title, hint, children }) {
  return html`<div class="sg-card">
    <div class="sg-card-head">
      <span class="sg-card-title">${title}</span>
      ${hint && html`<span class="sg-card-hint">${hint}</span>`}
    </div>
    ${children}
  </div>`;
}

export function CoolingUndoBanner({ onChanged }) {
  const [dispatches, setDispatches] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await api("/steward/workbench?domain=owner_private").catch(() => null);
    if (res?.concierge?.pendingDispatches) setDispatches(res.concierge.pendingDispatches);
  };

  useEffect(() => {
    void load();
    const timer = setInterval(load, dispatches.length > 0 ? 1000 : 3500);
    return () => clearInterval(timer);
  }, [dispatches.length]);

  if (!dispatches.length) return null;
  const d = dispatches[0];
  const undo = async () => {
    setBusy(true);
    try {
      await api("/concierge/command", { method: "POST", body: { commandText: `/undo ${d.dispatchId}`, channel: d.channel } });
      toast(t("steward.hub.undoToast"));
      await load();
      onChanged?.();
    } catch (e) { failed(e); } finally { setBusy(false); }
  };

  return html`<div class="sg-cooling-banner" role="status">
    <span class="sg-cooling-label">${t("steward.hub.coolingLead", { sec: Math.ceil((d.remainingMs || 0) / 1000), peer: d.peerDisplayName })}</span>
    <button type="button" class="btn sm danger" disabled=${busy} onClick=${undo}>${t("steward.hub.undoNow")}</button>
  </div>`;
}

const MIND_STATUS_KEYS = {
  sandbox: "sandbox",
  crystallized: "crystallized",
  falsified: "falsified",
  superseded: "superseded",
};

export function MindJournalDialog({ open, onClose }) {
  const ref = useRef(null);
  const [journal, setJournal] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadJournal = async () => {
    const res = await api("/steward/mind-journal").catch(() => null);
    if (res) setJournal(res);
  };

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal?.();
      void loadJournal();
    } else if (!open && dlg.open) {
      dlg.close?.();
    }
  }, [open]);

  const onDialogClose = (e) => {
    e.currentTarget.returnValue = "";
    onClose?.();
  };

  const onBackdropClick = (e) => {
    const dlg = ref.current;
    if (!dlg || "closedBy" in HTMLDialogElement.prototype) return;
    if (e.target !== dlg || (e.clientX === 0 && e.clientY === 0)) return;
    const rect = dlg.getBoundingClientRect();
    const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    if (!inside) dlg.close?.();
  };

  const reconcile = async (item, outcome) => {
    setBusy(true);
    try {
      await api("/steward/mind-journal/reconcile", {
        method: "POST",
        body: { nodeId: item.nodeId || item.id, id: item.id || item.nodeId, outcome },
      });
      toast(t("steward.mind.reconciledToast"));
      await loadJournal();
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };

  const entries = journal?.entries || journal?.items || [];
  const counts = {
    sandbox: entries.filter((x) => (x.status || "sandbox") === "sandbox").length,
    crystallized: entries.filter((x) => x.status === "crystallized").length,
    falsified: entries.filter((x) => x.status === "falsified").length,
  };

  return html`<dialog ref=${ref} class="sg-mind-dialog" closedby="any" aria-labelledby="sg-mind-dialog-title" onClose=${onDialogClose} onClick=${onBackdropClick}>
    <div class="sg-mind-head">
      <div>
        <h1 id="sg-mind-dialog-title" class="sg-mind-title">${t("steward.mind.title")}</h1>
        <p class="sg-card-hint">${t("steward.mind.subtitle")}</p>
      </div>
      <button type="button" class="btn sm" onClick=${() => ref.current?.close?.()}>${t("steward.mind.closeBtn")}</button>
    </div>
    <div class="sg-mind-meta">
      <span class="sg-badge-pill">${journal?.charterVersion ? `${t("steward.mind.charterLabel")} (${journal.charterVersion})` : t("steward.mind.charterLabel")}</span>
      <span class="sg-card-hint">${t("steward.mind.statsLine", counts)}</span>
    </div>
    <div class="sg-mind-body">
      ${entries.length === 0 && html`<div class="sg-card-hint">${t("steward.mind.emptyHint")}</div>`}
      ${entries.map((item) => {
        const st = MIND_STATUS_KEYS[item.status] || "sandbox";
        const badgeCls = st === "crystallized" ? "badge ok" : st === "falsified" ? "badge err" : st === "sandbox" ? "badge warn" : "badge off";
        return html`<div key=${item.id || item.nodeId} class="sg-item-block">
          <div class="sg-card-head">
            <strong>${item.title || item.name || item.topic || item.id}</strong>
            <span class=${badgeCls}>${t(`steward.mind.statusLabels.${st}`)}</span>
          </div>
          <div class="sg-draft-box">${item.hypothesis || item.summary || item.statement || ""}</div>
          ${item.evidence && html`<div class="sg-card-hint">${item.evidence}</div>`}
          ${st === "sandbox" && html`<div class="sg-actions">
            <button type="button" class="btn sm primary" disabled=${busy} onClick=${() => reconcile(item, "confirmed")}>${t("steward.mind.btnConfirm")}</button>
            <button type="button" class="btn sm danger" disabled=${busy} onClick=${() => reconcile(item, "falsified")}>${t("steward.mind.btnFalsify")}</button>
          </div>`}
        </div>`;
      })}
    </div>
  </dialog>`;
}

export function DuoCapsuleDialog({ open, duoSummary, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal?.();
    else if (!open && dlg.open) dlg.close?.();
  }, [open]);
  const crystals = (duoSummary?.recentCrystals || duoSummary?.crystalsList || []).slice(0, 4);
  const commits = (duoSummary?.activeCommitments || []).slice(0, 4);
  const load = duoSummary?.weatherCapsule?.cognitiveLoad || duoSummary?.cognitiveLoad || "";
  return html`<dialog ref=${ref} class="sg-mind-dialog" closedby="any" aria-labelledby="sg-duo-dialog-title"
    onClose=${(e) => { e.currentTarget.returnValue = ""; onClose?.(); }}>
    <div class="sg-mind-head">
      <div>
        <h1 id="sg-duo-dialog-title" class="sg-mind-title">${t("steward.hub.duoDialogTitle")}</h1>
        <p class="sg-card-hint">${load ? t("steward.hub.duoWeatherLabel", { load }) : t("steward.hub.duoTitle")}</p>
      </div>
      <button type="button" class="btn sm" onClick=${() => ref.current?.close?.()}>${t("steward.mind.closeBtn")}</button>
    </div>
    <div class="sg-mind-body">
      ${crystals.length === 0 && commits.length === 0 && html`<div class="sg-card-hint">${t("steward.hub.duoEmpty")}</div>`}
      ${crystals.map((c) => html`<div key=${c.id || c.title} class="sg-row">
        <div><strong>${c.title || c.topicKey}</strong><div class="sg-card-hint">${c.summary || c.gentleAction || ""}</div></div>
        <span class="badge ok">${c.status || "crystallized"}</span>
      </div>`)}
      ${commits.map((m) => html`<div key=${m.id || m.title} class="sg-row">
        <div><strong>${m.title}</strong><div class="sg-card-hint">${m.detail || ""}</div></div>
        <span class="badge">${m.status || "active"}</span>
      </div>`)}
    </div>
  </dialog>`;
}

export function FolderPreviewDialog({ preview, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (preview && !dlg.open) dlg.showModal?.();
    else if (!preview && dlg.open) dlg.close?.();
  }, [preview]);
  return html`<dialog ref=${ref} class="sg-mind-dialog" closedby="any" aria-labelledby="sg-folder-preview-title"
    onClose=${(e) => { e.currentTarget.returnValue = ""; onClose?.(); }}>
    <div class="sg-mind-head">
      <div>
        <h1 id="sg-folder-preview-title" class="sg-mind-title">${preview?.relativePath || t("steward.hub.foldersPreviewTitle")}</h1>
        <p class="sg-card-hint">${preview?.folderLabel || ""}</p>
      </div>
      <button type="button" class="btn sm" onClick=${() => ref.current?.close?.()}>${t("steward.mind.closeBtn")}</button>
    </div>
    <div class="sg-mind-body">
      ${preview?.error ? html`<div class="sg-card-hint">${preview.error}</div>` : html`<pre class="sg-preview-pre">${preview?.content || ""}</pre>`}
    </div>
  </dialog>`;
}

export function EnvoyReloginDialog({ modal, onClose, onCopyCmd }) {
  const ref = useRef(null);
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (modal && !dlg.open) dlg.showModal?.();
    else if (!modal && dlg.open) dlg.close?.();
  }, [modal]);
  return html`<dialog ref=${ref} class="sg-mind-dialog" closedby="any" aria-labelledby="sg-envoy-qr-title"
    onClose=${(e) => { e.currentTarget.returnValue = ""; onClose?.(); }}>
    <div class="sg-mind-head">
      <div>
        <h1 id="sg-envoy-qr-title" class="sg-mind-title">${t("steward.hub.envoyQrDialogTitle")}</h1>
        <p class="sg-card-hint">${t("steward.hub.envoyQrDialogHint")}</p>
      </div>
      <button type="button" class="btn sm" onClick=${() => ref.current?.close?.()}>${t("steward.mind.closeBtn")}</button>
    </div>
    <div class="sg-mind-body">
      ${modal?.qrImageBase64
        ? html`<div style="display:flex;justify-content:center;padding:var(--space-2) 0;"><img src=${`data:image/png;base64,${modal.qrImageBase64}`} alt="WeChat Envoy Login QR" style="max-width:240px;border-radius:var(--r-lg);" /></div>`
        : modal?.qrAscii
          ? html`<pre class="sg-preview-pre">${modal.qrAscii}</pre>`
          : modal?.qrUrl
            ? html`<div class="sg-draft-box">${modal.qrUrl}</div>`
            : html`<div class="sg-card-hint">${modal?.error || t("steward.hub.envoyQrUnavailable")}</div>`}
      ${modal?.recoveryCommand && html`<div class="sg-item-block">
        <div class="sg-card-head">
          <strong>${t("steward.hub.envoyCliFallbackLabel")}</strong>
          <button type="button" class="btn sm" onClick=${() => onCopyCmd?.(modal.recoveryCommand)}>${t("steward.hub.envoyCopyCmdBtn")}</button>
        </div>
        <pre class="sg-preview-pre">${modal.recoveryCommand}</pre>
      </div>`}
    </div>
  </dialog>`;
}

export function StewardHubScreen({ onOpenNeeds, pendingCount = 0 } = {}) {
  const [wb, setWb] = useState(null);
  const [board, setBoard] = useState(null);
  const [busy, setBusy] = useState(false);
  const [guardKind, setGuardKind] = useState("hard_redline");
  const [guardText, setGuardText] = useState("");
  const [mindOpen, setMindOpen] = useState(false);
  const [duoOpen, setDuoOpen] = useState(false);
  const [folderPreview, setFolderPreview] = useState(null);
  const [envoyQrModal, setEnvoyQrModal] = useState(null);
  const [dissentDismissed, setDissentDismissed] = useState(false);

  const refresh = async () => {
    const rb = await api("/steward/runtime-board?domain=owner_private").catch(() => null);
    if (rb?.workbench) {
      setBoard(rb);
      setWb(rb.workbench);
      return;
    }
    const res = await api("/steward/workbench?domain=owner_private").catch(() => null);
    if (res) setWb(res);
  };

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, 2500);
    return () => clearInterval(timer);
  }, []);

  const runAction = async (endpoint, body, msg) => {
    setBusy(true);
    try {
      const res = await api(endpoint, { method: "POST", body });
      if (res?.workbench?.ledger) setWb(res.workbench);
      else await refresh();
      if (res?.ok === false) failed(res.error || res.errorCode || t("common.error"));
      else if (msg) toast(msg);
    } catch (e) { failed(e); } finally { setBusy(false); }
  };

  const openPreview = async (folder, relativePath) => {
    setBusy(true);
    try {
      const res = await api("/steward/connected-folders/preview", { method: "POST", body: { folderId: folder.folderId, relativePath } });
      setFolderPreview({
        folderLabel: folder.displayName || folder.relativeName || folder.folderId,
        relativePath,
        content: res?.content || "",
        error: res?.ok === false ? (res.message || res.error || res.errorCode || t("common.error")) : "",
      });
    } catch (e) { failed(e); } finally { setBusy(false); }
  };

  const setRoutingPolicy = async (patch, msg) => {
    setBusy(true);
    try {
      await api("/steward/routing/policy", { method: "PUT", body: patch });
      await refresh();
      if (msg) toast(msg);
    } catch (e) { failed(e); } finally { setBusy(false); }
  };

  const undoFolder = async (snapshotId) => {
    await runAction("/steward/connected-folders/undo", { snapshotId }, t("steward.hub.foldersUndoToast"));
  };

  const addGuardrail = async () => {
    const statement = guardText.trim();
    if (!statement || busy) return;
    await runAction(
      "/steward/guardrails",
      { partition: "personal_life", kind: guardKind, statement, callerDomain: "owner_private" },
      t("steward.hub.guardAddedToast"),
    );
    setGuardText("");
  };

  const dispatches = wb?.concierge?.pendingDispatches || [];
  const cards = wb?.concierge?.cards || [];
  const openCommits = (wb?.ledger?.commitments || []).filter((c) => c.status !== "closed" && c.status !== "superseded");
  const activeGoals = (wb?.ledger?.goals || []).filter((g) => g.status === "active");
  const relationships = wb?.ledger?.relationships || [];
  const guardrails = wb?.ledger?.guardrails || [];
  const groupDigests = wb?.groupDigests || [];
  const projects = (wb?.antigravity?.projects || []).slice(0, 8);
  const skillCandidates = wb?.skillCandidates || [];
  const consolidatedCount = Math.max(
    Number(pendingCount) || 0,
    dispatches.length + cards.length + groupDigests.length + skillCandidates.length,
  );
  const rt = wb?.routing;
  const rtDecs = (rt?.recentDecisions || []).slice(0, 4);
  const rtBoard = Object.entries(rt?.leaderboard || {}).filter(([, rows]) => Array.isArray(rows) && rows.length > 0).slice(0, 3);
  const lv = board?.liveness;
  const envoyHealth = lv?.wechatEnvoy?.health;
  const envoyDisconnected = Boolean(
    lv?.wechatEnvoy?.configured && (envoyHealth?.state === "auth_required" || envoyHealth?.state === "unreachable"),
  );
  const copyRecoveryCmd = async (cmd) => {
    if (!cmd) return;
    try {
      await navigator.clipboard?.writeText(cmd);
      toast(t("steward.hub.envoyCopyCmdToast"));
    } catch {
      toast(cmd);
    }
  };
  const triggerEnvoyRelogin = async (mode) => {
    setBusy(true);
    try {
      const res = await api("/steward/wechat-envoy/relogin", { method: "POST", body: { mode } });
      if (res?.reconnected) {
        setEnvoyQrModal(null);
        await refresh();
        toast(t("steward.hub.envoyReconnectedToast"));
      } else if (mode === "qr") {
        setEnvoyQrModal({
          ...(res?.qrImageBase64 ? { qrImageBase64: res.qrImageBase64 } : {}),
          ...(res?.qrAscii ? { qrAscii: res.qrAscii } : {}),
          ...(res?.qrUrl ? { qrUrl: res.qrUrl } : {}),
          ...(res?.error ? { error: res.error } : {}),
          recoveryCommand: res?.health?.recoveryCommand || envoyHealth?.recoveryCommand || "",
        });
      } else {
        failed(res?.error || t("steward.hub.envoySavedReconnectPending"));
        await refresh();
      }
    } catch (e) { failed(e); } finally { setBusy(false); }
  };
  const la = board?.liveActions;
  const cf = board?.connectedFolders;
  const rl = board?.safety?.redlines;
  const dg = board?.dogfood;
  const edgeNodes = lv?.edgeNodes || [];
  const macNode = edgeNodes.find((n) => n.nodeId === "local-mac") || edgeNodes[0];
  const duoLoad = wb?.duoSummary?.weatherCapsule?.cognitiveLoad || wb?.duoSummary?.cognitiveLoad || "";
  const sendAutonomyDirective = (directiveText) =>
    runAction("/steward/converse", { text: directiveText, history: [], channel: "web_ui", callerDomain: "owner_private" }, t("steward.hub.autonomyActedToast"));

  return html`<section class="sg-page" data-screen="steward-hub">
    <div class="sg-page-inner">
      <header class="sg-head">
        <div>
          <h1 class="sg-title">${t("steward.hub.title")}</h1>
          <p class="sg-sub">${t("steward.hub.subtitle")}</p>
        </div>
        <div class="sg-head-actions">
          <button type="button" class="btn sm sg-duo-capsule" onClick=${() => setDuoOpen(true)}>
            ${duoLoad ? t("steward.hub.duoCapsuleBtn", { load: duoLoad }) : t("steward.hub.duoCapsuleIdle")}
          </button>
          <button type="button" class="btn sm" onClick=${() => window.__openSugentConciergeDrawer?.()}>${t("steward.hub.converseWhisper")}</button>
          <button type="button" class="btn sm" onClick=${() => { location.hash = "/atlas"; }}>${t("steward.hub.openAtlasBtn")}</button>
          <button type="button" class="btn sm" onClick=${() => setMindOpen(true)}>${t("steward.mind.openBtn")}</button>
          <label class="sg-quiet-label">
            <span>${t("steward.hub.quietHours")}</span>
            <${Switch} label=${t("steward.hub.quietHours")} value=${!!wb?.quietHoursActive}
              onChange=${(v) => runAction("/steward/preferences", { quietHoursActive: v }, t(v ? "steward.hub.quietOn" : "steward.hub.quietOff"))} />
          </label>
        </div>
      </header>

      <div class="sg-vital-strip">
        ${lv?.nodeId && html`<span class="sg-vital-pill">${t("steward.hub.cockpitNodeOnline", { nodeId: lv.nodeId })}</span>`}
        <span class="sg-vital-pill">${macNode ? (macNode.online ? (macNode.ownerAwayFromDesk ? t("steward.hub.cockpitMacAway") : t("steward.hub.cockpitMacOnline")) : t("steward.hub.cockpitMacOffline")) : t("steward.hub.cockpitMacOffline")}</span>
        <span class=${`badge ${rl?.status === "RED_VETO" ? "err" : "ok"}`}>${rl?.status === "RED_VETO" ? t("steward.hub.cockpitRedlineVeto") : t("steward.hub.cockpitRedlineGreen")}</span>
        <${CoolingUndoBanner} onChanged=${refresh} />
      </div>

      ${wb?.loyalDissent && !dissentDismissed && html`<${Notice} tone="amber"
        action=${html`<button type="button" class="btn sm" onClick=${() => setDissentDismissed(true)}>${t("steward.mind.dissentDismissLabel")}</button>`}>
        ${typeof wb.loyalDissent === "string" ? wb.loyalDissent : (wb.loyalDissent.message || wb.loyalDissent.summary || wb.loyalDissent.reason || "")}
      </${Notice}>`}

      ${consolidatedCount > 0 && html`<${Notice} tone="amber"
        action=${html`<button type="button" class="btn sm primary" onClick=${() => (onOpenNeeds ? onOpenNeeds() : (location.hash = "/needs"))}>${t("steward.hub.needsConsolidatedBtn")}</button>`}>
        ${t("steward.hub.needsConsolidatedLead", { count: consolidatedCount })}
      </${Notice}>`}

      ${envoyDisconnected && html`<${Notice} tone="amber"
        action=${html`<div class="sg-actions">
          <button type="button" class="btn sm primary" disabled=${busy} onClick=${() => triggerEnvoyRelogin("saved_device")}>${t("steward.hub.envoyReconnectSavedBtn")}</button>
          <button type="button" class="btn sm" disabled=${busy} onClick=${() => triggerEnvoyRelogin("qr")}>${t("steward.hub.envoyReloginQrBtn")}</button>
          ${envoyHealth?.recoveryCommand && html`<button type="button" class="btn sm" onClick=${() => copyRecoveryCmd(envoyHealth.recoveryCommand)}>${t("steward.hub.envoyCopyCmdBtn")}</button>`}
        </div>`}>
        ${t("steward.hub.envoyDisconnectBanner", { reason: envoyHealth?.reason || t("steward.hub.envoyDisconnectDefault") })}
      </${Notice}>`}

      <div class="sg-bento-grid">
        <${HubCard} title=${t("steward.hub.livenessTitle")}
          hint=${t("steward.hub.livenessHint", { dsh: lv?.dshHost?.available ? "UP" : "OFF", min: Math.max(1, Math.round((la?.pulseScheduler?.intervalMs || 900000) / 60000)) })}>
          <div class="sg-card-hint">
            ${t("steward.hub.livenessWeixinOwner", { state: lv?.weixinGuard?.blocked ? "standby" : "active", owner: lv?.weixinGuard?.ownerNodeId || lv?.nodeId || "gce-hub" })}
            ${" · "}${t("steward.hub.livenessEnvoy", { state: !lv?.wechatEnvoy?.configured ? "off" : envoyHealth?.state && envoyHealth.state !== "unknown" ? envoyHealth.state : (lv.wechatEnvoy.pollerRunning ? "polling" : "ready") })}
          </div>
          <div class="sg-card-hint">
            ${la?.pulseScheduler?.nextWakeupAtMs
              ? t("steward.hub.livenessPulseNext", { when: new Date(la.pulseScheduler.nextWakeupAtMs).toLocaleTimeString(), reason: la.pulseScheduler.nextWakeupReason || "interval" })
              : t("steward.hub.livenessPulseIdle")}
          </div>
          ${wb?.hotUpdate && html`<div class="sg-actions">
            <button type="button" class="btn sm" disabled=${busy} onClick=${() => runAction("/steward/hot-update/reload-ui", {}, t("steward.hub.hotUpdateUiToast"))}>${t("steward.hub.hotUpdateUiBtn")}</button>
            ${wb.hotUpdate.supervised && html`<button type="button" class="btn sm primary" disabled=${busy} onClick=${() => runAction("/steward/hot-update/reload-core", { reason: "workbench" }, t("steward.hub.hotUpdateCoreToast"))}>${t("steward.hub.hotUpdateCoreBtn")}</button>`}
            ${(wb.hotUpdate.slots?.activeSlot || wb.hotUpdate.slots?.previousSlot) && html`<button type="button" class="btn sm" disabled=${busy} onClick=${() => runAction("/steward/hot-update/rollback", {}, t("steward.hub.hotUpdateRollbackToast"))}>${t("steward.hub.hotUpdateRollbackBtn")}</button>`}
          </div>`}
          ${wb?.autonomousInitiative && (() => {
            const ai = wb.autonomousInitiative;
            const sharePct = Math.round((Number(ai.effectiveProactiveShare) || 0) * 100);
            const whispers = (ai.activeWhispers || []).filter((w) => w.status !== "dismissed" && w.status !== "deep_dived");
            const dossiers = (ai.recentPrepDossiers || []).slice(0, 2);
            const tel = ai.telemetry || {};
            return html`<div class="sg-item-block">
              <div class="sg-card-head">
                <strong>${t("steward.hub.autonomyTitle")}</strong>
                <span class="sg-card-hint">${t("steward.hub.autonomyHint", { share: sharePct, spent: Number(ai.todaySpentUsd || 0).toFixed(2), limit: Number(ai.dailyBudgetLimitUsd || 0.6).toFixed(2) })}</span>
              </div>
              <div class="sg-card-hint">${t("steward.hub.autonomyMetaLine", { slot: ai.activeIntentionId ? t("steward.hub.autonomySlotBusy", { id: ai.activeIntentionId }) : t("steward.hub.autonomySlotIdle"), prepped: tel.proactivePreppedCount ?? 0, adopted: (tel.proactiveAdoptedCount ?? 0) + (tel.curiosityDeepDivesTriggered ?? 0), expired: tel.curiosityWhispersExpiredCleanly ?? 0 })}</div>
              ${whispers.length > 0 && html`<div class="sg-card-head"><strong>${t("steward.hub.autonomyWhispersLabel")}</strong></div>`}
              ${whispers.map((w) => html`<div key=${w.whisperId} class="sg-row">
                <div><strong>${w.topicTitle}</strong><div class="sg-card-hint">${w.oneLineHook || w.rawCueText}</div></div>
                <div class="sg-actions">
                  <button type="button" class="btn sm primary" disabled=${busy} onClick=${() => sendAutonomyDirective(t("steward.hub.autonomyDeepDiveCmd", { topic: w.topicTitle }))}>${t("steward.hub.autonomyDeepDiveBtn")}</button>
                  <button type="button" class="btn sm" disabled=${busy} onClick=${() => sendAutonomyDirective(t("steward.hub.autonomyDismissWhisperCmd", { topic: w.topicTitle }))}>${t("steward.hub.autonomyDismissWhisperBtn")}</button>
                </div>
              </div>`)}
              ${dossiers.length > 0 && html`<div class="sg-card-head"><strong>${t("steward.hub.autonomyDossiersLabel")}</strong></div>`}
              ${dossiers.map((d) => html`<div key=${d.dossierId} class="sg-row"><div><strong>${d.title}</strong> <span class="badge">${d.horizonUsed}</span><div class="sg-card-hint">${d.localContextSummary || (d.checklist || [])[0] || ""}</div></div></div>`)}
            </div>`;
          })()}
        </${HubCard}>

        <${HubCard} title=${t("steward.hub.liveActionsTitle")}
          hint=${t("steward.hub.liveActionsHint", { turns: la?.inFlightTurns?.length ?? 0, cmds: la?.edgeCommands?.length ?? 0 })}>
          ${(la?.inFlightTurns || []).length === 0 && (la?.edgeCommands || []).length === 0 && html`<div class="sg-card-hint">${t("steward.hub.liveActionsEmpty")}</div>`}
          ${(la?.inFlightTurns || []).map((turn) => html`<div key=${turn.conversationId} class="sg-row">
            <div><strong>${turn.channel}</strong> <span class="sg-card-hint">${turn.stepLabel || turn.userText || turn.conversationId}</span></div>
            <button type="button" class="btn sm danger" disabled=${busy || turn.stopping} onClick=${() => runAction(`/conversations/${encodeURIComponent(turn.conversationId)}/stop`, {}, t("steward.hub.liveTurnStoppedToast"))}>${t("steward.hub.liveTurnStopBtn")}</button>
          </div>`)}
          ${(la?.edgeCommands || []).length > 0 && html`<div class="sg-card-head"><strong>${t("steward.hub.edgeCmdLabel")}</strong></div>`}
          ${(la?.edgeCommands || []).slice(0, 4).map((cmd) => html`<div key=${cmd.id} class="sg-row">
            <div><strong>${cmd.title || cmd.action}</strong> <span class="sg-card-hint">${cmd.targetNodeId}</span></div>
            <span class=${`badge ${cmd.status === "completed" ? "ok" : cmd.status === "failed" ? "err" : "warn"}`}>${cmd.status}</span>
          </div>`)}
          ${(la?.awayBridge?.pendingPauses?.length || 0) > 0 && html`<div class="sg-card-hint">${t("steward.hub.awayBridgeLabel", { count: la.awayBridge.pendingPauses.length })}</div>`}
        </${HubCard}>

        <${HubCard} title=${t("steward.hub.relTitle")} hint=${relationships.length ? t("steward.hub.relHint", { count: relationships.length }) : undefined}>
          ${(lv?.wechatEnvoy?.recentThreads || []).length === 0 ? html`<div class="sg-card-hint">${t("steward.hub.envoyThreadsEmpty")}</div>` : html`<div class="sg-card-head"><strong>${t("steward.hub.envoyThreadsLabel")}</strong></div>`}
          ${(lv?.wechatEnvoy?.recentThreads || []).slice(0, 3).map((th) => html`<div key=${th.peerId || th.peerName} class="sg-row">
            <div><strong>${th.peerName || th.displayName || th.peerId}</strong><div class="sg-card-hint">${th.lastOutboundText || th.lastInboundText || th.lastSummary || ""}</div></div>
            <span class="badge">${th.isGroup ? "group" : "dm"}</span>
          </div>`)}
          ${groupDigests.slice(0, 2).map((gd) => html`<div key=${gd.digestId} class="sg-item-block">
            <div class="sg-card-head"><strong>${gd.groupName || gd.groupId}</strong><span class="badge warn">${t("steward.hub.groupDigestTitle")}</span></div>
            <div class="sg-card-hint">${gd.summary || gd.topic || ""}</div>
            <div class="sg-actions">
              <button type="button" class="btn sm primary" disabled=${busy} onClick=${() => runAction("/steward/group-scribe/decide", { digestId: gd.digestId, decision: "approve" }, t("steward.hub.groupDigestApprovedToast"))}>${t("steward.hub.groupDigestApprove")}</button>
              <button type="button" class="btn sm" disabled=${busy} onClick=${() => runAction("/steward/group-scribe/decide", { digestId: gd.digestId, decision: "dismiss" }, t("steward.hub.groupDigestDismissedToast"))}>${t("steward.hub.groupDigestDismiss")}</button>
            </div>
          </div>`)}
          ${relationships.length === 0 && html`<div class="sg-card-hint">${t("steward.hub.relEmpty")}</div>`}
          ${relationships.slice(0, 6).map((r) => html`<div key=${r.id} class="sg-row">
            <div><strong>${r.name}</strong>${r.roleTag && html`<span class="sg-card-hint"> · ${r.roleTag}</span>`}<div class="sg-card-hint">${t("steward.hub.relObs", { count: r.verifiedObservations ?? 0 })}</div></div>
            <span class=${`badge${r.trustTier === "L3_shadow_autonomous" ? " ok" : r.trustTier === "L2_suspend_approval" ? " warn" : ""}`}>${t(`steward.hub.${TRUST_TIER_KEYS[r.trustTier] || "trustL0"}`)}</span>
          </div>`)}
        </${HubCard}>

        <${HubCard} title=${t("steward.hub.foldersTitle")} hint=${t("steward.hub.foldersHint", { active: cf?.activeCount ?? (cf?.candidates || []).filter((f) => f.active).length, total: (cf?.candidates || []).length })}>
          <div class="sg-card-hint">${t("steward.hub.foldersBoundaryNote")}</div>
          ${(cf?.candidates || []).length === 0 && html`<div class="sg-card-hint">${t("steward.hub.foldersEmpty")}</div>`}
          ${(cf?.candidates || []).map((f) => {
            const folderFiles = cf?.filesByFolderId?.[f.folderId] || [];
            return html`<div key=${f.folderId} class="sg-item-block">
              <div class="sg-row">
                <div><strong>${f.displayName}</strong> <span class="sg-card-hint">${f.parentLabel || f.nodeId}${f.isGitRepo ? " · git" : ""}</span></div>
                <${Switch} label=${f.displayName} value=${!!f.active}
                  onChange=${(v) => runAction("/steward/connected-folders/toggle", { folderId: f.folderId, active: v }, t(v ? "steward.hub.foldersToggleToastOn" : "steward.hub.foldersToggleToastOff", { name: f.displayName }))} />
              </div>
              ${f.active && html`<div class="sg-folder-files">
                ${folderFiles.length === 0 && html`<span class="sg-card-hint">${t("steward.hub.foldersFilesEmpty")}</span>`}
                ${folderFiles.slice(0, 8).map((fe) => html`<button type="button" key=${fe.relativePath} class="btn sm" disabled=${busy} onClick=${() => openPreview(f, fe.relativePath)}>${fe.relativePath}</button>`)}
              </div>`}
            </div>`;
          })}
          ${(cf?.pendingWakeWrites?.length || 0) > 0 && html`<div class="sg-card-hint">${t("steward.hub.foldersWakeQueueLabel", { count: cf.pendingWakeWrites.length })}</div>`}
          ${(cf?.recentSnapshots || []).length > 0 && html`<div class="sg-card-head"><strong>${t("steward.hub.foldersSnapshotsLabel")}</strong></div>`}
          ${(cf?.recentSnapshots || []).slice(0, 3).map((s) => html`<div key=${s.snapshotId} class="sg-row">
            <span class="sg-card-hint">${s.displayName}: ${s.relativePath}</span>
            <button type="button" class="btn sm" disabled=${busy || !!s.revertedAtIso} onClick=${() => undoFolder(s.snapshotId)}>${t("steward.hub.foldersUndoBtn")}</button>
          </div>`)}
        </${HubCard}>

        <${HubCard} title=${t("steward.hub.redlinesTitle")}
          hint=${rl ? t("steward.hub.redlinesHint", { passed: Object.values(rl.counts || {}).reduce((a, b) => a + (b.passed || 0), 0), blocked: Object.values(rl.counts || {}).reduce((a, b) => a + (b.blocked || 0), 0) }) : undefined}>
          <div class="sg-redline-grid">
            ${REDLINE_ITEMS.map(([id, key]) => {
              const c = rl?.counts?.[id] || { passed: 0, blocked: 0 };
              return html`<div key=${id} class="sg-redline-cell">
                <strong>${t(`steward.hub.${key}`)}</strong>
                <span class="sg-card-hint">${t("steward.hub.redlineCountsLine", { blocked: c.blocked || 0, passed: c.passed || 0 })}</span>
              </div>`;
            })}
          </div>
          ${(rl?.recentEvents || []).length === 0 && html`<div class="sg-card-hint">${t("steward.hub.redlineEventsEmpty")}</div>`}
          ${(rl?.recentEvents || []).slice(0, 2).map((ev) => html`<div key=${ev.id} class="sg-row">
            <span class="badge warn">${ev.action}</span><span class="sg-card-hint">${ev.reason || ev.redlineId}</span>
          </div>`)}
          <div class="sg-field-row">
            <select class="sg-select" value=${guardKind} onChange=${(e) => setGuardKind(e.target.value)}>
              <option value="hard_redline">${t("steward.hub.guardKindRedline")}</option>
              <option value="tombstone">${t("steward.hub.guardKindTombstone")}</option>
              <option value="soft_taste">${t("steward.hub.guardKindTaste")}</option>
            </select>
            <input class="field" value=${guardText} onInput=${(e) => setGuardText(e.target.value)} placeholder=${t("steward.hub.guardPlaceholder")} />
            <button type="button" class="btn sm primary" disabled=${busy || !guardText.trim()} onClick=${addGuardrail}>${t("steward.hub.guardAddBtn")}</button>
          </div>
          ${guardrails.slice(0, 4).map((g) => html`<div key=${g.id} class="sg-row">
            <div><span class=${`badge${g.kind === "hard_redline" ? " warn" : ""}`}>${t(`steward.hub.${GUARD_KIND_KEYS[g.kind] || "guardKindRedline"}`)}</span><span> ${g.statement}</span></div>
          </div>`)}
        </${HubCard}>

        <${HubCard} title=${t("steward.hub.routingTitle")}
          hint=${rt ? t("steward.hub.routingHint", { healthy: rt.pool?.healthyChatModels ?? 0, total: rt.pool?.chatModels ?? 0, cooling: rt.pool?.coolingChatModels ?? 0 }) : undefined}>
          ${rt && html`<div class="sg-actions">
            ${[["quota_saver", "steward.hub.strategyQuota"], ["balanced", "steward.hub.strategyBalanced"], ["quality_first", "steward.hub.strategyQuality"]].map(([id, key]) =>
              html`<button type="button" key=${id} class=${`btn sm${rt.strategy === id ? " primary" : ""}`} disabled=${busy} onClick=${() => setRoutingPolicy({ strategy: id }, t("steward.hub.policyUpdatedToast"))}>${t(key)}</button>`)}
            <button type="button" class="btn sm" disabled=${busy} onClick=${() => setRoutingPolicy(rt.mode === "shadow" ? { mode: "auto" } : rt.mode === "pinned" ? { mode: "auto", pinnedModel: null } : { mode: "shadow" }, t("steward.hub.policyUpdatedToast"))}>${rt.mode === "shadow" ? t("steward.hub.modeShadow") : rt.mode === "pinned" ? t("steward.hub.modePinned", { model: String(rt.pinnedModel || "").split("/").pop() || "-" }) : t("steward.hub.modeAuto")}</button>
            <button type="button" class="btn sm" disabled=${busy} onClick=${() => runAction("/steward/routing/sync", { force: true }, t("steward.hub.poolSyncedToast"))}>${t("steward.hub.syncPoolBtn")}</button>
            ${rtDecs.length > 0 && html`<button type="button" class="btn sm" disabled=${busy} onClick=${() => runAction("/steward/routing/retry-stronger", {}, t("steward.hub.retryStrongerToast"))}>${t("steward.hub.retryStrongerBtn")}</button>`}
          </div>`}
          ${rtDecs.slice(0, 3).map((d) => html`<div key=${d.decisionId} class="sg-row">
            <div><strong>${d.rawModelId}</strong> <span class="badge">${d.archetype}</span><div class="sg-card-hint">${d.reasonSummary}</div></div>
            <span class="sg-card-hint">${d.escalatedFrom ? `↑ ${d.escalatedFrom}` : d.fallbackUsedFrom ? `↻ ${d.fallbackUsedFrom}` : t("steward.hub.routingScore", { score: Math.round((d.score || 0) * 100) })}</span>
          </div>`)}
          ${rtBoard.length > 0 && html`<div class="sg-card-hint">${t("steward.hub.leaderboardLabel")}${rtBoard.map(([arch, rows]) => `${arch}:${String(rows[0]?.targetId || "").split("/").pop()}(${Math.round((rows[0]?.posteriorQuality ?? 0) * 100)}%)`).join(" · ")}</div>`}
          <div class="sg-card-hint">
            ${dg?.available ? t("steward.hub.dogfoodBadge", { days: dg.windowProgressDays, target: dg.targetWindowDays, verdict: dg.latestVerdict }) : t("steward.hub.dogfoodUnavailable")}
          </div>
        </${HubCard}>

        <div class="sg-bento-span-2">
          <div class="sg-grid">
            <${HubCard} title=${t("steward.hub.commitsTitle")} hint=${openCommits.length ? t("steward.hub.commitsHint", { count: openCommits.length }) : undefined}>
              ${openCommits.length === 0 && html`<div class="sg-card-hint">${t("steward.hub.commitsEmpty")}</div>`}
              ${openCommits.map((c) => html`<div key=${c.id} class="sg-row">
                <div><span class="badge warn">${t(`steward.hub.${DIR_KEYS[c.direction] || "dirDefault"}`)}</span><span> ${c.summary}</span></div>
                <button type="button" class="btn sm" disabled=${busy} onClick=${() => runAction("/steward/commitments", { action: "status", id: c.id, status: "closed", callerDomain: "owner_private" }, t("steward.hub.doneToast"))}>${t("steward.hub.markDone")}</button>
              </div>`)}
              ${skillCandidates.slice(0, 3).map((sk) => html`<div key=${sk.candidateId || sk.name} class="sg-row">
                <div><strong>${sk.title || sk.name}</strong> <span class="badge">${t("steward.hub.skillReinforce", { count: sk.reinforcementCount ?? 1 })}</span></div>
                <div class="sg-actions">
                  <button type="button" class="btn sm primary" disabled=${busy} onClick=${() => runAction("/steward/skill-candidates/decide", { candidateId: sk.candidateId, decision: "approve" }, t("steward.hub.skillApprovedToast", { name: sk.title || sk.name }))}>${t("steward.hub.skillApproveBtn")}</button>
                  <button type="button" class="btn sm" disabled=${busy} onClick=${() => runAction("/steward/skill-candidates/decide", { candidateId: sk.candidateId, decision: "reject" }, t("steward.hub.skillRejectedToast", { name: sk.title || sk.name }))}>${t("steward.hub.skillRejectBtn")}</button>
                </div>
              </div>`)}
            </${HubCard}>

            <${HubCard} title=${t("steward.hub.goalsTitle")} hint=${t("steward.hub.goalsHint")}>
              ${activeGoals.length === 0 && html`<div class="sg-card-hint">${t("steward.hub.goalsEmpty")}</div>`}
              ${activeGoals.map((g) => html`<div key=${g.id} class="sg-item-block">
                <div class="sg-card-head"><strong>${g.title}</strong>${isGoalStalled(g) && html`<span class="badge warn">${t("steward.hub.goalStalled")}</span>`}</div>
                <div class="sg-card-hint">${g.northStarCriterion}</div>
              </div>`)}
              ${projects.length > 0 && html`<div class="sg-card-head"><strong>${t("steward.hub.agTitle")}</strong><span class="sg-card-hint">${t("steward.hub.agHint")}</span></div>`}
              ${projects.map((p) => html`<div key=${p.projectKey} class="sg-row">
                <div><strong>${p.displayName || shortProj(p.projectKey)}</strong>${p.runningSessionCount > 0 && html`<span class="badge ok"> ${t("steward.hub.agRunningBadge")}</span>`}<span class="sg-card-hint"> ${t("steward.hub.agSessions", { count: p.sessionCount })}</span></div>
                <div class="sg-actions">
                  ${[0, 1, 2].map((tier) => html`<button type="button" class=${`btn sm${p.policy.tier === tier ? " primary" : ""}`} disabled=${busy}
                    onClick=${() => runAction("/steward/antigravity/tier", { projectKey: p.projectKey, tier, callerDomain: "owner_private" }, t("steward.hub.tierChanged", { name: p.displayName || shortProj(p.projectKey), tier: t(`steward.hub.${TIER_KEYS[tier]}`) }))}>${t(`steward.hub.${TIER_KEYS[tier]}`)}</button>`)}
                </div>
              </div>`)}
            </${HubCard}>
          </div>
        </div>
      </div>

      ${wb?.p10Exploration && (() => {
        const p10 = wb.p10Exploration;
        const p10Sources = (p10.sources || []).slice(0, 6);
        const p10Goals = (p10.goals || []).slice(0, 6);
        const goalBadgeCls = (st) => (st === "CONVERGED" ? "badge ok" : st === "BUDGET_EXCEEDED" || st === "FAILED" ? "badge err" : st === "PREEMPTED" ? "badge warn" : "badge");
        return html`<div data-section="p10-exploration">
          <${HubCard}
            title=${t("steward.hub.p10Title")}
            hint=${t("steward.hub.p10Hint", {
              sources: p10.connectedSources ?? p10Sources.length,
              unread: p10.totalUnreadDelta ?? 0,
            })}>
            <div class="sg-card-hint">
              ${t("steward.hub.p10MetaLine", {
                active: p10.activeGoals ?? 0,
                converged: p10.convergedGoals ?? 0,
                preempted: p10.preemptedGoals ?? 0,
                budget: p10.budgetExceededGoals ?? 0,
              })}
            </div>
            ${p10Sources.length === 0 && p10Goals.length === 0 && html`<div class="sg-card-hint">${t("steward.hub.p10Empty")}</div>`}
            ${p10Sources.length > 0 && html`<div class="sg-item-block">
              <div class="sg-card-head"><strong>${t("steward.hub.p10SourcesLabel")}</strong></div>
              ${p10Sources.map((s) => html`<div key=${s.sourceId} class="sg-row">
                <div>
                  <strong>${s.sourceId}</strong> <span class="sg-card-hint">· ${s.compartment}</span>
                  <div class="sg-card-hint">${t("steward.hub.p10SourceStats", {
                    collections: s.collectionCount ?? 0,
                    unread: s.unreadCount ?? 0,
                    indexed: s.indexedEpisodeCount ?? 0,
                  })}</div>
                </div>
                <span class=${s.status === "caught_up" ? "badge ok" : s.status === "error" || s.status === "reset_required_410" ? "badge err" : "badge"}>${s.status || "idle"}</span>
              </div>`)}
            </div>`}
            ${p10Goals.length > 0 && html`<div class="sg-item-block">
              <div class="sg-card-head"><strong>${t("steward.hub.p10GoalsLabel")}</strong></div>
              ${p10Goals.map((g) => {
                const pct = Math.min(100, Math.max(0, Number(g.progressPct ?? (g.state === "CONVERGED" ? 100 : g.totalEstimatedItems > 0 ? Math.round((g.processedItems / g.totalEstimatedItems) * 100) : 0))));
                return html`<div key=${g.goalId} class="sg-item-block">
                  <div class="sg-card-head">
                    <strong>${g.title}</strong>
                    <span class=${goalBadgeCls(g.state)}>${t(`steward.hub.${P10_GOAL_STATE_KEYS[g.state] || "p10StatePending"}`)}</span>
                  </div>
                  <div class="sg-card-hint">${t("steward.hub.p10GoalProgress", {
                    processed: g.processedItems ?? 0,
                    total: g.totalEstimatedItems ?? 0,
                    pct,
                  })}</div>
                  <div class="sg-p10-bar" role="progressbar" aria-valuenow=${pct} aria-valuemin="0" aria-valuemax="100" style="height:6px;border-radius:999px;background:rgba(127,127,127,0.2);overflow:hidden;margin-top:4px;">
                    <div style=${`height:100%;width:${pct}%;background:currentColor;opacity:0.75;`}></div>
                  </div>
                </div>`;
              })}
            </div>`}
          </${HubCard}>
        </div>`;
      })()}

      <div class="sg-footer-meta">
        ${wb?.llmLive ? `${t("steward.hub.footerEngine", { model: wb.activeModel })} · ` : ""}${wb?.budgetStatus?.enabled ? `${t("steward.hub.footerBudget", { used: wb.budgetStatus.usedUsd.toFixed(2), limit: wb.budgetStatus.limitUsd.toFixed(2) })} · ` : ""}${t("steward.hub.footerArchives", { archives: (wb?.ledger?.resources || []).length, sessions: wb?.antigravity?.totalSessions ?? 0 })}${wb?.trustKgStats ? ` · ${t("steward.hub.footerTrustKg", { active: wb.trustKgStats.activeTierEdges ?? 0, superseded: wb.trustKgStats.supersededTierEdges ?? 0 })}` : ""}${wb?.atlasStats ? ` · ${t("steward.hub.footerAtlas", { nodes: wb.atlasStats.activeNodes ?? wb.atlasStats.totalNodes ?? wb.atlasStats.nodeCount ?? wb.atlasStats.nodes ?? 0, edges: wb.atlasStats.activeEdges ?? wb.atlasStats.totalEdges ?? wb.atlasStats.edgeCount ?? wb.atlasStats.edges ?? 0 })}` : ""}
      </div>
    </div>
    <${MindJournalDialog} open=${mindOpen} onClose=${() => setMindOpen(false)} />
    <${DuoCapsuleDialog} open=${duoOpen} duoSummary=${wb?.duoSummary} onClose=${() => setDuoOpen(false)} />
    <${FolderPreviewDialog} preview=${folderPreview} onClose=${() => setFolderPreview(null)} />
    <${EnvoyReloginDialog} modal=${envoyQrModal} onClose=${() => setEnvoyQrModal(null)} onCopyCmd=${copyRecoveryCmd} />
  </section>`;
}
