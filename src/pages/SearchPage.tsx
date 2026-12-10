import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Flag,
  MapPin,
  MessageCircle,
  Search,
  ShoppingBag,
  UserPlus,
  Users,
  UsersRound,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchPublicPostsForSearch,
  searchPublicUsers,
  sendFriendRequest,
} from '../services/firestoreService';
import type { BanglabookPage, GroupItem, Listing, Post, UserProfile } from '../types/banglabook';
import {
  formatListingPrice,
  getMediaUrl,
  matchesPostSearch,
  matchesUserSearch,
} from '../utils/banglabookLogic';
import {
  getCachedUsersList,
  getLocalGroups,
  getLocalListings,
  getLocalPages,
  getLocalPosts,
  mergeByIdSorted,
} from '../utils/localCache';
import { t } from '../utils/i18n';

type SearchTab = 'all' | 'people' | 'posts' | 'marketplace' | 'groups' | 'pages';

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQ = searchParams.get('q') || '';
  const { profile, authReady } = useAuth();
  const { language, allUsers, acceptedFriendIds, friendships, openChatWithUser } = useApp();

  const [inputQ, setInputQ] = useState(initialQ);
  const [activeTab, setActiveTab] = useState<SearchTab>('all');
  const [loading, setLoading] = useState(true);

  const [remoteUsers, setRemoteUsers] = useState<UserProfile[]>([]);
  const [posts, setPosts] = useState<Post[]>(() => getLocalPosts());
  const [listings, setListings] = useState<Listing[]>(() => getLocalListings());
  const [groups, setGroups] = useState<GroupItem[]>(() => getLocalGroups());
  const [pages, setPages] = useState<BanglabookPage[]>(() => getLocalPages());

  const urlQuery = (searchParams.get('q') || '').trim();

  useEffect(() => {
    setInputQ(searchParams.get('q') || '');
  }, [searchParams]);

  useEffect(() => {
    if (!authReady || !profile) return;
    let cancelled = false;
    setLoading(true);

    Promise.all([
      searchPublicUsers(urlQuery).catch(() => []),
      fetchPublicPostsForSearch(80).catch(() => getLocalPosts()),
      getDocs(query(collection(db, 'listings'), orderBy('createdAt', 'desc'), limit(60))).catch(() => null),
      getDocs(query(collection(db, 'groups'), orderBy('createdAt', 'desc'), limit(40))).catch(() => null),
      getDocs(query(collection(db, 'pages'), orderBy('createdAt', 'desc'), limit(40))).catch(() => null),
    ])
      .then(([foundUsers, foundPosts, listingSnap, groupSnap, pageSnap]) => {
        if (cancelled) return;
        setRemoteUsers(foundUsers);
        setPosts(foundPosts);
        setListings(
          mergeByIdSorted(
            listingSnap ? listingSnap.docs.map((d) => d.data() as Listing) : [],
            getLocalListings()
          )
        );
        setGroups(
          mergeByIdSorted(
            groupSnap ? groupSnap.docs.map((d) => d.data() as GroupItem) : [],
            getLocalGroups()
          )
        );
        setPages(
          mergeByIdSorted(
            pageSnap ? pageSnap.docs.map((d) => d.data() as BanglabookPage) : [],
            getLocalPages()
          )
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, profile, urlQuery]);

  const q = urlQuery.toLowerCase();

  const directoryUsers = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of getCachedUsersList()) {
      if (u?.uid) map.set(u.uid, u);
    }
    for (const u of allUsers) {
      if (u?.uid) map.set(u.uid, { ...(map.get(u.uid) || {}), ...u });
    }
    for (const u of remoteUsers) {
      if (u?.uid) map.set(u.uid, { ...(map.get(u.uid) || {}), ...u });
    }
    return Array.from(map.values());
  }, [allUsers, remoteUsers]);

  const matchedUsers = useMemo(() => {
    if (!urlQuery) return directoryUsers.slice(0, 20);
    return directoryUsers.filter((u) => matchesUserSearch(u, urlQuery));
  }, [directoryUsers, urlQuery]);

  const matchedPosts = useMemo(() => {
    if (!urlQuery) return posts.slice(0, 20);
    return posts.filter((p) => matchesPostSearch(p, urlQuery));
  }, [posts, urlQuery]);

  const matchedListings = useMemo(() => {
    if (!q) return listings.slice(0, 12);
    return listings.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q) ||
        l.location.toLowerCase().includes(q)
    );
  }, [listings, q]);

  const matchedGroups = useMemo(() => {
    if (!q) return groups.slice(0, 12);
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q)
    );
  }, [groups, q]);

  const matchedPages = useMemo(() => {
    if (!q) return pages.slice(0, 12);
    return pages.filter(
      (pg) =>
        pg.name.toLowerCase().includes(q) ||
        pg.bio.toLowerCase().includes(q) ||
        pg.category.toLowerCase().includes(q)
    );
  }, [pages, q]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = inputQ.trim();
    if (cleaned) {
      setSearchParams({ q: cleaned });
    } else {
      setSearchParams({});
    }
  }

  const tabs: { id: SearchTab; label: string; count: number }[] = [
    {
      id: 'all',
      label: t(language, 'all'),
      count:
        matchedUsers.length +
        matchedPosts.length +
        matchedListings.length +
        matchedGroups.length +
        matchedPages.length,
    },
    { id: 'people', label: t(language, 'people'), count: matchedUsers.length },
    { id: 'posts', label: t(language, 'posts'), count: matchedPosts.length },
    { id: 'marketplace', label: t(language, 'marketplace'), count: matchedListings.length },
    { id: 'groups', label: t(language, 'groups'), count: matchedGroups.length },
    { id: 'pages', label: t(language, 'pages'), count: matchedPages.length },
  ];

  const showPeople = activeTab === 'all' || activeTab === 'people';
  const showPosts = activeTab === 'all' || activeTab === 'posts';
  const showMarketplace = activeTab === 'all' || activeTab === 'marketplace';
  const showGroups = activeTab === 'all' || activeTab === 'groups';
  const showPages = activeTab === 'all' || activeTab === 'pages';

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5 space-y-4">
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3">
        <form onSubmit={handleSearchSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={inputQ}
              onChange={(e) => setInputQ(e.target.value)}
              placeholder={t(language, 'searchPlaceholder')}
              aria-label={t(language, 'searchPlaceholder')}
              className="w-full h-10 pl-10 pr-4 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
            />
          </div>
          <button
            type="submit"
            className="h-10 px-5 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold"
          >
            {t(language, 'search')}
          </button>
        </form>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#0866FF] text-white'
                  : 'bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB]'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-28 rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {showPeople && matchedUsers.length > 0 && (
            <section className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3">
              <h2 className="text-base font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
                <Users className="w-5 h-5 text-[#0866FF]" />
                {t(language, 'people')}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {matchedUsers.map((u) => {
                  const isMe = u.uid === profile?.uid;
                  const isFriend = acceptedFriendIds.has(u.uid);
                  const pending = friendships.some(
                    (f) => f.status === 'pending' && f.users.includes(u.uid)
                  );
                  return (
                    <div
                      key={u.uid}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-black/10 dark:border-white/10"
                    >
                      <Link to={`/profile/${u.uid}`} className="flex items-center gap-3 min-w-0">
                        <Avatar name={u.name} fileId={u.avatarFileId} size="md" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
                            {u.name}
                          </p>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                            @{u.username}
                            {u.hometown ? ` · ${u.hometown}` : ''}
                          </p>
                        </div>
                      </Link>
                      {!isMe && profile && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isFriend && !pending && (
                            <button
                              type="button"
                              onClick={() => void sendFriendRequest(profile, u.uid)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-semibold flex items-center gap-1"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              {t(language, 'addFriend')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openChatWithUser(u.uid)}
                            className="p-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB]"
                            aria-label={`${t(language, 'message')} ${u.name}`}
                          >
                            <MessageCircle className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {showMarketplace && matchedListings.length > 0 && (
            <section className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3">
              <h2 className="text-base font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
                <ShoppingBag className="w-5 h-5 text-[#0866FF]" />
                {t(language, 'marketplace')}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {matchedListings.map((item) => {
                  const thumb = item.photos?.[0]?.fileId || item.imageFileId;
                  return (
                    <Link
                      key={item.id}
                      to={`/marketplace/${item.id}`}
                      className="flex items-center gap-3 p-2.5 rounded-xl border border-black/10 dark:border-white/10 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                    >
                      <div className="w-16 h-16 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] overflow-hidden flex items-center justify-center shrink-0">
                        {thumb ? (
                          <img
                            src={getMediaUrl(thumb)}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ShoppingBag className="w-6 h-6 text-[#65676B]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-[#0866FF] tabular-nums">
                          {formatListingPrice(item.price, item.currency)}
                        </p>
                        <p className="text-sm font-bold truncate text-[#050505] dark:text-[#E4E6EB]">
                          {item.title}
                        </p>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1 truncate">
                          <MapPin className="w-3 h-3 shrink-0" />
                          {item.location}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {showGroups && matchedGroups.length > 0 && (
            <section className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3">
              <h2 className="text-base font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
                <UsersRound className="w-5 h-5 text-[#0866FF]" />
                {t(language, 'groups')}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {matchedGroups.map((g) => (
                  <Link
                    key={g.id}
                    to={`/groups/${g.id}`}
                    className="flex items-center gap-3 p-3 rounded-xl border border-black/10 dark:border-white/10 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                  >
                    <div className="w-12 h-12 rounded-lg bg-[#0866FF]/15 overflow-hidden flex items-center justify-center shrink-0">
                      {g.coverFileId ? (
                        <img
                          src={getMediaUrl(g.coverFileId)}
                          alt={g.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <UsersRound className="w-5 h-5 text-[#0866FF]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
                        {g.name}
                      </p>
                      <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                        {g.privacy} · {g.memberCount} members
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {showPages && matchedPages.length > 0 && (
            <section className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3">
              <h2 className="text-base font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
                <Flag className="w-5 h-5 text-[#F59E0B]" />
                {t(language, 'pages')}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {matchedPages.map((pg) => (
                  <Link
                    key={pg.id}
                    to={`/pages/${pg.id}`}
                    className="flex items-center gap-3 p-3 rounded-xl border border-black/10 dark:border-white/10 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                  >
                    <Avatar name={pg.name} fileId={pg.avatarFileId} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
                        {pg.name}
                      </p>
                      <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                        {pg.category} · {pg.followerCount} followers
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {showPosts && matchedPosts.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-extrabold text-[#050505] dark:text-[#E4E6EB]">
                {t(language, 'posts')}
              </h2>
              {matchedPosts.map((p) => (
                <PostCard
                  key={p.id}
                  post={p}
                  onDeleted={(id) => setPosts((prev) => prev.filter((item) => item.id !== id))}
                  onUpdated={(up) =>
                    setPosts((prev) => prev.map((item) => (item.id === up.id ? up : item)))
                  }
                />
              ))}
            </section>
          )}

          {matchedUsers.length === 0 &&
            matchedPosts.length === 0 &&
            matchedListings.length === 0 &&
            matchedGroups.length === 0 &&
            matchedPages.length === 0 && (
              <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-10 text-center">
                <Search className="w-10 h-10 mx-auto text-[#65676B] mb-2" />
                <p className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                  {t(language, 'noResults')}
                </p>
                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">
                  Try another keyword for people, posts, Marketplace items, groups, or pages.
                </p>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
