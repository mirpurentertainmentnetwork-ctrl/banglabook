import type {
  BanglabookPage,
  GroupItem,
  GroupPost,
  Listing,
  Post,
  Story,
  UserProfile,
  VideoItem,
} from '../types/banglabook';
import { sanitizeUsername, timestampToMs } from './banglabookLogic';

const KEYS = {
  CACHED_USERS: 'bb_cached_users',
  RECENT_ACCOUNTS: 'bb_recent_accounts',
  POSTS: 'bb_local_posts',
  STORIES: 'bb_local_stories',
  VIDEOS: 'bb_local_videos',
  LISTINGS: 'bb_local_listings',
  GROUPS: 'bb_local_groups',
  GROUP_POSTS: 'bb_local_group_posts',
  PAGES: 'bb_local_pages',
} as const;

export const PROFILE_UPDATED_EVENT = 'bb_profile_updated';

export function isFirestoreUnavailableError(err: unknown): boolean {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : JSON.stringify(err || '');
  const lower = raw.toLowerCase();

  // Never swallow genuine security rule denials
  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions')
  ) {
    return false;
  }

  return (
    lower.includes('client is offline') ||
    lower.includes('failed to get document because the client is offline') ||
    lower.includes('unavailable') ||
    lower.includes('failed-precondition') ||
    lower.includes('not-found') ||
    lower.includes("database '(default)' not found") ||
    lower.includes('database (default) does not exist') ||
    lower.includes('could not reach cloud firestore') ||
    lower.includes('network-request-failed') ||
    lower.includes('offline') ||
    lower.includes('deadline-exceeded')
  );
}

function readArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeArray<T>(key: string, items: T[], maxItems = 80): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items.slice(0, maxItems)));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeTimestampValue(value: unknown): number {
  const ms = timestampToMs(value);
  return ms > 0 ? ms : Date.now();
}

function makePlainSerializable<T extends Record<string, unknown>>(item: T): T {
  const copy: Record<string, unknown> = { ...item };
  if ('createdAt' in copy) {
    copy.createdAt = normalizeTimestampValue(copy.createdAt);
  }
  if ('updatedAt' in copy) {
    copy.updatedAt = normalizeTimestampValue(copy.updatedAt);
  }
  if ('lastActiveAt' in copy) {
    copy.lastActiveAt = normalizeTimestampValue(copy.lastActiveAt);
  }
  return copy as T;
}

export function mergeByIdSorted<T extends { id: string; createdAt?: unknown }>(
  primary: T[],
  local: T[]
): T[] {
  const localMap = new Map<string, T>();
  for (const item of local) {
    if (item && item.id) {
      localMap.set(item.id, item);
    }
  }

  const mergedMap = new Map<string, T>();
  for (const item of primary) {
    if (!item || !item.id) continue;
    const localMatch = localMap.get(item.id);
    if (!item.createdAt && localMatch?.createdAt) {
      mergedMap.set(item.id, { ...item, createdAt: localMatch.createdAt });
    } else {
      mergedMap.set(item.id, item);
    }
  }

  for (const item of local) {
    if (item && item.id && !mergedMap.has(item.id)) {
      mergedMap.set(item.id, item);
    }
  }

  return Array.from(mergedMap.values()).sort((a, b) => {
    const ams = timestampToMs(a.createdAt) || Date.now();
    const bms = timestampToMs(b.createdAt) || Date.now();
    return bms - ams;
  });
}

export function upsertCachedUserProfile(profile: UserProfile): UserProfile {
  const clean = makePlainSerializable({ ...profile }) as UserProfile;
  if (typeof window !== 'undefined' && clean.uid) {
    try {
      window.localStorage.setItem(`bb_profile_${clean.uid}`, JSON.stringify(clean));
    } catch {}

    const existing = readArray<UserProfile>(KEYS.CACHED_USERS);
    const idx = existing.findIndex((u) => u.uid === clean.uid);
    const next = [...existing];
    if (idx >= 0) {
      next[idx] = { ...next[idx], ...clean };
    } else {
      next.unshift(clean);
    }
    writeArray(KEYS.CACHED_USERS, next, 120);

    try {
      window.dispatchEvent(new CustomEvent(PROFILE_UPDATED_EVENT, { detail: clean }));
    } catch {}
  }
  return clean;
}

export function patchCachedUserProfile(
  uid: string,
  updates: Partial<UserProfile>
): UserProfile | null {
  if (typeof window === 'undefined' || !uid) return null;
  let current: UserProfile | null = null;
  try {
    const raw = window.localStorage.getItem(`bb_profile_${uid}`);
    if (raw) current = JSON.parse(raw) as UserProfile;
  } catch {}

  if (!current) {
    const list = getCachedUsersList();
    current = list.find((u) => u.uid === uid) || null;
  }

  if (!current) return null;

  const merged: UserProfile = {
    ...current,
    ...updates,
    uid,
    nameLower:
      typeof updates.name === 'string'
        ? updates.name.trim().toLowerCase()
        : current.nameLower,
    updatedAt: Date.now(),
  };

  return upsertCachedUserProfile(merged);
}

