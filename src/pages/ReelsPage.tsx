import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Eye,
  Heart,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Send,
  Share2,
  Star,
  ThumbsUp,
  Trash2,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { Avatar } from '../components/Avatar';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { VideoUploadModal } from '../components/VideoUploadModal';
import { getLocalVideos, mergeByIdSorted } from '../utils/localCache';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import {
  addVideoComment,
  deleteVideoAndMedia,
  deleteVideoComment,
  incrementVideoView,
  sendBanglabookStars,
  shareVideoToFeed,
  toggleSavedVideo,
  toggleVideoReaction,
} from '../services/firestoreService';
import type {
  ReactionType,
  SavedVideo,
  VideoComment,
  VideoItem,
  VideoReaction,
} from '../types/banglabook';
import {
  aggregateReactions,
  formatCompactCount,
  formatRelativeTime,
  getMediaUrl,
  timestampToMs,
} from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

function ReelFrame({
  reel,
  index,
  total,
  muted,
  isSaved,
  onToggleMute,
  onStep,
  onOpenComments,
  onDeleted,
}: {
  reel: VideoItem;
  index: number;
  total: number;
  muted: boolean;
  isSaved: boolean;
  onToggleMute: () => void;
  onStep: (delta: number) => void;
  onOpenComments: (reel: VideoItem) => void;
  onDeleted: (videoId: string) => void;
}) {
  const { profile, authReady } = useAuth();
  const { usersById } = useApp();

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const viewRecordedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [myReaction, setMyReaction] = useState<ReactionType | null>(null);
  const [localCounts, setLocalCounts] = useState(reel.reactionCounts);
  const [sharing, setSharing] = useState(false);
  const [sharedDone, setSharedDone] = useState(false);
  const [sendingStars, setSendingStars] = useState(false);
  const [starNotice, setStarNotice] = useState('');

  useEffect(() => {
    setLocalCounts(reel.reactionCounts);
  }, [reel.reactionCounts]);

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      collection(db, 'video_interactions', reel.id, 'reactions'),
      (snap) => {
        const mine = snap.docs.find((d) => d.id === profile.uid);
        setMyReaction(mine ? (mine.data() as VideoReaction).type : null);
      },
      (err) => console.warn('Reel reactions listener offline:', err)
    );
    return unsub;
  }, [authReady, profile, reel.id]);

  // Auto-play active snap card & pause when out of viewport
  useEffect(() => {
    const el = containerRef.current;
    const vid = videoRef.current;
    if (!el || !vid) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
          vid
            .play()
            .then(() => {
              setPlaying(true);
              if (!viewRecordedRef.current) {
                viewRecordedRef.current = true;
                void incrementVideoView(reel.id);
              }
            })
            .catch(() => {
              setPlaying(false);
            });
        } else {
          vid.pause();
          setPlaying(false);
        }
      },
      { threshold: [0.65] }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [reel.id]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = muted;
    }
  }, [muted]);

  const author = usersById[reel.authorId];
  const authorName = author?.name || reel.authorName;
  const authorAvatar = author?.avatarFileId ?? reel.authorAvatarFileId;
  const isAuthor = profile?.uid === reel.authorId;
  const reactionSummary = aggregateReactions(localCounts);

  function handleVideoClick() {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid
        .play()
        .then(() => {
          setPlaying(true);
          if (!viewRecordedRef.current) {
            viewRecordedRef.current = true;
            void incrementVideoView(reel.id);
          }
        })
        .catch(() => setPlaying(false));
    } else {
      vid.pause();
      setPlaying(false);
    }
  }

  async function handleReaction(type: ReactionType) {
    if (!profile) return;
    const nextType = myReaction === type ? null : type;
    const updated = await toggleVideoReaction({
      video: { ...reel, reactionCounts: localCounts },
      user: profile,
      prevType: myReaction,
      nextType,
    });
    setMyReaction(nextType);
    setLocalCounts(updated);
  }

  async function handleShare() {
    if (!profile || sharing) return;
    setSharing(true);
    try {
      await shareVideoToFeed(profile, reel);
      setSharedDone(true);
      window.setTimeout(() => setSharedDone(false), 2500);
    } finally {
      setSharing(false);
    }
  }

  async function handleDelete() {
    await deleteVideoAndMedia(reel);
    onDeleted(reel.id);
  }

  async function handleSendStars() {
    if (!profile || sendingStars || isAuthor) return;
    setSendingStars(true);
    try {
      await sendBanglabookStars({
        sender: profile,
        recipientId: reel.authorId,
        recipientName: authorName,
        targetType: 'reel',
        targetId: reel.id,
        amount: 25,
      });
      setStarNotice('+25 ⭐');
      window.setTimeout(() => setStarNotice(''), 2500);
    } finally {
      setSendingStars(false);
    }
  }

  return (
    <div
      ref={containerRef}
      data-reel-id={reel.id}
      className="snap-start h-full w-full flex items-center justify-center relative py-2 sm:py-4 px-2"
    >
      {/* Desktop Prev/Next Reel Controls */}
      <div className="hidden md:flex flex-col gap-2 mr-4">
        <button
          type="button"
          aria-label="Previous reel"
          disabled={index === 0}
          onClick={() => onStep(-1)}
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center disabled:opacity-30 transition-colors"
        >
          <ChevronUp className="w-6 h-6" />
        </button>
        <button
          type="button"
          aria-label="Next reel"
          disabled={index >= total - 1}
          onClick={() => onStep(1)}
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center disabled:opacity-30 transition-colors"
        >
          <ChevronDown className="w-6 h-6" />
        </button>
      </div>

      {/* 9:16 Vertical Reel Stage */}
      <div className="relative h-full max-h-[820px] aspect-[9/16] max-w-full rounded-2xl overflow-hidden bg-black shadow-2xl border border-white/10 flex items-center justify-center">
        <video
          ref={videoRef}
          src={getMediaUrl(reel.videoFileId)}
          poster={reel.thumbnailFileId ? getMediaUrl(reel.thumbnailFileId) : undefined}
          loop
          muted={muted}
          playsInline
          preload="metadata"
          onClick={handleVideoClick}
          className="w-full h-full object-cover cursor-pointer"
        />

        {/* Center Play/Pause Overlay */}
        {!playing && (
          <button
            type="button"
            aria-label="Play reel"
            onClick={handleVideoClick}
            className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-xs hover:scale-105 transition-transform"
          >
            <Play className="w-8 h-8 fill-current ml-0.5" />
          </button>
        )}

        {/* Top-right Quick Play/Mute Inside Frame */}
        <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
          <button
            type="button"
            aria-label={playing ? 'Pause reel' : 'Play reel'}
            onClick={handleVideoClick}
            className="w-9 h-9 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center"
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
          </button>
          <button
            type="button"
            aria-label={muted ? 'Unmute reels' : 'Mute reels'}
            onClick={onToggleMute}
            className="w-9 h-9 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        {/* Bottom-left Author & Caption Scrim */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-4 pr-16 text-white pointer-events-none">
          <div className="flex items-center gap-2.5 mb-2 pointer-events-auto">
            <Link to={`/profile/${reel.authorId}`}>
              <Avatar name={authorName} fileId={authorAvatar} size="sm" />
            </Link>
            <div className="min-w-0">
              <Link
                to={`/profile/${reel.authorId}`}
                className="text-sm font-bold text-white hover:underline inline-flex items-center gap-1 max-w-full"
              >
                <span className="truncate">{authorName}</span>
                {author?.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
              </Link>
              <span className="text-[11px] text-white/75 flex items-center gap-1 tabular-nums">
                <Eye className="w-3 h-3" />
                {formatCompactCount(reel.viewCount)} views · {reel.category}
              </span>
            </div>
          </div>

          {reel.title && <p className="text-sm font-bold leading-snug line-clamp-1">{reel.title}</p>}
          {reel.caption && (
            <p className="text-xs text-white/90 mt-0.5 line-clamp-2">{reel.caption}</p>
          )}
        </div>

        {/* Right-side Action Rail */}
        <div className="absolute right-2.5 bottom-4 flex flex-col items-center gap-3.5 z-10 text-white">
          <button
            type="button"
            onClick={() => handleReaction('like')}
            aria-label="Like reel"
            className="flex flex-col items-center gap-1 group"
          >
            <span
              className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-xs transition-colors ${
                myReaction === 'like'
                  ? 'bg-[#0866FF] text-white'
                  : 'bg-black/50 group-hover:bg-black/70'
              }`}
            >
              <ThumbsUp className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-bold tabular-nums">
              {formatCompactCount(reactionSummary.total)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleReaction('love')}
            aria-label="Love reel"
            className="flex flex-col items-center gap-1 group"
          >
            <span
              className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-xs transition-colors ${
                myReaction === 'love'
                  ? 'bg-[#F33E58] text-white'
                  : 'bg-black/50 group-hover:bg-black/70'
              }`}
            >
              <Heart className={`w-5 h-5 ${myReaction === 'love' ? 'fill-current' : ''}`} />
            </span>
            <span className="text-[11px] font-bold">Love</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenComments(reel)}
            aria-label="Open reel comments"
            className="flex flex-col items-center gap-1 group"
          >
            <span className="w-10 h-10 rounded-full bg-black/50 group-hover:bg-black/70 flex items-center justify-center backdrop-blur-xs">
              <MessageSquare className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-bold tabular-nums">
              {formatCompactCount(reel.commentCount)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => profile && toggleSavedVideo(profile.uid, reel.id, isSaved)}
            aria-label={isSaved ? 'Unsave reel' : 'Save reel'}
            className="flex flex-col items-center gap-1 group"
          >
            <span
              className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-xs ${
                isSaved ? 'bg-[#0866FF] text-white' : 'bg-black/50 group-hover:bg-black/70'
              }`}
            >
              <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-current' : ''}`} />
            </span>
            <span className="text-[11px] font-bold">{isSaved ? 'Saved' : 'Save'}</span>
          </button>

          <button
            type="button"
            disabled={sharing}
            onClick={handleShare}
            aria-label="Share reel to feed"
            className="flex flex-col items-center gap-1 group disabled:opacity-50"
          >
            <span className="w-10 h-10 rounded-full bg-black/50 group-hover:bg-black/70 flex items-center justify-center backdrop-blur-xs">
              <Share2 className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-bold">{sharedDone ? 'Shared!' : 'Share'}</span>
          </button>

          {!isAuthor && profile && (
            <button
              type="button"
              disabled={sendingStars}
              onClick={handleSendStars}
              aria-label="Send 25 Banglabook Stars"
              className="flex flex-col items-center gap-1 group disabled:opacity-50"
            >
              <span className="w-10 h-10 rounded-full bg-[#F59E0B]/85 hover:bg-[#F59E0B] text-white flex items-center justify-center shadow-lg">
                <Star className="w-5 h-5 fill-current" />
              </span>
              <span className="text-[11px] font-bold text-[#FCD34D]">
                {starNotice || 'Stars ⭐'}
              </span>
            </button>
          )}

          {isAuthor && (
            <button
              type="button"
              onClick={handleDelete}
              aria-label="Delete reel"
              className="w-9 h-9 rounded-full bg-black/55 hover:bg-[#E41E3F] text-white flex items-center justify-center transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function ReelsPage() {
  const { videoId } = useParams<{ videoId?: string }>();
  const { profile, authReady } = useAuth();
  const { language, usersById } = useApp();

  const [allVideos, setAllVideos] = useState<VideoItem[]>(() => getLocalVideos());
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState(true);
  const [uploadOpen, setUploadOpen] = useState(false);

  const [commentReel, setCommentReel] = useState<VideoItem | null>(null);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const initialScrolledRef = useRef(false);

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setAllVideos(mergeByIdSorted(snap.docs.map((d) => d.data() as VideoItem), getLocalVideos()));
        setLoading(false);
      },
      (err) => {
        console.warn('Reels listener offline, using local reels:', err);
        setAllVideos(getLocalVideos());
        setLoading(false);
      }
    );
    return unsub;
  }, [authReady, profile]);

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'users', profile.uid, 'saved_videos'),
        orderBy('savedAt', 'desc'),
        limit(100)
      ),
      (snap) => {
        setSavedIds(new Set(snap.docs.map((d) => (d.data() as SavedVideo).videoId || d.id)));
      },
      (err) => console.warn('Saved reels listener offline:', err)
    );
    return unsub;
  }, [authReady, profile]);

  const reels = useMemo(() => allVideos.filter((v) => v.kind === 'reel'), [allVideos]);

  useEffect(() => {
    if (!videoId || initialScrolledRef.current || reels.length === 0) return;
    const target = scrollerRef.current?.querySelector(`[data-reel-id="${videoId}"]`);
    if (target) {
      target.scrollIntoView({ behavior: 'auto' });
      initialScrolledRef.current = true;
    }
  }, [videoId, reels]);

  useEffect(() => {
    if (!authReady || !profile || !commentReel) {
      setComments([]);
      return;
    }
    const unsub = onSnapshot(
      query(
        collection(db, 'video_interactions', commentReel.id, 'comments'),
        orderBy('createdAt', 'asc')
      ),
      (snap) => {
        setComments(snap.docs.map((d) => d.data() as VideoComment));
      },
      (err) => console.warn('Reel comments listener offline:', err)
    );
    return unsub;
  }, [authReady, profile, commentReel]);

  function stepReel(currentIndex: number, delta: number) {
    const nextIdx = Math.max(0, Math.min(reels.length - 1, currentIndex + delta));
    const cards = scrollerRef.current?.querySelectorAll('[data-reel-id]');
    cards?.[nextIdx]?.scrollIntoView({ behavior: 'smooth' });
  }

  async function handleSendComment(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !commentReel || !commentText.trim() || sendingComment) return;
    setSendingComment(true);
    try {
      await addVideoComment({
        video: commentReel,
        author: profile,
        text: commentText,
      });
      setCommentText('');
    } finally {
      setSendingComment(false);
    }
  }

  return (
    <div className="relative h-[calc(100vh-104px)] md:h-[calc(100vh-56px)] bg-[#121214] text-white overflow-hidden">
      {/* Top Floating Bar */}
      <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <span className="px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-xs text-sm font-extrabold flex items-center gap-2 border border-white/10">
            <Clapperboard className="w-4 h-4 text-[#F33E58]" />
            {t(language, 'reels')}
          </span>
          <Link
            to="/watch"
            className="px-3 py-1.5 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-xs text-xs font-semibold flex items-center gap-1.5 border border-white/10"
          >
            <Tv className="w-3.5 h-3.5 text-[#0866FF]" />
            {t(language, 'watch')}
          </Link>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute reels' : 'Mute reels'}
            className="w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-xs flex items-center justify-center border border-white/10"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="px-3.5 py-1.5 rounded-full bg-[#0866FF] hover:bg-[#0756D6] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-lg"
          >
            <Plus className="w-4 h-4" />
            {t(language, 'createReel')}
          </button>
        </div>
      </div>

      {/* Snap-Scroll Feed */}
      {loading ? (
        <div className="h-full flex items-center justify-center">
          <div className="w-72 h-[78vh] rounded-2xl bg-white/10 animate-pulse" />
        </div>
      ) : reels.length === 0 ? (
        <div className="h-full flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-[#242526] rounded-2xl border border-white/10 p-8 text-center">
            <Clapperboard className="w-12 h-12 mx-auto text-[#F33E58] mb-3" />
            <h1 className="text-xl font-extrabold">No Reels yet</h1>
            <p className="text-sm text-[#B0B3B8] mt-1">
              Be the first to share a vertical Reel on Banglabook, streamed directly from Telegram Channel storage.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="w-full py-2.5 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-bold flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                {t(language, 'createReel')}
              </button>
              <Link
                to="/watch"
                className="w-full py-2 rounded-lg bg-[#3A3B3C] hover:bg-[#4E4F50] text-sm font-semibold"
              >
                Browse {t(language, 'watch')}
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={scrollerRef}
          className="h-full w-full overflow-y-scroll snap-y snap-mandatory scroll-smooth"
        >
          {reels.map((reel, idx) => (
            <ReelFrame
              key={reel.id}
              reel={reel}
              index={idx}
              total={reels.length}
              muted={muted}
              isSaved={savedIds.has(reel.id)}
              onToggleMute={() => setMuted((m) => !m)}
              onStep={(delta) => stepReel(idx, delta)}
              onOpenComments={(r) => setCommentReel(r)}
              onDeleted={(id) => {
                setAllVideos((prev) => prev.filter((item) => item.id !== id));
                if (commentReel?.id === id) setCommentReel(null);
              }}
            />
          ))}
        </div>
      )}

      {/* Slide-in Comments Drawer */}
      {commentReel && (
        <div
          role="dialog"
          aria-label="Reel comments"
          className="fixed inset-y-0 right-0 z-50 w-full max-w-sm bg-white dark:bg-[#242526] text-[#050505] dark:text-[#E4E6EB] border-l border-black/10 dark:border-white/10 shadow-2xl flex flex-col"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
            <h2 className="text-base font-extrabold">
              Comments ({comments.length})
            </h2>
            <button
              type="button"
              aria-label="Close comments"
              onClick={() => setCommentReel(null)}
              className="w-8 h-8 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {comments.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] text-center py-8">
                No comments yet. Say something nice!
              </p>
            ) : (
              comments.map((c) => {
                const cAuthor = usersById[c.authorId];
                const canDelete = c.authorId === profile?.uid || commentReel.authorId === profile?.uid;
                return (
                  <div key={c.id} className="flex items-start gap-2.5">
                    <Link to={`/profile/${c.authorId}`}>
                      <Avatar
                        name={cAuthor?.name || c.authorName}
                        fileId={cAuthor?.avatarFileId ?? c.authorAvatarFileId}
                        size="xs"
                      />
                    </Link>
                    <div className="flex-1 min-w-0">
                      <div className="inline-block max-w-full rounded-2xl bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-2">
                        <Link
                          to={`/profile/${c.authorId}`}
                          className="text-xs font-bold hover:underline block"
                        >
                          {cAuthor?.name || c.authorName}
                        </Link>
                        <p className="text-sm break-words">{c.text}</p>
                      </div>
                      <div className="flex items-center gap-3 px-2 mt-0.5 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                        <span>{formatRelativeTime(timestampToMs(c.createdAt), language)}</span>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => deleteVideoComment(commentReel.id, c.id)}
                            className="text-[#E41E3F] hover:underline"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSendComment}
            className="p-3 border-t border-black/10 dark:border-white/10 flex items-center gap-2"
          >
            <Avatar name={profile?.name} fileId={profile?.avatarFileId} size="xs" />
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={t(language, 'writeComment')}
              maxLength={2000}
              className="flex-1 h-9 px-3 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
            />
            <button
              type="submit"
              disabled={sendingComment || !commentText.trim()}
              aria-label="Send comment"
              className="w-9 h-9 rounded-full bg-[#0866FF] text-white flex items-center justify-center disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      <VideoUploadModal
        open={uploadOpen}
        defaultKind="reel"
        onClose={() => setUploadOpen(false)}
        onCreated={(created) =>
          setAllVideos((prev) => [created, ...prev.filter((item) => item.id !== created.id)])
        }
      />
    </div>
  );
}
