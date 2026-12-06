import { ownerWallClock, resolveOwnerTimeZone } from "./owner-timezone.js";
import {
  matchActiveDuoProtectedWindow,
  type DuoProtectedWindowAnchor,
} from "./proactive-cadence.js";
import { sanitizeStewardVoice } from "./reflex-cortex.js";
import type {
  OpenLoopKind,
  OpenLoopRecord,
  OpenLoopStatus,
  SupervisorOutboundAction,
  SupervisorSheetOption,
  SupervisorSheetPayload,
} from "./silicon-partner-contracts.js";
import type { AtlasKvStorePort } from "./stereoscopic-atlas.js";
import type { CommitmentItem, GoalNorthStar, LedgerSnapshot } from "./stewardship-ledger.js";

export type {
  OpenLoopKind,
  OpenLoopRecord,
  OpenLoopStatus,
  SupervisorOutboundAction,
  SupervisorSheetOption,
  SupervisorSheetPayload,
};

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const STAGNATION_STOP_LOSS_MS = 5 * DAY_MS;
const SECOND_PING_DELAY_MS = 4 * HOUR_MS;
const DRAFT_LEAD_WINDOW_MS = 24 * HOUR_MS;
const CLOSED_LOOP_RETENTION_MS = 14 * DAY_MS;
export const OPEN_LOOPS_KV_NAMESPACE = "open_loops";

export interface PreparedDraftArtifact {
  summaryBullets: string[];
  draftBody: string;
  recommendedActionLabel: string;
}

export interface PrepareDraftInput {
  loopId: string;
  kind: OpenLoopKind;
  targetRefId: string;
  title: string;
  dueAtMs?: number;
  counterpartyOrRef?: string;
  partition?: string;
  sourceItem?: CommitmentItem | GoalNorthStar;
}

export type PrepareDraftFn = (
  item: PrepareDraftInput,
) => Promise<PreparedDraftArtifact> | PreparedDraftArtifact;

export type MintPrepSheetFn = (
  sheet: SupervisorSheetPayload,
) => Promise<{ sheetId?: string } | string | void> | { sheetId?: string } | string | void;

export interface OpenLoopCandidateInput {
  targetRefId: string;
  kind: OpenLoopKind;
  title: string;
  dueAtMs?: number;
  createdAtMs?: number;
  counterpartyOrRef?: string;
  partition?: string;
  closed?: boolean;
  sourceItem?: CommitmentItem | GoalNorthStar;
}

export interface OpenLoopSupervisorOptions {
  kv?: AtlasKvStorePort;
  atlas?: AtlasKvStorePort;
  prepareDraft?: PrepareDraftFn;
  mintPrepSheet?: MintPrepSheetFn;
  timeZone?: string;
}

export interface SupervisorTickContext {
  nowMs?: number;
  ledger?: LedgerSnapshot;
  items?: readonly OpenLoopCandidateInput[];
  quietHoursActive: boolean;
  duoProtectedWindowActive?: boolean;
  duoProtectedAnchors?: readonly DuoProtectedWindowAnchor[];
  nextOpenWindowAtMs?: number;
  timeZone?: string;
  prepareDraft?: PrepareDraftFn;
  mintPrepSheet?: MintPrepSheetFn;
}

export interface SupervisorTickResult {
  nowMs: number;
  inWorkHours: boolean;
  actions: SupervisorOutboundAction[];
  preparedCount: number;
  escalatedCount: number;
  iceboxSuggestedCount: number;
  closedCount: number;
  nextWakeupAtMs?: number;
}

function sanitizeVoice(raw: string): string {
  return sanitizeStewardVoice(raw).replace(/\s+/g, " ").trim();
}

