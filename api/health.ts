export const config = { runtime: 'edge' };

export default async function handler() {
  const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
  const channelId = process.env.TELEGRAM_CHANNEL_ID || '';
  const geminiConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const agoraConfigured = Boolean((process.env.AGORA_APP_ID || '').trim() && (process.env.AGORA_APP_CERTIFICATE || '').trim());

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
    agoraConfigured,
    convoAiConfigured: false,
    geminiConfigured,
  });
}
