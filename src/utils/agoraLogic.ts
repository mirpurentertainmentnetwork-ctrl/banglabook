import type { CallStatus, LiveCoHostRequest } from '../types/banglabook';

export function mapUidToAgoraNumber(uid: string | number): number {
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

export function buildCallChannelName(callId: string): string {
  const clean = callId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 48);
  return `bb_call_${clean}`;
}

export function canTransitionCallStatus(from: CallStatus, to: CallStatus): boolean {
  if (from === to) return false;
  if (from === 'ended' || from === 'declined' || from === 'missed') {
    return false;
  }
  if (from === 'ringing') {
    return to === 'active' || to === 'ended' || to === 'declined' || to === 'missed';
  }
  if (from === 'active') {
    return to === 'ended';
  }
  return false;
}

export function formatCallDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function pickLoudestSpeakerUid(
  volumes: Array<{ uid: number | string; level: number }>,
  threshold = 8
): string | null {
  let topUid: string | null = null;
  let topLevel = threshold;
  for (const v of volumes) {
    if (v.level > topLevel) {
      topLevel = v.level;
      topUid = String(v.uid);
    }
  }
  return topUid;
}

export function countCoHostRequests(requests: Pick<LiveCoHostRequest, 'status'>[]): {
  pending: number;
  accepted: number;
} {
  let pending = 0;
  let accepted = 0;
  for (const r of requests) {
    if (r.status === 'requested') pending++;
    else if (r.status === 'accepted') accepted++;
  }
  return { pending, accepted };
}

export function buildReplayTitle(streamTitle: string, hostName: string): string {
  const clean = streamTitle.trim();
  if (clean) return `${clean} (Live Replay)`;
  return `${hostName || 'Banglabook'} Live Replay`;
}

export interface AgoraCapabilityFlags {
  appId: string;
  configured: boolean;
  tokenRequired: boolean;
  convoAiConfigured: boolean;
  aiVoiceReady: boolean;
}

export function resolveAgoraCapabilityFlags(env: {
  appId?: string;
  appCertificate?: string;
  customerId?: string;
  customerSecret?: string;
  geminiKey?: string;
}): AgoraCapabilityFlags {
  const appId = (env.appId || '').trim();
  const appCertificate = (env.appCertificate || '').trim();
  const customerId = (env.customerId || '').trim();
  const customerSecret = (env.customerSecret || '').trim();
  const geminiKey = (env.geminiKey || '').trim();

  const configured = Boolean(appId);
  const tokenRequired = Boolean(appId && appCertificate);
  const convoAiConfigured = Boolean(appId && appCertificate && customerId && customerSecret);
  const aiVoiceReady = Boolean(geminiKey || convoAiConfigured);

  return {
    appId,
    configured,
    tokenRequired,
    convoAiConfigured,
    aiVoiceReady,
  };
}

