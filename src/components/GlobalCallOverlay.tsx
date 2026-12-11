import { useEffect, useRef, useState } from 'react';
import type { IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCall } from '../contexts/CallContext';
import { joinAgoraChannel, type AgoraSessionHandles } from '../utils/agoraClient';
import { formatCallDuration } from '../utils/agoraLogic';
import { Avatar } from './Avatar';

export function GlobalCallOverlay() {
  const { profile } = useAuth();
  const { activeCall, callError, clearCallError, acceptCall, declineCall, endCall } = useCall();

  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [speakerOff, setSpeakerOff] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [agoraError, setAgoraError] = useState('');
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);

  const sessionRef = useRef<AgoraSessionHandles | null>(null);
  const localVideoRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeCall || activeCall.status !== 'active') {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => setElapsedSec((p) => p + 1), 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.id, activeCall?.status]);

  useEffect(() => {
    if (!activeCall || activeCall.status !== 'active' || !profile) {
      return;
    }

    let cancelled = false;
    setAgoraError('');
    setMuted(false);
    setCameraOff(activeCall.callType !== 'video');

    joinAgoraChannel({
      channelName: activeCall.channelName,
      uid: profile.uid,
      mode: 'rtc',
      role: 'publisher',
      withAudio: true,
      withVideo: activeCall.callType === 'video',
      onRemoteUsersChange: (users) => {
        if (!cancelled) setRemoteUsers(users);
      },
      onPermissionDenied: (device) => {
        if (!cancelled) {
          setAgoraError(
            device === 'microphone'
              ? 'Microphone permission denied. Allow microphone access in your browser address bar/settings to speak.'
              : 'Camera permission denied. Allow camera access in your browser address bar/settings for video.'
          );
        }
      },
    })
      .then((handles) => {
        if (cancelled) {
          handles.cleanup();
          return;
        }
        sessionRef.current = handles;
        if (handles.permissionDeniedDevices?.includes('microphone')) {
          setMuted(true);
        }
        if (handles.permissionDeniedDevices?.includes('camera')) {
          setCameraOff(true);
        }
        if (handles.localVideoTrack && localVideoRef.current) {
          handles.localVideoTrack.play(localVideoRef.current);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '';
          setAgoraError(
            msg === 'AGORA_NOT_CONFIGURED'
              ? 'Agora App ID is not configured on the server. Add AGORA_APP_ID (and AGORA_APP_CERTIFICATE if enabled) in environment variables.'
              : msg || 'Unable to connect Agora media.'
          );
        }
      });

    return () => {
      cancelled = true;
      sessionRef.current?.cleanup();
      sessionRef.current = null;
      setRemoteUsers([]);
    };
  }, [activeCall?.id, activeCall?.status, activeCall?.callType, activeCall?.channelName, profile?.uid]);

  useEffect(() => {
    const firstRemote = remoteUsers[0];
    if (firstRemote?.videoTrack && remoteVideoRef.current) {
      firstRemote.videoTrack.play(remoteVideoRef.current);
    }
  }, [remoteUsers]);

  if (!activeCall && callError) {
    return (
      <div className="fixed bottom-4 right-4 z-[95] bg-white dark:bg-[#242526] border border-red-500/35 rounded-xl shadow-2xl p-4 max-w-xs">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">{callError}</p>
        <button
          type="button"
          onClick={clearCallError}
          className="mt-2 text-xs font-bold text-[#0866FF]"
        >
          Dismiss
        </button>
      </div>
    );
  }

  if (!activeCall || !profile) return null;

  const isIncoming = activeCall.calleeId === profile.uid;
  const peerName = isIncoming ? activeCall.callerName : activeCall.calleeName;
  const peerAvatar = isIncoming ? activeCall.callerAvatarFileId : activeCall.calleeAvatarFileId;

  async function toggleMute() {
    const next = !muted;
    setMuted(next);
    await sessionRef.current?.localAudioTrack?.setEnabled(!next);
  }

  async function toggleCamera() {
    const next = !cameraOff;
    setCameraOff(next);
    await sessionRef.current?.localVideoTrack?.setEnabled(!next);
  }

  async function toggleSpeaker() {
    const next = !speakerOff;
    setSpeakerOff(next);
    if (sessionRef.current?.client) {
      try {
        const audioTracks = sessionRef.current.client.remoteUsers.map((u) => u.audioTrack).filter(Boolean);
        for (const track of audioTracks) {
          if (next) {
            track?.setVolume(0);
          } else {
            track?.setVolume(100);
          }
        }
      } catch {}
    }
  }

  if (minimized && activeCall.status === 'active') {
    return (
      <div className="fixed bottom-5 right-5 z-[95] w-72 rounded-2xl bg-[#18191A] text-white border border-white/20 shadow-2xl p-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={peerName} fileId={peerAvatar} size="sm" online />
          <div className="min-w-0">
            <p className="text-xs font-bold truncate">{peerName}</p>
            <p className="text-[11px] text-emerald-400 tabular-nums">
              {formatCallDuration(elapsedSec)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMinimized(false)}
            aria-label="Expand call"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => endCall(elapsedSec)}
            aria-label="End call"
            className="p-2 rounded-full bg-red-600 hover:bg-red-700 text-white"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[95] bg-[#0E0F10] text-white flex flex-col justify-between p-4 sm:p-8 select-none overflow-hidden">
      {/* Top Bar */}
      <div className="relative z-20 flex items-center justify-between px-2 sm:px-6 py-3 bg-black/40 backdrop-blur-md rounded-2xl border border-white/10 max-w-4xl mx-auto w-full">
        <div className="flex items-center gap-3">
          <span className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
          <div>
            <p className="text-sm font-extrabold tracking-wide">
              {activeCall.callType === 'video' ? 'Banglabook Video Call' : 'Banglabook Voice Call'}
            </p>
            <p className="text-[11px] text-white/60">End-to-End Encrypted HD</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {activeCall.status === 'active' && (
            <>
              <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold tabular-nums">
                {formatCallDuration(elapsedSec)}
              </span>
              <button
                type="button"
                onClick={() => setMinimized(true)}
                aria-label="Minimize call"
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Call View / Stage */}
      <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
        {activeCall.status === 'active' && activeCall.callType === 'video' ? (
          <>
            <div
              ref={remoteVideoRef}
              className="absolute inset-0 w-full h-full object-cover bg-black"
            />
            {remoteUsers.length === 0 && (
              <div className="relative z-10 flex flex-col items-center text-center p-6 bg-black/50 backdrop-blur-md rounded-3xl border border-white/10">
                <Avatar name={peerName} fileId={peerAvatar} size="xl" />
                <h2 className="mt-4 text-2xl font-black tracking-tight">{peerName}</h2>
                <p className="text-sm text-white/70 mt-1">Connecting video stream...</p>
              </div>
            )}
            <div
              ref={localVideoRef}
              className="absolute top-20 right-4 sm:top-24 sm:right-8 z-30 w-36 h-48 sm:w-56 sm:h-72 rounded-2xl overflow-hidden border-2 border-white/30 bg-black shadow-2xl"
            />
          </>
        ) : (
          <div className="relative z-10 flex flex-col items-center text-center p-8">
            <div className="relative mb-6">
              <div className="absolute inset-0 rounded-full bg-emerald-500/20 animate-ping" />
              <div className="absolute -inset-4 rounded-full bg-emerald-500/10 animate-pulse" />
              <Avatar name={peerName} fileId={peerAvatar} size="xl" online={activeCall.status === 'active'} />
            </div>
            <h2 className="text-3xl font-black tracking-tight">{peerName}</h2>
            <p className="mt-2 text-base text-emerald-400 font-semibold">
              {activeCall.status === 'ringing'
                ? isIncoming
                  ? `Incoming ${activeCall.callType} call...`
                  : 'Ringing...'
                : 'Connected'}
            </p>
          </div>
        )}

        {agoraError && (
          <div className="absolute top-24 z-40 px-4 py-2.5 rounded-xl bg-amber-500/25 border border-amber-400/40 text-amber-200 text-xs text-center max-w-md shadow-lg backdrop-blur-md">
            {agoraError}
          </div>
        )}
      </div>

      {/* Bottom Control Bar */}
      <div className="relative z-20 pb-6 sm:pb-10 pt-4 px-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent flex items-center justify-center gap-4 sm:gap-6 max-w-xl mx-auto w-full">
        {activeCall.status === 'ringing' && isIncoming ? (
          <>
            <button
              type="button"
              onClick={declineCall}
              className="px-8 py-4 rounded-full bg-red-600 hover:bg-red-700 font-extrabold text-base flex items-center gap-2.5 shadow-xl transition-transform active:scale-95"
            >
              <PhoneOff className="w-5 h-5" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              onClick={acceptCall}
              className="px-8 py-4 rounded-full bg-emerald-600 hover:bg-emerald-500 font-extrabold text-base flex items-center gap-2.5 shadow-xl transition-transform active:scale-95 animate-bounce"
            >
              <Phone className="w-5 h-5" />
              <span>Accept</span>
            </button>
          </>
        ) : (
          <>
            {activeCall.status === 'active' && (
              <>
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className={`w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
                    muted ? 'bg-red-600 text-white' : 'bg-white/20 hover:bg-white/30 text-white backdrop-blur-md'
                  }`}
                >
                  {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                </button>

                <button
                  type="button"
                  onClick={toggleSpeaker}
                  aria-label={speakerOff ? 'Turn speaker on' : 'Turn speaker off'}
                  className={`w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
                    speakerOff ? 'bg-red-600 text-white' : 'bg-white/20 hover:bg-white/30 text-white backdrop-blur-md'
                  }`}
                >
                  {speakerOff ? <VolumeX className="w-6 h-6" /> : <Volume2 className="w-6 h-6" />}
                </button>

                {activeCall.callType === 'video' && (
                  <button
                    type="button"
                    onClick={toggleCamera}
                    aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                    className={`w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
                      cameraOff ? 'bg-red-600 text-white' : 'bg-white/20 hover:bg-white/30 text-white backdrop-blur-md'
                    }`}
                  >
                    {cameraOff ? <VideoOff className="w-6 h-6" /> : <Video className="w-6 h-6" />}
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => (activeCall.status === 'ringing' ? declineCall() : endCall(elapsedSec))}
              aria-label="End call"
              className="px-8 py-4 rounded-full bg-red-600 hover:bg-red-700 font-extrabold text-base flex items-center gap-2.5 shadow-2xl transition-transform active:scale-95 text-white"
            >
              <PhoneOff className="w-6 h-6" />
              <span>End Call</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
