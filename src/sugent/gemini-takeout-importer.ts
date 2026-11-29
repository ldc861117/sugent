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
import zlib from "node:zlib";
import { looksSecret } from "../agent/memory.js";
import {
  buildEpisodeAnchorId,
  redactTranscriptSecrets,
  type ChatTranscriptRecallService,
  type DirectStewardTurnInput,
} from "./chat-transcript-recall.js";
import { sealExternalEvent } from "./security-envelope.js";
import type { GraphPlaneId, StereoscopicAtlas } from "./stereoscopic-atlas.js";

type AtlasDeltaInput = Parameters<StereoscopicAtlas["applyDelta"]>[0];
type AtlasNodePatchItem = NonNullable<AtlasDeltaInput["nodes"]>[number];
type AtlasEdgePatchItem = NonNullable<AtlasDeltaInput["edges"]>[number];

const DEFAULT_MAX_ZIP_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;
const MAX_SEALED_ENVELOPES_PER_IMPORT = 50;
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
  | "INVALID_TAKEOUT_FORMAT";

export interface ImportGeminiTakeoutOptions {
  sourcePath: string;
  dataDir: string;
  atlas: StereoscopicAtlas;
  chatRecall: ChatTranscriptRecallService;
  dryRun?: boolean;
  maxConversations?: number;
  maxZipUncompressedBytes?: number;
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

function decodeHtmlEntities(html: string): string {
  return html
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/gi, "&");
}

export function stripHtmlPreservingStructure(rawHtml: string): string {
  if (!rawHtml) return "";
  const withBreaks = rawHtml
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(?:p|div|li|h[1-6]|tr|blockquote)\s*>/gi, "\n")
    .replace(/<\s*pre[^>]*>\s*<\s*code[^>]*>/gi, "\n```\n")
    .replace(/<\/\s*code\s*>\s*<\/\s*pre\s*>/gi, "\n```\n")
    .replace(/<\s*pre[^>]*>/gi, "\n```\n")
    .replace(/<\/\s*pre\s*>/gi, "\n```\n")
    .replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(withBreaks)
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
    const ts = parseTimestamp(rec.time ?? rec.timestamp, fallbackNowMs + i * 1000);
    const titleUrl = typeof rec.titleUrl === "string" ? rec.titleUrl : undefined;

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
  const blocks = rawHtml.split(/<div[^>]*class="[^"]*\bouter-cell\b[^"]*"[^>]*>/i).slice(1);
  const out: ParsedGeminiExchange[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i] ?? "";
    const urlMatch = /href="(https:\/\/gemini\.google\.com\/app\/(?:c\/)?[A-Za-z0-9_-]+[^"]*)"/i.exec(block);
    const convId = extractConversationIdFromUrl(urlMatch?.[1]) ?? `gem_html_${fallbackNowMs}_${i + 1}`;

    const contentCellMatch = /<div[^>]*class="[^"]*\bcontent-cell\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(block);
    const cellBody = contentCellMatch?.[1] ?? block;
    const textLines = stripHtmlPreservingStructure(cellBody)
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (textLines.length === 0) continue;

    let tsMs = fallbackNowMs + i * 1000;
    let dateLineIdx = -1;
    for (let li = textLines.length - 1; li >= 0; li--) {
      const candidate = textLines[li] ?? "";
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
    const promptMatch = /^(?:Prompted|Used Gemini Apps\s*[-—:]?\s*|提问[：:\s]*)([\s\S]*)$/i.exec(firstLine);
    const userPrompt = (promptMatch?.[1]?.trim() || firstLine).trim();
    const assistantResponse = bodyLines.slice(1).join("\n").trim();
    if (!userPrompt && !assistantResponse) continue;

    const tsIso = new Date(tsMs).toISOString();
    const exchangeId = sha256Hex(`${convId}:${tsIso}:${userPrompt}:${assistantResponse}`).slice(0, 24);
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

const WORK_SIGNAL_RE =
  /(?:架构|代码|接口|仓库|部署|合同|报价|客户|项目|需求|规划|重构|单测|协议|模型|路由|agent|api|mcp|oauth|typescript|python|docker|git|roadmap|pr\b)/i;
const TRIVIAL_NOISE_RE =
  /^(?:你好|嗨|在吗|谢谢|好的|ok|hello|hi|thanks|thank you|test|测试|1+1|今天星期几|今天天气怎么样)[!！.。?？\s]*$/i;

function effectiveSemanticLength(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += /\p{Script=Han}/u.test(ch) ? 3 : 1;
  }
  return units;
}

