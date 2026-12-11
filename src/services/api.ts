import { auth } from '../firebase';
import type { LinkPreviewData, MediaAttachment } from '../types/banglabook';
import { detectMediaKind, inferMediaMimeType } from '../utils/banglabookLogic';

const CLIENT_CHUNK_BYTES = 768 * 1024; // 768 KB keeps multipart well under Vercel proxy limits while supporting unlimited sizes
const FALLBACK_CHUNK_BYTES = 256 * 1024; // 256 KB fallback if a proxy rejects larger payloads with HTTP 413

async function parseJsonSafe<T>(res: Response, fallbackError: string): Promise<T> {
  const raw = await res.text();
  if (!raw) {
    throw new Error(`${fallbackError} (HTTP ${res.status})`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    if (res.status === 413 || /request entity too large|payload too large/i.test(raw)) {
      throw new Error('HTTP_413_TOO_LARGE');
    }
    throw new Error(`${fallbackError} (HTTP ${res.status}): ${raw.slice(0, 140)}`);
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

export type UploadMediaCategory =
  | 'post'
  | 'story'
  | 'avatar'
  | 'cover'
  | 'comment'
  | 'message'
  | 'marketplace'
  | 'group'
  | 'video'
  | 'reel'
  | 'thumbnail'
  | 'page'
  | 'voice'
  | 'videonote'
  | 'live_replay';

async function uploadFileInChunks(
  file: File,
  type: UploadMediaCategory,
  resolvedMime: string,
  headers: Record<string, string>,
  chunkSize: number,
  onProgress?: (pct: number) => void
): Promise<MediaAttachment> {
  const totalParts = Math.ceil(file.size / chunkSize);
  const chunks: Array<{ fileId: string; messageId: number; size: number }> = [];

  for (let i = 0; i < totalParts; i++) {
    const start = i * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const slice = file.slice(start, end, 'application/octet-stream');

    const chunkForm = new FormData();
    chunkForm.append('mode', 'chunk');
    chunkForm.append('type', type);
    chunkForm.append('partIndex', String(i));
    chunkForm.append('totalParts', String(totalParts));
    chunkForm.append('originalName', file.name || 'upload.bin');
    chunkForm.append('file', slice, `${file.name || 'upload.bin'}.part${String(i).padStart(4, '0')}`);

    const chunkRes = await fetch('/api/upload', {
      method: 'POST',
      headers,
      body: chunkForm,
    });

    const chunkData = await parseJsonSafe<{
      fileId?: string;
      messageId?: number;
      size?: number;
      error?: string;
    }>(chunkRes, `Failed uploading chunk ${i + 1}/${totalParts}`);

    if (!chunkRes.ok || !chunkData.fileId || !chunkData.messageId) {
      throw new Error(chunkData.error || `Failed uploading part ${i + 1} of ${totalParts}.`);
    }

    chunks.push({
      fileId: chunkData.fileId,
      messageId: chunkData.messageId,
      size: chunkData.size || end - start,
    });
    onProgress?.(Math.min(92, Math.round(((i + 1) / totalParts) * 90)));
  }

  const manifestRes = await fetch('/api/upload', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mode: 'manifest',
      chunks,
      totalSize: file.size,
      mimeType: resolvedMime,
      originalName: file.name || 'upload.bin',
      uploadType: type,
    }),
  });

  const manifestData = await parseJsonSafe<{
    fileId?: string;
    messageId?: number;
    chunkMessageIds?: number[];
    mediaType?: 'image' | 'video' | 'audio';
    mimeType?: string;
    error?: string;
  }>(manifestRes, 'Failed finalizing uploaded media manifest');

  if (!manifestRes.ok || !manifestData.fileId || !manifestData.messageId) {
    throw new Error(manifestData.error || 'Failed to finalize chunked media upload.');
  }

  onProgress?.(100);
  return {
    fileId: manifestData.fileId,
    telegramMessageId: manifestData.messageId,
    chunkMessageIds: Array.isArray(manifestData.chunkMessageIds)
      ? manifestData.chunkMessageIds
      : chunks.map((c) => c.messageId),
    type: manifestData.mediaType || detectMediaKind(resolvedMime, file.name),
    mimeType: manifestData.mimeType || resolvedMime,
  };
}

