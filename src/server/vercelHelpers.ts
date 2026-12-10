import type { IncomingMessage, ServerResponse } from 'node:http';
import firebaseConfig from '../../firebase-applet-config.json';

export interface NodeReqLike extends IncomingMessage {
  body?: unknown;
}

export function extractBearerTokenFromHeaders(
  headers: IncomingMessage['headers']
): string {
  const raw = headers.authorization;
  const authHeader = Array.isArray(raw) ? raw[0] : raw;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

export async function verifyFirebaseBearerToken(
  token: string
): Promise<{ uid: string; email?: string } | null> {
  const apiKey =
    (process.env.FIREBASE_API_KEY || '').trim() ||
    (process.env.VITE_FIREBASE_API_KEY || '').trim() ||
    firebaseConfig.apiKey;
  if (!apiKey || !token) return null;

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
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

export async function readJsonBody<T extends Record<string, unknown>>(
  req: NodeReqLike
): Promise<T> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as T;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as T;
    } catch {
      return {} as T;
    }
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return {} as T;
  }
}

export function sendNodeJson(
  res: ServerResponse,
  status: number,
  payload: unknown
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}
