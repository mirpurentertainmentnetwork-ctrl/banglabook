import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { updateUserProfileFields } from '../services/firestoreService';
import type {
  Conversation,
  Friendship,
  LanguageCode,
  NotificationItem,
  SavedItem,
  ThemeMode,
  UserProfile,
} from '../types/banglabook';
import { timestampToMs } from '../utils/banglabookLogic';
import { getCachedUsersList, PROFILE_UPDATED_EVENT } from '../utils/localCache';
import { useAuth } from './AuthContext';

export interface ChatDraft {
  text: string;
  listing?: {
    id: string;
    title: string;
    priceText: string;
    location: string;
    photoFileId?: string;
  };
}

interface AppContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => Promise<void>;
  language: LanguageCode;
  setLanguage: (next: LanguageCode) => Promise<void>;
  allUsers: UserProfile[];
  usersById: Record<string, UserProfile>;
  friendships: Friendship[];
  acceptedFriendIds: Set<string>;
  incomingFriendRequests: Friendship[];
  outgoingFriendRequests: Friendship[];
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  conversations: Conversation[];
  unreadMessageCount: number;
  savedItems: SavedItem[];
  savedItemIds: Set<string>;
  openChatUserIds: string[];
  minimizedChatIds: string[];
  chatDrafts: Record<string, ChatDraft>;
  openChatWithUser: (uid: string, draft?: ChatDraft) => void;
  clearChatDraft: (uid: string) => void;
  closeChatWithUser: (uid: string) => void;
  toggleMinimizeChat: (uid: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const { authReady, profile } = useAuth();
  const uid = profile?.uid;

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('bb_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [language, setLanguageState] = useState<LanguageCode>(() => {
    const saved = localStorage.getItem('bb_lang');
    return saved === 'bn' ? 'bn' : 'en';
  });

  const [allUsers, setAllUsers] = useState<UserProfile[]>(() => getCachedUsersList());
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [savedItems, setSavedItems] = useState<SavedItem[]>([]);

  const [openChatUserIds, setOpenChatUserIds] = useState<string[]>([]);
  const [minimizedChatIds, setMinimizedChatIds] = useState<string[]>([]);
  const [chatDrafts, setChatDrafts] = useState<Record<string, ChatDraft>>({});

  // Ensure current user profile is always included in allUsers for immediate search and profile views
  useEffect(() => {
    if (!profile) return;
    setAllUsers((prev) => {
      const idx = prev.findIndex((u) => u.uid === profile.uid);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...profile };
        return next;
      }
      return [profile, ...prev];
    });
  }, [profile]);

  // Listen for local profile updates (e.g. avatar/cover/bio changes in offline fallback mode)
  useEffect(() => {
    const onProfileUpdated = (event: Event) => {
      const updated = (event as CustomEvent<UserProfile>).detail;
      if (!updated || !updated.uid) return;
      setAllUsers((prev) => {
        const idx = prev.findIndex((u) => u.uid === updated.uid);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx], ...updated };
          return next;
        }
        return [updated, ...prev];
      });
    };
    window.addEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    return () => window.removeEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
  }, []);

  // Sync theme class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('bb_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('bb_lang', language);
  }, [language]);

  // Sync preferences from profile when loaded
  useEffect(() => {
    if (profile?.theme && (profile.theme === 'light' || profile.theme === 'dark')) {
      setThemeState(profile.theme);
    }
    if (profile?.language && (profile.language === 'en' || profile.language === 'bn')) {
      setLanguageState(profile.language);
    }
  }, [profile?.theme, profile?.language]);

  async function setTheme(next: ThemeMode) {
    setThemeState(next);
    if (uid) {
      await updateUserProfileFields(uid, { theme: next });
    }
  }

  async function setLanguage(next: LanguageCode) {
    setLanguageState(next);
    if (uid) {
      await updateUserProfileFields(uid, { language: next });
    }
  }

  // Subscribe to public users, friendships, notifications, conversations, and saved items once signed in
  useEffect(() => {
    if (!authReady || !uid) {
      return;
    }

    let unsubUsers: (() => void) | undefined;
    try {
      unsubUsers = onSnapshot(
        query(collection(db, 'users'), where('visibility', '==', 'public'), limit(100)),
        (snap) => {
          const fetched = snap.docs.map((d) => d.data() as UserProfile);
          if (fetched.length > 0) {
            setAllUsers((prev) => {
              const map = new Map<string, UserProfile>();
              for (const u of getCachedUsersList()) {
                if (u.uid) map.set(u.uid, u);
              }
              for (const u of prev) {
                if (u.uid) map.set(u.uid, { ...(map.get(u.uid) || {}), ...u });
              }
              for (const u of fetched) {
                if (u.uid) map.set(u.uid, { ...(map.get(u.uid) || {}), ...u });
              }
              const merged = Array.from(map.values());
              try {
                localStorage.setItem('bb_cached_users', JSON.stringify(merged.slice(0, 120)));
              } catch {}
              return merged;
            });
          }
        },
        (err) => {
          console.warn('Real-time users list offline, using cached directory:', err);
        }
      );
    } catch {
      // offline mode
    }

    let unsubFriends: (() => void) | undefined;
    try {
      unsubFriends = onSnapshot(
        query(collection(db, 'friendships'), where('users', 'array-contains', uid), limit(200)),
        (snap) => {
          setFriendships(snap.docs.map((d) => d.data() as Friendship));
        },
        (err) => {
          console.warn('Friendships listener offline:', err);
        }
      );
    } catch {}

    let unsubNotifs: (() => void) | undefined;
    try {
      unsubNotifs = onSnapshot(
        query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(50)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as NotificationItem)
            .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
          setNotifications(list);
        },
        (err) => {
          console.warn('Notifications listener offline:', err);
        }
      );
    } catch {}

    let unsubConvs: (() => void) | undefined;
    try {
      unsubConvs = onSnapshot(
        query(collection(db, 'conversations'), where('participants', 'array-contains', uid), limit(50)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as Conversation)
            .sort((a, b) => timestampToMs(b.updatedAt) - timestampToMs(a.updatedAt));
          setConversations(list);
        },
        (err) => {
          console.warn('Conversations listener offline:', err);
        }
      );
    } catch {}

    let unsubSaved: (() => void) | undefined;
    try {
      unsubSaved = onSnapshot(
        query(collection(db, 'users', uid, 'saved_items'), limit(200)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as SavedItem)
            .sort((a, b) => timestampToMs(b.savedAt) - timestampToMs(a.savedAt));
          setSavedItems(list);
        },
        (err) => {
          console.warn('Saved items listener offline:', err);
        }
      );
    } catch {}

    return () => {
      unsubUsers?.();
      unsubFriends?.();
      unsubNotifs?.();
      unsubConvs?.();
      unsubSaved?.();
    };
  }, [authReady, uid]);

  const usersById = useMemo(() => {
    const map: Record<string, UserProfile> = {};
    for (const u of allUsers) {
      map[u.uid] = u;
    }
    if (profile) {
      map[profile.uid] = profile;
    }
    return map;
  }, [allUsers, profile]);

  const acceptedFriendIds = useMemo(() => {
    const set = new Set<string>();
    if (!uid) return set;
    for (const f of friendships) {
      if (f.status === 'accepted') {
        const other = f.users[0] === uid ? f.users[1] : f.users[0];
        set.add(other);
      }
    }
    return set;
  }, [friendships, uid]);

  const incomingFriendRequests = useMemo(() => {
    if (!uid) return [];
    return friendships.filter((f) => f.status === 'pending' && f.recipientId === uid);
  }, [friendships, uid]);

  const outgoingFriendRequests = useMemo(() => {
    if (!uid) return [];
    return friendships.filter((f) => f.status === 'pending' && f.requesterId === uid);
  }, [friendships, uid]);

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const unreadMessageCount = useMemo(() => {
    if (!uid) return 0;
    return conversations.filter((c) => c.unreadBy?.includes(uid)).length;
  }, [conversations, uid]);

  const savedItemIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of savedItems) {
      set.add(s.id);
    }
    return set;
  }, [savedItems]);

  function openChatWithUser(targetUid: string, draft?: ChatDraft) {
    if (!targetUid || targetUid === uid) return;
    if (draft) {
      setChatDrafts((prev) => ({ ...prev, [targetUid]: draft }));
    }
    setMinimizedChatIds((prev) => prev.filter((id) => id !== targetUid));
    setOpenChatUserIds((prev) => {
      if (prev.includes(targetUid)) return prev;
      return [...prev.slice(-2), targetUid];
    });
  }

  function clearChatDraft(targetUid: string) {
    setChatDrafts((prev) => {
      if (!prev[targetUid]) return prev;
      const copy = { ...prev };
      delete copy[targetUid];
      return copy;
    });
  }

  function closeChatWithUser(targetUid: string) {
    setOpenChatUserIds((prev) => prev.filter((id) => id !== targetUid));
    setMinimizedChatIds((prev) => prev.filter((id) => id !== targetUid));
  }

  function toggleMinimizeChat(targetUid: string) {
    setMinimizedChatIds((prev) =>
      prev.includes(targetUid) ? prev.filter((id) => id !== targetUid) : [...prev, targetUid]
    );
  }

  return (
    <AppContext.Provider
      value={{
        theme,
        setTheme,
        language,
        setLanguage,
        allUsers,
        usersById,
        friendships,
        acceptedFriendIds,
        incomingFriendRequests,
        outgoingFriendRequests,
        notifications,
        unreadNotificationCount,
        conversations,
        unreadMessageCount,
        savedItems,
        savedItemIds,
        openChatUserIds,
        minimizedChatIds,
        chatDrafts,
        openChatWithUser,
        clearChatDraft,
        closeChatWithUser,
        toggleMinimizeChat,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
