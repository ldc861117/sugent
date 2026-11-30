/**
 * custom-openai 通道生图路由核心模块（src/sugent/custom-openai-media.ts）
 *
 * 零侵入扩展职责：
 * 1. 从已配置的 custom-openai 通道中发现具备生图能力的模型（显式能力标记 + 常见生图 ID 规则）；
 * 2. 为 custom-openai 生图模型提供简洁准确的本地 media_docs 文档，不强查 docs.modelflare.dev；
 * 3. 直连 custom-openai 通道生图，兼容 Chat Completions 多模态出图与 OpenAI Images API（含 /images/edits）
 *    并支持按配置指定协议与端点不兼容时的安全回退；
 * 4. 校验 PNG / JPEG / WebP / GIF 文件头魔数与 URL 下载安全（防 SSRF），全程严防 apiKey 泄露。
 */

import crypto from "node:crypto";
import { redactText, registerSecret } from "../log.js";
import type {
  CustomOpenAIImageProtocol,
  ProviderModelCapability,
} from "./provider-registry.js";

export type AllowedMediaImageMime =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/gif";

export type ResolvedCustomOpenAIProtocol = "chat_completions" | "images_api";

export interface CustomOpenAIMediaProviderConfig {
  id: string;
  name?: string;
  baseUrl: string;
  apiKey: string;
  enabled?: boolean;
  isDefault?: boolean;
  models?: string[];
  defaultModel?: string;
  imageModels?: string[];
  imageProtocol?: CustomOpenAIImageProtocol;
  modelCapabilities?: Record<string, ProviderModelCapability>;
  /** 可选目录覆写查询：返回 true/false 表示显式开启或关闭生图能力，undefined 表示走默认规则 */
  isCatalogImageModel?: (modelId: string) => boolean | undefined;
}

export interface DiscoveredCustomOpenAIImageModel {
  /** 暴露在 media_models 里的模型 ID（无冲突时为裸模型 ID，例如 gemini-3.1-flash-image） */
  id: string;
  /** 发往上游请求体的真实模型 ID */
  rawModelId: string;
  providerId: string;
  providerName: string;
  source: "custom-openai";
  protocol: CustomOpenAIImageProtocol;
  preferredProtocol: ResolvedCustomOpenAIProtocol;
  priority: number;
}

export interface ValidatedImageArtifact {
  data: Buffer;
  mime: AllowedMediaImageMime;
  ext: "png" | "jpg" | "webp" | "gif";
}

export interface CustomOpenAIGenerateImageResult {
  protocolUsed: ResolvedCustomOpenAIProtocol;
  endpointPath: string;
  images: ValidatedImageArtifact[];
}

export class CustomOpenAIMediaError extends Error {
  readonly code: string;
  readonly status?: number;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = "CustomOpenAIMediaError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

export const MAX_CUSTOM_OPENAI_IMAGE_BYTES = 50 * 1024 * 1024;
const REMOTE_DISCOVERY_CACHE_MS = 5 * 60_000;
const MAX_DOWNLOAD_REDIRECTS = 3;

const NON_IMAGE_GUARD_RE =
  /(^|[-_/])(embedding|embed|rerank|tts|whisper|lyria|audio|video|veo|sora|moderation)([-_./\d]|$)/i;

const IMAGE_MODEL_PATTERNS: readonly RegExp[] = [
  /^gemini[-_.].*image/i,
  /^gemini-image/i,
  /^gpt-image(?:[-_.]|$)/i,
  /^dall-e(?:[-_.]|$)/i,
  /^flux(?:[-_.\d]|$)/i,
  /^imagen(?:[-_.\d]|$)/i,
  /(?:^|[-_.])(image-gen|text-to-image|txt2img|stable-diffusion|sdxl|sd3|seedream|ideogram|recraft|kolors|cogview|midjourney|grok-2-image|qwen-image)(?:[-_.\d]|$)/i,
  /^wanx.*image/i,
  /-image(?:-preview|-gen|-generation)?$/i,
];

const MARKDOWN_DATA_URL_RE =
  /!\[[^\]]*\]\(\s*(data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+)\s*\)/gi;
const BARE_DATA_URL_RE =
  /data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]{16,}/gi;
const MARKDOWN_HTTP_URL_RE = /!\[[^\]]*\]\(\s*(https?:\/\/[^\s)]+)\s*\)/gi;
const EXACT_DATA_URL_RE =
  /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;
const RAW_BASE64_RE = /^[A-Za-z0-9+/=\s]{16,}$/;

interface RemoteModelDiscoveryEntry {
  id: string;
  explicitImage?: boolean;
}

const remoteModelsCache = new Map<
  string,
  { at: number; entries: RemoteModelDiscoveryEntry[] }
>();

export function clearCustomOpenAIMediaDiscoveryCache(): void {
  remoteModelsCache.clear();
}

/**
 * 脱敏所有日志与错误文本，确保 apiKey（原串、URL 编码形式及常见密钥格式）永不泄露。
 */
