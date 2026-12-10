import type { ServerResponse } from 'node:http';
import { startAgoraAiAgent } from '../../src/server/agora';
import {
  extractBearerTokenFromHeaders,
  type NodeReqLike,
  readJsonBody,
  sendNodeJson,
  verifyFirebaseBearerToken,
} from '../../src/server/vercelHelpers';

export default async function handler(req: NodeReqLike, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendNodeJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const token = extractBearerTokenFromHeaders(req.headers);
    const verifiedUser = await verifyFirebaseBearerToken(token);
    if (!verifiedUser) {
      sendNodeJson(res, 401, { error: 'Authentication required.' });
      return;
    }

    const body = await readJsonBody<{
      channelName?: unknown;
      persona?: unknown;
      language?: unknown;
    }>(req);

    const safeChannel =
      typeof body.channelName === 'string' && /^[a-zA-Z0-9_\-]{2,64}$/.test(body.channelName)
        ? body.channelName
        : `ai_${verifiedUser.uid.slice(0, 12)}_${Date.now()}`;

    const result = await startAgoraAiAgent({
      channelName: safeChannel,
      userUid: verifiedUser.uid,
      persona: typeof body.persona === 'string' ? body.persona : 'general',
      language: body.language === 'bn' ? 'bn' : 'en',
    });

    sendNodeJson(res, 200, { channelName: safeChannel, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI Talk start failed';
    sendNodeJson(res, 500, { error: message });
  }
}
