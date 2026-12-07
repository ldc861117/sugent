/**
 * Google Takeout (`My Activity -> Gemini Apps`) 离线历史对话零依赖导入器
 *
 * 支持直接解析：
 * - Takeout `.zip` 归档包（纯内置 `node:zlib` Central Directory 解压，带防 Zip Bomb 字节上限）
 * - 解压后的 `Takeout/` 目录
 * - `MyActivity.json`（兼容 PAM Variant A `details`、Variant B `userInteractions`、经典 `Prompted + safeHtmlItem` 及 `conversations[]`）
 * - `MyActivity.html`（未切换 JSON 格式时的默认 HTML 活动日志兜底）
 *
 * 防踩坑与主权护栏：
 * - 自动识别「错选 Takeout `Gemini` 产品仅导出 Gems 配置」陷阱（返回 `TAKEOUT_GEMS_ONLY_WRONG_SELECTION`）；
 * - 按 `titleUrl` (`/app/c/<id>`) 重组多轮会话并按时间升序排列；
 * - SHA-256 指纹账本幂等去重；全量进入 `ChatTranscriptRecallService` (`channel: "gemini_app"`)，仅高显著性会话写入 `StereoscopicAtlas` (`S1` `llm_inferred`)。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import zlib from "node:zlib";
import { looksSecret } from "../agent/memory.js";
import {
  buildEpisodeAnchorId,
  redactTranscriptSecrets,
  type ChatTranscriptRecallService,
  type DirectStewardTurnInput,
} from "./chat-transcript-recall.js";
import { sealExternalEvent } from "./security-envelope.js";
import type { EnvironmentSourceStore } from "./environment-source-manifest.js";
import type { GraphPlaneId, StereoscopicAtlas } from "./stereoscopic-atlas.js";

type AtlasDeltaInput = Parameters<StereoscopicAtlas["applyDelta"]>[0];
type AtlasNodePatchItem = NonNullable<AtlasDeltaInput["nodes"]>[number];
type AtlasEdgePatchItem = NonNullable<AtlasDeltaInput["edges"]>[number];

const DEFAULT_MAX_ZIP_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;
const MAX_SEALED_ENVELOPES_PER_IMPORT = 50;
const DEFAULT_MAX_ATLAS_SALIENT_NODES = 600;
const MAX_IMPORTED_TURN_CHARS = 16_000;
const DEFAULT_WORKER_TIMEOUT_MS = 45_000;
const SESSION_CLUSTER_GAP_MS = 30 * 60_000;

export interface ParsedGeminiExchange {
  exchangeId: string;
  conversationId: string;
  timestampIso: string;
  timestampMs: number;
  userPrompt: string;
  assistantResponse: string;
  sourceVariant: "details" | "user_interactions" | "safe_html" | "conversations" | "html";
}

export interface ParsedPassiveFootprint {
  recordId: string;
  timestampMs: number;
  inlineText: string;
  originChannel: "youtube" | "google_search" | "google_activity";
}

const PASSIVE_FOOTPRINT_PREFIX_RE =
  /^(?:Watched|Liked|Disliked|Subscribed to|Saved|Visited|Viewed|Searched for|Listened to)(?:[\s\u00a0:：]|$)/i;
const GEMINI_HTML_PROMPT_RE = /^(?:Prompted|Used Gemini Apps\s*[-—:]?\s*|提问[：:\s]*)/i;
const NON_GEMINI_PRODUCT_HEADERS = new Set([
  "youtube",
  "youtube music",
  "youtube and youtube music",
  "search",
  "video search",
  "image search",
  "chrome",
  "google play store",
  "maps",
  "discover",
  "ads",
  "assistant",
]);

export interface ReconstructedGeminiConversation {
  conversationId: string;
  title: string;
  startedAtIso: string;
  endedAtIso: string;
  startedAtMs: number;
  endedAtMs: number;
  exchanges: ParsedGeminiExchange[];
  salient: boolean;
  inferredPlane: GraphPlaneId;
}

export type GeminiTakeoutImportErrorCode =
  | "SOURCE_NOT_FOUND"
  | "TAKEOUT_GEMS_ONLY_WRONG_SELECTION"
  | "NO_GEMINI_ACTIVITY_FOUND"
  | "ZIP_SIZE_LIMIT_EXCEEDED"
  | "INVALID_TAKEOUT_FORMAT"
  | "IMPORT_TIMEOUT";

export interface ImportGeminiTakeoutOptions {
  sourcePath: string;
  dataDir: string;
  atlas: StereoscopicAtlas;
  chatRecall: ChatTranscriptRecallService;
  envSources?: EnvironmentSourceStore;
  dryRun?: boolean;
  maxConversations?: number;
  maxAtlasNodes?: number;
  maxZipUncompressedBytes?: number;
  workerTimeoutMs?: number;
  nowIso?: () => string;
}

export interface ImportGeminiTakeoutResult {
  ok: boolean;
  errorCode?: GeminiTakeoutImportErrorCode;
  remediationZh?: string;
  detectedSourceFiles: string[];
  totalExchangesParsed: number;
  deduplicatedExchanges: number;
  importedExchanges: number;
  reconstructedConversations: number;
  salientAtlasNodesCreated: number;
  coldFootprintsIndexed?: number;
  skippedNonGeminiActivities?: number;
  dryRun: boolean;
  conversationsPreview: Array<{
    conversationId: string;
    title: string;
    turnCount: number;
    startedAtIso: string;
    salient: boolean;
    plane: GraphPlaneId;
  }>;
}

function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

function stripInlineDataUrisLinear(raw: string): string {
  let idx = raw.indexOf(";base64,");
  if (idx < 0) return raw;
  const parts: string[] = [];
  let cursor = 0;
  while (idx >= 0) {
    let dataStart = raw.lastIndexOf("data:", idx);
    if (dataStart < cursor || idx - dataStart > 80) {
      parts.push(raw.slice(cursor, idx + 8));
      cursor = idx + 8;
      idx = raw.indexOf(";base64,", cursor);
      continue;
    }
    parts.push(raw.slice(cursor, dataStart), "[inline-media-omitted]");
    let end = idx + 8;
    const len = raw.length;
    while (end < len) {
      const c = raw.charCodeAt(end);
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
    idx = raw.indexOf(";base64,", cursor);
  }
  parts.push(raw.slice(cursor));
  return parts.join("");
}

function clipTurnContent(raw: string): string {
  const cleaned = stripInlineDataUrisLinear(raw).trim();
  if (cleaned.length <= MAX_IMPORTED_TURN_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_IMPORTED_TURN_CHARS)}\n…[truncated ${cleaned.length - MAX_IMPORTED_TURN_CHARS} chars]`;
}

function decodeHtmlEntities(html: string): string {
  if (!html.includes("&")) return html;
  return html
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d{1,7});/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/gi, "&");
}

function isTagStartSecondChar(code: number): boolean {
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 47 || // /
    code === 33 || // !
    code === 63 // ?
  );
}

/**
 * 严格单遍线性时间 `O(N)` HTML 结构剥离器：
 * 对未闭合的 `<`（如代码 `a < b`、`Vec<T>` 或数万个连续 `<x`）绝不产生二次方正则回溯。
 */
export function stripHtmlPreservingStructure(rawHtml: string): string {
  if (!rawHtml) return "";
  const input = stripInlineDataUrisLinear(rawHtml);
  const len = input.length;
  const chunks: string[] = [];
  let plainStart = 0;
  let i = 0;

  while (i < len) {
    if (input.charCodeAt(i) !== 60) {
      i++;
      continue;
    }
    if (i + 1 >= len || !isTagStartSecondChar(input.charCodeAt(i + 1))) {
      i++;
      continue;
    }
    const maxLookahead = Math.min(len, i + 1024);
    let closeIdx = -1;
    for (let j = i + 1; j < maxLookahead; j++) {
      const ch = input.charCodeAt(j);
      if (ch === 62) {
        closeIdx = j;
        break;
      }
      if (ch === 60) {
        break;
      }
    }
    if (closeIdx < 0) {
      i++;
      continue;
    }
    if (i > plainStart) {
      chunks.push(input.slice(plainStart, i));
    }
    const rawTag = input.slice(i + 1, Math.min(closeIdx, i + 24)).trim().toLowerCase();
    const tagToken = rawTag.split(/[\s/>]/)[0] ?? "";
    if (
      tagToken === "br" ||
      tagToken === "p" ||
      tagToken === "/p" ||
      tagToken === "div" ||
      tagToken === "/div" ||
      tagToken === "li" ||
      tagToken === "/li" ||
      tagToken === "/tr" ||
      tagToken === "/blockquote" ||
      /^\/h[1-6]$/.test(tagToken)
    ) {
      chunks.push("\n");
    } else if (tagToken === "pre" || tagToken === "/pre") {
      chunks.push("\n```\n");
    }
    i = closeIdx + 1;
    plainStart = i;
  }

  if (plainStart < len) {
    chunks.push(input.slice(plainStart));
  }

  return decodeHtmlEntities(chunks.join(""))
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractConversationIdFromUrl(rawUrl?: string): string | undefined {
  const trimmed = String(rawUrl ?? "").trim();
  if (!trimmed) return undefined;
  const match = /\/app\/(?:c\/)?([A-Za-z0-9_-]{6,})/.exec(trimmed);
  return match?.[1] ? `gem_${match[1]}` : undefined;
}

function extractReadableTextFromSerializedInteraction(raw: unknown, depth = 0): string {
  if (depth > 8 || raw === null || raw === undefined) return "";
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if ((trimmed.startsWith("[") && trimmed.endsWith("]")) || (trimmed.startsWith("{") && trimmed.endsWith("}"))) {
      try {
        const inner = JSON.parse(trimmed) as unknown;
        const extracted = extractReadableTextFromSerializedInteraction(inner, depth + 1);
        if (extracted) return extracted;
      } catch {
        // treat as plain string
      }
    }
    if (/^(?:rc_|c_|r_)[A-Za-z0-9_-]+$/.test(trimmed) || /^https?:\/\//i.test(trimmed)) {
      return "";
    }
    return trimmed;
  }
  if (Array.isArray(raw)) {
    const parts: string[] = [];
    for (const item of raw) {
      const piece = extractReadableTextFromSerializedInteraction(item, depth + 1);
      if (piece && !parts.includes(piece)) parts.push(piece);
    }
    return parts.join("\n").trim();
  }
  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const preferredKey of ["text", "content", "value", "prompt", "response", "markdown"]) {
      if (typeof obj[preferredKey] === "string" && String(obj[preferredKey]).trim()) {
        return String(obj[preferredKey]).trim();
      }
    }
    const parts: string[] = [];
    for (const val of Object.values(obj)) {
      const piece = extractReadableTextFromSerializedInteraction(val, depth + 1);
      if (piece && !parts.includes(piece)) parts.push(piece);
    }
    return parts.join("\n").trim();
  }
  return "";
}

