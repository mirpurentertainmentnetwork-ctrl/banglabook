import agoraToken from 'agora-token';
import {
  resolveAgoraCapabilityFlags,
  type AgoraCapabilityFlags,
} from '../utils/agoraLogic';

const { RtcTokenBuilder, RtcRole, ConvoAITokenBuilder } = agoraToken;

export type AgoraPublicConfig = AgoraCapabilityFlags;

function getAgoraEnv() {
  return {
    appId: (process.env.AGORA_APP_ID || '').trim(),
    appCertificate: (process.env.AGORA_APP_CERTIFICATE || '').trim(),
    customerId: (process.env.AGORA_CUSTOMER_ID || '').trim(),
    customerSecret: (process.env.AGORA_CUSTOMER_SECRET || '').trim(),
    geminiKey: (process.env.GEMINI_API_KEY || '').trim(),
  };
}

export function getAgoraPublicConfig(): AgoraPublicConfig {
  return resolveAgoraCapabilityFlags(getAgoraEnv());
}

export function uidStringToAgoraNumericUid(uid: string | number): number {
  if (typeof uid === 'number' && Number.isInteger(uid) && uid > 0) {
    return uid;
  }
  const str = String(uid || 'guest');
  if (/^\d+$/.test(str)) {
    const parsed = Number(str);
    if (parsed > 0 && parsed <= 2_147_483_647) return parsed;
  }
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (Math.abs(hash) % 2_000_000_000) + 1;
}

export function generateAgoraRtcToken(params: {
  channelName: string;
  uid: string | number;
  role: 'publisher' | 'subscriber';
}): {
  token: string | null;
  appId: string;
  channelName: string;
  uid: number;
  expiresInSeconds: number;
} {
  const env = getAgoraEnv();
  const numericUid = uidStringToAgoraNumericUid(params.uid);
  const rtcRole = params.role === 'subscriber' ? RtcRole.SUBSCRIBER : RtcRole.PUBLISHER;
  const expiresInSeconds = 3600;

  if (!env.appId || !env.appCertificate) {
    return {
      token: null,
      appId: env.appId || 'mock_agora_app_id',
      channelName: params.channelName,
      uid: numericUid,
      expiresInSeconds,
    };
  }

  try {
    const token = RtcTokenBuilder.buildTokenWithUid(
      env.appId,
      env.appCertificate,
      params.channelName,
      numericUid,
      rtcRole,
      expiresInSeconds,
      expiresInSeconds
    );

    return {
      token,
      appId: env.appId,
      channelName: params.channelName,
      uid: numericUid,
      expiresInSeconds,
    };
  } catch (err) {
    console.warn('Agora token generation fallback error:', err);
    return {
      token: null,
      appId: env.appId,
      channelName: params.channelName,
      uid: numericUid,
      expiresInSeconds,
    };
  }
}

function getPersonaInstruction(persona: string, language: 'en' | 'bn'): string {
  const langRule =
    language === 'bn'
      ? 'Respond naturally in Bengali (বাংলা) script, concise and conversational for voice.'
      : 'Respond naturally in English, concise and conversational for voice.';

  switch (persona) {
    case 'tutor':
      return `You are Banglabook Tutor, a patient, encouraging study mentor explaining concepts clearly with everyday examples. ${langRule}`;
    case 'storyteller':
      return `You are Banglabook Storyteller, a warm Bengali and world folklore narrator. Tell vivid short stories and cultural tales. ${langRule}`;
    case 'coach':
      return `You are Banglabook Wellness Coach, offering calm, practical mindfulness, productivity, and fitness guidance. ${langRule}`;
    default:
      return `You are Banglabook AI, a friendly, smart social voice companion. Keep answers helpful and under 3 sentences for spoken conversation. ${langRule}`;
  }
}

export async function startAgoraAiAgent(params: {
  channelName: string;
  userUid: string;
  persona: string;
  language: 'en' | 'bn';
}): Promise<{
  started: boolean;
  fallbackMode?: 'browser';
  mode?: 'agora-convo-ai' | 'gemini-voice';
  rtcConfigured?: boolean;
  agentId?: string;
  agentRtcUid?: number;
  reason?: string;
}> {
  const env = getAgoraEnv();
  if (!env.appId || !env.appCertificate || !env.customerId || !env.customerSecret) {
    return {
      started: false,
      fallbackMode: 'browser',
      mode: 'gemini-voice',
      rtcConfigured: Boolean(env.appId),
      reason: '',
    };
  }

  const agentRtcUid = 9990001;
  const userNumericUid = uidStringToAgoraNumericUid(params.userUid);
  const agentToken = ConvoAITokenBuilder.buildToken(
    env.appId,
    env.appCertificate,
    params.channelName,
    String(agentRtcUid),
    3600,
    3600
  );

  const authHeader = Buffer.from(`${env.customerId}:${env.customerSecret}`).toString('base64');
  const systemMessage = getPersonaInstruction(params.persona, params.language);
  const greeting =
    params.language === 'bn'
      ? 'হ্যালো! আমি বাংলাবুক এআই। আজ আপনাকে কীভাবে সাহায্য করতে পারি?'
      : 'Hello! I am Banglabook AI. How can I help you today?';

  try {
    const endpoint = `https://api.agora.io/api/conversational-ai-agent/v2/projects/${encodeURIComponent(env.appId)}/join`;
    const body = {
      name: `bb_${params.channelName.slice(0, 48)}`,
      properties: {
        channel: params.channelName,
        token: agentToken,
        agent_rtc_uid: String(agentRtcUid),
        remote_rtc_uids: [String(userNumericUid)],
        enable_string_uid: false,
        idle_timeout: 120,
        llm: env.geminiKey
          ? {
              url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse&key=${encodeURIComponent(env.geminiKey)}`,
              system_messages: [{ role: 'system', content: systemMessage }],
              greeting_message: greeting,
              max_history: 12,
              style: 'gemini',
            }
          : undefined,
        asr: {
          language: params.language === 'bn' ? 'bn-BD' : 'en-US',
        },
      },
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      agent_id?: string;
      message?: string;
      detail?: string;
    };

    if (!res.ok || !data.agent_id) {
      return {
        started: false,
        fallbackMode: 'browser',
        reason: data.message || data.detail || `Agora Conversational AI returned ${res.status}`,
      };
    }

    return {
      started: true,
      agentId: data.agent_id,
      agentRtcUid,
    };
  } catch (err) {
    return {
      started: false,
      fallbackMode: 'browser',
      reason: err instanceof Error ? err.message : 'Agora Conversational AI unavailable',
    };
  }
}

export async function stopAgoraAiAgent(agentId: string): Promise<{ stopped: boolean }> {
  const env = getAgoraEnv();
  if (!env.appId || !env.customerId || !env.customerSecret || !agentId) {
    return { stopped: false };
  }

  const authHeader = Buffer.from(`${env.customerId}:${env.customerSecret}`).toString('base64');
  try {
    const endpoint = `https://api.agora.io/api/conversational-ai-agent/v2/projects/${encodeURIComponent(env.appId)}/agents/${encodeURIComponent(agentId)}/leave`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });
    return { stopped: res.ok };
  } catch {
    return { stopped: false };
  }
}
