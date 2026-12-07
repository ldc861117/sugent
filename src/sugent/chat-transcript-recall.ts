import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const DEDUP_WINDOW_MS = 2_000;
const PAIR_CONTEXT_MAX_GAP_MS = 30 * 60_000;
const DEFAULT_HYDRATE_MAX_MESSAGES = 20;
const DEFAULT_HYDRATE_MAX_CHARS = 16_000;
const DEFAULT_RECALL_DAYS_BACK = 3;
const MAX_EXPLICIT_DAYS_BACK = 36_500;
const DEFAULT_RECALL_LIMIT = 24;
const MAX_RECALL_LIMIT = 60;
const MAX_SNIPPET_CHARS = 360;
const FTS_CANDIDATE_LIMIT = 800;

export type TranscriptRole = "user" | "assistant";
export type RecallChannelFilter = "all" | "weixin" | "feishu" | "web" | "web_ui" | "gemini_app" | "footprint";

export interface AtlasTranscriptDbPort {
  getDatabaseHandle(): DatabaseSync;
  getDatabasePath(): string;
}

export interface ChatTranscriptRecallServiceOptions {
  dataDir: string;
  db?: DatabaseSync;
  getDb?: () => DatabaseSync | undefined;
  atlas?: AtlasTranscriptDbPort;
  nowMs?: () => number;
}

export interface DirectStewardTurnInput {
  channel: string;
  peerId?: string;
  role: TranscriptRole;
  content: string;
  createdAtMs?: number;
}

export interface DirectStewardTurnRecordResult {
  recorded: boolean;
  deduplicated: boolean;
  filePath: string;
  episodeId?: string;
}

export interface StoredWebTurnRecord {
  channel: string;
  peerId: string;
  role: TranscriptRole;
  content: string;
  createdAtMs: number;
  episodeId?: string;
}

export interface HydrateRecentPeerHistoryInput {
  channel: string;
  peerId: string;
  maxMessages?: number;
  maxChars?: number;
}

export interface HydratedPeerTurn {
  role: TranscriptRole;
  content: string;
}

export interface RecallChatHistoryInput {
  query?: string;
  daysBack?: number;
  sinceIso?: string;
  untilIso?: string;
  channel?: RecallChannelFilter;
  limit?: number;
  ownerOnly?: boolean;
  nowMs?: number;
}

export interface ChatHistoryRecallItem {
  atIso: string;
  dateKey: string;
  channel: string;
  role: TranscriptRole;
  snippet: string;
  episodeId?: string;
}

export interface ChatHistoryRecallResult {
  ok: true;
  windowStartIso: string;
  windowEndIso: string;
  totalMatched: number;
  channelsCovered: string[];
  items: ChatHistoryRecallItem[];
}

export interface LookupEpisodeContextInput {
  episodeId?: string;
  atIso?: string;
  channel?: RecallChannelFilter;
  queryHint?: string;
  windowMinutes?: number;
  callerPrincipal?: string;
}

export interface LookupEpisodeContextResult {
  allowed: boolean;
  items: ChatHistoryRecallItem[];
}

interface InternalTurn {
  conversationKey: string;
  channel: string;
  peerId: string;
  role: TranscriptRole;
  content: string;
  rawContent: string;
  createdAtMs: number;
  seq: number;
  episodeId: string;
  altEpisodeIds?: string[];
}

interface TranscriptTurnRow {
  seq: number;
  channel: string;
  peer_id: string;
  role: TranscriptRole;
  content: string;
  created_at_ms: number;
  episode_id: string;
}

const API_KEY_PATTERN = /\b(?:sk|clikey|cpa-admin|tok|emp)-[A-Za-z0-9_-]{8,}\b/g;
const URL_TOKEN_PATTERN = /([?&]token=)[A-Za-z0-9_-]{12,}/g;
const BEARER_TOKEN_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi;

const CHINESE_NUMERALS: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

const STOP_WORDS = new Set([
  "我们",
  "咱们",
  "咱俩",
  "我和你",
  "你和我",
  "我跟你",
  "你跟我",
  "我没",
  "我",
  "你",
  "他",
  "她",
  "它",
  "都",
  "也",
  "还",
  "到底",
  "究竟",
  "关于",
  "有关",
  "记录",
  "对话",
  "聊天",
  "消息",
  "内容",
  "事情",
  "东西",
  "问题",
  "话题",
  "什么",
  "些什么",
  "啥",
  "些啥",
  "哪些",
  "有哪些",
  "是什么",
  "怎么",
  "吗",
  "呢",
  "啊",
  "呀",
  "吧",
  "的",
  "了",
  "过",
  "么",
  "和",
  "与",
  "跟",
  "在",
  "里",
  "上",
  "what",
  "about",
  "chat",
  "history",
  "transcript",
  "message",
  "messages",
  "conversation",
  "conversations",
  "we",
  "did",
  "do",
  "you",
  "know",
  "remember",
  "talk",
  "talked",
  "discuss",
  "discussed",
]);

export function redactTranscriptSecrets(text: string): string {
  if (!text) return "";
  return text
    .replace(API_KEY_PATTERN, "[REDACTED_KEY]")
    .replace(URL_TOKEN_PATTERN, "$1[REDACTED]")
    .replace(BEARER_TOKEN_PATTERN, "$1[REDACTED_KEY]");
}

export function buildEpisodeAnchorId(params: {
  channel: string;
  createdAtMs: number;
  content: string;
}): string {
  const channel = String(params.channel ?? "web_ui").trim().toLowerCase() || "web_ui";
  const createdAtMs = Math.trunc(Number(params.createdAtMs) || 0);
  const content = String(params.content ?? "");
  const hash8 = crypto.createHash("sha256").update(content, "utf8").digest("hex").slice(0, 8);
  return `ep:${channel}:${createdAtMs}:${hash8}`;
}

export function sanitizeTranscriptTurnContent(raw: string): { cleaned: string; modified: boolean } {
  let text = raw;
  let modified = false;
  let idx = text.indexOf(";base64,");
  if (idx >= 0) {
    const parts: string[] = [];
    let cursor = 0;
    while (idx >= 0) {
      const dataStart = text.lastIndexOf("data:", idx);
      if (dataStart < cursor || idx - dataStart > 80) {
        parts.push(text.slice(cursor, idx + 8));
        cursor = idx + 8;
        idx = text.indexOf(";base64,", cursor);
        continue;
      }
      modified = true;
      parts.push(text.slice(cursor, dataStart), "[inline-media-omitted]");
      let end = idx + 8;
      while (end < text.length) {
        const c = text.charCodeAt(end);
        const isB64 =
          (c >= 65 && c <= 90) ||
          (c >= 97 && c <= 122) ||
          (c >= 48 && c <= 57) ||
          c === 43 ||
          c === 47 ||
          c === 61 ||
          c === 10 ||
          c === 13;
        if (!isB64) break;
        end++;
      }
      cursor = end;
      idx = text.indexOf(";base64,", cursor);
    }
    parts.push(text.slice(cursor));
    text = parts.join("");
  }
  if (text.length > 18_000) {
    modified = true;
    text = `${text.slice(0, 16_000)}\n…[truncated ${text.length - 16_000} chars]`;
  }
  return { cleaned: text, modified };
}

/**
 * 双语零拷贝倒排分词（供 `transcript_turns_fts` `content=''` `unicode61` 索引使用）：
 * - 拉丁/数字词元原样收录（含下划线复合词拆解），支持前缀匹配；
 * - 中文连续片段拆分为 2 字滑动二元组（单字独立保留），兼顾 2 字词与长短语的亚毫秒检索。
 */
