import dns from 'node:dns/promises';
import net from 'node:net';

export interface LinkPreviewMetadata {
  url: string;
  title: string;
  description: string;
  image?: string;
  siteName?: string;
}

const previewCache = new Map<string, { data: LinkPreviewMetadata; expiresAt: number }>();
const CACHE_TTL_MS = 15 * 60 * 1000;

function isPrivateOrDisallowedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) {
      const mappedV4 = lower.slice('::ffff:'.length);
      return isPrivateOrDisallowedIp(mappedV4);
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Private or local URLs are not allowed.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrDisallowedIp(host)) {
      throw new Error('Private IP addresses are not allowed.');
    }
    return parsed;
  }

  const lookups = await dns.lookup(host, { all: true });
  if (!lookups || lookups.length === 0) {
    throw new Error('Could not resolve host.');
  }
  for (const addr of lookups) {
    if (isPrivateOrDisallowedIp(addr.address)) {
      throw new Error('Target host resolves to a restricted IP range.');
    }
  }
  return parsed;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function extractMetaContent(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, 'i'),
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match?.[1]) return decodeHtmlEntities(match[1]);
  }
  return '';
}

function extractHtmlTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match?.[1] ? decodeHtmlEntities(match[1].replace(/\s+/g, ' ')) : '';
}

export async function fetchLinkPreviewMetadata(rawUrl: string): Promise<LinkPreviewMetadata> {
  const cached = previewCache.get(rawUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  let currentUrl = await assertSafePublicUrl(rawUrl);
  let res: Response | null = null;

  for (let redirects = 0; redirects < 4; redirects++) {
    res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'BanglabookLinkPreview/1.0 (+https://banglabook.app)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(5000),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertSafePublicUrl(nextUrl);
      continue;
    }
    break;
  }

  if (!res || !res.ok) {
    throw new Error(`Preview unavailable (${res?.status || 'network error'})`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
    const fallback: LinkPreviewMetadata = {
      url: currentUrl.toString(),
      title: currentUrl.hostname,
      description: currentUrl.pathname !== '/' ? currentUrl.pathname : currentUrl.toString(),
      siteName: currentUrl.hostname,
    };
    return fallback;
  }

  const reader = res.body?.getReader();
  let html = '';
  if (reader) {
    const decoder = new TextDecoder('utf-8', { fatal: false });
    let totalBytes = 0;
    const MAX_BYTES = 512 * 1024;
    while (totalBytes < MAX_BYTES) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      totalBytes += value.byteLength;
      html += decoder.decode(value, { stream: true });
      if (html.toLowerCase().includes('</head>')) break;
    }
    try {
      await reader.cancel();
    } catch {
      // ignore stream cancel errors
    }
  } else {
    html = (await res.text()).slice(0, 512 * 1024);
  }

  const title =
    extractMetaContent(html, 'og:title') ||
    extractMetaContent(html, 'twitter:title') ||
    extractHtmlTitle(html) ||
    currentUrl.hostname;
  const description =
    extractMetaContent(html, 'og:description') ||
    extractMetaContent(html, 'description') ||
    extractMetaContent(html, 'twitter:description') ||
    '';
  let image =
    extractMetaContent(html, 'og:image') ||
    extractMetaContent(html, 'twitter:image') ||
    '';
  if (image) {
    try {
      const resolvedImg = new URL(image, currentUrl);
      if (resolvedImg.protocol === 'http:' || resolvedImg.protocol === 'https:') {
        image = resolvedImg.toString();
      } else {
        image = '';
      }
    } catch {
      image = '';
    }
  }
  const siteName = extractMetaContent(html, 'og:site_name') || currentUrl.hostname;

  const metadata: LinkPreviewMetadata = {
    url: currentUrl.toString(),
    title: title.slice(0, 200),
    description: description.slice(0, 400),
    image: image || undefined,
    siteName: siteName.slice(0, 80),
  };

  if (previewCache.size > 300) {
    const firstKey = previewCache.keys().next().value;
    if (firstKey) previewCache.delete(firstKey);
  }
  previewCache.set(rawUrl, { data: metadata, expiresAt: Date.now() + CACHE_TTL_MS });

  return metadata;
}
