// SPDX-License-Identifier: Apache-2.0
// UNIT: a loop of a Play effect asked for before the effect is made. The only private import is the built
// packages/engine/dist/web/play/playAudio.js, the sound of a play game, given a test-owned mixer that makes each sound
// when the test says and records the voices it is asked to play; the scope is a genuine Engine's. These cases state
// what is asked of the mixer, not what a browser plays: examples/play is heard there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '@egret/engine';
import { createPlayAudio } from '../../packages/engine/dist/web/play/playAudio.js';
import { host } from '../helpers/engine.mjs';

const TUNE = [
  { wave: 'square', from: 440, seconds: 0.2 },
  { wave: 'square', from: 660, seconds: 0.2 }
];
/** Lets the sound the test made reach the loops that wait for it. */
const settled = () => new Promise(resolve => setImmediate(resolve));

/** A mixer whose sounds are made when the test says, and the voices it was asked to play, with what was done to them. */
function heldMixer() {
  const making = [],
    voices = [];
  const mixer = {
    decode() {
      return new Promise(resolve => making.push(() => resolve({ release() {} })));
    },
    play(sound, options) {
      const voice = {
        sound,
        options,
        done: [],
        state: 'playing',
        ended: new Promise(() => {}),
        setVolume: value => voice.done.push(['volume', value]),
        setRate: value => voice.done.push(['rate', value]),
        setPan: value => voice.done.push(['pan', value]),
        stop: given => voice.done.push(['stop', given]),
        pause: () => voice.done.push(['pause']),
        resume: () => voice.done.push(['resume'])
      };
      voices.push(voice);
      return voice;
    }
  };
  return { mixer, making, voices };
}

async function gameAudio(t, mixer, state = { paused: false }) {
  const engine = await createEngine({ host: host().adapter });
  t.after(() => engine.dispose());
  return createPlayAudio({
    mixer,
    enabled: true,
    scope: engine.createScope(),
    disposed: () => false,
    paused: () => state.paused
  });
}

test('PA01 a loop asked for before its effect is made starts when it is made, as the loop and the effects are then', async t => {
  const { mixer, making, voices } = heldMixer();
  const audio = await gameAudio(t, mixer);
  audio.sfx.define('tune', TUNE);
  const early = audio.sfx.loop('tune', { volume: 0.5, pitch: 2, pan: -1, fadeIn: 0.3 });
  assert.equal(making.length, 1);
  assert.equal(voices.length, 0);
  assert.equal(early.stopped, false);
  early.volume = 0.8;
  audio.sfx.volume = 0.5;
  making[0]();
  await settled();
  assert.equal(voices.length, 1);
  assert.deepEqual(voices[0].options, { loop: true, volume: 0, rate: 2, pan: -1, whileSilent: 'start', fadeIn: 0.3 });
  assert.deepEqual(voices[0].done, [['volume', 0.4]]);
  early.volume = 1;
  assert.deepEqual(voices[0].done.at(-1), ['volume', 0.5]);
  // One asked for once it is made starts at once.
  audio.sfx.loop('tune');
  assert.equal(voices.length, 2);
  assert.equal(voices[1].sound, voices[0].sound);
});

test('PA02 a loop stopped before its effect is made, or by a restart, never starts', async t => {
  const { mixer, making, voices } = heldMixer();
  const audio = await gameAudio(t, mixer);
  audio.sfx.define('tune', TUNE);
  const stopped = audio.sfx.loop('tune');
  stopped.stop();
  audio.sfx.loop('tune');
  audio.stopLoops();
  making[0]();
  await settled();
  assert.equal(stopped.stopped, true);
  assert.equal(voices.length, 0);
});

test('PA03 a loop whose effect is made while the game is paused starts held, and a mute is kept', async t => {
  const { mixer, making, voices } = heldMixer();
  const state = { paused: false };
  const audio = await gameAudio(t, mixer, state);
  audio.sfx.define('tune', TUNE);
  audio.sfx.loop('tune', { volume: 0.5 });
  audio.sfx.muted = true;
  state.paused = true;
  audio.hold(true);
  making[0]();
  await settled();
  assert.equal(voices.length, 1);
  assert.deepEqual(voices[0].done, [['volume', 0], ['pause']]);
  state.paused = false;
  audio.hold(false);
  audio.sfx.muted = false;
  assert.deepEqual(voices[0].done.slice(2), [['resume'], ['volume', 0.5]]);
});

test('PA04 an effect defined again while it is made starts the waiting loop with the later recipe', async t => {
  const { mixer, making, voices } = heldMixer();
  const audio = await gameAudio(t, mixer);
  audio.sfx.define('tune', TUNE);
  audio.sfx.loop('tune');
  audio.sfx.define('tune', TUNE.slice(1));
  assert.equal(making.length, 2);
  making[0]();
  await settled();
  assert.equal(voices.length, 0);
  making[1]();
  await settled();
  assert.equal(voices.length, 1);
});
