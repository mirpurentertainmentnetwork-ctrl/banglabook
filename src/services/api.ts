import { auth } from '../firebase';
import type { LinkPreviewData, MediaAttachment } from '../types/banglabook';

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

export async function uploadMediaFile(
  file: File,
  type: UploadMediaCategory
): Promise<MediaAttachment> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('type', type);
  formData.append('file', file);

  const res = await fetch('/api/upload', {
    method: 'POST',
    headers,
    body: formData,
  });

  const data = (await res.json()) as {
    fileId?: string;
    messageId?: number;
    chunkMessageIds?: number[];
    mediaType?: 'image' | 'video' | 'audio';
    mimeType?: string;
    error?: string;
  };

  if (!res.ok || !data.fileId || !data.messageId || !data.mediaType) {
    throw new Error(data.error || 'Failed to upload media to Telegram Channel.');
  }

  return {
    fileId: data.fileId,
    telegramMessageId: data.messageId,
    chunkMessageIds: Array.isArray(data.chunkMessageIds) ? data.chunkMessageIds : undefined,
    type: data.mediaType,
    mimeType: data.mimeType || file.type || 'application/octet-stream',
  };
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
    const data = (await res.json()) as { telegramMessageId?: number | null };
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
  convoAiConfigured: boolean;
}> {
  const res = await fetch('/api/agora/config');
  if (!res.ok) {
    return { appId: '', configured: false, convoAiConfigured: false };
  }
  return (await res.json()) as { appId: string; configured: boolean; convoAiConfigured: boolean };
}

export async function fetchAgoraToken(params: {
  channelName: string;
  uid?: string | number;
  role: 'publisher' | 'subscriber';
}): Promise<{ token: string; appId: string; channelName: string; uid: number }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/agora/token', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    token?: string;
    appId?: string;
    channelName?: string;
    uid?: number;
    error?: string;
  };
  if (!res.ok || !data.token || !data.appId) {
    throw new Error(data.error || 'Failed to obtain Agora RTC token.');
  }
  return {
    token: data.token,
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
  const data = (await res.json()) as {
    channelName?: string;
    started?: boolean;
    fallbackMode?: 'browser';
    agentId?: string;
    reason?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to start AI voice session.');
  }
  return {
    channelName: data.channelName || params.channelName || 'ai_room',
    started: Boolean(data.started),
    fallbackMode: data.fallbackMode,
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
  const data = (await res.json()) as { reply?: string; model?: string; error?: string };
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
    const data = (await res.json()) as LinkPreviewData;
    if (!data?.url || !data?.title) return null;
    return data;
  } catch {
    return null;
  }
}