function parseTimestamp(rawTime: unknown, fallbackMs: number): { iso: string; ms: number } {
  if (typeof rawTime === "number" && Number.isFinite(rawTime)) {
    const ms = rawTime > 1e12 ? Math.trunc(rawTime) : Math.trunc(rawTime * 1000);
    return { iso: new Date(ms).toISOString(), ms };
  }
  if (typeof rawTime === "string" && rawTime.trim()) {
    const parsed = Date.parse(rawTime.trim());
    if (Number.isFinite(parsed)) {
      return { iso: new Date(parsed).toISOString(), ms: parsed };
    }
  }
  return { iso: new Date(fallbackMs).toISOString(), ms: fallbackMs };
}

export function parseGeminiTakeoutJson(rawJson: string, fallbackNowMs = Date.now()): ParsedGeminiExchange[] {
  const parsed = JSON.parse(rawJson) as unknown;
  const out: ParsedGeminiExchange[] = [];

  // Variant D: Structured { conversations: [...] }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const convs = (parsed as { conversations?: unknown }).conversations;
    if (Array.isArray(convs)) {
      convs.forEach((conv, cIdx) => {
        if (!conv || typeof conv !== "object") return;
        const rec = conv as Record<string, unknown>;
        const convId =
          typeof rec.id === "string" && rec.id.trim()
            ? `gem_${rec.id.trim()}`
            : `gem_conv_${cIdx}_${sha256Hex(String(rec.title ?? cIdx)).slice(0, 8)}`;
        const baseTs = parseTimestamp(rec.create_time ?? rec.created_at, fallbackNowMs + cIdx * 1000);
        const entries = Array.isArray(rec.entries) ? rec.entries : [];
        let pendingPrompt = "";
        let turnIdx = 0;
        for (const entry of entries) {
          if (!entry || typeof entry !== "object") continue;
          const e = entry as Record<string, unknown>;
          const role = String(e.role ?? "").toLowerCase();
          const text = String(e.text ?? e.content ?? "").trim();
          if (!text) continue;
          if (role === "user" || role === "human" || role === "request") {
            pendingPrompt = pendingPrompt ? `${pendingPrompt}\n${text}` : text;
          } else if (role === "assistant" || role === "model" || role === "gemini" || role === "response") {
            const tsMs = baseTs.ms + turnIdx * 1000;
            const tsIso = new Date(tsMs).toISOString();
            const promptText = pendingPrompt || String(rec.title ?? "Gemini 对话");
            const exchangeId = sha256Hex(`${convId}:${tsIso}:${promptText}:${text}`).slice(0, 24);
            out.push({
              exchangeId,
              conversationId: convId,
              timestampIso: tsIso,
              timestampMs: tsMs,
              userPrompt: promptText,
              assistantResponse: text,
              sourceVariant: "conversations",
            });
            pendingPrompt = "";
            turnIdx++;
          }
        }
      });
      return out;
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error("Expected MyActivity.json root to be an array or { conversations } object");
  }

  let clusterSeq = 0;
  let lastAnonymousTsMs = 0;
  let currentAnonymousConvId = "";

  const assignConversationId = (titleUrl: string | undefined, tsMs: number): string => {
    const explicit = extractConversationIdFromUrl(titleUrl);
    if (explicit) return explicit;
    if (!currentAnonymousConvId || Math.abs(tsMs - lastAnonymousTsMs) > SESSION_CLUSTER_GAP_MS) {
      clusterSeq += 1;
      currentAnonymousConvId = `gem_session_${tsMs}_${clusterSeq}`;
    }
    lastAnonymousTsMs = tsMs;
    return currentAnonymousConvId;
  };

  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const headerLower = typeof rec.header === "string" ? rec.header.trim().toLowerCase() : "";
    const ts = parseTimestamp(rec.time ?? rec.timestamp, fallbackNowMs + i * 1000);
    const titleUrl = typeof rec.titleUrl === "string" ? rec.titleUrl : undefined;
    const rawTitlePreview = typeof rec.title === "string" ? rec.title.trim() : "";
    const hasGeminiUrl = Boolean(titleUrl && /(?:gemini|bard)\.google\.com/i.test(titleUrl));
    if (
      (headerLower && NON_GEMINI_PRODUCT_HEADERS.has(headerLower)) ||
      (!hasGeminiUrl && PASSIVE_FOOTPRINT_PREFIX_RE.test(rawTitlePreview))
    ) {
      continue;
    }

    // Variant A: details array [{ name: "Request", value }, { name: "Response", value }]
    if (Array.isArray(rec.details)) {
      let userPrompt = "";
      let assistantResponse = "";
      for (const d of rec.details) {
        if (!d || typeof d !== "object") continue;
        const dRec = d as Record<string, unknown>;
        const name = String(dRec.name ?? "").trim().toLowerCase();
        const val = typeof dRec.value === "string" ? dRec.value.trim() : "";
        if (!val) continue;
        if (name === "request" || name === "prompt" || name === "user") {
          userPrompt = userPrompt ? `${userPrompt}\n${val}` : val;
        } else if (name === "response" || name === "answer" || name === "model" || name === "gemini") {
          assistantResponse = assistantResponse ? `${assistantResponse}\n${val}` : val;
        }
      }
      if (userPrompt || assistantResponse) {
        const convId = assignConversationId(titleUrl, ts.ms);
        const exchangeId = sha256Hex(`${convId}:${ts.iso}:${userPrompt}:${assistantResponse}`).slice(0, 24);
        out.push({
          exchangeId,
          conversationId: convId,
          timestampIso: ts.iso,
          timestampMs: ts.ms,
          userPrompt,
          assistantResponse,
          sourceVariant: "details",
        });
        continue;
      }
    }

    // Variant B: userInteractions array
    if (Array.isArray(rec.userInteractions)) {
      for (const uiWrap of rec.userInteractions) {
        if (!uiWrap || typeof uiWrap !== "object") continue;
        const ui = ((uiWrap as Record<string, unknown>).userInteraction ?? uiWrap) as Record<string, unknown>;
        const userPrompt = extractReadableTextFromSerializedInteraction(ui.request);
        const assistantResponse = extractReadableTextFromSerializedInteraction(ui.response);
        if (userPrompt || assistantResponse) {
          const convId = assignConversationId(titleUrl, ts.ms);
          const exchangeId = sha256Hex(`${convId}:${ts.iso}:${userPrompt}:${assistantResponse}`).slice(0, 24);
          out.push({
            exchangeId,
            conversationId: convId,
            timestampIso: ts.iso,
            timestampMs: ts.ms,
            userPrompt,
            assistantResponse,
            sourceVariant: "user_interactions",
          });
        }
      }
      continue;
    }

    // Variant C: Classic Google MyActivity ("Prompted ..." + safeHtmlItem / subtitles)
    const rawTitle = typeof rec.title === "string" ? rec.title.trim() : "";
    let userPrompt = "";
    const promptedMatch = /^(?:Prompted|Asked|提问|输入了提示)[：:\s]+([\s\S]+)$/i.exec(rawTitle);
    if (promptedMatch?.[1]) {
      userPrompt = promptedMatch[1].trim();
    }
    const htmlParts: string[] = [];
    if (Array.isArray(rec.safeHtmlItem)) {
      for (const h of rec.safeHtmlItem) {
        if (h && typeof h === "object" && typeof (h as Record<string, unknown>).html === "string") {
          const cleaned = stripHtmlPreservingStructure(String((h as Record<string, unknown>).html));
          if (cleaned) htmlParts.push(cleaned);
        }
      }
    }
    if (!userPrompt && Array.isArray(rec.subtitles)) {
      for (const sub of rec.subtitles) {
        if (sub && typeof sub === "object" && typeof (sub as Record<string, unknown>).name === "string") {
          const s = String((sub as Record<string, unknown>).name).trim();
          if (s && s !== "Used Gemini Apps") {
            userPrompt = userPrompt ? `${userPrompt}\n${s}` : s;
          }
        }
      }
    }
    const assistantResponse = htmlParts.join("\n\n").trim();
    if (userPrompt || assistantResponse) {
      const convId = assignConversationId(titleUrl, ts.ms);
      const exchangeId = sha256Hex(`${convId}:${ts.iso}:${userPrompt}:${assistantResponse}`).slice(0, 24);
      out.push({
        exchangeId,
        conversationId: convId,
        timestampIso: ts.iso,
        timestampMs: ts.ms,
        userPrompt,
        assistantResponse,
        sourceVariant: "safe_html",
      });
    }
  }

  return out;
}

