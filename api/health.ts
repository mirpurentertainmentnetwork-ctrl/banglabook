import { resolveAgoraCapabilityFlags } from '../src/utils/agoraLogic';

export const config = { runtime: 'edge' };

export default async function handler() {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const channelId = (process.env.TELEGRAM_CHANNEL_ID || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const agora = resolveAgoraCapabilityFlags({
    appId: process.env.AGORA_APP_ID,
    appCertificate: process.env.AGORA_APP_CERTIFICATE,
    customerId: process.env.AGORA_CUSTOMER_ID,
    customerSecret: process.env.AGORA_CUSTOMER_SECRET,
    geminiKey,
  });

  let telegramConnected = false;
  let botUsername = null;

  if (botToken) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
      if (res.ok) {
        const data = (await res.json()) as { ok: boolean; result?: { username?: string } };
        if (data.ok && data.result?.username) {
          telegramConnected = true;
          botUsername = data.result.username;
        }
      }
    } catch {
      telegramConnected = false;
    }
  }

  return Response.json({
    ok: true,
    telegramConfigured: Boolean(botToken && channelId),
    telegramConnected,
    botUsername,
    agoraConfigured: agora.configured,
    agoraCertificateConfigured: agora.tokenRequired,
    convoAiConfigured: agora.convoAiConfigured,
    geminiConfigured: Boolean(geminiKey),
  });
}
