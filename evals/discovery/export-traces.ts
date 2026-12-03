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
  };
}

const CORRECTION_RE = /(?:不对|不是这个|太啰嗦|重写|说人话|别这样|错了|看不懂|漏了)/;

export function sanitizeTraceText(raw: string): string {
  return redactTranscriptSecrets(raw)
    .replace(/\/Users\/[^\s"'`]+/g, "<LOCAL_HOME>")
    .replace(/\b1[3-9]\d{9}\b/g, "<PHONE>");
}

export function extractSamplesFromAtlasDb(dbPath: string, limit = 40): DiscoveryTraceSample[] {
  if (!fs.existsSync(dbPath)) return [];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const hasTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='transcript_turns'")
      .get();
    if (!hasTable) return [];
    const rows = db
      .prepare(
        "SELECT turn_id, channel, peer_id, role, content, created_at_ms FROM transcript_turns ORDER BY created_at_ms DESC LIMIT ?",
      )
      .all(Math.max(10, limit * 2)) as Array<{
        turn_id: string;
        channel: string;
        peer_id: string;
        role: string;
        content: string;
        created_at_ms: number;
      }>;

    const grouped = new Map<string, typeof rows>();
    for (const r of rows.reverse()) {
      const k = `${r.channel}:${r.peer_id}`;
      const arr = grouped.get(k) ?? [];
      arr.push(r);
      grouped.set(k, arr);
    }
    const out: DiscoveryTraceSample[] = [];
    for (const [k, grp] of grouped) {
      for (let i = 0; i < grp.length; i += 4) {
        const slice = grp.slice(i, i + 4);
        const turns = slice.map((s) => ({
          role: (s.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
          content: sanitizeTraceText(s.content).slice(0, 1200),
        }));
        const joined = turns.map((t) => t.content).join("\n");
        const len = joined.length;
        const hasCorr = CORRECTION_RE.test(joined);
        out.push({
          id: `db-${slice[0]!.turn_id.slice(0, 12)}-${i}`,
          title: `${slice[0]!.channel} 会话切片 (${k.slice(0, 24)})`,
          surface: slice[0]!.channel || "unknown",
          cluster: hasCorr ? "correction_signal" : slice[0]!.channel || "general",
          outlierFlags: [...(hasCorr ? ["含用户纠偏词"] : []), ...(len > 1500 ? ["长回复 Top10%"] : [])],
          turns,
          meta: { lengthChars: len, hasCorrectionCue: hasCorr, source: "atlas_db" },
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
    return {
      id: t.traceId,
      title: `${t.scenarioId}: ${t.title}`,
      surface: t.surface,
      cluster: t.execution.hitMaxToolRoundsCap || (t.input.imagesCount > 0 && t.execution.imagesDeliveredToModel === 0)
        ? "architecture_debt"
        : t.surface,
      outlierFlags: [
        ...(t.input.imagesCount > 0 && t.execution.imagesDeliveredToModel === 0 ? ["微信丢图"] : []),
        ...(t.execution.hitMaxToolRoundsCap ? ["4轮上限截断"] : []),
      ],
      turns,
      meta: { lengthChars: userTxt.length + replyTxt.length, hasCorrectionCue: false, source: "blackbox_eval" },
    };
  });

  const samples = sampleDiverseDiscoveryTraces([...fromBb, ...fromDb], opts.targetCount ?? 20);
  fs.mkdirSync(opts.outDir, { recursive: true });
  const samplesPath = path.join(opts.outDir, "samples.json");
  fs.writeFileSync(samplesPath, `${JSON.stringify(samples, null, 2)}\n`, "utf8");
  return { samplesPath, count: samples.length, samples };
}