export function getCachedUsersList(): UserProfile[] {
  if (typeof window === 'undefined') return [];
  const map = new Map<string, UserProfile>();

  for (const u of readArray<UserProfile>(KEYS.CACHED_USERS)) {
    if (u && u.uid) {
      map.set(u.uid, u);
    }
  }

  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('bb_profile_')) {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as UserProfile;
          if (parsed && parsed.uid) {
            map.set(parsed.uid, { ...(map.get(parsed.uid) || {}), ...parsed });
          }
        }
      }
    }
  } catch {}

  const recent = readArray<{ uid: string; name: string; avatarFileId?: string }>(
    KEYS.RECENT_ACCOUNTS
  );
  for (const r of recent) {
    if (r && r.uid && !map.has(r.uid)) {
      map.set(r.uid, {
        uid: r.uid,
        name: r.name,
        nameLower: r.name.toLowerCase(),
        username: sanitizeUsername(r.name, r.uid),
        avatarFileId: r.avatarFileId || '',
        visibility: 'public',
      });
    }
  }

  return Array.from(map.values());
}

export function getLocalPosts(): Post[] {
  return readArray<Post>(KEYS.POSTS);
}

export function saveLocalPost(post: Post): void {
  const clean = makePlainSerializable({ ...post }) as Post;
  const existing = getLocalPosts().filter((p) => p.id !== clean.id);
  writeArray(KEYS.POSTS, [clean, ...existing], 80);
}

export function updateLocalPost(
  postId: string,
  updates: Partial<Pick<Post, 'text' | 'feeling'>>
): void {
  const existing = getLocalPosts();
  const next = existing.map((p) =>
    p.id === postId ? { ...p, ...updates, updatedAt: Date.now() } : p
  );
  writeArray(KEYS.POSTS, next, 80);
}

export function removeLocalPost(postId: string): void {
  writeArray(
    KEYS.POSTS,
    getLocalPosts().filter((p) => p.id !== postId),
    80
  );
}

export function getLocalStories(): Story[] {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return readArray<Story>(KEYS.STORIES).filter((s) => {
    const ms = timestampToMs(s.createdAt);
    return ms === 0 || ms >= cutoff;
  });
}

export function saveLocalStory(story: Story): void {
  const clean = makePlainSerializable({ ...story }) as Story;
  const existing = getLocalStories().filter((s) => s.id !== clean.id);
  writeArray(KEYS.STORIES, [clean, ...existing], 60);
}

export function getLocalVideos(): VideoItem[] {
  return readArray<VideoItem>(KEYS.VIDEOS);
}

export function saveLocalVideo(video: VideoItem): void {
  const clean = makePlainSerializable({ ...video }) as VideoItem;
  const existing = getLocalVideos().filter((v) => v.id !== clean.id);
  writeArray(KEYS.VIDEOS, [clean, ...existing], 80);
}

export function removeLocalVideo(videoId: string): void {
  writeArray(
    KEYS.VIDEOS,
    getLocalVideos().filter((v) => v.id !== videoId),
    80
  );
}

export function getLocalListings(): Listing[] {
  return readArray<Listing>(KEYS.LISTINGS);
}

export function saveLocalListing(listing: Listing): void {
  const clean = makePlainSerializable({ ...listing }) as Listing;
  const existing = getLocalListings().filter((l) => l.id !== clean.id);
  writeArray(KEYS.LISTINGS, [clean, ...existing], 80);
}

export function updateLocalListingStatus(
  listingId: string,
  status: 'available' | 'sold'
): void {
  const next = getLocalListings().map((l) =>
    l.id === listingId ? { ...l, status, updatedAt: Date.now() } : l
  );
  writeArray(KEYS.LISTINGS, next, 80);
}

export function removeLocalListing(listingId: string): void {
  writeArray(
    KEYS.LISTINGS,
    getLocalListings().filter((l) => l.id !== listingId),
    80
  );
}

export function getLocalGroups(): GroupItem[] {
  return readArray<GroupItem>(KEYS.GROUPS);
}

export function saveLocalGroup(group: GroupItem): void {
  const clean = makePlainSerializable({ ...group }) as GroupItem;
  const existing = getLocalGroups().filter((g) => g.id !== clean.id);
  writeArray(KEYS.GROUPS, [clean, ...existing], 60);
}

export function getLocalGroupPosts(groupId: string): GroupPost[] {
  return readArray<GroupPost>(KEYS.GROUP_POSTS).filter((p) => p.groupId === groupId);
}

export function saveLocalGroupPost(post: GroupPost): void {
  const clean = makePlainSerializable({ ...post }) as GroupPost;
  const existing = readArray<GroupPost>(KEYS.GROUP_POSTS).filter((p) => p.id !== clean.id);
  writeArray(KEYS.GROUP_POSTS, [clean, ...existing], 100);
}

export function removeLocalGroupPost(postId: string): void {
  writeArray(
    KEYS.GROUP_POSTS,
    readArray<GroupPost>(KEYS.GROUP_POSTS).filter((p) => p.id !== postId),
    100
  );
}

export function getLocalPages(): BanglabookPage[] {
  return readArray<BanglabookPage>(KEYS.PAGES);
}

export function saveLocalPage(page: BanglabookPage): void {
  const clean = makePlainSerializable({ ...page }) as BanglabookPage;
  const existing = getLocalPages().filter((p) => p.id !== clean.id);
  writeArray(KEYS.PAGES, [clean, ...existing], 60);
}
