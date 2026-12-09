import { GoogleGenAI } from '@google/genai';
import { fetchTelegramBytes } from './telegram.ts';

export type AiPersonaId = 'general' | 'tutor' | 'storyteller' | 'coach';

let cachedAi: GoogleGenAI | null = null;
let cachedApiKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) return null;
  if (!cachedAi || cachedApiKey !== key) {
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = key;
  }
  return cachedAi;
}

function buildSystemInstruction(persona: AiPersonaId, language: 'en' | 'bn', voiceMode?: boolean): string {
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

export async function generateAiChatReply(params: {
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  persona?: AiPersonaId;
  language?: 'en' | 'bn';
  voiceMode?: boolean;
  imageFileId?: string;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<{ reply: string; model: string }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_NOT_CONFIGURED');
  }

  const persona: AiPersonaId =
    params.persona === 'tutor' || params.persona === 'storyteller' || params.persona === 'coach'
      ? params.persona
      : 'general';
  const language: 'en' | 'bn' = params.language === 'bn' ? 'bn' : 'en';
  const systemInstruction = buildSystemInstruction(persona, language, params.voiceMode);

  const historyLines = (params.history || [])
    .slice(-10)
    .map((h) => `${h.role === 'assistant' ? 'Assistant' : 'User'}: ${h.text.slice(0, 1000)}`)
    .join('\n');

  const promptText = historyLines
    ? `Previous conversation:\n${historyLines}\n\nUser: ${params.message.slice(0, 4000)}`
    : params.message.slice(0, 4000);

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (params.imageBase64 && params.imageMimeType) {
    const cleanB64 = params.imageBase64.replace(/^data:[^;]+;base64,/, '');
    parts.push({
      inlineData: {
        mimeType: params.imageMimeType,
        data: cleanB64,
      },
    });
  } else if (params.imageFileId) {
    const telegramMedia = await fetchTelegramBytes(params.imageFileId);
    if (telegramMedia && telegramMedia.mimeType.startsWith('image/')) {
      parts.push({
        inlineData: {
          mimeType: telegramMedia.mimeType,
          data: telegramMedia.buffer.toString('base64'),
        },
      });
    }
  }

  parts.push({ text: promptText || 'Hello!' });

  const model = 'gemini-4-hydrogen';
  const response = await ai.models.generateContent({
    model,
    contents: { parts },
    config: {
      systemInstruction,
    },
  });

  const reply = (response.text || '').trim();
  if (!reply) {
    throw new Error('AI returned an empty response.');
  }

  return { reply, model };
}
