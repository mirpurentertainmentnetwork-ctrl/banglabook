import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  Clapperboard,
  Compass,
  Eye,
  Film,
  ListVideo,
  MessageSquare,
  Play,
  Plus,
  Search,
  Send,
  Share2,
  ThumbsUp,
  Trash2,
  Tv,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { Avatar } from '../components/Avatar';
import { AdBanner, SMARTLINK_URLS } from '../components/AdBanner';
import { VideoUploadModal } from '../components/VideoUploadModal';
import { getLocalVideos, mergeByIdSorted } from '../utils/localCache';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import {
  addVideoComment,
  deleteVideoAndMedia,
  deleteVideoComment,
  incrementVideoView,
  shareVideoToFeed,
  toggleSavedVideo,
  toggleVideoReaction,
} from '../services/firestoreService';
import type {
  ReactionType,
  SavedVideo,
  VideoComment,
  VideoItem,
  VideoKind,
  VideoReaction,
} from '../types/banglabook';
import {
  aggregateReactions,
  filterWatchVideos,
  formatCompactCount,
  formatRelativeTime,
  formatVideoDuration,
  getMediaUrl,
  REACTION_META,
  timestampToMs,
} from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

const REACTION_LIST: ReactionType[] = ['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry'];
const CATEGORY_FILTERS = ['All', 'Entertainment', 'Music', 'Sports', 'Tech', 'Vlog', 'Comedy'];

