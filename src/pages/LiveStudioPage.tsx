import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import type { IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';
import {
  Eye,
  Radio,
  Send,
  Star,
  UserPlus,
  VideoOff,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import {
  addLiveComment,
  createLiveStream,
  createVideoItem,
  endLiveStream,
  requestLiveCoHost,
  sendBanglabookStars,
  sendLiveReaction,
  updateCoHostRequest,
  updateLiveViewerCount,
} from '../services/firestoreService';
import { uploadMediaFile } from '../services/api';
import type {
  BanglabookPage,
  LiveCoHostRequest,
  LiveComment,
  LiveReaction,
  LiveStreamItem,
} from '../types/banglabook';
import { joinAgoraChannel, type AgoraSessionHandles } from '../utils/agoraClient';
import { buildReplayTitle, countCoHostRequests } from '../utils/agoraLogic';
import { Avatar } from '../components/Avatar';
import { t } from '../utils/i18n';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '🔥', '👏'];

export function LiveStudioPage() {
  const { streamId } = useParams<{ streamId?: string }>();
  const [searchParams] = useSearchParams();
  const pageIdParam = searchParams.get('pageId') || '';
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { language } = useApp();

  const [streams, setStreams] = useState<LiveStreamItem[]>([]);
  const [myPages, setMyPages] = useState<BanglabookPage[]>([]);
  const [selectedPageId, setSelectedPageId] = useState(pageIdParam);
  const [streamTitle, setStreamTitle] = useState('');
  const [starting, setStarting] = useState(false);

  const [activeStream, setActiveStream] = useState<LiveStreamItem | null>(null);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [reactions, setReactions] = useState<LiveReaction[]>([]);
  const [coHostRequests, setCoHostRequests] = useState<LiveCoHostRequest[]>([]);
  const [commentText, setCommentText] = useState('');
  const [starBurst, setStarBurst] = useState(false);
  const [sendingStars, setSendingStars] = useState(false);
  const [ending, setEnding] = useState(false);
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);
  const [agoraNotice, setAgoraNotice] = useState('');

  const sessionRef = useRef<AgoraSessionHandles | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    const q = query(collection(db, 'live_streams'), orderBy('createdAt', 'desc'), limit(30));
    return onSnapshot(q, (snap) => {
      setStreams(snap.docs.map((d) => d.data() as LiveStreamItem));
    });
  }, []);

  useEffect(() => {
    if (!profile) return;
    return onSnapshot(collection(db, 'pages'), (snap) => {
      const owned = snap.docs
        .map((d) => d.data() as BanglabookPage)
        .filter((p) => p.ownerId === profile.uid);
      setMyPages(owned);
    });
  }, [profile?.uid]);

  useEffect(() => {
    if (!streamId || !profile) {
      setActiveStream(null);
      return;
    }

    const unsubStream = onSnapshot(doc(db, 'live_streams', streamId), (snap) => {
      setActiveStream(snap.exists() ? (snap.data() as LiveStreamItem) : null);
    });

    const unsubComments = onSnapshot(
      query(collection(db, 'live_streams', streamId, 'comments'), orderBy('createdAt', 'asc'), limit(100)),
      (snap) => setComments(snap.docs.map((d) => d.data() as LiveComment))
    );

    const unsubReactions = onSnapshot(
      query(collection(db, 'live_streams', streamId, 'reactions'), orderBy('createdAt', 'desc'), limit(15)),
      (snap) => setReactions(snap.docs.map((d) => d.data() as LiveReaction))
    );

    const unsubReqs = onSnapshot(collection(db, 'live_streams', streamId, 'requests'), (snap) => {
      setCoHostRequests(snap.docs.map((d) => d.data() as LiveCoHostRequest));
    });

    return () => {
      unsubStream();
      unsubComments();
      unsubReactions();
      unsubReqs();
    };
  }, [streamId, profile?.uid]);

  const isHost = Boolean(activeStream && profile && activeStream.hostId === profile.uid);
  const isAcceptedCoHost = Boolean(
    profile && coHostRequests.some((r) => r.uid === profile.uid && r.status === 'accepted')
  );
  const publishRole = isHost || isAcceptedCoHost ? 'publisher' : 'subscriber';

  useEffect(() => {
    if (!streamId || !activeStream || activeStream.status !== 'live' || !profile) return;
    let cancelled = false;
    setAgoraNotice('');

    if (!isHost) {
      updateLiveViewerCount(streamId, 1);
    }

    joinAgoraChannel({
      channelName: activeStream.channelName,
      uid: profile.uid,
      mode: 'live',
      role: publishRole,
      withAudio: publishRole === 'publisher',
      withVideo: publishRole === 'publisher',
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
        if (publishRole === 'publisher' && handles.localVideoTrack && videoContainerRef.current) {
          handles.localVideoTrack.play(videoContainerRef.current);
          if (isHost && typeof MediaRecorder !== 'undefined') {
            try {
              const tracks: MediaStreamTrack[] = [];
              if (handles.localVideoTrack) tracks.push(handles.localVideoTrack.getMediaStreamTrack());
              if (handles.localAudioTrack) tracks.push(handles.localAudioTrack.getMediaStreamTrack());
              if (tracks.length > 0) {
                const ms = new MediaStream(tracks);
                recordedChunksRef.current = [];
                const rec = new MediaRecorder(ms, { mimeType: 'video/webm' });
                rec.ondataavailable = (ev) => {
                  if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
                };
                rec.start(1000);
                mediaRecorderRef.current = rec;
              }
            } catch {
              // ignore browser MediaRecorder constraints
            }
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '';
          setAgoraNotice(
            msg === 'AGORA_NOT_CONFIGURED'
              ? 'Agora keys not set on server. Live chat, floating reactions, and Stars work in real-time!'
              : msg || 'Camera/Agora live stream unavailable.'
          );
        }
      });

    return () => {
      cancelled = true;
      if (!isHost) {
        updateLiveViewerCount(streamId, -1);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      sessionRef.current?.cleanup();
      sessionRef.current = null;
      setRemoteUsers([]);
    };
  }, [streamId, activeStream?.status, activeStream?.channelName, publishRole, profile?.uid]);

  useEffect(() => {
    if (publishRole === 'subscriber' && remoteUsers[0]?.videoTrack && videoContainerRef.current) {
      remoteUsers[0].videoTrack.play(videoContainerRef.current);
    }
  }, [publishRole, remoteUsers]);

  async function handleStartBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !streamTitle.trim() || starting) return;
    setStarting(true);
    try {
      const page = myPages.find((p) => p.id === selectedPageId);
      const created = await createLiveStream({
        host: profile,
        title: streamTitle,
        page,
      });
      setStreamTitle('');
      navigate(`/live/${created.id}`);
    } finally {
      setStarting(false);
    }
  }

  async function handleEndBroadcast() {
    if (!activeStream || !profile || ending) return;
    setEnding(true);
    try {
      let replayVideoId: string | undefined;
      let replayFileId: string | undefined;

      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          const rec = mediaRecorderRef.current!;
          rec.onstop = () => resolve();
          rec.stop();
        });
      }

      if (recordedChunksRef.current.length > 0) {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        if (blob.size > 1024) {
          const file = new File([blob], `live-replay-${activeStream.id}.webm`, {
            type: 'video/webm',
          });
          const uploaded = await uploadMediaFile(file, 'live_replay');
          replayFileId = uploaded.fileId;
          const videoDoc = await createVideoItem({
            author: profile,
            kind: 'watch',
            title: buildReplayTitle(activeStream.title, activeStream.hostName),
            caption: `Live broadcast replay from ${activeStream.pageName || activeStream.hostName}`,
            category: 'Entertainment',
            videoFileId: uploaded.fileId,
            telegramMessageId: uploaded.telegramMessageId,
            durationSec: 0,
          });
          replayVideoId = videoDoc.id;
        }
      }

      await endLiveStream({
        streamId: activeStream.id,
        replayVideoId,
        replayFileId,
      });
    } finally {
      setEnding(false);
    }
  }

  async function handleSendComment(e: React.FormEvent) {
    e.preventDefault();
    if (!streamId || !profile || !commentText.trim()) return;
    const txt = commentText;
    setCommentText('');
    await addLiveComment({ streamId, author: profile, text: txt });
  }

  async function handleSendStars(amount: number) {
    if (!activeStream || !profile || sendingStars) return;
    setSendingStars(true);
    setStarBurst(true);
    window.setTimeout(() => setStarBurst(false), 1800);
    try {
      await sendBanglabookStars({
        sender: profile,
        recipientId: activeStream.hostId,
        recipientName: activeStream.hostName,
        targetType: 'live',
        targetId: activeStream.id,
        amount,
      });
    } finally {
      setSendingStars(false);
    }
  }

  if (streamId && activeStream && profile) {
    const reqCounts = countCoHostRequests(coHostRequests);
    return (
      <div className="max-w-7xl mx-auto px-3 py-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-2xl bg-[#18191A] text-white border border-white/10 overflow-hidden shadow-xl">
            <div className="px-4 py-3 bg-[#242526] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Avatar name={activeStream.hostName} fileId={activeStream.hostAvatarFileId} size="sm" />
                <div>
                  <h1 className="font-bold text-sm">{activeStream.title}</h1>
                  <p className="text-xs text-[#B0B3B8]">
                    {activeStream.pageName ? `${activeStream.pageName} • ` : ''}
                    {activeStream.hostName}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {activeStream.status === 'live' ? (
                  <span className="px-2.5 py-1 rounded-md bg-red-600 text-xs font-bold flex items-center gap-1">
                    <Radio className="w-3.5 h-3.5 animate-pulse" />
                    <span>LIVE</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-md bg-white/15 text-xs font-bold">ENDED</span>
                )}
                <span className="px-2.5 py-1 rounded-md bg-white/10 text-xs font-semibold flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5" />
                  <span>{activeStream.viewerCount}</span>
                </span>
                <span className="px-2.5 py-1 rounded-md bg-amber-500/20 text-amber-300 text-xs font-bold flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-amber-400" />
                  <span>{activeStream.starCount || 0}</span>
                </span>
              </div>
            </div>

            <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
              {activeStream.status === 'ended' && activeStream.replayFileId ? (
                <video
                  src={`/api/media/${encodeURIComponent(activeStream.replayFileId)}`}
                  controls
                  className="w-full h-full object-contain"
                />
              ) : (
                <div ref={videoContainerRef} className="w-full h-full" />
              )}

              {starBurst && (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-20">
                  <div className="px-6 py-3 rounded-full bg-amber-500/90 text-black font-extrabold text-lg shadow-2xl animate-bounce flex items-center gap-2">
                    <Star className="w-6 h-6 fill-black" />
                    <span>Stars Sent! ⭐</span>
                  </div>
                </div>
              )}

              <div className="absolute bottom-3 right-3 flex gap-1.5 pointer-events-none z-10">
                {reactions.slice(0, 6).map((r) => (
                  <span key={r.id} className="text-2xl animate-bounce drop-shadow">
                    {r.emoji}
                  </span>
                ))}
              </div>
            </div>

            {agoraNotice && (
              <div className="px-4 py-2 bg-amber-500/20 text-amber-200 text-xs">{agoraNotice}</div>
            )}

            <div className="p-3 bg-[#242526] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {REACTION_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => sendLiveReaction(activeStream.id, profile.uid, em)}
                    className="w-9 h-9 rounded-full bg-[#3A3B3C] hover:bg-[#4E4F50] text-lg flex items-center justify-center"
                  >
                    {em}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {!isHost && activeStream.status === 'live' && (
                  <>
                    <button
                      type="button"
                      disabled={sendingStars}
                      onClick={() => handleSendStars(50)}
                      className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5"
                    >
                      <Star className="w-4 h-4 fill-black" />
                      <span>Send 50 Stars ⭐</span>
                    </button>
                    {!isAcceptedCoHost && (
                      <button
                        type="button"
                        onClick={() => requestLiveCoHost(activeStream.id, profile)}
                        className="px-3.5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white font-semibold text-xs flex items-center gap-1.5"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>Request Co-Host</span>
                      </button>
                    )}
                  </>
                )}

                {isHost && activeStream.status === 'live' && (
                  <button
                    type="button"
                    disabled={ending}
                    onClick={handleEndBroadcast}
                    className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5"
                  >
                    <VideoOff className="w-4 h-4" />
                    <span>{ending ? 'Saving Replay...' : 'End Broadcast'}</span>
                  </button>
                )}
              </div>
            </div>

            {isHost && reqCounts.pending > 0 && (
              <div className="p-3 border-t border-white/10 bg-[#1E2E42] space-y-2">
                <p className="text-xs font-bold text-sky-300">
                  Co-Host Requests ({reqCounts.pending})
                </p>
                {coHostRequests
                  .filter((r) => r.status === 'requested')
                  .map((req) => (
                    <div key={req.uid} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold">{req.name}</span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => updateCoHostRequest(activeStream.id, req.uid, 'accepted')}
                          className="px-2.5 py-1 rounded bg-[#31A24C] text-white font-bold"
                        >
                          Promote to Co-Host
                        </button>
                        <button
                          type="button"
                          onClick={() => updateCoHostRequest(activeStream.id, req.uid, 'declined')}
                          className="px-2.5 py-1 rounded bg-[#3A3B3C] text-white"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 flex flex-col h-[540px] shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E6EB] dark:border-[#3E4042] font-bold text-sm text-[#050505] dark:text-[#E4E6EB]">
              Live Chat & Stars
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {comments.map((c) => (
                <div
                  key={c.id}
                  className={`p-2.5 rounded-xl text-xs ${
                    c.isStarGift
                      ? 'bg-amber-100 dark:bg-amber-500/20 border border-amber-400/40'
                      : 'bg-[#F0F2F5] dark:bg-[#3A3B3C]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-[#050505] dark:text-[#E4E6EB]">
                    <Avatar name={c.authorName} fileId={c.authorAvatarFileId} size="xs" />
                    <span>{c.authorName}</span>
                    {c.starAmount ? (
                      <span className="ml-auto text-amber-600 dark:text-amber-300 font-extrabold">
                        +{c.starAmount} ⭐
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[#050505] dark:text-[#E4E6EB]">{c.text}</p>
                </div>
              ))}
            </div>
            <form onSubmit={handleSendComment} className="p-3 border-t border-[#E4E6EB] dark:border-[#3E4042] flex gap-2">
              <input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Comment on live video..."
                className="flex-1 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3.5 py-2 text-xs text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send live comment"
                className="p-2 rounded-full bg-[#0866FF] hover:bg-[#0756D6] text-white"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 space-y-5">
      <div className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-5 shadow-sm">
        <h1 className="text-xl font-bold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2">
          <Radio className="w-5 h-5 text-red-600" />
          <span>{t(language, 'liveVideo')}</span>
        </h1>
        <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
          Broadcast live with real-time comments, Stars tipping, Co-Hosts, and automatic Telegram replay archival.
        </p>

        <form onSubmit={handleStartBroadcast} className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            value={streamTitle}
            onChange={(e) => setStreamTitle(e.target.value)}
            placeholder="What is your live broadcast about?"
            required
            className="sm:col-span-2 rounded-lg border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-2 text-sm text-[#050505] dark:text-[#E4E6EB]"
          />
          <div className="flex gap-2">
            {myPages.length > 0 && (
              <select
                value={selectedPageId}
                onChange={(e) => setSelectedPageId(e.target.value)}
                className="rounded-lg border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F0F2F5] dark:bg-[#3A3B3C] px-2.5 py-2 text-xs text-[#050505] dark:text-[#E4E6EB]"
              >
                <option value="">Personal Profile</option>
                {myPages.map((p) => (
                  <option key={p.id} value={p.id}>
                    Page: {p.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="submit"
              disabled={starting || !streamTitle.trim()}
              className="flex-1 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold text-sm px-4 py-2 flex items-center justify-center gap-1.5"
            >
              <Radio className="w-4 h-4" />
              <span>{starting ? 'Starting...' : 'Go Live'}</span>
            </button>
          </div>
        </form>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {streams.map((st) => (
          <div
            key={st.id}
            onClick={() => navigate(`/live/${st.id}`)}
            className="cursor-pointer rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-4 shadow-sm hover:border-[#0866FF] transition-colors"
          >
            <div className="flex items-center justify-between mb-2">
              {st.status === 'live' ? (
                <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-bold">
                  LIVE
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[11px] font-bold">
                  REPLAY
                </span>
              )}
              <span className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                {st.viewerCount} viewers • ⭐ {st.starCount || 0}
              </span>
            </div>
            <h3 className="font-bold text-base text-[#050505] dark:text-[#E4E6EB] line-clamp-2">
              {st.title}
            </h3>
            <div className="mt-3 flex items-center gap-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              <Avatar name={st.hostName} fileId={st.hostAvatarFileId} size="xs" />
              <span>{st.pageName || st.hostName}</span>
            </div>
          </div>
        ))}
        {streams.length === 0 && (
          <div className="sm:col-span-2 lg:col-span-3 text-center py-12 text-sm text-[#65676B] dark:text-[#B0B3B8]">
            No live broadcasts yet. Click Go Live above to start streaming!
          </div>
        )}
      </div>
    </div>
  );
}