function evaluateConversationSalienceAndPlane(exchanges: readonly ParsedGeminiExchange[]): {
  salient: boolean;
  plane: GraphPlaneId;
} {
  const combinedPrompt = exchanges.map((e) => e.userPrompt).join("\n").trim();
  const combinedReply = exchanges.map((e) => e.assistantResponse).join("\n").trim();
  const combinedAll = `${combinedPrompt}\n${combinedReply}`.trim();
  const plane: GraphPlaneId = WORK_SIGNAL_RE.test(combinedAll) ? "domain_work:default" : "owner_life";

  if (exchanges.length === 1 && TRIVIAL_NOISE_RE.test(combinedPrompt) && effectiveSemanticLength(combinedAll) < 240) {
    return { salient: false, plane };
  }
  if (exchanges.length >= 2) {
    return { salient: true, plane };
  }
  if (effectiveSemanticLength(combinedPrompt) >= 30 || effectiveSemanticLength(combinedAll) >= 90) {
    return { salient: true, plane };
  }
  return { salient: false, plane };
}

function deriveConversationTitle(exchanges: readonly ParsedGeminiExchange[], fallbackId: string): string {
  for (const ex of exchanges) {
    const clean = ex.userPrompt.replace(/\s+/g, " ").trim();
    if (clean && clean.toLowerCase() !== "used gemini apps") {
      return clean.length > 64 ? `${clean.slice(0, 64)}…` : clean;
    }
  }
  for (const ex of exchanges) {
    const clean = ex.assistantResponse.replace(/\s+/g, " ").trim();
    if (clean) return clean.length > 64 ? `${clean.slice(0, 64)}…` : clean;
  }
  return `Gemini 历史会话 (${fallbackId})`;
}