export function parseGeminiTakeoutHtml(rawHtml: string, fallbackNowMs = Date.now()): ParsedGeminiExchange[] {
  const blocks = rawHtml.split(/<div[^>]{0,512}class="[^"]{0,256}\bouter-cell\b[^"]{0,256}"[^>]{0,256}>/i).slice(1);
  const out: ParsedGeminiExchange[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i] ?? "";
    const urlMatch = /href="(https:\/\/gemini\.google\.com\/app\/(?:c\/)?[A-Za-z0-9_-]+[^"]{0,256})"/i.exec(block);

    const contentOpen = /<div[^>]{0,512}class="[^"]{0,256}\bcontent-cell\b[^"]{0,256}"[^>]{0,256}>/i.exec(block);
    let cellBody = block;
    if (contentOpen) {
      const start = contentOpen.index + contentOpen[0].length;
      const closeDiv = block.indexOf("</div>", start);
      cellBody = closeDiv >= 0 ? block.slice(start, closeDiv) : block.slice(start);
    }
    const textLines = stripHtmlPreservingStructure(cellBody)
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (textLines.length === 0) continue;

    let tsMs = fallbackNowMs + i * 1000;
    let dateLineIdx = -1;
    for (let li = textLines.length - 1; li >= 0; li--) {
      const candidate = textLines[li] ?? "";
      if (candidate.length > 80) continue;
      const parsed = Date.parse(candidate);
      if (Number.isFinite(parsed) && /\d{4}/.test(candidate)) {
        tsMs = parsed;
        dateLineIdx = li;
        break;
      }
    }
    const bodyLines = dateLineIdx >= 0 ? textLines.filter((_, idx) => idx !== dateLineIdx) : textLines;
    if (bodyLines.length === 0) continue;

    const firstLine = bodyLines[0] ?? "";
    if (!urlMatch && !GEMINI_HTML_PROMPT_RE.test(firstLine) && PASSIVE_FOOTPRINT_PREFIX_RE.test(firstLine)) {
      continue;
    }
    if (!urlMatch && !GEMINI_HTML_PROMPT_RE.test(firstLine)) {
      const hasProductSignal = /\b(?:Gemini Apps|Bard)\b|Gemini 应用/i.test(block);
      if (!hasProductSignal) continue;
    }

    const promptMatch = /^(?:Prompted|Used Gemini Apps\s*[-—:]?\s*|提问[：:\s]*)([\s\S]*)$/i.exec(firstLine);
    const userPrompt = clipTurnContent((promptMatch?.[1]?.trim() || firstLine).trim());
    const assistantResponse = clipTurnContent(bodyLines.slice(1).join("\n").trim());
    if (!userPrompt && !assistantResponse) continue;

    const tsIso = new Date(tsMs).toISOString();
    const stableTimeKey = dateLineIdx >= 0 ? tsIso : "notime";
    const convId =
      extractConversationIdFromUrl(urlMatch?.[1]) ?? `gem_html_${sha256Hex(`${stableTimeKey}:${userPrompt}`).slice(0, 16)}`;
    const exchangeId = sha256Hex(`${convId}:${stableTimeKey}:${userPrompt}:${assistantResponse}`).slice(0, 24);
    out.push({
      exchangeId,
      conversationId: convId,
      timestampIso: tsIso,
      timestampMs: tsMs,
      userPrompt,
      assistantResponse,
      sourceVariant: "html",
    });
  }
  return out;
}

function resolveFootprintChannel(text: string, hintPath?: string): ParsedPassiveFootprint["originChannel"] {
  const lower = `${hintPath ?? ""} ${text}`.toLowerCase();
  if (lower.includes("youtube") || /^(?:watched|liked|disliked|subscribed to|saved)\b/i.test(text)) return "youtube";
  if (lower.includes("search") || /^searched for\b/i.test(text)) return "google_search";
  return "google_activity";
}

export function parsePassiveFootprintsFromTakeout(
  rawContent: string,
  isJson: boolean,
  fallbackNowMs = Date.now(),
  hintPath = "",
): ParsedPassiveFootprint[] {
  const out: ParsedPassiveFootprint[] = [];
  if (isJson) {
    try {
      const parsed = JSON.parse(rawContent) as unknown;
      if (!Array.isArray(parsed)) return out;
      for (let i = 0; i < parsed.length; i++) {
        const rec = parsed[i] as Record<string, unknown>;
        if (!rec || typeof rec !== "object") continue;
        const header = typeof rec.header === "string" ? rec.header.trim().toLowerCase() : "";
        const title = typeof rec.title === "string" ? rec.title.trim() : "";
        const titleUrl = typeof rec.titleUrl === "string" ? rec.titleUrl : "";
        if (/(?:gemini|bard)\.google\.com/i.test(titleUrl) || GEMINI_HTML_PROMPT_RE.test(title)) continue;
        if (!NON_GEMINI_PRODUCT_HEADERS.has(header) && !PASSIVE_FOOTPRINT_PREFIX_RE.test(title)) continue;
        const ts = parseTimestamp(rec.time ?? rec.timestamp, fallbackNowMs + i * 1000);
        const sub = Array.isArray(rec.subtitles)
          ? rec.subtitles.map((s) => String((s as Record<string, unknown>)?.name ?? "").trim()).filter(Boolean).join(" · ")
          : "";
        const inlineText = redactTranscriptSecrets(`${title}${sub ? ` (${sub})` : ""}`.replace(/\u00a0/g, " ").trim()).slice(0, 320);
        if (!inlineText) continue;
        out.push({
          recordId: `fp_${sha256Hex(`${ts.ms}:${inlineText}`).slice(0, 20)}`,
          timestampMs: ts.ms,
          inlineText,
          originChannel: resolveFootprintChannel(inlineText, `${header} ${hintPath}`),
        });
      }
    } catch {
      return out;
    }
    return out;
  }

  const blocks = rawContent.split(/<div[^>]{0,512}class="[^"]{0,256}\bouter-cell\b[^"]{0,256}"[^>]{0,256}>/i).slice(1);
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i] ?? "";
    if (/href="https:\/\/(?:gemini|bard)\.google\.com\/app/i.test(block)) continue;
    const contentOpen = /<div[^>]{0,512}class="[^"]{0,256}\bcontent-cell\b[^"]{0,256}"[^>]{0,256}>/i.exec(block);
    const cellBody = contentOpen ? block.slice(contentOpen.index + contentOpen[0].length, block.indexOf("</div>", contentOpen.index + contentOpen[0].length) >= 0 ? block.indexOf("</div>", contentOpen.index + contentOpen[0].length) : undefined) : block;
    const lines = stripHtmlPreservingStructure(cellBody).split("\n").map((l) => l.replace(/\u00a0/g, " ").trim()).filter(Boolean);
    if (lines.length === 0) continue;
    let tsMs = fallbackNowMs + i * 1000;
    let dateIdx = -1;
    for (let li = lines.length - 1; li >= 0; li--) {
      if (lines[li]!.length <= 80 && /\d{4}/.test(lines[li]!)) {
        const parsed = Date.parse(lines[li]!);
        if (Number.isFinite(parsed)) { tsMs = parsed; dateIdx = li; break; }
      }
    }
    const body = (dateIdx >= 0 ? lines.filter((_, idx) => idx !== dateIdx) : lines);
    const first = body[0] ?? "";
    if (!first || GEMINI_HTML_PROMPT_RE.test(first)) continue;
    if (!PASSIVE_FOOTPRINT_PREFIX_RE.test(first) && !hintPath) continue;
    const inlineText = redactTranscriptSecrets(body.slice(0, 2).join(" — ")).slice(0, 320);
    if (!inlineText) continue;
    out.push({
      recordId: `fp_${sha256Hex(`${dateIdx >= 0 ? tsMs : "notime"}:${inlineText}`).slice(0, 20)}`,
      timestampMs: tsMs,
      inlineText,
      originChannel: resolveFootprintChannel(inlineText, hintPath),
    });
  }
  return out;
}

const WORK_SIGNAL_RE =
  /(?:架构|代码|接口|仓库|部署|合同|报价|客户|项目|需求|规划|重构|单测|协议|模型|路由|agent|api|mcp|oauth|typescript|python|docker|git|roadmap|pr\b)/i;
const TRIVIAL_NOISE_RE =
  /^(?:你好|嗨|在吗|谢谢|好的|ok|hello|hi|thanks|thank you|test|测试|1+1|今天星期几|今天天气怎么样)[!！.。?？\s]*$/i;

function isCjkCodeUnit(code: number): boolean {
  return (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf);
}

function effectiveSemanticLength(text: string, stopAt = 300): number {
  if (text.length >= stopAt) return text.length;
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    units += isCjkCodeUnit(text.charCodeAt(i)) ? 3 : 1;
    if (units >= stopAt) return units;
  }
  return units;
}

function evaluateConversationSalienceAndPlane(exchanges: readonly ParsedGeminiExchange[]): {
  salient: boolean;
  plane: GraphPlaneId;
} {
  const promptSample = exchanges
    .slice(0, 4)
    .map((e) => e.userPrompt.slice(0, 600))
    .join("\n")
    .trim();
  const replySample = exchanges
    .slice(0, 4)
    .map((e) => e.assistantResponse.slice(0, 600))
    .join("\n")
    .trim();
  const sampleAll = `${promptSample}\n${replySample}`.trim();
  const plane: GraphPlaneId = WORK_SIGNAL_RE.test(sampleAll) ? "domain_work:default" : "owner_life";

  if (exchanges.length === 1 && promptSample.length < 80 && TRIVIAL_NOISE_RE.test(promptSample) && effectiveSemanticLength(sampleAll, 240) < 240) {
    return { salient: false, plane };
  }
  if (exchanges.length >= 2) {
    return { salient: true, plane };
  }
  if (effectiveSemanticLength(promptSample, 30) >= 30 || effectiveSemanticLength(sampleAll, 90) >= 90) {
    return { salient: true, plane };
  }
  return { salient: false, plane };
}

