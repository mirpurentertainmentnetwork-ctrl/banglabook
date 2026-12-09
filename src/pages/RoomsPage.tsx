import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import type { IAgoraRTCRemoteUser, ILocalVideoTrack } from 'agora-rtc-sdk-ng';
import {
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Plus,
  Send,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import {
  createRoom,
  endRoom,
  joinRoom,
  leaveRoom,
  sendRoomMessage,
  updateRoomParticipantState,
} from '../services/firestoreService';
import type { RoomItem, RoomMessage, RoomParticipant } from '../types/banglabook';
import { createScreenShareTrack, joinAgoraChannel, type AgoraSessionHandles } from '../utils/agoraClient';
import { pickLoudestSpeakerUid } from '../utils/agoraLogic';
import { timestampToMs } from '../utils/banglabookLogic';
import { Avatar } from '../components/Avatar';
import { t } from '../utils/i18n';

function RemoteTileVideo({ user }: { user?: IAgoraRTCRemoteUser }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (user?.videoTrack && ref.current) {
      user.videoTrack.play(ref.current);
    }
  }, [user, user?.videoTrack]);
  return <div ref={ref} className="absolute inset-0 w-full h-full object-cover" />;
}

export function RoomsPage() {
  const { roomId } = useParams<{ roomId?: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { language } = useApp();

  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [roomType, setRoomType] = useState<'video' | 'audio'>('video');
  const [creating, setCreating] = useState(false);

  const [activeRoom, setActiveRoom] = useState<RoomItem | null>(null);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [drawerTab, setDrawerTab] = useState<'chat' | 'people'>('chat');

  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [loudestUid, setLoudestUid] = useState<string | null>(null);
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);
  const [agoraNotice, setAgoraNotice] = useState('');

  const sessionRef = useRef<AgoraSessionHandles | null>(null);
  const screenTrackRef = useRef<ILocalVideoTrack | null>(null);
  const localVideoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'rooms'), orderBy('createdAt', 'desc'), limit(40));
    return onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => d.data() as RoomItem)
        .filter((r) => r.status === 'active');
      setRooms(list);
    });
  }, []);

  useEffect(() => {
    if (!roomId || !profile) {
      setActiveRoom(null);
      return;
    }
    let cancelled = false;
    setAgoraNotice('');

    const unsubRoom = onSnapshot(doc(db, 'rooms', roomId), (snap) => {
      if (snap.exists()) {
        setActiveRoom(snap.data() as RoomItem);
      } else {
        setActiveRoom(null);
      }
    });

    const unsubParts = onSnapshot(collection(db, 'rooms', roomId, 'participants'), (snap) => {
      setParticipants(snap.docs.map((d) => d.data() as RoomParticipant));
    });

    const unsubMsgs = onSnapshot(
      query(collection(db, 'rooms', roomId, 'messages'), orderBy('createdAt', 'asc'), limit(100)),
      (snap) => {
        setMessages(snap.docs.map((d) => d.data() as RoomMessage));
      }
    );

    joinRoom(roomId, profile, true).catch(() => undefined);

    const channelName = `bb_room_${roomId.slice(0, 28)}`;
    joinAgoraChannel({
      channelName,
      uid: profile.uid,
      mode: 'rtc',
      role: 'publisher',
      withAudio: true,
      withVideo: true,
      onRemoteUsersChange: (users) => {
        if (!cancelled) setRemoteUsers(users);
      },
      onActiveSpeaker: (vols) => {
        if (!cancelled) setLoudestUid(pickLoudestSpeakerUid(vols));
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
          setAgoraNotice(
            msg === 'AGORA_NOT_CONFIGURED'
              ? 'Agora App ID/Certificate is not set yet. Room signaling & chat work live; configure AGORA_APP_ID and AGORA_APP_CERTIFICATE for AV streams.'
              : msg || 'Media device unavailable or permission denied.'
          );
        }
      });

    return () => {
      cancelled = true;
      unsubRoom();
      unsubParts();
      unsubMsgs();
      screenTrackRef.current?.stop();
      screenTrackRef.current?.close();
      screenTrackRef.current = null;
      sessionRef.current?.cleanup();
      sessionRef.current = null;
      leaveRoom(roomId, profile.uid).catch(() => undefined);
      setRemoteUsers([]);
    };
  }, [roomId, profile?.uid]);

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !title.trim() || creating) return;
    setCreating(true);
    try {
      const created = await createRoom({
        host: profile,
        title,
        topic,
        roomType,
      });
      setTitle('');
      setTopic('');
      navigate(`/rooms/${created.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function toggleMute() {
    if (!roomId || !profile) return;
    const next = !muted;
    setMuted(next);
    await sessionRef.current?.localAudioTrack?.setEnabled(!next);
    await updateRoomParticipantState(roomId, profile.uid, { muted: next });
  }

  async function toggleCamera() {
    if (!roomId || !profile) return;
    const next = !cameraOn;
    setCameraOn(next);
    await sessionRef.current?.localVideoTrack?.setEnabled(next);
    await updateRoomParticipantState(roomId, profile.uid, { cameraOn: next });
  }

  async function toggleHand() {
    if (!roomId || !profile) return;
    const next = !handRaised;
    setHandRaised(next);
    await updateRoomParticipantState(roomId, profile.uid, { handRaised: next });
  }

  async function toggleScreenShare() {
    const handles = sessionRef.current;
    if (!handles) return;
    if (sharingScreen && screenTrackRef.current) {
      await handles.client.unpublish(screenTrackRef.current);
      screenTrackRef.current.stop();
      screenTrackRef.current.close();
      screenTrackRef.current = null;
      if (handles.localVideoTrack) {
        await handles.client.publish(handles.localVideoTrack);
        if (localVideoRef.current) handles.localVideoTrack.play(localVideoRef.current);
      }
      setSharingScreen(false);
      return;
    }

    try {
      const scr = await createScreenShareTrack();
      if (handles.localVideoTrack) {
        await handles.client.unpublish(handles.localVideoTrack);
      }
      await handles.client.publish(scr);
      screenTrackRef.current = scr;
      if (localVideoRef.current) scr.play(localVideoRef.current);
      setSharingScreen(true);
    } catch {
      setAgoraNotice('Screen share cancelled or unavailable.');
    }
  }

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!roomId || !profile || !chatText.trim()) return;
    const txt = chatText;
    setChatText('');
    await sendRoomMessage(roomId, profile, txt);
  }

  async function handleLeaveOrEnd() {
    if (!roomId || !profile) return;
    if (activeRoom?.hostId === profile.uid) {
      await endRoom(roomId);
    } else {
      await leaveRoom(roomId, profile.uid);
    }
    navigate('/rooms');
  }

  if (roomId && profile) {
    const tiles = participants.slice(0, 16);
    const gridCols =
      tiles.length <= 1
        ? 'grid-cols-1'
        : tiles.length <= 4
          ? 'grid-cols-1 sm:grid-cols-2'
          : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';

    return (
      <div className="max-w-7xl mx-auto px-3 py-4">
        <div className="rounded-2xl bg-[#18191A] text-white border border-white/10 overflow-hidden shadow-xl">
          <div className="px-4 py-3 bg-[#242526] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-bold text-base flex items-center gap-2">
                <Video className="w-4 h-4 text-[#0866FF]" />
                <span>{activeRoom?.title || 'Banglabook Room'}</span>
              </h1>
              {activeRoom?.topic && (
                <p className="text-xs text-[#B0B3B8]">{activeRoom.topic}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-full bg-white/10 text-xs font-semibold">
                {participants.length} in room
              </span>
              <button
                type="button"
                onClick={handleLeaveOrEnd}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-bold flex items-center gap-1.5"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>{activeRoom?.hostId === profile.uid ? 'End Room' : 'Leave'}</span>
              </button>
            </div>
          </div>

          {agoraNotice && (
            <div className="px-4 py-2 bg-amber-500/20 border-b border-amber-400/30 text-amber-200 text-xs">
              {agoraNotice}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-4">
            <div className="lg:col-span-3 p-4 min-h-[460px] flex flex-col justify-between">
              <div className={`grid ${gridCols} gap-3 flex-1`}>
                {tiles.map((part) => {
                  const isSelf = part.uid === profile.uid;
                  const remoteMatch = remoteUsers.find(
                    (ru) => String(ru.uid) === String(part.agoraUid)
                  );
                  const isSpeaking =
                    loudestUid &&
                    (loudestUid === String(part.agoraUid) || (isSelf && loudestUid === '0'));

                  return (
                    <div
                      key={part.uid}
                      className={`relative rounded-xl bg-[#242526] overflow-hidden min-h-[190px] flex items-center justify-center border-2 transition-colors ${
                        isSpeaking ? 'border-[#0866FF] shadow-lg shadow-[#0866FF]/30' : 'border-white/10'
                      }`}
                    >
                      {isSelf ? (
                        <div
                          ref={localVideoRef}
                          className={`absolute inset-0 w-full h-full ${cameraOn ? '' : 'hidden'}`}
                        />
                      ) : (
                        remoteMatch?.hasVideo && <RemoteTileVideo user={remoteMatch} />
                      )}

                      {(!part.cameraOn || (!isSelf && !remoteMatch?.hasVideo)) && (
                        <Avatar name={part.name} fileId={part.avatarFileId} size="lg" />
                      )}

                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-sm text-xs">
                        <span className="font-semibold truncate">
                          {part.name} {isSelf ? '(You)' : ''}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {part.handRaised && <span title="Hand raised">✋</span>}
                          {part.muted ? (
                            <MicOff className="w-3.5 h-3.5 text-red-400" />
                          ) : (
                            <Mic className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={toggleMute}
                  className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 ${
                    muted ? 'bg-red-600' : 'bg-[#3A3B3C] hover:bg-[#4E4F50]'
                  }`}
                >
                  {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{muted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleCamera}
                  className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 ${
                    !cameraOn ? 'bg-red-600' : 'bg-[#3A3B3C] hover:bg-[#4E4F50]'
                  }`}
                >
                  {cameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  <span>{cameraOn ? 'Camera Off' : 'Camera On'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleScreenShare}
                  className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 ${
                    sharingScreen ? 'bg-[#0866FF]' : 'bg-[#3A3B3C] hover:bg-[#4E4F50]'
                  }`}
                >
                  <MonitorUp className="w-4 h-4" />
                  <span>{sharingScreen ? 'Stop Share' : 'Share Screen'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleHand}
                  className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 ${
                    handRaised ? 'bg-amber-500 text-black' : 'bg-[#3A3B3C] hover:bg-[#4E4F50]'
                  }`}
                >
                  <Hand className="w-4 h-4" />
                  <span>{handRaised ? 'Lower Hand' : 'Raise Hand'}</span>
                </button>
              </div>
            </div>

            <div className="border-t lg:border-t-0 lg:border-l border-white/10 bg-[#242526] flex flex-col h-[480px]">
              <div className="flex border-b border-white/10">
                <button
                  type="button"
                  onClick={() => setDrawerTab('chat')}
                  className={`flex-1 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 ${
                    drawerTab === 'chat' ? 'text-[#0866FF] border-b-2 border-[#0866FF]' : 'text-[#B0B3B8]'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Room Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('people')}
                  className={`flex-1 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 ${
                    drawerTab === 'people' ? 'text-[#0866FF] border-b-2 border-[#0866FF]' : 'text-[#B0B3B8]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>People ({participants.length})</span>
                </button>
              </div>

              {drawerTab === 'chat' ? (
                <>
                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {messages.map((m) => (
                      <div key={m.id} className="text-xs bg-white/5 rounded-lg p-2">
                        <span className="font-bold text-[#0866FF]">{m.senderName}: </span>
                        <span className="text-[#E4E6EB] break-words">{m.text}</span>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={handleSendChat} className="p-2.5 border-t border-white/10 flex gap-2">
                    <input
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder="Message room..."
                      className="flex-1 rounded-full bg-[#3A3B3C] px-3 py-1.5 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Send message"
                      className="p-2 rounded-full bg-[#0866FF] hover:bg-[#0756D6]"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </>
              ) : (
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {participants.map((p) => (
                    <div key={p.uid} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar name={p.name} fileId={p.avatarFileId} size="xs" />
                        <span className="text-xs font-semibold truncate">{p.name}</span>
                      </div>
                      <span className="text-xs">{p.handRaised ? '✋' : p.muted ? '🔇' : '🎙️'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 space-y-5">
      <div className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-5 shadow-sm">
        <h1 className="text-xl font-bold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2">
          <Video className="w-5 h-5 text-[#0866FF]" />
          <span>{t(language, 'rooms')}</span>
        </h1>
        <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
          Start an instant group video or audio hangout with screen sharing and live chat.
        </p>

        <form onSubmit={handleCreateRoom} className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Room title (e.g. Dhaka Dev Adda)"
            required
            className="sm:col-span-2 rounded-lg border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-2 text-sm text-[#050505] dark:text-[#E4E6EB]"
          />
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Topic (optional)"
            className="rounded-lg border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-2 text-sm text-[#050505] dark:text-[#E4E6EB]"
          />
          <div className="flex gap-2">
            <select
              value={roomType}
              onChange={(e) => setRoomType(e.target.value as 'video' | 'audio')}
              className="rounded-lg border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F0F2F5] dark:bg-[#3A3B3C] px-2.5 py-2 text-sm text-[#050505] dark:text-[#E4E6EB]"
            >
              <option value="video">Video</option>
              <option value="audio">Audio</option>
            </select>
            <button
              type="submit"
              disabled={creating || !title.trim()}
              className="flex-1 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] disabled:opacity-50 text-white font-semibold text-sm px-3 py-2 flex items-center justify-center gap-1"
            >
              <Plus className="w-4 h-4" />
              <span>Create</span>
            </button>
          </div>
        </form>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {rooms.map((room) => (
          <div
            key={room.id}
            className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-4 shadow-sm flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#E7F3FF] text-[#0866FF]">
                  {room.roomType === 'video' ? 'Video Room' : 'Audio Room'}
                </span>
                <span className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  {room.participantCount} active
                </span>
              </div>
              <h3 className="font-bold text-base text-[#050505] dark:text-[#E4E6EB]">
                {room.title}
              </h3>
              {room.topic && (
                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">{room.topic}</p>
              )}
              <div className="mt-3 flex items-center gap-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                <Avatar name={room.hostName} fileId={room.hostAvatarFileId} size="xs" />
                <span>Hosted by {room.hostName}</span>
                <span>• {new Date(timestampToMs(room.createdAt) || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate(`/rooms/${room.id}`)}
              className="mt-4 w-full py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white font-semibold text-sm"
            >
              Join Room
            </button>
          </div>
        ))}
        {rooms.length === 0 && (
          <div className="sm:col-span-2 lg:col-span-3 text-center py-12 text-sm text-[#65676B] dark:text-[#B0B3B8]">
            No active Video Rooms right now. Create one above to invite friends!
          </div>
        )}
      </div>
    </div>
  );
}
