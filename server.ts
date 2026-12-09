import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import {
  generateAgoraRtcToken,
  getAgoraPublicConfig,
  startAgoraAiAgent,
  stopAgoraAiAgent,
} from './src/server/agora.ts';
import { generateAiChatReply, type AiPersonaId } from './src/server/gemini.ts';
import { fetchLinkPreviewMetadata } from './src/server/linkPreview.ts';
import {
  checkTelegramBotHealth,
  deleteTelegramMessages,
  fetchTelegramChunkResponse,
  getChunkManifest,
  inferMimeType,
  invalidateTelegramFileCache,
  isChunkManifestPath,
  resolveTelegramFileUrl,
  sendPostBackupToTelegram,
  uploadMediaFromFile,
  verifyFirebaseIdToken,
} from './src/server/telegram.ts';
import { parseHttpRange } from './src/utils/banglabookLogic.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '4mb' }));

const tempUploadDir = path.join(os.tmpdir(), 'banglabook-uploads');
fs.mkdirSync(tempUploadDir, { recursive: true });

// Disk storage with NO arbitrary size ceiling so uploads of any size stream smoothly through 16MB Telegram chunks
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, tempUploadDir),
    filename: (_req, file, cb) => {
      const safe = (file.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
      cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safe}`);
    },
  }),
  limits: {
    files: 1,
  },
});

const ALLOWED_MEDIA_PREFIXES = ['image/', 'video/', 'audio/'];

function extractBearerToken(req: express.Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice('Bearer '.length).trim();
}

function sendPlaceholderMediaOrError(req: express.Request, res: express.Response, status: number, message: string) {
  const accept = (req.headers.accept || '').toLowerCase();
  if (accept.includes('image/')) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect width="400" height="300" fill="#E4E6EB"/><text x="200" y="155" font-family="sans-serif" font-size="14" fill="#65676B" text-anchor="middle">Media unavailable</text></svg>`;
    res.status(status).setHeader('Content-Type', 'image/svg+xml').setHeader('Cache-Control', 'no-store').send(svg);
    return;
  }
  res.status(status).json({ error: message });
}

app.get('/api/health', async (_req, res) => {
  const health = await checkTelegramBotHealth();
  const agora = getAgoraPublicConfig();
  res.json({
    ok: true,
    telegramConfigured: health.configured,
    telegramConnected: health.connected,
    botUsername: health.username || null,
    agoraConfigured: agora.configured,
    convoAiConfigured: agora.convoAiConfigured,
    geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
  });
});

app.post('/api/upload', upload.single('file'), async (req, res) => {
  const filePath = req.file?.path;
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required to upload media.' });
      return;
    }

    const file = req.file;
    if (!file || !filePath) {
      res.status(400).json({ error: 'No media file provided.' });
      return;
    }

    const mimeType = file.mimetype || inferMimeType(file.originalname);
    const isAllowed =
      ALLOWED_MEDIA_PREFIXES.some((prefix) => mimeType.startsWith(prefix)) &&
      mimeType !== 'image/svg+xml';
    if (!isAllowed) {
      res.status(400).json({ error: 'Only image, video, and audio files are supported.' });
      return;
    }

    const uploadType =
      typeof req.body?.type === 'string' && req.body.type.length <= 40
        ? req.body.type
        : 'post';

    const result = await uploadMediaFromFile({
      filePath,
      originalName: file.originalname,
      mimeType,
      fileSize: file.size,
      uploaderUid: verifiedUser.uid,
      uploadType,
    });

    res.status(200).json({
      ok: true,
      ...result,
      size: file.size,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upload failed';
    if (message === 'TELEGRAM_NOT_CONFIGURED') {
      res.status(503).json({
        error:
          'Telegram media storage is not configured on the server. Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL_ID in Secrets.',
      });
      return;
    }
    res.status(500).json({ error: message });
  } finally {
    if (filePath) {
      await fsp.unlink(filePath).catch(() => undefined);
    }
  }
});

