// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAndroidPortableProject } from './portable-android.mjs';

function projectWith(native) {
  let host;
  const player = createAndroidPortableProject({width: 32, height: 24, openGame(services) {
    host = services;
    return {width: 32, height: 24, pages: [], capture() {}, close() {}};
  }}, native);
  return {player, get host() { return host; }};
}

test('Android forwards the portable audio contract, including frame ranges and lifecycle', async t => {
  const calls = [];
  const native = {
    audioPlay(...args) { calls.push(['play', ...args]); return 17; },
    audioGain(id, gain) { calls.push(['gain', id, gain]); return true; },
    audioStop(id) { calls.push(['stop', id]); return true; },
    audioAlive(id) { calls.push(['alive', id]); return true; },
    audioMaster(gain) { calls.push(['master', gain]); return true; },
  };
  const p = projectWith(native);
  t.after(() => p.player.close());
  await p.player.start();
  const audio = p.host.audio;
  assert.equal(audio.play('audio/cues.wav', {first: 240, count: 360, loop: true, gain: .25, pan: -.5}), 17);
  assert.equal(audio.gain(17, .75), true);
  assert.equal(audio.alive(17), true);
  p.player.pause();
  assert.equal(audio.play('audio/cues.wav'), 0);
  p.player.resume();
  assert.equal(audio.play('audio/road.wav'), 17);
  assert.equal(audio.master(.8), true);
  assert.equal(audio.stop(17), true);
  await p.player.close();
  assert.equal(audio.play('audio/road.wav'), 0);
  assert.equal(audio.stop(17), false);
  assert.deepEqual(calls, [
    ['play', 'audio/cues.wav', 240, 360, true, .25, -.5], ['gain', 17, .75], ['alive', 17],
    ['play', 'audio/road.wav', 0, 0, false, 1, 0], ['master', .8], ['stop', 17],
  ]);
});

test('Android does not advertise incomplete portable audio services', async t => {
  const p = projectWith({audioPlay() { assert.fail('partial service should never be called'); }});
  t.after(() => p.player.close());
  await p.player.start();
  assert.equal(p.host.audio, undefined);
});