export async function uploadMediaFile(
  file: File,
  type: UploadMediaCategory,
  onProgress?: (pct: number) => void
): Promise<MediaAttachment> {
  const headers = await getAuthHeaders();
  const resolvedMime = inferMediaMimeType(file.name, file.type);

  // Small files <= 768 KB go in one direct request, with automatic 256 KB chunked fallback on HTTP 413
  if (file.size <= CLIENT_CHUNK_BYTES) {
    onProgress?.(10);
    const formData = new FormData();
    formData.append('type', type);
    formData.append('file', file, file.name || 'upload.bin');

    const res = await fetch('/api/upload', {
      method: 'POST',
      headers,
      body: formData,
    });

    if (res.status === 413) {
      return uploadFileInChunks(file, type, resolvedMime, headers, FALLBACK_CHUNK_BYTES, onProgress);
    }

    try {
      const data = await parseJsonSafe<{
        fileId?: string;
        messageId?: number;
        chunkMessageIds?: number[];
        mediaType?: 'image' | 'video' | 'audio';
        mimeType?: string;
        error?: string;
      }>(res, 'Failed to upload media to Telegram Channel');

      if (!res.ok || !data.fileId || !data.messageId) {
        throw new Error(data.error || 'Failed to upload media to Telegram Channel.');
      }

      onProgress?.(100);
      return {
        fileId: data.fileId,
        telegramMessageId: data.messageId,
        chunkMessageIds: Array.isArray(data.chunkMessageIds) ? data.chunkMessageIds : undefined,
        type: data.mediaType || detectMediaKind(resolvedMime, file.name),
        mimeType: data.mimeType || resolvedMime,
      };
    } catch (err) {
      if (err instanceof Error && err.message === 'HTTP_413_TOO_LARGE') {
        return uploadFileInChunks(file, type, resolvedMime, headers, FALLBACK_CHUNK_BYTES, onProgress);
      }
      throw err;
    }
  }

  // Files > 768 KB automatically split into 768 KB chunks (with 256 KB retry on 413) and combine via Telegram manifest
  try {
    return await uploadFileInChunks(file, type, resolvedMime, headers, CLIENT_CHUNK_BYTES, onProgress);
  } catch (err) {
    if (err instanceof Error && err.message === 'HTTP_413_TOO_LARGE') {
      try {
        return await uploadFileInChunks(file, type, resolvedMime, headers, FALLBACK_CHUNK_BYTES, onProgress);
      } catch (retryErr) {
        if (retryErr instanceof Error && retryErr.message === 'HTTP_413_TOO_LARGE') {
          throw new Error('Server proxy rejected chunk payload size (HTTP 413). Please try a smaller chunk or retry.');
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

export async function backupPostToTelegram(params: {
  postId: string;
  authorName: string;
  audience: string;
  text: string;
  mediaFileIds: string[];
}): Promise<number | undefined> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/posts/backup', {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    if (!res.ok) return undefined;
    const data = await parseJsonSafe<{ telegramMessageId?: number | null }>(
      res,
      'Post backup response invalid'
    );
    return typeof data.telegramMessageId === 'number' ? data.telegramMessageId : undefined;
  } catch {
    return undefined;
  }
}

export async function deleteTelegramBackupMessages(messageIds: number[]): Promise<void> {
  const valid = messageIds.filter((n) => Number.isInteger(n) && n > 0);
  if (valid.length === 0) return;

  try {
    const headers = await getAuthHeaders();
    await fetch('/api/posts/delete', {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messageIds: valid }),
    });
  } catch {
    // Non-blocking cleanup
  }
}

export async function fetchAgoraConfig(): Promise<{
  appId: string;
  configured: boolean;
  tokenRequired?: boolean;
  convoAiConfigured: boolean;
  aiVoiceReady?: boolean;
}> {
  try {
    const res = await fetch('/api/agora/config');
    if (!res.ok) {
      return { appId: '', configured: false, tokenRequired: false, convoAiConfigured: false, aiVoiceReady: false };
    }
    return await parseJsonSafe<{
      appId: string;
      configured: boolean;
      tokenRequired?: boolean;
      convoAiConfigured: boolean;
      aiVoiceReady?: boolean;
    }>(res, 'Failed to read Agora configuration');
  } catch {
    return { appId: '', configured: false, tokenRequired: false, convoAiConfigured: false, aiVoiceReady: false };
  }
}

export async function fetchAgoraToken(params: {
  channelName: string;
  uid?: string | number;
  role: 'publisher' | 'subscriber';
}): Promise<{ token: string | null; appId: string; channelName: string; uid: number }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/agora/token', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<{
    token?: string | null;
    appId?: string;
    channelName?: string;
    uid?: number;
    error?: string;
  }>(res, 'Failed to obtain Agora RTC token');
  if (!res.ok || !data.appId) {
    throw new Error(data.error || 'Failed to obtain Agora RTC token.');
  }
  return {
    token: data.token ?? null,
    appId: data.appId,
    channelName: data.channelName || params.channelName,
    uid: data.uid || 1,
  };
}