export function sanitizeCustomOpenAIMediaText(
  text: string,
  secrets: readonly (string | undefined | null)[] = [],
): string {
  let out = String(text ?? "");
  const cleanSecrets = secrets
    .map((s) => String(s ?? "").trim())
    .filter((s) => s.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const secret of cleanSecrets) {
    if (out.includes(secret)) {
      out = out.split(secret).join("***");
    }
    const encoded = encodeURIComponent(secret);
    if (encoded !== secret && out.includes(encoded)) {
      out = out.split(encoded).join("***");
    }
  }
  out = out.replace(
    /(authorization\s*[:=]\s*bearer\s+)[^\s"',;}\]]+/gi,
    "$1***",
  );
  return redactText(out);
}

/**
 * 判断模型 ID 是否匹配常见生图模型命名规则。
 */
export function isLikelyCustomOpenAIImageModel(modelId: string): boolean {
  const normalized = modelId.trim().toLowerCase();
  if (!normalized) return false;
  const leaf = normalized.includes("/")
    ? normalized.slice(normalized.lastIndexOf("/") + 1)
    : normalized;
  if (NON_IMAGE_GUARD_RE.test(leaf) || NON_IMAGE_GUARD_RE.test(normalized)) {
    return false;
  }
  return IMAGE_MODEL_PATTERNS.some((re) => re.test(leaf) || re.test(normalized));
}

/**
 * 推断 auto 模式下的首选生图协议：
 * Gemini 图片系列反代普遍走 /chat/completions；其余 OpenAI/Flux/Imagen 系列优先走 /images/generations。
 */
export function inferPreferredCustomOpenAIProtocol(
  modelId: string,
): ResolvedCustomOpenAIProtocol {
  const normalized = modelId.trim().toLowerCase();
  const leaf = normalized.includes("/")
    ? normalized.slice(normalized.lastIndexOf("/") + 1)
    : normalized;
  if (/^gemini[-_.].*image|^gemini-image/i.test(leaf)) {
    return "chat_completions";
  }
  return "images_api";
}

function stripOwnProviderPrefix(providerId: string, rawModelId: string): string {
  const trimmed = rawModelId.trim();
  const prefix = `${providerId}/`;
  if (trimmed.startsWith(prefix) && trimmed.length > prefix.length) {
    return trimmed.slice(prefix.length);
  }
  return trimmed;
}

function parseRemoteModelImageCapability(
  entry: Record<string, unknown>,
): boolean | undefined {
  if (entry.kind === "image" || entry.type === "image") return true;
  if (
    entry.image_route === "images" ||
    entry.image_route === "gemini-generate-content"
  ) {
    return true;
  }
  const caps = entry.capabilities;
  if (caps && typeof caps === "object" && !Array.isArray(caps)) {
    const c = caps as Record<string, unknown>;
    if (c.image_generation === true || c.image === true || c.images === true) {
      return true;
    }
    if (c.image_generation === false) return false;
  }
  for (const field of ["output_modalities", "modalities"]) {
    const arr = entry[field];
    if (Array.isArray(arr)) {
      const lowered = arr.map((x) => String(x ?? "").toLowerCase());
      if (
        lowered.includes("image") ||
        lowered.includes("image_gen") ||
        lowered.includes("image_generation")
      ) {
        return true;
      }
    }
  }
  return undefined;
}

async function fetchRemoteCustomOpenAIModels(
  provider: CustomOpenAIMediaProviderConfig,
  fetchImpl: typeof fetch,
): Promise<RemoteModelDiscoveryEntry[]> {
  const baseUrl = provider.baseUrl.replace(/\/+$/, "");
  if (!baseUrl) return [];
  const cacheKey = `${provider.id}::${baseUrl}`;
  const cached = remoteModelsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < REMOTE_DISCOVERY_CACHE_MS) {
    return cached.entries;
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  if (provider.apiKey.trim()) {
    registerSecret(provider.apiKey.trim());
    headers.Authorization = `Bearer ${provider.apiKey.trim()}`;
  }
  try {
    const res = await fetchImpl(`${baseUrl}/models`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      remoteModelsCache.set(cacheKey, { at: Date.now(), entries: [] });
      return [];
    }
    const body = (await res.json()) as {
      data?: Array<Record<string, unknown>>;
      models?: Array<Record<string, unknown>>;
    };
    const rawList = Array.isArray(body.data)
      ? body.data
      : Array.isArray(body.models)
        ? body.models
        : [];
    const entries: RemoteModelDiscoveryEntry[] = [];
    for (const item of rawList) {
      if (!item || typeof item !== "object") continue;
      const id = String(item.id ?? item.name ?? "").trim();
      if (!id) continue;
      entries.push({
        id,
        explicitImage: parseRemoteModelImageCapability(item),
      });
    }
    remoteModelsCache.set(cacheKey, { at: Date.now(), entries });
    return entries;
  } catch {
    remoteModelsCache.set(cacheKey, { at: Date.now(), entries: [] });
    return [];
  }
}

function lookupCapability(
  caps: Record<string, ProviderModelCapability> | undefined,
  rawModelId: string,
  providerId: string,
): ProviderModelCapability | undefined {
  if (!caps) return undefined;
  const direct =
    caps[rawModelId] ?? caps[`${providerId}/${rawModelId}`] ?? undefined;
  if (direct) return direct;
  const lower = rawModelId.toLowerCase();
  for (const [k, v] of Object.entries(caps)) {
    const clean = stripOwnProviderPrefix(providerId, k).toLowerCase();
    if (clean === lower) return v;
  }
  return undefined;
}

/**
 * 从所有启用的 custom-openai 通道发现可用生图模型。
 * 绝不在返回的模型对象中包含 apiKey。
 */
export async function discoverCustomOpenAIImageModels(
  providers: readonly CustomOpenAIMediaProviderConfig[],
  opts?: { fetchImpl?: typeof fetch },
): Promise<DiscoveredCustomOpenAIImageModel[]> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const activeProviders = providers
    .filter((p) => p.enabled !== false && Boolean(p.baseUrl?.trim()))
    .sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));

  const out: DiscoveredCustomOpenAIImageModel[] = [];
  const usedDisplayIds = new Set<string>();
  let order = 0;

  for (const provider of activeProviders) {
    const explicitImageSet = new Set(
      (provider.imageModels ?? [])
        .map((m) => stripOwnProviderPrefix(provider.id, m).toLowerCase())
        .filter(Boolean),
    );
    const candidateMap = new Map<string, { rawModelId: string; remoteExplicit?: boolean }>();

    const addCandidate = (raw: string, remoteExplicit?: boolean) => {
      const cleaned = stripOwnProviderPrefix(provider.id, raw);
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      const prev = candidateMap.get(key);
      if (!prev) {
        candidateMap.set(key, { rawModelId: cleaned, remoteExplicit });
      } else if (prev.remoteExplicit === undefined && remoteExplicit !== undefined) {
        prev.remoteExplicit = remoteExplicit;
      }
    };

    // 显式标注的 imageModels 优先排在最前
    for (const m of provider.imageModels ?? []) addCandidate(m);
    for (const m of Object.keys(provider.modelCapabilities ?? {})) addCandidate(m);
    for (const m of provider.models ?? []) addCandidate(m);
    if (provider.defaultModel) addCandidate(provider.defaultModel);

    // 仅当通道尚未列出任何模型时，主动探测 GET {baseUrl}/models
    if (candidateMap.size === 0) {
      const remoteEntries = await fetchRemoteCustomOpenAIModels(provider, fetchImpl);
      for (const entry of remoteEntries) {
        addCandidate(entry.id, entry.explicitImage);
      }
    }

    for (const { rawModelId, remoteExplicit } of candidateMap.values()) {
      const cap = lookupCapability(
        provider.modelCapabilities,
        rawModelId,
        provider.id,
      );
      if (cap?.image === false) continue;

      const isExplicitImage =
        cap?.image === true ||
        explicitImageSet.has(rawModelId.toLowerCase()) ||
        remoteExplicit === true;
      const catalogFlag = provider.isCatalogImageModel?.(rawModelId);
      if (catalogFlag === false && !isExplicitImage) continue;

      const isImage =
        isExplicitImage ||
        catalogFlag === true ||
        isLikelyCustomOpenAIImageModel(rawModelId);
      if (!isImage) continue;

      const protocol: CustomOpenAIImageProtocol =
        cap?.imageProtocol ?? provider.imageProtocol ?? "auto";
      const preferredProtocol: ResolvedCustomOpenAIProtocol =
        protocol === "auto"
          ? inferPreferredCustomOpenAIProtocol(rawModelId)
          : protocol;

      const displayId = usedDisplayIds.has(rawModelId)
        ? `${provider.id}/${rawModelId}`
        : rawModelId;
      if (usedDisplayIds.has(displayId)) continue;
      usedDisplayIds.add(displayId);

      out.push({
        id: displayId,
        rawModelId,
        providerId: provider.id,
        providerName: provider.name?.trim() || provider.id,
        source: "custom-openai",
        protocol,
        preferredProtocol,
        priority: 1000 + order++,
      });
    }
  }

  return out;
}

