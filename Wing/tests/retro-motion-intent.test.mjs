// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { expressionFixture } from './retro-expression-fixture.mjs';
import { proposeMotion } from '../server/retro-motion.mjs';

const request = {
  version: 'v1',
  slotId: 'face',
  mode: 'ai',
  reference: 'idle',
  name: 'reviewed',
  bone: 'root',
  duration: 1,
  prompt: '稍作停顿，夸张地转向前方。',
  inspect: true,
  visual: 'preview'
};
function scene({ hold = false, spike = false } = {}) {
  const { document, atlasText, png } = expressionFixture();
  const times = [0, 0.24, 0.38, 0.56, 0.73, 0.8, 0.87, 1];
  const track = (a, b, c) =>
    times.map((time, i) => ({
      time,
      value: [0, a, hold ? a : b, c, 0, 0, 0, 0][i]
    }));
  const head = track(-24, -2, 12);
  if (spike) head[5].value = -29;
  document.events = { privateMarker: {} };
  document.animations.idle = {
    events: [
      { time: 0.24, name: 'privateMarker' },
      { time: 0.8, name: 'privateMarker' }
    ],
    bones: {
      head: { rotate: head },
      left: { rotate: track(18, 2, -8), translatex: track(-4, 0, 2) },
      right: { translatey: track(-4, 1, 3) }
    }
  };
  return {
    document,
    atlasText,
    pages: { 'face.png': 'data:image/png;base64,' + png.toString('base64') },
    slotId: 'face',
    version: 'v1'
  };
}

const fix =
  (time, key, delta, shift = 0, kind = 'timing') =>
  frames => ({
    kind,
    frame: 1 + frames.findIndex(f => Math.abs(f.time - time) < 1e-6),
    bone: 'b1',
    reason: '转角变化需要复核。',
    edits: [{ channel: 'rotate', key, delta, shift }]
  });
async function inspect(source, ...proposals) {
  const original = structuredClone(source);
  const provider = {
    loadRawConfig: () => ({
      preferredBrain: 'openai',
      openai: { baseUrl: 'https://example.invalid', textModel: 'vision', apiKey: 'fixture' }
    }),
    pickAvailableLlm: () => 'openai',
    async generateMultimodalText({ userPrompt }) {
      assert.doesNotMatch(userPrompt, /privateMarker|games-live/);
      const { frames } = JSON.parse(userPrompt);
      return { text: JSON.stringify({ observation: '角色预备转身', findings: proposals.map(f => f(frames)) }) };
    }
  };
  const { digest } = await proposeMotion(request, source, provider);
  try {
    return await proposeMotion({ ...request, visual: digest }, source, provider);
  } finally {
    assert.deepEqual(source, original);
  }
}

test('retain the diagnosis but do not smooth a synchronized anticipation pose', async () => {
  const d = await inspect(scene(), fix(0.24, 1, 21));
  assert.equal(d.animation, undefined);
  assert.ok(d.unchanged);
  assert.ok(d.diagnosis.findings[0].protectedBeat);
  assert.deepEqual(d.diagnosis.findings[0].edits, []);
});
test('protect the two ends of a coordinated hold from independent retiming', async () => {
  const c = scene({ hold: true });
  c.document.animations.idle.events[1].time = 0.38;
  const d = await inspect(c, fix(0.24, 1, 0, 0.2), fix(0.38, 2, 0, -0.2));
  assert.equal(d.animation, undefined);
  assert.ok(d.diagnosis.findings.every(f => f.protectedBeat && !f.edits.length));
});
test('flat high precision Bezier holds differ from curved excursions between equal endpoints', async () => {
  const c = scene({ hold: true });
  const head = c.document.animations.idle.bones.head.rotate;
  const x = -24.12345678;
  head[1].value = head[2].value = x;
  head[1].curve = [0.27, x, 0.35, x];
  const flat = await inspect(c, fix(0.24, 1, 15));
  assert.ok(flat.unchanged);
  assert.ok(flat.diagnosis.findings[0].protectedBeat);
  head[1].curve[1] += 8;
  const bent = await inspect(c, fix(0.24, 1, 15));
  assert.equal(bent.diagnosis.findings[0].protectedBeat, undefined);
  assert.equal(bent.animation.bones.head.rotate[1].value, -9.123457);
});
test('the same joint can have a deliberate peak and an independent snap later', async () => {
  const c = scene({ spike: true });
  const d = await inspect(c, fix(0.24, 1, 20), fix(0.8, 5, 29));
  assert.deepEqual(d.animation, scene().document.animations.idle);
  assert.equal(d.diagnosis.findings.length, 2);
  assert.ok(d.diagnosis.findings[0].protectedBeat);
  assert.equal(d.diagnosis.findings[1].edits.length, 1);
  assert.equal(d.factor, 1);
});
test('an isolated snap can coincide with the apex of a much longer coordinated motion', async () => {
  const c = scene();
  c.document.animations.idle.bones.head.rotate = [0, 0.21, 0.24, 0.27, 0.73, 0.8, 0.87, 1].map((time, i) => ({
    time,
    value: i === 2 ? -24 : 0
  }));
  const d = await inspect(c, fix(0.24, 2, 24));
  assert.equal(d.diagnosis.findings[0].protectedBeat, undefined);
  assert.equal(d.animation.bones.head.rotate[2].value, 0);
  assert.equal(d.factor, 1);
});
test('two channels on one joint, events, static keys and linear pass-through do not establish intent', async () => {
  const c = scene();
  const tracks = c.document.animations.idle.bones;
  tracks.right.translatey.forEach(k => {
    k.value = 6 * k.time;
  });
  tracks.mouth = { rotate: tracks.head.rotate.map(k => ({ time: k.time, value: 0 })) };
  const d = await inspect(c, fix(0.24, 1, 18));
  assert.equal(d.animation.bones.head.rotate[1].value, -6);
});
test('a timing guard cannot conceal a contact issue or waive edit validation', async () => {
  const c = scene();
  const d = await inspect(c, fix(0.24, 1, 16, 0, 'overlap'));
  assert.equal(d.animation.bones.head.rotate[1].value, -8);
  await assert.rejects(inspect(c, fix(0.24, 1, 36)), { code: 'MOTION_INSPECTION_REPLY' });
});
