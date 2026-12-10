import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  detectMediaKind,
  inferMediaMimeType,
  isPossibleManifestPath,
} from '../utils/banglabookLogic.ts';

export interface TelegramUploadResult {
  fileId: string;
  messageId: number;
  mediaType: 'image' | 'video' | 'audio';
  mimeType: string;
  chunkMessageIds?: number[];
  chunked?: boolean;
}

export interface TelegramChunkEntry {
  fileId: string;
  messageId: number;
  size: number;
}

export interface TelegramChunkManifest {
  banglabookManifest: 1;
  totalSize: number;
  mimeType: string;
  originalName: string;
  mediaType: 'image' | 'video' | 'audio';
  chunks: TelegramChunkEntry[];
}

interface TelegramConfig {
  botToken: string;
  channelId: string;
}

// Telegram Bot API caps getFile downloads at 20 MB even though sendDocument/sendVideo accept up to 50 MB.
// Keeping single uploads & chunks <= 16 MB guarantees every uploaded file is always streamable/visible.
export const TELEGRAM_CHUNK_BYTES = 16 * 1024 * 1024;
const MANIFEST_SUFFIX = '.bbmanifest.json';

function getTelegramConfig(): TelegramConfig | null {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const channelId = (process.env.TELEGRAM_CHANNEL_ID || '').trim();
  if (!botToken || !channelId) {
    return null;
  }
  return { botToken, channelId };
}

export function isTelegramConfigured(): boolean {
  return getTelegramConfig() !== null;
}

const FILE_PATH_CACHE_TTL_MS = 30 * 60 * 1000;
const filePathCache = new Map<string, { filePath: string; fileSize?: number; expiresAt: number }>();
const manifestCache = new Map<string, { manifest: TelegramChunkManifest; cachedAt: number }>();
const nonManifestIds = new Set<string>();

let cachedBotHealth: { checkedAt: number; connected: boolean; username?: string } | null = null;

