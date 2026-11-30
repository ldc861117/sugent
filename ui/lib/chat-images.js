// Pure client-side helpers for Web Chat image paste, drag-drop, validation, and persisted inbox image preview.

export const ALLOWED_CHAT_IMAGE_MIMES = Object.freeze(["image/png", "image/jpeg", "image/gif", "image/webp"]);
export const MAX_CHAT_IMAGES = 4;
export const MAX_CHAT_IMAGE_BYTES = 10 * 1024 * 1024;

const ALLOWED_SET = new Set(ALLOWED_CHAT_IMAGE_MIMES);

export function normalizeChatImageMime(raw) {
  const clean = String(raw || "").trim().toLowerCase();
  const mapped = clean === "image/jpg" ? "image/jpeg" : clean;
  return ALLOWED_SET.has(mapped) ? mapped : "";
}

/**
 * Extract image File/Blob items from a ClipboardEvent's clipboardData (or DataTransfer from drag-and-drop).
 */
export function extractImageFilesFromTransfer(transfer) {
  if (!transfer) return [];
  const out = [];
  const seen = new Set();
  if (transfer.items && transfer.items.length) {
    for (let i = 0; i < transfer.items.length; i += 1) {
      const item = transfer.items[i];
      if (!item || item.kind !== "file") continue;
      const mime = normalizeChatImageMime(item.type);
      if (!mime) continue;
      const f = typeof item.getAsFile === "function" ? item.getAsFile() : null;
      if (f && !seen.has(f)) {
        seen.add(f);
        out.push(f);
      }
    }
  }
  if (!out.length && transfer.files && transfer.files.length) {
    for (let i = 0; i < transfer.files.length; i += 1) {
      const f = transfer.files[i];
      if (!f) continue;
      const mime = normalizeChatImageMime(f.type);
      if (!mime) continue;
      if (!seen.has(f)) {
        seen.add(f);
        out.push(f);
      }
    }
  }
  return out;
}

/**
 * Validate a list of image File objects against remaining capacity, MIME allowlist, and byte limit.
 */
export function validatePendingChatImageFiles(files, existingCount = 0) {
  const accepted = [];
  const rejected = [];
  const remaining = Math.max(0, MAX_CHAT_IMAGES - Math.max(0, existingCount));

  for (const file of files || []) {
    const mime = normalizeChatImageMime(file?.type);
    if (!mime) {
      rejected.push({ reason: "unsupported_type", name: file?.name || "" });
      continue;
    }
    const size = Number(file?.size ?? 0);
    if (size <= 0 || size > MAX_CHAT_IMAGE_BYTES) {
      rejected.push({ reason: "too_large", name: file?.name || "", size });
      continue;
    }
    if (accepted.length >= remaining) {
      rejected.push({ reason: "too_many", name: file?.name || "" });
      continue;
    }
    accepted.push({ file, mime });
  }
  return { accepted, rejected };
}

/**
 * Strip `data:image/...;base64,` prefix and build lean API payload for `/chat/stream`.
 */
export function serializePendingImagesForApi(pendingImages) {
  if (!Array.isArray(pendingImages) || !pendingImages.length) return [];
  return pendingImages
    .slice(0, MAX_CHAT_IMAGES)
    .map((img) => {
      const mimeType = normalizeChatImageMime(img?.mimeType || img?.mime);
      const raw = String(img?.data || img?.dataUrl || "").trim();
      const comma = raw.startsWith("data:") ? raw.indexOf(",") : -1;
      const data = comma >= 0 ? raw.slice(comma + 1).trim() : raw;
      if (!mimeType || !data) return null;
      return {
        mimeType,
        data,
        ...(img?.name ? { name: String(img.name).slice(0, 80) } : {}),
      };
    })
    .filter(Boolean);
}

/**
 * Read a Browser File/Blob into `{ id, mimeType, data, dataUrl, name, size }`.
 */
export function readChatImageFile(file, idFactory = () => "img_" + Math.random().toString(36).slice(2, 10)) {
  return new Promise((resolve, reject) => {
    const mimeType = normalizeChatImageMime(file?.type);
    if (!mimeType) return reject(new Error("Unsupported image type"));
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error("Failed to read image"));
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const comma = dataUrl.indexOf(",");
      if (!dataUrl.startsWith("data:") || comma < 0) return reject(new Error("Invalid image data URL"));
      resolve({
        id: idFactory(),
        mimeType,
        data: dataUrl.slice(comma + 1),
        dataUrl,
        name: String(file?.name || `pasted.${mimeType.split("/")[1] || "png"}`).slice(0, 80),
        size: Number(file?.size || 0),
      });
    };
    reader.readAsDataURL(file);
  });
}

const INBOUND_IMAGE_TAG_RE = /^\[(?:图片|引用的图片|Image|Quoted image)\s+(inbox\/[^\s\]]+\.(?:png|jpe?g|gif|webp))\]$/i;

/**
 * Split persisted user message text into `{ text, inboundImagePaths }` so historical pasted/uploaded
 * images stored in `workspace/inbox/...` render as inline thumbnails on reload.
 */
export function splitPersistedInboundImages(rawText) {
  const text = String(rawText || "");
  if (!text) return { text: "", inboundImagePaths: [] };
  const lines = text.split("\n");
  const kept = [];
  const inboundImagePaths = [];
  for (const line of lines) {
    const m = INBOUND_IMAGE_TAG_RE.exec(line.trim());
    if (m && m[1]) {
      inboundImagePaths.push(m[1]);
    } else {
      kept.push(line);
    }
  }
  return {
    text: kept.join("\n").trim(),
    inboundImagePaths,
  };
}
