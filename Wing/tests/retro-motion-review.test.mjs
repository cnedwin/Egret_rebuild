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

test('a subframe flick and inversion between two 30 Hz poses cannot hide on the regular grid', () => {
  const animation = {
    bones: {
      head: {
        rotate: [{}, { time: 0.201 }, { time: 0.208, value: 38 }, { time: 0.219 }, { time: 1 }],
        scalex: [
          { value: 1 },
          { time: 0.201, value: 1 },
          { time: 0.208, value: -1 },
          { time: 0.219, value: 1 },
          { time: 1, value: 1 }
        ]
      }
    }
  };
  const review = reviewMotion(source(), animation);
  for (const kind of ['angular-speed', 'inversion'])
    assert.ok(
      review.issues.some(p => p.kind === kind && p.time === Math.fround(0.208)),
      kind
    );
  assert.ok(review.peakDegreesPerSecond > 5000);
});

test('director follows a real child pivot, distinguishes lag from return, and preserves one-shot holds', () => {
  const input = source();
  const animation = {
    bones: {
      head: {
        rotate: [
          {},
          { time: 0.1, value: -9 },
          { time: 0.314, value: 35 },
          { time: 0.75, value: 4 },
          { time: 1, value: 5 }
        ]
      },
      mouth: { rotate: [{}, { time: 0.399, value: 28 }, { time: 1 }] }
    },
    events: [{ time: 0.319, name: 'cue', string: 'private-event' }]
  };
  const original = structuredClone(animation);
  const report = reviewMotion(input, animation, 'default', 'head');
  const d = report.direction;
  assert.equal(d.bone, 'head');
  assert.equal(d.point, 'mouth');
  assert.equal(d.followMs, 85);
  assert.equal(d.returnDegrees, 5);
  assert.equal(d.excursionDegrees, 35);
  assert.equal(d.peakTime, 0.314);
  assert.ok(d.pathPercent > d.gapPercent && d.gapPercent > 0);
  assert.equal(d.truncated, false);
  assert.equal(d.marks.length, 8);
  assert.ok(d.marks.every((m, i) => !i || d.marks[i - 1].time < m.time));
  for (const [kind, t] of [
    ['start', 0],
    ['counter', 0.1],
    ['before', 0.319 - 1 / 60],
    ['event', 0.319],
    ['peak', 0.314],
    ['follow', 0.399],
    ['end', 1]
  ])
    assert.ok(
      d.marks.some(m => m.kind === kind && Math.abs(m.time - t) < 1e-6),
      kind
    );
  assert.deepEqual(report.issues, []);
  assert.ok(!JSON.stringify(d).includes('private-event'));
  assert.deepEqual(animation, original);
});

test('dense, duplicate and endpoint keys respect the review budget and disclose omitted times', () => {
  const frames = Array.from({ length: 1501 }, (_, i) => ({ time: i / 1000, value: 0.25 * Math.sin(i) }));
  const report = reviewMotion(
    source(),
    {
      bones: { head: { rotate: frames } },
      events: [0, 0.302, 0.302, 0.62, 0.75, 0.932, 1.5].map(time => ({ time, name: 'cue' }))
    },
    undefined,
    'head'
  );
  assert.ok(report.samples <= 181);
  assert.equal(report.direction.truncated, true);
  assert.equal(report.direction.followMs, null);
  assert.equal(report.direction.marks[0].time, 0);
  assert.equal(report.direction.marks.at(-1).time, 1.5);
  assert.equal(new Set(report.direction.marks.map(m => m.time)).size, 8);
  assert.equal(report.issues.filter(i => i.kind === 'angular-speed').length, 0);
});

test('end events retain their pre-frame and a suspect key is visible even on a short action', () => {
  const review = reviewMotion(
    source(),
    {
      bones: { head: { rotate: [{}, { time: 0.134 }, { time: 0.135, value: 20 }, { time: 0.15 }, { time: 0.5 }] } },
      events: [{ time: 0.5, name: 'cue' }]
    },
    undefined,
    'head'
  );
  const marks = review.direction.marks;
  assert.ok(marks.some(m => m.kind === 'before' && Math.abs(m.time - (0.5 - 1 / 60)) < 1e-6));
  assert.ok(marks.some(m => m.time === Math.fround(0.135) && m.kind === 'warning'));
  assert.equal(marks.at(-1).kind, 'end');
});

test('an event lands on the exact float32 side of a stepped pose', () => {
  const input = source();
  const time = 0.1083144;
  const original = {
    bones: {
      head: { rotate: [{ curve: 'stepped' }, { time, value: 40, curve: 'stepped' }, { time: 0.12 }, { time: 1 }] }
    },
    events: [{ time, name: 'cue' }]
  };
  const report = reviewMotion(input, original, undefined, 'head');
  const at = report.direction.marks.find(m => m.kind === 'event').time;
  const rig = createBonesRig({ ...input.document, animations: { test: original } }, input.atlasText);
  assert.equal(rig.pose({ animation: 'test', time: at }).bones[1].rotation, 40);
});

test('an in-between mesh key exposes a flipped, flat or stretched triangle without a bone track', () => {
  const flag = { type: 'mesh', uvs: [0, 0, 1, 0, 0, 1], vertices: [0, 0, 10, 0, 0, 10], triangles: [0, 1, 2], hull: 3 };
  const document = {
    format: 'egret.bones/1',
    skeleton: { fps: 30, width: 16, height: 16 },
    bones: [{ name: 'pole' }],
    slots: [{ name: 'cloth', bone: 'pole', attachment: 'flag' }],
    skins: [{ name: 'default', attachments: { cloth: { flag } } }]
  };
  const atlasText = 'paper.png\nsize: 16,16\nflag\nbounds:0,0,16,16\n';
  for (const [kind, offset] of [
    ['inversion', -20],
    ['collapse', -10],
    ['stretch', 80]
  ]) {
    const deform = [{}, { time: 0.012, offset: 5, vertices: [offset] }, { time: 0.019 }, { time: 0.4 }];
    const report = reviewMotion(
      { document, atlasText },
      { attachments: { default: { cloth: { flag: { deform } } } } },
      undefined,
      'pole'
    );
    assert.ok(
      report.issues.some(i => i.kind === kind && i.slot === 'cloth' && i.time === Math.fround(0.012)),
      kind
    );
  }
});

test('a sharp departure at the start of a curved key can outrun its endpoint average', () => {
  const rotate = [{ curve: [0.001, 19, 0.022, 20] }, { time: 0.033, value: 20 }, { time: 1, value: 20 }];
  const report = reviewMotion(source(), { bones: { head: { rotate } } }, undefined, 'head');
  assert.ok(report.issues.some(i => i.bone === 'head' && i.kind === 'angular-speed' && i.time < 0.033));
});

test('a co-located child can turn after the parent without translating its pivot', () => {
  const document = {
    format: 'egret.bones/1',
    skeleton: { fps: 30 },
    bones: [{ name: 'root' }, { name: 'hinge', parent: 'root' }]
  };
  const anim = {
    bones: {
      root: { rotate: [{}, { time: 0.25, value: 20 }, { time: 1 }] },
      hinge: { rotate: [{}, { time: 0.4, value: 10 }, { time: 1 }] }
    }
  };
  const { direction } = reviewMotion({ document }, anim, undefined, 'root');
  assert.equal(direction.point, 'hinge');
  assert.equal(direction.followMs, 150);
  assert.equal(direction.pathPercent, null);
  assert.equal(direction.gapPercent, null);
});