export async function checkTelegramBotHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  username?: string;
}> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    return { configured: false, connected: false };
  }
  const now = Date.now();
  if (cachedBotHealth && now - cachedBotHealth.checkedAt < 60_000) {
    return { configured: true, connected: cachedBotHealth.connected, username: cachedBotHealth.username };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/getMe`);
    const payload = (await res.json()) as {
      ok?: boolean;
      result?: { username?: string };
    };
    const connected = Boolean(res.ok && payload.ok);
    const username = payload.result?.username;
    cachedBotHealth = { checkedAt: now, connected, username };
    return { configured: true, connected, username };
  } catch {
    return { configured: true, connected: false };
  }
}

export function invalidateTelegramFileCache(fileId: string): void {
  filePathCache.delete(fileId);
}

let cachedFirebaseApiKey: string | null = null;
function getFirebaseApiKey(): string | null {
  if (cachedFirebaseApiKey) return cachedFirebaseApiKey;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { apiKey?: string };
      if (parsed.apiKey) {
        cachedFirebaseApiKey = parsed.apiKey;
        return cachedFirebaseApiKey;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string; email?: string } | null> {
  const apiKey = getFirebaseApiKey();
  if (!apiKey || !idToken) return null;

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      users?: Array<{ localId?: string; email?: string }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) return null;
    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  }
}

export function inferMimeType(filePath: string, fallback = 'application/octet-stream'): string {
  return inferMediaMimeType(filePath, fallback);
}

function detectMediaType(mimeType: string, originalName: string): 'image' | 'video' | 'audio' {
  return detectMediaKind(mimeType, originalName);
}

function extractFileIdFromTelegramResult(result: {
  message_id: number;
  photo?: Array<{ file_id: string; file_size?: number }>;
  video?: { file_id: string };
  animation?: { file_id: string };
  audio?: { file_id: string };
  voice?: { file_id: string };
  video_note?: { file_id: string };
  document?: { file_id: string };
}): string {
  if (result.photo && result.photo.length > 0) {
    return result.photo[result.photo.length - 1].file_id;
  }
  if (result.video?.file_id) return result.video.file_id;
  if (result.animation?.file_id) return result.animation.file_id;
  if (result.video_note?.file_id) return result.video_note.file_id;
  if (result.audio?.file_id) return result.audio.file_id;
  if (result.voice?.file_id) return result.voice.file_id;
  if (result.document?.file_id) return result.document.file_id;
  return '';
}

async function sendSingleChunkToTelegram(params: {
  cfg: TelegramConfig;
  buffer: Buffer;
  filename: string;
  mimeType: string;
  method: 'sendPhoto' | 'sendVideo' | 'sendAudio' | 'sendDocument';
  fieldName: 'photo' | 'video' | 'audio' | 'document';
  caption: string;
}): Promise<{ fileId: string; messageId: number }> {
  const { cfg, buffer, filename, mimeType, method, fieldName, caption } = params;
  const form = new FormData();
  form.append('chat_id', cfg.channelId);
  form.append('caption', caption.slice(0, 1024));
  if (method === 'sendVideo') {
    form.append('supports_streaming', 'true');
  }
  const blob = new Blob([new Uint8Array(buffer)], {
    type: mimeType || 'application/octet-stream',
  });
  form.append(fieldName, blob, filename);

  const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/${method}`, {
    method: 'POST',
    body: form,
  });

  const payload = (await res.json()) as {
    ok: boolean;
    description?: string;
    result?: {
      message_id: number;
      photo?: Array<{ file_id: string; file_size?: number }>;
      video?: { file_id: string };
      animation?: { file_id: string };
      audio?: { file_id: string };
      voice?: { file_id: string };
      video_note?: { file_id: string };
      document?: { file_id: string };
    };
  };

  if (!res.ok || !payload.ok || !payload.result) {
    throw new Error(payload.description || 'Failed to upload media to Telegram Channel');
  }

  const fileId = extractFileIdFromTelegramResult(payload.result);
  if (!fileId) {
    throw new Error('Telegram API did not return a file_id');
  }

  return {
    fileId,
    messageId: payload.result.message_id,
  };
}