function deriveConversationTitle(exchanges: readonly ParsedGeminiExchange[], fallbackId: string): string {
  for (const ex of exchanges) {
    const clean = ex.userPrompt.slice(0, 200).replace(/\s+/g, " ").trim();
    if (clean && clean.toLowerCase() !== "used gemini apps") {
      return clean.length > 64 ? `${clean.slice(0, 64)}…` : clean;
    }
  }
  for (const ex of exchanges) {
    const clean = ex.assistantResponse.slice(0, 200).replace(/\s+/g, " ").trim();
    if (clean) return clean.length > 64 ? `${clean.slice(0, 64)}…` : clean;
  }
  return `Gemini 历史会话 (${fallbackId})`;
}

export function reconstructGeminiConversations(
  exchanges: readonly ParsedGeminiExchange[],
): ReconstructedGeminiConversation[] {
  const grouped = new Map<string, ParsedGeminiExchange[]>();
  for (const ex of exchanges) {
    const clipped: ParsedGeminiExchange = {
      ...ex,
      userPrompt: clipTurnContent(ex.userPrompt),
      assistantResponse: clipTurnContent(ex.assistantResponse),
    };
    const list = grouped.get(clipped.conversationId) ?? [];
    list.push(clipped);
    grouped.set(clipped.conversationId, list);
  }

  const out: ReconstructedGeminiConversation[] = [];
  for (const [convId, list] of grouped.entries()) {
    list.sort((a, b) => a.timestampMs - b.timestampMs || a.exchangeId.localeCompare(b.exchangeId));
    const first = list[0]!;
    const last = list[list.length - 1]!;
    const { salient, plane } = evaluateConversationSalienceAndPlane(list);
    out.push({
      conversationId: convId,
      title: deriveConversationTitle(list, convId),
      startedAtIso: first.timestampIso,
      endedAtIso: last.timestampIso,
      startedAtMs: first.timestampMs,
      endedAtMs: last.timestampMs,
      exchanges: list,
      salient,
      inferredPlane: plane,
    });
  }
  out.sort((a, b) => a.startedAtMs - b.startedAtMs);
  return out;
}

interface ExtractedArchiveEntry {
  relativePath: string;
  contentUtf8: string;
}

export function readZipTextEntries(
  zipBuffer: Buffer,
  maxUncompressedBytes = DEFAULT_MAX_ZIP_UNCOMPRESSED_BYTES,
): { entries: ExtractedArchiveEntry[]; allFileNames: string[] } {
  // Locate End of Central Directory (EOCD: 0x06054b50)
  const minEocdSize = 22;
  const maxComment = 0xffff;
  const searchStart = Math.max(0, zipBuffer.length - minEocdSize - maxComment);
  let eocdOffset = -1;
  for (let pos = zipBuffer.length - minEocdSize; pos >= searchStart; pos--) {
    if (zipBuffer.readUInt32LE(pos) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: End of Central Directory signature not found");
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const allFileNames: string[] = [];
  const entries: ExtractedArchiveEntry[] = [];
  let cumulativeBytes = 0;
  let ptr = centralDirOffset;

  for (let i = 0; i < totalEntries && ptr + 46 <= zipBuffer.length; i++) {
    if (zipBuffer.readUInt32LE(ptr) !== 0x02014b50) break;
    const compressionMethod = zipBuffer.readUInt16LE(ptr + 10);
    const compressedSize = zipBuffer.readUInt32LE(ptr + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(ptr + 24);
    const fileNameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(ptr + 42);

    const fileName = zipBuffer.subarray(ptr + 46, ptr + 46 + fileNameLen).toString("utf8").replace(/\\/g, "/");
    ptr += 46 + fileNameLen + extraLen + commentLen;
    if (!fileName || fileName.endsWith("/")) continue;
    allFileNames.push(fileName);

    const lower = fileName.toLowerCase();
    if (!lower.endsWith(".json") && !lower.endsWith(".html") && !lower.endsWith(".htm")) {
      continue;
    }

    if (cumulativeBytes + uncompressedSize > maxUncompressedBytes) {
      const err = new Error("ZIP uncompressed payload exceeds safety limit");
      (err as NodeJS.ErrnoException).code = "ZIP_SIZE_LIMIT_EXCEEDED";
      throw err;
    }

    if (localHeaderOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) continue;

    const rawSlice = zipBuffer.subarray(dataStart, dataEnd);
    let outBuf: Buffer;
    if (compressionMethod === 0) {
      outBuf = rawSlice;
    } else if (compressionMethod === 8) {
      outBuf = zlib.inflateRawSync(rawSlice, { maxOutputLength: maxUncompressedBytes - cumulativeBytes });
    } else {
      continue;
    }
    cumulativeBytes += outBuf.length;
    entries.push({
      relativePath: fileName,
      contentUtf8: outBuf.toString("utf8"),
    });
  }

  return { entries, allFileNames };
}

function readExactAt(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  let total = 0;
  while (total < length) {
    const n = fs.readSync(fd, buf, total, length - total, offset + total);
    if (n <= 0) break;
    total += n;
  }
  return total === length ? buf : buf.subarray(0, total);
}

/**
 * 基于文件描述符（`pread`）按需读取大型 Takeout `.zip`（兼容 >2GB / ZIP64 归档）：
 * 仅扫描末尾 Central Directory 元数据并解压 `MyActivity.json` / `.html`，完全跳过包内数 GB 的图片/视频附件，杜绝容器 OOM。
 */
export function readZipActivityEntriesFromFile(
  zipPath: string,
  maxUncompressedBytes = DEFAULT_MAX_ZIP_UNCOMPRESSED_BYTES,
): { entries: ExtractedArchiveEntry[]; footprintEntries: ExtractedArchiveEntry[]; allFileNames: string[] } {
  const fd = fs.openSync(zipPath, "r");
  try {
    const fileSize = fs.fstatSync(fd).size;
    const minEocdSize = 22;
    if (fileSize < minEocdSize) {
      throw new Error("Invalid ZIP archive: file too small");
    }
    const tailLen = Math.min(fileSize, minEocdSize + 0xffff + 20);
    const tailOffset = fileSize - tailLen;
    const tailBuf = readExactAt(fd, tailOffset, tailLen);

    let eocdPos = -1;
    for (let pos = tailBuf.length - minEocdSize; pos >= 0; pos--) {
      if (tailBuf.readUInt32LE(pos) === 0x06054b50) {
        eocdPos = pos;
        break;
      }
    }
    if (eocdPos < 0) {
      throw new Error("Invalid ZIP archive: End of Central Directory signature not found");
    }

    let totalEntries = tailBuf.readUInt16LE(eocdPos + 10);
    let centralDirSize = tailBuf.readUInt32LE(eocdPos + 12);
    let centralDirOffset = tailBuf.readUInt32LE(eocdPos + 16);

    // ZIP64 End of Central Directory Locator (20 bytes right before EOCD: 0x07064b50)
    if (
      (totalEntries === 0xffff || centralDirSize === 0xffffffff || centralDirOffset === 0xffffffff) &&
      eocdPos >= 20 &&
      tailBuf.readUInt32LE(eocdPos - 20) === 0x07064b50
    ) {
      const zip64EocdOffset = Number(tailBuf.readBigUInt64LE(eocdPos - 12));
      const zip64Hdr = readExactAt(fd, zip64EocdOffset, 56);
      if (zip64Hdr.length >= 56 && zip64Hdr.readUInt32LE(0) === 0x06064b50) {
        totalEntries = Number(zip64Hdr.readBigUInt64LE(32));
        centralDirSize = Number(zip64Hdr.readBigUInt64LE(40));
        centralDirOffset = Number(zip64Hdr.readBigUInt64LE(48));
      }
    }

    const cdBuf = readExactAt(fd, centralDirOffset, Math.min(centralDirSize, Math.max(0, fileSize - centralDirOffset)));
    const allFileNames: string[] = [];
    const entries: ExtractedArchiveEntry[] = [];
    const footprintEntries: ExtractedArchiveEntry[] = [];
    let cumulativeBytes = 0;
    let ptr = 0;

    for (let i = 0; i < totalEntries && ptr + 46 <= cdBuf.length; i++) {
      if (cdBuf.readUInt32LE(ptr) !== 0x02014b50) break;
      const compressionMethod = cdBuf.readUInt16LE(ptr + 10);
      let compressedSize = cdBuf.readUInt32LE(ptr + 20);
      let uncompressedSize = cdBuf.readUInt32LE(ptr + 24);
      const fileNameLen = cdBuf.readUInt16LE(ptr + 28);
      const extraLen = cdBuf.readUInt16LE(ptr + 30);
      const commentLen = cdBuf.readUInt16LE(ptr + 32);
      let localHeaderOffset = cdBuf.readUInt32LE(ptr + 42);

      const nameEnd = ptr + 46 + fileNameLen;
      const extraEnd = nameEnd + extraLen;
      const fileName = cdBuf.subarray(ptr + 46, nameEnd).toString("utf8").replace(/\\/g, "/");

      // Parse ZIP64 Extended Information Extra Field (0x0001) if 32-bit fields overflowed
      if (
        (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) &&
        extraEnd <= cdBuf.length
      ) {
        let ep = nameEnd;
        while (ep + 4 <= extraEnd) {
          const headerId = cdBuf.readUInt16LE(ep);
          const dataSize = cdBuf.readUInt16LE(ep + 2);
          if (headerId === 0x0001 && ep + 4 + dataSize <= extraEnd) {
            let zp = ep + 4;
            if (uncompressedSize === 0xffffffff && zp + 8 <= ep + 4 + dataSize) {
              uncompressedSize = Number(cdBuf.readBigUInt64LE(zp));
              zp += 8;
            }
            if (compressedSize === 0xffffffff && zp + 8 <= ep + 4 + dataSize) {
              compressedSize = Number(cdBuf.readBigUInt64LE(zp));
              zp += 8;
            }
            if (localHeaderOffset === 0xffffffff && zp + 8 <= ep + 4 + dataSize) {
              localHeaderOffset = Number(cdBuf.readBigUInt64LE(zp));
            }
            break;
          }
          ep += 4 + dataSize;
        }
      }

      ptr = extraEnd + commentLen;
      if (!fileName || fileName.endsWith("/")) continue;
      allFileNames.push(fileName);

      const isGemCand = isGeminiActivityFilePath(fileName, fileName.includes("/"));
      const isFpCand = !isGemCand && isPassiveFootprintFilePath(fileName);
      if (!isGemCand && !isFpCand) {
        continue;
      }

      if (cumulativeBytes + uncompressedSize > maxUncompressedBytes) {
        const err = new Error("ZIP uncompressed payload exceeds safety limit");
        (err as NodeJS.ErrnoException).code = "ZIP_SIZE_LIMIT_EXCEEDED";
        throw err;
      }

      const localHdr = readExactAt(fd, localHeaderOffset, 30);
      if (localHdr.length < 30 || localHdr.readUInt32LE(0) !== 0x04034b50) continue;
      const localNameLen = localHdr.readUInt16LE(26);
      const localExtraLen = localHdr.readUInt16LE(28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      if (dataStart + compressedSize > fileSize) continue;

      const rawSlice = readExactAt(fd, dataStart, compressedSize);
      let outBuf: Buffer;
      if (compressionMethod === 0) {
        outBuf = rawSlice;
      } else if (compressionMethod === 8) {
        outBuf = zlib.inflateRawSync(rawSlice, { maxOutputLength: maxUncompressedBytes - cumulativeBytes });
      } else {
        continue;
      }
      cumulativeBytes += outBuf.length;
      const targetList = isGemCand ? entries : footprintEntries;
      targetList.push({
        relativePath: fileName,
        contentUtf8: outBuf.toString("utf8"),
      });
    }

    const multi = allFileNames.length > 1;
    const filteredEntries = entries.filter((e) => isGeminiActivityFilePath(e.relativePath, multi));
    return { entries: filteredEntries, footprintEntries, allFileNames };
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore close errors
    }
  }
}

/**
 * 构建无压缩（Stored）标准 ZIP Buffer，用于离线测试与诊断夹具。
 */
export function buildStoredZipBuffer(files: ReadonlyArray<{ path: string; content: string | Buffer }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let localOffset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.path.replace(/\\/g, "/"), "utf8");
    const dataBuf = Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content, "utf8");
    const crc = zlib.crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8); // Stored
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc >>> 0, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc >>> 0, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);

    localChunks.push(localHeader, nameBuf, dataBuf);
    centralChunks.push(centralHeader, nameBuf);
    localOffset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

