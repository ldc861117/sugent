import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  LocalDiffCanonPublisher,
  type CanonPublishDraft,
  type PublicCanonPublisher,
} from "./antigravity-dispatcher.js";
import { redactTranscriptSecrets } from "./chat-transcript-recall.js";
import type {
  OpsBridgeClient,
  OpsCanonProposalInput,
  OpsTopicSparkInput,
  OpsTopicSparkItem,
  OpsTopicSparkSourceKind,
  OpsTopicSparkTargetKind,
} from "./ops-bridge-client.js";

const PERSONAL_LIFE_BLOCK_RE = /(?:personal_life|家庭住址|身份证|私人手机|个人病历|体检报告|银行卡号|私人行程)/i;
const LOCAL_PATH_RE = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^\s"'`）)，。,;；]+/gi;
const SECRET_RE = /(?:sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{10,}|AIza[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{12,})/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)/g;

export interface ThinkTankStagedState {
  version: 1;
  stagedSparks: OpsTopicSparkInput[];
  stagedDrafts: OpsCanonProposalInput[];
  updatedAtIso: string;
}

export function sanitizePublicSparkText(raw: string | undefined, maxChars = 600): string {
  const s = String(raw ?? "").trim();
  if (!s || PERSONAL_LIFE_BLOCK_RE.test(s)) return "";
  return redactTranscriptSecrets(s)
    .replace(LOCAL_PATH_RE, "[redacted-path]")
    .replace(SECRET_RE, "[redacted-secret]")
    .replace(EMAIL_RE, "[redacted-email]")
    .replace(PHONE_RE, "[redacted-phone]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars);
}

export function scanSparkRedactionWarnings(text: string): string[] {
  const s = String(text ?? "");
  const warnings: string[] = [];
  if (LOCAL_PATH_RE.test(s)) warnings.push("检测到本机绝对路径");
  if (SECRET_RE.test(s) || redactTranscriptSecrets(s) !== s) warnings.push("检测到疑似密钥或令牌");
  if (EMAIL_RE.test(s)) warnings.push("检测到邮箱地址");
  if (PHONE_RE.test(s)) warnings.push("检测到疑似手机号");
  LOCAL_PATH_RE.lastIndex = 0;
  SECRET_RE.lastIndex = 0;
  EMAIL_RE.lastIndex = 0;
  PHONE_RE.lastIndex = 0;
  return warnings;
}

function readStagedState(filePath: string, nowIso: string): ThinkTankStagedState {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<ThinkTankStagedState>;
      return {
        version: 1,
        stagedSparks: Array.isArray(parsed.stagedSparks) ? parsed.stagedSparks : [],
        stagedDrafts: Array.isArray(parsed.stagedDrafts) ? parsed.stagedDrafts : [],
        updatedAtIso: typeof parsed.updatedAtIso === "string" ? parsed.updatedAtIso : nowIso,
      };
    }
  } catch {
    /* ignore corrupt state */
  }
  return { version: 1, stagedSparks: [], stagedDrafts: [], updatedAtIso: nowIso };
}

function writeStagedState(filePath: string, state: ThinkTankStagedState): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2), { encoding: "utf8", mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    /* best effort on non-POSIX */
  }
}

function normalizeUrlFromBase(baseUrl: string, pathOrUrl: string): string {
  if (!pathOrUrl) return "";
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const cleanBase = String(baseUrl ?? "").replace(/\/+$/, "");
  if (!cleanBase) return pathOrUrl;
  return pathOrUrl.startsWith("/") ? `${cleanBase}${pathOrUrl}` : `${cleanBase}/${pathOrUrl}`;
}

export interface OpsBridgeCanonPublisherOptions {
  opsBridge: OpsBridgeClient;
  stateFilePath: string;
  fallbackPublisher?: LocalDiffCanonPublisher;
  nowIso?: () => string;
}

export class OpsBridgeCanonPublisher implements PublicCanonPublisher {
  readonly publisherId = "ops-bridge-canon-publisher";
  private readonly fallback: LocalDiffCanonPublisher;
  private readonly nowIsoFn: () => string;