export async function uploadMediaToTelegram(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  uploaderUid: string;
  uploadType: string;
}): Promise<TelegramUploadResult> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    throw new Error('TELEGRAM_NOT_CONFIGURED');
  }

  const { buffer, originalName, mimeType, uploaderUid, uploadType } = params;
  const mediaType = detectMediaType(mimeType, originalName);
  const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';

  if (buffer.byteLength <= TELEGRAM_CHUNK_BYTES) {
    let method: 'sendPhoto' | 'sendVideo' | 'sendAudio' | 'sendDocument' = 'sendDocument';
    let fieldName: 'photo' | 'video' | 'audio' | 'document' = 'document';

    if (mediaType === 'image') {
      if (buffer.byteLength <= 9.5 * 1024 * 1024 && mimeType !== 'image/gif') {
        method = 'sendPhoto';
        fieldName = 'photo';
      }
    } else if (mediaType === 'video') {
      method = 'sendVideo';
      fieldName = 'video';
    } else if (mediaType === 'audio') {
      method = 'sendAudio';
      fieldName = 'audio';
    }

    const caption = JSON.stringify({
      app: 'Banglabook',
      uploaderUid,
      type: uploadType,
      timestamp: new Date().toISOString(),
    });

    const uploaded = await sendSingleChunkToTelegram({
      cfg,
      buffer,
      filename: safeName,
      mimeType: mimeType || 'application/octet-stream',
      method,
      fieldName,
      caption,
    });

    return {
      fileId: uploaded.fileId,
      messageId: uploaded.messageId,
      mediaType,
      mimeType: mimeType || 'application/octet-stream',
      chunked: false,
    };
  }

  // Buffer exceeds 16 MB -> upload as chunks + manifest so getFile never hits 20 MB cap
  const totalParts = Math.ceil(buffer.byteLength / TELEGRAM_CHUNK_BYTES);
  const chunks: TelegramChunkEntry[] = [];
  const chunkMessageIds: number[] = [];

  for (let i = 0; i < totalParts; i++) {
    const start = i * TELEGRAM_CHUNK_BYTES;
    const end = Math.min(buffer.byteLength, start + TELEGRAM_CHUNK_BYTES);
    const slice = buffer.subarray(start, end);
    const partName = `${safeName}.part${String(i).padStart(4, '0')}`;
    const caption = JSON.stringify({
      app: 'Banglabook',
      part: i + 1,
      totalParts,
      uploaderUid,
      type: uploadType,
    });
    const uploadedPart = await sendSingleChunkToTelegram({
      cfg,
      buffer: slice,
      filename: partName,
      mimeType: 'application/octet-stream',
      method: 'sendDocument',
      fieldName: 'document',
      caption,
    });
    chunks.push({
      fileId: uploadedPart.fileId,
      messageId: uploadedPart.messageId,
      size: slice.byteLength,
    });
    chunkMessageIds.push(uploadedPart.messageId);
  }

  const manifest: TelegramChunkManifest = {
    banglabookManifest: 1,
    totalSize: buffer.byteLength,
    mimeType: mimeType || inferMimeType(safeName),
    originalName: safeName,
    mediaType,
    chunks,
  };

  const manifestBuffer = Buffer.from(JSON.stringify(manifest), 'utf8');
  const manifestUpload = await sendSingleChunkToTelegram({
    cfg,
    buffer: manifestBuffer,
    filename: `${safeName}${MANIFEST_SUFFIX}`,
    mimeType: 'application/json',
    method: 'sendDocument',
    fieldName: 'document',
    caption: JSON.stringify({
      app: 'Banglabook',
      manifest: true,
      totalSize: buffer.byteLength,
      parts: totalParts,
      uploaderUid,
      type: uploadType,
    }),
  });

  manifestCache.set(manifestUpload.fileId, { manifest, cachedAt: Date.now() });

  return {
    fileId: manifestUpload.fileId,
    messageId: manifestUpload.messageId,
    mediaType,
    mimeType: manifest.mimeType,
    chunkMessageIds,
    chunked: true,
  };
}