function WatchVideoCard({
  video,
  isSaved,
  onDeleted,
}: {
  video: VideoItem;
  isSaved: boolean;
  onDeleted: (videoId: string) => void;
}) {
  const { profile, authReady } = useAuth();
  const { language, usersById } = useApp();

  const [myReaction, setMyReaction] = useState<ReactionType | null>(null);
  const [localCounts, setLocalCounts] = useState(video.reactionCounts);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [sharedDone, setSharedDone] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [showInVideoAd, setShowInVideoAd] = useState(false);
  const [adCountdown, setAdCountdown] = useState(5);
  const [adCanSkip, setAdCanSkip] = useState(false);

  const viewRecordedRef = useRef(false);
  const pickerTimerRef = useRef<number | null>(null);

  // Trigger YouTube-style in-video ad every 90 seconds (1:30 min) or on play
  useEffect(() => {
    const timer = setTimeout(() => {
      setShowInVideoAd(true);
      setAdCountdown(5);
      setAdCanSkip(false);
    }, 4000);
    return () => clearTimeout(timer);
  }, [video.id]);

  useEffect(() => {
    if (!showInVideoAd) return;
    if (adCountdown > 0) {
      const t = setTimeout(() => setAdCountdown((c) => c - 1), 1000);
      return () => clearTimeout(t);
    } else {
      setAdCanSkip(true);
    }
  }, [showInVideoAd, adCountdown]);

  useEffect(() => {
    setLocalCounts(video.reactionCounts);
  }, [video.reactionCounts]);

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      collection(db, 'video_interactions', video.id, 'reactions'),
      (snap) => {
        const mine = snap.docs.find((d) => d.id === profile.uid);
        setMyReaction(mine ? (mine.data() as VideoReaction).type : null);
      },
      (err) => console.warn('Video reactions listener offline:', err)
    );
    return unsub;
  }, [authReady, profile, video.id]);

  useEffect(() => {
    if (!authReady || !profile || !showComments) return;
    const unsub = onSnapshot(
      query(collection(db, 'video_interactions', video.id, 'comments'), orderBy('createdAt', 'asc')),
      (snap) => {
        setComments(snap.docs.map((d) => d.data() as VideoComment));
      },
      (err) => console.warn('Video comments listener offline:', err)
    );
    return unsub;
  }, [authReady, profile, video.id, showComments]);

  const author = usersById[video.authorId];
  const authorName = author?.name || video.authorName;
  const authorAvatar = author?.avatarFileId ?? video.authorAvatarFileId;
  const isAuthor = profile?.uid === video.authorId;
  const reactionSummary = aggregateReactions(localCounts);

  function handleFirstPlay() {
    if (viewRecordedRef.current) return;
    viewRecordedRef.current = true;
    void incrementVideoView(video.id);
  }

  async function handleReact(type: ReactionType) {
    if (!profile) return;
    setPickerOpen(false);
    const nextType = myReaction === type ? null : type;
    const updated = await toggleVideoReaction({
      video: { ...video, reactionCounts: localCounts },
      user: profile,
      prevType: myReaction,
      nextType,
    });
    setMyReaction(nextType);
    setLocalCounts(updated);
  }

  async function handleCommentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !commentText.trim() || sendingComment) return;
    setSendingComment(true);
    try {
      await addVideoComment({
        video,
        author: profile,
        text: commentText,
      });
      setCommentText('');
    } finally {
      setSendingComment(false);
    }
  }

  async function handleSaveToggle() {
    if (!profile || savingBookmark) return;
    setSavingBookmark(true);
    try {
      await toggleSavedVideo(profile.uid, video.id, isSaved);
    } finally {
      setSavingBookmark(false);
    }
  }

  async function handleShare() {
    if (!profile || sharing) return;
    setSharing(true);
    try {
      await shareVideoToFeed(profile, video);
      setSharedDone(true);
      window.setTimeout(() => setSharedDone(false), 2500);
    } finally {
      setSharing(false);
    }
  }

  async function handleDelete() {
    await deleteVideoAndMedia(video);
    onDeleted(video.id);
  }

  return (
    <article className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-xs overflow-hidden mb-4">
      {/* Header */}
      <div className="flex items-start justify-between px-4 pt-3 pb-2 gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link to={`/profile/${video.authorId}`} className="shrink-0">
            <Avatar name={authorName} fileId={authorAvatar} size="md" />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/profile/${video.authorId}`}
                className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] hover:underline truncate"
              >
                {authorName}
              </Link>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[#65676B] dark:text-[#B0B3B8]">
                {video.category}
              </span>
              {video.kind === 'reel' && (
                <Link
                  to={`/reels/${video.id}`}
                  className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] hover:underline"
                >
                  Reel
                </Link>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              <span>{formatRelativeTime(timestampToMs(video.createdAt), language)}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Eye className="w-3.5 h-3.5" />
                {formatCompactCount(video.viewCount)} views
              </span>
              {video.durationSec > 0 && (
                <>
                  <span>·</span>
                  <span className="tabular-nums">{formatVideoDuration(video.durationSec)}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={savingBookmark}
            onClick={handleSaveToggle}
            aria-label={isSaved ? 'Remove from Saved Videos' : 'Save Video'}
            title={isSaved ? 'Saved' : 'Save Video'}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              isSaved
                ? 'bg-[#E7F3FF] text-[#0866FF] dark:bg-[#0866FF]/20'
                : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-[#65676B] dark:text-[#B0B3B8]'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
          </button>

          {isAuthor && (
            <button
              type="button"
              onClick={handleDelete}
              aria-label={`Delete video ${video.title || video.id}`}
              className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-[#E41E3F] flex items-center justify-center"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Title & Caption */}
      {(video.title || video.caption) && (
        <div className="px-4 pb-2.5">
          {video.title && (
            <h3 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB] leading-snug">
              {video.title}
            </h3>
          )}
          {video.caption && (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-0.5 whitespace-pre-wrap break-words">
              {video.caption}
            </p>
          )}
        </div>
      )}

      {/* Video Player with YouTube-style In-Video Skip Ad Overlay */}
      <div className="bg-black relative group">
        <video
          src={getMediaUrl(video.videoFileId)}
          poster={video.thumbnailFileId ? getMediaUrl(video.thumbnailFileId) : undefined}
          controls
          preload="metadata"
          playsInline
          onPlay={handleFirstPlay}
          className={`w-full bg-black ${
            video.kind === 'reel' ? 'max-h-[540px] object-contain' : 'aspect-video object-contain'
          }`}
        />

        {/* YouTube-style In-Video Ad Overlay with Skip Button */}
        {showInVideoAd && (
          <div className="absolute inset-0 z-30 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-between p-4 sm:p-6 text-white text-center">
            <div className="w-full flex items-center justify-between text-xs font-bold text-white/80">
              <span className="px-2 py-0.5 rounded bg-[#0866FF] text-white uppercase tracking-wider text-[10px]">
                Sponsored Ad · Adsterra VAST
              </span>
              <span className="tabular-nums">Ad · 0:{adCountdown < 10 ? `0${adCountdown}` : adCountdown}</span>
            </div>

            <div className="max-w-md w-full space-y-3 py-4">
              <span className="text-xs font-extrabold uppercase text-amber-400 tracking-wider">
                ⚡ Featured Partner Offer
              </span>
              <h4 className="text-base sm:text-lg font-black leading-snug">
                Exclusive Rewards, Gaming &amp; Special Partner Promotions
              </h4>
              <p className="text-xs text-white/70 line-clamp-2">
                Discover trending offers and instant bonus rewards on Banglabook sponsor network.
              </p>
              <a
                href={SMARTLINK_URLS[0]}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setShowInVideoAd(false)}
                className="inline-block px-5 py-2.5 rounded-full bg-[#0866FF] hover:bg-[#0756D6] text-white text-xs font-bold shadow-lg transition-transform hover:scale-105"
              >
                Learn More ↗
              </a>
            </div>

            <div className="w-full flex justify-end">
              {adCanSkip ? (
                <button
                  type="button"
                  onClick={() => setShowInVideoAd(false)}
                  className="px-4 py-2 rounded bg-white/20 hover:bg-white/30 text-white text-xs font-bold border border-white/30 shadow-md backdrop-blur-md transition-all active:scale-95 flex items-center gap-1.5"
                >
                  <span>Skip Ad</span>
                  <span>▶</span>
                </button>
              ) : (
                <span className="px-3 py-1.5 rounded bg-black/60 text-white/70 text-xs font-semibold tabular-nums border border-white/10">
                  Skip in {adCountdown}s
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mid-Roll Sponsored Video Ad / Smartlink Offer (Adsterra VAST / Social Bar Alternative) */}
      <div className="p-3 bg-[#F0F2F5]/70 dark:bg-[#18191A]/70 border-y border-black/5 dark:border-white/5">
        <div className="flex items-center justify-between text-[11px] font-bold text-[#0866FF] mb-1.5 px-1">
          <span className="flex items-center gap-1">
            🎬 Mid-Roll Sponsored Partner Offer (VAST / Vpaid Alternative)
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[#0866FF] text-white text-[9px] uppercase tracking-wider">
            Sponsored Ad
          </span>
        </div>
        <AdBanner format="smartlink" />
      </div>

      {/* Stats Row */}
      {(reactionSummary.total > 0 || video.commentCount > 0 || video.shareCount > 0) && (
        <div className="flex items-center justify-between px-4 py-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
          <div className="flex items-center gap-1.5">
            {reactionSummary.topTypes.length > 0 && (
              <span className="inline-flex items-center -space-x-1">
                {reactionSummary.topTypes.map((rt) => (
                  <span key={rt} className="text-sm leading-none">
                    {REACTION_META[rt].emoji}
                  </span>
                ))}
              </span>
            )}
            {reactionSummary.total > 0 && (
              <span className="tabular-nums">{reactionSummary.total}</span>
            )}
          </div>
          <div className="flex items-center gap-3 tabular-nums">
            {video.commentCount > 0 && (
              <button
                type="button"
                onClick={() => setShowComments((v) => !v)}
                className="hover:underline"
              >
                {video.commentCount} {t(language, 'comment').toLowerCase()}
              </button>
            )}
            {video.shareCount > 0 && (
              <span>
                {video.shareCount} {t(language, 'share').toLowerCase()}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="mx-4 py-1 border-t border-black/10 dark:border-white/10 grid grid-cols-4 gap-1">
        <div
          className="relative"
          onMouseEnter={() => {
            if (pickerTimerRef.current) window.clearTimeout(pickerTimerRef.current);
            setPickerOpen(true);
          }}
          onMouseLeave={() => {
            pickerTimerRef.current = window.setTimeout(() => setPickerOpen(false), 220);
          }}
        >
          {pickerOpen && (
            <div className="absolute bottom-full left-0 mb-1.5 flex items-center gap-1 bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 rounded-full shadow-lg px-2 py-1.5 z-30">
              {REACTION_LIST.map((rt) => (
                <button
                  key={rt}
                  type="button"
                  aria-label={REACTION_META[rt].labelEn}
                  onClick={() => handleReact(rt)}
                  className="w-8 h-8 rounded-full hover:scale-125 transition-transform flex items-center justify-center text-xl"
                >
                  {REACTION_META[rt].emoji}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => handleReact(myReaction || 'like')}
            className={`w-full py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              myReaction
                ? REACTION_META[myReaction].colorClass
                : 'text-[#65676B] dark:text-[#B0B3B8]'
            }`}
          >
            {myReaction ? (
              <>
                <span>{REACTION_META[myReaction].emoji}</span>
                <span>
                  {language === 'bn'
                    ? REACTION_META[myReaction].labelBn
                    : REACTION_META[myReaction].labelEn}
                </span>
              </>
            ) : (
              <>
                <ThumbsUp className="w-4 h-4" />
                <span>{t(language, 'like')}</span>
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowComments((v) => !v)}
          className="w-full py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs sm:text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center justify-center gap-1.5 transition-colors"
        >
          <MessageSquare className="w-4 h-4" />
          <span>{t(language, 'comment')}</span>
        </button>

        <button
          type="button"
          disabled={savingBookmark}
          onClick={handleSaveToggle}
          className={`w-full py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            isSaved ? 'text-[#0866FF]' : 'text-[#65676B] dark:text-[#B0B3B8]'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
          <span>{isSaved ? 'Saved' : t(language, 'save')}</span>
        </button>

        <button
          type="button"
          disabled={sharing}
          onClick={handleShare}
          className="w-full py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs sm:text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
        >
          <Share2 className="w-4 h-4" />
          <span>{sharedDone ? 'Shared!' : sharing ? 'Sharing...' : t(language, 'share')}</span>
        </button>
      </div>

      {/* Comments Drawer */}
      {showComments && (
        <div className="px-4 pt-2 pb-3 border-t border-black/10 dark:border-white/10 space-y-2.5">
          {comments.length === 0 ? (
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] py-1">
              No comments yet. Start the conversation!
            </p>
          ) : (
            comments.map((c) => {
              const cAuthor = usersById[c.authorId];
              return (
                <div key={c.id} className="flex items-start gap-2">
                  <Link to={`/profile/${c.authorId}`}>
                    <Avatar
                      name={cAuthor?.name || c.authorName}
                      fileId={cAuthor?.avatarFileId ?? c.authorAvatarFileId}
                      size="xs"
                    />
                  </Link>
                  <div className="flex-1 min-w-0">
                    <div className="inline-block max-w-full rounded-2xl bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-1.5">
                      <Link
                        to={`/profile/${c.authorId}`}
                        className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] hover:underline block"
                      >
                        {cAuthor?.name || c.authorName}
                      </Link>
                      <p className="text-sm text-[#050505] dark:text-[#E4E6EB] break-words">
                        {c.text}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 px-2 mt-0.5 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                      <span>{formatRelativeTime(timestampToMs(c.createdAt), language)}</span>
                      {(c.authorId === profile?.uid || isAuthor) && (
                        <button
                          type="button"
                          onClick={() => deleteVideoComment(video.id, c.id)}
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

          <form onSubmit={handleCommentSubmit} className="flex items-center gap-2 pt-1">
            <Avatar name={profile?.name} fileId={profile?.avatarFileId} size="xs" />
            <div className="flex-1 flex items-center gap-2 bg-[#F0F2F5] dark:bg-[#3A3B3C] rounded-full px-3 py-1.5">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={t(language, 'writeComment')}
                maxLength={2000}
                className="flex-1 bg-transparent text-sm text-[#050505] dark:text-[#E4E6EB] placeholder-[#65676B] dark:placeholder-[#B0B3B8] focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingComment || !commentText.trim()}
                aria-label="Send comment"
                className="text-[#0866FF] disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}
    </article>
  );
}

export function WatchPage() {
  const { profile, authReady } = useAuth();
  const { language, acceptedFriendIds } = useApp();

  const [videos, setVideos] = useState<VideoItem[]>(() => getLocalVideos());
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'discover' | 'watchlist' | 'saved'>('discover');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDefaultKind, setModalDefaultKind] = useState<VideoKind>('watch');

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setVideos(mergeByIdSorted(snap.docs.map((d) => d.data() as VideoItem), getLocalVideos()));
        setLoading(false);
      },
      (err) => {
        console.warn('Watch videos listener offline, using local videos:', err);
        setVideos(getLocalVideos());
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
      (err) => console.warn('Saved videos listener offline:', err)
    );
    return unsub;
  }, [authReady, profile]);

  const reelHighlights = useMemo(
    () => videos.filter((v) => v.kind === 'reel').slice(0, 10),
    [videos]
  );

  const filteredVideos = useMemo(
    () =>
      filterWatchVideos(videos, {
        tab: activeTab,
        savedIds,
        friendIds: acceptedFriendIds,
        myUid: profile?.uid,
        category: selectedCategory,
        searchQuery,
      }),
    [videos, activeTab, savedIds, acceptedFriendIds, profile?.uid, selectedCategory, searchQuery]
  );

  function openUpload(kind: VideoKind) {
    setModalDefaultKind(kind);
    setModalOpen(true);
  }

  const navItems = [
    { id: 'discover' as const, label: 'Discover', icon: Compass },
    { id: 'watchlist' as const, label: t(language, 'watchlist'), icon: ListVideo },
    { id: 'saved' as const, label: t(language, 'savedVideos'), icon: Bookmark },
  ];

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 flex flex-col lg:flex-row gap-6">
      {/* Watch Sidebar */}
      <aside className="lg:w-[270px] shrink-0">
        <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-3 lg:sticky lg:top-[72px] space-y-2">
          <div className="flex items-center justify-between px-2 py-1">
            <h1 className="text-xl font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
              <Tv className="w-6 h-6 text-[#0866FF]" />
              {t(language, 'watch')}
            </h1>
          </div>

          {/* Search Bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search videos..."
              aria-label="Search videos"
              className="w-full h-9 pl-9 pr-3 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] placeholder-[#65676B] dark:placeholder-[#B0B3B8] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
            />
          </div>

          {/* Tabs */}
          <nav className="grid grid-cols-3 lg:grid-cols-1 gap-1 pt-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[#E7F3FF] text-[#0866FF] dark:bg-[#0866FF]/20'
                      : 'text-[#050505] dark:text-[#E4E6EB] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                  {item.id === 'saved' && savedIds.size > 0 && (
                    <span className="ml-auto text-xs font-bold tabular-nums opacity-80">
                      {savedIds.size}
                    </span>
                  )}
                </button>
              );
            })}

            <Link
              to="/reels"
              className="col-span-3 lg:col-span-1 flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold text-[#050505] dark:text-[#E4E6EB] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors"
            >
              <Film className="w-4 h-4 text-[#F33E58] shrink-0" />
              <span>{t(language, 'reels')}</span>
              <span className="ml-auto text-[11px] font-bold text-[#0866FF]">Open</span>
            </Link>
          </nav>

          {/* Upload CTAs */}
          <div className="pt-2 border-t border-black/10 dark:border-white/10 grid grid-cols-2 lg:grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => openUpload('watch')}
              className="w-full py-2.5 px-3 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              {t(language, 'uploadVideo')}
            </button>
            <button
              type="button"
              onClick={() => openUpload('reel')}
              className="w-full py-2 px-3 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] hover:bg-[#D8DADF] dark:hover:bg-[#4E4F50] text-[#050505] dark:text-[#E4E6EB] text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Clapperboard className="w-4 h-4 text-[#F33E58]" />
              {t(language, 'createReel')}
            </button>
          </div>

          {/* Sponsored Sidebar Ad */}
          <div className="hidden lg:block pt-3 border-t border-black/10 dark:border-white/10">
            <AdBanner format="300x250" className="w-full" />
          </div>
        </div>
      </aside>

      {/* Main Video Feed */}
      <div className="flex-1 max-w-3xl mx-auto w-full min-w-0">
        {/* Top Sponsored Banner */}
        <div className="mb-3">
          <div className="hidden sm:block">
            <AdBanner format="728x90" className="w-full" />
          </div>
          <div className="block sm:hidden">
            <AdBanner format="320x50" className="w-full" />
          </div>
        </div>

        {/* Category Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-3 mb-2">
          {CATEGORY_FILTERS.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#0866FF] text-white'
                    : 'bg-white dark:bg-[#242526] text-[#65676B] dark:text-[#B0B3B8] border border-black/10 dark:border-white/10 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* Reels Highlight Strip on Discover */}
        {activeTab === 'discover' && reelHighlights.length > 0 && !searchQuery.trim() && (
          <section className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 mb-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-extrabold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2">
                <Film className="w-5 h-5 text-[#F33E58]" />
                {t(language, 'reels')}
              </h2>
              <Link to="/reels" className="text-xs font-bold text-[#0866FF] hover:underline">
                Watch all Reels
              </Link>
            </div>
            <div className="flex gap-3 overflow-x-auto pb-1">
              {reelHighlights.map((reel) => (
                <Link
                  key={reel.id}
                  to={`/reels/${reel.id}`}
                  className="w-32 shrink-0 aspect-[9/16] rounded-xl overflow-hidden bg-black relative group border border-black/10 dark:border-white/10"
                >
                  {reel.thumbnailFileId ? (
                    <img
                      src={getMediaUrl(reel.thumbnailFileId)}
                      alt={reel.title || 'Reel preview'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                  ) : (
                    <video
                      src={getMediaUrl(reel.videoFileId)}
                      preload="metadata"
                      muted
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent p-2 flex flex-col justify-between">
                    <div className="self-end w-7 h-7 rounded-full bg-black/50 text-white flex items-center justify-center">
                      <Play className="w-3.5 h-3.5 fill-current" />
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-white line-clamp-1">
                        {reel.authorName}
                      </p>
                      <p className="text-[10px] text-white/80 tabular-nums">
                        {formatCompactCount(reel.viewCount)} views
                      </p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Video List */}
        {loading ? (
          <div className="space-y-4">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-72 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 animate-pulse"
              />
            ))}
          </div>
        ) : filteredVideos.length === 0 ? (
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-10 text-center">
            <Tv className="w-10 h-10 mx-auto text-[#0866FF] mb-2" />
            <p className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
              {activeTab === 'saved'
                ? 'No saved videos yet'
                : activeTab === 'watchlist'
                  ? 'Your Watchlist is empty'
                  : 'No videos found'}
            </p>
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1 max-w-md mx-auto">
              {activeTab === 'saved'
                ? 'Tap Save on any Watch video or Reel to bookmark it here.'
                : 'Upload an MP4 or WebM video directly to Telegram Channel storage and stream with HTTP Range seeking.'}
            </p>
            <button
              type="button"
              onClick={() => openUpload('watch')}
              className="mt-4 px-5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              {t(language, 'uploadVideo')}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredVideos.map((video, idx) => (
              <React.Fragment key={video.id}>
                <WatchVideoCard
                  video={video}
                  isSaved={savedIds.has(video.id)}
                  onDeleted={(id) => setVideos((prev) => prev.filter((item) => item.id !== id))}
                />
                {(idx + 1) % 3 === 0 && (
                  <div className="my-2">
                    <AdBanner format={idx % 2 === 0 ? 'native' : 'native_2'} />
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      <VideoUploadModal
        open={modalOpen}
        defaultKind={modalDefaultKind}
        onClose={() => setModalOpen(false)}
        onCreated={(created) =>
          setVideos((prev) => [created, ...prev.filter((item) => item.id !== created.id)])
        }
      />
    </div>
  );
}