export async function startAiTalkSession(params: {
  channelName?: string;
  persona: string;
  language: 'en' | 'bn';
}): Promise<{
  channelName: string;
  started: boolean;
  fallbackMode?: 'browser';
  mode?: 'agora-convo-ai' | 'gemini-voice';
  rtcConfigured?: boolean;
  agentId?: string;
  reason?: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai-talk/start', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<{
    channelName?: string;
    started?: boolean;
    fallbackMode?: 'browser';
    mode?: 'agora-convo-ai' | 'gemini-voice';
    rtcConfigured?: boolean;
    agentId?: string;
    reason?: string;
    error?: string;
  }>(res, 'Failed to start AI voice session');
  if (!res.ok) {
    throw new Error(data.error || 'Failed to start AI voice session.');
  }
  return {
    channelName: data.channelName || params.channelName || 'ai_room',
    started: Boolean(data.started),
    fallbackMode: data.fallbackMode,
    mode: data.mode,
    rtcConfigured: data.rtcConfigured,
    agentId: data.agentId,
    reason: data.reason,
  };
}

export async function stopAiTalkSession(agentId: string): Promise<void> {
  if (!agentId) return;
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/ai-talk/stop', {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ agentId }),
    });
  } catch {
    // non-blocking cleanup
  }
}

export async function sendAiChatMessage(params: {
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  persona?: 'general' | 'tutor' | 'storyteller' | 'coach';
  language?: 'en' | 'bn';
  voiceMode?: boolean;
  imageFileId?: string;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<{ reply: string; model: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai-chat', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  let data: { reply?: string; model?: string; error?: string };
  try {
    data = await parseJsonSafe<{ reply?: string; model?: string; error?: string }>(
      res,
      'Banglabook AI failed to respond'
    );
  } catch (err) {
    if (err instanceof Error && err.message === 'HTTP_413_TOO_LARGE') {
      throw new Error('Attached image is too large for direct AI analysis. Try a smaller photo or send text only.');
    }
    throw err;
  }
  if (!res.ok || !data.reply) {
    throw new Error(data.error || 'Banglabook AI failed to respond.');
  }
  return { reply: data.reply, model: data.model || 'gemini-4-hydrogen' };
}

export async function fetchLinkPreview(url: string): Promise<LinkPreviewData | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/link-preview?url=${encodeURIComponent(url)}`, {
      headers,
    });
    if (!res.ok) return null;
    const data = await parseJsonSafe<LinkPreviewData>(res, 'Link preview unavailable');
    if (!data?.url || !data?.title) return null;
    return data;
  } catch {
    return null;
  }
}

export async function backupMessageToTelegram(params: {
  conversationId: string;
  senderName: string;
  recipientName: string;
  text: string;
  mediaFileIds: string[];
}): Promise<number | undefined> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/messages/backup', {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    const data = await parseJsonSafe<{ telegramMessageId?: number }>(res, 'Failed backing up message to Telegram');
    return data.telegramMessageId;
  } catch {
    return undefined;
  }
}
