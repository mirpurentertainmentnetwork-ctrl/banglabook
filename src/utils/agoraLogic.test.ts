import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCallChannelName,
  buildReplayTitle,
  canTransitionCallStatus,
  countCoHostRequests,
  formatCallDuration,
  mapUidToAgoraNumber,
  pickLoudestSpeakerUid,
  resolveAgoraCapabilityFlags,
} from './agoraLogic';

test('mapUidToAgoraNumber maps Firebase string UIDs deterministically to positive 32-bit integers', () => {
  const a = mapUidToAgoraNumber('7s8xuvSYXSfw5d4soAw0QXFndp72');
  const b = mapUidToAgoraNumber('7s8xuvSYXSfw5d4soAw0QXFndp72');
  const c = mapUidToAgoraNumber('differentUid123');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.ok(a > 0 && a <= 2_147_483_647);
  assert.equal(mapUidToAgoraNumber(12345), 12345);
});

test('canTransitionCallStatus enforces valid call lifecycle transitions', () => {
  assert.equal(canTransitionCallStatus('ringing', 'active'), true);
  assert.equal(canTransitionCallStatus('ringing', 'declined'), true);
  assert.equal(canTransitionCallStatus('active', 'ended'), true);
  assert.equal(canTransitionCallStatus('ended', 'active'), false);
  assert.equal(canTransitionCallStatus('declined', 'active'), false);
});

test('formatCallDuration and buildCallChannelName format cleanly', () => {
  assert.equal(formatCallDuration(5), '00:05');
  assert.equal(formatCallDuration(125), '02:05');
  assert.equal(formatCallDuration(3665), '1:01:05');
  assert.match(buildCallChannelName('abc-123'), /^bb_call_abc-123$/);
});

test('pickLoudestSpeakerUid, countCoHostRequests, and buildReplayTitle work accurately', () => {
  assert.equal(
    pickLoudestSpeakerUid([
      { uid: 101, level: 4 },
      { uid: 202, level: 35 },
      { uid: 303, level: 18 },
    ]),
    '202'
  );
  assert.equal(pickLoudestSpeakerUid([{ uid: 101, level: 2 }]), null);

  assert.deepEqual(
    countCoHostRequests([
      { status: 'requested' },
      { status: 'requested' },
      { status: 'accepted' },
      { status: 'declined' },
    ]),
    { pending: 2, accepted: 1 }
  );

  assert.equal(buildReplayTitle('Dhaka Vlog', 'Arif'), 'Dhaka Vlog (Live Replay)');
  assert.equal(buildReplayTitle('', 'Arif'), 'Arif Live Replay');
});

test('resolveAgoraCapabilityFlags supports App ID + Certificate without Customer ID/Secret', () => {
  const idAndCertOnly = resolveAgoraCapabilityFlags({
    appId: 'app-123',
    appCertificate: 'cert-456',
    geminiKey: 'gem-789',
  });
  assert.equal(idAndCertOnly.configured, true);
  assert.equal(idAndCertOnly.tokenRequired, true);
  assert.equal(idAndCertOnly.convoAiConfigured, false);
  assert.equal(idAndCertOnly.aiVoiceReady, true);

  const idOnly = resolveAgoraCapabilityFlags({ appId: 'app-123' });
  assert.equal(idOnly.configured, true);
  assert.equal(idOnly.tokenRequired, false);
  assert.equal(idOnly.convoAiConfigured, false);

  const empty = resolveAgoraCapabilityFlags({});
  assert.equal(empty.configured, false);
  assert.equal(empty.tokenRequired, false);
});

