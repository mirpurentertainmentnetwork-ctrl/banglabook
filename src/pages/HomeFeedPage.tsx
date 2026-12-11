import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Bookmark,
  CalendarHeart,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Flag,
  History,
  MessageCircle,
  Mic,
  Radio,
  Settings,
  ShoppingBag,
  Sparkles,
  Star,
  Tv,
  Users,
  UsersRound,
  Video,
} from 'lucide-react';
import { collection, getDocs, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { AdBanner } from '../components/AdBanner';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';
import { PostComposer } from '../components/PostComposer';
import { StoriesBar } from '../components/StoriesBar';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import type { LiveStreamItem, Post } from '../types/banglabook';
import { canViewPost, isPostPublishedNow, timestampToMs } from '../utils/banglabookLogic';
import { getLocalPosts, mergeByIdSorted } from '../utils/localCache';
import { t } from '../utils/i18n';

export function HomeFeedPage() {
  const { profile, authReady } = useAuth();
  const { language, allUsers, acceptedFriendIds, openChatWithUser } = useApp();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [publicPosts, setPublicPosts] = useState<Post[]>(() =>
    getLocalPosts().filter((p) => p.audience === 'Public')
  );
  const [extraPosts, setExtraPosts] = useState<Post[]>(() =>
    getLocalPosts().filter((p) => p.audience !== 'Public')
  );
  const [liveStreams, setLiveStreams] = useState<LiveStreamItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady || !profile) return;
    setLoading(true);
    const unsub = onSnapshot(
      query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        const remote = snap.docs.map((d) => d.data() as Post);
        const localPub = getLocalPosts().filter((p) => p.audience === 'Public');
        setPublicPosts(mergeByIdSorted(remote, localPub));
        setLoading(false);
      },
      (err) => {
        console.warn('Public feed listener offline, displaying local posts:', err);
        setPublicPosts(getLocalPosts().filter((p) => p.audience === 'Public'));
        setLoading(false);
      }
    );
    return unsub;
  }, [authReady, profile]);

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(collection(db, 'live_streams'), orderBy('createdAt', 'desc'), limit(15)),
      (snap) => {
        const items = snap.docs
          .map((d) => d.data() as LiveStreamItem)
          .filter((s) => s.status === 'live');
        setLiveStreams(items);
      },
      () => setLiveStreams([])
    );
    return unsub;
  }, [authReady, profile]);

  // Fetch user's own private/friends posts + accepted friends' friends_posts
  useEffect(() => {
    if (!authReady || !profile) return;
    let cancelled = false;

    async function loadScopedPosts() {
      if (!profile) return;
      const queries = [
        getDocs(query(collection(db, 'users', profile.uid, 'friends_posts'), orderBy('createdAt', 'desc'), limit(20))),
        getDocs(query(collection(db, 'users', profile.uid, 'private_posts'), orderBy('createdAt', 'desc'), limit(20))),
      ];
      const friendList = Array.from(acceptedFriendIds).slice(0, 10);
      for (const fUid of friendList) {
        queries.push(
          getDocs(query(collection(db, 'users', fUid, 'friends_posts'), orderBy('createdAt', 'desc'), limit(15)))
        );
      }

      try {
        const snaps = await Promise.all(queries);
        if (cancelled) return;
        const collected: Post[] = [];
        for (const s of snaps) {
          for (const d of s.docs) {
            collected.push(d.data() as Post);
          }
        }
        setExtraPosts(collected);
      } catch {
        // Ignore individual scoped reads if friendship changed mid-flight
      }
    }

    void loadScopedPosts();
    return () => {
      cancelled = true;
    };
  }, [authReady, profile, acceptedFriendIds]);

  const mergedFeed = useMemo(() => {
    const localAll = getLocalPosts();
    const combined = mergeByIdSorted([...publicPosts, ...extraPosts], localAll);
    return combined.filter(
      (p) =>
        canViewPost(p, profile?.uid, acceptedFriendIds) &&
        isPostPublishedNow(p, profile?.uid)
    );
  }, [publicPosts, extraPosts, profile?.uid, acceptedFriendIds]);

  const contactUsers = useMemo(() => {
    if (!profile) return [];
    const others = allUsers.filter((u) => u.uid !== profile.uid);
    // Friends first, then other registered members
    return others.sort((a, b) => {
      const aFriend = acceptedFriendIds.has(a.uid) ? 1 : 0;
      const bFriend = acceptedFriendIds.has(b.uid) ? 1 : 0;
      return bFriend - aFriend;
    });
  }, [allUsers, profile, acceptedFriendIds]);

  const shortcuts = [
    { to: '/friends', label: t(language, 'friends'), icon: Users, color: 'text-[#0866FF]' },
    { to: '/live', label: 'Banglabook Live', icon: Radio, color: 'text-[#F33E58]' },
    { to: '/rooms', label: 'Video Rooms', icon: Video, color: 'text-[#8B5CF6]' },
    { to: '/audio-rooms', label: 'Audio Rooms', icon: Mic, color: 'text-[#10B981]' },
    { to: '/ai-talk', label: 'Banglabook AI Talk', icon: Sparkles, color: 'text-[#0866FF]' },
    { to: '/watch', label: t(language, 'watch'), icon: Tv, color: 'text-[#0866FF]' },
    { to: '/reels', label: t(language, 'reels'), icon: Clapperboard, color: 'text-[#F33E58]' },
    { to: '/marketplace', label: t(language, 'marketplace'), icon: ShoppingBag, color: 'text-[#0866FF]' },
    { to: '/groups', label: t(language, 'groups'), icon: UsersRound, color: 'text-[#0866FF]' },
    { to: '/pages', label: t(language, 'pages'), icon: Flag, color: 'text-[#F59E0B]' },
    { to: '/saved', label: t(language, 'saved'), icon: Bookmark, color: 'text-[#9333EA]' },
    { to: '/memories', label: t(language, 'memories'), icon: CalendarHeart, color: 'text-[#0866FF]' },
    { to: '/archive', label: 'Story Archive', icon: History, color: 'text-[#0EA5E9]' },
    { to: '/monetization', label: 'Stars & Earnings', icon: Star, color: 'text-[#F59E0B]' },
    { to: '/messages', label: t(language, 'messenger'), icon: MessageCircle, color: 'text-[#0866FF]' },
    { to: '/notifications', label: t(language, 'notifications'), icon: Bell, color: 'text-[#F33E58]' },
    { to: '/settings', label: t(language, 'settings'), icon: Settings, color: 'text-[#65676B]' },
  ];

  return (
    <div className="max-w-[1440px] mx-auto px-2 sm:px-4 pt-4 flex justify-between gap-4">
      {/* Left Collapsible Shortcuts Sidebar */}
      <aside
        aria-label={t(language, 'shortcuts')}
        className={`hidden lg:block shrink-0 transition-all duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-[280px]'
        }`}
      >
        <div className="sticky top-[72px] space-y-1">
          <div className="flex items-center justify-between px-2 pb-1">
            {!sidebarCollapsed && (
              <span className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                {t(language, 'shortcuts')}
              </span>
            )}
            <button
              type="button"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="w-7 h-7 rounded-full hover:bg-[#E4E6EB] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#65676B] dark:text-[#B0B3B8]"
            >
              {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          </div>

          {profile && (
            <Link
              to={`/profile/${profile.uid}`}
              className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-[#E4E6EB] dark:hover:bg-[#3A3B3C] transition-colors"
            >
              <Avatar name={profile.name} fileId={profile.avatarFileId} size="sm" />
              {!sidebarCollapsed && (
                <span className="text-sm font-semibold text-[#050505] dark:text-[#E4E6EB] truncate">
                  {profile.name}
                </span>
              )}
            </Link>
          )}

          {shortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                title={item.label}
                className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-[#E4E6EB] dark:hover:bg-[#3A3B3C] transition-colors"
              >
                <div className="w-9 h-9 rounded-full bg-[#E4E6EB]/70 dark:bg-[#3A3B3C] flex items-center justify-center shrink-0">
                  <Icon className={`w-5 h-5 ${item.color}`} />
                </div>
                {!sidebarCollapsed && (
                  <span className="text-sm font-medium text-[#050505] dark:text-[#E4E6EB] truncate">
                    {item.label}
                  </span>
                )}
              </Link>
            );
          })}
          {!sidebarCollapsed && (
            <div className="pt-3">
              <AdBanner format="smartlink" />
            </div>
          )}
        </div>
      </aside>

      {/* Center News Feed */}
      <div className="flex-1 max-w-[680px] mx-auto min-w-0">
        {liveStreams.length > 0 && (
          <section
            aria-label="Live broadcasts"
            className="mb-4 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-3"
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E41E3F] text-white text-[11px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  LIVE NOW
                </span>
                <span className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  {liveStreams.length} active {liveStreams.length === 1 ? 'stream' : 'streams'}
                </span>
              </div>
              <Link to="/live" className="text-xs font-semibold text-[#0866FF] hover:underline">
                Go Live
              </Link>
            </div>
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
              {liveStreams.map((stream) => (
                <Link
                  key={stream.id}
                  to={`/live/${stream.id}`}
                  className="shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C] hover:bg-[#E4E6EB] dark:hover:bg-[#4E4F50] border border-[#E41E3F]/30 transition-colors max-w-[230px]"
                >
                  <Avatar name={stream.pageName || stream.hostName} fileId={stream.hostAvatarFileId} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
                      {stream.title}
                    </p>
                    <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] truncate">
                      {stream.pageName || stream.hostName} · {stream.viewerCount} watching
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <StoriesBar />
        <PostComposer
          onPostCreated={(created) => {
            if (created.audience === 'Public') {
              setPublicPosts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
            } else {
              setExtraPosts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
            }
          }}
        />

        {/* Visible Sponsored Leaderboard / Mobile Banner */}
        <div className="my-3 hidden sm:block">
          <AdBanner format="728x90" />
        </div>
        <div className="my-3 sm:hidden">
          <AdBanner format="320x50" />
        </div>

        {loading ? (
          <div className="space-y-4">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 animate-pulse space-y-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-3.5 w-36 bg-[#E4E6EB] dark:bg-[#3A3B3C] rounded" />
                    <div className="h-2.5 w-20 bg-[#E4E6EB] dark:bg-[#3A3B3C] rounded" />
                  </div>
                </div>
                <div className="h-16 bg-[#E4E6EB] dark:bg-[#3A3B3C] rounded-lg" />
              </div>
            ))}
          </div>
        ) : mergedFeed.length === 0 ? (
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-8 text-center">
            <p className="text-base font-semibold text-[#050505] dark:text-[#E4E6EB]">
              {t(language, 'noPostsYet')}
            </p>
            <Link
              to="/friends"
              className="inline-block mt-3 px-4 py-2 rounded-lg bg-[#0866FF] text-white text-sm font-semibold hover:bg-[#0756D6]"
            >
              Find Friends
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {mergedFeed.map((post, idx) => (
              <React.Fragment key={post.id}>
                <PostCard
                  post={post}
                  onDeleted={(id) => {
                    setPublicPosts((prev) => prev.filter((p) => p.id !== id));
                    setExtraPosts((prev) => prev.filter((p) => p.id !== id));
                  }}
                  onUpdated={(updated) => {
                    setExtraPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                  }}
                />
                {/* Every 2 posts, show a guaranteed high-conversion smartlink sponsored feed card */}
                {idx % 2 === 0 && (
                  <div className="my-3">
                    <AdBanner format="smartlink" />
                  </div>
                )}
                {/* Every 3 posts, display high-visibility native sponsored ad */}
                {idx % 3 === 2 && (
                  <div className="my-4">
                    <AdBanner format={idx % 6 === 2 ? 'native' : 'native_2'} />
                  </div>
                )}
              </React.Fragment>
            ))}
            {/* Infinite Feed Filler / Extra Sponsored Showcase Cards */}
            <div className="my-4 space-y-4">
              <AdBanner format="smartlink" />
              <AdBanner format="native" />
              <AdBanner format="300x250" />
            </div>
          </div>
        )}
      </div>

      {/* Right Contacts Online Status List & Sponsored Box */}
      <aside aria-label={t(language, 'contacts')} className="hidden xl:block w-[280px] shrink-0">
        <div className="sticky top-[72px] space-y-3">
          <div className="flex items-center justify-between px-2">
            <h2 className="text-sm font-bold text-[#65676B] dark:text-[#B0B3B8]">
              {t(language, 'contacts')}
            </h2>
            <Link to="/messages" className="text-xs font-semibold text-[#0866FF] hover:underline">
              Messenger
            </Link>
          </div>

          {contactUsers.length === 0 ? (
            <p className="px-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              Invite friends to Banglabook to start chatting.
            </p>
          ) : (
            <div className="space-y-0.5 max-h-[300px] overflow-y-auto">
              {contactUsers.map((u) => {
                const activeMs = timestampToMs(u.lastActiveAt);
                const isOnline = activeMs > 0 && Date.now() - activeMs < 15 * 60 * 1000;
                return (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => openChatWithUser(u.uid)}
                    className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-[#E4E6EB] dark:hover:bg-[#3A3B3C] text-left transition-colors"
                  >
                    <Avatar name={u.name} fileId={u.avatarFileId} size="sm" online={isOnline} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#050505] dark:text-[#E4E6EB] truncate flex items-center gap-1">
                        <span className="truncate">{u.name}</span>
                        {u.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Right Sidebar Sponsored 300x250 Ad */}
          <div className="pt-2">
            <AdBanner format="300x250" />
          </div>
        </div>
      </aside>
    </div>
  );
}
