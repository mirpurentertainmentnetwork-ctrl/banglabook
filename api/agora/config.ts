import { resolveAgoraCapabilityFlags } from '../../src/utils/agoraLogic';

export const config = { runtime: 'edge' };

export default async function handler(req: Request) {
  if (req.method !== 'GET') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const flags = resolveAgoraCapabilityFlags({
    appId: process.env.AGORA_APP_ID,
    appCertificate: process.env.AGORA_APP_CERTIFICATE,
    customerId: process.env.AGORA_CUSTOMER_ID,
    customerSecret: process.env.AGORA_CUSTOMER_SECRET,
    geminiKey: process.env.GEMINI_API_KEY,
  });

  return Response.json(flags, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
