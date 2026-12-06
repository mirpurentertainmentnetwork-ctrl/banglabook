import fs from 'node:fs';
import path from 'node:path';

export interface TelegramUploadResult {
  fileId: string;
  messageId: number;
  mediaType: 'image' | 'video' | 'audio';
  mimeType: string;
}

interface TelegramConfig {
  botToken: string;
  channelId: string;
}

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
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
  };
  return map[ext] || fallback;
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
  const isImage = mimeType.startsWith('image/') && mimeType !== 'image/svg+xml';
  const isVideo = mimeType.startsWith('video/');
  const isAudio = mimeType.startsWith('audio/');

  let method: 'sendPhoto' | 'sendVideo' | 'sendAudio' | 'sendDocument' = 'sendDocument';
  let fieldName: 'photo' | 'video' | 'audio' | 'document' = 'document';
  let mediaType: 'image' | 'video' | 'audio' = 'image';

  if (isImage) {
    // Use sendPhoto for standard images under 10MB, sendDocument otherwise
    if (buffer.byteLength <= 9.5 * 1024 * 1024 && mimeType !== 'image/gif') {
      method = 'sendPhoto';
      fieldName = 'photo';
    } else {
      method = 'sendDocument';
      fieldName = 'document';
    }
    mediaType = 'image';
  } else if (isVideo) {
    method = 'sendVideo';
    fieldName = 'video';
    mediaType = 'video';
  } else if (isAudio) {
    method = 'sendAudio';
    fieldName = 'audio';
    mediaType = 'audio';
  }

  const caption = JSON.stringify({
    uploaderUid,
    type: uploadType,
    timestamp: new Date().toISOString(),
  }).slice(0, 1024);

  const form = new FormData();
  form.append('chat_id', cfg.channelId);
  form.append('caption', caption);
  if (method === 'sendVideo') {
    form.append('supports_streaming', 'true');
  }
  const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType || 'application/octet-stream' });
  form.append(fieldName, blob, safeName);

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
      video?: { file_id: string; mime_type?: string };
      audio?: { file_id: string; mime_type?: string };
      document?: { file_id: string; mime_type?: string };
    };
  };

  if (!res.ok || !payload.ok || !payload.result) {
    throw new Error(payload.description || 'Failed to upload media to Telegram Channel');
  }

  const result = payload.result;
  let fileId = '';
  if (result.photo && result.photo.length > 0) {
    fileId = result.photo[result.photo.length - 1].file_id;
  } else if (result.video?.file_id) {
    fileId = result.video.file_id;
  } else if (result.audio?.file_id) {
    fileId = result.audio.file_id;
  } else if (result.document?.file_id) {
    fileId = result.document.file_id;
  }

  if (!fileId) {
    throw new Error('Telegram API did not return a file_id');
  }

  return {
    fileId,
    messageId: result.message_id,
    mediaType,
    mimeType: mimeType || 'application/octet-stream',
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

  return {
    downloadUrl: `https://api.telegram.org/file/bot${cfg.botToken}/${filePath}`,
    filePath,
    fileSize: payload.result.file_size,
  };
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