  constructor(private readonly opts: OpsBridgeCanonPublisherOptions) {
    this.fallback = opts.fallbackPublisher ?? new LocalDiffCanonPublisher();
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
  }

  private toBridgeDraft(draft: CanonPublishDraft): OpsCanonProposalInput {
    return {
      kind: draft.kind ?? "radio_log",
      canonId: draft.canonId,
      slug: draft.slug,
      title: draft.title,
      markdownBody: draft.markdownBody,
      privacyTier: draft.privacyTier,
      ...(draft.subtitle ? { subtitle: draft.subtitle } : {}),
      ...(draft.summary ? { summary: draft.summary } : {}),
      ...(draft.carbonVerdict ? { carbonVerdict: draft.carbonVerdict } : {}),
      ...(draft.siliconAnalysis ? { siliconAnalysis: draft.siliconAnalysis } : {}),
      ...(draft.sourceSparkId ? { sourceSparkId: draft.sourceSparkId } : {}),
      ...(draft.sourceProjectKey || draft.sourceRefs[0] ? { sourceProjectKey: draft.sourceProjectKey ?? draft.sourceRefs[0] } : {}),
      ...(draft.tags ? { tags: draft.tags } : {}),
      ...(draft.domain ? { domain: draft.domain } : {}),
      ...(draft.temptation ? { temptation: draft.temptation } : {}),
      ...(draft.casualty ? { casualty: draft.casualty } : {}),
      ...(draft.siliconRule ? { siliconRule: draft.siliconRule } : {}),
    };
  }

  async dryRunDiff(draft: CanonPublishDraft): Promise<{ diffText: string; redactionWarnings: string[]; confirmHash: string }> {
    if ((draft.privacyTier as string) === "local_only") {
      throw new Error("Refusing to propose local_only draft.");
    }
    const localDry = await this.fallback.dryRunDiff(draft);
    const payload = this.toBridgeDraft(draft);
    if (this.opts.opsBridge.isConfigured()) {
      const res = await this.opts.opsBridge.proposeCanonDraft(payload);
      if (res.ok && res.confirmHash && res.diffText) {
        return {
          diffText: res.diffText,
          redactionWarnings: Array.from(new Set([...(res.redactionWarnings ?? []), ...localDry.redactionWarnings])),
          confirmHash: res.confirmHash,
        };
      }
    }
    const state = readStagedState(this.opts.stateFilePath, this.nowIsoFn());
    if (!state.stagedDrafts.some((d) => d.slug === payload.slug && d.title === payload.title)) {
      state.stagedDrafts.unshift(payload);
      state.stagedDrafts = state.stagedDrafts.slice(0, 40);
      state.updatedAtIso = this.nowIsoFn();
      writeStagedState(this.opts.stateFilePath, state);
    }
    return localDry;
  }

  async publishCanon(draft: CanonPublishDraft, ownerConfirmedHash: string): Promise<{ publishedUrl: string; at: string }> {
    if ((draft.privacyTier as string) === "local_only") {
      throw new Error("Refusing to publish local_only draft.");
    }
    const cleanHash = String(ownerConfirmedHash ?? "").trim();
    if (!cleanHash) {
      throw new Error("Owner confirmation hash is required to publish canon.");
    }
    if (this.opts.opsBridge.isConfigured()) {
      const res = await this.opts.opsBridge.publishCanonProposal(draft.slug || draft.canonId, cleanHash);
      if (res.ok && res.publishedUrl) {
        return {
          publishedUrl: normalizeUrlFromBase(this.opts.opsBridge.getBaseUrl(), res.publishedUrl),
          at: res.at ?? this.nowIsoFn(),
        };
      }
      if (res.reason) {
        throw new Error(`Ops canon publish failed (${res.reason}); check ownerConfirmedHash.`);
      }
    }
    return this.fallback.publishCanon(draft, cleanHash);
  }

