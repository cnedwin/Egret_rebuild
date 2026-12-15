// SPDX-License-Identifier: Apache-2.0
import { editTrack, sameTime } from '../src/retro-rig-model.ts';
import { createBonesRig, createBonesPlayer } from '../public/runtime/egret-bones.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expressionFixture } from './retro-expression-fixture.mjs';
import { proposeMotion } from '../server/retro-motion.mjs';
import { reviewMotion } from '../server/retro-motion-review.mjs';
import { bonesGuide } from '../server/bones-guide.mjs';
import { readFileSync } from 'node:fs';
const source = () => {
  const { document, atlasText } = expressionFixture();
  document.events = { cue: {} };
  document.animations.idle.events = [{ time: 0.5, name: 'cue', string: 'private-event' }];
  document.animations.idle.bones.head.rotate = [{ value: 5 }, { time: 1, value: 8 }];
  return { document, atlasText, slotId: 'face', version: 'v1' };
};
test('custom-only skins agree in the editor, runtime and sampled mesh review', () => {
  const { document, atlasText } = source();
  delete document.expressions;
  document.skins[0].name = '角色';
  const rig = createBonesRig(document, atlasText);
  const report = reviewMotion({ document, atlasText }, document.animations.idle);
  assert.equal(report.skin, '角色');
  assert.equal(report.triangles, 248);
  assert.equal(rig.pose().draws.length, 4);
  const actor = createBonesPlayer(rig);
  actor.play('idle');
  assert.equal(actor.pose().draws.length, 4);
  assert.equal(actor.setAttachment('mouth', 'grin'), true);
  assert.equal(actor.pose().draws.find(d => d.slot === 'mouth').attachment, 'grin');
  assert.equal(rig.canSetAttachment('mouth', 'grin'), true);
  const primary = structuredClone(document.skins[0]);
  primary.name = 'default';
  document.skins.push(primary);
  assert.equal(reviewMotion({ document, atlasText }, document.animations.idle).skin, 'default');
});
test('a bone-only review cannot claim a mesh comparison', () => {
  const { document, atlasText } = source();
  delete document.expressions;
  document.skins = [];
  const report = reviewMotion({ document, atlasText }, document.animations.idle);
  assert.equal(report.triangles, 0);
  assert.equal(report.skin, null);
  assert.ok(report.samples > 0);
});
const request = {
  version: 'v1',
  slotId: 'face',
  mode: 'ai',
  duration: 1,
  reference: 'idle',
  bone: 'head',
  name: 'head gesture',
  prompt: 'slight nod'
};
const fake = (sent, extra = {}) => ({
  loadRawConfig: () => ({ preferredBrain: 'openai' }),
  pickAvailableLlm: () => 'openai',
  generateMultimodalText: async data => {
    sent.push(data.userPrompt);
    return {
      text: JSON.stringify({
        summary: '点头',
        keys: [
          { at: 0.25, pose: { b1: { rotate: -8 }, ...extra } },
          { at: 0.75, pose: { b1: { rotate: 2 } } }
        ]
      })
    };
  }
});
test('a correction previews a copy, preserves event payloads and other tracks and never sends them to a model', async () => {
  const input = source(),
    before = structuredClone(input),
    sent = [];
  const draft = await proposeMotion(request, input, fake(sent));
  assert.deepEqual(input, before);
  assert.equal(draft.reference, 'idle');
  assert.deepEqual(draft.animation.events, before.document.animations.idle.events);
  assert.deepEqual(draft.animation.bones.head.translatey, before.document.animations.idle.bones.head.translatey);
  const keys = draft.animation.bones.head.rotate;
  assert.equal(keys[0].value, 5);
  assert.equal(keys.at(-1).value, 8);
  assert.ok(keys.some(k => k.value < 0));
  assert.ok(draft.review.samples > 15 && draft.review.triangles > 10);
  assert.equal(draft.review.issues.length, 0);
  assert.doesNotMatch(sent[0], /private-event|png|atlas|games-live/);
  assert.equal(JSON.parse(sent[0]).reference.rotation.length, 13);
});
test('reject unsolicited edits, unknown clips, and invalid reference metadata before asking for a correction', async () => {
  const sent = [];
  for (const patch of [{ reference: 'wrong' }, { reference: '__proto__' }, { mode: 'nod' }, { reference: null }]) {
    await assert.rejects(proposeMotion({ ...request, ...patch }, source(), fake(sent)), { status: 400 });
  }
  assert.equal(sent.length, 0);
  for (const extra of [{ b0: { rotate: 1 } }, { b1: { rotate: 2, y: 0.1 } }, { b1: { rotate: 80 } }])
    await assert.rejects(proposeMotion(request, source(), fake(sent, extra)), { status: 502 });
});
test('report the actual joint and sample of a fast reversal and flipped triangles', () => {
  const input = source();
  const review = reviewMotion(input, {
    bones: {
      head: {
        rotate: [{}, { time: 0.06, value: 140 }, { time: 0.12 }, { time: 1 }],
        scalex: [{ value: 1 }, { time: 0.5, value: -1 }, { time: 1, value: 1 }]
      }
    }
  });
  assert.ok(review.issues.some(i => i.kind === 'angular-speed' && i.bone === 'head' && i.time > 0));
  assert.ok(review.issues.some(i => i.kind === 'inversion' && i.slot === 'face' && i.time > 0));
  assert.ok(review.issues.length <= 12);
});
test('the machine guide covers each Wing skeletal method with a typed example and no workspace details', () => {
  const types = readFileSync(new URL('../server/project-types/egret7-wing.d.ts', import.meta.url), 'utf8');
  for (const key of [
    'slot2d',
    'act',
    'setSkin',
    'setExpression',
    'setAttachment',
    'setAnimationState',
    'setBoneConstraints',
    'setAnimationLayers',
    'onAnimationEvent'
  ]) {
    assert.ok(types.includes(' ' + key + '('), key);
    assert.ok(bonesGuide.api[key]?.example.includes('wing.' + key + '('), key);
  }
  assert.doesNotMatch(JSON.stringify(bonesGuide), /\/Users\/|projectKey":[^}]/);
});

test('correction merges near-duplicate floating frame times before editing and preserves pinned endpoints', async () => {
  const fixture = source();
  for (const duration of [1.2, 2.4, 2.6]) {
    const action = fixture.document.animations.idle;
    action.bones.head.rotate = [{ value: 1 }, { time: duration, value: 0 }];
    const { animation } = await proposeMotion({ ...request, duration }, fixture, fake([]));
    const keys = animation.bones.head.rotate;
    assert.equal(keys[0].time, 0);
    assert.equal(keys.at(-1).time, Math.fround(duration));
    assert.ok(keys.every((k, i) => !i || !sameTime(k.time, keys[i - 1].time)));
    assert.ok(keys.length < duration * 60);
    const time = keys.find(k => sameTime(k.time, duration * 0.75)).time;
    const animations = editTrack(
      { copy: animation },
      { clip: 'copy', bone: 'head', channel: 'rotate', time },
      { type: 'set', value: 45 }
    );
    const rig = createBonesRig({ ...fixture.document, animations }, fixture.atlasText);
    assert.equal(rig.pose({ animation: 'copy', time }).bones[1].rotation, 45);
  }
});

test('a stepped one-frame flip at a float32 key is checked at the time the player displays it', () => {
  const fixture = source();
  const report = reviewMotion(fixture, {
    bones: {
      head: {
        scalex: [
          { value: 1, curve: 'stepped' },
          { time: 0.1, value: -1, curve: 'stepped' },
          { time: 0.133333, value: 1 },
          { time: 1, value: 1 }
        ]
      }
    }
  });
  assert.equal(report.issues.find(i => i.kind === 'inversion')?.time, Math.fround(0.1));
});

test('avoid smoothing a delayed step or an ambiguous track before consulting the model', async () => {
  const sent = [];
  for (const rotate of [
    [{ time: 0.5, value: 160 }, { time: 1 }],
    [
      { time: 0.1, value: 0 },
      { time: 0.1000002, value: 45 }
    ],
    [{ curve: 'stepped' }, { time: 1 }]
  ]) {
    const input = source();
    input.document.animations.idle.bones.head.rotate = rotate;
    await assert.rejects(proposeMotion(request, input, fake(sent)), { code: 'MOTION_ROTATION' });
  }
  assert.deepEqual(sent, []);
});
test('a held pose and an exact frame boundary both complete the sample window', () => {
  for (const duration of [0, 2 / 3, 4 / 15]) {
    const report = reviewMotion(source(), { bones: { head: { rotate: [{ time: duration, value: 2 }] } } });
    assert.equal(report.complete, true);
    assert.equal(report.samples, Math.round(duration * 30) + 1);
  }
});
