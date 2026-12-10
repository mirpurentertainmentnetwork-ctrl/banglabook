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
    })
      .then((handles) => {
        if (cancelled) {
          handles.cleanup();
          return;
        }
        sessionRef.current = handles;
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
      <div className="fixed bottom-4 right-4 z-[95] bg-white dark:bg-[#242526] border border-red-500/30 rounded-xl shadow-2xl p-4 max-w-xs">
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

  if (minimized && activeCall.status === 'active') {
    return (
      <div className="fixed bottom-5 right-5 z-[95] w-64 rounded-2xl bg-[#18191A] text-white border border-white/15 shadow-2xl p-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={peerName} fileId={peerAvatar} size="sm" online />
          <div className="min-w-0">
            <p className="text-xs font-bold truncate">{peerName}</p>
            <p className="text-[11px] text-emerald-400 tabular-nums">
              {formatCallDuration(elapsedSec)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMinimized(false)}
            aria-label="Expand call"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => endCall(elapsedSec)}
            aria-label="End call"
            className="p-2 rounded-full bg-red-600 hover:bg-red-700"
          >
            <PhoneOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="relative w-full max-w-2xl rounded-2xl bg-[#18191A] text-white border border-white/15 shadow-2xl overflow-hidden flex flex-col min-h-[420px]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#31A24C] animate-pulse" />
            <span className="text-sm font-bold">
              {activeCall.callType === 'video' ? 'Banglabook Video Call' : 'Banglabook Audio Call'}
            </span>
          </div>
          {activeCall.status === 'active' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold tabular-nums text-emerald-400">
                {formatCallDuration(elapsedSec)}
              </span>
              <button
                type="button"
                onClick={() => setMinimized(true)}
                aria-label="Minimize call"
                className="p-1.5 rounded-full hover:bg-white/10"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="relative flex-1 flex flex-col items-center justify-center p-6 bg-gradient-to-b from-[#242526] to-[#18191A]">
          {activeCall.status === 'active' && activeCall.callType === 'video' && (
            <>
              <div
                ref={remoteVideoRef}
                className="absolute inset-0 w-full h-full object-cover bg-black"
              />
              {remoteUsers.length === 0 && (
                <div className="relative z-10 flex flex-col items-center text-center">
                  <Avatar name={peerName} fileId={peerAvatar} size="xl" />
                  <p className="mt-3 text-lg font-bold">{peerName}</p>
                  <p className="text-xs text-[#B0B3B8] mt-1">Waiting for peer video stream...</p>
                </div>
              )}
              <div
                ref={localVideoRef}
                className="absolute bottom-4 right-4 z-20 w-36 h-24 rounded-xl overflow-hidden border-2 border-white/30 bg-black shadow-lg"
              />
            </>
          )}

          {(activeCall.status === 'ringing' || activeCall.callType === 'audio') && (
            <div className="flex flex-col items-center text-center z-10">
              <Avatar name={peerName} fileId={peerAvatar} size="xl" online={activeCall.status === 'active'} />
              <h3 className="mt-4 text-xl font-bold">{peerName}</h3>
              <p className="mt-1 text-sm text-[#B0B3B8]">
                {activeCall.status === 'ringing'
                  ? isIncoming
                    ? `Incoming ${activeCall.callType} call...`
                    : 'Ringing...'
                  : 'Connected'}
              </p>
            </div>
          )}

          {agoraError && (
            <div className="mt-4 z-20 px-4 py-2 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs text-center max-w-md">
              {agoraError}
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-[#242526] border-t border-white/10 flex items-center justify-center gap-4">
          {activeCall.status === 'ringing' && isIncoming ? (
            <>
              <button
                type="button"
                onClick={declineCall}
                className="px-5 py-3 rounded-full bg-red-600 hover:bg-red-700 font-semibold text-sm flex items-center gap-2"
              >
                <PhoneOff className="w-4 h-4" />
                <span>Decline</span>
              </button>
              <button
                type="button"
                onClick={acceptCall}
                className="px-5 py-3 rounded-full bg-[#31A24C] hover:bg-emerald-600 font-semibold text-sm flex items-center gap-2"
              >
                <Phone className="w-4 h-4" />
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
                    className={`w-12 h-12 rounded-full flex items-center justify-center ${
                      muted ? 'bg-red-600' : 'bg-[#3A3B3C] hover:bg-[#4E4F50]'
                    }`}
                  >
                    {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  </button>
                  {activeCall.callType === 'video' && (
                    <button
                      type="button"
                      onClick={toggleCamera}
                      aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                      className={`w-12 h-12 rounded-full flex items-center justify-center ${
                        cameraOff ? 'bg-red-600' : 'bg-[#3A3B3C] hover:bg-[#4E4F50]'
                      }`}
                    >
                      {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  activeCall.status === 'ringing' ? declineCall() : endCall(elapsedSec)
                }
                aria-label="Hang up"
                className="px-6 py-3 rounded-full bg-red-600 hover:bg-red-700 font-semibold text-sm flex items-center gap-2"
              >
                <PhoneOff className="w-5 h-5" />
                <span>End</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