export function tokenizeTranscriptForFts(text: string): string {
  if (!text) return "";
  const lower = text.toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (tok: string) => {
    if (tok && !seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  };

  const latinRuns = lower.match(/[a-z0-9_]+/g);
  if (latinRuns) {
    for (const w of latinRuns) {
      push(w);
      if (w.includes("_")) {
        for (const sub of w.split("_")) {
          if (sub) push(sub);
        }
      }
    }
  }

  const cjkRuns = lower.match(/[\u4e00-\u9fff]+/g);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        push(run);
      } else {
        for (let i = 0; i < run.length - 1; i += 1) {
          push(run.slice(i, i + 2));
        }
      }
    }
  }

  return out.join(" ");
}

export function ensureTranscriptTurnsSchema(db: DatabaseSync): boolean {
  db.exec(`
    CREATE TABLE IF NOT EXISTS transcript_turns (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      turn_key TEXT NOT NULL UNIQUE,
      channel TEXT NOT NULL,
      peer_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL,
      episode_id TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_transcript_turns_time ON transcript_turns(created_at_ms, seq);
    CREATE INDEX IF NOT EXISTS idx_transcript_turns_ch_time ON transcript_turns(channel, created_at_ms, seq);
    CREATE INDEX IF NOT EXISTS idx_transcript_turns_ch_peer_time ON transcript_turns(channel, peer_id, created_at_ms, seq);
    CREATE INDEX IF NOT EXISTS idx_transcript_turns_episode ON transcript_turns(episode_id);
  `);
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS transcript_turns_fts USING fts5(
        search_tokens,
        content='',
        tokenize='unicode61'
      );
    `);
    return true;
  } catch {
    return false;
  }
}

export interface StreamMigrateWebTurnsSummary {
  migratedTurns: number;
  migratedFile?: {
    sourcePath: string;
    backupPath: string;
  };
}

/**
 * 流式（`4 MB` 块）单事务幂等迁移 `steward-web-turns.jsonl` -> `atlas.db` (`transcript_turns` + `transcript_turns_fts`)：
 * 全程零全量数组驻留内存（即便 23.5 万行 / 250 MB 历史对话也不会撑高 Node 堆），
 * 提交成功后将原 JSONL 原子重命名为 `*.migrated.bak` 并置 `0o400` 冻结留底。
 */
export function streamMigrateWebTurnsJsonlToSqlite(params: {
  db: DatabaseSync;
  jsonlPath: string;
  ftsEnabled?: boolean;
}): StreamMigrateWebTurnsSummary {
  const { db, jsonlPath } = params;
  if (!fs.existsSync(jsonlPath)) {
    return { migratedTurns: 0 };
  }
  const ftsEnabled = params.ftsEnabled ?? ensureTranscriptTurnsSchema(db);
  const st = fs.statSync(jsonlPath);
  const insertTurnStmt = db.prepare(
    `INSERT OR IGNORE INTO transcript_turns
      (turn_key, channel, peer_id, role, content, created_at_ms, episode_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertFtsStmt = ftsEnabled
    ? db.prepare("INSERT INTO transcript_turns_fts (rowid, search_tokens) VALUES (?, ?)")
    : undefined;

  let migratedTurns = 0;

  const ingestOneLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let rec: Partial<StoredWebTurnRecord>;
    try {
      rec = JSON.parse(trimmed) as Partial<StoredWebTurnRecord>;
    } catch {
      return;
    }
    if (
      (rec.role !== "user" && rec.role !== "assistant") ||
      typeof rec.content !== "string" ||
      typeof rec.createdAtMs !== "number" ||
      !Number.isFinite(rec.createdAtMs)
    ) {
      return;
    }
    const channel = typeof rec.channel === "string" && rec.channel.trim() ? rec.channel.trim().toLowerCase() : "web_ui";
    const peerId = typeof rec.peerId === "string" && rec.peerId.trim() ? rec.peerId.trim() : "owner";
    const { cleaned } = sanitizeTranscriptTurnContent(rec.content);
    const content = redactTranscriptSecrets(cleaned).trim();
    if (!content) return;
    const createdAtMs = Math.trunc(rec.createdAtMs);
    const episodeId =
      typeof rec.episodeId === "string" && rec.episodeId.trim()
        ? rec.episodeId.trim()
        : buildEpisodeAnchorId({ channel, createdAtMs, content });
    const turnKey = `${channel}:${episodeId}:${rec.role}`;
    const res = insertTurnStmt.run(turnKey, channel, peerId, rec.role, content, createdAtMs, episodeId);
    if (res.changes > 0) {
      migratedTurns += 1;
      if (insertFtsStmt) {
        insertFtsStmt.run(res.lastInsertRowid, tokenizeTranscriptForFts(content));
      }
    }
  };

  const fd = fs.openSync(jsonlPath, "r");
  db.exec("BEGIN IMMEDIATE");
  try {
    const buf = Buffer.allocUnsafe(Math.min(4 * 1024 * 1024, Math.max(4096, st.size)));
    let carry = "";
    let pos = 0;
    while (pos < st.size) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (n <= 0) break;
      pos += n;
      const chunkStr = carry + buf.subarray(0, n).toString("utf8");
      const lines = chunkStr.split("\n");
      carry = lines.pop() ?? "";
      for (const l of lines) ingestOneLine(l);
    }
    if (carry) ingestOneLine(carry);
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore rollback error */
    }
    throw err;
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      /* ignore close error */
    }
  }

  const bakPath = `${jsonlPath}.migrated.bak`;
  try {
    if (fs.existsSync(bakPath)) {
      fs.chmodSync(bakPath, 0o600);
    }
    fs.renameSync(jsonlPath, bakPath);
    try {
      fs.chmodSync(bakPath, 0o400);
    } catch {
      /* ignore non-posix fs */
    }
    return {
      migratedTurns,
      migratedFile: {
        sourcePath: jsonlPath,
        backupPath: bakPath,
      },
    };
  } catch {
    return { migratedTurns };
  }
}

function parseChineseCount(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  const direct = CHINESE_NUMERALS[trimmed];
  if (direct !== undefined) return direct;
  if (trimmed.length === 2 && trimmed.startsWith("十")) {
    const unit = trimmed[1] ? CHINESE_NUMERALS[trimmed[1]] : undefined;
    if (unit !== undefined) return 10 + unit;
  }
  if (trimmed.length === 2 && trimmed.endsWith("十")) {
    const tens = trimmed[0] ? CHINESE_NUMERALS[trimmed[0]] : undefined;
    if (tens !== undefined) return tens * 10;
  }
  return undefined;
}

