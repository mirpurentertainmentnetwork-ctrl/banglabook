import test from 'node:test';
import assert from 'node:assert/strict';
import { isFirestoreUnavailableError, mergeByIdSorted } from './localCache';

test('isFirestoreUnavailableError detects offline/not-found errors while preserving permission-denied', () => {
  assert.equal(
    isFirestoreUnavailableError(new Error('Failed to get document because the client is offline.')),
    true
  );
  assert.equal(
    isFirestoreUnavailableError(new Error("404 NOT_FOUND: Database '(default)' not found.")),
    true
  );
  assert.equal(
    isFirestoreUnavailableError(new Error('Could not reach Cloud Firestore backend.')),
    true
  );
  assert.equal(
    isFirestoreUnavailableError(new Error('permission-denied: Missing or insufficient permissions.')),
    false
  );
  assert.equal(isFirestoreUnavailableError(new Error('Some unrelated validation failure')), false);
});

test('mergeByIdSorted combines remote and local items newest-first without dropping local entries', () => {
  const remote = [
    { id: 'p1', text: 'Remote older', createdAt: 1000 },
    { id: 'p2', text: 'Pending serverTimestamp', createdAt: null },
  ];
  const local = [
    { id: 'p2', text: 'Pending serverTimestamp', createdAt: 3000 },
    { id: 'p3', text: 'Offline-only upload', createdAt: 4000 },
  ];

  const merged = mergeByIdSorted(remote, local);
  assert.deepEqual(
    merged.map((m) => m.id),
    ['p3', 'p2', 'p1']
  );
  assert.equal(merged[1].createdAt, 3000);
});
