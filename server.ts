import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import {
  deleteTelegramMessages,
  inferMimeType,
  isTelegramConfigured,
  resolveTelegramFileUrl,
  sendPostBackupToTelegram,
  uploadMediaToTelegram,
  verifyFirebaseIdToken,
} from './src/server/telegram.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB Telegram Bot API file cap
    files: 1,
  },
});

const ALLOWED_MEDIA_PREFIXES = ['image/', 'video/', 'audio/'];

function extractBearerToken(req: express.Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice('Bearer '.length).trim();
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    telegramConfigured: isTelegramConfigured(),
  });
});

app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required to upload media.' });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No media file provided.' });
      return;
    }

    const mimeType = file.mimetype || 'application/octet-stream';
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

    const result = await uploadMediaToTelegram({
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType,
      uploaderUid: verifiedUser.uid,
      uploadType,
    });

    res.status(200).json(result);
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
  }
});

app.get('/api/media/:fileId', async (req, res) => {
  try {
    const fileId = req.params.fileId;
    if (!fileId || !/^[a-zA-Z0-9_\-]{5,256}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid fileId.' });
      return;
    }

    const { downloadUrl, filePath } = await resolveTelegramFileUrl(fileId);
    const upstreamHeaders: Record<string, string> = {};
    if (typeof req.headers.range === 'string' && req.headers.range.startsWith('bytes=')) {
      upstreamHeaders.Range = req.headers.range;
    }

    const upstream = await fetch(downloadUrl, { headers: upstreamHeaders });
    if (!upstream.ok && upstream.status !== 206) {
      res.status(upstream.status).json({ error: 'Failed to retrieve media from Telegram.' });
      return;
    }

    const contentType = inferMimeType(
      filePath,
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
      res.status(503).json({ error: 'Telegram media storage is not configured.' });
      return;
    }
    res.status(404).json({ error: message });
  }
});

app.post('/api/posts/backup', async (req, res) => {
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

    res.json({ telegramMessageId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Backup failed';
    res.status(500).json({ error: message });
  }
});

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
      .slice(0, 20);

    const deleted = await deleteTelegramMessages(numericIds);
    res.json({ deleted });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Delete failed';
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
