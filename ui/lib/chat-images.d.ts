export declare const ALLOWED_CHAT_IMAGE_MIMES: readonly string[];
export declare const MAX_CHAT_IMAGES: number;
export declare const MAX_CHAT_IMAGE_BYTES: number;

export interface ChatImageFileLike {
  type?: string;
  size?: number;
  name?: string;
}

export interface PendingChatImage {
  id: string;
  mimeType: string;
  data: string;
  dataUrl: string;
  name: string;
  size: number;
}

export declare function normalizeChatImageMime(raw: unknown): string;

export declare function extractImageFilesFromTransfer(transfer: {
  items?: ArrayLike<{ kind?: string; type?: string; getAsFile?: () => ChatImageFileLike | null }>;
  files?: ArrayLike<ChatImageFileLike>;
} | null | undefined): ChatImageFileLike[];

export declare function validatePendingChatImageFiles(
  files: Iterable<ChatImageFileLike> | null | undefined,
  existingCount?: number,
): {
  accepted: Array<{ file: ChatImageFileLike; mime: string }>;
  rejected: Array<{ reason: "unsupported_type" | "too_large" | "too_many"; name: string; size?: number }>;
};

export declare function serializePendingImagesForApi(
  pendingImages: ReadonlyArray<{ mimeType?: string; mime?: string; data?: string; dataUrl?: string; name?: string }> | null | undefined,
): Array<{ mimeType: string; data: string; name?: string }>;

export declare function readChatImageFile(
  file: Blob & ChatImageFileLike,
  idFactory?: () => string,
): Promise<PendingChatImage>;

export declare function splitPersistedInboundImages(rawText: string): {
  text: string;
  inboundImagePaths: string[];
};
