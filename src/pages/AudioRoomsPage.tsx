import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Hand,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Plus,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import {
  createAudioRoom,
  endAudioRoom,
  joinAudioRoom,
  leaveAudioRoom,
  toggleAudioHandRaise,
  toggleAudioMute,
  updateAudioParticipantRole,
} from '../services/firestoreService';
import type { AudioRoomItem, AudioRoomParticipant } from '../types/banglabook';
import { joinAgoraChannel, type AgoraSessionHandles } from '../utils/agoraClient';
import { Avatar } from '../components/Avatar';
import { t } from '../utils/i18n';

export function AudioRoomsPage() {
  const { roomId } = useParams<{ roomId?: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { language } = useApp();

  const [rooms, setRooms] = useState<AudioRoomItem[]>([]);
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [creating, setCreating] = useState(false);

  const [activeRoom, setActiveRoom] = useState<AudioRoomItem | null>(null);
  const [participants, setParticipants] = useState<AudioRoomParticipant[]>([]);
  const [agoraNotice, setAgoraNotice] = useState('');
  const sessionRef = useRef<AgoraSessionHandles | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'audio_rooms'), orderBy('createdAt', 'desc'), limit(40));
    return onSnapshot(q, (snap) => {
      setRooms(
        snap.docs
          .map((d) => d.data() as AudioRoomItem)
          .filter((r) => r.status === 'live')
      );
    });
  }, []);

  useEffect(() => {
    if (!roomId || !profile) {
      setActiveRoom(null);
      return;
    }

    const unsubRoom = onSnapshot(doc(db, 'audio_rooms', roomId), (snap) => {
      setActiveRoom(snap.exists() ? (snap.data() as AudioRoomItem) : null);
    });

    const unsubParts = onSnapshot(collection(db, 'audio_rooms', roomId, 'participants'), (snap) => {
      setParticipants(snap.docs.map((d) => d.data() as AudioRoomParticipant));
    });

    joinAudioRoom(roomId, profile, false).catch(() => undefined);

    return () => {
      unsubRoom();
      unsubParts();
      leaveAudioRoom(roomId, profile.uid).catch(() => undefined);
    };
  }, [roomId, profile?.uid]);

  const myParticipant = participants.find((p) => p.uid === profile?.uid);
  const canSpeak = myParticipant?.role === 'host' || myParticipant?.role === 'speaker';

  useEffect(() => {
    if (!roomId || !activeRoom || activeRoom.status !== 'live' || !profile) return;
    let cancelled = false;
    setAgoraNotice('');

    joinAgoraChannel({
      channelName: activeRoom.channelName,
      uid: profile.uid,
      mode: 'live',
      role: canSpeak ? 'publisher' : 'subscriber',
      withAudio: Boolean(canSpeak),
      withVideo: false,
      onRemoteUsersChange: () => undefined,
    })
      .then((handles) => {
        if (cancelled) {
          handles.cleanup();
          return;
        }
        sessionRef.current = handles;
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '';
          setAgoraNotice(
            msg === 'AGORA_NOT_CONFIGURED'
              ? 'Agora keys not configured in server environment. Room Stage & Raise Hand controls remain active.'
              : msg || 'Microphone permission or Agora error.'
          );
        }
      });

    return () => {
      cancelled = true;
      sessionRef.current?.cleanup();
      sessionRef.current = null;
    };
  }, [roomId, activeRoom?.status, activeRoom?.channelName, canSpeak, profile?.uid]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !title.trim() || creating) return;
    setCreating(true);
    try {
      const created = await createAudioRoom({ host: profile, title, topic });
      setTitle('');
      setTopic('');
      navigate(`/audio-rooms/${created.id}`);
    } finally {
      setCreating(false);
    }
  }

  if (roomId && profile && activeRoom) {
    const isHost = activeRoom.hostId === profile.uid;
    const stageSpeakers = participants.filter((p) => p.role === 'host' || p.role === 'speaker');
    const audience = participants.filter((p) => p.role === 'listener');

    return (
      <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
        <div className="rounded-2xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E4E6EB] dark:border-[#3E4042]">
            <div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                LIVE AUDIO ROOM
              </span>
              <h1 className="text-xl font-bold text-[#050505] dark:text-[#E4E6EB] mt-1">
                {activeRoom.title}
              </h1>
              {activeRoom.topic && (
                <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">{activeRoom.topic}</p>
              )}
            </div>

            <button
              type="button"
              onClick={async () => {
                if (isHost) await endAudioRoom(activeRoom.id);
                else await leaveAudioRoom(activeRoom.id, profile.uid);
                navigate('/audio-rooms');
              }}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <PhoneOff className="w-4 h-4" />
              <span>{isHost ? 'End Room' : 'Leave Quietly'}</span>
            </button>
          </div>

          {agoraNotice && (
            <div className="mt-3 p-2.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs">
              {agoraNotice}
            </div>
          )}

          <div className="mt-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#65676B] dark:text-[#B0B3B8] mb-3">
              Stage Speakers ({stageSpeakers.length})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {stageSpeakers.map((sp) => (
                <div
                  key={sp.uid}
                  className="p-3 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C] flex flex-col items-center text-center"
                >
                  <Avatar name={sp.name} fileId={sp.avatarFileId} size="lg" />
                  <p className="mt-2 font-bold text-xs text-[#050505] dark:text-[#E4E6EB] truncate max-w-full">
                    {sp.name}
                  </p>
                  <span className="text-[11px] text-[#0866FF] font-semibold capitalize">
                    {sp.role} {sp.muted ? '• Muted' : '• Live'}
                  </span>
                  {isHost && sp.uid !== activeRoom.hostId && (
                    <button
                      type="button"
                      onClick={() => updateAudioParticipantRole(activeRoom.id, sp.uid, 'listener')}
                      className="mt-2 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] hover:underline flex items-center gap-1"
                    >
                      <ArrowDownCircle className="w-3 h-3" />
                      <span>Move to Audience</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#65676B] dark:text-[#B0B3B8] mb-3">
              Audience ({audience.length})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {audience.map((ls) => (
                <div
                  key={ls.uid}
                  className="p-2.5 rounded-xl border border-[#E4E6EB] dark:border-[#3E4042] flex flex-col items-center text-center"
                >
                  <Avatar name={ls.name} fileId={ls.avatarFileId} size="sm" />
                  <p className="mt-1.5 text-xs font-semibold truncate max-w-full">
                    {ls.name} {ls.handRaised ? '✋' : ''}
                  </p>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => updateAudioParticipantRole(activeRoom.id, ls.uid, 'speaker')}
                      className="mt-1.5 text-[11px] font-bold text-[#0866FF] flex items-center gap-1"
                    >
                      <ArrowUpCircle className="w-3 h-3" />
                      <span>Invite to Stage</span>
                    </button>
                  )}
                </div>
              ))}
              {audience.length === 0 && (
                <p className="col-span-full text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  No listeners in the audience yet.
                </p>
              )}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-[#E4E6EB] dark:border-[#3E4042] flex items-center justify-center gap-3">
            {canSpeak ? (
              <button
                type="button"
                onClick={async () => {
                  const next = !myParticipant?.muted;
                  await sessionRef.current?.localAudioTrack?.setEnabled(!next);
                  await toggleAudioMute(activeRoom.id, profile.uid, next);
                }}
                className={`px-5 py-2.5 rounded-full text-sm font-bold flex items-center gap-2 ${
                  myParticipant?.muted
                    ? 'bg-red-600 text-white'
                    : 'bg-[#0866FF] text-white'
                }`}
              >
                {myParticipant?.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{myParticipant?.muted ? 'Unmute Mic' : 'Mute Mic'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  toggleAudioHandRaise(activeRoom.id, profile.uid, !myParticipant?.handRaised)
                }
                className={`px-5 py-2.5 rounded-full text-sm font-bold flex items-center gap-2 ${
                  myParticipant?.handRaised
                    ? 'bg-amber-400 text-black'
                    : 'bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB]'
                }`}
              >
                <Hand className="w-4 h-4" />
                <span>{myParticipant?.handRaised ? 'Lower Hand' : 'Raise Hand to Speak'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 space-y-5">
      <div className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-5 shadow-sm">
        <h1 className="text-xl font-bold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2">
          <Headphones className="w-5 h-5 text-[#0866FF]" />
          <span>{t(language, 'audioRooms')}</span>
        </h1>
        <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
          Drop-in live audio conversations with Stage Speakers, Audience Listeners, and Raise Hand moderation.
        </p>

        <form onSubmit={handleCreate} className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Audio room title..."
            required
            className="rounded-lg border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-2 text-sm text-[#050505] dark:text-[#E4E6EB]"
          />
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Topic (e.g. Bangla Music, Cricket, Startups)"
            className="rounded-lg border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-2 text-sm text-[#050505] dark:text-[#E4E6EB]"
          />
          <button
            type="submit"
            disabled={creating || !title.trim()}
            className="rounded-lg bg-[#0866FF] hover:bg-[#0756D6] disabled:opacity-50 text-white font-semibold text-sm px-4 py-2 flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Start Audio Room</span>
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {rooms.map((r) => (
          <div
            key={r.id}
            className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-4 shadow-sm flex flex-col justify-between"
          >
            <div>
              <h3 className="font-bold text-base text-[#050505] dark:text-[#E4E6EB]">{r.title}</h3>
              {r.topic && <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">{r.topic}</p>}
              <p className="text-xs text-[#0866FF] font-semibold mt-2">
                {r.speakerCount} speakers • {r.listenerCount} listening
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/audio-rooms/${r.id}`)}
              className="mt-4 w-full py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white font-semibold text-sm"
            >
              Tune In
            </button>
          </div>
        ))}
        {rooms.length === 0 && (
          <div className="sm:col-span-2 lg:col-span-3 text-center py-12 text-sm text-[#65676B] dark:text-[#B0B3B8]">
            No live audio rooms right now. Start one above!
          </div>
        )}
      </div>
    </div>
  );
}
