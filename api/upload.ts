import { detectMediaKind, inferMediaMimeType } from '../src/utils/banglabookLogic';

export const config = { runtime: 'edge' };

const ALLOWED_MEDIA_PREFIXES = ['image/', 'video/', 'audio/'];

interface TelegramResultPayload {
  message_id: number;
  photo?: Array<{ file_id: string }>;
  video?: { file_id: string };
  animation?: { file_id: string };
  video_note?: { file_id: string };
  audio?: { file_id: string };
  voice?: { file_id: string };
  document?: { file_id: string };
  sticker?: { file_id: string };
}

function extractFileId(result: TelegramResultPayload): string {
  if (result.photo && result.photo.length > 0) {
    return result.photo[result.photo.length - 1].file_id;
  }
  return (
    result.video?.file_id ||
    result.animation?.file_id ||
    result.video_note?.file_id ||
    result.audio?.file_id ||
    result.voice?.file_id ||
    result.document?.file_id ||
    result.sticker?.file_id ||
    ''
  );
}

async function sendToTelegram(params: {
  botToken: string;
  channelId: string;
  method: 'sendPhoto' | 'sendVideo' | 'sendAudio' | 'sendDocument';
  fieldName: 'photo' | 'video' | 'audio' | 'document';
  blob: Blob;
  filename: string;
  caption: string;
}): Promise<{ fileId: string; messageId: number }> {
  const tgForm = new FormData();
  tgForm.append('chat_id', params.channelId);
  tgForm.append('caption', params.caption.slice(0, 1024));
  if (params.method === 'sendVideo') {
    tgForm.append('supports_streaming', 'true');
  }
  tgForm.append(params.fieldName, params.blob, params.filename);

  const res = await fetch(`https://api.telegram.org/bot${params.botToken}/${params.method}`, {
    method: 'POST',
    body: tgForm,
  });

  const rawText = await res.text();
  let payload: {
    ok?: boolean;
    description?: string;
    result?: TelegramResultPayload;
  } = {};
  if (rawText) {
    try {
      payload = JSON.parse(rawText) as {
        ok?: boolean;
        description?: string;
        result?: TelegramResultPayload;
      };
    } catch {
      throw new Error(`Telegram upload returned invalid response (HTTP ${res.status}): ${rawText.slice(0, 120)}`);
    }
  }

  if (!res.ok || !payload.ok || !payload.result) {
    throw new Error(payload.description || `Failed to upload media to Telegram Channel (HTTP ${res.status})`);
  }

  const fileId = extractFileId(payload.result);
  if (!fileId) {
    throw new Error('Telegram API did not return a file_id');
  }

  return { fileId, messageId: payload.result.message_id };
}

