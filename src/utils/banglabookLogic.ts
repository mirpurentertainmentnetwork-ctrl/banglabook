import type {
  AudienceType,
  LanguageCode,
  Post,
  PostPoll,
  ReactionCounts,
  ReactionType,
  RecentAccountRecord,
  Story,
} from '../types/banglabook';

export const REACTION_META: Record<
  ReactionType,
  { emoji: string; labelEn: string; labelBn: string; colorClass: string }
> = {
  like: { emoji: '👍', labelEn: 'Like', labelBn: 'লাইক', colorClass: 'text-[#0866FF]' },
  love: { emoji: '❤️', labelEn: 'Love', labelBn: 'লাভ', colorClass: 'text-[#F33E58]' },
  care: { emoji: '🥰', labelEn: 'Care', labelBn: 'কেয়ার', colorClass: 'text-[#F7B125]' },
  haha: { emoji: '😆', labelEn: 'Haha', labelBn: 'হাহা', colorClass: 'text-[#F7B125]' },
  wow: { emoji: '😮', labelEn: 'Wow', labelBn: 'ওয়াও', colorClass: 'text-[#F7B125]' },
  sad: { emoji: '😢', labelEn: 'Sad', labelBn: 'স্যাড', colorClass: 'text-[#F7B125]' },
  angry: { emoji: '😡', labelEn: 'Angry', labelBn: 'অ্যাংরি', colorClass: 'text-[#E9710F]' },
};

export const STORY_LIFETIME_MS = 24 * 60 * 60 * 1000;

export function getPairId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
}

export function getConversationId(uidA: string, uidB: string): string {
  return getPairId(uidA, uidB);
}

export function isValidFirebaseId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 260 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

export function sanitizeUsername(name: string, uidSuffix = ''): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 40);
  const cleanBase = base || 'user';
  const suffix = uidSuffix ? `.${uidSuffix.slice(0, 6).toLowerCase()}` : '';
  return `${cleanBase}${suffix}`.slice(0, 60);
}

export function validatePostPayload(input: {
  text: string;
  mediaCount: number;
  feeling?: string;
  audience: AudienceType;
}): { valid: boolean; error?: string } {
  const trimmed = input.text.trim();
  if (!trimmed && input.mediaCount === 0) {
    return { valid: false, error: 'Please write something or attach a photo/video.' };
  }
  if (trimmed.length > 5000) {
    return { valid: false, error: 'Post text cannot exceed 5,000 characters.' };
  }
  if (input.mediaCount > 10) {
    return { valid: false, error: 'You can attach up to 10 media files per post.' };
  }
  if (input.feeling && input.feeling.length > 80) {
    return { valid: false, error: 'Feeling tag is too long.' };
  }
  if (!['Public', 'Friends', 'Only Me'].includes(input.audience)) {
    return { valid: false, error: 'Invalid audience.' };
  }
  return { valid: true };
}

export function validateProfileUpdate(input: {
  name: string;
  bio?: string;
  work?: string;
  education?: string;
  hometown?: string;
  relationshipStatus?: string;
}): { valid: boolean; error?: string } {
  const name = input.name.trim();
  if (name.length < 1 || name.length > 100) {
    return { valid: false, error: 'Name must be between 1 and 100 characters.' };
  }
  if (input.bio && input.bio.length > 500) {
    return { valid: false, error: 'Bio cannot exceed 500 characters.' };
  }
  if (input.work && input.work.length > 160) {
    return { valid: false, error: 'Work cannot exceed 160 characters.' };
  }
  if (input.education && input.education.length > 160) {
    return { valid: false, error: 'Education cannot exceed 160 characters.' };
  }
  if (input.hometown && input.hometown.length > 120) {
    return { valid: false, error: 'Hometown cannot exceed 120 characters.' };
  }
  if (input.relationshipStatus && input.relationshipStatus.length > 60) {
    return { valid: false, error: 'Relationship status cannot exceed 60 characters.' };
  }
  return { valid: true };
}

