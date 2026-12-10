import {
  inferMediaMimeType,
  isPossibleManifestPath,
  parseHttpRange,
  planChunkRanges,
} from '../../src/utils/banglabookLogic';

export const config = { runtime: 'edge' };

interface TelegramChunkEntry {
  fileId: string;
  messageId: number;
  size: number;
}

interface TelegramChunkManifest {
  banglabookManifest: 1;
  totalSize: number;
  mimeType: string;
  originalName: string;
  mediaType: 'image' | 'video' | 'audio';
  chunks: TelegramChunkEntry[];
}

const FILE_PATH_TTL_MS = 30 * 60 * 1000;
const filePathCache = new Map<string, { filePath: string; fileSize?: number; expiresAt: number }>();
const manifestCache = new Map<string, { manifest: TelegramChunkManifest; cachedAt: number }>();
const nonManifestIds = new Set<string>();

function jsonError(error: string, status: number): Response {
  return Response.json(
    { error },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

async function resolveTelegramFile(
  botToken: string,
  fileId: string,
  forceRefresh = false
): Promise<{ downloadUrl: string; filePath: string; fileSize?: number }> {
  const now = Date.now();
  if (!forceRefresh) {
    const cached = filePathCache.get(fileId);
    if (cached && cached.expiresAt > now) {
      return {
        downloadUrl: `https://api.telegram.org/file/bot${botToken}/${cached.filePath}`,
        filePath: cached.filePath,
        fileSize: cached.fileSize,
      };
    }
  }

  const res = await fetch(
    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  const payload = (await res.json()) as {
    ok?: boolean;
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

  if (filePathCache.size > 400) {
    const first = filePathCache.keys().next().value;
    if (first) filePathCache.delete(first);
  }
  filePathCache.set(fileId, {
    filePath,
    fileSize: payload.result.file_size,
    expiresAt: now + FILE_PATH_TTL_MS,
  });

  return {
    downloadUrl: `https://api.telegram.org/file/bot${botToken}/${filePath}`,
    filePath,
    fileSize: payload.result.file_size,
  };
}

async function maybeGetChunkManifest(
  botToken: string,
  fileId: string,
  filePath: string,
  fileSize?: number
): Promise<TelegramChunkManifest | null> {
  if (nonManifestIds.has(fileId) || !isPossibleManifestPath(filePath)) {
    return null;
  }
  if (typeof fileSize === 'number' && fileSize > 512 * 1024) {
    nonManifestIds.add(fileId);
    return null;
  }

  const cached = manifestCache.get(fileId);
  if (cached && Date.now() - cached.cachedAt < FILE_PATH_TTL_MS) {
    return cached.manifest;
  }

  let resolved = await resolveTelegramFile(botToken, fileId);
  let res = await fetch(resolved.downloadUrl);
  if (res.status === 400 || res.status === 404 || res.status === 410) {
    resolved = await resolveTelegramFile(botToken, fileId, true);
    res = await fetch(resolved.downloadUrl);
  }
  if (!res.ok) return null;

  try {
    const parsed = (await res.json()) as Partial<TelegramChunkManifest>;
    if (
      parsed &&
      parsed.banglabookManifest === 1 &&
      Array.isArray(parsed.chunks) &&
      typeof parsed.totalSize === 'number' &&
      parsed.totalSize > 0
    ) {
      const valid = parsed as TelegramChunkManifest;
      if (manifestCache.size > 200) {
        const first = manifestCache.keys().next().value;
        if (first) manifestCache.delete(first);
      }
      manifestCache.set(fileId, { manifest: valid, cachedAt: Date.now() });
      return valid;
    }
  } catch {
    // Not a Banglabook JSON manifest
  }

  nonManifestIds.add(fileId);
  return null;
}

async function fetchTelegramRange(
  botToken: string,
  fileId: string,
  rangeHeader?: string
): Promise<{ upstream: Response; filePath: string }> {
  const headers: Record<string, string> = {};
  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    headers.Range = rangeHeader;
  }

  let resolved = await resolveTelegramFile(botToken, fileId);
  let upstream = await fetch(resolved.downloadUrl, { headers });
  if (upstream.status === 400 || upstream.status === 404 || upstream.status === 410) {
    resolved = await resolveTelegramFile(botToken, fileId, true);
    upstream = await fetch(resolved.downloadUrl, { headers });
  }
  return { upstream, filePath: resolved.filePath };
}

export default async function handler(req: Request) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonError('Method not allowed', 405);
  }

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    return jsonError('TELEGRAM_NOT_CONFIGURED', 503);
  }

  const url = new URL(req.url);
  const queryFileId = (url.searchParams.get('fileId') || '').trim();
  const pathParts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
  const pathLast = pathParts.length >= 3 && pathParts[0] === 'api' && pathParts[1] === 'media'
    ? decodeURIComponent(pathParts.slice(2).join('/'))
    : '';
  const fileId = queryFileId || pathLast;

  if (
    !fileId ||
    fileId === '[fileId]' ||
    fileId === '%5BfileId%5D' ||
    !/^[a-zA-Z0-9_\-]{5,256}$/.test(fileId)
  ) {
    return jsonError('Invalid fileId.', 400);
  }

  try {
    const resolved = await resolveTelegramFile(botToken, fileId);
    const manifest = await maybeGetChunkManifest(
      botToken,
      fileId,
      resolved.filePath,
      resolved.fileSize
    );

    if (manifest && manifest.chunks.length > 0 && manifest.totalSize > 0) {
      const rangeHeader = req.headers.get('range') || undefined;
      const parsedRange = parseHttpRange(rangeHeader, manifest.totalSize);
      const start = parsedRange ? parsedRange.start : 0;
      const end = parsedRange ? parsedRange.end : manifest.totalSize - 1;
      const contentLength = end - start + 1;

      const outHeaders = new Headers();
      outHeaders.set(
        'Content-Type',
        manifest.mimeType || inferMediaMimeType(manifest.originalName)
      );
      outHeaders.set('Cache-Control', 'public, max-age=86400');
      outHeaders.set('Accept-Ranges', 'bytes');
      outHeaders.set('Content-Length', String(contentLength));
      if (parsedRange) {
        outHeaders.set('Content-Range', `bytes ${start}-${end}/${manifest.totalSize}`);
      }

      const status = parsedRange ? 206 : 200;
      if (req.method === 'HEAD') {
        return new Response(null, { status, headers: outHeaders });
      }

      const slices = planChunkRanges(manifest.chunks, start, end);
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            for (const slice of slices) {
              const { upstream } = await fetchTelegramRange(
                botToken,
                slice.fileId,
                `bytes=${slice.localStart}-${slice.localEnd}`
              );
              if (!upstream.ok && upstream.status !== 206) {
                controller.error(new Error(`Upstream chunk failed (${upstream.status})`));
                return;
              }
              if (upstream.body) {
                const reader = upstream.body.getReader();
                while (true) {
                  const { value, done } = await reader.read();
                  if (done) break;
                  if (value && value.byteLength > 0) {
                    controller.enqueue(value);
                  }
                }
              }
            }
            controller.close();
          } catch (err) {
            controller.error(err);
          }
        },
      });

      return new Response(stream, { status, headers: outHeaders });
    }

    const { upstream, filePath } = await fetchTelegramRange(
      botToken,
      fileId,
      req.headers.get('range') || undefined
    );

    if (!upstream.ok && upstream.status !== 206) {
      return jsonError(
        'Failed to retrieve media from Telegram.',
        upstream.status === 404 ? 404 : 502
      );
    }

    const outHeaders = new Headers();
    outHeaders.set(
      'Content-Type',
      inferMediaMimeType(
        filePath,
        upstream.headers.get('content-type') || 'application/octet-stream'
      )
    );
    outHeaders.set('Cache-Control', 'public, max-age=86400');
    outHeaders.set('Accept-Ranges', 'bytes');
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) outHeaders.set('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) outHeaders.set('Content-Range', contentRange);

    if (req.method === 'HEAD') {
      return new Response(null, { status: upstream.status, headers: outHeaders });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Media proxy error';
    return jsonError(message, 404);
  }
}
