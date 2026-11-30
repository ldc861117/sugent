/**
 * 网页对话框图片粘贴/上传解析与安全校验模块（src/sugent/web-chat-images.ts）
 *
 * 严格约束：
 * - 白名单 MIME（image/png、image/jpeg、image/gif、image/webp），拒绝 SVG/HTML 等可执行类型；
 * - 魔数签名校验（PNG / JPEG / GIF / WEBP），防止伪造扩展名或非图像负载；
 * - 单条消息最多 4 张图，单张解码体积上限 10 MB（与 runtime.ts `MAX_INLINE_IMAGE_BYTES` 对齐）。
 */

export type AllowedWebChatImageMime = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

export const MAX_WEB_CHAT_IMAGES = 4;
export const MAX_WEB_CHAT_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_WEB_CHAT_JSON_BODY_BYTES = 16 * 1024 * 1024;

const ALLOWED_MIMES = new Set<string>(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const DATA_URL_RE = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;
const BASE64_RE = /^[A-Za-z0-9+/=\s]+$/;

export interface ParsedWebChatImage {
  mime: AllowedWebChatImageMime;
  data: Buffer;
  name?: string;
}

export class WebChatImageError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "WebChatImageError";
    this.code = code;
  }
}

function normalizeMime(raw: string): AllowedWebChatImageMime | undefined {
  const clean = raw.trim().toLowerCase();
  const mapped = clean === "image/jpg" ? "image/jpeg" : clean;
  return ALLOWED_MIMES.has(mapped) ? (mapped as AllowedWebChatImageMime) : undefined;
}

function matchesImageMagic(buf: Buffer, mime: AllowedWebChatImageMime): boolean {
  if (buf.length < 4) return false;
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/gif") {
    return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
  }
  if (mime === "image/webp") {
    return (
      buf.length >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    );
  }
  return false;
}

function sanitizeImageName(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const clean = raw
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.replace(/[\x00-\x1f\x7f<>:"|?*]/g, "")
    .trim()
    .slice(0, 80);
  return clean || undefined;
}

export function parseWebChatImages(raw: unknown): ParsedWebChatImage[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new WebChatImageError("INVALID_IMAGES_ARRAY", "images 字段必须是数组");
  }
  if (raw.length > MAX_WEB_CHAT_IMAGES) {
    throw new WebChatImageError("TOO_MANY_IMAGES", `单条消息最多附加 ${MAX_WEB_CHAT_IMAGES} 张图片`);
  }

  const parsed: ParsedWebChatImage[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") {
      throw new WebChatImageError("INVALID_IMAGE_ITEM", `第 ${i + 1} 张图片格式无效`);
    }
    const obj = entry as Record<string, unknown>;
    let rawMime = typeof obj.mimeType === "string" ? obj.mimeType : typeof obj.mime === "string" ? obj.mime : "";
    let rawBase64 = typeof obj.data === "string" ? obj.data.trim() : typeof obj.dataUrl === "string" ? obj.dataUrl.trim() : "";

    const dataUrlMatch = DATA_URL_RE.exec(rawBase64);
    if (dataUrlMatch) {
      if (!rawMime) rawMime = dataUrlMatch[1]!;
      rawBase64 = dataUrlMatch[2]!;
    }

    const mime = normalizeMime(rawMime);
    if (!mime) {
      throw new WebChatImageError("UNSUPPORTED_IMAGE_MIME", `不支持的图片格式（仅支持 PNG/JPEG/GIF/WebP）`);
    }
    const compactB64 = rawBase64.replace(/\s+/g, "");
    if (!compactB64 || !BASE64_RE.test(compactB64)) {
      throw new WebChatImageError("INVALID_IMAGE_BASE64", `第 ${i + 1} 张图片 base64 数据无效`);
    }
    const approxBytes = Math.floor((compactB64.length * 3) / 4);
    if (approxBytes > MAX_WEB_CHAT_IMAGE_BYTES + 16) {
      throw new WebChatImageError("IMAGE_TOO_LARGE", `单张图片大小不能超过 ${Math.round(MAX_WEB_CHAT_IMAGE_BYTES / (1024 * 1024))} MB`);
    }

    const data = Buffer.from(compactB64, "base64");
    if (data.length === 0 || data.length > MAX_WEB_CHAT_IMAGE_BYTES) {
      throw new WebChatImageError("IMAGE_TOO_LARGE", `单张图片大小须在 1 字节至 ${Math.round(MAX_WEB_CHAT_IMAGE_BYTES / (1024 * 1024))} MB 之间`);
    }
    if (!matchesImageMagic(data, mime)) {
      throw new WebChatImageError("INVALID_IMAGE_MAGIC", `第 ${i + 1} 张图片文件头与 ${mime} 不匹配`);
    }

    const name = sanitizeImageName(obj.name);
    parsed.push({ mime, data, ...(name ? { name } : {}) });
  }
  return parsed;
}
