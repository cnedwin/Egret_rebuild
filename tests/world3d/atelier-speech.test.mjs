// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCutscene3D } from '@egret/engine/world3d';
import { createSpeech, sampleLine } from '../../examples/open-world/atelier/speech.mjs';
import { trackFromTiming, trackFromWav } from '../../tools/lip-sync.mjs';
import { writeWav } from '../../tools/lip-sync/wav.mjs';

const rest = { jaw: 0, round: 0, smile: 0 };
const track = (times, shapes) => ({ type: 'face', face: 'actor', layer: 'mouth', curves: { times, shapes } });

test('The sample line is exactly reproducible offline from Mandarin cues with a silent gap', () => {
  const cues = [
    { 'start': 0.16, 'end': 0.53, 'text': '风' },
    { 'start': 0.53, 'end': 0.87, 'text': '起' },
    { 'start': 0.87, 'end': 1.22, 'text': '' },
    { 'start': 1.22, 'end': 1.54, 'text': '渡' },
    { 'start': 1.54, 'end': 1.88, 'text': '口' },
    { 'start': 1.88, 'end': 2.31, 'text': '见' }
  ];
  const source = trackFromTiming(cues, { face: 'actor', name: '风起，渡口见。' });
  assert.deepEqual(sampleLine, source);
  parseCutscene3D({ format: 'egret-cutscene', version: 1, duration: 2.4, tracks: [sampleLine] });
  const sample = createSpeech(sampleLine);
  assert.equal(sample.start, 0);
  assert.equal(sample.end, 2.4);
  assert.equal(sample.duration, 2.4);
  for (const t of [-1, 0, 0.87, 1, 1.14, 2.4, 2.41]) assert.deepEqual(sample(t), rest);
  assert.ok(sample(0.7).smile > 0.2);
  assert.ok(sample(1.4).round > 0.9);
  assert.ok(sample(2.12).jaw > 0.6);
  const frames = Array.from({ length: 145 }, (_, i) => sample(i / 60));
  for (let i = frames.length - 1; i >= 0; i--) {
    const pose = sample(i / 60);
    assert.deepEqual(pose, frames[i]);
    for (const value of Object.values(pose)) assert.ok(value >= 0 && value <= 1);
  }
});

test('Speech uses the cutscene clock, respects closures and stays independent of later input edits', () => {
  const source = track([3, 3.5, 4], {
    jawOpen: [0, 0.8, 0.4],
    mouthFunnel: [0, 1, 0],
    mouthPucker: [0, 1, 0],
    mouthPressLeft: [0, 0, 1]
  });
  const sample = createSpeech(source);
  source.curves.times[0] = 0;
  source.curves.shapes.jawOpen[1] = 0;
  assert.deepEqual(sample(2.99), rest);
  assert.equal(sample.start, 3);
  assert.deepEqual(sample(3.25), { jaw: 0.4, round: 0.5, smile: 0 });
  assert.deepEqual(sample(3.5), { jaw: 0.8, round: 1, smile: 0 });
  assert.deepEqual(sample(4), rest);
  assert.deepEqual(sample(4.01), rest);
  const point = createSpeech(track([2], { jawOpen: [0.5] }));
  assert.equal(point(2).jaw, 0.5);
  assert.deepEqual(point(1.99), rest);
  assert.deepEqual(point(2.01), rest);
});

test('Silent WAV and blank labels hold a closed mouth even with a timeline offset', () => {
  const wave = writeWav(new Float32Array(16000), 16000);
  for (const source of [
    trackFromWav(wave, { face: 'actor', at: 3 }),
    trackFromTiming([{ start: 0, end: 1, text: '   ' }], { face: 'actor', at: 3 })
  ]) {
    const sample = createSpeech(source);
    assert.equal(sample.start, 3);
    for (let i = 0; i <= 60; i++) assert.deepEqual(sample(3 + i / 60), rest);
  }
});

test('Speech rejects unusable channels or times before sampling', () => {
  for (const source of [
    null,
    { type: 'sound' },
    { type: 'face' },
    track([], {}),
    track([1], {}),
    track([1], { jawOpen: [] }),
    track([1, 0], { jawOpen: [0, 1] }),
    track([0, 0], { jawOpen: [1, 0] }),
    track([NaN], { jawOpen: [0] }),
    track([-1], { jawOpen: [0] }),
    track([0], { blink: [0] }),
    track([0], { jawOpen: [-1] }),
    track([0], { jawOpen: [NaN] }),
    track([0], { mouthPucker: [1.1] })
  ])
    assert.throws(() => createSpeech(source));
  const sample = createSpeech(sampleLine);
  for (const seconds of [NaN, Infinity, -Infinity, '0', null]) assert.throws(() => sample(seconds));
});
