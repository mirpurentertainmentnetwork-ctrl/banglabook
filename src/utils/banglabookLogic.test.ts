import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateReactions,
  applyReactionDelta,
  buildListingMessageDraft,
  canViewPost,
  classifyUserMemories,
  filterAndSortListings,
  filterWatchVideos,
  formatCompactCount,
  formatListingPrice,
  formatRelativeTime,
  formatVideoDuration,
  getConversationId,
  getInitials,
  getPairId,
  isStoryActive,
  isValidFirebaseId,
  MAX_VIDEO_BYTES,
  parseHttpRange,
  sanitizeUsername,
  STORY_LIFETIME_MS,
  validatePostPayload,
  validateProfileUpdate,
  validateVideoUpload,
} from './banglabookLogic';

test('getPairId and getConversationId are deterministic regardless of order', () => {
  assert.equal(getPairId('uid_b', 'uid_a'), 'uid_a_uid_b');
  assert.equal(getConversationId('uid_a', 'uid_b'), getConversationId('uid_b', 'uid_a'));
  assert.equal(isValidFirebaseId(getPairId('user1', 'user2')), true);
});

test('validatePostPayload rejects empty posts and enforces max length', () => {
  assert.equal(validatePostPayload({ text: '   ', mediaCount: 0, audience: 'Public' }).valid, false);
  assert.equal(validatePostPayload({ text: 'Hello Dhaka', mediaCount: 0, audience: 'Public' }).valid, true);
  assert.equal(validatePostPayload({ text: '', mediaCount: 1, audience: 'Friends' }).valid, true);
  assert.equal(validatePostPayload({ text: 'x'.repeat(5001), mediaCount: 0, audience: 'Public' }).valid, false);
  assert.equal(validatePostPayload({ text: 'ok', mediaCount: 11, audience: 'Public' }).valid, false);
});

test('validateProfileUpdate validates name and field boundaries', () => {
  assert.equal(validateProfileUpdate({ name: '' }).valid, false);
  assert.equal(validateProfileUpdate({ name: 'Arafat Rahman', bio: 'Dhaka, BD' }).valid, true);
  assert.equal(validateProfileUpdate({ name: 'Arafat', bio: 'a'.repeat(501) }).valid, false);
});

test('canViewPost enforces Public, Friends, and Only Me visibility', () => {
  const friends = new Set(['friend_1']);
  assert.equal(canViewPost({ authorId: 'stranger', audience: 'Public' }, 'me', friends), true);
  assert.equal(canViewPost({ authorId: 'stranger', audience: 'Friends' }, 'me', friends), false);
  assert.equal(canViewPost({ authorId: 'friend_1', audience: 'Friends' }, 'me', friends), true);
  assert.equal(canViewPost({ authorId: 'friend_1', audience: 'Only Me' }, 'me', friends), false);
  assert.equal(canViewPost({ authorId: 'me', audience: 'Only Me' }, 'me', friends), true);
});

test('isStoryActive expires stories after 24 hours', () => {
  const now = 1_700_000_000_000;
  assert.equal(isStoryActive({ createdAt: now - 1000 }, now), true);
  assert.equal(isStoryActive({ createdAt: now - STORY_LIFETIME_MS - 1 }, now), false);
});

test('aggregateReactions and applyReactionDelta maintain exact counts', () => {
  let counts = applyReactionDelta({}, null, 'like');
  counts = applyReactionDelta(counts, null, 'love');
  counts = applyReactionDelta(counts, 'like', 'haha');
  const summary = aggregateReactions(counts);
  assert.equal(summary.total, 2);
  assert.equal(counts.like, 0);
  assert.equal(counts.love, 1);
  assert.equal(counts.haha, 1);
});