export function reconstructGeminiConversations(
  exchanges: readonly ParsedGeminiExchange[],
): ReconstructedGeminiConversation[] {
  const grouped = new Map<string, ParsedGeminiExchange[]>();
  for (const ex of exchanges) {
    const list = grouped.get(ex.conversationId) ?? [];
    list.push(ex);
    grouped.set(ex.conversationId, list);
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
): { entries: ExtractedArchiveEntry[]; allFileNames: string[] } {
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

      if (!isGeminiActivityFilePath(fileName)) {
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
      entries.push({
        relativePath: fileName,
        contentUtf8: outBuf.toString("utf8"),
      });
    }

    return { entries, allFileNames };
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

function isGeminiActivityFilePath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, "/").toLowerCase();
  const base = path.posix.basename(norm);
  if (norm.includes("gemini apps/") && (base.startsWith("myactivity.") || base.startsWith("my activity."))) {
    return true;
  }
  if (norm.includes("gemini 应用/") && (base.startsWith("myactivity.") || base.includes("记录."))) {
    return true;
  }
  return base === "myactivity.json" || base === "myactivity.html";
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

export function importGeminiTakeoutArchive(opts: ImportGeminiTakeoutOptions): ImportGeminiTakeoutResult {
  const nowIso = opts.nowIso ? opts.nowIso() : new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const dryRun = Boolean(opts.dryRun);
  const resolvedSource = path.resolve(String(opts.sourcePath ?? "").trim());

  if (!opts.sourcePath || !fs.existsSync(resolvedSource)) {
    return {
      ok: false,
      errorCode: "SOURCE_NOT_FOUND",
      remediationZh: `未找到导入源路径：${opts.sourcePath}`,
      detectedSourceFiles: [],
      totalExchangesParsed: 0,
      deduplicatedExchanges: 0,
      importedExchanges: 0,
      reconstructedConversations: 0,
      salientAtlasNodesCreated: 0,
      dryRun,
      conversationsPreview: [],
    };
  }

  let candidateEntries: ExtractedArchiveEntry[] = [];
  let allRelativePaths: string[] = [];

  try {
    const stat = fs.statSync(resolvedSource);
    if (stat.isDirectory()) {
      const files = walkDirectoryFiles(resolvedSource);
      allRelativePaths = files.map((f) => path.relative(resolvedSource, f).replace(/\\/g, "/"));
      for (const fullPath of files) {
        const rel = path.relative(resolvedSource, fullPath).replace(/\\/g, "/");
        if (isGeminiActivityFilePath(rel)) {
          candidateEntries.push({
            relativePath: rel,
            contentUtf8: fs.readFileSync(fullPath, "utf8"),
          });
        }
      }
    } else if (resolvedSource.toLowerCase().endsWith(".zip")) {
      const unzipped = readZipActivityEntriesFromFile(
        resolvedSource,
        opts.maxZipUncompressedBytes ?? DEFAULT_MAX_ZIP_UNCOMPRESSED_BYTES,
      );
      allRelativePaths = unzipped.allFileNames;
      candidateEntries = unzipped.entries;
    } else {
      const baseName = path.basename(resolvedSource);
      allRelativePaths = [baseName];
      candidateEntries = [
        {
          relativePath: baseName,
          contentUtf8: fs.readFileSync(resolvedSource, "utf8"),
        },
      ];
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ZIP_SIZE_LIMIT_EXCEEDED") {
      return {
        ok: false,
        errorCode: "ZIP_SIZE_LIMIT_EXCEEDED",
        remediationZh: "Takeout ZIP 解压体积超出单次安全上限，请先在本地解压出 My Activity/Gemini Apps/MyActivity.json 后导入。",
        detectedSourceFiles: [],
        totalExchangesParsed: 0,
        deduplicatedExchanges: 0,
        importedExchanges: 0,
        reconstructedConversations: 0,
        salientAtlasNodesCreated: 0,
        dryRun,
        conversationsPreview: [],
      };
    }
    return {
      ok: false,
      errorCode: "INVALID_TAKEOUT_FORMAT",
      remediationZh: `读取或解析归档失败：${err instanceof Error ? err.message : String(err)}`,
      detectedSourceFiles: [],
      totalExchangesParsed: 0,
      deduplicatedExchanges: 0,
      importedExchanges: 0,
      reconstructedConversations: 0,
      salientAtlasNodesCreated: 0,
      dryRun,
      conversationsPreview: [],
    };
  }

  // Prefer JSON over HTML if both exist in the same folder
  const jsonEntries = candidateEntries.filter((e) => e.relativePath.toLowerCase().endsWith(".json"));
  const selectedEntries = jsonEntries.length > 0 ? jsonEntries : candidateEntries;

  if (selectedEntries.length === 0) {
    if (hasGemsOnlySelectionSignature(allRelativePaths)) {
      return {
        ok: false,
        errorCode: "TAKEOUT_GEMS_ONLY_WRONG_SELECTION",
        remediationZh:
          "检测到归档仅包含「Gemini」产品目录（仅含自定义 Gems 配置，不含聊天记录）。请前往 takeout.google.com 取消全选 -> 勾选「My Activity (我的活动记录)」-> 在子项仅勾选「Gemini Apps」并切换为 JSON 格式重新导出。",
        detectedSourceFiles: allRelativePaths.slice(0, 10),
        totalExchangesParsed: 0,
        deduplicatedExchanges: 0,
        importedExchanges: 0,
        reconstructedConversations: 0,
        salientAtlasNodesCreated: 0,
        dryRun,
        conversationsPreview: [],
      };
    }
    return {
      ok: false,
      errorCode: "NO_GEMINI_ACTIVITY_FOUND",
      remediationZh:
        "归档中未找到 My Activity/Gemini Apps/MyActivity.json（或 .html）。请确认 Google 账号已开启 Gemini Apps Activity 并在 Takeout 中勾选了 My Activity -> Gemini Apps。",
      detectedSourceFiles: allRelativePaths.slice(0, 10),
      totalExchangesParsed: 0,
      deduplicatedExchanges: 0,
      importedExchanges: 0,
      reconstructedConversations: 0,
      salientAtlasNodesCreated: 0,
      dryRun,
      conversationsPreview: [],
    };
  }

  const parsedExchanges: ParsedGeminiExchange[] = [];
  try {
    for (const entry of selectedEntries) {
      if (entry.relativePath.toLowerCase().endsWith(".json")) {
        parsedExchanges.push(...parseGeminiTakeoutJson(entry.contentUtf8, nowMs));
      } else {
        parsedExchanges.push(...parseGeminiTakeoutHtml(entry.contentUtf8, nowMs));
      }
    }
  } catch (err) {
    return {
      ok: false,
      errorCode: "INVALID_TAKEOUT_FORMAT",
      remediationZh: `Takeout 文件格式解析失败：${err instanceof Error ? err.message : String(err)}`,
      detectedSourceFiles: selectedEntries.map((e) => e.relativePath),
      totalExchangesParsed: 0,
      deduplicatedExchanges: 0,
      importedExchanges: 0,
      reconstructedConversations: 0,
      salientAtlasNodesCreated: 0,
      dryRun,
      conversationsPreview: [],
    };
  }

  const stewardDir = path.join(opts.dataDir, "sugent-stewardship");
  const sealWorkspaceDir = path.join(stewardDir, "seal-workspace");
  const ledgerPath = path.join(stewardDir, "gemini-takeout-imported.json");
  fs.mkdirSync(stewardDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(sealWorkspaceDir, { recursive: true, mode: 0o700 });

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
  if (opts.maxConversations && opts.maxConversations > 0 && conversations.length > opts.maxConversations) {
    conversations = conversations.slice(-opts.maxConversations);
  }

  let importedExchanges = 0;
  let salientAtlasNodesCreated = 0;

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

    const salientConversations = conversations.filter((c) => c.salient);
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
      opts.atlas.applyDelta({ nodes: batchNodes, edges: batchEdges }, nowIso);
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
  } else {
    importedExchanges = conversations.reduce((acc, c) => acc + c.exchanges.length, 0);
    salientAtlasNodesCreated = conversations.filter((c) => c.salient).length;
  }

  return {
    ok: true,
    detectedSourceFiles: selectedEntries.map((e) => e.relativePath),
    totalExchangesParsed: parsedExchanges.length,
    deduplicatedExchanges,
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
