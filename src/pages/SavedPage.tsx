import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  ExternalLink,
  FolderOpen,
  ShoppingBag,
  Trash2,
  Tv,
  FileText,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import {
  removeSavedItem,
  toggleSavedItem,
  toggleSavedVideo,
  updateSavedItemCollection,
} from '../services/firestoreService';
import type { SavedItem, SavedItemType, SavedVideo, VideoItem } from '../types/banglabook';
import { formatRelativeTime, getMediaUrl, timestampToMs } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

const DEFAULT_COLLECTIONS = ['Favorites', 'Watch Later', 'Shopping', 'General'];

export function SavedPage() {
  const { profile, authReady } = useAuth();
  const { language, savedItems } = useApp();

  const [savedVideos, setSavedVideos] = useState<SavedVideo[]>([]);
  const [videosById, setVideosById] = useState<Record<string, VideoItem>>({});
  const [typeFilter, setTypeFilter] = useState<'all' | SavedItemType>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('All');

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsubSavedVid = onSnapshot(
      query(collection(db, 'users', profile.uid, 'saved_videos'), limit(100)),
      (snap) => setSavedVideos(snap.docs.map((d) => d.data() as SavedVideo)),
      () => setSavedVideos([])
    );
    const unsubVideos = onSnapshot(
      query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) => {
        const map: Record<string, VideoItem> = {};
        for (const d of snap.docs) {
          const v = d.data() as VideoItem;
          map[v.id] = v;
        }
        setVideosById(map);
      },
      () => setVideosById({})
    );
    return () => {
      unsubSavedVid();
      unsubVideos();
    };
  }, [authReady, profile]);

  const unifiedSaved = useMemo(() => {
    const byKey = new Map<string, SavedItem & { _fromLegacyVideo?: boolean }>();
    for (const s of savedItems) {
      byKey.set(s.id, s);
    }
    for (const sv of savedVideos) {
      const key = `video_${sv.videoId}`;
      if (!byKey.has(key)) {
        const vid = videosById[sv.videoId];
        if (vid) {
          byKey.set(key, {
            id: key,
            itemId: vid.id,
            itemType: 'video',
            collectionName: 'Watch Later',
            title: vid.title || vid.caption || `${vid.authorName}'s video`,
            subtitle: `${vid.authorName} · ${vid.kind === 'reel' ? 'Reel' : 'Watch'}`,
            mediaFileId: vid.thumbnailFileId,
            authorName: vid.authorName,
            sourceUrl: vid.kind === 'reel' ? `/reels/${vid.id}` : '/watch',
            savedAt: sv.savedAt,
            _fromLegacyVideo: true,
          });
        }
      }
    }
    return Array.from(byKey.values()).sort(
      (a, b) => timestampToMs(b.savedAt) - timestampToMs(a.savedAt)
    );
  }, [savedItems, savedVideos, videosById]);

  const collectionNames = useMemo(() => {
    const set = new Set<string>(DEFAULT_COLLECTIONS);
    for (const item of unifiedSaved) {
      if (item.collectionName) set.add(item.collectionName);
    }
    return ['All', ...Array.from(set)];
  }, [unifiedSaved]);

  const filtered = useMemo(() => {
    return unifiedSaved.filter((item) => {
      if (typeFilter !== 'all' && item.itemType !== typeFilter) return false;
      if (collectionFilter !== 'All' && item.collectionName !== collectionFilter) return false;
      return true;
    });
  }, [unifiedSaved, typeFilter, collectionFilter]);

  async function handleCollectionChange(
    item: SavedItem & { _fromLegacyVideo?: boolean },
    nextCollection: string
  ) {
    if (!profile) return;
    if (item._fromLegacyVideo) {
      await toggleSavedItem(
        profile.uid,
        {
          itemId: item.itemId,
          itemType: 'video',
          collectionName: nextCollection,
          title: item.title,
          subtitle: item.subtitle,
          mediaFileId: item.mediaFileId,
          authorName: item.authorName,
          sourceUrl: item.sourceUrl,
        },
        false
      );
      return;
    }
    await updateSavedItemCollection(profile.uid, item.id, nextCollection);
  }

  async function handleRemove(item: SavedItem & { _fromLegacyVideo?: boolean }) {
    if (!profile) return;
    if (item.itemType === 'video') {
      await toggleSavedVideo(profile.uid, item.itemId, true);
    }
    if (!item._fromLegacyVideo) {
      await removeSavedItem(profile.uid, item);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
            <Bookmark className="w-6 h-6 text-[#0866FF]" />
            {t(language, 'saved')}
          </h1>
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
            Your bookmarked Feed posts, Watch videos, and Marketplace listings
          </p>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'post', label: 'Posts' },
              { id: 'video', label: 'Videos' },
              { id: 'listing', label: 'Marketplace' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                typeFilter === tab.id
                  ? 'bg-[#0866FF] text-white'
                  : 'bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 text-[#050505] dark:text-[#E4E6EB]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Collection Filters */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-3 mb-4 border-b border-black/10 dark:border-white/10">
        <FolderOpen className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] shrink-0 mr-1" />
        {collectionNames.map((col) => (
          <button
            key={col}
            type="button"
            onClick={() => setCollectionFilter(col)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
              collectionFilter === col
                ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF]'
                : 'text-[#65676B] dark:text-[#B0B3B8] hover:bg-white dark:hover:bg-[#242526]'
            }`}
          >
            {col === 'All' ? 'All Collections' : col}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-10 text-center">
          <Bookmark className="w-10 h-10 mx-auto text-[#0866FF] mb-2" />
          <p className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
            No saved items in this view
          </p>
          <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
            Tap the bookmark icon on any News Feed post, Watch video, or Marketplace listing to save it here.
          </p>
          <div className="flex flex-wrap justify-center gap-2 mt-4">
            <Link
              to="/"
              className="px-4 py-2 rounded-lg bg-[#0866FF] text-white text-xs font-semibold"
            >
              Browse Feed
            </Link>
            <Link
              to="/marketplace"
              className="px-4 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB] text-xs font-semibold"
            >
              Explore Marketplace
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-3.5 flex flex-col sm:flex-row sm:items-center gap-3.5"
            >
              <Link
                to={item.sourceUrl}
                className="w-full sm:w-32 h-28 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] overflow-hidden flex items-center justify-center shrink-0"
              >
                {item.mediaFileId ? (
                  <img
                    src={getMediaUrl(item.mediaFileId)}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : item.itemType === 'listing' ? (
                  <ShoppingBag className="w-8 h-8 text-[#65676B] dark:text-[#B0B3B8]" />
                ) : item.itemType === 'video' ? (
                  <Tv className="w-8 h-8 text-[#65676B] dark:text-[#B0B3B8]" />
                ) : (
                  <FileText className="w-8 h-8 text-[#65676B] dark:text-[#B0B3B8]" />
                )}
              </Link>

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0866FF]">
                  <span className="capitalize">{item.itemType}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Saved {formatRelativeTime(timestampToMs(item.savedAt), language)}
                  </span>
                </div>

                <Link
                  to={item.sourceUrl}
                  className="text-base font-bold text-[#050505] dark:text-[#E4E6EB] hover:underline line-clamp-2 block"
                >
                  {item.title}
                </Link>

                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                  {item.priceText ? (
                    <span className="font-bold text-[#050505] dark:text-[#E4E6EB] tabular-nums mr-1.5">
                      {item.priceText}
                    </span>
                  ) : null}
                  {item.subtitle}
                </p>
              </div>

              <div className="flex flex-wrap sm:flex-col items-stretch sm:items-end justify-between gap-2 shrink-0">
                <select
                  aria-label={`Collection for ${item.title}`}
                  value={item.collectionName || 'Favorites'}
                  onChange={(e) => void handleCollectionChange(item, e.target.value)}
                  className="h-8 px-2.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                >
                  {DEFAULT_COLLECTIONS.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1.5">
                  <Link
                    to={item.sourceUrl}
                    className="h-8 px-3 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                  <button
                    type="button"
                    aria-label={`Remove ${item.title} from Saved`}
                    onClick={() => void handleRemove(item)}
                    className="h-8 px-2.5 rounded-lg bg-[#E41E3F]/10 text-[#E41E3F] text-xs font-semibold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="sr-only sm:not-sr-only">Remove</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