function walkDirectoryFiles(rootDir: string, maxDepth = 5): string[] {
  const results: string[] = [];
  const visit = (dir: string, depth: number) => {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        visit(full, depth + 1);
      } else if (ent.isFile()) {
        results.push(full);
      }
    }
  };
  visit(rootDir, 0);
  return results;
}

const NON_GEMINI_PRODUCT_PATH_RE =
  /(?:^|\/)(?:youtube(?: and youtube music|\s*music)?|search|video search|image search|chrome|maps|google play store|play|discover|ads|assistant)\//i;

function isGeminiActivityFilePath(relPath: string, hasMultipleFiles = false): boolean {
  const norm = relPath.replace(/\\/g, "/").toLowerCase();
  const base = path.posix.basename(norm);
  if (norm.includes("gemini apps/") && (base.startsWith("myactivity.") || base.startsWith("my activity."))) {
    return true;
  }
  if (norm.includes("gemini 应用/") && (base.startsWith("myactivity.") || base.includes("记录."))) {
    return true;
  }
  if (NON_GEMINI_PRODUCT_PATH_RE.test(norm)) {
    return false;
  }
  if (hasMultipleFiles) {
    return false;
  }
  return base === "myactivity.json" || base === "myactivity.html";
}

function isPassiveFootprintFilePath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, "/").toLowerCase();
  const base = path.posix.basename(norm);
  return (
    /(?:^|\/)(?:youtube(?: and youtube music|\s*music)?|search|video search|image search)\//.test(norm) &&
    (base.startsWith("myactivity.") ||
      base.startsWith("my activity.") ||
      base.startsWith("watch-history.") ||
      base.startsWith("search-history.") ||
      base.includes("记录.") ||
      base.includes("观看历史记录.")) &&
    (base.endsWith(".json") || base.endsWith(".html") || base.endsWith(".htm"))
  );
}

function hasGemsOnlySelectionSignature(allPaths: readonly string[]): boolean {
  let sawGeminiProductFolder = false;
  for (const p of allPaths) {
    const norm = p.replace(/\\/g, "/").toLowerCase();
    if (/(?:^|\/)gemini\/(?!apps\/)/.test(norm) || norm.includes("/gems")) {
      sawGeminiProductFolder = true;
    }
  }
  return sawGeminiProductFolder;
}

function sanitizeForAtlas(raw: string, maxChars: number): string {
  const redacted = redactTranscriptSecrets(String(raw ?? "").trim());
  const clipped = redacted.length > maxChars ? `${redacted.slice(0, maxChars)}…` : redacted;
  return looksSecret(clipped) ? "[REDACTED_CREDENTIAL_LIKE_TEXT]" : clipped;
}

interface PreparedTakeoutPayload {
  ok: boolean;
  errorResult?: ImportGeminiTakeoutResult;
  detectedSourceFiles: string[];
  totalExchangesParsed: number;
  deduplicatedExchanges: number;
  existingExchangeIds: string[];
  conversations: ReconstructedGeminiConversation[];
  footprints: ParsedPassiveFootprint[];
  skippedNonGeminiActivities: number;
}

function prepareGeminiTakeoutConversations(params: {
  sourcePath: string;
  dataDir: string;
  dryRun?: boolean;
  maxConversations?: number;
  maxZipUncompressedBytes?: number;
  nowIso: string;
}): PreparedTakeoutPayload {
  const nowMs = Date.parse(params.nowIso) || Date.now();
  const dryRun = Boolean(params.dryRun);
  const resolvedSource = path.resolve(String(params.sourcePath ?? "").trim());

  const makeErr = (
    errorCode: GeminiTakeoutImportErrorCode,
    remediationZh: string,
    detectedSourceFiles: string[] = [],
  ): PreparedTakeoutPayload => ({
    ok: false,
    errorResult: {
      ok: false,
      errorCode,
      remediationZh,
      detectedSourceFiles,
      totalExchangesParsed: 0,
      deduplicatedExchanges: 0,
      importedExchanges: 0,
      reconstructedConversations: 0,
      salientAtlasNodesCreated: 0,
      dryRun,
      conversationsPreview: [],
    },
    detectedSourceFiles,
    totalExchangesParsed: 0,
    deduplicatedExchanges: 0,
    existingExchangeIds: [],
    conversations: [],
    footprints: [],
    skippedNonGeminiActivities: 0,
  });

  if (!params.sourcePath || !fs.existsSync(resolvedSource)) {
    return makeErr("SOURCE_NOT_FOUND", `未找到导入源路径：${params.sourcePath}`);
  }

  let candidateEntries: ExtractedArchiveEntry[] = [];
  let footprintEntries: ExtractedArchiveEntry[] = [];
  let allRelativePaths: string[] = [];

  try {
    const stat = fs.statSync(resolvedSource);
    if (stat.isDirectory()) {
      const files = walkDirectoryFiles(resolvedSource);
      allRelativePaths = files.map((f) => path.relative(resolvedSource, f).replace(/\\/g, "/"));
      const multi = files.length > 1;
      for (const fullPath of files) {
        const rel = path.relative(resolvedSource, fullPath).replace(/\\/g, "/");
        if (isGeminiActivityFilePath(rel, multi)) {
          candidateEntries.push({
            relativePath: rel,
            contentUtf8: fs.readFileSync(fullPath, "utf8"),
          });
        } else if (isPassiveFootprintFilePath(rel)) {
          footprintEntries.push({
            relativePath: rel,
            contentUtf8: fs.readFileSync(fullPath, "utf8"),
          });
        }
      }
    } else if (resolvedSource.toLowerCase().endsWith(".zip")) {
      const unzipped = readZipActivityEntriesFromFile(
        resolvedSource,
        params.maxZipUncompressedBytes ?? DEFAULT_MAX_ZIP_UNCOMPRESSED_BYTES,
      );
      allRelativePaths = unzipped.allFileNames;
      candidateEntries = unzipped.entries;
      footprintEntries = unzipped.footprintEntries;
    } else {
      const baseName = path.basename(resolvedSource);
      allRelativePaths = [baseName];
      const singleContent = fs.readFileSync(resolvedSource, "utf8");
      candidateEntries = [{ relativePath: baseName, contentUtf8: singleContent }];
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ZIP_SIZE_LIMIT_EXCEEDED") {
      return makeErr(
        "ZIP_SIZE_LIMIT_EXCEEDED",
        "Takeout ZIP 解压体积超出单次安全上限，请先在本地解压出 My Activity/Gemini Apps/MyActivity.json 后导入。",
      );
    }
    return makeErr("INVALID_TAKEOUT_FORMAT", `读取或解析归档失败：${err instanceof Error ? err.message : String(err)}`);
  }

  const jsonEntries = candidateEntries.filter((e) => e.relativePath.toLowerCase().endsWith(".json"));
  const selectedEntries = jsonEntries.length > 0 ? jsonEntries : candidateEntries;

  if (selectedEntries.length === 0) {
    if (hasGemsOnlySelectionSignature(allRelativePaths)) {
      return makeErr(
        "TAKEOUT_GEMS_ONLY_WRONG_SELECTION",
        "检测到归档仅包含「Gemini」产品目录（仅含自定义 Gems 配置，不含聊天记录）。请前往 takeout.google.com 取消全选 -> 勾选「My Activity (我的活动记录)」-> 在子项仅勾选「Gemini Apps」并切换为 JSON 格式重新导出。",
        allRelativePaths.slice(0, 10),
      );
    }
    return makeErr(
      "NO_GEMINI_ACTIVITY_FOUND",
      "归档中未找到 My Activity/Gemini Apps/MyActivity.json（或 .html）。请确认 Google 账号已开启 Gemini Apps Activity 并在 Takeout 中勾选了 My Activity -> Gemini Apps。",
      allRelativePaths.slice(0, 10),
    );
  }

  const parsedExchanges: ParsedGeminiExchange[] = [];
  const footprints: ParsedPassiveFootprint[] = [];
  const seenFpIds = new Set<string>();
  const collectFootprints = (entry: ExtractedArchiveEntry) => {
    const isJson = entry.relativePath.toLowerCase().endsWith(".json");
    for (const fp of parsePassiveFootprintsFromTakeout(entry.contentUtf8, isJson, nowMs, entry.relativePath)) {
      if (seenFpIds.has(fp.recordId)) continue;
      seenFpIds.add(fp.recordId);
      footprints.push(fp);
    }
  };
  try {
    for (const entry of selectedEntries) {
      if (entry.relativePath.toLowerCase().endsWith(".json")) {
        parsedExchanges.push(...parseGeminiTakeoutJson(entry.contentUtf8, nowMs));
      } else {
        parsedExchanges.push(...parseGeminiTakeoutHtml(entry.contentUtf8, nowMs));
      }
      collectFootprints(entry);
    }
    for (const fpEntry of footprintEntries) {
      collectFootprints(fpEntry);
    }
  } catch (err) {
    return makeErr(
      "INVALID_TAKEOUT_FORMAT",
      `Takeout 文件格式解析失败：${err instanceof Error ? err.message : String(err)}`,
      selectedEntries.map((e) => e.relativePath),
    );
  }

  const stewardDir = path.join(params.dataDir, "sugent-stewardship");
  const ledgerPath = path.join(stewardDir, "gemini-takeout-imported.json");
  const importedSet = new Set<string>();
  if (fs.existsSync(ledgerPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(ledgerPath, "utf8")) as { exchangeIds?: unknown };
      if (Array.isArray(existing.exchangeIds)) {
        for (const id of existing.exchangeIds) {
          if (typeof id === "string") importedSet.add(id);
        }
      }
    } catch {
      // ignore corrupted dedupe file
    }
  }

  let deduplicatedExchanges = 0;
  const freshExchanges: ParsedGeminiExchange[] = [];
  const seenInBatch = new Set<string>();
  for (const ex of parsedExchanges) {
    if (importedSet.has(ex.exchangeId) || seenInBatch.has(ex.exchangeId)) {
      deduplicatedExchanges++;
      continue;
    }
    seenInBatch.add(ex.exchangeId);
    freshExchanges.push(ex);
  }

  let conversations = reconstructGeminiConversations(freshExchanges);
  if (params.maxConversations && params.maxConversations > 0 && conversations.length > params.maxConversations) {
    conversations = conversations.slice(-params.maxConversations);
  }

  return {
    ok: true,
    detectedSourceFiles: selectedEntries.map((e) => e.relativePath),
    totalExchangesParsed: parsedExchanges.length,
    deduplicatedExchanges,
    existingExchangeIds: Array.from(importedSet),
    conversations,
    footprints,
    skippedNonGeminiActivities: footprints.length,
  };
}