function clip(text: string | undefined, maxLen: number): string {
  const clean = sanitizeVoice(String(text ?? ""));
  if (!clean) return "待处理事项";
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function defaultPrepareDraft(item: PrepareDraftInput): PreparedDraftArtifact {
  const who = item.counterpartyOrRef ? `与「${item.counterpartyOrRef}」相关的` : "";
  return {
    summaryBullets: [
      `${who}「${clip(item.title, 44)}」临近处理窗口，已梳理好推进要素。`,
      "确认后即可直接按下面初稿推进或顺延。",
    ],
    draftBody: `你好，关于「${clip(item.title, 60)}」，这边已经整理好这一版的推进要点，你看下是否可以直接按这个节奏往下走？`,
    recommendedActionLabel: "按这版直接推进",
  };
}

function computeNextOpenWindowMs(
  nowMs: number,
  quietHoursActive: boolean,
  duoProtectedWindowActive: boolean,
  explicitNextOpenMs?: number,
  timeZone?: string,
): number {
  if (typeof explicitNextOpenMs === "number" && Number.isFinite(explicitNextOpenMs) && explicitNextOpenMs > nowMs) {
    return explicitNextOpenMs;
  }
  if (quietHoursActive) {
    const tz = resolveOwnerTimeZone(timeZone);
    const w = ownerWallClock(nowMs, tz);
    const minutesUntilNine =
      w.hour < 9
        ? (9 - w.hour) * 60 - w.minute
        : (24 - w.hour + 9) * 60 - w.minute;
    const deltaMs = minutesUntilNine * 60_000 - w.second * 1000;
    return nowMs + Math.max(60_000, deltaMs);
  }
  if (duoProtectedWindowActive) {
    return nowMs + 2 * HOUR_MS;
  }
  return nowMs + HOUR_MS;
}

function parseIsoMs(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : undefined;
}

function extractCandidateItems(ctx: SupervisorTickContext): OpenLoopCandidateInput[] {
  const map = new Map<string, OpenLoopCandidateInput>();
  for (const c of ctx.ledger?.commitments ?? []) {
    const closed = c.status === "closed" || c.status === "superseded";
    const kind: OpenLoopKind =
      c.status === "waiting_review"
        ? "owner_verdict_wait"
        : c.direction === "waiting_for"
          ? "external_envoy_followup"
          : "owner_commitment";
    map.set(c.id, {
      targetRefId: c.id,
      kind,
      title: c.summary,
      dueAtMs: parseIsoMs(c.dueAt),
      createdAtMs: parseIsoMs(c.updatedAt),
      counterpartyOrRef: c.counterpartyOrRef,
      partition: c.partition,
      closed: closed || c.status === "snoozed",
      sourceItem: c,
    });
  }
  for (const g of ctx.ledger?.goals ?? []) {
    const closed = g.status !== "active";
    map.set(g.id, {
      targetRefId: g.id,
      kind: "owner_commitment",
      title: g.title,
      dueAtMs: parseIsoMs(g.targetDateIso),
      createdAtMs: parseIsoMs(g.lastProgressAt),
      partition: g.partition,
      closed,
      sourceItem: g,
    });
  }
  for (const item of ctx.items ?? []) {
    map.set(item.targetRefId, item);
  }
  return Array.from(map.values());
}

function buildDraftReviewAction(
  record: OpenLoopRecord,
  bullets: string[],
  recommendedLabel: string,
): SupervisorOutboundAction {
  const cleanTitle = clip(record.title, 40);
  const voiceText = sanitizeVoice(
    `关于「${cleanTitle}」离截止时间越来越近了，我先把八成初稿给你拟好了，方便时点开便签看一眼就能直接推进。`,
  );
  return {
    loopId: record.loopId,
    voiceText,
    sheet: {
      kind: "draft_review",
      audience: "owner_only",
      title: `已备好初稿：${cleanTitle}`,
      contextBullets: bullets.length > 0 ? bullets.map((b) => clip(b, 96)) : [`事项：${cleanTitle}`],
      draftOrDiffBody: record.preparedDraftBody ?? "",
      options: [
        { id: "approve_send_or_close", label: recommendedLabel || "按这版直接推进", tone: "primary" },
        { id: "edit_draft", label: "我微调几句再发", tone: "default" },
        { id: "defer_polite_notice", label: "先替我向对方打招呼顺延到明早", tone: "default" },
      ],
      allowFreeText: true,
      linkedLoopId: record.loopId,
    },
  };
}

function buildSecondPingAction(record: OpenLoopRecord): SupervisorOutboundAction {
  const cleanTitle = clip(record.title, 36);
  const voiceText = sanitizeVoice(
    `「${cleanTitle}」的初稿放你桌面快四小时了，时间快到了；如果今天实在抽不开身，点一下我先替你礼貌顺延到明早。`,
  );
  return {
    loopId: record.loopId,
    voiceText,
    sheet: {
      kind: record.preparedDraftBody ? "draft_review" : "verdict",
      audience: "owner_only",
      title: `二次确认：${cleanTitle}`,
      contextBullets: [
        `该事项已跟进 ${record.nudgeCount} 次，距离截止窗口很近。`,
        record.preparedDraftBody ? "初稿已附在下方，可直接发出或一键顺延。" : "可选择现在推进或先礼貌顺延。",
      ],
      ...(record.preparedDraftBody ? { draftOrDiffBody: record.preparedDraftBody } : {}),
      options: [
        { id: "defer_polite_notice", label: "先替我向对方打招呼顺延到明早", tone: "primary" },
        { id: "approve_send_or_close", label: "现在按初稿推进", tone: "default" },
        { id: "move_to_icebox", label: "先移入冰盒暂缓", tone: "default" },
      ],
      allowFreeText: true,
      linkedLoopId: record.loopId,
    },
  };
}

function buildIceboxVerdictAction(record: OpenLoopRecord): SupervisorOutboundAction {
  const cleanTitle = clip(record.title, 36);
  const voiceText = sanitizeVoice(
    `「${cleanTitle}」已经连续五天没推进了，一直挂着挺占精力，要不要先把它收进冰盒止损？`,
  );
  return {
    loopId: record.loopId,
    voiceText,
    sheet: {
      kind: "verdict",
      audience: "owner_only",
      title: `停滞止损建议：${cleanTitle}`,
      contextBullets: [
        `该非紧急事项已静置超过 5 天未处理。`,
        "移入冰盒后将停止主动打扰，需要时随时恢复。",
      ],
      options: [
        { id: "move_to_icebox", label: "移入冰盒暂缓，不再打扰", tone: "primary" },
        { id: "keep_active", label: "继续留在待办", tone: "default" },
      ],
      allowFreeText: true,
      linkedLoopId: record.loopId,
    },
  };
}

export class OpenLoopSupervisor {
  private readonly kv: AtlasKvStorePort;

  constructor(private readonly opts: OpenLoopSupervisorOptions) {
    const store = opts.kv ?? opts.atlas;
    if (!store) {
      throw new Error("OpenLoopSupervisor requires kv (AtlasKvStorePort)");
    }
    this.kv = store;
  }

  listLoops(): OpenLoopRecord[] {
    return this.kv
      .listKvRecords<OpenLoopRecord>(OPEN_LOOPS_KV_NAMESPACE)
      .map((r) => r.payload)
      .filter((r): r is OpenLoopRecord => Boolean(r && r.loopId));
  }

  getLoop(loopIdOrTargetRef: string): OpenLoopRecord | undefined {
    const direct = this.kv.getKvRecord<OpenLoopRecord>(OPEN_LOOPS_KV_NAMESPACE, loopIdOrTargetRef);
    if (direct?.payload) return direct.payload;
    return this.listLoops().find(
      (r) => r.loopId === loopIdOrTargetRef || r.targetRefId === loopIdOrTargetRef,
    );
  }

  private saveLoop(record: OpenLoopRecord, nowMs: number): OpenLoopRecord {
    const next: OpenLoopRecord = { ...record, updatedAtMs: nowMs };
    this.kv.upsertKvRecord(
      OPEN_LOOPS_KV_NAMESPACE,
      next.loopId,
      next,
      new Date(nowMs).toISOString(),
      false,
    );
    return next;
  }

  resolveLoop(loopIdOrTargetRef: string, nowMs = Date.now()): OpenLoopRecord | undefined {
    const existing = this.getLoop(loopIdOrTargetRef);
    if (!existing) return undefined;
    if (existing.status === "closed") return existing;
    return this.saveLoop(
      { ...existing, status: "closed", snoozedUntilMs: undefined, nextWakeupAtMs: 0 },
      nowMs,
    );
  }

  pruneClosedLoops(nowMs = Date.now(), retentionMs = CLOSED_LOOP_RETENTION_MS): number {
    let deleted = 0;
    for (const rec of this.listLoops()) {
      if (rec.status !== "closed") continue;
      if (nowMs - rec.updatedAtMs >= Math.max(0, retentionMs)) {
        if (this.kv.deleteKvRecord(OPEN_LOOPS_KV_NAMESPACE, rec.loopId)) deleted += 1;
      }
    }
    return deleted;
  }

  applySheetAction(
    loopIdOrTargetRef: string,
    optionId: string,
    nowMs = Date.now(),
    freeText?: string,
  ): {
    handled: boolean;
    outcome?: "closed" | "snoozed" | "icebox" | "edited" | "kept_active";
    record?: OpenLoopRecord;
  } {
    const existing = this.getLoop(loopIdOrTargetRef);
    if (!existing) return { handled: false };
    const opt = String(optionId ?? "").trim();
    if (opt === "approve_send_or_close" || opt === "confirm_primary" || opt === "deep_dive") {
      return { handled: true, outcome: "closed", record: this.resolveLoop(existing.loopId, nowMs) };
    }
    if (opt === "move_to_icebox" || opt === "dismiss_whisper") {
      return { handled: true, outcome: "icebox", record: this.resolveLoop(existing.loopId, nowMs) };
    }
    if (opt === "defer_polite_notice" || opt === "defer_or_adjust" || opt === "snooze_topic") {
      const nextMorningMs = computeNextOpenWindowMs(nowMs, true, false, undefined, this.opts.timeZone);
      const record = this.saveLoop(
        {
          ...existing,
          status: "prep_drafting",
          lastNudgedAtMs: nowMs,
          snoozedUntilMs: nextMorningMs,
          nextWakeupAtMs: nextMorningMs,
        },
        nowMs,
      );
      return { handled: true, outcome: "snoozed", record };
    }
    if (opt === "edit_draft" || (opt === "custom" && Boolean(freeText?.trim()))) {
      const nextDraft = freeText?.trim() ? freeText.trim() : existing.preparedDraftBody;
      const record = this.saveLoop(
        {
          ...existing,
          status: "nudged_work_hours",
          ...(nextDraft ? { preparedDraftBody: nextDraft } : {}),
          snoozedUntilMs: nowMs + HOUR_MS,
          nextWakeupAtMs: nowMs + HOUR_MS,
        },
        nowMs,
      );
      return { handled: true, outcome: "edited", record };
    }
    if (opt === "keep_active") {
      const record = this.saveLoop(
        {
          ...existing,
          status: "prep_drafting",
          lastNudgedAtMs: nowMs,
          snoozedUntilMs: undefined,
          nextWakeupAtMs: nowMs + STAGNATION_STOP_LOSS_MS,
        },
        nowMs,
      );
      return { handled: true, outcome: "kept_active", record };
    }
    return { handled: false, record: existing };
  }

  nextWakeupAtMs(_nowMs = Date.now()): number | undefined {
    let minWake: number | undefined;
    for (const rec of this.listLoops()) {
      if (rec.status === "closed" || rec.status === "icebox_suggested") continue;
      if (!Number.isFinite(rec.nextWakeupAtMs) || rec.nextWakeupAtMs <= 0) continue;
      if (minWake === undefined || rec.nextWakeupAtMs < minWake) {
        minWake = rec.nextWakeupAtMs;
      }
    }
    return minWake;
  }

  private async maybeMintSheet(
    mintFn: MintPrepSheetFn | undefined,
    sheet: SupervisorSheetPayload,
  ): Promise<string | undefined> {
    if (!mintFn) return undefined;
    const res = await mintFn(sheet);
    if (typeof res === "string" && res.trim()) return res.trim();
    if (res && typeof res === "object" && typeof res.sheetId === "string" && res.sheetId.trim()) {
      return res.sheetId.trim();
    }
    return undefined;
  }

  async evaluateTick(ctx: SupervisorTickContext): Promise<SupervisorTickResult> {
    const nowMs = ctx.nowMs ?? Date.now();
    this.pruneClosedLoops(nowMs);
    const tz = ctx.timeZone ?? this.opts.timeZone;
    const inDuoWindow =
      Boolean(ctx.duoProtectedWindowActive) ||
      Boolean(
        ctx.duoProtectedAnchors &&
          matchActiveDuoProtectedWindow(new Date(nowMs).toISOString(), ctx.duoProtectedAnchors).active,
      );
    const inWorkHours = !ctx.quietHoursActive && !inDuoWindow;
    const nextOpenWindowMs = computeNextOpenWindowMs(
      nowMs,
      ctx.quietHoursActive,
      inDuoWindow,
      ctx.nextOpenWindowAtMs,
      tz,
    );
    const prepareDraft = ctx.prepareDraft ?? this.opts.prepareDraft ?? defaultPrepareDraft;
    const mintPrepSheet = ctx.mintPrepSheet ?? this.opts.mintPrepSheet;

    const actions: SupervisorOutboundAction[] = [];
    let preparedCount = 0;
    let escalatedCount = 0;
    let iceboxSuggestedCount = 0;
    let closedCount = 0;

    const candidates = extractCandidateItems(ctx);
    const seenLoopIds = new Set<string>();

    for (const item of candidates) {
      const loopId = `loop:${item.targetRefId}`;
      seenLoopIds.add(loopId);
      const existing = this.getLoop(item.targetRefId);
      if (item.closed) {
        if (existing && existing.status !== "closed") {
          this.resolveLoop(existing.loopId, nowMs);
          closedCount += 1;
        }
        continue;
      }
      const outcome = await this.evaluateSingleLoop({
        item,
        existing,
        nowMs,
        inWorkHours,
        nextOpenWindowMs,
        prepareDraft,
        mintPrepSheet,
      });
      if (outcome.prepared) preparedCount += 1;
      if (outcome.escalated) escalatedCount += 1;
      if (outcome.iceboxSuggested) iceboxSuggestedCount += 1;
      if (outcome.action) actions.push(outcome.action);
    }

    for (const existing of this.listLoops()) {
      if (seenLoopIds.has(existing.loopId)) continue;
      if (existing.status === "closed" || existing.status === "icebox_suggested") continue;
      const outcome = await this.evaluateSingleLoop({
        item: {
          targetRefId: existing.targetRefId,
          kind: existing.kind,
          title: existing.title,
          dueAtMs: existing.dueAtMs,
          createdAtMs: existing.createdAtMs,
        },
        existing,
        nowMs,
        inWorkHours,
        nextOpenWindowMs,
        prepareDraft,
        mintPrepSheet,
      });
      if (outcome.prepared) preparedCount += 1;
      if (outcome.escalated) escalatedCount += 1;
      if (outcome.iceboxSuggested) iceboxSuggestedCount += 1;
      if (outcome.action) actions.push(outcome.action);
    }

    const nextWake = this.nextWakeupAtMs(nowMs);
    return {
      nowMs,
      inWorkHours,
      actions,
      preparedCount,
      escalatedCount,
      iceboxSuggestedCount,
      closedCount,
      ...(nextWake !== undefined ? { nextWakeupAtMs: nextWake } : {}),
    };
  }

  private async evaluateSingleLoop(params: {
    item: OpenLoopCandidateInput;
    existing: OpenLoopRecord | undefined;
    nowMs: number;
    inWorkHours: boolean;
    nextOpenWindowMs: number;
    prepareDraft: PrepareDraftFn;
    mintPrepSheet?: MintPrepSheetFn;
  }): Promise<{
    prepared?: boolean;
    escalated?: boolean;
    iceboxSuggested?: boolean;
    action?: SupervisorOutboundAction;
  }> {
    const { item, existing, nowMs, inWorkHours, nextOpenWindowMs, prepareDraft, mintPrepSheet } = params;
    if (existing && (existing.status === "closed" || existing.status === "icebox_suggested")) {
      return {};
    }
    if (existing?.snoozedUntilMs && nowMs < existing.snoozedUntilMs) {
      if (existing.nextWakeupAtMs !== existing.snoozedUntilMs) {
        this.saveLoop({ ...existing, nextWakeupAtMs: existing.snoozedUntilMs }, nowMs);
      }
      return {};
    }

    const loopId = existing?.loopId ?? `loop:${item.targetRefId}`;
    const dueAtMs = item.dueAtMs ?? existing?.dueAtMs;
    const isUrgentDue24h =
      dueAtMs !== undefined && dueAtMs - nowMs <= DRAFT_LEAD_WINDOW_MS && dueAtMs >= nowMs - 7 * DAY_MS;

    let record: OpenLoopRecord = existing
      ? { ...existing, title: item.title || existing.title, ...(dueAtMs !== undefined ? { dueAtMs } : {}) }
      : {
          loopId,
          kind: item.kind,
          targetRefId: item.targetRefId,
          title: item.title,
          ...(dueAtMs !== undefined ? { dueAtMs } : {}),
          status: "prep_drafting",
          nudgeCount: 0,
          nextWakeupAtMs: nowMs + STAGNATION_STOP_LOSS_MS,
          createdAtMs: item.createdAtMs ?? nowMs,
          updatedAtMs: nowMs,
        };

    // 1. 4h Unmet-Goal Escalation
    if (record.status === "nudged_work_hours" && record.lastNudgedAtMs !== undefined) {
      if (nowMs - record.lastNudgedAtMs >= SECOND_PING_DELAY_MS && isUrgentDue24h) {
        if (!inWorkHours) {
          this.saveLoop({ ...record, nextWakeupAtMs: nextOpenWindowMs }, nowMs);
          return {};
        }
        const action = buildSecondPingAction(record);
        const sheetId = await this.maybeMintSheet(mintPrepSheet, action.sheet);
        record = this.saveLoop(
          {
            ...record,
            status: "escalated_second_ping",
            nudgeCount: record.nudgeCount + 1,
            lastNudgedAtMs: nowMs,
            nextWakeupAtMs: nowMs + DAY_MS,
            ...(sheetId ? { prepSheetId: sheetId } : {}),
          },
          nowMs,
        );
        return { escalated: true, action };
      }
      return {};
    }

    // 2. Work-Before-Speak (< 24h Due Commitment / Active Goal)
    if (isUrgentDue24h && record.kind === "owner_commitment") {
      let preparedNow = false;
      if (!record.preparedDraftBody) {
        const artifact = await prepareDraft({
          loopId: record.loopId,
          kind: record.kind,
          targetRefId: record.targetRefId,
          title: record.title,
          ...(dueAtMs !== undefined ? { dueAtMs } : {}),
          ...(item.counterpartyOrRef ? { counterpartyOrRef: item.counterpartyOrRef } : {}),
          ...(item.partition ? { partition: item.partition } : {}),
          ...(item.sourceItem ? { sourceItem: item.sourceItem } : {}),
        });
        record = {
          ...record,
          preparedDraftBody: artifact.draftBody,
          preparedSummaryBullets: artifact.summaryBullets,
          preparedRecommendedActionLabel: artifact.recommendedActionLabel,
        };
        preparedNow = true;
      }

      if (record.status === "prep_drafting") {
        if (!inWorkHours) {
          this.saveLoop({ ...record, nextWakeupAtMs: nextOpenWindowMs }, nowMs);
          return { prepared: preparedNow };
        }
        const action = buildDraftReviewAction(
          record,
          record.preparedSummaryBullets ?? [],
          record.preparedRecommendedActionLabel ?? "按这版直接推进",
        );
        const sheetId = await this.maybeMintSheet(mintPrepSheet, action.sheet);
        this.saveLoop(
          {
            ...record,
            status: "nudged_work_hours",
            nudgeCount: record.nudgeCount + 1,
            lastNudgedAtMs: nowMs,
            nextWakeupAtMs: nowMs + SECOND_PING_DELAY_MS,
            ...(sheetId ? { prepSheetId: sheetId } : {}),
          },
          nowMs,
        );
        return { prepared: preparedNow, action };
      }
      return { prepared: preparedNow };
    }

    // 3. 5-Day Stagnation Stop-Loss for non-urgent loops
    const anchorMs = record.lastNudgedAtMs ?? record.createdAtMs;
    if (nowMs - anchorMs >= STAGNATION_STOP_LOSS_MS) {
      if (!inWorkHours) {
        this.saveLoop({ ...record, nextWakeupAtMs: nextOpenWindowMs }, nowMs);
        return {};
      }
      const action = buildIceboxVerdictAction(record);
      const sheetId = await this.maybeMintSheet(mintPrepSheet, action.sheet);
      this.saveLoop(
        {
          ...record,
          status: "icebox_suggested",
          nudgeCount: record.nudgeCount + 1,
          lastNudgedAtMs: nowMs,
          nextWakeupAtMs: nowMs + 7 * DAY_MS,
          ...(sheetId ? { prepSheetId: sheetId } : {}),
        },
        nowMs,
      );
      return { iceboxSuggested: true, action };
    }

    // 4. Passive tracking for future non-urgent loop
    const nextTriggerMs = Math.min(
      dueAtMs !== undefined ? dueAtMs - DRAFT_LEAD_WINDOW_MS : Number.POSITIVE_INFINITY,
      anchorMs + STAGNATION_STOP_LOSS_MS,
    );
    this.saveLoop(
      { ...record, nextWakeupAtMs: Math.max(nowMs + HOUR_MS, nextTriggerMs) },
      nowMs,
    );
    return {};
  }
}