  async revokeCanon(slug: string, ownerConfirmedHash: string): Promise<void> {
    const cleanHash = String(ownerConfirmedHash ?? "").trim();
    if (!cleanHash) throw new Error("Confirmation hash required to revoke canon.");
    if (this.opts.opsBridge.isConfigured()) {
      const res = await this.opts.opsBridge.revokeCanon(slug, cleanHash);
      if (!res.ok) throw new Error(`Ops canon revoke failed (${res.reason ?? "UNKNOWN"})`);
    }
    await this.fallback.revokeCanon(slug, cleanHash).catch(() => undefined);
  }
}

export class ThinkTankSparksService {
  readonly canonPublisher: OpsBridgeCanonPublisher;
  private readonly nowIsoFn: () => string;

  constructor(private readonly opts: OpsBridgeCanonPublisherOptions) {
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
    this.canonPublisher = new OpsBridgeCanonPublisher(opts);
  }

  private getOpsReviewUrl(): string {
    const base = this.opts.opsBridge.getBaseUrl();
    return base ? `${base.replace(/\/+$/, "")}/ops/cms` : "/ops/cms";
  }

  async captureSpark(input: {
    title: string;
    counterIntuitiveHook?: string;
    evidenceAnchor?: string;
    ownerTake?: string;
    sourceKind?: OpsTopicSparkSourceKind;
    targetKind?: OpsTopicSparkTargetKind;
    sourceRef?: string;
    rawContextForPrivacyCheck?: string;
  }): Promise<Record<string, unknown>> {
    const rawCheck = `${input.title}\n${input.counterIntuitiveHook ?? ""}\n${input.evidenceAnchor ?? ""}\n${input.rawContextForPrivacyCheck ?? ""}`;
    if (PERSONAL_LIFE_BLOCK_RE.test(rawCheck)) {
      return { ok: false, errorCode: "PERSONAL_LIFE_BLOCKED", error: "检测到个人生活或高度私密敏感信息，已拒绝进入公域选题候选池。" };
    }
    const cleanTitle = sanitizePublicSparkText(input.title, 140);
    if (!cleanTitle) {
      return { ok: false, errorCode: "MISSING_TITLE", error: "选题标题不能为空。" };
    }
    const sparkInput: OpsTopicSparkInput = {
      id: `SPK-${crypto.randomBytes(4).toString("hex")}`,
      title: cleanTitle,
      counterIntuitiveHook: sanitizePublicSparkText(input.counterIntuitiveHook, 400),
      evidenceAnchor: sanitizePublicSparkText(input.evidenceAnchor, 800),
      ownerTake: sanitizePublicSparkText(input.ownerTake, 500),
      sourceKind: input.sourceKind ?? "sugent_chat",
      targetKind: input.targetKind ?? "insight_essay",
      ...(input.sourceRef ? { sourceRef: sanitizePublicSparkText(input.sourceRef, 120) } : {}),
    };
    if (this.opts.opsBridge.isConfigured()) {
      const pushed = await this.opts.opsBridge.submitTopicSpark(sparkInput);
      if (pushed.ok && pushed.spark) {
        return {
          ok: true,
          syncedToOps: true,
          deduplicated: Boolean(pushed.deduplicated),
          spark: pushed.spark,
          opsReviewUrl: this.getOpsReviewUrl(),
        };
      }
    }
    const state = readStagedState(this.opts.stateFilePath, this.nowIsoFn());
    state.stagedSparks.unshift(sparkInput);
    state.stagedSparks = state.stagedSparks.slice(0, 80);
    state.updatedAtIso = this.nowIsoFn();
    writeStagedState(this.opts.stateFilePath, state);
    return {
      ok: true,
      syncedToOps: false,
      stagedLocally: true,
      spark: sparkInput,
      stagedCount: state.stagedSparks.length,
      opsReviewUrl: this.getOpsReviewUrl(),
    };
  }

