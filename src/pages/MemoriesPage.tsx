import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarHeart, Check, Clock, Share2, Sparkles } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { createPost, fetchMyMemoryPosts } from '../services/firestoreService';
import type { Post } from '../types/banglabook';
import {
  aggregateReactions,
  classifyUserMemories,
  getMediaUrl,
  MemoryEntry,
  timestampToMs,
} from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

function MemoryCard({
  entry,
  onShare,
  sharing,
  shared,
}: {
  entry: MemoryEntry<Post>;
  onShare: (post: Post) => void;
  sharing: boolean;
  shared: boolean;
}) {
  const { profile } = useAuth();
  const createdMs = timestampToMs(entry.post.createdAt);
  const formattedDate = createdMs
    ? new Date(createdMs).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : 'Recent post';
  const totalReactions = aggregateReactions(entry.post.reactionCounts).total;

  return (
    <article className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 overflow-hidden">
      <div className="px-4 py-2.5 bg-[#E7F3FF]/70 dark:bg-[#0866FF]/15 border-b border-black/5 dark:border-white/5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-[#0866FF]">
          <Clock className="w-4 h-4" />
          <span>{entry.badge}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-[#65676B] dark:text-[#B0B3B8]">{formattedDate}</span>
        </div>

        <button
          type="button"
          disabled={sharing || shared}
          onClick={() => onShare(entry.post)}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
            shared
              ? 'bg-[#31A24C]/15 text-[#31A24C]'
              : 'bg-[#0866FF] hover:bg-[#0756D6] text-white disabled:opacity-50'
          }`}
        >
          {shared ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>Shared to Feed</span>
            </>
          ) : (
            <>
              <Share2 className="w-3.5 h-3.5" />
              <span>{sharing ? 'Sharing...' : t('en', 'shareMemory')}</span>
            </>
          )}
        </button>
      </div>

      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2.5">
          <Avatar name={profile?.name || entry.post.authorName} fileId={profile?.avatarFileId} size="sm" />
          <div>
            <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
              {profile?.name || entry.post.authorName}
            </p>
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">{entry.post.audience}</p>
          </div>
        </div>

        {entry.post.text && (
          <p className="text-[15px] text-[#050505] dark:text-[#E4E6EB] whitespace-pre-wrap">
            {entry.post.text}
          </p>
        )}

        {entry.post.media && entry.post.media.length > 0 && (
          <div
            className={`grid gap-1 rounded-xl overflow-hidden ${
              entry.post.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
            }`}
          >
            {entry.post.media.map((m) =>
              m.type === 'video' ? (
                <video
                  key={m.fileId}
                  src={getMediaUrl(m.fileId)}
                  controls
                  className="w-full max-h-80 bg-black"
                />
              ) : m.type === 'audio' ? (
                <audio key={m.fileId} src={getMediaUrl(m.fileId)} controls className="w-full" />
              ) : (
                <img
                  key={m.fileId}
                  src={getMediaUrl(m.fileId)}
                  alt="Memory media"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-80 object-cover"
                />
              )
            )}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-[#65676B] dark:text-[#B0B3B8] pt-1 tabular-nums">
          <span>
            {totalReactions} reactions · {entry.post.commentCount || 0} comments
          </span>
          {shared && (
            <Link to="/" className="text-[#0866FF] font-semibold hover:underline">
              View on News Feed
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

export function MemoriesPage() {
  const { profile, authReady } = useAuth();
  const { language } = useApp();

  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [sharedIds, setSharedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!authReady || !profile) return;
    let cancelled = false;
    setLoading(true);
    fetchMyMemoryPosts(profile.uid)
      .then((list) => {
        if (!cancelled) setPosts(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, profile]);

  const { onThisDay, highlights } = useMemo(() => classifyUserMemories(posts), [posts]);

  async function handleShareMemory(post: Post) {
    if (!profile || sharingId) return;
    setSharingId(post.id);
    try {
      await createPost({
        author: profile,
        text: 'Sharing a memory from Banglabook',
        media: [],
        audience: 'Public',
        sharedPost: post,
      });
      setSharedIds((prev) => ({ ...prev, [post.id]: true }));
    } finally {
      setSharingId(null);
    }
  }

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-5 space-y-5">
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
            <CalendarHeart className="w-6 h-6 text-[#0866FF]" />
            {t(language, 'memories')}
          </h1>
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">
            Look back at posts you shared on this day in past weeks, months, and years, plus your top highlights.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5 animate-pulse space-y-3"
            >
              <div className="h-4 w-40 bg-[#E4E6EB] dark:bg-[#3A3B3C] rounded" />
              <div className="h-20 bg-[#E4E6EB] dark:bg-[#3A3B3C] rounded-lg" />
            </div>
          ))}
        </div>
      ) : onThisDay.length === 0 && highlights.length === 0 ? (
        <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-10 text-center">
          <CalendarHeart className="w-10 h-10 mx-auto text-[#0866FF] mb-2" />
          <p className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
            No memories yet
          </p>
          <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
            Share posts and photos on Banglabook to revisit your favorite moments here.
          </p>
          <Link
            to="/"
            className="inline-block mt-4 px-4 py-2 rounded-lg bg-[#0866FF] text-white text-xs font-semibold"
          >
            Create a Post
          </Link>
        </div>
      ) : (
        <>
          {onThisDay.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1.5">
                <CalendarHeart className="w-4 h-4 text-[#0866FF]" />
                On This Day
              </h2>
              {onThisDay.map((entry) => (
                <MemoryCard
                  key={entry.post.id}
                  entry={entry}
                  onShare={handleShareMemory}
                  sharing={sharingId === entry.post.id}
                  shared={Boolean(sharedIds[entry.post.id])}
                />
              ))}
            </section>
          )}

          {highlights.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#F59E0B]" />
                Recent Highlights
              </h2>
              {highlights.map((entry) => (
                <MemoryCard
                  key={entry.post.id}
                  entry={entry}
                  onShare={handleShareMemory}
                  sharing={sharingId === entry.post.id}
                  shared={Boolean(sharedIds[entry.post.id])}
                />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