function finalizeTakeoutCommitSync(
  prepared: PreparedTakeoutPayload,
  opts: ImportGeminiTakeoutOptions,
  nowIso: string,
): ImportGeminiTakeoutResult {
  if (!prepared.ok && prepared.errorResult) {
    return prepared.errorResult;
  }
  const dryRun = Boolean(opts.dryRun);
  const conversations = prepared.conversations;
  const stewardDir = path.join(opts.dataDir, "sugent-stewardship");
  const sealWorkspaceDir = path.join(stewardDir, "seal-workspace");
  const ledgerPath = path.join(stewardDir, "gemini-takeout-imported.json");
  fs.mkdirSync(stewardDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(sealWorkspaceDir, { recursive: true, mode: 0o700 });

  const importedSet = new Set<string>(prepared.existingExchangeIds);
  let importedExchanges = 0;
  let salientAtlasNodesCreated = 0;
  const maxAtlasNodes = Math.max(1, opts.maxAtlasNodes ?? DEFAULT_MAX_ATLAS_SALIENT_NODES);

  if (!dryRun) {
    const batchTurns: DirectStewardTurnInput[] = [];
    const firstTurnIdxByConv = new Map<string, number>();

    for (const conv of conversations) {
      for (const ex of conv.exchanges) {
        if (ex.userPrompt) {
          if (!firstTurnIdxByConv.has(conv.conversationId)) {
            firstTurnIdxByConv.set(conv.conversationId, batchTurns.length);
          }
          batchTurns.push({
            channel: "gemini_app",
            peerId: conv.conversationId,
            role: "user",
            content: ex.userPrompt,
            createdAtMs: ex.timestampMs,
          });
        }
        if (ex.assistantResponse) {
          batchTurns.push({
            channel: "gemini_app",
            peerId: conv.conversationId,
            role: "assistant",
            content: ex.assistantResponse,
            createdAtMs: ex.timestampMs + 1,
          });
        }
        importedSet.add(ex.exchangeId);
        importedExchanges++;
      }
    }

    const batchResults =
      typeof opts.chatRecall.recordDirectStewardTurnsBatch === "function"
        ? opts.chatRecall.recordDirectStewardTurnsBatch(batchTurns)
        : batchTurns.map((t) => opts.chatRecall.recordDirectStewardTurn(t));

    const allSalient = conversations.filter((c) => c.salient);
    const salientConversations = allSalient.length > maxAtlasNodes ? allSalient.slice(-maxAtlasNodes) : allSalient;
    const sealCutoffIndex = Math.max(0, salientConversations.length - MAX_SEALED_ENVELOPES_PER_IMPORT);
    const batchNodes: AtlasNodePatchItem[] = [];
    const batchEdges: AtlasEdgePatchItem[] = [];

    for (let sIdx = 0; sIdx < salientConversations.length; sIdx++) {
      const conv = salientConversations[sIdx]!;
      const firstIdx = firstTurnIdxByConv.get(conv.conversationId);
      const firstEpisodeId =
        firstIdx !== undefined
          ? (batchResults[firstIdx]?.episodeId ??
            buildEpisodeAnchorId({
              channel: "gemini_app",
              createdAtMs: conv.exchanges[0]?.timestampMs ?? conv.startedAtMs,
              content: conv.exchanges[0]?.userPrompt ?? conv.title,
            }))
          : buildEpisodeAnchorId({
              channel: "gemini_app",
              createdAtMs: conv.startedAtMs,
              content: conv.title,
            });

      const safeConvSlug = conv.conversationId.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 48);
      const transcriptDigest = conv.exchanges
        .slice(0, 6)
        .map((e) => `Q: ${e.userPrompt.slice(0, 160)}\nA: ${e.assistantResponse.slice(0, 220)}`)
        .join("\n---\n");

      if (sIdx >= sealCutoffIndex) {
        sealExternalEvent({
          workspaceDir: sealWorkspaceDir,
          source: "gemini_takeout",
          eventType: "history.imported",
          eventId: `tk_${safeConvSlug}`,
          title: conv.title,
          body: transcriptDigest,
          payload: {
            conversationId: conv.conversationId,
            startedAtIso: conv.startedAtIso,
            endedAtIso: conv.endedAtIso,
            turnCount: conv.exchanges.length,
          },
          privilegedFieldMode: "strip",
        });
      }

      const episodeNodeId = `episode:${firstEpisodeId}`;
      const candidateNodeId = `gemini:takeout:${safeConvSlug}`;
      const existingNode = opts.atlas.getNode(candidateNodeId);
      if (!existingNode || (existingNode.stratum !== "crystallized_wisdom" && existingNode.sourceTrust !== "owner_confirmed")) {
        batchNodes.push(
          {
            id: episodeNodeId,
            plane: conv.inferredPlane,
            stratum: "raw_episodic",
            kind: "episode",
            name: sanitizeForAtlas(`[Gemini Takeout] ${conv.title}`, 120),
            summary: sanitizeForAtlas(transcriptDigest, 480),
            tags: ["episode", "gemini_app", "gemini_takeout"],
            principalAcl: ["owner:M"],
            sourceTrust: "external_untrusted",
            confidence: 0.72,
          },
          {
            id: candidateNodeId,
            plane: conv.inferredPlane,
            stratum: "digested_state",
            kind: conv.inferredPlane.startsWith("domain_work") ? "project" : "concept",
            name: sanitizeForAtlas(conv.title, 120),
            summary: sanitizeForAtlas(transcriptDigest, 720),
            tags: ["gemini_app", "gemini_takeout"],
            principalAcl: conv.inferredPlane === "owner_life" ? ["owner:M"] : ["sugent_self", "owner:M"],
            sourceTrust: "llm_inferred",
            decayPolicy: "never",
            confidence: 0.68,
          },
        );
        batchEdges.push({
          plane: conv.inferredPlane,
          from: candidateNodeId,
          relation: "derived_from_episode",
          to: episodeNodeId,
          weight: 1,
          source: "gemini_takeout_importer",
          principalAcl: ["owner:M"],
        });
        salientAtlasNodesCreated++;
      }
    }

    if (batchNodes.length > 0 || batchEdges.length > 0) {
      opts.atlas.applyDelta(
        { nodes: batchNodes, edges: batchEdges, writeAuthority: "external_ingested" },
        nowIso,
      );
    }

    let coldFootprintsIndexed = 0;
    if (opts.envSources && prepared.footprints.length > 0) {
      const sourceId = "google_takeout_footprint";
      const collectionId = "activity_stream";
      if (!opts.envSources.getManifest(sourceId)) {
        opts.envSources.upsertManifest({
          schemaVersion: "1.0",
          sourceId,
          sourceKind: "chat_archive",
          manifestEtag: "takeout-footprint-v1",
          generatedAtIso: nowIso,
          ttlMs: 86_400_000,
          capabilities: { supportsChangesCursor: false, supportsWebhookOrSsePush: false, supportsRangeBlobFetch: false },
          rbac: { delegatorSub: "owner:M", compartment: "personal_memory", grantedScopes: ["read:cold_index"], writeBack: "none", requiresThirdPartyPiiScrub: false },
          collections: [{ collectionId, title: "Google Activity Footprints", modalities: ["text"], syncMode: "incremental_watermark", highWatermark: null, approxUnreadCount: 0, supportsTombstones: false, estimatedAvgTokens: 24 }],
        });
      }
      for (let i = 0; i < prepared.footprints.length; i += 500) {
        const chunk = prepared.footprints.slice(i, i + 500);
        const batchRes = opts.envSources.ingestChangeBatchAtomic({
          sourceId,
          collectionId,
          syncMode: "incremental_watermark",
          compartment: "personal_memory",
          originChannel: "google_takeout_footprint",
          nextCursor: String(i + chunk.length),
          items: chunk.map((fp) => ({
            recordId: fp.recordId,
            op: "upsert" as const,
            eventTimestampMs: fp.timestampMs,
            authorKind: "external_system" as const,
            sourceContentHash: sha256Hex(`${fp.recordId}:${fp.inlineText}`).slice(0, 16),
            inlineText: fp.inlineText,
            originChannel: fp.originChannel,
          })),
          nowIso,
        });
        coldFootprintsIndexed += batchRes.insertedCount;
      }
    }

    const tmpLedger = `${ledgerPath}.tmp`;
    fs.writeFileSync(
      tmpLedger,
      `${JSON.stringify({ version: 1, updatedAt: nowIso, exchangeIds: Array.from(importedSet) }, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    fs.renameSync(tmpLedger, ledgerPath);
    try {
      fs.chmodSync(ledgerPath, 0o600);
    } catch {
      // ignore chmod on unsupported fs
    }
    return {
      ok: true,
      detectedSourceFiles: prepared.detectedSourceFiles,
      totalExchangesParsed: prepared.totalExchangesParsed,
      deduplicatedExchanges: prepared.deduplicatedExchanges,
      importedExchanges,
      reconstructedConversations: conversations.length,
      salientAtlasNodesCreated,
      coldFootprintsIndexed,
      skippedNonGeminiActivities: prepared.skippedNonGeminiActivities,
      dryRun,
      conversationsPreview: conversations.slice(0, 20).map((c) => ({
        conversationId: c.conversationId,
        title: c.title,
        turnCount: c.exchanges.length,
        startedAtIso: c.startedAtIso,
        salient: c.salient,
        plane: c.inferredPlane,
      })),
    };
  } else {
    importedExchanges = conversations.reduce((acc, c) => acc + c.exchanges.length, 0);
    salientAtlasNodesCreated = Math.min(maxAtlasNodes, conversations.filter((c) => c.salient).length);
  }

  return {
    ok: true,
    detectedSourceFiles: prepared.detectedSourceFiles,
    totalExchangesParsed: prepared.totalExchangesParsed,
    deduplicatedExchanges: prepared.deduplicatedExchanges,
    importedExchanges,
    reconstructedConversations: conversations.length,
    salientAtlasNodesCreated,
    skippedNonGeminiActivities: prepared.skippedNonGeminiActivities,
    dryRun,
    conversationsPreview: conversations.slice(0, 20).map((c) => ({
      conversationId: c.conversationId,
      title: c.title,
      turnCount: c.exchanges.length,
      startedAtIso: c.startedAtIso,
      salient: c.salient,
      plane: c.inferredPlane,
    })),
  };
}

export function importGeminiTakeoutArchive(opts: ImportGeminiTakeoutOptions): ImportGeminiTakeoutResult {
  const nowIso = opts.nowIso ? opts.nowIso() : new Date().toISOString();
  const prepared = prepareGeminiTakeoutConversations({
    sourcePath: opts.sourcePath,
    dataDir: opts.dataDir,
    ...(opts.dryRun !== undefined ? { dryRun: opts.dryRun } : {}),
    ...(opts.maxConversations !== undefined ? { maxConversations: opts.maxConversations } : {}),
    ...(opts.maxZipUncompressedBytes !== undefined ? { maxZipUncompressedBytes: opts.maxZipUncompressedBytes } : {}),
    nowIso,
  });
  return finalizeTakeoutCommitSync(prepared, opts, nowIso);
}

const yieldEventLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function resolveTakeoutWorkerScriptPath(): string | undefined {
  try {
    const selfPath = fileURLToPath(import.meta.url);
    if (selfPath.endsWith(".js") && fs.existsSync(selfPath)) {
      return selfPath;
    }
    const distCandidate = path.resolve(process.cwd(), "dist/src/sugent/gemini-takeout-importer.js");
    if (fs.existsSync(distCandidate)) {
      return distCandidate;
    }
  } catch {
    // fallback to main-thread yielded parse
  }
  return undefined;
}

function runPrepareInWorker(params: {
  sourcePath: string;
  dataDir: string;
  dryRun?: boolean;
  maxConversations?: number;
  maxZipUncompressedBytes?: number;
  nowIso: string;
  timeoutMs: number;
}): Promise<PreparedTakeoutPayload> {
  const workerScript = resolveTakeoutWorkerScriptPath();
  if (!workerScript) {
    return Promise.resolve().then(() => prepareGeminiTakeoutConversations(params));
  }

  return new Promise<PreparedTakeoutPayload>((resolve) => {
    let settled = false;
    const worker = new Worker(workerScript, {
      workerData: {
        kind: "sugent_takeout_parse_worker",
        sourcePath: params.sourcePath,
        dataDir: params.dataDir,
        ...(params.dryRun !== undefined ? { dryRun: params.dryRun } : {}),
        ...(params.maxConversations !== undefined ? { maxConversations: params.maxConversations } : {}),
        ...(params.maxZipUncompressedBytes !== undefined ? { maxZipUncompressedBytes: params.maxZipUncompressedBytes } : {}),
        nowIso: params.nowIso,
      },
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void worker.terminate();
      resolve({
        ok: false,
        errorResult: {
          ok: false,
          errorCode: "IMPORT_TIMEOUT",
          remediationZh: `Takeout 归档后台解析超过 ${Math.round(params.timeoutMs / 1000)} 秒安全时限已自动熔断（主服务未受影响），建议分批设置 maxConversations 或直接导入解压后的 MyActivity.json。`,
          detectedSourceFiles: [],
          totalExchangesParsed: 0,
          deduplicatedExchanges: 0,
          importedExchanges: 0,
          reconstructedConversations: 0,
          salientAtlasNodesCreated: 0,
          dryRun: Boolean(params.dryRun),
          conversationsPreview: [],
        },
        detectedSourceFiles: [],
        totalExchangesParsed: 0,
        deduplicatedExchanges: 0,
        existingExchangeIds: [],
        conversations: [],
        footprints: [],
        skippedNonGeminiActivities: 0,
      });
    }, params.timeoutMs);
    timer.unref?.();

    worker.once("message", (msg: { ok?: boolean; prepared?: PreparedTakeoutPayload; message?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (msg && msg.ok && msg.prepared) {
        resolve(msg.prepared);
      } else {
        resolve({
          ok: false,
          errorResult: {
            ok: false,
            errorCode: "INVALID_TAKEOUT_FORMAT",
            remediationZh: `Takeout Worker 解析异常：${msg?.message ?? "未知错误"}`,
            detectedSourceFiles: [],
            totalExchangesParsed: 0,
            deduplicatedExchanges: 0,
            importedExchanges: 0,
            reconstructedConversations: 0,
            salientAtlasNodesCreated: 0,
            dryRun: Boolean(params.dryRun),
            conversationsPreview: [],
          },
          detectedSourceFiles: [],
          totalExchangesParsed: 0,
          deduplicatedExchanges: 0,
          existingExchangeIds: [],
          conversations: [],
          footprints: [],
          skippedNonGeminiActivities: 0,
        });
      }
    });

    worker.once("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ok: false,
        errorResult: {
          ok: false,
          errorCode: "INVALID_TAKEOUT_FORMAT",
          remediationZh: `Takeout Worker 线程错误：${err.message}`,
          detectedSourceFiles: [],
          totalExchangesParsed: 0,
          deduplicatedExchanges: 0,
          importedExchanges: 0,
          reconstructedConversations: 0,
          salientAtlasNodesCreated: 0,
          dryRun: Boolean(params.dryRun),
          conversationsPreview: [],
        },
        detectedSourceFiles: [],
        totalExchangesParsed: 0,
        deduplicatedExchanges: 0,
        existingExchangeIds: [],
        conversations: [],
        footprints: [],
        skippedNonGeminiActivities: 0,
      });
    });

    worker.once("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ok: false,
        errorResult: {
          ok: false,
          errorCode: "INVALID_TAKEOUT_FORMAT",
          remediationZh: `Takeout Worker 异常退出（code ${code}）`,
          detectedSourceFiles: [],
          totalExchangesParsed: 0,
          deduplicatedExchanges: 0,
          importedExchanges: 0,
          reconstructedConversations: 0,
          salientAtlasNodesCreated: 0,
          dryRun: Boolean(params.dryRun),
          conversationsPreview: [],
        },
        detectedSourceFiles: [],
        totalExchangesParsed: 0,
        deduplicatedExchanges: 0,
        existingExchangeIds: [],
        conversations: [],
        footprints: [],
        skippedNonGeminiActivities: 0,
      });
    });
  });
}

/**
 * 面向在线 Web 服务（`sugent-gce-hub`）的非阻塞异步导入器：
 * 1. 将 ZIP 解压、JSON/HTML 清洗与会话重组隔离至独立 `worker_threads` 子线程（带超时强杀熔断）；
 * 2. 主线程落库按分片 `setImmediate` 让出事件循环，确保导入期间聊天网页与 MCP 请求零卡顿。
 */
export async function importGeminiTakeoutArchiveAsync(
  opts: ImportGeminiTakeoutOptions,
): Promise<ImportGeminiTakeoutResult> {
  const nowIso = opts.nowIso ? opts.nowIso() : new Date().toISOString();
  const timeoutMs = Math.max(1000, opts.workerTimeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS);
  const prepared = await runPrepareInWorker({
    sourcePath: opts.sourcePath,
    dataDir: opts.dataDir,
    ...(opts.dryRun !== undefined ? { dryRun: opts.dryRun } : {}),
    ...(opts.maxConversations !== undefined ? { maxConversations: opts.maxConversations } : {}),
    ...(opts.maxZipUncompressedBytes !== undefined ? { maxZipUncompressedBytes: opts.maxZipUncompressedBytes } : {}),
    nowIso,
    timeoutMs,
  });

  if (!prepared.ok && prepared.errorResult) {
    return prepared.errorResult;
  }

  const dryRun = Boolean(opts.dryRun);
  const conversations = prepared.conversations;
  const maxAtlasNodes = Math.max(1, opts.maxAtlasNodes ?? DEFAULT_MAX_ATLAS_SALIENT_NODES);

  if (dryRun) {
    return finalizeTakeoutCommitSync(prepared, opts, nowIso);
  }

  const stewardDir = path.join(opts.dataDir, "sugent-stewardship");
  const sealWorkspaceDir = path.join(stewardDir, "seal-workspace");
  const ledgerPath = path.join(stewardDir, "gemini-takeout-imported.json");
  fs.mkdirSync(stewardDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(sealWorkspaceDir, { recursive: true, mode: 0o700 });

  const importedSet = new Set<string>(prepared.existingExchangeIds);
  let importedExchanges = 0;
  let salientAtlasNodesCreated = 0;

  const batchTurns: DirectStewardTurnInput[] = [];
  const firstTurnIdxByConv = new Map<string, number>();

  for (const conv of conversations) {
    for (const ex of conv.exchanges) {
      if (ex.userPrompt) {
        if (!firstTurnIdxByConv.has(conv.conversationId)) {
          firstTurnIdxByConv.set(conv.conversationId, batchTurns.length);
        }
        batchTurns.push({
          channel: "gemini_app",
          peerId: conv.conversationId,
          role: "user",
          content: ex.userPrompt,
          createdAtMs: ex.timestampMs,
        });
      }
      if (ex.assistantResponse) {
        batchTurns.push({
          channel: "gemini_app",
          peerId: conv.conversationId,
          role: "assistant",
          content: ex.assistantResponse,
          createdAtMs: ex.timestampMs + 1,
        });
      }
      importedSet.add(ex.exchangeId);
      importedExchanges++;
    }
  }

  // Write JSONL turns in yielded chunks of 600 so HTTP event loop never stalls > 15ms
  const batchResults: Array<{ episodeId?: string }> = [];
  const TURN_CHUNK = 600;
  for (let offset = 0; offset < batchTurns.length; offset += TURN_CHUNK) {
    const slice = batchTurns.slice(offset, offset + TURN_CHUNK);
    const chunkRes =
      typeof opts.chatRecall.recordDirectStewardTurnsBatch === "function"
        ? opts.chatRecall.recordDirectStewardTurnsBatch(slice)
        : slice.map((t) => opts.chatRecall.recordDirectStewardTurn(t));
    batchResults.push(...chunkRes);
    await yieldEventLoop();
  }

  const allSalient = conversations.filter((c) => c.salient);
  const salientConversations = allSalient.length > maxAtlasNodes ? allSalient.slice(-maxAtlasNodes) : allSalient;
  const sealCutoffIndex = Math.max(0, salientConversations.length - MAX_SEALED_ENVELOPES_PER_IMPORT);

  const ATLAS_CHUNK = 120;
  for (let base = 0; base < salientConversations.length; base += ATLAS_CHUNK) {
    const chunkNodes: AtlasNodePatchItem[] = [];
    const chunkEdges: AtlasEdgePatchItem[] = [];
    const end = Math.min(salientConversations.length, base + ATLAS_CHUNK);

    for (let sIdx = base; sIdx < end; sIdx++) {
      const conv = salientConversations[sIdx]!;
      const firstIdx = firstTurnIdxByConv.get(conv.conversationId);
      const firstEpisodeId =
        firstIdx !== undefined
          ? (batchResults[firstIdx]?.episodeId ??
            buildEpisodeAnchorId({
              channel: "gemini_app",
              createdAtMs: conv.exchanges[0]?.timestampMs ?? conv.startedAtMs,
              content: conv.exchanges[0]?.userPrompt ?? conv.title,
            }))
          : buildEpisodeAnchorId({
              channel: "gemini_app",
              createdAtMs: conv.startedAtMs,
              content: conv.title,
            });

      const safeConvSlug = conv.conversationId.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 48);
      const transcriptDigest = conv.exchanges
        .slice(0, 6)
        .map((e) => `Q: ${e.userPrompt.slice(0, 160)}\nA: ${e.assistantResponse.slice(0, 220)}`)
        .join("\n---\n");

      if (sIdx >= sealCutoffIndex) {
        sealExternalEvent({
          workspaceDir: sealWorkspaceDir,
          source: "gemini_takeout",
          eventType: "history.imported",
          eventId: `tk_${safeConvSlug}`,
          title: conv.title,
          body: transcriptDigest,
          payload: {
            conversationId: conv.conversationId,
            startedAtIso: conv.startedAtIso,
            endedAtIso: conv.endedAtIso,
            turnCount: conv.exchanges.length,
          },
          privilegedFieldMode: "strip",
        });
      }

      const episodeNodeId = `episode:${firstEpisodeId}`;
      const candidateNodeId = `gemini:takeout:${safeConvSlug}`;
      const existingNode = opts.atlas.getNode(candidateNodeId);
      if (!existingNode || (existingNode.stratum !== "crystallized_wisdom" && existingNode.sourceTrust !== "owner_confirmed")) {
        chunkNodes.push(
          {
            id: episodeNodeId,
            plane: conv.inferredPlane,
            stratum: "raw_episodic",
            kind: "episode",
            name: sanitizeForAtlas(`[Gemini Takeout] ${conv.title}`, 120),
            summary: sanitizeForAtlas(transcriptDigest, 480),
            tags: ["episode", "gemini_app", "gemini_takeout"],
            principalAcl: ["owner:M"],
            sourceTrust: "external_untrusted",
            confidence: 0.72,
          },
          {
            id: candidateNodeId,
            plane: conv.inferredPlane,
            stratum: "digested_state",
            kind: conv.inferredPlane.startsWith("domain_work") ? "project" : "concept",
            name: sanitizeForAtlas(conv.title, 120),
            summary: sanitizeForAtlas(transcriptDigest, 720),
            tags: ["gemini_app", "gemini_takeout"],
            principalAcl: conv.inferredPlane === "owner_life" ? ["owner:M"] : ["sugent_self", "owner:M"],
            sourceTrust: "llm_inferred",
            decayPolicy: "never",
            confidence: 0.68,
          },
        );
        chunkEdges.push({
          plane: conv.inferredPlane,
          from: candidateNodeId,
          relation: "derived_from_episode",
          to: episodeNodeId,
          weight: 1,
          source: "gemini_takeout_importer",
          principalAcl: ["owner:M"],
        });
        salientAtlasNodesCreated++;
      }
    }

    if (chunkNodes.length > 0 || chunkEdges.length > 0) {
      opts.atlas.applyDelta(
        { nodes: chunkNodes, edges: chunkEdges, writeAuthority: "external_ingested" },
        nowIso,
      );
    }
    await yieldEventLoop();
  }

  const tmpLedger = `${ledgerPath}.tmp`;
  fs.writeFileSync(
    tmpLedger,
    `${JSON.stringify({ version: 1, updatedAt: nowIso, exchangeIds: Array.from(importedSet) }, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  fs.renameSync(tmpLedger, ledgerPath);
  try {
    fs.chmodSync(ledgerPath, 0o600);
  } catch {
    // ignore chmod on unsupported fs
  }

  return {
    ok: true,
    detectedSourceFiles: prepared.detectedSourceFiles,
    totalExchangesParsed: prepared.totalExchangesParsed,
    deduplicatedExchanges: prepared.deduplicatedExchanges,
    importedExchanges,
    reconstructedConversations: conversations.length,
    salientAtlasNodesCreated,
    dryRun,
    conversationsPreview: conversations.slice(0, 20).map((c) => ({
      conversationId: c.conversationId,
      title: c.title,
      turnCount: c.exchanges.length,
      startedAtIso: c.startedAtIso,
      salient: c.salient,
      plane: c.inferredPlane,
    })),
  };
}

if (!isMainThread && parentPort && workerData && (workerData as { kind?: string }).kind === "sugent_takeout_parse_worker") {
  const wd = workerData as {
    sourcePath: string;
    dataDir: string;
    dryRun?: boolean;
    maxConversations?: number;
    maxZipUncompressedBytes?: number;
    nowIso: string;
  };
  try {
    const prepared = prepareGeminiTakeoutConversations(wd);
    parentPort.postMessage({ ok: true, prepared });
  } catch (err) {
    parentPort.postMessage({
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}
