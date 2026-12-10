import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  Bell,
  Bookmark,
  CalendarHeart,
  Clapperboard,
  Flag,
  Globe,
  History,
  Home,
  LayoutGrid,
  LogOut,
  MessageCircle,
  Mic,
  Moon,
  Radio,
  Search,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Star,
  Sun,
  Tv,
  Users,
  UsersRound,
  Video,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchPublicPostsForSearch,
  markNotificationRead,
  searchPublicUsers,
} from '../services/firestoreService';
import type { Post, UserProfile } from '../types/banglabook';
import {
  formatRelativeTime,
  isBanglabookAdminEmail,
  matchesPostSearch,
  matchesUserSearch,
} from '../utils/banglabookLogic';
import { getLocalPosts } from '../utils/localCache';
import { t } from '../utils/i18n';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';
import { VerifiedBadge } from './VerifiedBadge';

export function TopNav() {
  const { firebaseUser, profile, logout } = useAuth();
  const {
    theme,
    setTheme,
    language,
    setLanguage,
    allUsers,
    notifications,
    unreadNotificationCount,
    conversations,
    unreadMessageCount,
    openChatWithUser,
    usersById,
  } = useApp();

  const location = useLocation();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchablePosts, setSearchablePosts] = useState<Post[]>(() => getLocalPosts());
  const [liveUserMatches, setLiveUserMatches] = useState<UserProfile[]>([]);
  const [openMenu, setOpenMenu] = useState<'grid' | 'messenger' | 'notifications' | 'account' | null>(null);

  const navRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setSearchFocused(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!searchFocused) return;
    let cancelled = false;
    fetchPublicPostsForSearch(60)
      .then((list) => {
        if (!cancelled) setSearchablePosts(list);
      })
      .catch(() => {
        // Ignore silent prefetch errors
      });
    return () => {
      cancelled = true;
    };
  }, [searchFocused]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!searchFocused || trimmed.length === 0) {
      setLiveUserMatches([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchPublicUsers(trimmed)
        .then((list) => {
          if (!cancelled) setLiveUserMatches(list);
        })
        .catch(() => undefined);
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, searchFocused]);

  const searchResults = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return { users: [], posts: [] };

    const userMap = new Map<string, UserProfile>();
    for (const u of allUsers) {
      if (u?.uid) userMap.set(u.uid, u);
    }
    for (const u of liveUserMatches) {
      if (u?.uid) userMap.set(u.uid, { ...(userMap.get(u.uid) || {}), ...u });
    }

    const matchedUsers = Array.from(userMap.values())
      .filter((u) => matchesUserSearch(u, trimmed))
      .slice(0, 6);

    const postMap = new Map<string, Post>();
    for (const p of searchablePosts) {
      if (p?.id) postMap.set(p.id, p);
    }
    for (const lp of getLocalPosts()) {
      if (lp?.id && !postMap.has(lp.id)) postMap.set(lp.id, lp);
    }

    const matchedPosts = Array.from(postMap.values())
      .filter((p) => matchesPostSearch(p, trimmed))
      .slice(0, 4);
    return { users: matchedUsers, posts: matchedPosts };
  }, [searchQuery, allUsers, liveUserMatches, searchablePosts]);

  const centerTabs = [
    { path: '/', label: t(language, 'home'), icon: Home },
    { path: '/friends', label: t(language, 'friends'), icon: Users },
    { path: '/watch', label: t(language, 'watch'), icon: Tv },
    { path: '/reels', label: t(language, 'reels'), icon: Clapperboard },
    { path: '/marketplace', label: t(language, 'marketplace'), icon: ShoppingBag },
    { path: '/groups', label: t(language, 'groups'), icon: UsersRound },
  ];

  return (
    <header
      ref={navRef}
      className="fixed top-0 inset-x-0 z-40 h-14 bg-white dark:bg-[#242526] border-b border-black/10 dark:border-white/10 shadow-xs px-3 sm:px-4 flex items-center justify-between gap-3"
    >
      {/* Left: Brand logo + Live Global Search */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1 md:flex-initial md:w-[300px]">
        <Link
          to="/"
          aria-label="Banglabook Home"
          className="w-10 h-10 rounded-full bg-[#0866FF] text-white flex items-center justify-center font-extrabold text-2xl tracking-tight shrink-0 shadow-xs hover:bg-[#0756D6] transition-colors"
        >
          b
        </Link>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = searchQuery.trim();
            setSearchFocused(false);
            navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
          }}
          className="relative flex-1 max-w-[240px]"
        >
          <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(language, 'searchPlaceholder')}
            aria-label={t(language, 'searchPlaceholder')}
            className="w-full h-10 pl-9 pr-3 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] placeholder-[#65676B] dark:placeholder-[#B0B3B8] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
          />

          {searchFocused && searchQuery.trim().length > 0 && (
            <div className="absolute left-0 mt-2 w-80 max-w-[90vw] bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-lg p-2 z-50">
              {searchResults.users.length === 0 && searchResults.posts.length === 0 ? (
                <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] p-3 text-center">
                  {t(language, 'noResults')} &ldquo;{searchQuery}&rdquo;
                </p>
              ) : (
                <div className="space-y-1 max-h-80 overflow-y-auto">
                  {searchResults.users.map((u) => (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => {
                        setSearchFocused(false);
                        setSearchQuery('');
                        navigate(`/profile/${u.uid}`);
                      }}
                      className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-left transition-colors"
                    >
                      <Avatar name={u.name} fileId={u.avatarFileId} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#050505] dark:text-[#E4E6EB] truncate">
                          {u.name}
                        </p>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                          @{u.username}
                        </p>
                      </div>
                    </button>
                  ))}
                  {searchResults.posts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSearchFocused(false);
                        setSearchQuery('');
                        navigate(`/profile/${p.authorId}`);
                      }}
                      className="w-full flex items-start gap-2.5 p-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-left transition-colors"
                    >
                      <Search className="w-4 h-4 mt-0.5 text-[#65676B] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] truncate">
                          {p.authorName}
                        </p>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] line-clamp-2">
                          {p.text}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <button
                type="submit"
                className="mt-1.5 w-full py-2 px-3 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-semibold flex items-center justify-center gap-1.5 hover:brightness-95"
              >
                <Search className="w-3.5 h-3.5" />
                {t(language, 'seeAllResults')} &ldquo;{searchQuery.trim()}&rdquo;
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Center: Primary navigation tabs */}
      <nav aria-label="Main navigation" className="hidden md:flex items-center justify-center gap-1 h-full flex-1 max-w-[660px]">
        {centerTabs.map((tab) => {
          const Icon = tab.icon;
          const active =
            tab.path === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(tab.path);
          return (
            <Link
              key={tab.path}
              to={tab.path}
              aria-label={tab.label}
              title={tab.label}
              className={`relative flex-1 max-w-[112px] h-full flex items-center justify-center rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'text-[#0866FF]'
                  : 'text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              <Icon className="w-6 h-6" strokeWidth={active ? 2.4 : 1.9} />
              {active && (
                <span className="absolute bottom-0 inset-x-1 h-[3px] bg-[#0866FF] rounded-t-full" />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Right: Menu Grid, Messenger, Notifications, Account Menu */}
      <div className="flex items-center justify-end gap-2 md:w-[300px] shrink-0">
        {/* Menu Grid Launcher */}
        <div className="relative">
          <button
            type="button"
            aria-label={t(language, 'menu')}
            onClick={() => setOpenMenu((m) => (m === 'grid' ? null : 'grid'))}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              openMenu === 'grid'
                ? 'bg-[#E7F3FF] text-[#0866FF] dark:bg-[#0866FF]/20'
                : 'bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB] hover:bg-[#D8DADF] dark:hover:bg-[#4E4F50]'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
          </button>

          {openMenu === 'grid' && (
            <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-xl p-3 z-50">
              <h2 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB] mb-2">
                {t(language, 'menu')}
              </h2>
              <div className="grid grid-cols-2 gap-1.5 max-h-[70vh] overflow-y-auto">
                {[
                  { to: '/', label: t(language, 'home'), icon: Home, color: 'text-[#0866FF]' },
                  { to: '/friends', label: t(language, 'friends'), icon: Users, color: 'text-[#0866FF]' },
                  { to: '/live', label: 'Banglabook Live', icon: Radio, color: 'text-[#E41E3F]' },
                  { to: '/rooms', label: 'Video Rooms', icon: Video, color: 'text-[#8B5CF6]' },
                  { to: '/audio-rooms', label: 'Audio Rooms', icon: Mic, color: 'text-[#10B981]' },
                  { to: '/ai-talk', label: 'AI Voice Talk', icon: Sparkles, color: 'text-[#0866FF]' },
                  { to: '/watch', label: t(language, 'watch'), icon: Tv, color: 'text-[#0866FF]' },
                  { to: '/reels', label: t(language, 'reels'), icon: Clapperboard, color: 'text-[#E41E3F]' },
                  { to: '/marketplace', label: t(language, 'marketplace'), icon: ShoppingBag, color: 'text-[#0866FF]' },
                  { to: '/groups', label: t(language, 'groups'), icon: UsersRound, color: 'text-[#0866FF]' },
                  { to: '/pages', label: t(language, 'pages'), icon: Flag, color: 'text-[#F59E0B]' },
                  { to: '/saved', label: t(language, 'saved'), icon: Bookmark, color: 'text-[#9333EA]' },
                  { to: '/memories', label: t(language, 'memories'), icon: CalendarHeart, color: 'text-[#0866FF]' },
                  { to: '/archive', label: 'Story Archive', icon: History, color: 'text-[#0EA5E9]' },
                  { to: '/monetization', label: 'Stars & Earnings', icon: Star, color: 'text-[#F59E0B]' },
                  { to: '/search', label: t(language, 'search'), icon: Search, color: 'text-[#10B981]' },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setOpenMenu(null)}
                      className="flex items-center gap-2 p-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]"
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${item.color}`} />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Messenger Drawer Button */}
        <div className="relative">
          <button
            type="button"
            aria-label={t(language, 'messenger')}
            onClick={() => setOpenMenu((m) => (m === 'messenger' ? null : 'messenger'))}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors relative ${
              openMenu === 'messenger'
                ? 'bg-[#E7F3FF] text-[#0866FF] dark:bg-[#0866FF]/20'
                : 'bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB] hover:bg-[#D8DADF] dark:hover:bg-[#4E4F50]'
            }`}
          >
            <MessageCircle className="w-5 h-5" />
            {unreadMessageCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E41E3F] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                {unreadMessageCount}
              </span>
            )}
          </button>

          {openMenu === 'messenger' && (
            <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-xl p-2 z-50">
              <div className="flex items-center justify-between px-2 py-1.5 border-b border-black/10 dark:border-white/10">
                <h2 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                  {t(language, 'messenger')}
                </h2>
                <Link
                  to="/messages"
                  onClick={() => setOpenMenu(null)}
                  className="text-xs font-semibold text-[#0866FF] hover:underline"
                >
                  Open full view
                </Link>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-black/5 dark:divide-white/5 mt-1">
                {conversations.length === 0 ? (
                  <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-6 text-center">
                    No conversations yet.
                  </p>
                ) : (
                  conversations.map((conv) => {
                    const otherUid =
                      conv.participants.find((id) => id !== profile?.uid) || conv.participants[0];
                    const otherUser = usersById[otherUid];
                    const name = otherUser?.name || conv.participantNames[otherUid] || 'User';
                    const avatar = otherUser?.avatarFileId ?? conv.participantAvatars[otherUid];
                    const isUnread = profile?.uid ? conv.unreadBy?.includes(profile.uid) : false;

                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          openChatWithUser(otherUid);
                        }}
                        className="w-full flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-left transition-colors"
                      >
                        <Avatar name={name} fileId={avatar} size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[#050505] dark:text-[#E4E6EB] truncate">
                            {name}
                          </p>
                          <p
                            className={`text-xs truncate ${
                              isUnread
                                ? 'font-bold text-[#0866FF]'
                                : 'text-[#65676B] dark:text-[#B0B3B8]'
                            }`}
                          >
                            {conv.lastMessage || 'Start chatting'}
                          </p>
                        </div>
                        {isUnread && <span className="w-2.5 h-2.5 rounded-full bg-[#0866FF] shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Notifications Bell Dropdown */}
        <div className="relative">
          <button
            type="button"
            aria-label={t(language, 'notifications')}
            onClick={() => setOpenMenu((m) => (m === 'notifications' ? null : 'notifications'))}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors relative ${
              openMenu === 'notifications'
                ? 'bg-[#E7F3FF] text-[#0866FF] dark:bg-[#0866FF]/20'
                : 'bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB] hover:bg-[#D8DADF] dark:hover:bg-[#4E4F50]'
            }`}
          >
            <Bell className="w-5 h-5" />
            {unreadNotificationCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E41E3F] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotificationCount}
              </span>
            )}
          </button>

          {openMenu === 'notifications' && (
            <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-xl p-2 z-50">
              <div className="flex items-center justify-between px-2 py-1.5 border-b border-black/10 dark:border-white/10">
                <h2 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                  {t(language, 'notifications')}
                </h2>
                <Link
                  to="/notifications"
                  onClick={() => setOpenMenu(null)}
                  className="text-xs font-semibold text-[#0866FF] hover:underline"
                >
                  See all
                </Link>
              </div>
              <div className="max-h-80 overflow-y-auto mt-1 space-y-1">
                {notifications.length === 0 ? (
                  <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-6 text-center">
                    {t(language, 'noNotifications')}
                  </p>
                ) : (
                  notifications.slice(0, 8).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={async () => {
                        if (!n.read) await markNotificationRead(n.id);
                        setOpenMenu(null);
                        if (n.targetType === 'user') navigate(`/profile/${n.targetId}`);
                        else if (n.targetType === 'conversation') navigate('/messages');
                        else navigate('/notifications');
                      }}
                      className={`w-full flex items-start gap-2.5 p-2 rounded-lg text-left transition-colors ${
                        n.read
                          ? 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                          : 'bg-[#E7F3FF]/60 dark:bg-[#0866FF]/15 hover:bg-[#E7F3FF]'
                      }`}
                    >
                      <Avatar name={n.actorName} fileId={n.actorAvatarFileId} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-[#050505] dark:text-[#E4E6EB] leading-snug">
                          {n.message}
                        </p>
                        <p className="text-[11px] text-[#0866FF] font-medium mt-0.5">
                          {formatRelativeTime(
                            typeof n.createdAt === 'number'
                              ? n.createdAt
                              : (n.createdAt as { seconds?: number })?.seconds
                                ? ((n.createdAt as { seconds: number }).seconds * 1000)
                                : 0,
                            language
                          )}
                        </p>
                      </div>
                      {!n.read && <span className="w-2.5 h-2.5 rounded-full bg-[#0866FF] mt-1.5 shrink-0" />}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Account Profile Dropdown */}
        <div className="relative">
          <button
            type="button"
            aria-label="Account menu"
            onClick={() => setOpenMenu((m) => (m === 'account' ? null : 'account'))}
            className="rounded-full focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
          >
            <Avatar name={profile?.name} fileId={profile?.avatarFileId} size="md" />
          </button>

          {openMenu === 'account' && (
            <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-xl p-2 z-50 max-h-[82vh] overflow-y-auto">
              {profile && (
                <Link
                  to={`/profile/${profile.uid}`}
                  onClick={() => setOpenMenu(null)}
                  className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] border-b border-black/10 dark:border-white/10 mb-1"
                >
                  <Avatar name={profile.name} fileId={profile.avatarFileId} size="md" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate flex items-center gap-1">
                      <span className="truncate">{profile.name}</span>
                      {profile.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
                    </p>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      {t(language, 'profile')}
                    </p>
                  </div>
                </Link>
              )}

              <button
                type="button"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <span className="flex items-center gap-2.5">
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  {t(language, 'darkMode')}
                </span>
                <span className="text-xs font-semibold text-[#0866FF]">
                  {theme === 'dark' ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <span className="flex items-center gap-2.5">
                  <Globe className="w-4 h-4" />
                  {t(language, 'language')}
                </span>
                <span className="text-xs font-semibold text-[#0866FF]">
                  {language === 'en' ? 'EN / বাংলা' : 'বাংলা / EN'}
                </span>
              </button>

              <Link
                to="/monetization"
                onClick={() => setOpenMenu(null)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <Star className="w-4 h-4 text-[#F59E0B]" />
                Stars &amp; Earnings
              </Link>

              <Link
                to="/archive"
                onClick={() => setOpenMenu(null)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <History className="w-4 h-4 text-[#0EA5E9]" />
                Story Archive
              </Link>

              <Link
                to="/pages"
                onClick={() => setOpenMenu(null)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <Flag className="w-4 h-4 text-[#F59E0B]" />
                {t(language, 'pages')}
              </Link>

              <Link
                to="/saved"
                onClick={() => setOpenMenu(null)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <Bookmark className="w-4 h-4 text-[#9333EA]" />
                {t(language, 'saved')}
              </Link>

              <Link
                to="/memories"
                onClick={() => setOpenMenu(null)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <CalendarHeart className="w-4 h-4 text-[#0866FF]" />
                {t(language, 'memories')}
              </Link>

              <Link
                to="/settings/verified"
                onClick={() => setOpenMenu(null)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <BadgeCheck className="w-4 h-4 text-[#0866FF]" />
                Verified Badge
              </Link>

              {isBanglabookAdminEmail(firebaseUser?.email) && (
                <Link
                  to="/admin"
                  onClick={() => setOpenMenu(null)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-semibold text-[#0866FF]"
                >
                  <ShieldAlert className="w-4 h-4" />
                  Admin Console
                </Link>
              )}

              <Link
                to="/settings"
                onClick={() => setOpenMenu(null)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#050505] dark:text-[#E4E6EB]"
              >
                <Settings className="w-4 h-4" />
                {t(language, 'settings')}
              </Link>

              <PWAInstallButton compact />

              <button
                type="button"
                onClick={async () => {
                  setOpenMenu(null);
                  await logout();
                  navigate('/login');
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium text-[#E41E3F]"
              >
                <LogOut className="w-4 h-4" />
                {t(language, 'logout')}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