export default async function handler(req: Request) {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const channelId = (process.env.TELEGRAM_CHANNEL_ID || '').trim();
    if (!botToken || !channelId) {
      return Response.json(
        {
          error:
            'Telegram media storage is not configured on the server. Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL_ID in environment variables.',
        },
        { status: 503 }
      );
    }

    const contentType = (req.headers.get('content-type') || '').toLowerCase();

    // Chunk manifest finalization mode for large (>3 MB) files uploaded in chunks from the browser
    if (contentType.includes('application/json')) {
      const body = (await req.json()) as {
        mode?: string;
        chunks?: Array<{ fileId?: string; messageId?: number; size?: number }>;
        totalSize?: number;
        mimeType?: string;
        originalName?: string;
        uploadType?: string;
      };

      if (body.mode !== 'manifest' || !Array.isArray(body.chunks) || body.chunks.length === 0) {
        return Response.json({ error: 'Invalid manifest payload.' }, { status: 400 });
      }

      const validChunks = body.chunks
        .filter(
          (c): c is { fileId: string; messageId: number; size: number } =>
            typeof c.fileId === 'string' &&
            c.fileId.length >= 5 &&
            typeof c.messageId === 'number' &&
            Number.isInteger(c.messageId) &&
            typeof c.size === 'number' &&
            c.size > 0
        );

      if (validChunks.length !== body.chunks.length) {
        return Response.json({ error: 'Invalid chunk list in manifest.' }, { status: 400 });
      }

      const originalName = (body.originalName || 'upload.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
      const mimeType = inferMediaMimeType(originalName, body.mimeType || 'application/octet-stream');
      const mediaType = detectMediaKind(mimeType, originalName);
      const totalSize =
        typeof body.totalSize === 'number' && body.totalSize > 0
          ? body.totalSize
          : validChunks.reduce((sum, c) => sum + c.size, 0);

      const manifest = {
        banglabookManifest: 1 as const,
        totalSize,
        mimeType,
        originalName,
        mediaType,
        chunks: validChunks,
      };

      const manifestBlob = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
      const uploadedManifest = await sendToTelegram({
        botToken,
        channelId,
        method: 'sendDocument',
        fieldName: 'document',
        blob: manifestBlob,
        filename: `${originalName}.bbmanifest.json`,
        caption: JSON.stringify({
          app: 'Banglabook',
          manifest: true,
          totalSize,
          parts: validChunks.length,
          type: typeof body.uploadType === 'string' ? body.uploadType.slice(0, 40) : 'post',
          timestamp: new Date().toISOString(),
        }),
      });

      return Response.json({
        ok: true,
        fileId: uploadedManifest.fileId,
        messageId: uploadedManifest.messageId,
        chunkMessageIds: validChunks.map((c) => c.messageId),
        mediaType,
        mimeType,
        size: totalSize,
        chunked: true,
      });
    }

    const form = await req.formData();
    const file = form.get('file') as File | null;
    const uploadType = ((form.get('type') as string) || 'post').slice(0, 40);
    const mode = (form.get('mode') as string) || 'single';
    if (!file) {
      return Response.json({ error: 'No media file provided.' }, { status: 400 });
    }

    // Individual chunk mode (bypasses Vercel 4.5MB per-request cap for infinite file size)
    if (mode === 'chunk') {
      const partIndex = String(form.get('partIndex') || '0').padStart(4, '0');
      const totalParts = String(form.get('totalParts') || '1');
      const rawOrigName = ((form.get('originalName') as string) || file.name || 'upload.bin').replace(
        /[^a-zA-Z0-9._-]/g,
        '_'
      );
      const partName = `${rawOrigName}.part${partIndex}`;
      const uploadedPart = await sendToTelegram({
        botToken,
        channelId,
        method: 'sendDocument',
        fieldName: 'document',
        blob: file,
        filename: partName,
        caption: JSON.stringify({
          app: 'Banglabook',
          part: Number(partIndex) + 1,
          totalParts: Number(totalParts) || 1,
          type: uploadType,
        }),
      });

      return Response.json({
        ok: true,
        fileId: uploadedPart.fileId,
        messageId: uploadedPart.messageId,
        size: file.size,
      });
    }

    const rawMime = file.type || '';
    const mimeType = inferMediaMimeType(file.name, rawMime);
    const isAllowed =
      ALLOWED_MEDIA_PREFIXES.some((prefix) => mimeType.startsWith(prefix)) &&
      mimeType !== 'image/svg+xml';
    if (!isAllowed) {
      return Response.json(
        { error: 'Only image, video, and audio files are supported.' },
        { status: 400 }
      );
    }

    const mediaType = detectMediaKind(mimeType, file.name);
    let method: 'sendPhoto' | 'sendVideo' | 'sendAudio' | 'sendDocument' = 'sendDocument';
    let fieldName: 'photo' | 'video' | 'audio' | 'document' = 'document';

    if (mediaType === 'image') {
      if (file.size <= 9.5 * 1024 * 1024 && mimeType !== 'image/gif') {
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

    const safeName = (file.name || 'upload.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
    const uploaded = await sendToTelegram({
      botToken,
      channelId,
      method,
      fieldName,
      blob: new Blob([await file.arrayBuffer()], { type: mimeType }),
      filename: safeName,
      caption: JSON.stringify({
        app: 'Banglabook',
        type: uploadType,
        timestamp: new Date().toISOString(),
      }),
    });

    return Response.json({
      ok: true,
      fileId: uploaded.fileId,
      messageId: uploaded.messageId,
      mediaType,
      mimeType,
      size: file.size,
      chunked: false,
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Upload failed';
    return Response.json({ error: message }, { status: 500 });
  }
}
