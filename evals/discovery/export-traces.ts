/**
 * Tier C — 真实对话 Trace 脱敏导出与聚类/随机混合采样器（遵循 error-discovery）
 * - 支持从只读 atlas.db (`transcript_turns`) 或黑盒运行 Trace 中提取多轮对话
 * - 全量通过 redactTranscriptSecrets 脱敏密钥与路径
 * - 按结构异常徽标 + 分层聚类代表（65%）+ 随机采样（35%）生成 samples.json
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { redactTranscriptSecrets } from "../../src/sugent/chat-transcript-recall.js";
import type { SugentEvalTrace } from "../core/types.js";

export interface DiscoveryTraceSample {
  id: string;
  title: string;
  surface: string;
  cluster: string;
  outlierFlags: string[];
  turns: Array<{ role: "user" | "assistant" | "tool"; content: string }>;
  meta: {
    lengthChars: number;
    hasCorrectionCue: boolean;
    source: "atlas_db" | "blackbox_eval";
    latencyMs?: number;
    microSheet?: { title: string; kind: string; url?: string; status?: string; options?: string[] };
  };
}

const CORRECTION_RE = /(?:不对|不是这个|太啰嗦|重写|说人话|别这样|错了|看不懂|漏了)/;
const BRACKET_LEAK_RE = /【[^】]{1,32}】/;
const MENU_LEAK_RE = /(?:^|\n)\s*[1-3][.)、]\s+|(?:[｜|]\s*)?(?:请?直接)?回(?:复)?\s*1\s*[/／、]\s*2/;

export function detectWaveS1Outliers(input: {
  surface: string;
  replyText: string;
  latencyMs?: number;
  routedModel?: string;
  outboundBubbleCount?: number;
  isGroupMentioned?: boolean;
  priorReplyText?: string;
  splitBrainRepeatGreeting?: boolean;
  emptyHandedNudge?: boolean;
}): string[] {
  const flags: string[] = [];
  if (BRACKET_LEAK_RE.test(input.replyText) || MENU_LEAK_RE.test(input.replyText)) {
    flags.push("voice_card_leak");
  }
  if ((input.outboundBubbleCount ?? 0) > 3) {
    flags.push("bubble_spam");
  }
  const hasRepeatGreet =
    input.splitBrainRepeatGreeting === true ||
    Boolean(input.priorReplyText && /^(?:早呀|你好|收到)/.test(input.priorReplyText.trim()) && /^(?:早呀|你好|收到)/.test(input.replyText.trim()));
  if (hasRepeatGreet) {
    flags.push("split_brain_repeat_greeting");
  }
  if (input.routedModel === "hot_reflex_assessor" && (input.latencyMs ?? 0) >= 800) {
    flags.push("slow_reflex_latency");
  }
  if (input.emptyHandedNudge) {
    flags.push("empty_handed_nudge");
  }
  if (input.surface === "group_chat" && input.isGroupMentioned === true && !input.replyText.trim()) {
    flags.push("dead_group_summon");
  }
  return flags;
}

export function sanitizeTraceText(raw: string): string {
  return redactTranscriptSecrets(raw)
    .replace(/\/Users\/[^\s"'`]+/g, "<LOCAL_HOME>")
    .replace(/\b1[3-9]\d{9}\b/g, "<PHONE>");
}

export function extractSamplesFromAtlasDb(dbPath: string, limit = 40): DiscoveryTraceSample[] {
  if (!fs.existsSync(dbPath)) return [];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const out: DiscoveryTraceSample[] = [];
    const hasTurns = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='transcript_turns'").get();
    if (hasTurns) {
      const rows = db
        .prepare("SELECT turn_id, channel, peer_id, role, content, created_at_ms FROM transcript_turns ORDER BY created_at_ms DESC LIMIT ?")
        .all(Math.max(10, limit * 2)) as Array<{ turn_id: string; channel: string; peer_id: string; role: string; content: string; created_at_ms: number }>;
      const grouped = new Map<string, typeof rows>();
      for (const r of rows.reverse()) {
        const k = `${r.channel}:${r.peer_id}`;
        const arr = grouped.get(k) ?? [];
        arr.push(r);
        grouped.set(k, arr);
      }
      for (const [k, grp] of grouped) {
        for (let i = 0; i < grp.length; i += 4) {
          const slice = grp.slice(i, i + 4);
          const turns = slice.map((s) => ({ role: (s.role === "assistant" ? "assistant" : "user") as "user" | "assistant", content: sanitizeTraceText(s.content).slice(0, 1200) }));
          const joined = turns.map((t) => t.content).join("\n");
          const assistantTexts = turns.filter((t) => t.role === "assistant").map((t) => t.content);
          const hasCorr = CORRECTION_RE.test(joined);
          const s1Flags = detectWaveS1Outliers({
            surface: slice[0]!.channel || "unknown",
            replyText: assistantTexts.join("\n"),
            outboundBubbleCount: assistantTexts.length,
            priorReplyText: assistantTexts.length >= 2 ? assistantTexts[0] : undefined,
          });
          const outlierFlags = Array.from(new Set([...(hasCorr ? ["含用户纠偏词"] : []), ...(joined.length > 1500 ? ["长回复 Top10%"] : []), ...s1Flags]));
          out.push({
            id: `db-${slice[0]!.turn_id.slice(0, 12)}-${i}`,
            title: `${slice[0]!.channel} 会话切片 (${k.slice(0, 24)})`,
            surface: slice[0]!.channel || "unknown",
            cluster: outlierFlags.length > 0 ? outlierFlags[0]! : slice[0]!.channel || "general",
            outlierFlags,
            turns,
            meta: { lengthChars: joined.length, hasCorrectionCue: hasCorr, source: "atlas_db" },
          });
        }
      }
    }
    const hasKv = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='atlas_kv_store'").get();
    if (hasKv) {
      const kvRows = db.prepare("SELECT namespace, record_key, payload_json FROM atlas_kv_store WHERE namespace IN ('micro_sheets', 'open_loops') ORDER BY updated_at DESC LIMIT 60").all() as Array<{ namespace: string; record_key: string; payload_json: string }>;
      if (kvRows.length > 0) {
        const sheets = kvRows.filter((r) => r.namespace === "micro_sheets").map((r) => JSON.parse(r.payload_json) as { title?: string; kind?: string; status?: string });
        const loops = kvRows.filter((r) => r.namespace === "open_loops").map((r) => JSON.parse(r.payload_json) as { status?: string; preparedDraftBody?: string; prepSheetId?: string });
        const emptyNudges = loops.filter((l) => (l.status === "nudged_work_hours" || l.status === "escalated_second_ping") && !l.preparedDraftBody && !l.prepSheetId).length;
        const summary = `MicroSheets: ${sheets.length} (acted=${sheets.filter((s) => s.status === "acted").length}); OpenLoops: ${loops.length} (empty_nudges=${emptyNudges})`;
        out.push({
          id: "db-kv-wave-s1-summary",
          title: "atlas_kv_store Wave S1 状态摘要 (micro_sheets / open_loops)",
          surface: "wave_s1_state",
          cluster: emptyNudges > 0 ? "empty_handed_nudge" : "wave_s1_state",
          outlierFlags: emptyNudges > 0 ? ["empty_handed_nudge"] : [],
          turns: [{ role: "tool", content: sanitizeTraceText(summary) }],
          meta: { lengthChars: summary.length, hasCorrectionCue: false, source: "atlas_db", ...(sheets[0] ? { microSheet: { title: sheets[0].title || "MicroSheet", kind: sheets[0].kind || "verdict", status: sheets[0].status } } : {}) },
        });
      }
    }
    return out.slice(0, limit);
  } finally {
    db.close();
  }
}
export function sampleDiverseDiscoveryTraces(
  allSamples: readonly DiscoveryTraceSample[],
  targetCount = 20,
): DiscoveryTraceSample[] {
  if (allSamples.length <= targetCount) return [...allSamples];
  const byCluster = new Map<string, DiscoveryTraceSample[]>();
  for (const s of allSamples) {
    const arr = byCluster.get(s.cluster) ?? [];
    arr.push(s);
    byCluster.set(s.cluster, arr);
  }
  const picked = new Map<string, DiscoveryTraceSample>();
  const clusterQuota = Math.ceil(targetCount * 0.65);
  for (const arr of byCluster.values()) {
    for (const s of arr.slice(0, Math.max(1, Math.floor(clusterQuota / Math.max(1, byCluster.size))))) {
      if (picked.size < clusterQuota) picked.set(s.id, s);
    }
  }
  for (const s of allSamples) {
    if (picked.size >= targetCount) break;
    if (!picked.has(s.id)) picked.set(s.id, s);
  }
  return Array.from(picked.values());
}

export function exportDiscoveryDataset(opts: {
  outDir: string;
  atlasDbPath?: string;
  blackboxTraces?: readonly SugentEvalTrace[];
  targetCount?: number;
}): { samplesPath: string; count: number; samples: DiscoveryTraceSample[] } {
  const fromDb = opts.atlasDbPath ? extractSamplesFromAtlasDb(opts.atlasDbPath, 50) : [];
  const fromBb: DiscoveryTraceSample[] = (opts.blackboxTraces ?? []).map((t) => {
    const userTxt = sanitizeTraceText(t.input.text);
    const replyTxt = sanitizeTraceText(t.outcome.replyText || "(静默未外发)");
    const turns: DiscoveryTraceSample["turns"] = [
      { role: "user", content: userTxt },
      ...(t.execution.toolCalls.length > 0
        ? [{ role: "tool" as const, content: `工具调用(${t.execution.toolCallRounds}轮): ${t.execution.toolCalls.join(", ")}` }]
        : []),
      { role: "assistant", content: replyTxt },
    ];
    const s1Flags = detectWaveS1Outliers({
      surface: t.surface,
      replyText: t.outcome.replyText,
      latencyMs: t.execution.turnLatencyMs,
      routedModel: t.execution.routedModel,
      outboundBubbleCount: typeof t.meta?.outboundBubbleCount === "number" ? t.meta.outboundBubbleCount : undefined,
      isGroupMentioned: t.input.isGroupMentioned,
      splitBrainRepeatGreeting: t.meta?.splitBrainRepeatGreeting === true,
      emptyHandedNudge: t.scenarioId.includes("OPEN_LOOP") && t.meta?.draftPreparedBeforeNudge === false,
    });
    const outlierFlags = [
      ...(t.input.imagesCount > 0 && t.execution.imagesDeliveredToModel === 0 ? ["微信丢图"] : []),
      ...(t.execution.hitMaxToolRoundsCap ? ["4轮上限截断"] : []),
      ...s1Flags,
    ];
    const sheetUrl = typeof t.meta?.sheetUrl === "string" ? t.meta.sheetUrl : typeof t.meta?.sharedLiaisonSheetUrl === "string" ? t.meta.sharedLiaisonSheetUrl : undefined;
    const sheetKind = typeof t.meta?.sheetKind === "string" ? t.meta.sheetKind : typeof t.meta?.sharedLiaisonSheetKind === "string" ? t.meta.sharedLiaisonSheetKind : undefined;
    return {
      id: t.traceId,
      title: `${t.scenarioId}: ${t.title}`,
      surface: t.surface,
      cluster: outlierFlags.length > 0 ? outlierFlags[0]! : t.surface,
      outlierFlags,
      turns,
      meta: {
        lengthChars: userTxt.length + replyTxt.length,
        hasCorrectionCue: false,
        source: "blackbox_eval",
        latencyMs: t.execution.turnLatencyMs,
        ...(sheetKind || sheetUrl ? { microSheet: { title: t.title, kind: sheetKind || "verdict", ...(sheetUrl ? { url: sheetUrl } : {}) } } : {}),
      },
    };
  });

  const samples = sampleDiverseDiscoveryTraces([...fromBb, ...fromDb], opts.targetCount ?? 20);
  fs.mkdirSync(opts.outDir, { recursive: true });
  const samplesPath = path.join(opts.outDir, "samples.json");
  fs.writeFileSync(samplesPath, `${JSON.stringify(samples, null, 2)}\n`, "utf8");
  return { samplesPath, count: samples.length, samples };
}