function resolveExplicitTimeWindowDaysBack(query: string, nowMs: number): number | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;

  let matched: number | undefined;
  const bump = (days: number) => {
    matched = matched === undefined ? days : Math.max(matched, days);
  };

  if (q.includes("今天") || q.includes("今日") || q.includes("刚才") || q.includes("刚刚") || /\btoday\b/.test(q)) {
    bump(1);
  }
  if (q.includes("昨天") || q.includes("昨日") || /\byesterday\b/.test(q)) {
    bump(DEFAULT_RECALL_DAYS_BACK);
  }
  if (q.includes("前天") && !q.includes("大前天")) {
    bump(4);
  }
  if (q.includes("大前天")) {
    bump(5);
  }
  if (q.includes("本周") || q.includes("这周") || /\bthis\s+week\b/.test(q)) {
    bump(7);
  }
  if (
    q.includes("上周") ||
    q.includes("上星期") ||
    q.includes("上礼拜") ||
    q.includes("最近一周") ||
    q.includes("过去一周") ||
    /\blast\s+week\b/.test(q)
  ) {
    bump(14);
  }
  if (q.includes("本月") || q.includes("这个月") || /\bthis\s+month\b/.test(q)) {
    bump(31);
  }
  if (q.includes("上个月") || q.includes("上月") || q.includes("最近一个月") || /\blast\s+month\b/.test(q)) {
    bump(35);
  }
  if (q.includes("今年") || /\bthis\s+year\b/.test(q)) {
    bump(366);
  }
  if (q.includes("去年") || q.includes("上一年") || /\blast\s+year\b/.test(q)) {
    bump(735);
  }
  if (q.includes("前年")) {
    bump(1100);
  }

  const yearMatch = q.match(/\b(20\d{2})\s*(?:年|-|\/)/);
  if (yearMatch?.[1]) {
    const yearStartMs = Date.parse(`${yearMatch[1]}-01-01T00:00:00Z`);
    if (Number.isFinite(yearStartMs) && yearStartMs < nowMs) {
      bump(Math.min(MAX_EXPLICIT_DAYS_BACK, Math.ceil((nowMs - yearStartMs) / DAY_MS) + 7));
    }
  }

  const relDaysMatch = q.match(/(?:最近|过去|前)?\s*(\d+|[一二两三四五六七八九十]{1,2})\s*(?:天|日)/);
  if (relDaysMatch?.[1]) {
    const n = parseChineseCount(relDaysMatch[1]);
    if (n !== undefined && n > 0) bump(Math.min(MAX_EXPLICIT_DAYS_BACK, n + 1));
  }

  const relWeeksMatch = q.match(/(?:最近|过去|前)?\s*(\d+|[一二两三四五六七八九十]{1,2})\s*个?(?:周|星期|礼拜)/);
  if (relWeeksMatch?.[1]) {
    const n = parseChineseCount(relWeeksMatch[1]);
    if (n !== undefined && n > 0) bump(Math.min(MAX_EXPLICIT_DAYS_BACK, n * 7 + 2));
  }

  const relMonthsMatch = q.match(/(?:最近|过去|前)?\s*(\d+|[一二两三四五六七八九十]{1,2})\s*个?月/);
  if (relMonthsMatch?.[1]) {
    const n = parseChineseCount(relMonthsMatch[1]);
    if (n !== undefined && n > 0) bump(Math.min(MAX_EXPLICIT_DAYS_BACK, n * 31 + 3));
  }

  const relYearsMatch = q.match(/(?:最近|过去|前)?\s*(\d+|[一二两三四五六七八九十]{1,2})\s*年/);
  if (relYearsMatch?.[1]) {
    const n = parseChineseCount(relYearsMatch[1]);
    if (n !== undefined && n > 0) bump(Math.min(MAX_EXPLICIT_DAYS_BACK, n * 366 + 7));
  }

  return matched;
}

function extractRecallKeywords(rawQuery: string): string[] {
  if (!rawQuery || rawQuery.trim().length === 0) return [];
  let cleaned = rawQuery
    .toLowerCase()
    .replace(/[？?！!。，,、；;：:“”"‘’'（）()【】[\]《》<>—…·~～/\\]+/g, " ");

  const timePatterns: RegExp[] = [
    /\b\d{4}-\d{1,2}-\d{1,2}\b/g,
    /\b20\d{2}\s*年/g,
    /(?:最近|过去|前)?\s*(?:\d+|[一二两三四五六七八九十]{1,2})\s*(?:个?(?:小时|钟头|月|星期|礼拜)|天|日|周|年|分钟)(?:前|内|里|以来)?/g,
    /(?:上上个?周|上个?(?:周|星期|礼拜)|这周|本周|这个?(?:星期|礼拜)|上个?月|这个?月|本月|今年|去年|前年|上一年)/g,
    /(?:大前天|前天|昨天|昨日|今天|今日|刚才|刚刚|方才|昨晚|今早|前几天|这几天|那几天|那天|最近|近期|之前|以前)/g,
    /\b(?:yesterday|today|just\s+now|recently|last\s+(?:week|month|year)|this\s+(?:week|month|year))\b/g,
  ];
  for (const pat of timePatterns) cleaned = cleaned.replace(pat, " ");

  const metaPatterns: RegExp[] = [
    /你?还记得吗|记不记得|你?记得吗|你?知道吗|能告诉我吗|帮我(?:查一下|查查|看看|找一下|找找|回忆一下|回顾一下|总结一下)/g,
    /在(?:微信|飞书|网页端?|web_?ui|web端?|gemini(?:\s*app|_app)?)(?:里|上|中|那边|这边)?/gi,
    /(?:我们|咱们|咱俩|我和你|你和我|我跟你|你跟我|我没|我|你)\s*(?:都|一共|总共)?\s*(?:聊|说|讲|讨论|谈|提到?|问|发|写)(?:了|过|的)?(?:些什么|什么|些啥|啥)?/g,
    /(?:聊|说|讲|讨论|谈|提到?|问)(?:了|过)(?:些什么|什么|些啥|啥)/g,
    /(?:聊|说|讲|讨论|谈|提到?)(?:了|过|的)/g,
    /(?:聊天记录|对话记录|历史对话|历史记录|历史消息|聊天内容|对话内容|消息记录)/g,
  ];
  for (const pat of metaPatterns) cleaned = cleaned.replace(pat, " ");

  const seen = new Set<string>();
  const out: string[] = [];
  for (const rawTok of cleaned.split(/\s+/)) {
    const tok = rawTok
      .replace(/^(?:关于|有关)+/, "")
      .replace(/(?:的事情|的问题|的内容|的记录|的对话|吗|呢|啊|呀|吧)+$/, "")
      .trim();
    if (tok && !STOP_WORDS.has(tok) && !seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  }
  return out;
}

function extractCjkBigrams(token: string): string[] {
  const cjkRuns = token.match(/[\u4e00-\u9fff]{4,}/g);
  if (!cjkRuns) return [];
  const bigrams: string[] = [];
  const seen = new Set<string>();
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length - 1; i += 1) {
      const bg = run.slice(i, i + 2);
      if (!seen.has(bg)) {
        seen.add(bg);
        bigrams.push(bg);
      }
    }
  }
  return bigrams;
}

function scoreTurnAgainstKeywords(content: string, keywords: string[]): number {
  if (keywords.length === 0) return 1;
  const lower = content.toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    if (lower.includes(kw)) {
      score += 3;
      continue;
    }
    const bigrams = extractCjkBigrams(kw);
    if (bigrams.length >= 3) {
      let hits = 0;
      for (const bg of bigrams) if (lower.includes(bg)) hits += 1;
      if (hits >= 2) score += hits * 0.8;
    }
  }
  return score;
}