export async function uploadMediaFromFile(params: {
  filePath: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  uploaderUid: string;
  uploadType: string;
}): Promise<TelegramUploadResult> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    throw new Error('TELEGRAM_NOT_CONFIGURED');
  }

  const { filePath, originalName, mimeType, fileSize, uploaderUid, uploadType } = params;
  if (fileSize <= TELEGRAM_CHUNK_BYTES) {
    const buffer = await fsp.readFile(filePath);
    return uploadMediaToTelegram({
      buffer,
      originalName,
      mimeType,
      uploaderUid,
      uploadType,
    });
  }

  const mediaType = detectMediaType(mimeType, originalName);
  const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
  const totalParts = Math.ceil(fileSize / TELEGRAM_CHUNK_BYTES);
  const chunks: TelegramChunkEntry[] = [];
  const chunkMessageIds: number[] = [];

  const handle = await fsp.open(filePath, 'r');
  try {
    for (let i = 0; i < totalParts; i++) {
      const offset = i * TELEGRAM_CHUNK_BYTES;
      const len = Math.min(TELEGRAM_CHUNK_BYTES, fileSize - offset);
      const chunkBuffer = Buffer.allocUnsafe(len);
      let bytesReadTotal = 0;
      while (bytesReadTotal < len) {
        const { bytesRead } = await handle.read(
          chunkBuffer,
          bytesReadTotal,
          len - bytesReadTotal,
          offset + bytesReadTotal
        );
        if (bytesRead === 0) break;
        bytesReadTotal += bytesRead;
      }
      const exactBuffer = bytesReadTotal === len ? chunkBuffer : chunkBuffer.subarray(0, bytesReadTotal);
      const partName = `${safeName}.part${String(i).padStart(4, '0')}`;
      const caption = JSON.stringify({
        app: 'Banglabook',
        part: i + 1,
        totalParts,
        uploaderUid,
        type: uploadType,
      });

      const uploadedPart = await sendSingleChunkToTelegram({
        cfg,
        buffer: exactBuffer,
        filename: partName,
        mimeType: 'application/octet-stream',
        method: 'sendDocument',
        fieldName: 'document',
        caption,
      });

      chunks.push({
        fileId: uploadedPart.fileId,
        messageId: uploadedPart.messageId,
        size: exactBuffer.byteLength,
      });
      chunkMessageIds.push(uploadedPart.messageId);
    }
  } finally {
    await handle.close();
  }

  const manifest: TelegramChunkManifest = {
    banglabookManifest: 1,
    totalSize: fileSize,
    mimeType: mimeType || inferMimeType(safeName),
    originalName: safeName,
    mediaType,
    chunks,
  };

  const manifestBuffer = Buffer.from(JSON.stringify(manifest), 'utf8');
  const manifestUpload = await sendSingleChunkToTelegram({
    cfg,
    buffer: manifestBuffer,
    filename: `${safeName}${MANIFEST_SUFFIX}`,
    mimeType: 'application/json',
    method: 'sendDocument',
    fieldName: 'document',
    caption: JSON.stringify({
      app: 'Banglabook',
      manifest: true,
      totalSize: fileSize,
      parts: totalParts,
      uploaderUid,
      type: uploadType,
    }),
  });

  manifestCache.set(manifestUpload.fileId, { manifest, cachedAt: Date.now() });

  return {
    fileId: manifestUpload.fileId,
    messageId: manifestUpload.messageId,
    mediaType,
    mimeType: manifest.mimeType,
    chunkMessageIds,
    chunked: true,
  };
}

export async function uploadChunkFromFile(params: {
  filePath: string;
  originalName: string;
  partIndex: number;
  totalParts: number;
  uploaderUid: string;
  uploadType: string;
}): Promise<{ fileId: string; messageId: number; size: number }> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    throw new Error('TELEGRAM_NOT_CONFIGURED');
  }
  const buffer = await fsp.readFile(params.filePath);
  const safeName = params.originalName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
  const partName = `${safeName}.part${String(params.partIndex).padStart(4, '0')}`;
  const uploaded = await sendSingleChunkToTelegram({
    cfg,
    buffer,
    filename: partName,
    mimeType: 'application/octet-stream',
    method: 'sendDocument',
    fieldName: 'document',
    caption: JSON.stringify({
      app: 'Banglabook',
      part: params.partIndex + 1,
      totalParts: Math.max(1, params.totalParts),
      uploaderUid: params.uploaderUid,
      type: params.uploadType,
    }),
  });
  return {
    fileId: uploaded.fileId,
    messageId: uploaded.messageId,
    size: buffer.byteLength,
  };
}

