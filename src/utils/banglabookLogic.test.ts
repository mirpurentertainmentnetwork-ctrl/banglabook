import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateReactions,
  applyPollVote,
  applyReactionDelta,
  BANGLADESH_LOCATIONS,
  buildListingMessageDraft,
  canViewPost,
  classifyUserMemories,
  detectMediaKind,
  extractFirstHttpUrl,
  filterAndSortListings,
  filterWatchVideos,
  formatCompactCount,
  formatListingPrice,
  formatRelativeTime,
  formatVideoDuration,
  getConversationId,
  getInitials,
  getPairId,
  inferMediaMimeType,
  isBanglabookAdminEmail,
  isMessageVanished,
  isPossibleManifestPath,
  isPostPublishedNow,
  isStoryActive,
  isValidFirebaseId,
  MARKETPLACE_CATEGORIES,
  matchesPostSearch,
  matchesUserSearch,
  normalizeSearchQuery,
  parseHttpRange,
  planChunkRanges,
  sanitizeUsername,
  STORY_LIFETIME_MS,
  upsertRecentAccount,
  validatePollInput,
  validatePostPayload,
  validateProfileUpdate,
  validateVideoUpload,
  VANISH_LIFETIME_MS,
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

test('validateVideoUpload enforces MP4/WebM/MOV/MKV mime types, supports large videos (>50MB), and requires Watch title', () => {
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
      file: { size: 120 * 1024 * 1024, type: 'video/mp4', name: 'large_vlog.mp4' },
      kind: 'reel',
      title: '',
      caption: 'Full HD vlog',
    }).valid,
    true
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
  assert.ok(MARKETPLACE_CATEGORIES.includes('Clothing & Accessories'));
  assert.ok(MARKETPLACE_CATEGORIES.includes('Free Stuff'));
  assert.ok(BANGLADESH_LOCATIONS.includes('Dhaka'));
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

test('extractFirstHttpUrl, validatePollInput, and applyPollVote work properly', () => {
  assert.equal(extractFirstHttpUrl('Check https://example.com/news?id=1!'), 'https://example.com/news?id=1');
  assert.equal(extractFirstHttpUrl('No link here'), null);

  assert.equal(validatePollInput('Best tea?', ['Sylhet', 'Srimangal']).valid, true);
  assert.equal(validatePollInput('Best tea?', ['Only one']).valid, false);

  const initialPoll = {
    question: 'Best biriyani?',
    options: [
      { id: 'o1', text: 'Kacchi', votes: 1 },
      { id: 'o2', text: 'Tehari', votes: 0 },
    ],
    votedUids: ['u1'],
    votesByUid: { u1: 'o1' },
  };
  const changedVote = applyPollVote(initialPoll, 'u1', 'o2');
  assert.equal(changedVote.options[0].votes, 0);
  assert.equal(changedVote.options[1].votes, 1);
  const secondVoter = applyPollVote(changedVote, 'u2', 'o2');
  assert.equal(secondVoter.options[1].votes, 2);
  assert.equal(secondVoter.votedUids.length, 2);
});

test('vanish mode, scheduled posts, admin check, and account switcher behave cleanly', () => {
  const now = 2_000_000_000_000;
  assert.equal(isMessageVanished({ readAtMs: now - VANISH_LIFETIME_MS - 10 }, true, now), true);
  assert.equal(isMessageVanished({ readAtMs: now - 1000 }, true, now), false);
  assert.equal(isMessageVanished({ readAtMs: now - VANISH_LIFETIME_MS - 10 }, false, now), false);

  const futurePost = { scheduledAtMs: now + 60_000, authorId: 'author_1' };
  assert.equal(isPostPublishedNow(futurePost, 'other_user', now), false);
  assert.equal(isPostPublishedNow(futurePost, 'author_1', now), true);
  assert.equal(isPostPublishedNow({ scheduledAtMs: now - 1000, authorId: 'author_1' }, 'other_user', now), true);

  assert.equal(isBanglabookAdminEmail('mirpurentertainmentnetwork@gmail.com'), true);
  assert.equal(isBanglabookAdminEmail('other@example.com'), false);

  const accs = upsertRecentAccount(
    [{ uid: 'u1', email: 'a@b.com', name: 'A', lastSignedInMs: 10 }],
    { uid: 'u1', email: 'a@b.com', name: 'A Updated', lastSignedInMs: 20 }
  );
  assert.equal(accs.length, 1);
  assert.equal(accs[0].name, 'A Updated');
});

test('inferMediaMimeType, detectMediaKind, isPossibleManifestPath, and planChunkRanges handle chunked Telegram playback', () => {
  assert.equal(inferMediaMimeType('photos/file_9.jpg'), 'image/jpeg');
  assert.equal(inferMediaMimeType('videos/clip.MOV'), 'video/quicktime');
  assert.equal(inferMediaMimeType('clip.bin', 'video/mp4'), 'video/mp4');
  assert.equal(detectMediaKind('application/octet-stream', 'story.mp4'), 'video');
  assert.equal(detectMediaKind('', 'voice.ogg'), 'audio');
  assert.equal(detectMediaKind('', 'avatar.webp'), 'image');

  assert.equal(isPossibleManifestPath('documents/video.bbmanifest.json'), true);
  assert.equal(isPossibleManifestPath('documents/file_42.json'), true);
  assert.equal(isPossibleManifestPath('videos/file_42.mp4'), false);

  const slices = planChunkRanges(
    [
      { fileId: 'c0', size: 1000 },
      { fileId: 'c1', size: 1000 },
      { fileId: 'c2', size: 500 },
    ],
    800,
    2199
  );
  assert.deepEqual(slices, [
    { fileId: 'c0', localStart: 800, localEnd: 999 },
    { fileId: 'c1', localStart: 0, localEnd: 999 },
    { fileId: 'c2', localStart: 0, localEnd: 199 },
  ]);
});

test('matchesUserSearch and matchesPostSearch handle @username handles, multi-token names, and post fields', () => {
  assert.equal(normalizeSearchQuery('  @Rahim.Ahmed '), 'rahim.ahmed');

  const user = {
    uid: 'uid_abc123',
    name: 'Rahim Uddin Ahmed',
    nameLower: 'rahim uddin ahmed',
    username: 'rahim.ahmed.uid12',
    hometown: 'Sylhet',
    work: 'Software Engineer',
    education: 'BUET',
  };

  assert.equal(matchesUserSearch(user, '@rahim.ahmed'), true);
  assert.equal(matchesUserSearch(user, 'rahim ahmed'), true);
  assert.equal(matchesUserSearch(user, 'Sylhet'), true);
  assert.equal(matchesUserSearch(user, 'BUET'), true);
  assert.equal(matchesUserSearch(user, 'uid_abc123'), true);
  assert.equal(matchesUserSearch(user, 'nonexistent'), false);

  const post = {
    text: 'Beautiful morning in Coxs Bazar!',
    authorName: 'Rahim Ahmed',
    feeling: 'excited',
    linkPreview: { title: 'Travel Bangladesh', description: 'Beach guide' },
  };
  assert.equal(matchesPostSearch(post, '@rahim'), true);
  assert.equal(matchesPostSearch(post, 'Travel Bangladesh'), true);
  assert.equal(matchesPostSearch(post, 'cricket'), false);
});
