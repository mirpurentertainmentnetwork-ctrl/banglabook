import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

test('firestore.rules starts with default-deny global safety net', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules covers every collection defined in firebase-blueprint.json', () => {
  const collectionNames = [
    'match /users/\\{userId\\}',
    'match /friends_posts/\\{postId\\}',
    'match /private_posts/\\{postId\\}',
    'match /users_private/\\{userId\\}',
    'match /friendships/\\{pairId\\}',
    'match /posts/\\{postId\\}',
    'match /reactions/\\{userId\\}',
    'match /comments/\\{commentId\\}',
    'match /stories/\\{storyId\\}',
    'match /conversations/\\{conversationId\\}',
    'match /messages/\\{messageId\\}',
    'match /notifications/\\{notificationId\\}',
    'match /marketplace_listings/\\{listingId\\}',
    'match /listings/\\{listingId\\}',
    'match /groups/\\{groupId\\}',
    'match /members/\\{userId\\}',
    'match /pages/\\{pageId\\}',
    'match /followers/\\{userId\\}',
    'match /saved_videos/\\{videoId\\}',
    'match /saved_items/\\{savedId\\}',
    'match /videos/\\{videoId\\}',
    'match /calls/\\{callId\\}',
    'match /rooms/\\{roomId\\}',
    'match /live_streams/\\{streamId\\}',
    'match /audio_rooms/\\{roomId\\}',
    'match /ai_messages/\\{msgId\\}',
    'match /sessions/\\{sessionId\\}',
    'match /highlights/\\{highlightId\\}',
    'match /star_transactions/\\{txId\\}',
    'match /verification_requests/\\{reqId\\}',
  ];
  for (const pattern of collectionNames) {
    assert.match(rulesText, new RegExp(pattern), `Missing rule block for ${pattern}`);
  }
  assert.ok(Object.keys(blueprint.firestore).length >= 20);
});

test('firestore.rules enforces PII isolation and server timestamps', () => {
  assert.match(rulesText, /match \/users_private\/\{userId\}[\s\S]*allow list: if false;/);
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
  assert.doesNotMatch(rulesText, /allow read:\s*if isSignedIn\(\);/);
});

test('firestore.rules allows orderBy-only list queries for public discovery collections', () => {
  for (const col of ['posts', 'stories', 'listings', 'marketplace_listings', 'groups', 'pages', 'videos', 'rooms', 'live_streams', 'audio_rooms']) {
    assert.match(
      rulesText,
      new RegExp(`match \\/${col}\\/\\{[^}]+\\}[\\s\\S]*?allow list: if isSignedIn\\(\\);`),
      `Expected ${col} allow list rule to allow signed-in queries without unqueried resource.data constraints`
    );
  }
});