export function canViewPost(
  post: Pick<Post, 'authorId' | 'audience'>,
  viewerUid: string | null | undefined,
  acceptedFriendIds: ReadonlySet<string>
): boolean {
  if (!viewerUid) return false;
  if (post.authorId === viewerUid) return true;
  if (post.audience === 'Public') return true;
  if (post.audience === 'Friends') return acceptedFriendIds.has(post.authorId);
  return false;
}

export function timestampToMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'object') {
    const maybe = ts as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return 0;
}

export function isStoryActive(story: Pick<Story, 'createdAt'>, nowMs = Date.now()): boolean {
  const createdMs = timestampToMs(story.createdAt);
  if (!createdMs) return true; // Optimistic pending serverTimestamp just created
  return nowMs - createdMs < STORY_LIFETIME_MS;
}

export function aggregateReactions(counts: ReactionCounts | undefined): {
  total: number;
  topTypes: ReactionType[];
} {
  if (!counts) return { total: 0, topTypes: [] };
  const entries = (Object.entries(counts) as [ReactionType, number | undefined][])
    .filter((entry): entry is [ReactionType, number] => typeof entry[1] === 'number' && entry[1] > 0)
    .sort((a, b) => b[1] - a[1]);

  const total = entries.reduce((sum, [, val]) => sum + val, 0);
  return {
    total,
    topTypes: entries.slice(0, 3).map(([type]) => type),
  };
}

export function applyReactionDelta(
  counts: ReactionCounts | undefined,
  prevType: ReactionType | null,
  nextType: ReactionType | null
): ReactionCounts {
  const next: ReactionCounts = {
    like: counts?.like ?? 0,
    love: counts?.love ?? 0,
    care: counts?.care ?? 0,
    haha: counts?.haha ?? 0,
    wow: counts?.wow ?? 0,
    sad: counts?.sad ?? 0,
    angry: counts?.angry ?? 0,
  };
  if (prevType && (next[prevType] ?? 0) > 0) {
    next[prevType] = (next[prevType] ?? 1) - 1;
  }
  if (nextType) {
    next[nextType] = (next[nextType] ?? 0) + 1;
  }
  return next;
}

export function parseHttpRange(
  rangeHeader: string | undefined,
  totalLength: number
): { start: number; end: number } | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=') || totalLength <= 0) {
    return null;
  }
  const spec = rangeHeader.slice('bytes='.length).split(',')[0].trim();
  const parts = spec.split('-');
  if (parts.length !== 2) return null;

  const [rawStart, rawEnd] = parts;
  if (rawStart === '' && rawEnd === '') return null;

  if (rawStart === '') {
    const suffixLength = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    const start = Math.max(0, totalLength - suffixLength);
    return { start, end: totalLength - 1 };
  }

  const start = Number.parseInt(rawStart, 10);
  if (!Number.isFinite(start) || start < 0 || start >= totalLength) return null;

  if (rawEnd === '') {
    return { start, end: totalLength - 1 };
  }

  const end = Math.min(totalLength - 1, Number.parseInt(rawEnd, 10));
  if (!Number.isFinite(end) || end < start) return null;
  return { start, end };
}

export function formatRelativeTime(createdMs: number, lang: LanguageCode = 'en', nowMs = Date.now()): string {
  if (!createdMs) return lang === 'bn' ? 'এখনই' : 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - createdMs) / 1000));
  if (diffSec < 60) return lang === 'bn' ? 'এইমাত্র' : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'bn' ? `${diffMin} মি.` : `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'bn' ? `${diffHr} ঘ.` : `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return lang === 'bn' ? `${diffDay} দি.` : `${diffDay}d`;
  return new Date(createdMs).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function getMediaUrl(fileId: string | undefined): string {
  if (!fileId) return '';
  if (fileId.startsWith('/src/assets/')) return fileId;
  return `/api/media/${encodeURIComponent(fileId)}`;
}

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
};