export async function finalizeManifestInTelegram(params: {
  chunks: TelegramChunkEntry[];
  totalSize: number;
  mimeType: string;
  originalName: string;
  uploaderUid: string;
  uploadType: string;
}): Promise<TelegramUploadResult> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    throw new Error('TELEGRAM_NOT_CONFIGURED');
  }

  const safeName = params.originalName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
  const mimeType = inferMediaMimeType(safeName, params.mimeType);
  const mediaType = detectMediaKind(mimeType, safeName);
  const totalSize =
    params.totalSize > 0
      ? params.totalSize
      : params.chunks.reduce((sum, c) => sum + c.size, 0);

  const manifest: TelegramChunkManifest = {
    banglabookManifest: 1,
    totalSize,
    mimeType,
    originalName: safeName,
    mediaType,
    chunks: params.chunks,
  };

  const manifestBuffer = Buffer.from(JSON.stringify(manifest), 'utf8');
  const manifestUpload = await sendSingleChunkToTelegram({
    cfg,
    buffer: manifestBuffer,
    filename: `${safeName}${MANIFEST_SUFFIX}`,
    mimeType: 'application/json',
    method: 'sendDocument',
    fieldName: 'document',
    caption: JSON.stringify({
      app: 'Banglabook',
      manifest: true,
      totalSize,
      parts: params.chunks.length,
      uploaderUid: params.uploaderUid,
      type: params.uploadType,
    }),
  });

  manifestCache.set(manifestUpload.fileId, { manifest, cachedAt: Date.now() });

  return {
    fileId: manifestUpload.fileId,
    messageId: manifestUpload.messageId,
    mediaType,
    mimeType,
    chunkMessageIds: params.chunks.map((c) => c.messageId),
    chunked: true,
  };
}

export async function resolveTelegramFileUrl(fileId: string): Promise<{
  downloadUrl: string;
  filePath: string;
  fileSize?: number;
}> {
  const cfg = getTelegramConfig();
  if (!cfg) {
    throw new Error('TELEGRAM_NOT_CONFIGURED');
  }

  const now = Date.now();
  const cached = filePathCache.get(fileId);
  if (cached && cached.expiresAt > now) {
    return {
      downloadUrl: `https://api.telegram.org/file/bot${cfg.botToken}/${cached.filePath}`,
      filePath: cached.filePath,
      fileSize: cached.fileSize,
    };
  }

  const res = await fetch(
    `https://api.telegram.org/bot${cfg.botToken}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  const payload = (await res.json()) as {
    ok: boolean;
    description?: string;
    result?: { file_path?: string; file_size?: number };
  };

  if (!res.ok || !payload.ok || !payload.result?.file_path) {
    throw new Error(payload.description || 'Telegram file not found');
  }

  const filePath = payload.result.file_path;
  if (filePath.includes('..') || filePath.startsWith('/')) {
    throw new Error('Invalid Telegram file path');
  }

  filePathCache.set(fileId, {
    filePath,
    fileSize: payload.result.file_size,
    expiresAt: now + FILE_PATH_CACHE_TTL_MS,
  });

  return {
    downloadUrl: `https://api.telegram.org/file/bot${cfg.botToken}/${filePath}`,
    filePath,
    fileSize: payload.result.file_size,
  };
}

export function isChunkManifestPath(filePath: string): boolean {
  return isPossibleManifestPath(filePath);
}

export async function getChunkManifest(fileId: string): Promise<TelegramChunkManifest | null> {
  if (nonManifestIds.has(fileId)) {
    return null;
  }

  const cached = manifestCache.get(fileId);
  if (cached && Date.now() - cached.cachedAt < FILE_PATH_CACHE_TTL_MS) {
    return cached.manifest;
  }

  const resolved = await resolveTelegramFileUrl(fileId);
  if (!isChunkManifestPath(resolved.filePath)) {
    nonManifestIds.add(fileId);
    return null;
  }

  if (resolved.fileSize && resolved.fileSize > 512 * 1024) {
    nonManifestIds.add(fileId);
    return null;
  }

  let res = await fetch(resolved.downloadUrl);
  if (res.status === 400 || res.status === 404 || res.status === 410) {
    invalidateTelegramFileCache(fileId);
    const refreshed = await resolveTelegramFileUrl(fileId);
    res = await fetch(refreshed.downloadUrl);
  }
  if (!res.ok) {
    throw new Error('Failed to load chunk manifest from Telegram');
  }

  let parsed: TelegramChunkManifest | null = null;
  try {
    parsed = (await res.json()) as TelegramChunkManifest;
  } catch {
    nonManifestIds.add(fileId);
    return null;
  }

  if (!parsed || parsed.banglabookManifest !== 1 || !Array.isArray(parsed.chunks)) {
    nonManifestIds.add(fileId);
    return null;
  }

  if (manifestCache.size > 200) {
    const firstKey = manifestCache.keys().next().value;
    if (firstKey) manifestCache.delete(firstKey);
  }
  manifestCache.set(fileId, { manifest: parsed, cachedAt: Date.now() });
  return parsed;
}

