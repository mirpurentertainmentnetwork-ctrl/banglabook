import type { ServerResponse } from 'node:http';
import { stopAgoraAiAgent } from '../../src/server/agora';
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

    const body = await readJsonBody<{ agentId?: unknown }>(req);
    const result = await stopAgoraAiAgent(typeof body.agentId === 'string' ? body.agentId : '');
    sendNodeJson(res, 200, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI Talk stop failed';
    sendNodeJson(res, 500, { error: message });
  }
}
