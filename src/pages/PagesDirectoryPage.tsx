import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Flag,
  Heart,
  ImagePlus,
  Plus,
  Radio,
  Search,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { getLocalPages, mergeByIdSorted } from '../utils/localCache';
import { Avatar } from '../components/Avatar';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadMediaFile } from '../services/api';
import {
  createBanglabookPage,
  createPagePost,
  deletePagePost,
  toggleFollowPage,
} from '../services/firestoreService';
import type { BanglabookPage, MediaAttachment, PagePost } from '../types/banglabook';
import { formatRelativeTime, getMediaUrl, timestampToMs } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

const PAGE_CATEGORIES = ['All', 'Business', 'Creator', 'Community'] as const;

export function PagesDirectoryPage() {
  const { pageId: routePageId } = useParams<{ pageId?: string }>();
  const { profile, authReady } = useAuth();
  const { language } = useApp();

  const [pages, setPages] = useState<BanglabookPage[]>(() => getLocalPages());
  const [selectedPageId, setSelectedPageId] = useState<string>(
    routePageId || getLocalPages()[0]?.id || ''
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [pagePosts, setPagePosts] = useState<PagePost[]>([]);

  // Composer state for Page Owner
  const [postText, setPostText] = useState('');
  const [postPhotos, setPostPhotos] = useState<File[]>([]);
  const [publishingPost, setPublishingPost] = useState(false);

  // Create Page modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [pageName, setPageName] = useState('');
  const [pageCategory, setPageCategory] = useState<'Business' | 'Creator' | 'Community'>('Business');
  const [pageBio, setPageBio] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(collection(db, 'pages'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        const list = mergeByIdSorted(
          snap.docs.map((d) => d.data() as BanglabookPage),
          getLocalPages()
        );
        setPages(list);
        setSelectedPageId((prev) => {
          if (routePageId && list.some((p) => p.id === routePageId)) return routePageId;
          if (prev && list.some((p) => p.id === prev)) return prev;
          return list[0]?.id || '';
        });
      },
      (err) => {
        console.warn('Pages listener offline, using local pages:', err);
        const local = getLocalPages();
        setPages(local);
        setSelectedPageId((prev) => prev || local[0]?.id || '');
      }
    );
    return unsub;
  }, [authReady, profile, routePageId]);

  useEffect(() => {
    if (routePageId) {
      setSelectedPageId(routePageId);
    }
  }, [routePageId]);

  const filteredPages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pages.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.bio.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [pages, categoryFilter, search]);

  const activePage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) || null,
    [pages, selectedPageId]
  );

  // Follow status listener
  useEffect(() => {
    if (!authReady || !profile || !activePage) {
      setIsFollowing(false);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'pages', activePage.id, 'followers', profile.uid),
      (snap) => setIsFollowing(snap.exists()),
      () => setIsFollowing(false)
    );
    return unsub;
  }, [authReady, profile, activePage]);

  // Page posts listener
  useEffect(() => {
    if (!authReady || !profile || !activePage) {
      setPagePosts([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'pages', activePage.id, 'posts'), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => setPagePosts(snap.docs.map((d) => d.data() as PagePost)),
      (err) => console.warn('Page posts listener offline:', err)
    );
    return unsub;
  }, [authReady, profile, activePage]);

  async function handleCreatePage(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !pageName.trim()) return;
    setCreateError('');
    setCreating(true);
    try {
      let avatarMedia: MediaAttachment | undefined;
      let coverMedia: MediaAttachment | undefined;
      if (avatarFile) {
        avatarMedia = await uploadMediaFile(avatarFile, 'page');
      }
      if (coverFile) {
        coverMedia = await uploadMediaFile(coverFile, 'page');
      }
      const created = await createBanglabookPage({
        owner: profile,
        name: pageName,
        category: pageCategory,
        bio: pageBio,
        avatarMedia,
        coverMedia,
      });
      setPages((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      setCreateOpen(false);
      setPageName('');
      setPageBio('');
      setAvatarFile(null);
      setCoverFile(null);
      setSelectedPageId(created.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create page.');
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleFollow() {
    if (!profile || !activePage || followBusy) return;
    setFollowBusy(true);
    try {
      await toggleFollowPage(activePage.id, profile, isFollowing);
    } finally {
      setFollowBusy(false);
    }
  }

  async function handlePublishPagePost(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !activePage || (!postText.trim() && postPhotos.length === 0)) return;
    setPublishingPost(true);
    try {
      const uploaded: MediaAttachment[] = [];
      for (const f of postPhotos.slice(0, 4)) {
        const res = await uploadMediaFile(f, 'page');
        uploaded.push(res);
      }
      const createdPost = await createPagePost({
        page: activePage,
        authorId: profile.uid,
        text: postText,
        media: uploaded,
      });
      setPagePosts((prev) => [createdPost, ...prev.filter((p) => p.id !== createdPost.id)]);
      setPostText('');
      setPostPhotos([]);
    } finally {
      setPublishingPost(false);
    }
  }

  const isOwner = Boolean(profile && activePage && activePage.ownerId === profile.uid);

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Directory */}
        <div className="lg:col-span-4 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
              <Flag className="w-5 h-5 text-[#0866FF]" />
              {t(language, 'pages')}
            </h1>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              {t(language, 'createPage')}
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Pages..."
              className="w-full h-9 pl-9 pr-3 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {PAGE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'bg-[#0866FF] text-white'
                    : 'bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[#65676B] dark:text-[#B0B3B8]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {filteredPages.length === 0 ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-6 text-center">
              No Banglabook Pages found yet.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[520px] overflow-y-auto">
              {filteredPages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPageId(p.id)}
                  className={`w-full p-2.5 rounded-xl text-left border flex items-center gap-3 transition-colors ${
                    activePage?.id === p.id
                      ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 border-[#0866FF]/30'
                      : 'border-black/5 dark:border-white/5 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  <Avatar name={p.name} fileId={p.avatarFileId} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate flex items-center gap-1">
                      <span className="truncate">{p.name}</span>
                      {p.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
                    </p>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate tabular-nums">
                      {p.category} · {p.followerCount} followers
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Active Page View */}
        <div className="lg:col-span-8 space-y-4">
          {!activePage ? (
            <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-10 text-center">
              <Flag className="w-10 h-10 mx-auto text-[#0866FF] mb-2" />
              <p className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                Discover or create a Banglabook Page
              </p>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">
                Launch a Business, Creator, or Community page and share updates with followers.
              </p>
            </div>
          ) : (
            <>
              {/* Page Banner & Profile Header */}
              <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 overflow-hidden">
                <div className="h-44 sm:h-52 bg-gradient-to-r from-[#0866FF] via-[#2563EB] to-[#0EA5E9] relative overflow-hidden">
                  {activePage.coverFileId && (
                    <img
                      src={getMediaUrl(activePage.coverFileId)}
                      alt={`${activePage.name} cover`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <div className="px-4 sm:px-6 pb-5">
                  <div className="flex flex-wrap items-end justify-between gap-4 -mt-10 relative z-10">
                    <div className="flex items-end gap-3.5">
                      <div className="rounded-full ring-4 ring-white dark:ring-[#242526] bg-white dark:bg-[#242526]">
                        <Avatar name={activePage.name} fileId={activePage.avatarFileId} size="xl" />
                      </div>
                      <div className="pt-10">
                        <h2 className="text-xl sm:text-2xl font-extrabold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-1.5">
                          <span>{activePage.name}</span>
                          {activePage.isVerified && <VerifiedBadge className="w-5 h-5" />}
                        </h2>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] tabular-nums">
                          {activePage.category} · {activePage.followerCount}{' '}
                          {activePage.followerCount === 1 ? 'follower' : 'followers'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isOwner && (
                        <Link
                          to={`/live?pageId=${activePage.id}`}
                          className="px-3.5 py-2 rounded-lg bg-[#E41E3F] hover:bg-[#c81835] text-white text-sm font-semibold flex items-center gap-1.5"
                        >
                          <Radio className="w-4 h-4" />
                          <span>Go Live as Page</span>
                        </Link>
                      )}
                      <button
                        type="button"
                        disabled={followBusy}
                        onClick={handleToggleFollow}
                        className={`px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5 transition-colors ${
                          isFollowing
                            ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF]'
                            : 'bg-[#0866FF] hover:bg-[#0756D6] text-white'
                        }`}
                      >
                        {isFollowing ? (
                          <>
                            <Heart className="w-4 h-4 fill-current" />
                            <span>Following</span>
                          </>
                        ) : (
                          <>
                            <ThumbsUp className="w-4 h-4" />
                            <span>Like &amp; Follow Page</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {activePage.bio && (
                    <p className="text-sm text-[#050505] dark:text-[#E4E6EB] mt-4">
                      {activePage.bio}
                    </p>
                  )}
                </div>
              </div>

              {/* Publish as Page (Owner only) */}
              {isOwner && (
                <form
                  onSubmit={handlePublishPagePost}
                  className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0866FF]">
                    <Avatar name={activePage.name} fileId={activePage.avatarFileId} size="xs" />
                    <span>Publishing as {activePage.name}</span>
                  </div>
                  <textarea
                    rows={2}
                    value={postText}
                    onChange={(e) => setPostText(e.target.value)}
                    placeholder={`Share an update as ${activePage.name}...`}
                    className="w-full p-2.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                  />

                  {postPhotos.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {postPhotos.map((file, idx) => (
                        <div key={`${file.name}-${idx}`} className="relative w-16 h-16 rounded-lg overflow-hidden">
                          <img
                            src={URL.createObjectURL(file)}
                            alt={file.name}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            aria-label="Remove photo"
                            onClick={() => setPostPhotos((p) => p.filter((_, i) => i !== idx))}
                            className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] cursor-pointer">
                      <ImagePlus className="w-4 h-4 text-[#45BD62]" />
                      <span>Add photos</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="sr-only"
                        onChange={(e) => {
                          const picked = Array.from(e.target.files || []);
                          setPostPhotos((prev) => [...prev, ...picked].slice(0, 4));
                        }}
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={publishingPost || (!postText.trim() && postPhotos.length === 0)}
                      className="px-4 py-1.5 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {publishingPost ? 'Publishing...' : 'Publish Post'}
                    </button>
                  </div>
                </form>
              )}

              {/* Page Feed */}
              {pagePosts.length === 0 ? (
                <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-8 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                  No posts published on this Page yet.
                </div>
              ) : (
                pagePosts.map((pp) => (
                  <article
                    key={pp.id}
                    className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <Avatar
                          name={activePage.name}
                          fileId={activePage.avatarFileId ?? pp.pageAvatarFileId}
                          size="md"
                        />
                        <div>
                          <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-1">
                            <span>{activePage.name}</span>
                            {activePage.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
                          </p>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                            {formatRelativeTime(timestampToMs(pp.createdAt), language)}
                          </p>
                        </div>
                      </div>

                      {isOwner && (
                        <button
                          type="button"
                          aria-label="Delete page post"
                          onClick={() => void deletePagePost(activePage.id, pp)}
                          className="p-1.5 rounded-lg text-[#E41E3F] hover:bg-[#E41E3F]/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {pp.text && (
                      <p className="text-[15px] text-[#050505] dark:text-[#E4E6EB] whitespace-pre-wrap">
                        {pp.text}
                      </p>
                    )}

                    {pp.media && pp.media.length > 0 && (
                      <div
                        className={`grid gap-1 rounded-xl overflow-hidden ${
                          pp.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                        }`}
                      >
                        {pp.media.map((m) => (
                          <img
                            key={m.fileId}
                            src={getMediaUrl(m.fileId)}
                            alt={`Media by ${activePage.name}`}
                            referrerPolicy="no-referrer"
                            className="w-full max-h-96 object-cover"
                          />
                        ))}
                      </div>
                    )}
                  </article>
                ))
              )}
            </>
          )}
        </div>
      </div>

      {/* Create Page Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Banglabook Page"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
              <h2 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                Create Banglabook Page
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] flex items-center justify-center text-[#050505] dark:text-[#E4E6EB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePage} className="p-4 space-y-3 max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                  Page Name
                </label>
                <input
                  type="text"
                  value={pageName}
                  onChange={(e) => setPageName(e.target.value)}
                  placeholder="e.g., Dhaka Tech Hub"
                  required
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                  Category
                </label>
                <select
                  value={pageCategory}
                  onChange={(e) =>
                    setPageCategory(e.target.value as 'Business' | 'Creator' | 'Community')
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                >
                  <option value="Business">Business</option>
                  <option value="Creator">Creator</option>
                  <option value="Community">Community</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                  Bio / Description
                </label>
                <textarea
                  rows={3}
                  value={pageBio}
                  onChange={(e) => setPageBio(e.target.value)}
                  placeholder="Tell people what your Page does..."
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-dashed border-black/15 dark:border-white/15 cursor-pointer text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]">
                <ImagePlus className="w-4 h-4 text-[#0866FF]" />
                <span className="truncate">
                  {avatarFile ? `Avatar: ${avatarFile.name}` : 'Upload Page avatar (optional)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
                />
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-dashed border-black/15 dark:border-white/15 cursor-pointer text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]">
                <ImagePlus className="w-4 h-4 text-[#0866FF]" />
                <span className="truncate">
                  {coverFile ? `Cover: ${coverFile.name}` : 'Upload Page cover photo (optional)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                />
              </label>

              {createError && (
                <p className="text-xs text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
                  {createError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Page'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
