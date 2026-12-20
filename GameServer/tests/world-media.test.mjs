// SPDX-License-Identifier: Apache-2.0
// A deterministic transport double tests device ownership, not microphone quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinWorldMedia } from '../extensions/agoraClient.mjs';

function fixture(role, kind) {
  const grant = { uid: 17, role, kind, channel: 'valley', appId: 'fixture', token: 'first' };
  const events = new Map();
  const calls = [];
  const track = {
    close() { calls.push('close'); },
    stop() { calls.push('stop'); },
    async setMuted(value) { calls.push(['muted', value]); },
  };
  const client = {
    on(name, fn) { events.set(name, fn); },
    off(name, fn) { assert.equal(events.get(name), fn); events.delete(name); },
    async join(...args) { calls.push(args); },
    async setClientRole(value) { calls.push(value); },
    async publish(input) { assert.equal(input, track); calls.push('publish'); },
    async subscribe(user, type) { calls.push(['subscribe', user.uid, type]); },
    async renewToken(token) { calls.push(['renew', token]); },
    async leave() { calls.push('leave'); },
  };
  const sdk = {
    createClient(options) { assert.equal(options.mode, 'live'); return client; },
    async createMicrophoneAudioTrack() { calls.push('mic'); return track; },
    async createCustomVideoTrack() { calls.push('video'); return track; },
  };
  const opts = { kind, sdk, authorize: async () => ({ ...grant }),
    onTrack: (remote, uid, type) => calls.push(['track', uid, type]),
    onError: error => calls.push(['error', error.message]) };
  return { opts, calls, events, grant, track };
}

test('voice transmits only after opt-in, mutes, renews and exits after loss of role', async () => {
  const { opts, calls, events, grant } = fixture('speaker', 'voice');
  const media = await joinWorldMedia(opts);
  assert.deepEqual(calls, ['host', ['fixture', 'valley', 'first', 17]]);
  await assert.rejects(media.broadcast({}), /PUBLISH_FORBIDDEN/);
  await media.microphone();
  await media.mute();
  await assert.rejects(media.microphone(), /ALREADY_PUBLISHING/);
  grant.token = 'second';
  await events.get('token-privilege-will-expire')();
  grant.role = 'audience';
  await events.get('token-privilege-will-expire')();
  await media.leave();
  assert.equal(events.size, 0);
  assert.deepEqual(calls.slice(2), ['mic', 'publish', ['muted', true], ['renew', 'second'],
    'close', 'leave', ['error', 'MEDIA_GRANT_CHANGED']]);
});

test('audience cannot acquire devices, receives the stream and releases a remote track once', async () => {
  const { opts, calls, events, track } = fixture('audience', 'live');
  const media = await joinWorldMedia(opts);
  await assert.rejects(media.microphone(), /PUBLISH_FORBIDDEN/);
  await assert.rejects(media.broadcast({}), /PUBLISH_FORBIDDEN/);
  const user = { uid: 41, videoTrack: track };
  await events.get('user-published')(user, 'video');
  events.get('user-left')(user);
  await media.leave();
  assert.deepEqual(calls.slice(2), [['subscribe', 41, 'video'], ['track', 41, 'video'], 'stop', 'leave']);
});

test('a live host publishes game video and cleans up late device access after exit', async () => {
  const { opts, calls, track } = fixture('host', 'live');
  const media = await joinWorldMedia(opts);
  await media.broadcast({});
  const late = Promise.withResolvers();
  opts.sdk.createMicrophoneAudioTrack = () => late.promise;
  const pending = media.microphone();
  await Promise.all([media.leave(), media.leave()]);
  late.resolve(track);
  await assert.rejects(pending, /MEDIA_CLOSED/);
  assert.deepEqual(calls.slice(2), ['video', 'publish', 'close', 'leave', 'close']);
});

test('disconnecting the map leaves media even if the credential is still valid', async () => {
  const { opts, calls, events } = fixture('speaker', 'voice');
  const lifetime = new AbortController();
  const session = await joinWorldMedia({ ...opts, signal: lifetime.signal });
  await session.microphone();
  lifetime.abort();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events.size, 0);
  assert.deepEqual(calls.slice(-2), ['close', 'leave']);
  await assert.rejects(session.microphone(), /PUBLISH_FORBIDDEN/);
  await assert.rejects(joinWorldMedia({ ...opts, signal: lifetime.signal }), /WORLD_CLOSED/);
});