app.get('/api/media/:fileId', async (req, res) => {
  try {
    const fileId = req.params.fileId;
    if (!fileId || !/^[a-zA-Z0-9_\-]{5,256}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid fileId.' });
      return;
    }

    let resolved = await resolveTelegramFileUrl(fileId);

    // Check if this fileId points to a Banglabook multi-chunk manifest (.bbmanifest.json)
    if (isChunkManifestPath(resolved.filePath)) {
      const manifest = await getChunkManifest(fileId);
      if (!manifest || manifest.totalSize <= 0 || manifest.chunks.length === 0) {
        sendPlaceholderMediaOrError(req, res, 404, 'Chunked media manifest missing.');
        return;
      }

      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      const parsedRange = parseHttpRange(rangeHeader, manifest.totalSize);
      const start = parsedRange ? parsedRange.start : 0;
      const end = parsedRange ? parsedRange.end : manifest.totalSize - 1;
      const contentLength = end - start + 1;

      res.setHeader('Content-Type', manifest.mimeType || inferMimeType(manifest.originalName));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(contentLength));
      if (parsedRange) {
        res.setHeader('Content-Range', `bytes ${start}-${end}/${manifest.totalSize}`);
        res.status(206);
      } else {
        res.status(200);
      }

      let cursor = 0;
      for (const chunk of manifest.chunks) {
        const chunkStart = cursor;
        const chunkEnd = cursor + chunk.size - 1;
        cursor += chunk.size;

        if (chunkEnd < start) continue;
        if (chunkStart > end) break;
        if (res.destroyed || res.writableEnded) break;

        const localStart = Math.max(0, start - chunkStart);
        const localEnd = Math.min(chunk.size - 1, end - chunkStart);
        const upstream = await fetchTelegramChunkResponse(chunk.fileId, localStart, localEnd);
        if (!upstream.ok && upstream.status !== 206) {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.destroy();
          }
          return;
        }
        if (upstream.body) {
          const reader = upstream.body.getReader();
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (res.destroyed) {
              await reader.cancel().catch(() => undefined);
              return;
            }
            if (value && value.byteLength > 0) {
              const okToWrite = res.write(Buffer.from(value));
              if (!okToWrite) {
                await new Promise<void>((resolveDrain) => res.once('drain', resolveDrain));
              }
            }
          }
        }
      }

      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
      return;
    }

    const upstreamHeaders: Record<string, string> = {};
    if (typeof req.headers.range === 'string' && req.headers.range.startsWith('bytes=')) {
      upstreamHeaders.Range = req.headers.range;
    }

    let upstream = await fetch(resolved.downloadUrl, { headers: upstreamHeaders });
    if (upstream.status === 400 || upstream.status === 404 || upstream.status === 410) {
      invalidateTelegramFileCache(fileId);
      resolved = await resolveTelegramFileUrl(fileId);
      upstream = await fetch(resolved.downloadUrl, { headers: upstreamHeaders });
    }
    if (!upstream.ok && upstream.status !== 206) {
      sendPlaceholderMediaOrError(req, res, upstream.status === 404 ? 404 : 502, 'Failed to retrieve media from Telegram.');
      return;
    }

    const contentType = inferMimeType(
      resolved.filePath,
      upstream.headers.get('content-type') || 'application/octet-stream'
    );
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Accept-Ranges', 'bytes');

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) {
      res.setHeader('Content-Range', contentRange);
    }

    res.status(upstream.status);
    if (!upstream.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream);
    nodeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else {
        res.destroy();
      }
    });
    nodeStream.pipe(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Media proxy error';
    if (message === 'TELEGRAM_NOT_CONFIGURED') {
      sendPlaceholderMediaOrError(req, res, 503, 'Telegram media storage is not configured.');
      return;
    }
    sendPlaceholderMediaOrError(req, res, 404, message);
  }
});

// Agora Config & RTC Token endpoints
app.get('/api/agora/config', (_req, res) => {
  res.json(getAgoraPublicConfig());
});

app.post('/api/agora/token', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required for RTC token.' });
      return;
    }

    const { channelName, uid, role } = req.body as {
      channelName?: string;
      uid?: string | number;
      role?: string;
    };

    if (!channelName || typeof channelName !== 'string' || !/^[a-zA-Z0-9_\-]{2,64}$/.test(channelName)) {
      res.status(400).json({ error: 'Valid channelName is required.' });
      return;
    }

    const safeRole = role === 'subscriber' ? 'subscriber' : 'publisher';
    const result = generateAgoraRtcToken({
      channelName,
      uid: uid ?? verifiedUser.uid,
      role: safeRole,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Token generation failed';
    if (message === 'AGORA_NOT_CONFIGURED') {
      res.status(503).json({
        error: 'Agora RTC is not configured on the server. Add AGORA_APP_ID and AGORA_APP_CERTIFICATE in Secrets.',
      });
      return;
    }
    res.status(500).json({ error: message });
  }
});