  async flushStagedToOps(): Promise<{ ok: boolean; flushedSparks: number; flushedDrafts: number }> {
    if (!this.opts.opsBridge.isConfigured()) return { ok: true, flushedSparks: 0, flushedDrafts: 0 };
    const state = readStagedState(this.opts.stateFilePath, this.nowIsoFn());
    if (!state.stagedSparks.length && !state.stagedDrafts.length) {
      return { ok: true, flushedSparks: 0, flushedDrafts: 0 };
    }
    const remainingSparks: OpsTopicSparkInput[] = [];
    let flushedSparks = 0;
    for (const sp of state.stagedSparks) {
      const r = await this.opts.opsBridge.submitTopicSpark(sp);
      if (r.ok) flushedSparks += 1;
      else remainingSparks.push(sp);
    }
    const remainingDrafts: OpsCanonProposalInput[] = [];
    let flushedDrafts = 0;
    for (const dr of state.stagedDrafts) {
      const r = await this.opts.opsBridge.proposeCanonDraft(dr);
      if (r.ok) flushedDrafts += 1;
      else remainingDrafts.push(dr);
    }
    state.stagedSparks = remainingSparks;
    state.stagedDrafts = remainingDrafts;
    state.updatedAtIso = this.nowIsoFn();
    writeStagedState(this.opts.stateFilePath, state);
    return { ok: true, flushedSparks, flushedDrafts };
  }

  async listPoolAndWeeklyBrief(limit = 6): Promise<Record<string, unknown>> {
    await this.flushStagedToOps().catch(() => undefined);
    const localState = readStagedState(this.opts.stateFilePath, this.nowIsoFn());
    if (this.opts.opsBridge.isConfigured()) {
      const remote = await this.opts.opsBridge.listTopicSparks();
      if (remote.ok) {
        const candidates = remote.sparks
          .filter((s) => s.status === "selected" || s.status === "spark")
          .sort((a, b) => (a.status === "selected" ? -1 : 1) - (b.status === "selected" ? -1 : 1))
          .slice(0, limit);
        const lines = candidates.map(
          (c, i) =>
            `${i + 1}. [${c.id}] (${c.targetKind === "tombstone" ? "证伪墓碑" : c.targetKind === "insight_essay" ? "深度长文" : "近期判断"}) ${c.title}${c.counterIntuitiveHook ? ` —— ${c.counterIntuitiveHook.slice(0, 72)}` : ""}`,
        );
        return {
          ok: true,
          opsConfigured: true,
          sparks: remote.sparks,
          candidates,
          weeklyBrief: remote.weeklyBrief,
          stagedLocalCount: localState.stagedSparks.length,
          weeklyMemorialText: lines.length
            ? `本周智库选题奏折（共 ${candidates.length} 条候选，点击 ${this.getOpsReviewUrl()} 或直接回复编号定调）：\n${lines.join("\n")}`
            : `本周暂未新增待审选题火花（可随时说“把这个想法存进选题池”）。`,
        };
      }
    }
    const fallbackItems: OpsTopicSparkItem[] = localState.stagedSparks.slice(0, limit).map((s, idx) => ({
      id: s.id ?? `local-${idx + 1}`,
      title: s.title,
      counterIntuitiveHook: s.counterIntuitiveHook,
      evidenceAnchor: s.evidenceAnchor,
      ownerTake: s.ownerTake,
      sourceKind: s.sourceKind ?? "sugent_chat",
      targetKind: s.targetKind ?? "insight_essay",
      status: s.status ?? "spark",
    }));
    return {
      ok: true,
      opsConfigured: this.opts.opsBridge.isConfigured(),
      offlineStagedOnly: true,
      sparks: fallbackItems,
      candidates: fallbackItems,
      weeklyMemorialText: fallbackItems.length
        ? `本地离线暂存选题（${fallbackItems.length} 条）：\n${fallbackItems.map((c, i) => `${i + 1}. [${c.id}] ${c.title}`).join("\n")}`
        : "本地离线与云端均暂无待审选题火花。",
    };
  }

