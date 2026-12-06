import { auth } from '../firebase';
import type { MediaAttachment } from '../types/banglabook';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

export async function uploadMediaFile(
  file: File,
  type:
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