/**
 * 为 custom-openai 生图模型生成简洁准确的本地 media_docs 说明（绝不暴露密钥，不强查 docs.modelflare.dev）。
 */
export function renderCustomOpenAIMediaDocs(
  model: DiscoveredCustomOpenAIImageModel,
): string {
  const endpointSummary =
    model.protocol === "chat_completions"
      ? "`POST {baseURL}/chat/completions`（多模态出图，已锁定）"
      : model.protocol === "images_api"
        ? "`POST {baseURL}/images/generations`（带参考图时 `/images/edits`，已锁定）"
        : model.preferredProtocol === "chat_completions"
          ? "`POST {baseURL}/chat/completions` 优先，端点不兼容时自动回退 `/images/generations`（或 `/images/edits`）"
          : "`POST {baseURL}/images/generations`（带参考图时 `/images/edits`）优先，端点不兼容时自动回退 `/chat/completions`";

  return [
    `# ${model.id}（custom-openai 通道本地文档）`,
    "",
    `- 来源：\`custom-openai\`（通道：${model.providerName} / \`${model.providerId}\`）`,
    `- 协议策略：\`${model.protocol}\` — ${endpointSummary}`,
    "- 鉴权与落盘：由宿主复用已配置的 `custom-openai` `baseURL` 与 `apiKey` 直连调用，代理无需也不能直接调外部 API；结果经 PNG/JPEG/WebP/GIF 文件头校验后保存到工作区 `media/`。",
    "",
    "## 1. 纯文生图（推荐默认写法）",
    "直接调用 `generate_image`，仅传 `prompt`（以及可选 `model` / `size`），无需手写 `body`：",
    "```json",
    JSON.stringify(
      {
        prompt: "一只戴墨镜的橘猫坐在赛博朋克咖啡馆窗边，电影感柔光，高清细节",
        model: model.id,
      },
      null,
      2,
    ),
    "```",
    "",
    "## 2. 带参考图 / 改图",
    '支持本地工作区文件引用 `"workspace:inbox/ref.png"`（转 data URL）或 `"workspace-base64:inbox/ref.png"`（转纯 Base64）：',
    "",
    "### 方式 A：通用快捷写法（Chat Completions 与 Images API 均兼容）",
    "```json",
    JSON.stringify(
      {
        prompt: "保持构图，把画面改为水彩插画风格",
        model: model.id,
        body: {
          reference_images: ["workspace:inbox/ref.png"],
        },
      },
      null,
      2,
    ),
    "```",
    "",
    "### 方式 B：显式 Chat Completions 多模态消息体（适配 gemini-*-image 等反代）",
    "```json",
    JSON.stringify(
      {
        prompt: "把背景替换为清晨雪山",
        model: model.id,
        body: {
          protocol: "chat_completions",
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: "把背景替换为清晨雪山" },
                {
                  type: "image_url",
                  image_url: { url: "workspace:inbox/ref.png" },
                },
              ],
            },
          ],
        },
      },
      null,
      2,
    ),
    "```",
    "",
    "### 方式 C：显式 OpenAI Images API（`generations` / `edits`）",
    "```json",
    JSON.stringify(
      {
        prompt: "给人物加上一顶草帽",
        model: model.id,
        endpoint: "edits",
        body: {
          protocol: "images_api",
          prompt: "给人物加上一顶草帽",
          size: "1024x1024",
          images: [{ image_url: "workspace:inbox/ref.png" }],
        },
      },
      null,
      2,
    ),
    "```",
    "",
    "---",
    "生成完成后，图片会保存在工作区 `media/`，请用 `present` 交付给用户，或用 `read_image` 检查画面效果。",
  ].join("\n");
}

/**
 * 校验并识别图片魔数（PNG / JPEG / WebP / GIF）。
 */
export function detectImageMagic(
  buf: Buffer,
): { mime: AllowedMediaImageMime; ext: "png" | "jpg" | "webp" | "gif" } | undefined {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (
    buf.length >= 6 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { mime: "image/gif", ext: "gif" };
  }
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return undefined;
}

export function validateImageBuffer(
  data: Buffer,
  maxBytes = MAX_CUSTOM_OPENAI_IMAGE_BYTES,
): ValidatedImageArtifact {
  if (!data || data.length === 0) {
    throw new CustomOpenAIMediaError("EMPTY_IMAGE", "模型返回了空的图片数据");
  }
  if (data.length > maxBytes) {
    throw new CustomOpenAIMediaError(
      "IMAGE_TOO_LARGE",
      `生成的图片体积超出上限（${Math.round(maxBytes / (1024 * 1024))} MB）`,
    );
  }
  const detected = detectImageMagic(data);
  if (!detected) {
    throw new CustomOpenAIMediaError(
      "INVALID_IMAGE_MAGIC",
      "模型返回的内容不是有效的图片文件（仅支持 PNG/JPEG/WebP/GIF）",
    );
  }
  return { data, mime: detected.mime, ext: detected.ext };
}

function isDisallowedPrivateHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  // 拒绝纯数字或十六进制 IPv4 混淆写法
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) return true;

  // IPv4 校验
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const octets = v4.slice(1).map(Number);
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  // IPv6 校验
  if (h.includes(":")) {
    if (h === "::1" || h === "::" || h === "0:0:0:0:0:0:0:1") return true;
    if (
      h.startsWith("fe80:") ||
      h.startsWith("fc") ||
      h.startsWith("fd") ||
      h.startsWith("::ffff:")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 校验外部图片下载 URL：
 * - 允许与当前已配置 custom-openai 通道完全同源的地址（便于本地代理返回同源资产链接）；
 * - 其余地址强制 https:// 且禁止内网/环回/元数据主机，防止 SSRF。
 */
export function assertSafeImageDownloadUrl(
  rawUrl: string,
  allowedProviderBaseUrl?: string,
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new CustomOpenAIMediaError("INVALID_IMAGE_URL", "图片下载地址无效");
  }
  if (parsed.username || parsed.password) {
    throw new CustomOpenAIMediaError(
      "UNSAFE_IMAGE_URL",
      "图片下载地址不允许包含凭据",
    );
  }

  let providerOrigin: string | undefined;
  if (allowedProviderBaseUrl) {
    try {
      providerOrigin = new URL(allowedProviderBaseUrl).origin;
    } catch {
      providerOrigin = undefined;
    }
  }

  if (providerOrigin && parsed.origin === providerOrigin) {
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new CustomOpenAIMediaError("UNSAFE_IMAGE_URL", "图片下载地址协议不受支持");
    }
    return parsed;
  }

  if (parsed.protocol !== "https:") {
    throw new CustomOpenAIMediaError(
      "UNSAFE_IMAGE_URL",
      "外部图片下载地址必须使用 HTTPS 协议",
    );
  }
  if (isDisallowedPrivateHost(parsed.hostname)) {
    throw new CustomOpenAIMediaError(
      "UNSAFE_IMAGE_URL",
      "拒绝下载指向内网或本机地址的外部图片链接",
    );
  }
  return parsed;
}

async function downloadValidatedImage(
  rawUrl: string,
  opts: {
    fetchImpl: typeof fetch;
    providerBaseUrl: string;
    secrets: readonly string[];
    maxBytes?: number;
  },
): Promise<ValidatedImageArtifact> {
  const maxBytes = opts.maxBytes ?? MAX_CUSTOM_OPENAI_IMAGE_BYTES;
  let currentUrl = assertSafeImageDownloadUrl(rawUrl, opts.providerBaseUrl).toString();

  for (let hop = 0; hop <= MAX_DOWNLOAD_REDIRECTS; hop++) {
    let res: Response;
    try {
      res = await opts.fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      throw new CustomOpenAIMediaError(
        "IMAGE_DOWNLOAD_FAILED",
        `下载生成图片失败：${sanitizeCustomOpenAIMediaText(
          err instanceof Error ? err.message : String(err),
          opts.secrets,
        )}`,
      );
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc || hop === MAX_DOWNLOAD_REDIRECTS) {
        throw new CustomOpenAIMediaError(
          "IMAGE_DOWNLOAD_REDIRECT",
          "下载生成图片时重定向次数过多或缺少目标地址",
        );
      }
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = assertSafeImageDownloadUrl(
        nextUrl,
        opts.providerBaseUrl,
      ).toString();
      continue;
    }

    if (!res.ok) {
      throw new CustomOpenAIMediaError(
        "IMAGE_DOWNLOAD_FAILED",
        `下载生成图片失败（HTTP ${res.status}）`,
        res.status,
      );
    }

    const contentLen = Number(res.headers.get("content-length"));
    if (Number.isFinite(contentLen) && contentLen > maxBytes) {
      throw new CustomOpenAIMediaError(
        "IMAGE_TOO_LARGE",
        `生成的图片体积超出上限（${Math.round(maxBytes / (1024 * 1024))} MB）`,
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return validateImageBuffer(buf, maxBytes);
  }

  throw new CustomOpenAIMediaError("IMAGE_DOWNLOAD_FAILED", "下载生成图片失败");
}

function decodeBase64ToValidatedImage(rawBase64: string): ValidatedImageArtifact {
  const trimmed = rawBase64.trim();
  const dataUrlMatch = EXACT_DATA_URL_RE.exec(trimmed);
  const compact = (dataUrlMatch ? dataUrlMatch[2]! : trimmed).replace(/\s+/g, "");
  if (!compact || !RAW_BASE64_RE.test(compact)) {
    throw new CustomOpenAIMediaError(
      "INVALID_IMAGE_BASE64",
      "模型返回的图片 Base64 数据无效",
    );
  }
  const approxBytes = Math.floor((compact.length * 3) / 4);
  if (approxBytes > MAX_CUSTOM_OPENAI_IMAGE_BYTES + 16) {
    throw new CustomOpenAIMediaError(
      "IMAGE_TOO_LARGE",
      `生成的图片体积超出上限（${Math.round(MAX_CUSTOM_OPENAI_IMAGE_BYTES / (1024 * 1024))} MB）`,
    );
  }
  const buf = Buffer.from(compact, "base64");
  return validateImageBuffer(buf);
}

/**
 * 将参考图字符串标准化为 data URL 或 HTTPS URL（兼容 workspace-base64 解出的裸 Base64）。
 */
function normalizeReferenceImageUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (EXACT_DATA_URL_RE.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const compact = trimmed.replace(/\s+/g, "");
  if (RAW_BASE64_RE.test(compact)) {
    const buf = Buffer.from(compact, "base64");
    const detected = detectImageMagic(buf);
    if (detected) {
      return `data:${detected.mime};base64,${compact}`;
    }
  }
  return undefined;
}

function collectReferenceImagesFromValue(v: unknown, out: string[]): void {
  if (!v) return;
  if (typeof v === "string") {
    const norm = normalizeReferenceImageUrl(v);
    if (norm) out.push(norm);
    return;
  }
  if (Array.isArray(v)) {
    for (const item of v) collectReferenceImagesFromValue(item, out);
    return;
  }
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.url === "string") collectReferenceImagesFromValue(o.url, out);
    if (o.image_url !== undefined) collectReferenceImagesFromValue(o.image_url, out);
    if (o.imageUrl !== undefined) collectReferenceImagesFromValue(o.imageUrl, out);
    const inline = (o.inline_data ?? o.inlineData) as
      | { mime_type?: string; mimeType?: string; data?: string }
      | undefined;
    if (inline && typeof inline.data === "string" && inline.data.trim()) {
      const mime = inline.mime_type || inline.mimeType || "image/png";
      out.push(
        EXACT_DATA_URL_RE.test(inline.data.trim())
          ? inline.data.trim()
          : `data:${mime};base64,${inline.data.replace(/\s+/g, "")}`,
      );
    }
    if (typeof o.data === "string" && o.data.trim() && !o.url && !o.image_url) {
      const norm = normalizeReferenceImageUrl(o.data);
      if (norm) out.push(norm);
    }
  }
}