  async selectAndAnnotateSpark(input: {
    sparkId: string;
    ownerTake?: string;
    targetKind?: OpsTopicSparkTargetKind;
    status?: "spark" | "selected" | "archived";
    promoteToProposal?: boolean;
  }): Promise<Record<string, unknown>> {
    const cleanId = String(input.sparkId ?? "").trim();
    if (!cleanId) return { ok: false, errorCode: "MISSING_SPARK_ID" };
    if (!this.opts.opsBridge.isConfigured()) {
      return { ok: false, errorCode: "OPS_BRIDGE_UNCONFIGURED", error: "当前未连接 /ops，请在联网后或打开本地 /ops 页面批复。" };
    }
    const patch: Record<string, unknown> = {
      ...(typeof input.ownerTake === "string" ? { ownerTake: sanitizePublicSparkText(input.ownerTake, 500) } : {}),
      ...(input.targetKind ? { targetKind: input.targetKind } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.promoteToProposal ? { promoteToProposal: true } : {}),
    };
    const res = await this.opts.opsBridge.updateTopicSpark(cleanId, patch);
    if (!res.ok) return { ok: false, errorCode: res.reason ?? "SPARK_UPDATE_FAILED" };
    return {
      ok: true,
      spark: res.spark,
      ...(res.proposal ? { proposal: res.proposal, confirmHash: res.confirmHash } : {}),
      opsReviewUrl: this.getOpsReviewUrl(),
    };
  }

  async proposeDraft(input: {
    kind?: "insight_essay" | "tombstone" | "radio_log" | "axiom_patch";
    slug?: string;
    title: string;
    subtitle?: string;
    summary?: string;
    markdownBody?: string;
    carbonVerdict?: string;
    siliconAnalysis?: string;
    sourceSparkId?: string;
    tags?: string[];
  }): Promise<Record<string, unknown>> {
    const cleanTitle = sanitizePublicSparkText(input.title, 140);
    if (!cleanTitle) return { ok: false, errorCode: "MISSING_TITLE" };
    const draft: CanonPublishDraft = {
      canonId: `can-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
      slug: String(input.slug ?? cleanTitle.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5-]+/g, "-").slice(0, 40) ?? "draft"),
      title: cleanTitle,
      markdownBody: String(input.markdownBody ?? input.siliconAnalysis ?? input.summary ?? cleanTitle),
      privacyTier: "summary_allowed",
      sourceRefs: [input.sourceSparkId || "sugent:think-tank"],
      unifiedDiffPreview: "",
      kind: input.kind ?? "insight_essay",
      ...(input.subtitle ? { subtitle: input.subtitle } : {}),
      ...(input.summary ? { summary: input.summary } : {}),
      ...(input.carbonVerdict ? { carbonVerdict: input.carbonVerdict } : {}),
      ...(input.siliconAnalysis ? { siliconAnalysis: input.siliconAnalysis } : {}),
      ...(input.sourceSparkId ? { sourceSparkId: input.sourceSparkId } : {}),
      ...(input.tags ? { tags: input.tags } : {}),
    };
    const dry = await this.canonPublisher.dryRunDiff(draft);
    return {
      ok: true,
      stagedPendingConfirm: true,
      slug: draft.slug,
      kind: draft.kind,
      confirmHash: dry.confirmHash,
      diffText: dry.diffText,
      redactionWarnings: dry.redactionWarnings,
      opsReviewUrl: this.getOpsReviewUrl(),
    };
  }

  async publishConfirmed(input: { targetIdOrSlug: string; ownerConfirmedHash: string }): Promise<Record<string, unknown>> {
    const target = String(input.targetIdOrSlug ?? "").trim();
    const hash = String(input.ownerConfirmedHash ?? "").trim();
    if (!target || !hash) {
      return { ok: false, errorCode: "CONFIRM_HASH_REQUIRED", error: "发布前必须提供提案 ID/Slug 与主理人确认哈希。" };
    }
    try {
      const res = await this.canonPublisher.publishCanon(
        {
          canonId: target,
          slug: target,
          title: target,
          markdownBody: target,
          privacyTier: "summary_allowed",
          sourceRefs: [],
          unifiedDiffPreview: "",
        },
        hash,
      );
      return { ok: true, publishedUrl: res.publishedUrl, at: res.at };
    } catch (err) {
      return {
        ok: false,
        errorCode: "PUBLISH_REJECTED",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