test('parseHttpRange handles open-ended, closed, suffix, and invalid ranges', () => {
  assert.deepEqual(parseHttpRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseHttpRange('bytes=500-', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseHttpRange('bytes=-200', 1000), { start: 800, end: 999 });
  assert.equal(parseHttpRange('bytes=1200-1300', 1000), null);
  assert.equal(parseHttpRange('invalid', 1000), null);
});

test('sanitizeUsername, getInitials, and formatRelativeTime produce clean strings', () => {
  assert.equal(sanitizeUsername('Tahmid Hasan!', '12345678'), 'tahmid.hasan.123456');
  assert.equal(getInitials('Nusrat Jahan'), 'NJ');
  assert.equal(formatRelativeTime(1000, 'en', 121_000), '2m');
  assert.equal(formatRelativeTime(1000, 'bn', 121_000), '2 মি.');
});

test('validateVideoUpload enforces MP4/WebM mime types, 50MB limit, and Watch title', () => {
  assert.equal(validateVideoUpload({ file: null, kind: 'reel', title: '', caption: '' }).valid, false);
  assert.equal(
    validateVideoUpload({
      file: { size: 1024, type: 'image/png', name: 'pic.png' },
      kind: 'reel',
      title: '',
      caption: 'hi',
    }).valid,
    false
  );
  assert.equal(
    validateVideoUpload({
      file: { size: MAX_VIDEO_BYTES + 1, type: 'video/mp4', name: 'big.mp4' },
      kind: 'reel',
      title: '',
      caption: '',
    }).valid,
    false
  );
  assert.equal(
    validateVideoUpload({
      file: { size: 5_000_000, type: 'video/mp4', name: 'clip.mp4' },
      kind: 'watch',
      title: '   ',
      caption: '',
    }).valid,
    false
  );
  assert.equal(
    validateVideoUpload({
      file: { size: 5_000_000, type: 'video/webm', name: 'clip.webm' },
      kind: 'reel',
      title: '',
      caption: 'Dhaka Sunset',
    }).valid,
    true
  );
});

test('filterWatchVideos, formatVideoDuration, and formatCompactCount work accurately', () => {
  const items = [
    { id: 'v1', authorId: 'u1', kind: 'watch' as const, title: 'Padma Bridge', caption: 'Drone shot', authorName: 'Tariq', category: 'Vlog' },
    { id: 'v2', authorId: 'u2', kind: 'watch' as const, title: 'Cricket Highlights', caption: 'Mirpur', authorName: 'Sadia', category: 'Sports' },
  ];
  assert.equal(
    filterWatchVideos(items, {
      tab: 'saved',
      savedIds: new Set(['v2']),
      friendIds: new Set(),
      category: 'All',
      searchQuery: '',
    }).length,
    1
  );
  assert.equal(
    filterWatchVideos(items, {
      tab: 'discover',
      savedIds: new Set(),
      friendIds: new Set(),
      category: 'All',
      searchQuery: 'padma',
    })[0].id,
    'v1'
  );
  assert.equal(formatVideoDuration(125), '2:05');
  assert.equal(formatCompactCount(1540), '1.5K');
  assert.equal(formatCompactCount(2_000_000), '2M');
});

test('formatListingPrice, filterAndSortListings, and buildListingMessageDraft work correctly', () => {
  assert.equal(formatListingPrice(45000, 'BDT'), '৳45,000');
  assert.equal(formatListingPrice(120, 'USD'), '$120');

  const items = [
    { id: '1', title: 'Honda Civic', description: 'Clean sedan', category: 'Vehicles', location: 'Dhaka', price: 1500000, createdAt: 100 },
    { id: '2', title: 'MacBook Pro', description: 'M3 laptop', category: 'Electronics', location: 'Chattogram', price: 165000, createdAt: 200 },
    { id: '3', title: 'Gaming Chair', description: 'Ergonomic', category: 'Furniture', location: 'Dhaka', price: 18000, createdAt: 300 },
  ];

  const sortedAsc = filterAndSortListings(items, {
    category: 'All',
    searchQuery: '',
    locationQuery: 'dhaka',
    minPrice: 10000,
    maxPrice: 2000000,
    sortBy: 'price_asc',
  });
  assert.deepEqual(sortedAsc.map((x) => x.id), ['3', '1']);

  const draft = buildListingMessageDraft({
    sellerName: 'Karim',
    title: 'MacBook Pro',
    price: 165000,
    currency: 'BDT',
    location: 'Dhaka',
  });
  assert.match(draft, /৳165,000/);
  assert.match(draft, /MacBook Pro/);
});

test('classifyUserMemories groups anniversaries into onThisDay and others into highlights', () => {
  const now = new Date(2026, 5, 10, 12, 0, 0).getTime();
  const oneYearAgo = new Date(2025, 5, 10, 9, 0, 0).getTime();
  const twoWeeksAgo = new Date(2026, 4, 27, 9, 0, 0).getTime();
  const threeDaysAgo = new Date(2026, 5, 7, 9, 0, 0).getTime();

  const res = classifyUserMemories(
    [
      { id: 'p_year', createdAt: oneYearAgo, reactionCounts: { like: 2 }, commentCount: 0, shareCount: 0 },
      { id: 'p_week', createdAt: twoWeeksAgo, reactionCounts: { love: 1 }, commentCount: 0, shareCount: 0 },
      { id: 'p_recent', createdAt: threeDaysAgo, reactionCounts: { like: 10 }, commentCount: 2, shareCount: 0 },
    ],
    now
  );

  assert.equal(res.onThisDay.length, 2);
  assert.equal(res.onThisDay[0].post.id, 'p_week');
  assert.equal(res.onThisDay[1].badge, '1 year ago');
  assert.equal(res.highlights[0].post.id, 'p_recent');
});

