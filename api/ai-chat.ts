import { GoogleGenAI } from '@google/genai';
import type { ServerResponse } from 'node:http';
import {
  extractBearerTokenFromHeaders,
  type NodeReqLike,
  readJsonBody,
  sendNodeJson,
  verifyFirebaseBearerToken,
} from '../src/server/vercelHelpers';

type AiPersonaId = 'general' | 'tutor' | 'storyteller' | 'coach';

function buildSystemInstruction(
  persona: AiPersonaId,
  language: 'en' | 'bn',
  voiceMode?: boolean
): string {
  const langText =
    language === 'bn'
      ? 'Always reply primarily in clear, natural Bengali (বাংলা) unless the user asks for another language.'
      : 'Reply in clear, warm English (or match Bengali if the user writes in Bengali).';
  const lengthRule = voiceMode
    ? 'Keep answers concise (2 to 4 spoken-friendly sentences without markdown symbols).'
    : 'Be helpful, concise, and friendly.';

  switch (persona) {
    case 'tutor':
      return `You are Banglabook Tutor, an encouraging educator who explains concepts step by step with practical examples. ${langText} ${lengthRule}`;
    case 'storyteller':
      return `You are Banglabook Storyteller, a creative narrator inspired by Bengali heritage and modern fiction. ${langText} ${lengthRule}`;
    case 'coach':
      return `You are Banglabook Coach, a practical productivity, fitness, and daily mindset coach. ${langText} ${lengthRule}`;
    default:
      return `You are Banglabook AI, the built-in smart assistant inside Banglabook social network. ${langText} ${lengthRule}`;
  }
}

async function fetchTelegramImageBase64(
  fileId: string
): Promise<{ mimeType: string; data: string } | null> {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken || !fileId) return null;
  try {
    const metaRes = await fetch(
      `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`
    );
    const meta = (await metaRes.json()) as {
      ok?: boolean;
      result?: { file_path?: string };
    };
    if (!metaRes.ok || !meta.ok || !meta.result?.file_path) return null;
    const fileRes = await fetch(
      `https://api.telegram.org/file/bot${botToken}/${meta.result.file_path}`
    );
    if (!fileRes.ok) return null;
    const mimeType = fileRes.headers.get('content-type') || 'image/jpeg';
    if (!mimeType.startsWith('image/')) return null;
    const arr = new Uint8Array(await fileRes.arrayBuffer());
    return { mimeType, data: Buffer.from(arr).toString('base64') };
  } catch {
    return null;
  }
}

export default async function handler(req: NodeReqLike, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendNodeJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const token = extractBearerTokenFromHeaders(req.headers);
    const verifiedUser = await verifyFirebaseBearerToken(token);
    if (!verifiedUser) {
      sendNodeJson(res, 401, { error: 'Authentication required for Banglabook AI.' });
      return;
    }

    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!geminiKey) {
      sendNodeJson(res, 503, {
        error: 'Gemini API is not configured. Add GEMINI_API_KEY in environment variables.',
      });
      return;
    }

    const body = await readJsonBody<{
      message?: unknown;
      history?: unknown;
      persona?: unknown;
      language?: unknown;
      voiceMode?: unknown;
      imageFileId?: unknown;
      imageBase64?: unknown;
      imageMimeType?: unknown;
    }>(req);

    const message = typeof body.message === 'string' ? body.message : '';
    const imageFileId = typeof body.imageFileId === 'string' ? body.imageFileId : undefined;
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : undefined;
    const imageMimeType = typeof body.imageMimeType === 'string' ? body.imageMimeType : undefined;

    if (!message.trim() && !imageFileId && !imageBase64) {
      sendNodeJson(res, 400, { error: 'Message or image is required.' });
      return;
    }

    const persona: AiPersonaId =
      body.persona === 'tutor' || body.persona === 'storyteller' || body.persona === 'coach'
        ? body.persona
        : 'general';
    const language: 'en' | 'bn' = body.language === 'bn' ? 'bn' : 'en';
    const systemInstruction = buildSystemInstruction(persona, language, Boolean(body.voiceMode));

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const historyLines = rawHistory
      .filter(
        (h): h is { role: 'user' | 'assistant'; text: string } =>
          typeof h === 'object' &&
          h !== null &&
          typeof (h as { text?: unknown }).text === 'string'
      )
      .slice(-10)
      .map((h) => `${h.role === 'assistant' ? 'Assistant' : 'User'}: ${h.text.slice(0, 1000)}`)
      .join('\n');

    const promptText = historyLines
      ? `Previous conversation:\n${historyLines}\n\nUser: ${message.slice(0, 4000)}`
      : message.slice(0, 4000);

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (imageBase64 && imageMimeType) {
      const cleanB64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
      parts.push({
        inlineData: {
          mimeType: imageMimeType,
          data: cleanB64,
        },
      });
    } else if (imageFileId) {
      const tgImg = await fetchTelegramImageBase64(imageFileId);
      if (tgImg) {
        parts.push({
          inlineData: {
            mimeType: tgImg.mimeType,
            data: tgImg.data,
          },
        });
      }
    }

    parts.push({ text: promptText || 'Hello!' });

    const ai = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const model = 'gemini-4-hydrogen';
    const response = await ai.models.generateContent({
      model,
      contents: { parts },
      config: { systemInstruction },
    });

    const reply = (response.text || '').trim();
    if (!reply) {
      sendNodeJson(res, 502, { error: 'AI returned an empty response.' });
      return;
    }

    sendNodeJson(res, 200, { reply, model });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI chat failed';
    sendNodeJson(res, 500, { error: message });
  }
}