export async function fetchTelegramChunkResponse(
  chunkFileId: string,
  rangeStart: number,
  rangeEnd: number
): Promise<Response> {
  let { downloadUrl } = await resolveTelegramFileUrl(chunkFileId);
  const headers = { Range: `bytes=${rangeStart}-${rangeEnd}` };
  let upstream = await fetch(downloadUrl, { headers });
  if (upstream.status === 400 || upstream.status === 404 || upstream.status === 410) {
    invalidateTelegramFileCache(chunkFileId);
    const refreshed = await resolveTelegramFileUrl(chunkFileId);
    downloadUrl = refreshed.downloadUrl;
    upstream = await fetch(downloadUrl, { headers });
  }
  return upstream;
}

export async function fetchTelegramBytes(fileId: string, maxBytes = 8 * 1024 * 1024): Promise<{
  buffer: Buffer;
  mimeType: string;
} | null> {
  try {
    const resolved = await resolveTelegramFileUrl(fileId);
    if (isChunkManifestPath(resolved.filePath)) return null;
    let res = await fetch(resolved.downloadUrl);
    if (res.status === 400 || res.status === 404 || res.status === 410) {
      invalidateTelegramFileCache(fileId);
      const refreshed = await resolveTelegramFileUrl(fileId);
      res = await fetch(refreshed.downloadUrl);
    }
    if (!res.ok) return null;
    const lenHeader = Number(res.headers.get('content-length') || 0);
    if (lenHeader > maxBytes) return null;
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) return null;
    return {
      buffer: Buffer.from(ab),
      mimeType: inferMimeType(resolved.filePath, res.headers.get('content-type') || 'image/jpeg'),
    };
  } catch {
    return null;
  }
}

export async function sendPostBackupToTelegram(params: {
  postId: string;
  authorId: string;
  authorName: string;
  audience: string;
  text: string;
  mediaFileIds: string[];
}): Promise<number | null> {
  const cfg = getTelegramConfig();
  if (!cfg) return null;

  const lines = [
    'Banglabook Post Backup',
    `Post ID: ${params.postId}`,
    `Author: ${params.authorName} (${params.authorId})`,
    `Audience: ${params.audience}`,
    `Timestamp: ${new Date().toISOString()}`,
    `Text: ${params.text.slice(0, 2500) || '(media only)'}`,
    `Media file_ids: ${params.mediaFileIds.length > 0 ? params.mediaFileIds.join(', ') : 'none'}`,
  ];

  const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: cfg.channelId,
      text: lines.join('\n').slice(0, 4096),
      disable_web_page_preview: true,
    }),
  });

  const payload = (await res.json()) as {
    ok: boolean;
    result?: { message_id?: number };
  };

  if (!res.ok || !payload.ok || !payload.result?.message_id) {
    return null;
  }
  return payload.result.message_id;
}

export async function deleteTelegramMessages(messageIds: number[]): Promise<number[]> {
  const cfg = getTelegramConfig();
  if (!cfg) return [];

  const deleted: number[] = [];
  for (const rawId of messageIds) {
    const messageId = Number(rawId);
    if (!Number.isInteger(messageId) || messageId <= 0) continue;

    try {
      const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/deleteMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cfg.channelId,
          message_id: messageId,
        }),
      });
      const payload = (await res.json()) as { ok: boolean };
      if (res.ok && payload.ok) {
        deleted.push(messageId);
      }
    } catch {
      // Ignore individual message deletion errors if message already expired/removed in channel
    }
  }
  return deleted;
}