function getExtLower(filePath: string): string {
  const clean = filePath.split('?')[0].split('#')[0];
  const lastSlash = clean.lastIndexOf('/');
  const base = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
  const dotIdx = base.lastIndexOf('.');
  return dotIdx >= 0 ? base.slice(dotIdx).toLowerCase() : '';
}

export function inferMediaMimeType(
  filePath: string,
  fallback = 'application/octet-stream'
): string {
  const ext = getExtLower(filePath);
  if (ext && MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  return fallback && fallback !== 'application/octet-stream'
    ? fallback
    : 'application/octet-stream';
}

export function detectMediaKind(mimeType: string, originalName: string): 'image' | 'video' | 'audio' {
  const lower = (mimeType || '').toLowerCase();
  const ext = getExtLower(originalName);
  if (lower.startsWith('video/') || ['.mp4', '.webm', '.mov', '.mkv', '.m4v', '.3gp'].includes(ext)) {
    return 'video';
  }
  if (lower.startsWith('audio/') || ['.mp3', '.ogg', '.opus', '.wav', '.m4a', '.aac'].includes(ext)) {
    return 'audio';
  }
  return 'image';
}

// Telegram strips custom middle extensions like `.bbmanifest` from `*.bbmanifest.json` -> `documents/file_12.json`.
export function isPossibleManifestPath(filePath: string): boolean {
  const lower = (filePath || '').toLowerCase();
  return lower.endsWith('.bbmanifest.json') || lower.endsWith('.json');
}

export interface PlannedChunkSlice {
  fileId: string;
  localStart: number;
  localEnd: number;
}

export function planChunkRanges(
  chunks: Array<{ fileId: string; size: number }>,
  rangeStart: number,
  rangeEnd: number
): PlannedChunkSlice[] {
  const slices: PlannedChunkSlice[] = [];
  let cursor = 0;
  for (const chunk of chunks) {
    const chunkStart = cursor;
    const chunkEnd = cursor + chunk.size - 1;
    cursor += chunk.size;
    if (chunkEnd < rangeStart) continue;
    if (chunkStart > rangeEnd) break;
    slices.push({
      fileId: chunk.fileId,
      localStart: Math.max(0, rangeStart - chunkStart),
      localEnd: Math.min(chunk.size - 1, rangeEnd - chunkStart),
    });
  }
  return slices;
}

export function getInitials(name: string | undefined): string {
  if (!name) return 'B';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'B';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ALLOWED_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska'];

export function validateVideoUpload(input: {
  file: { size: number; type: string; name?: string } | null;
  kind: 'watch' | 'reel';
  title: string;
  caption: string;
}): { valid: boolean; error?: string } {
  if (!input.file) {
    return { valid: false, error: 'Please select an MP4, WebM, or MOV video file.' };
  }
  const mime = (input.file.type || '').toLowerCase();
  const ext = (input.file.name || '').toLowerCase();
  const extOk = ext.endsWith('.mp4') || ext.endsWith('.webm') || ext.endsWith('.mov') || ext.endsWith('.mkv');
  if (!ALLOWED_VIDEO_MIME_TYPES.includes(mime) && !extOk) {
    return { valid: false, error: 'Only MP4, WebM, MOV, or MKV video files are supported.' };
  }
  if (input.file.size <= 0) {
    return { valid: false, error: 'Selected video file appears to be empty.' };
  }
  if (input.kind === 'watch' && !input.title.trim()) {
    return { valid: false, error: 'Please add a title for your Watch video.' };
  }
  if (input.title.length > 160) {
    return { valid: false, error: 'Video title cannot exceed 160 characters.' };
  }
  if (input.caption.length > 2000) {
    return { valid: false, error: 'Caption cannot exceed 2,000 characters.' };
  }
  return { valid: true };
}

export function filterWatchVideos<
  T extends {
    id: string;
    authorId: string;
    kind: 'watch' | 'reel';
    title: string;
    caption: string;
    authorName: string;
    category: string;
  },
>(
  videos: T[],
  options: {
    tab: 'discover' | 'watchlist' | 'saved';
    savedIds: ReadonlySet<string>;
    friendIds: ReadonlySet<string>;
    myUid?: string;
    category: string;
    searchQuery: string;
  }
): T[] {
  const q = options.searchQuery.trim().toLowerCase();
  return videos.filter((v) => {
    if (options.tab === 'saved' && !options.savedIds.has(v.id)) return false;
    if (
      options.tab === 'watchlist' &&
      !options.savedIds.has(v.id) &&
      !options.friendIds.has(v.authorId) &&
      v.authorId !== options.myUid
    ) {
      return false;
    }
    if (options.category !== 'All' && v.category !== options.category) return false;
    if (q) {
      const hay = `${v.title} ${v.caption} ${v.authorName} ${v.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function formatVideoDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatCompactCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.floor(n));
}

export const MARKETPLACE_CATEGORIES = [
  'Vehicles',
  'Electronics',
  'Property Rentals',
  'Clothing & Accessories',
  'Furniture',
  'Free Stuff',
  'Classifieds',
] as const;

export const BANGLADESH_LOCATIONS = [
  'Dhaka',
  'Chattogram',
  'Sylhet',
  'Rajshahi',
  'Khulna',
  'Barishal',
  'Rangpur',
  'Mymensingh',
] as const;

export const LISTING_CONDITIONS = [
  'New',
  'Used - Like New',
  'Used - Good',
  'Used - Fair',
] as const;

export function formatListingPrice(price: number, currency: 'BDT' | 'USD' = 'BDT'): string {
  const safe = Number.isFinite(price) && price >= 0 ? Math.round(price) : 0;
  const formatted = safe.toLocaleString('en-US');
  return currency === 'USD' ? `$${formatted}` : `৳${formatted}`;
}

export type ListingSortOrder = 'newest' | 'price_asc' | 'price_desc';

export function filterAndSortListings<
  T extends {
    title: string;
    description: string;
    category: string;
    location: string;
    price: number;
    createdAt?: unknown;
  },
>(
  listings: T[],
  options: {
    category: string;
    searchQuery: string;
    locationQuery?: string;
    minPrice?: number | null;
    maxPrice?: number | null;
    sortBy: ListingSortOrder;
  }
): T[] {
  const q = options.searchQuery.trim().toLowerCase();
  const locQ = (options.locationQuery || '').trim().toLowerCase();

  const filtered = listings.filter((item) => {
    if (options.category !== 'All') {
      const matchesCategory =
        item.category === options.category ||
        (options.category === 'Clothing & Accessories' && item.category === 'Clothing');
      if (!matchesCategory) return false;
    }
    if (typeof options.minPrice === 'number' && Number.isFinite(options.minPrice) && item.price < options.minPrice) {
      return false;
    }
    if (typeof options.maxPrice === 'number' && Number.isFinite(options.maxPrice) && item.price > options.maxPrice) {
      return false;
    }
    if (locQ && !item.location.toLowerCase().includes(locQ)) {
      return false;
    }
    if (q) {
      const hay = `${item.title} ${item.description} ${item.category} ${item.location}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (options.sortBy === 'price_asc') return a.price - b.price;
    if (options.sortBy === 'price_desc') return b.price - a.price;
    return timestampToMs(b.createdAt) - timestampToMs(a.createdAt);
  });
}

export function buildListingMessageDraft(listing: {
  sellerName: string;
  title: string;
  price: number;
  currency: 'BDT' | 'USD';
  location: string;
}): string {
  const priceStr = formatListingPrice(listing.price, listing.currency);
  return `Hi ${listing.sellerName}, is "${listing.title}" (${priceStr}) in ${listing.location} still available?`;
}

export interface MemoryEntry<T> {
  post: T;
  badge: string;
}

export function classifyUserMemories<
  T extends {
    id: string;
    createdAt?: unknown;
    reactionCounts?: ReactionCounts;
    commentCount?: number;
    shareCount?: number;
  },
>(posts: T[], nowMs = Date.now()): { onThisDay: MemoryEntry<T>[]; highlights: MemoryEntry<T>[] } {
  const now = new Date(nowMs);
  const todayMonth = now.getMonth();
  const todayDate = now.getDate();
  const todayDay = now.getDay();
  const todayYear = now.getFullYear();

  const onThisDay: MemoryEntry<T>[] = [];
  const remaining: { post: T; score: number; createdMs: number }[] = [];

  for (const post of posts) {
    const createdMs = timestampToMs(post.createdAt);
    if (!createdMs) continue;
    const d = new Date(createdMs);
    const diffDays = Math.floor((nowMs - createdMs) / (24 * 60 * 60 * 1000));

    if (d.getMonth() === todayMonth && d.getDate() === todayDate && d.getFullYear() < todayYear) {
      const yrs = todayYear - d.getFullYear();
      onThisDay.push({ post, badge: `${yrs} ${yrs === 1 ? 'year' : 'years'} ago` });
      continue;
    }

    if (d.getDate() === todayDate && diffDays >= 27) {
      const months = Math.max(1, Math.round(diffDays / 30));
      onThisDay.push({ post, badge: `${months} ${months === 1 ? 'month' : 'months'} ago` });
      continue;
    }

    if (d.getDay() === todayDay && diffDays >= 7 && diffDays < 27) {
      const weeks = Math.max(1, Math.floor(diffDays / 7));
      onThisDay.push({ post, badge: `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago` });
      continue;
    }

    const reactions = aggregateReactions(post.reactionCounts).total;
    const score = reactions + (post.commentCount || 0) * 2 + (post.shareCount || 0) * 3;
    remaining.push({ post, score, createdMs });
  }

  onThisDay.sort((a, b) => timestampToMs(b.post.createdAt) - timestampToMs(a.post.createdAt));

  remaining.sort((a, b) => b.score - a.score || b.createdMs - a.createdMs);
  const highlights: MemoryEntry<T>[] = remaining.slice(0, 12).map(({ post, createdMs }) => {
    const diffDays = Math.max(0, Math.floor((nowMs - createdMs) / (24 * 60 * 60 * 1000)));
    const badge =
      diffDays === 0
        ? 'From today'
        : diffDays < 7
          ? `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`
          : `${Math.floor(diffDays / 7)}w ago`;
    return { post, badge };
  });

  return { onThisDay, highlights };
}

export const ADMIN_EMAIL = 'mirpurentertainmentnetwork@gmail.com';
export const VANISH_LIFETIME_MS = 24 * 60 * 60 * 1000;

export function isBanglabookAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === ADMIN_EMAIL;
}

export function extractFirstHttpUrl(text: string): string | null {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s<>"'`)\]]+/i);
  if (!match) return null;
  const cleaned = match[0].replace(/[.,!?;:]+$/, '');
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function validatePollInput(
  question: string,
  options: string[]
): { valid: boolean; error?: string; cleanOptions: string[] } {
  const q = question.trim();
  const cleanOptions = options.map((o) => o.trim()).filter(Boolean);
  if (!q) {
    return { valid: false, error: 'Poll question is required.', cleanOptions };
  }
  if (q.length > 200) {
    return { valid: false, error: 'Poll question cannot exceed 200 characters.', cleanOptions };
  }
  if (cleanOptions.length < 2 || cleanOptions.length > 4) {
    return { valid: false, error: 'Polls require between 2 and 4 options.', cleanOptions };
  }
  return { valid: true, cleanOptions };
}

export function applyPollVote(poll: PostPoll, uid: string, optionId: string, nowMs = Date.now()): PostPoll {
  if (poll.expiresAtMs && nowMs > poll.expiresAtMs) {
    return poll;
  }
  const previousOptionId = poll.votesByUid?.[uid];
  if (previousOptionId === optionId) {
    return poll;
  }
  const nextVotesByUid: Record<string, string> = { ...(poll.votesByUid || {}), [uid]: optionId };
  const nextVotedUids = poll.votedUids.includes(uid) ? [...poll.votedUids] : [...poll.votedUids, uid].slice(0, 500);
  const nextOptions = poll.options.map((opt) => {
    let votes = opt.votes || 0;
    if (opt.id === previousOptionId && votes > 0) votes -= 1;
    if (opt.id === optionId) votes += 1;
    return { ...opt, votes };
  });
  return {
    ...poll,
    options: nextOptions,
    votedUids: nextVotedUids,
    votesByUid: nextVotesByUid,
  };
}

export function isMessageVanished(
  msg: { readAtMs?: number; deletedForEveryone?: boolean },
  vanishMode?: boolean,
  nowMs = Date.now()
): boolean {
  if (!vanishMode) return false;
  if (!msg.readAtMs || msg.readAtMs <= 0) return false;
  return nowMs - msg.readAtMs >= VANISH_LIFETIME_MS;
}

export function isPostPublishedNow(
  post: { scheduledAtMs?: number; authorId: string },
  viewerUid?: string | null,
  nowMs = Date.now()
): boolean {
  if (!post.scheduledAtMs || post.scheduledAtMs <= 0) return true;
  if (viewerUid && post.authorId === viewerUid) return true;
  return nowMs >= post.scheduledAtMs;
}

export function upsertRecentAccount(
  list: RecentAccountRecord[],
  next: RecentAccountRecord
): RecentAccountRecord[] {
  const safeNext: RecentAccountRecord = {
    uid: next.uid,
    email: next.email,
    name: next.name,
    avatarFileId: next.avatarFileId,
    lastSignedInMs: next.lastSignedInMs,
  };
  const filtered = list.filter((item) => item.uid !== safeNext.uid && item.email !== safeNext.email);
  return [safeNext, ...filtered].slice(0, 5);
}

export function normalizeSearchQuery(rawQuery: string): string {
  return (rawQuery || '').trim().replace(/^@+/, '').toLowerCase();
}

export function matchesUserSearch(
  user: {
    uid?: string;
    name?: string;
    nameLower?: string;
    username?: string;
    hometown?: string;
    work?: string;
    education?: string;
  },
  rawQuery: string
): boolean {
  const rawLower = (rawQuery || '').trim().toLowerCase();
  if (!rawLower) return true;
  const noAt = normalizeSearchQuery(rawQuery);
  if (!noAt) return true;

  const haystack = [
    user.name || '',
    user.nameLower || '',
    user.username || '',
    user.username ? `@${user.username}` : '',
    user.hometown || '',
    user.work || '',
    user.education || '',
    user.uid || '',
  ]
    .join(' ')
    .toLowerCase();

  if (haystack.includes(rawLower) || haystack.includes(noAt)) {
    return true;
  }

  const tokens = noAt.split(/\s+/).filter(Boolean);
  return tokens.length > 1 && tokens.every((tok) => haystack.includes(tok));
}

export function matchesPostSearch(
  post: {
    text?: string;
    authorName?: string;
    feeling?: string;
    linkPreview?: { title?: string; description?: string; siteName?: string };
  },
  rawQuery: string
): boolean {
  const noAt = normalizeSearchQuery(rawQuery);
  if (!noAt) return true;

  const haystack = [
    post.text || '',
    post.authorName || '',
    post.feeling || '',
    post.linkPreview?.title || '',
    post.linkPreview?.description || '',
    post.linkPreview?.siteName || '',
  ]
    .join(' ')
    .toLowerCase();

  return haystack.includes(noAt);
}