function normalizeMessagesForChatCompletions(messages: unknown[]): unknown[] {
  return messages.map((msg) => {
    if (!msg || typeof msg !== "object") return msg;
    const m = { ...(msg as Record<string, unknown>) };
    if (Array.isArray(m.content)) {
      m.content = m.content.map((part) => {
        if (!part || typeof part !== "object") return part;
        const p = part as Record<string, unknown>;
        if (p.type === "image_url") {
          if (typeof p.image_url === "string") {
            const norm = normalizeReferenceImageUrl(p.image_url) ?? p.image_url;
            return { ...p, image_url: { url: norm } };
          }
          if (p.image_url && typeof p.image_url === "object") {
            const iu = p.image_url as Record<string, unknown>;
            if (typeof iu.url === "string") {
              const norm = normalizeReferenceImageUrl(iu.url) ?? iu.url;
              return { ...p, image_url: { ...iu, url: norm } };
            }
          }
        }
        const inline = (p.inline_data ?? p.inlineData) as
          | { mime_type?: string; mimeType?: string; data?: string }
          | undefined;
        if (inline && typeof inline.data === "string" && inline.data.trim()) {
          const mime = inline.mime_type || inline.mimeType || "image/png";
          const url = EXACT_DATA_URL_RE.test(inline.data.trim())
            ? inline.data.trim()
            : `data:${mime};base64,${inline.data.replace(/\s+/g, "")}`;
          return { type: "image_url", image_url: { url } };
        }
        return p;
      });
    }
    return m;
  });
}

function convertGeminiContentsToMessages(
  contents: unknown[],
  fallbackPrompt: string,
): Array<{ role: string; content: unknown }> {
  const messages: Array<{ role: string; content: unknown }> = [];
  for (const item of contents) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const role = entry.role === "model" ? "assistant" : "user";
    const parts = Array.isArray(entry.parts) ? entry.parts : [];
    const content: unknown[] = [];
    for (const part of parts) {
      if (!part || typeof part !== "object") continue;
      const p = part as Record<string, unknown>;
      if (typeof p.text === "string" && p.text.trim()) {
        content.push({ type: "text", text: p.text });
      }
      const inline = (p.inline_data ?? p.inlineData) as
        | { mime_type?: string; mimeType?: string; data?: string }
        | undefined;
      if (inline && typeof inline.data === "string" && inline.data.trim()) {
        const mime = inline.mime_type || inline.mimeType || "image/png";
        const url = EXACT_DATA_URL_RE.test(inline.data.trim())
          ? inline.data.trim()
          : `data:${mime};base64,${inline.data.replace(/\s+/g, "")}`;
        content.push({ type: "image_url", image_url: { url } });
      }
    }
    if (content.length > 0) messages.push({ role, content });
  }
  if (messages.length === 0) {
    messages.push({ role: "user", content: fallbackPrompt });
  }
  return messages;
}

function buildChatCompletionsRequestBody(
  rawModelId: string,
  prompt: string,
  body: Record<string, unknown> | undefined,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const cleanedBody: Record<string, unknown> = body ? { ...body } : {};
  delete cleanedBody.model;
  delete cleanedBody.protocol;

  if (Array.isArray(cleanedBody.messages) && cleanedBody.messages.length > 0) {
    return {
      ...cleanedBody,
      model: rawModelId,
      stream: false,
      messages: normalizeMessagesForChatCompletions(cleanedBody.messages),
    };
  }

  if (Array.isArray(cleanedBody.contents) && cleanedBody.contents.length > 0) {
    const messages = convertGeminiContentsToMessages(cleanedBody.contents, prompt);
    delete cleanedBody.contents;
    return {
      ...cleanedBody,
      model: rawModelId,
      stream: false,
      messages,
    };
  }

  const refs: string[] = [];
  collectReferenceImagesFromValue(cleanedBody.reference_images, refs);
  collectReferenceImagesFromValue(cleanedBody.images, refs);
  collectReferenceImagesFromValue(cleanedBody.image, refs);
  collectReferenceImagesFromValue(args.reference_images, refs);
  collectReferenceImagesFromValue(args.images, refs);
  collectReferenceImagesFromValue(args.image, refs);

  delete cleanedBody.reference_images;
  delete cleanedBody.images;
  delete cleanedBody.image;
  delete cleanedBody.prompt;

  const effectivePrompt =
    (typeof body?.prompt === "string" && body.prompt.trim()) || prompt;
  const size =
    typeof cleanedBody.size === "string" && /^\d{2,5}x\d{2,5}$/.test(cleanedBody.size)
      ? cleanedBody.size
      : typeof args.size === "string" && /^\d{2,5}x\d{2,5}$/.test(args.size)
        ? args.size
        : undefined;

  const textPrompt =
    size && !effectivePrompt.includes(size)
      ? `${effectivePrompt} (image size: ${size})`
      : effectivePrompt;

  const content =
    refs.length > 0
      ? [
          { type: "text", text: textPrompt },
          ...refs.map((url) => ({ type: "image_url", image_url: { url } })),
        ]
      : textPrompt;

  return {
    ...cleanedBody,
    model: rawModelId,
    stream: false,
    messages: [{ role: "user", content }],
  };
}