function buildFtsMatchExpressionForKeywords(keywords: readonly string[]): {
  ftsExpr: string | undefined;
  needsLikeFallback: boolean;
} {
  const keywordClauses: string[] = [];
  let needsLikeFallback = false;

  for (const rawKw of keywords) {
    const kw = rawKw.toLowerCase().trim();
    if (!kw) continue;
    const subParts: string[] = [];

    const latinRuns = kw.match(/[a-z0-9_]+/g);
    if (latinRuns) {
      for (const w of latinRuns) {
        const esc = w.replace(/"/g, '""');
        subParts.push(w.length >= 3 ? `"${esc}"*` : `"${esc}"`);
      }
    }

    const cjkRuns = kw.match(/[\u4e00-\u9fff]+/g);
    if (cjkRuns) {
      for (const run of cjkRuns) {
        if (run.length === 1) {
          needsLikeFallback = true;
          subParts.push(`"${run}"`);
        } else if (run.length <= 3) {
          const bgs: string[] = [];
          for (let i = 0; i < run.length - 1; i += 1) {
            bgs.push(`"${run.slice(i, i + 2)}"`);
          }
          subParts.push(bgs.length === 1 ? bgs[0]! : `(${bgs.join(" AND ")})`);
        } else {
          const bgs: string[] = [];
          for (let i = 0; i < run.length - 1; i += 1) {
            bgs.push(`"${run.slice(i, i + 2)}"`);
          }
          subParts.push(`(${bgs.join(" OR ")})`);
        }
      }
    }

    if (subParts.length > 0) {
      keywordClauses.push(subParts.length === 1 ? subParts[0]! : `(${subParts.join(" AND ")})`);
    } else {
      needsLikeFallback = true;
    }
  }

  return {
    ftsExpr: keywordClauses.length > 0 ? keywordClauses.join(" OR ") : undefined,
    needsLikeFallback,
  };
}

function clipSnippet(redactedText: string, maxLen = MAX_SNIPPET_CHARS): string {
  const normalized = redactedText.trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 3)}...`;
}

function selectTimeBrowseSlice(
  mergedTurns: InternalTurn[],
  limit: number,
  rawQuery: string,
  nowMs: number,
): InternalTurn[] {
  if (mergedTurns.length <= limit) return mergedTurns;
  const q = rawQuery.trim().toLowerCase();
  if ((q.includes("昨天") || q.includes("昨日") || /\byesterday\b/.test(q)) && !q.includes("今天")) {
    const focusStartMs = nowMs - 2 * DAY_MS;
    const focusEndMs = nowMs - 10 * HOUR_MS;
    const focused = mergedTurns.filter((t) => t.createdAtMs >= focusStartMs && t.createdAtMs <= focusEndMs);
    if (focused.length >= limit) return focused.slice(-limit);
    if (focused.length > 0) {
      const set = new Set(focused);
      const rest = mergedTurns.filter((t) => !set.has(t)).slice(-(limit - focused.length));
      return [...focused, ...rest].sort((a, b) => a.createdAtMs - b.createdAtMs || a.seq - b.seq);
    }
  }
  return mergedTurns.slice(-limit);
}

function expandPairedContextIndices(turns: readonly InternalTurn[], hitIndices: ReadonlySet<number>): number[] {
  const expanded = new Set<number>(hitIndices);
  for (const idx of hitIndices) {
    const cur = turns[idx];
    if (!cur) continue;
    if (cur.role === "user" && idx + 1 < turns.length) {
      const nxt = turns[idx + 1]!;
      if (
        nxt.conversationKey === cur.conversationKey &&
        nxt.role === "assistant" &&
        nxt.createdAtMs - cur.createdAtMs <= PAIR_CONTEXT_MAX_GAP_MS
      ) {
        expanded.add(idx + 1);
      }
    } else if (cur.role === "assistant" && idx - 1 >= 0) {
      const prv = turns[idx - 1]!;
      if (
        prv.conversationKey === cur.conversationKey &&
        prv.role === "user" &&
        cur.createdAtMs - prv.createdAtMs <= PAIR_CONTEXT_MAX_GAP_MS
      ) {
        expanded.add(idx - 1);
      }
    }
  }
  return Array.from(expanded).sort((a, b) => a - b);
}

function rowToInternalTurn(wt: TranscriptTurnRow, seqOffset = 0): InternalTurn {
  const primaryEpId =
    wt.episode_id ||
    buildEpisodeAnchorId({
      channel: wt.channel,
      createdAtMs: wt.created_at_ms,
      content: wt.content,
    });
  const altSet = new Set<string>();
  altSet.add(
    buildEpisodeAnchorId({
      channel: wt.channel,
      createdAtMs: wt.created_at_ms,
      content: wt.content,
    }),
  );
  if (wt.channel === "web_ui") {
    altSet.add(
      buildEpisodeAnchorId({
        channel: "web",
        createdAtMs: wt.created_at_ms,
        content: wt.content,
      }),
    );
  }
  altSet.delete(primaryEpId);
  return {
    conversationKey: `${wt.channel}:${wt.peer_id}`,
    channel: wt.channel,
    peerId: wt.peer_id,
    role: wt.role,
    content: wt.content,
    rawContent: wt.content,
    createdAtMs: wt.created_at_ms,
    seq: seqOffset + wt.seq,
    episodeId: primaryEpId,
    ...(altSet.size > 0 ? { altEpisodeIds: Array.from(altSet) } : {}),
  };
}

export class ChatTranscriptRecallService {
  private readonly dataDir: string;
  private readonly explicitDb: DatabaseSync | undefined;
  private readonly getDbFn: (() => DatabaseSync | undefined) | undefined;
  private readonly nowMsFn: () => number;
  private attachedAtlas?: AtlasTranscriptDbPort;
  private ownedAtlasDb?: DatabaseSync;
  private ftsEnabled = false;
  private schemaInitializedForDb?: DatabaseSync;

  constructor(options: ChatTranscriptRecallServiceOptions) {
    this.dataDir = options.dataDir;
    this.explicitDb = options.db;
    this.getDbFn = options.getDb;
    this.nowMsFn = options.nowMs ?? (() => Date.now());
    if (options.atlas) {
      this.attachAtlas(options.atlas);
    }
  }

  attachAtlas(atlas: AtlasTranscriptDbPort): void {
    if (this.ownedAtlasDb && this.ownedAtlasDb !== atlas.getDatabaseHandle()) {
      try {
        this.ownedAtlasDb.close();
      } catch {
        /* ignore close errors */
      }
      this.ownedAtlasDb = undefined;
    }
    this.attachedAtlas = atlas;
    this.schemaInitializedForDb = undefined;
  }

  close(): void {
    this.attachedAtlas = undefined;
    this.schemaInitializedForDb = undefined;
    if (this.ownedAtlasDb) {
      try {
        this.ownedAtlasDb.close();
      } catch {
        /* ignore close errors */
      }
      this.ownedAtlasDb = undefined;
    }
  }

  getWebTurnsFilePath(): string {
    return path.join(this.dataDir, "sugent-stewardship", "steward-web-turns.jsonl");
  }

  getTranscriptDbPath(): string {
    if (this.attachedAtlas) {
      return this.attachedAtlas.getDatabasePath();
    }
    return path.join(this.dataDir, "sugent-stewardship", "atlas", "atlas.db");
  }

  private resolveDb(): DatabaseSync | undefined {
    return this.explicitDb ?? this.getDbFn?.();
  }

  private resolveTranscriptDb(): { db: DatabaseSync; dbPath: string; ftsEnabled: boolean } {
    let db: DatabaseSync;
    let dbPath: string;

    if (this.attachedAtlas) {
      db = this.attachedAtlas.getDatabaseHandle();
      dbPath = this.attachedAtlas.getDatabasePath();
    } else {
      dbPath = this.getTranscriptDbPath();
      if (!this.ownedAtlasDb) {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
        this.ownedAtlasDb = new DatabaseSync(dbPath);
        this.ownedAtlasDb.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
        try {
          fs.chmodSync(dbPath, 0o600);
        } catch {
          /* ignore non-posix fs */
        }
      }
      db = this.ownedAtlasDb;
    }

    if (this.schemaInitializedForDb !== db) {
      this.ftsEnabled = ensureTranscriptTurnsSchema(db);
      this.schemaInitializedForDb = db;
    }

    const legacyJsonl = this.getWebTurnsFilePath();
    if (dbPath !== ":memory:" && fs.existsSync(legacyJsonl)) {
      streamMigrateWebTurnsJsonlToSqlite({
        db,
        jsonlPath: legacyJsonl,
        ftsEnabled: this.ftsEnabled,
      });
    }

    return { db, dbPath, ftsEnabled: this.ftsEnabled };
  }

  private findDuplicateInSqlite(
    channel: string,
    role: TranscriptRole,
    rawContent: string,
    createdAtMs: number,
  ): { duplicated: boolean; episodeId?: string } {
    if (channel === "gemini_app") return { duplicated: false };
    const db = this.resolveDb();
    if (!db) return { duplicated: false };
    try {
      const dbChannel = channel === "web_ui" ? "web" : channel;
      const row = db
        .prepare(
          `SELECT m.id, m.created_at, c.channel FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
           WHERE c.channel = ? AND m.role = ? AND m.content = ?
             AND ABS(m.created_at - ?) <= ?
           LIMIT 1`,
        )
        .get(dbChannel, role, rawContent, createdAtMs, DEDUP_WINDOW_MS) as
        | { id?: number; created_at?: number; channel?: string }
        | undefined;
      if (row?.id) {
        const resolvedCh = row.channel ?? dbChannel;
        const resolvedTs = typeof row.created_at === "number" ? row.created_at : createdAtMs;
        return {
          duplicated: true,
          episodeId: buildEpisodeAnchorId({
            channel: resolvedCh,
            createdAtMs: resolvedTs,
            content: rawContent,
          }),
        };
      }
      return { duplicated: false };
    } catch {
      return { duplicated: false };
    }
  }

  recordDirectStewardTurn(input: DirectStewardTurnInput): DirectStewardTurnRecordResult {
    const { db, dbPath, ftsEnabled } = this.resolveTranscriptDb();
    const rawContent = String(input.content ?? "").trim();
    if (!rawContent) {
      return { recorded: false, deduplicated: false, filePath: dbPath };
    }
    const createdAtMs = Math.trunc(input.createdAtMs ?? this.nowMsFn());
    const channel = String(input.channel ?? "web_ui").trim().toLowerCase() || "web_ui";
    const peerId = String(input.peerId ?? "owner").trim() || "owner";
    const episodeId = buildEpisodeAnchorId({ channel, createdAtMs, content: rawContent });

    const dup = this.findDuplicateInSqlite(channel, input.role, rawContent, createdAtMs);
    if (dup.duplicated) {
      return {
        recorded: false,
        deduplicated: true,
        filePath: dbPath,
        episodeId: dup.episodeId ?? episodeId,
      };
    }

    const { cleaned } = sanitizeTranscriptTurnContent(rawContent);
    const content = redactTranscriptSecrets(cleaned).trim();
    if (!content) {
      return { recorded: false, deduplicated: false, filePath: dbPath };
    }
    const turnKey = `${channel}:${episodeId}:${input.role}`;
    const res = db
      .prepare(
        `INSERT OR IGNORE INTO transcript_turns
          (turn_key, channel, peer_id, role, content, created_at_ms, episode_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(turnKey, channel, peerId, input.role, content, createdAtMs, episodeId);

    if (res.changes === 0) {
      return {
        recorded: false,
        deduplicated: true,
        filePath: dbPath,
        episodeId,
      };
    }

    if (ftsEnabled) {
      db.prepare("INSERT INTO transcript_turns_fts (rowid, search_tokens) VALUES (?, ?)").run(
        res.lastInsertRowid,
        tokenizeTranscriptForFts(content),
      );
    }

    return { recorded: true, deduplicated: false, filePath: dbPath, episodeId };
  }

  recordDirectStewardTurnsBatch(inputs: ReadonlyArray<DirectStewardTurnInput>): DirectStewardTurnRecordResult[] {
    if (inputs.length === 0) return [];
    const { db, dbPath, ftsEnabled } = this.resolveTranscriptDb();
    const insertTurnStmt = db.prepare(
      `INSERT OR IGNORE INTO transcript_turns
        (turn_key, channel, peer_id, role, content, created_at_ms, episode_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertFtsStmt = ftsEnabled
      ? db.prepare("INSERT INTO transcript_turns_fts (rowid, search_tokens) VALUES (?, ?)")
      : undefined;

    const results: DirectStewardTurnRecordResult[] = [];
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const input of inputs) {
        const rawContent = String(input.content ?? "").trim();
        if (!rawContent) {
          results.push({ recorded: false, deduplicated: false, filePath: dbPath });
          continue;
        }
        const createdAtMs = Math.trunc(input.createdAtMs ?? this.nowMsFn());
        const channel = String(input.channel ?? "web_ui").trim().toLowerCase() || "web_ui";
        const peerId = String(input.peerId ?? "owner").trim() || "owner";
        const episodeId = buildEpisodeAnchorId({ channel, createdAtMs, content: rawContent });

        const dup = this.findDuplicateInSqlite(channel, input.role, rawContent, createdAtMs);
        if (dup.duplicated) {
          results.push({
            recorded: false,
            deduplicated: true,
            filePath: dbPath,
            episodeId: dup.episodeId ?? episodeId,
          });
          continue;
        }

        const { cleaned } = sanitizeTranscriptTurnContent(rawContent);
        const content = redactTranscriptSecrets(cleaned).trim();
        if (!content) {
          results.push({ recorded: false, deduplicated: false, filePath: dbPath });
          continue;
        }

        const turnKey = `${channel}:${episodeId}:${input.role}`;
        const res = insertTurnStmt.run(turnKey, channel, peerId, input.role, content, createdAtMs, episodeId);
        if (res.changes === 0) {
          results.push({
            recorded: false,
            deduplicated: true,
            filePath: dbPath,
            episodeId,
          });
          continue;
        }
        if (insertFtsStmt) {
          insertFtsStmt.run(res.lastInsertRowid, tokenizeTranscriptForFts(content));
        }
        results.push({ recorded: true, deduplicated: false, filePath: dbPath, episodeId });
      }
      db.exec("COMMIT");
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        /* ignore rollback error */
      }
      throw err;
    }

    return results;
  }

  hydrateRecentPeerHistory(input: HydrateRecentPeerHistoryInput): HydratedPeerTurn[] {
    const channel = input.channel.trim().toLowerCase();
    const peerId = input.peerId.trim();
    const maxMessages = Math.max(2, input.maxMessages ?? DEFAULT_HYDRATE_MAX_MESSAGES);
    const maxChars = Math.max(500, input.maxChars ?? DEFAULT_HYDRATE_MAX_CHARS);

    let candidates: Array<{ role: TranscriptRole; content: string; createdAtMs: number; seq: number }> = [];
    if (channel === "web_ui" || channel === "gemini_app") {
      const { db } = this.resolveTranscriptDb();
      const rows = peerId
        ? (db
            .prepare(
              `SELECT seq, role, content, created_at_ms
               FROM transcript_turns
               WHERE channel = ? AND peer_id = ?
               ORDER BY created_at_ms DESC, seq DESC
               LIMIT ?`,
            )
            .all(channel, peerId, maxMessages * 2) as Array<{
            seq: number;
            role: TranscriptRole;
            content: string;
            created_at_ms: number;
          }>)
        : (db
            .prepare(
              `SELECT seq, role, content, created_at_ms
               FROM transcript_turns
               WHERE channel = ?
               ORDER BY created_at_ms DESC, seq DESC
               LIMIT ?`,
            )
            .all(channel, maxMessages * 2) as Array<{
            seq: number;
            role: TranscriptRole;
            content: string;
            created_at_ms: number;
          }>);
      candidates = rows.reverse().map((r) => ({
        role: r.role,
        content: r.content,
        createdAtMs: r.created_at_ms,
        seq: r.seq,
      }));
    } else {
      const db = this.resolveDb();
      if (db && peerId) {
        try {
          const rows = db
            .prepare(
              `SELECT m.id, m.role, m.content, m.created_at
               FROM messages m
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.channel = ? AND c.peer_id = ? AND c.kind != 'group'
                 AND m.role IN ('user', 'assistant')
               ORDER BY m.created_at DESC, m.id DESC
               LIMIT ?`,
            )
            .all(channel, peerId, maxMessages * 2) as Array<{
            id: number;
            role: TranscriptRole;
            content: string;
            created_at: number;
          }>;
          candidates = rows
            .reverse()
            .map((r) => ({
              role: r.role,
              content: redactTranscriptSecrets(r.content),
              createdAtMs: r.created_at,
              seq: r.id,
            }));
        } catch {
          candidates = [];
        }
      }
    }

    const bounded: HydratedPeerTurn[] = [];
    let chars = 0;
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      const item = candidates[i]!;
      if (!item.content.trim()) continue;
      if (bounded.length >= maxMessages) break;
      if (chars + item.content.length > maxChars && bounded.length > 0) break;
      bounded.unshift({ role: item.role, content: item.content });
      chars += item.content.length;
    }

    while (bounded.length > 0 && bounded[0]?.role !== "user") {
      bounded.shift();
    }
    return bounded;
  }

  private resolveOwnerPeers(db: DatabaseSync): { hasAnyOwnerConfig: boolean; allowedByChannel: Map<string, Set<string>> } {
    const allowedByChannel = new Map<string, Set<string>>();
    let hasAnyOwnerConfig = false;
    const addPeer = (ch: string, peer: string) => {
      if (!peer) return;
      hasAnyOwnerConfig = true;
      let set = allowedByChannel.get(ch);
      if (!set) {
        set = new Set();
        allowedByChannel.set(ch, set);
      }
      set.add(peer);
    };

    try {
      const wxRows = db
        .prepare("SELECT owner_user_id FROM weixin_accounts WHERE owner_user_id != ''")
        .all() as Array<{ owner_user_id: string }>;
      for (const r of wxRows) addPeer("weixin", r.owner_user_id);
    } catch {
      // table may not exist
    }

    try {
      const accRows = db
        .prepare("SELECT channel, peer_id FROM access WHERE status = 'owner' AND peer_id != ''")
        .all() as Array<{ channel: string; peer_id: string }>;
      for (const r of accRows) addPeer(r.channel, r.peer_id);
    } catch {
      // table may not exist
    }

    return { hasAnyOwnerConfig, allowedByChannel };
  }

  private collectHostSqliteTurns(params: {
    startMs: number;
    endMs: number;
    channelFilter: RecallChannelFilter;
    ownerOnly: boolean;
    allowWebChannelAlias?: boolean;
  }): InternalTurn[] {
    const { startMs, endMs, channelFilter, ownerOnly, allowWebChannelAlias } = params;
    const turns: InternalTurn[] = [];
    let seqCounter = 0;

    const db = this.resolveDb();
    const shouldQuerySqlite =
      channelFilter !== "gemini_app" && (channelFilter !== "web_ui" || Boolean(allowWebChannelAlias));
    if (!db || !shouldQuerySqlite) return turns;

    try {
      const ownerInfo = ownerOnly
        ? this.resolveOwnerPeers(db)
        : { hasAnyOwnerConfig: false, allowedByChannel: new Map<string, Set<string>>() };
      const rows = db
        .prepare(
          `SELECT m.id, m.conversation_id, m.role, m.content, m.created_at, c.channel, c.peer_id, c.kind
           FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
           WHERE m.created_at >= ? AND m.created_at <= ?
             AND c.kind != 'group'
             AND m.role IN ('user', 'assistant')
           ORDER BY m.created_at ASC, m.id ASC`,
        )
        .all(startMs, endMs) as Array<{
        id: number;
        conversation_id: string;
        role: TranscriptRole;
        content: string;
        created_at: number;
        channel: string;
        peer_id: string;
        kind: string;
      }>;

      for (const r of rows) {
        if (channelFilter !== "all") {
          const channelMatches =
            r.channel === channelFilter ||
            (channelFilter === "weixin" && r.channel === "wechat_envoy") ||
            (Boolean(allowWebChannelAlias) && channelFilter === "web_ui" && r.channel === "web");
          if (!channelMatches) continue;
        }
        if (ownerOnly && r.channel !== "web" && ownerInfo.hasAnyOwnerConfig) {
          const allowedPeers = ownerInfo.allowedByChannel.get(r.channel);
          if (!allowedPeers?.has(r.peer_id)) continue;
        }
        const redacted = redactTranscriptSecrets(r.content);
        if (!redacted.trim()) continue;
        seqCounter += 1;
        const rawTrimmed = r.content.trim();
        const primaryEpId = buildEpisodeAnchorId({
          channel: r.channel,
          createdAtMs: r.created_at,
          content: rawTrimmed,
        });
        const altSet = new Set<string>();
        altSet.add(
          buildEpisodeAnchorId({
            channel: r.channel,
            createdAtMs: r.created_at,
            content: r.content,
          }),
        );
        altSet.add(
          buildEpisodeAnchorId({
            channel: r.channel,
            createdAtMs: r.created_at,
            content: redacted,
          }),
        );
        if (r.channel === "web") {
          altSet.add(
            buildEpisodeAnchorId({
              channel: "web_ui",
              createdAtMs: r.created_at,
              content: rawTrimmed,
            }),
          );
        }
        altSet.delete(primaryEpId);
        turns.push({
          conversationKey: r.conversation_id,
          channel: r.channel,
          peerId: r.peer_id,
          role: r.role,
          content: redacted,
          rawContent: r.content,
          createdAtMs: r.created_at,
          seq: seqCounter,
          episodeId: primaryEpId,
          ...(altSet.size > 0 ? { altEpisodeIds: Array.from(altSet) } : {}),
        });
      }
    } catch {
      // ignore missing tables
    }

    return turns;
  }

  private buildChannelSqlPredicate(
    channelFilter: RecallChannelFilter,
    allowWebChannelAlias?: boolean,
  ): { clause: string; args: string[] } | undefined {
    if (channelFilter === "all") return { clause: "", args: [] };
    if (channelFilter === "web") {
      return { clause: "AND t.channel IN (?, ?)", args: ["web", "web_ui"] };
    }
    if (channelFilter === "web_ui") {
      return allowWebChannelAlias
        ? { clause: "AND t.channel IN (?, ?)", args: ["web_ui", "web"] }
        : { clause: "AND t.channel = ?", args: ["web_ui"] };
    }
    if (channelFilter === "weixin") {
      return { clause: "AND t.channel IN (?, ?)", args: ["weixin", "wechat_envoy"] };
    }
    if (channelFilter === "gemini_app") {
      return { clause: "AND t.channel = ?", args: ["gemini_app"] };
    }
    // Direct turns recorded under feishu / etc.
    return { clause: "AND t.channel = ?", args: [channelFilter] };
  }

  private queryTranscriptTurnsByWindow(params: {
    startMs: number;
    endMs: number;
    channelFilter: RecallChannelFilter;
    allowWebChannelAlias?: boolean;
    maxRows: number;
  }): InternalTurn[] {
    const { db } = this.resolveTranscriptDb();
    const chPred = this.buildChannelSqlPredicate(params.channelFilter, params.allowWebChannelAlias);
    if (!chPred) return [];
    const rows = db
      .prepare(
        `SELECT t.seq, t.channel, t.peer_id, t.role, t.content, t.created_at_ms, t.episode_id
         FROM transcript_turns t
         WHERE t.created_at_ms >= ? AND t.created_at_ms <= ?
           ${chPred.clause}
         ORDER BY t.created_at_ms DESC, t.seq DESC
         LIMIT ?`,
      )
      .all(params.startMs, params.endMs, ...chPred.args, params.maxRows) as unknown as TranscriptTurnRow[];
    return rows.reverse().map((r) => rowToInternalTurn(r, 1_000_000));
  }

  private queryTranscriptTurnsByKeywords(params: {
    keywords: string[];
    startMs: number;
    endMs: number;
    channelFilter: RecallChannelFilter;
    allowWebChannelAlias?: boolean;
  }): InternalTurn[] {
    const { db, ftsEnabled } = this.resolveTranscriptDb();
    const chPred = this.buildChannelSqlPredicate(params.channelFilter, params.allowWebChannelAlias);
    if (!chPred) return [];

    let candidateRows: TranscriptTurnRow[] = [];
    const { ftsExpr, needsLikeFallback } = buildFtsMatchExpressionForKeywords(params.keywords);

    if (ftsEnabled && ftsExpr) {
      try {
        candidateRows = db
          .prepare(
            `SELECT t.seq, t.channel, t.peer_id, t.role, t.content, t.created_at_ms, t.episode_id
             FROM transcript_turns_fts f
             JOIN transcript_turns t ON t.seq = f.rowid
             WHERE transcript_turns_fts MATCH ?
               AND t.created_at_ms >= ? AND t.created_at_ms <= ?
               ${chPred.clause}
             ORDER BY bm25(transcript_turns_fts) ASC, t.created_at_ms DESC
             LIMIT ?`,
          )
          .all(ftsExpr, params.startMs, params.endMs, ...chPred.args, FTS_CANDIDATE_LIMIT) as unknown as TranscriptTurnRow[];
      } catch {
        candidateRows = [];
      }
    }

    if (candidateRows.length === 0 || needsLikeFallback) {
      const likeClauses = params.keywords.map(() => "lower(t.content) LIKE ?");
      const likeArgs = params.keywords.map((kw) => `%${kw.toLowerCase()}%`);
      if (likeClauses.length > 0) {
        const fallbackRows = db
          .prepare(
            `SELECT t.seq, t.channel, t.peer_id, t.role, t.content, t.created_at_ms, t.episode_id
             FROM transcript_turns t
             WHERE t.created_at_ms >= ? AND t.created_at_ms <= ?
               ${chPred.clause}
               AND (${likeClauses.join(" OR ")})
             ORDER BY t.created_at_ms DESC, t.seq DESC
             LIMIT ?`,
          )
          .all(params.startMs, params.endMs, ...chPred.args, ...likeArgs, FTS_CANDIDATE_LIMIT) as unknown as TranscriptTurnRow[];
        const bySeq = new Map<number, TranscriptTurnRow>();
        for (const r of candidateRows) bySeq.set(r.seq, r);
        for (const r of fallbackRows) bySeq.set(r.seq, r);
        candidateRows = Array.from(bySeq.values());
      }
    }

    const hitRows = candidateRows.filter((r) => scoreTurnAgainstKeywords(r.content, params.keywords) > 0);
    if (hitRows.length === 0) return [];

    // Sort hits chronologically and expand paired user<->assistant context for the latest slice without full-table scan
    hitRows.sort((a, b) => a.created_at_ms - b.created_at_ms || a.seq - b.seq);
    const expandedBySeq = new Map<number, TranscriptTurnRow>();
    for (const r of hitRows) {
      expandedBySeq.set(r.seq, r);
    }

    const pairTargetSlice = hitRows.slice(-MAX_RECALL_LIMIT * 2);
    const nextAssistantStmt = db.prepare(
      `SELECT seq, channel, peer_id, role, content, created_at_ms, episode_id
       FROM transcript_turns
       WHERE channel = ? AND peer_id = ?
         AND created_at_ms >= ? AND created_at_ms <= ?
         AND seq > ?
       ORDER BY created_at_ms ASC, seq ASC
       LIMIT 1`,
    );
    const prevUserStmt = db.prepare(
      `SELECT seq, channel, peer_id, role, content, created_at_ms, episode_id
       FROM transcript_turns
       WHERE channel = ? AND peer_id = ?
         AND created_at_ms <= ? AND created_at_ms >= ?
         AND seq < ?
       ORDER BY created_at_ms DESC, seq DESC
       LIMIT 1`,
    );

    for (const hit of pairTargetSlice) {
      if (hit.role === "user") {
        const nxt = nextAssistantStmt.get(
          hit.channel,
          hit.peer_id,
          hit.created_at_ms,
          hit.created_at_ms + PAIR_CONTEXT_MAX_GAP_MS,
          hit.seq,
        ) as TranscriptTurnRow | undefined;
        if (nxt && nxt.role === "assistant") {
          expandedBySeq.set(nxt.seq, nxt);
        }
      } else if (hit.role === "assistant") {
        const prv = prevUserStmt.get(
          hit.channel,
          hit.peer_id,
          hit.created_at_ms,
          hit.created_at_ms - PAIR_CONTEXT_MAX_GAP_MS,
          hit.seq,
        ) as TranscriptTurnRow | undefined;
        if (prv && prv.role === "user") {
          expandedBySeq.set(prv.seq, prv);
        }
      }
    }

    return Array.from(expandedBySeq.values())
      .sort((a, b) => a.created_at_ms - b.created_at_ms || a.seq - b.seq)
      .map((r) => rowToInternalTurn(r, 1_000_000));
  }

  private turnToRecallItem(t: InternalTurn): ChatHistoryRecallItem {
    const iso = new Date(t.createdAtMs).toISOString();
    return {
      atIso: iso,
      dateKey: iso.slice(0, 10),
      channel: t.channel,
      role: t.role,
      snippet: clipSnippet(t.content),
      episodeId: t.episodeId,
    };
  }

  recallChatHistory(input: RecallChatHistoryInput = {}): ChatHistoryRecallResult {
    const nowMs = input.nowMs ?? this.nowMsFn();
    const rawQuery = String(input.query ?? "").trim();
    const ownerOnly = input.ownerOnly !== false;
    const channelFilter: RecallChannelFilter = input.channel ?? "all";
    const limit = Math.min(MAX_RECALL_LIMIT, Math.max(1, input.limit ?? DEFAULT_RECALL_LIMIT));
    const keywords = extractRecallKeywords(rawQuery);

    const explicitTimeDays = resolveExplicitTimeWindowDaysBack(rawQuery, nowMs);
    let startMs: number;
    if (input.sinceIso && Number.isFinite(Date.parse(input.sinceIso))) {
      startMs = Date.parse(input.sinceIso);
    } else if (input.daysBack !== undefined && Number.isFinite(input.daysBack)) {
      startMs = nowMs - Math.min(MAX_EXPLICIT_DAYS_BACK, Math.max(1, input.daysBack)) * DAY_MS;
    } else if (explicitTimeDays !== undefined) {
      startMs = nowMs - explicitTimeDays * DAY_MS;
    } else if (keywords.length > 0) {
      // 含明确检索关键词且未指定窄时间窗时，直查 FTS5 全量跨年历史（不再受 3 天默认窗与 365 天上限截断）
      startMs = 0;
    } else {
      startMs = nowMs - DEFAULT_RECALL_DAYS_BACK * DAY_MS;
    }

    const endMs =
      input.untilIso && Number.isFinite(Date.parse(input.untilIso))
        ? Date.parse(input.untilIso)
        : nowMs + 60_000;

    const hostTurns = this.collectHostSqliteTurns({
      startMs,
      endMs,
      channelFilter,
      ownerOnly,
    });

    let matchedTurns: InternalTurn[] = [];
    if (keywords.length === 0) {
      const directTurns = this.queryTranscriptTurnsByWindow({
        startMs,
        endMs,
        channelFilter,
        maxRows: Math.max(200, limit * 6),
      });
      matchedTurns = [...hostTurns, ...directTurns].sort(
        (a, b) => a.createdAtMs - b.createdAtMs || a.seq - b.seq,
      );
    } else {
      const hostHitIndices = new Set<number>();
      for (let i = 0; i < hostTurns.length; i += 1) {
        if (scoreTurnAgainstKeywords(hostTurns[i]!.content, keywords) > 0) {
          hostHitIndices.add(i);
        }
      }
      const matchedHost = expandPairedContextIndices(hostTurns, hostHitIndices).map((idx) => hostTurns[idx]!);
      const matchedDirect = this.queryTranscriptTurnsByKeywords({
        keywords,
        startMs,
        endMs,
        channelFilter,
      });
      matchedTurns = [...matchedHost, ...matchedDirect].sort(
        (a, b) => a.createdAtMs - b.createdAtMs || a.seq - b.seq,
      );
    }

    const totalMatched = matchedTurns.length;
    const sliced =
      keywords.length === 0
        ? selectTimeBrowseSlice(matchedTurns, limit, rawQuery, nowMs)
        : matchedTurns.slice(-limit);

    const channelsCovered = Array.from(new Set(matchedTurns.map((t) => t.channel)));
    const items: ChatHistoryRecallItem[] = sliced.map((t) => this.turnToRecallItem(t));
    const effectiveStartMs =
      startMs === 0 && matchedTurns.length > 0 ? matchedTurns[0]!.createdAtMs : startMs;

    return {
      ok: true,
      windowStartIso: new Date(effectiveStartMs).toISOString(),
      windowEndIso: new Date(endMs).toISOString(),
      totalMatched,
      channelsCovered,
      items,
    };
  }

  lookupEpisodeContext(input: LookupEpisodeContextInput): LookupEpisodeContextResult {
    if (input.callerPrincipal !== undefined && input.callerPrincipal !== "owner:M") {
      return { allowed: false, items: [] };
    }

    const targetEpId = input.episodeId?.trim() || undefined;
    const epParts = targetEpId?.match(/^ep:([^:]+):(\d+):([0-9a-f]{6,64})$/i);
    const epTimestampMs = epParts?.[2] ? Number(epParts[2]) : undefined;
    const parsedAtMs =
      input.atIso && Number.isFinite(Date.parse(input.atIso)) ? Date.parse(input.atIso) : undefined;
    let centerMs =
      parsedAtMs ?? (epTimestampMs !== undefined && Number.isFinite(epTimestampMs) ? epTimestampMs : undefined);
    const windowMs = Math.max(1, input.windowMinutes ?? 15) * 60_000;
    const queryHint = String(input.queryHint ?? "").trim();

    if (centerMs === undefined && !targetEpId && !queryHint) {
      return { allowed: true, items: [] };
    }

    // Resolve non-standard episodeId timestamp via indexed lookup before falling back
    if (centerMs === undefined && targetEpId) {
      const { db } = this.resolveTranscriptDb();
      const epRow = db
        .prepare("SELECT created_at_ms FROM transcript_turns WHERE episode_id = ? LIMIT 1")
        .get(targetEpId) as { created_at_ms?: number } | undefined;
      if (typeof epRow?.created_at_ms === "number") {
        centerMs = epRow.created_at_ms;
      }
    }

    const channelFilter: RecallChannelFilter = input.channel ?? "all";
    if (centerMs === undefined && queryHint) {
      const recalled = this.recallChatHistory({
        query: queryHint,
        channel: channelFilter,
        limit: MAX_RECALL_LIMIT,
        ownerOnly: true,
      });
      return { allowed: true, items: recalled.items };
    }

    const loadRadiusMs = Math.max(windowMs, PAIR_CONTEXT_MAX_GAP_MS) + 60_000;
    const startMs = centerMs !== undefined ? centerMs - loadRadiusMs : 0;
    const endMs = centerMs !== undefined ? centerMs + loadRadiusMs : this.nowMsFn() + DAY_MS;

    const hostTurns = this.collectHostSqliteTurns({
      startMs,
      endMs,
      channelFilter,
      ownerOnly: true,
      allowWebChannelAlias: true,
    });
    const directTurns = this.queryTranscriptTurnsByWindow({
      startMs,
      endMs,
      channelFilter,
      allowWebChannelAlias: true,
      maxRows: 500,
    });
    const turns = [...hostTurns, ...directTurns].sort(
      (a, b) => a.createdAtMs - b.createdAtMs || a.seq - b.seq,
    );

    const hitIndices = new Set<number>();
    if (targetEpId) {
      for (let i = 0; i < turns.length; i += 1) {
        const turn = turns[i]!;
        if (turn.episodeId === targetEpId || turn.altEpisodeIds?.includes(targetEpId)) {
          hitIndices.add(i);
        }
      }
    }

    const shouldFallbackToWindow =
      hitIndices.size === 0 && (!targetEpId || parsedAtMs !== undefined || Boolean(queryHint));
    if (shouldFallbackToWindow) {
      const keywords = extractRecallKeywords(queryHint);
      for (let i = 0; i < turns.length; i += 1) {
        const turn = turns[i]!;
        if (centerMs !== undefined && Math.abs(turn.createdAtMs - centerMs) > windowMs) {
          continue;
        }
        if (keywords.length === 0) {
          hitIndices.add(i);
        } else if (scoreTurnAgainstKeywords(turn.content, keywords) > 0) {
          hitIndices.add(i);
        }
      }
    }

    if (hitIndices.size === 0) {
      return { allowed: true, items: [] };
    }

    const selected = expandPairedContextIndices(turns, hitIndices)
      .slice(-MAX_RECALL_LIMIT)
      .map((idx) => this.turnToRecallItem(turns[idx]!));
    return {
      allowed: true,
      items: selected,
    };
  }
}
