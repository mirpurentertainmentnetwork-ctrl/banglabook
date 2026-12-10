import type { ServerResponse } from 'node:http';
import { generateAgoraRtcToken } from '../../src/server/agora';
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
      sendNodeJson(res, 401, { error: 'Authentication required for RTC token.' });
      return;
    }

    const body = await readJsonBody<{
      channelName?: unknown;
      uid?: unknown;
      role?: unknown;
    }>(req);

    const channelName = typeof body.channelName === 'string' ? body.channelName : '';
    if (!channelName || !/^[a-zA-Z0-9_\-]{2,64}$/.test(channelName)) {
      sendNodeJson(res, 400, { error: 'Valid channelName is required.' });
      return;
    }

    const safeRole = body.role === 'subscriber' ? 'subscriber' : 'publisher';
    const uidInput =
      typeof body.uid === 'string' || typeof body.uid === 'number'
        ? body.uid
        : verifiedUser.uid;

    const result = generateAgoraRtcToken({
      channelName,
      uid: uidInput,
      role: safeRole,
    });

    sendNodeJson(res, 200, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Token generation failed';
    if (message === 'AGORA_NOT_CONFIGURED') {
      sendNodeJson(res, 503, {
        error:
          'Agora RTC is not configured on the server. Add AGORA_APP_ID (and AGORA_APP_CERTIFICATE if enabled) in environment variables.',
      });
      return;
    }
    sendNodeJson(res, 500, { error: message });
  }
}