function hasReferenceInputs(
  body: Record<string, unknown> | undefined,
  args: Record<string, unknown>,
): boolean {
  if (args.endpoint === "edits") return true;
  const refs: string[] = [];
  collectReferenceImagesFromValue(body?.reference_images, refs);
  collectReferenceImagesFromValue(body?.images, refs);
  collectReferenceImagesFromValue(body?.image, refs);
  collectReferenceImagesFromValue(args.reference_images, refs);
  collectReferenceImagesFromValue(args.images, refs);
  collectReferenceImagesFromValue(args.image, refs);
  if (refs.length > 0) return true;
  if (Array.isArray(body?.messages)) {
    for (const msg of body.messages) {
      if (msg && typeof msg === "object" && Array.isArray((msg as Record<string, unknown>).content)) {
        for (const p of (msg as Record<string, unknown>).content as unknown[]) {
          if (
            p &&
            typeof p === "object" &&
            ((p as Record<string, unknown>).type === "image_url" ||
              (p as Record<string, unknown>).inline_data ||
              (p as Record<string, unknown>).inlineData)
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

function buildImagesApiRequestBody(
  rawModelId: string,
  prompt: string,
  body: Record<string, unknown> | undefined,
  args: Record<string, unknown>,
): { endpointPath: "/images/generations" | "/images/edits"; jsonBody: Record<string, unknown>; refs: string[] } {
  const isEdit = hasReferenceInputs(body, args);
  const endpointPath = isEdit ? "/images/edits" : "/images/generations";
  const size =
    typeof args.size === "string" && /^\d{2,5}x\d{2,5}$/.test(args.size)
      ? args.size
      : undefined;

  const refs: string[] = [];
  collectReferenceImagesFromValue(body?.reference_images, refs);
  collectReferenceImagesFromValue(body?.images, refs);
  collectReferenceImagesFromValue(body?.image, refs);
  collectReferenceImagesFromValue(args.reference_images, refs);
  collectReferenceImagesFromValue(args.images, refs);
  collectReferenceImagesFromValue(args.image, refs);

  const jsonBody: Record<string, unknown> = body ? { ...body } : {};
  delete jsonBody.protocol;
  delete jsonBody.messages;
  delete jsonBody.contents;

  if (jsonBody.reference_images !== undefined) {
    if (jsonBody.images === undefined && jsonBody.image === undefined && refs.length > 0) {
      jsonBody.images = refs.map((url) => ({ image_url: url }));
    }
    delete jsonBody.reference_images;
  } else if (isEdit && jsonBody.images === undefined && jsonBody.image === undefined && refs.length > 0) {
    jsonBody.images = refs.map((url) => ({ image_url: url }));
  }

  if (typeof jsonBody.image === "string") {
    jsonBody.image = normalizeReferenceImageUrl(jsonBody.image) ?? jsonBody.image;
  }

  if (typeof jsonBody.prompt !== "string" || !jsonBody.prompt.trim()) {
    jsonBody.prompt = prompt;
  }
  if (size && jsonBody.size === undefined) {
    jsonBody.size = size;
  }
  jsonBody.model = rawModelId;
  return { endpointPath, jsonBody, refs };
}

function buildMultipartEditFormData(
  jsonBody: Record<string, unknown>,
  refs: string[],
): FormData | undefined {
  if (refs.length === 0) return undefined;
  const form = new FormData();
  for (const [k, v] of Object.entries(jsonBody)) {
    if (k === "image" || k === "images" || v === undefined || v === null) continue;
    form.append(k, typeof v === "string" ? v : String(v));
  }
  let attached = 0;
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i]!;
    const dataMatch = EXACT_DATA_URL_RE.exec(ref);
    if (!dataMatch) continue;
    const buf = Buffer.from(dataMatch[2]!.replace(/\s+/g, ""), "base64");
    const detected = detectImageMagic(buf);
    if (!detected) continue;
    const blob = new Blob([buf], { type: detected.mime });
    form.append(refs.length > 1 ? "image[]" : "image", blob, `ref-${i + 1}.${detected.ext}`);
    attached++;
  }
  return attached > 0 ? form : undefined;
}

type ExtractedImageCandidate =
  | { kind: "base64"; value: string }
  | { kind: "url"; value: string };

function pushUniqueCandidate(
  list: ExtractedImageCandidate[],
  seen: Set<string>,
  candidate: ExtractedImageCandidate,
): void {
  const key = `${candidate.kind}:${candidate.value}`;
  if (seen.has(key)) return;
  seen.add(key);
  list.push(candidate);
}

function extractCandidatesFromText(
  text: string,
  out: ExtractedImageCandidate[],
  seen: Set<string>,
): void {
  if (!text) return;
  let foundDataUrl = false;
  MARKDOWN_DATA_URL_RE.lastIndex = 0;
  for (const m of text.matchAll(MARKDOWN_DATA_URL_RE)) {
    if (m[1]) {
      pushUniqueCandidate(out, seen, { kind: "base64", value: m[1] });
      foundDataUrl = true;
    }
  }
  if (!foundDataUrl) {
    BARE_DATA_URL_RE.lastIndex = 0;
    for (const m of text.matchAll(BARE_DATA_URL_RE)) {
      if (m[0]) {
        pushUniqueCandidate(out, seen, { kind: "base64", value: m[0] });
      }
    }
  }
  MARKDOWN_HTTP_URL_RE.lastIndex = 0;
  for (const m of text.matchAll(MARKDOWN_HTTP_URL_RE)) {
    if (m[1]) {
      pushUniqueCandidate(out, seen, { kind: "url", value: m[1] });
    }
  }
}

function extractCandidatesFromImageNode(
  node: unknown,
  out: ExtractedImageCandidate[],
  seen: Set<string>,
): void {
  if (!node) return;
  if (typeof node === "string") {
    const trimmed = node.trim();
    if (!trimmed) return;
    if (EXACT_DATA_URL_RE.test(trimmed)) {
      pushUniqueCandidate(out, seen, { kind: "base64", value: trimmed });
    } else if (/^https?:\/\//i.test(trimmed)) {
      pushUniqueCandidate(out, seen, { kind: "url", value: trimmed });
    } else if (RAW_BASE64_RE.test(trimmed.replace(/\s+/g, ""))) {
      pushUniqueCandidate(out, seen, { kind: "base64", value: trimmed });
    } else {
      extractCandidatesFromText(trimmed, out, seen);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) extractCandidatesFromImageNode(item, out, seen);
    return;
  }
  if (typeof node !== "object") return;
  const o = node as Record<string, unknown>;

  if (typeof o.b64_json === "string" && o.b64_json.trim()) {
    pushUniqueCandidate(out, seen, { kind: "base64", value: o.b64_json.trim() });
  }
  if (typeof o.url === "string" && o.url.trim()) {
    const u = o.url.trim();
    pushUniqueCandidate(out, seen, {
      kind: EXACT_DATA_URL_RE.test(u) ? "base64" : "url",
      value: u,
    });
  }
  if (o.image_url !== undefined) {
    extractCandidatesFromImageNode(o.image_url, out, seen);
  }
  if (o.imageUrl !== undefined) {
    extractCandidatesFromImageNode(o.imageUrl, out, seen);
  }
  const inline = (o.inline_data ?? o.inlineData) as
    | { data?: unknown }
    | undefined;
  if (inline && typeof inline.data === "string" && inline.data.trim()) {
    pushUniqueCandidate(out, seen, { kind: "base64", value: inline.data.trim() });
  }
  const source = o.source as { type?: unknown; data?: unknown } | undefined;
  if (
    source &&
    typeof source === "object" &&
    typeof source.data === "string" &&
    source.data.trim()
  ) {
    pushUniqueCandidate(out, seen, { kind: "base64", value: source.data.trim() });
  }
  if (
    (o.type === "image" || o.type === "output_image" || o.type === "image_generation_call") &&
    typeof (o.data ?? o.result) === "string"
  ) {
    const raw = String(o.data ?? o.result).trim();
    if (raw) {
      pushUniqueCandidate(out, seen, {
        kind: /^https?:\/\//i.test(raw) ? "url" : "base64",
        value: raw,
      });
    }
  } else if (
    typeof o.data === "string" &&
    o.data.trim() &&
    (typeof o.mime_type === "string" || typeof o.mimeType === "string")
  ) {
    pushUniqueCandidate(out, seen, { kind: "base64", value: o.data.trim() });
  }
  if (typeof o.text === "string") {
    extractCandidatesFromText(o.text, out, seen);
  }
  if (o.images !== undefined) {
    extractCandidatesFromImageNode(o.images, out, seen);
  }
}

/**
 * 从 Chat Completions 响应中提取所有图片候选（结构化块、inline_data、image_url、images、Markdown data URL 等）。
 */
export function extractChatCompletionImageCandidates(
  payload: unknown,
): ExtractedImageCandidate[] {
  const out: ExtractedImageCandidate[] = [];
  const seen = new Set<string>();
  if (!payload || typeof payload !== "object") return out;
  const root = payload as Record<string, unknown>;

  if (Array.isArray(root.choices)) {
    for (const choice of root.choices) {
      if (!choice || typeof choice !== "object") continue;
      const c = choice as Record<string, unknown>;
      const msg = (c.message ?? c.delta) as Record<string, unknown> | undefined;
      if (msg && typeof msg === "object") {
        if (msg.images !== undefined) {
          extractCandidatesFromImageNode(msg.images, out, seen);
        }
        if (msg.image !== undefined) {
          extractCandidatesFromImageNode(msg.image, out, seen);
        }
        if (typeof msg.content === "string") {
          extractCandidatesFromText(msg.content, out, seen);
        } else if (Array.isArray(msg.content)) {
          extractCandidatesFromImageNode(msg.content, out, seen);
        } else if (msg.content && typeof msg.content === "object") {
          extractCandidatesFromImageNode(msg.content, out, seen);
        }
      }
    }
  }

  // 兼容部分反代直接返回顶层 images / data / candidates
  if (root.images !== undefined) {
    extractCandidatesFromImageNode(root.images, out, seen);
  }
  if (Array.isArray(root.data)) {
    extractCandidatesFromImageNode(root.data, out, seen);
  }
  if (Array.isArray(root.candidates)) {
    for (const cand of root.candidates) {
      const parts = (cand as { content?: { parts?: unknown[] } })?.content?.parts;
      if (Array.isArray(parts)) {
        extractCandidatesFromImageNode(parts, out, seen);
      }
    }
  }

  return out;
}

async function resolveCandidatesToValidatedImages(
  candidates: readonly ExtractedImageCandidate[],
  opts: {
    fetchImpl: typeof fetch;
    providerBaseUrl: string;
    secrets: readonly string[];
  },
): Promise<ValidatedImageArtifact[]> {
  const results: ValidatedImageArtifact[] = [];
  const hashes = new Set<string>();
  let lastValidationError: CustomOpenAIMediaError | undefined;

  for (const c of candidates) {
    try {
      const artifact =
        c.kind === "base64"
          ? decodeBase64ToValidatedImage(c.value)
          : await downloadValidatedImage(c.value, opts);
      const digest = crypto.createHash("sha256").update(artifact.data).digest("hex");
      if (hashes.has(digest)) continue;
      hashes.add(digest);
      results.push(artifact);
    } catch (err) {
      if (err instanceof CustomOpenAIMediaError) {
        lastValidationError = err;
      } else {
        lastValidationError = new CustomOpenAIMediaError(
          "INVALID_IMAGE",
          sanitizeCustomOpenAIMediaText(
            err instanceof Error ? err.message : String(err),
            opts.secrets,
          ),
        );
      }
    }
  }

  if (results.length === 0 && lastValidationError) {
    throw lastValidationError;
  }
  return results;
}

async function readUpstreamErrorSummary(
  res: Response,
  secrets: readonly string[],
): Promise<{ message: string; rawLower: string }> {
  const text = await res.text().catch(() => "");
  let extracted = "";
  if (text.trim()) {
    try {
      const parsed = JSON.parse(text) as {
        error?: { message?: unknown; code?: unknown } | string;
        message?: unknown;
      };
      if (typeof parsed.error === "string") extracted = parsed.error;
      else if (parsed.error && typeof parsed.error.message === "string") {
        extracted = parsed.error.message;
      } else if (typeof parsed.message === "string") {
        extracted = parsed.message;
      }
    } catch {
      extracted = text.trim().slice(0, 240);
    }
  }
  const clean = sanitizeCustomOpenAIMediaText(
    extracted || `HTTP ${res.status}`,
    secrets,
  ).slice(0, 280);
  return { message: clean, rawLower: clean.toLowerCase() };
}

function isEndpointIncompatibilityError(status: number, lowerMsg: string): boolean {
  if (status === 404 || status === 405 || status === 501) return true;
  if (status === 400 || status === 422) {
    return /(not found|unsupported|not implemented|unknown endpoint|does not support|invalid url|route not found|use \/v1\/|use chat\/completions|use images\/generations)/i.test(
      lowerMsg,
    );
  }
  return false;
}

function shouldRetryMultipartEdit(status: number, lowerMsg: string): boolean {
  if (status === 415) return true;
  if (status === 400 || status === 422) {
    return /(multipart|form-data|content-type|expected file|missing.*image.*file)/i.test(
      lowerMsg,
    );
  }
  return false;
}

function determineProtocolOrder(
  model: DiscoveredCustomOpenAIImageModel,
  body: Record<string, unknown> | undefined,
  args: Record<string, unknown>,
): { order: ResolvedCustomOpenAIProtocol[]; allowFallback: boolean } {
  const explicitBodyProto =
    body?.protocol === "chat_completions" || body?.protocol === "images_api"
      ? body.protocol
      : undefined;

  if (explicitBodyProto) {
    return { order: [explicitBodyProto], allowFallback: false };
  }
  if (Array.isArray(body?.messages) && body.messages.length > 0) {
    return { order: ["chat_completions"], allowFallback: false };
  }
  if (args.endpoint === "edits") {
    return model.protocol === "images_api"
      ? { order: ["images_api"], allowFallback: false }
      : { order: ["images_api", "chat_completions"], allowFallback: model.protocol === "auto" };
  }
  if (model.protocol === "chat_completions" || model.protocol === "images_api") {
    return { order: [model.protocol], allowFallback: false };
  }
  const first = model.preferredProtocol;
  const second: ResolvedCustomOpenAIProtocol =
    first === "chat_completions" ? "images_api" : "chat_completions";
  return { order: [first, second], allowFallback: true };
}

/**
 * 直连 custom-openai 通道生成图片，完成协议兼容、安全回退与魔数校验。
 */
export async function generateCustomOpenAIImage(input: {
  provider: CustomOpenAIMediaProviderConfig;
  model: DiscoveredCustomOpenAIImageModel;
  prompt: string;
  body?: Record<string, unknown>;
  args: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<CustomOpenAIGenerateImageResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const baseUrl = input.provider.baseUrl.replace(/\/+$/, "");
  if (!baseUrl) {
    throw new CustomOpenAIMediaError(
      "MISSING_BASE_URL",
      `custom-openai 通道 ${input.provider.id} 未配置 baseURL`,
    );
  }
  const apiKey = input.provider.apiKey.trim();
  if (apiKey) registerSecret(apiKey);
  const secrets = apiKey ? [apiKey] : [];

  const authHeaders: Record<string, string> = apiKey
    ? { Authorization: `Bearer ${apiKey}` }
    : {};

  const { order, allowFallback } = determineProtocolOrder(
    input.model,
    input.body,
    input.args,
  );

  let lastError: CustomOpenAIMediaError | undefined;

  for (let i = 0; i < order.length; i++) {
    const protocol = order[i]!;
    const canFallback = allowFallback && i + 1 < order.length;

    if (protocol === "chat_completions") {
      const endpointPath = "/chat/completions";
      const reqBody = buildChatCompletionsRequestBody(
        input.model.rawModelId,
        input.prompt,
        input.body,
        input.args,
      );
      let res: Response;
      try {
        res = await fetchImpl(`${baseUrl}${endpointPath}`, {
          method: "POST",
          headers: {
            ...authHeaders,
            "content-type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(reqBody),
          signal: AbortSignal.timeout(300_000),
        });
      } catch (err) {
        throw new CustomOpenAIMediaError(
          "UPSTREAM_NETWORK_ERROR",
          `custom-openai 生图请求失败：${sanitizeCustomOpenAIMediaText(
            err instanceof Error ? err.message : String(err),
            secrets,
          )}`,
        );
      }

      if (!res.ok) {
        const { message, rawLower } = await readUpstreamErrorSummary(res, secrets);
        const err = new CustomOpenAIMediaError(
          "UPSTREAM_HTTP_ERROR",
          `custom-openai 返回错误（HTTP ${res.status}）：${message}`,
          res.status,
        );
        if (canFallback && isEndpointIncompatibilityError(res.status, rawLower)) {
          lastError = err;
          continue;
        }
        throw err;
      }

      const rawText = await res.text().catch(() => "");
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new CustomOpenAIMediaError(
          "INVALID_UPSTREAM_RESPONSE",
          `custom-openai 返回了非 JSON 响应：${sanitizeCustomOpenAIMediaText(
            rawText.slice(0, 160) || "(empty)",
            secrets,
          )}`,
        );
      }

      const candidates = extractChatCompletionImageCandidates(parsed);
      if (candidates.length === 0) {
        throw new CustomOpenAIMediaError(
          "NO_IMAGE_IN_RESPONSE",
          `${input.model.id}（custom-openai）响应中未包含有效图片数据`,
        );
      }
      const images = await resolveCandidatesToValidatedImages(candidates, {
        fetchImpl,
        providerBaseUrl: baseUrl,
        secrets,
      });
      if (images.length === 0) {
        throw new CustomOpenAIMediaError(
          "NO_IMAGE_IN_RESPONSE",
          `${input.model.id}（custom-openai）未返回有效图片`,
        );
      }
      return { protocolUsed: "chat_completions", endpointPath, images };
    }

    // OpenAI Images API (/images/generations 或 /images/edits)
    const { endpointPath, jsonBody, refs } = buildImagesApiRequestBody(
      input.model.rawModelId,
      input.prompt,
      input.body,
      input.args,
    );

    const postJson = async () =>
      fetchImpl(`${baseUrl}${endpointPath}`, {
        method: "POST",
        headers: {
          ...authHeaders,
          "content-type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(jsonBody),
        signal: AbortSignal.timeout(300_000),
      });

    let res: Response;
    try {
      res = await postJson();
    } catch (err) {
      throw new CustomOpenAIMediaError(
        "UPSTREAM_NETWORK_ERROR",
        `custom-openai 生图请求失败：${sanitizeCustomOpenAIMediaText(
          err instanceof Error ? err.message : String(err),
          secrets,
        )}`,
      );
    }

    // 兼容严格要求 multipart/form-data 的 /images/edits 上游
    let cachedErrSummary: { message: string; rawLower: string } | undefined;
    if (!res.ok && endpointPath === "/images/edits") {
      cachedErrSummary = await readUpstreamErrorSummary(res, secrets);
      if (shouldRetryMultipartEdit(res.status, cachedErrSummary.rawLower)) {
        const form = buildMultipartEditFormData(jsonBody, refs);
        if (form) {
          cachedErrSummary = undefined;
          try {
            res = await fetchImpl(`${baseUrl}${endpointPath}`, {
              method: "POST",
              headers: {
                ...authHeaders,
                Accept: "application/json",
              },
              body: form,
              signal: AbortSignal.timeout(300_000),
            });
          } catch (err) {
            throw new CustomOpenAIMediaError(
              "UPSTREAM_NETWORK_ERROR",
              `custom-openai 生图请求失败：${sanitizeCustomOpenAIMediaText(
                err instanceof Error ? err.message : String(err),
                secrets,
              )}`,
            );
          }
        }
      }
    }

    if (!res.ok) {
      const { message, rawLower } =
        cachedErrSummary ?? (await readUpstreamErrorSummary(res, secrets));
      const err = new CustomOpenAIMediaError(
        "UPSTREAM_HTTP_ERROR",
        `custom-openai 返回错误（HTTP ${res.status}）：${message}`,
        res.status,
      );
      if (canFallback && isEndpointIncompatibilityError(res.status, rawLower)) {
        lastError = err;
        continue;
      }
      throw err;
    }

    const rawText = await res.text().catch(() => "");
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new CustomOpenAIMediaError(
        "INVALID_UPSTREAM_RESPONSE",
        `custom-openai 返回了非 JSON 响应：${sanitizeCustomOpenAIMediaText(
          rawText.slice(0, 160) || "(empty)",
          secrets,
        )}`,
      );
    }

    const candidates: ExtractedImageCandidate[] = [];
    const seen = new Set<string>();
    const root =
      parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {};
    if (Array.isArray(root.data)) {
      extractCandidatesFromImageNode(root.data, candidates, seen);
    }
    if (Array.isArray(root.images)) {
      extractCandidatesFromImageNode(root.images, candidates, seen);
    }
    if (candidates.length === 0) {
      throw new CustomOpenAIMediaError(
        "NO_IMAGE_IN_RESPONSE",
        `${input.model.id}（custom-openai）响应中未包含有效图片数据`,
      );
    }
    const images = await resolveCandidatesToValidatedImages(candidates, {
      fetchImpl,
      providerBaseUrl: baseUrl,
      secrets,
    });
    if (images.length === 0) {
      throw new CustomOpenAIMediaError(
        "NO_IMAGE_IN_RESPONSE",
        `${input.model.id}（custom-openai）未返回有效图片`,
      );
    }
    return { protocolUsed: "images_api", endpointPath, images };
  }

  throw (
    lastError ??
    new CustomOpenAIMediaError(
      "NO_IMAGE_IN_RESPONSE",
      `${input.model.id}（custom-openai）生图失败`,
    )
  );
}