// Agora Conversational AI Voice Agent endpoints
app.post('/api/ai-talk/start', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const { channelName, persona, language } = req.body as {
      channelName?: string;
      persona?: string;
      language?: string;
    };

    const safeChannel =
      typeof channelName === 'string' && /^[a-zA-Z0-9_\-]{2,64}$/.test(channelName)
        ? channelName
        : `ai_${verifiedUser.uid.slice(0, 12)}_${Date.now()}`;

    const result = await startAgoraAiAgent({
      channelName: safeChannel,
      userUid: verifiedUser.uid,
      persona: typeof persona === 'string' ? persona : 'general',
      language: language === 'bn' ? 'bn' : 'en',
    });

    res.json({ channelName: safeChannel, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI Talk start failed';
    res.status(500).json({ error: message });
  }
});

app.post('/api/ai-talk/stop', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const { agentId } = req.body as { agentId?: string };
    const result = await stopAgoraAiAgent(typeof agentId === 'string' ? agentId : '');
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI Talk stop failed';
    res.status(500).json({ error: message });
  }
});

// Multimodal Gemini AI Chat endpoint (used by Messenger Banglabook AI & AI Talk browser fallback)
app.post('/api/ai-chat', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required for Banglabook AI.' });
      return;
    }

    const body = req.body as {
      message?: string;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      persona?: AiPersonaId;
      language?: 'en' | 'bn';
      voiceMode?: boolean;
      imageFileId?: string;
      imageBase64?: string;
      imageMimeType?: string;
    };

    if (typeof body.message !== 'string' || (!body.message.trim() && !body.imageFileId && !body.imageBase64)) {
      res.status(400).json({ error: 'Message or image is required.' });
      return;
    }

    const result = await generateAiChatReply({
      message: body.message,
      history: Array.isArray(body.history) ? body.history : [],
      persona: body.persona,
      language: body.language,
      voiceMode: Boolean(body.voiceMode),
      imageFileId: typeof body.imageFileId === 'string' ? body.imageFileId : undefined,
      imageBase64: typeof body.imageBase64 === 'string' ? body.imageBase64 : undefined,
      imageMimeType: typeof body.imageMimeType === 'string' ? body.imageMimeType : undefined,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI chat failed';
    if (message === 'GEMINI_NOT_CONFIGURED') {
      res.status(503).json({
        error: 'Gemini API is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }
    res.status(500).json({ error: message });
  }
});

// SSRF-safe Link Preview endpoint
app.get('/api/link-preview', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Valid url query parameter is required.' });
      return;
    }

    const metadata = await fetchLinkPreviewMetadata(rawUrl);
    res.json(metadata);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Link preview failed';
    res.status(400).json({ error: message });
  }
});

async function handlePostBackup(req: express.Request, res: express.Response) {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const { postId, authorName, audience, text, mediaFileIds } = req.body as {
      postId?: string;
      authorName?: string;
      audience?: string;
      text?: string;
      mediaFileIds?: string[];
    };

    if (!postId || typeof postId !== 'string') {
      res.status(400).json({ error: 'postId is required.' });
      return;
    }

    const telegramMessageId = await sendPostBackupToTelegram({
      postId,
      authorId: verifiedUser.uid,
      authorName: typeof authorName === 'string' ? authorName.slice(0, 100) : 'User',
      audience: typeof audience === 'string' ? audience.slice(0, 30) : 'Public',
      text: typeof text === 'string' ? text.slice(0, 2500) : '',
      mediaFileIds: Array.isArray(mediaFileIds)
        ? mediaFileIds.filter((id): id is string => typeof id === 'string').slice(0, 10)
        : [],
    });

    res.json({ telegramMessageId, messageId: telegramMessageId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Backup failed';
    res.status(500).json({ error: message });
  }
}

app.post('/api/posts/backup', handlePostBackup);
app.post('/api/backup-post', handlePostBackup);

app.post('/api/posts/delete', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const { messageIds } = req.body as { messageIds?: unknown };
    if (!Array.isArray(messageIds)) {
      res.status(400).json({ error: 'messageIds array is required.' });
      return;
    }

    const numericIds = messageIds
      .map((id) => Number(id))
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 100);

    const deleted = await deleteTelegramMessages(numericIds);
    res.json({ deleted });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Delete failed';
    res.status(500).json({ error: message });
  }
});

app.delete('/api/telegram/message/:messageId', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const numericId = Number(req.params.messageId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      res.status(400).json({ error: 'Valid numeric messageId is required.' });
      return;
    }

    const deleted = await deleteTelegramMessages([numericId]);
    res.json({ ok: deleted.length > 0, deleted });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Delete failed';
    res.status(500).json({ error: message });
  }
});

// Clean JSON error middleware for /api/* routes
app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({ error: message });
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Banglabook server listening on http://localhost:${PORT}`);
  });
}

startServer();
