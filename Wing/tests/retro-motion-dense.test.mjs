// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from '../benchmarks/motion-games/cases.mjs';
import { proposeMotion } from '../server/retro-motion.mjs';

const sample = (clip, positive = false) => cases().find(c => c.clip === clip && !!c.truth.length === positive);
async function inspect({ request, source }, callback) {
  const original = structuredClone(source);
  let called = false;
  const model = {
    loadRawConfig: () => ({
      preferredBrain: 'openai',
      openai: { baseUrl: 'https://example.invalid', textModel: 'vision', apiKey: 'fixture' }
    }),
    pickAvailableLlm: () => 'openai',
    async generateMultimodalText({ userPrompt }) {
      called = true;
      return { text: JSON.stringify({ observation: '本地样张核对。', findings: callback(JSON.parse(userPrompt)) }) };
    }
  };
  try {
    const p = await proposeMotion(request, source, model);
    assert.equal(called, false);
    return await proposeMotion({ ...request, visual: p.digest }, source, model);
  } finally {
    assert.deepEqual(source, original);
  }
}
function suggestion(payload, bone, key, time, delta) {
  const frame = payload.frames.findIndex(f => Math.abs(f.time - time) < 1e-5) + 1;
  assert.ok(frame > 0);
  return [
    {
      kind: 'timing',
      bone: payload.bones.find(b => b.name === bone).id,
      frame,
      reason: '核对孤立摆动。',
      edits: [{ channel: 'rotate', key, delta }]
    }
  ];
}
test('a return between two celebrations can contain a real snap on another joint', async () => {
  const c = sample('cheer', true),
    f = c.truth[0];
  const result = await inspect(c, p => suggestion(p, f.bone, f.key, f.peak, f.delta));
  assert.deepEqual(result.animation, c.original);
  const original = sample('cheer');
  const d = await inspect(original, p => suggestion(p, 'arm', 2, f.peak, 8));
  assert.ok(d.unchanged);
  assert.ok(d.diagnosis.findings[0].protectedBeat);
});
// Variants of the actual celebratory gesture. A large local reversal can
// belong to the synchronized accent even with non-flat surrounding keys.
for (const event of [true, false]) {
  test(
    event
      ? 'preserve a coordinated accent on an authored event between two peaks'
      : 'preserve a coordinated turn without two matching peaks or an event',
    async () => {
      const c = sample('cheer');
      const take = c.source.document.animations.take;
      const head = take.bones.head.rotate;
      head[2].value = -27;
      if (event) take.events = [{ name: 'ignite', time: head[2].time }];
      else head[3].value = -4;
      c.request.prompt = '两次举灯中间用力点头，保留与手腕和灯穗同步的重音。';
      const result = await inspect(c, p => suggestion(p, 'head', 2, head[2].time, 27));
      assert.equal(result.animation, undefined);
      assert.ok(result.unchanged);
      assert.ok(result.diagnosis.findings[0].protectedBeat);
      assert.deepEqual(result.diagnosis.findings[0].edits, []);
    }
  );
}

test('a baked arm beyond 64 keys shares original local indices and remains editable at the impact', async () => {
  const c = sample('attack'),
    a = c.source.document.animations.take.bones.arm.rotate;
  assert.equal(a.length, 65);
  const key = a.findIndex(k => Math.abs(k.time - 0.24) < 1e-6);
  assert.equal(key, 30);
  a[key].value -= 20;
  const result = await inspect(c, p => {
    const arm = p.tracks[p.bones.find(b => b.name === 'arm').id]?.rotate;
    assert.ok(arm?.length >= 3 && arm.length <= 64);
    for (const [i, time] of arm) assert.ok(Math.abs(a[i].time - time) < 1e-6);
    assert.ok([key - 1, key, key + 1].every(i => arm.some(row => row[0] === i)));
    return suggestion(p, 'arm', key, 0.24, 20);
  });
  assert.deepEqual(result.animation, c.original);
});

test('both members of the near-coincident baked pair stay locked even when the full window is shown', async () => {
  for (const key of [10, 11]) {
    const c = sample('attack');
    const take = c.source.document.animations.take;
    const arm = take.bones.arm.rotate;
    const gap = arm[11].time - arm[10].time;
    assert.ok(gap > 1e-6 && gap < 0.0001);
    // Align the cue with each key in turn to isolate the minimum-gap check.
    const time = arm[key].time;
    take.events[0].time = time;
    let attempted = false;
    await assert.rejects(
      inspect(c, p => {
        const shown = p.tracks[p.bones.find(b => b.name === 'arm').id].rotate;
        assert.ok([key - 1, key, key + 1].every(i => shown.some(row => row[0] === i)));
        const reply = suggestion(p, 'arm', key, time, 0.3);
        attempted = true;
        return reply;
      }),
      { code: 'MOTION_INSPECTION_REPLY' }
    );
    assert.ok(attempted);
  }
});
function dense() {
  const c = sample('idle');
  const doc = c.source.document;
  const tracks = doc.animations.take.bones;
  const keys = () => Array.from({ length: 55 }, (_, i) => ({ time: (i * 1.6) / 54, value: 0 }));
  for (const bone of doc.bones.slice(1)) tracks[bone.name] = { rotate: keys(), translatex: keys(), translatey: keys() };
  tracks.head.rotate[39].value = 28;
  return c;
}
test('large baked rigs retain a bounded selection and can fix a spike by its actual source index', async () => {
  const c = dense();
  const { time } = c.source.document.animations.take.bones.head.rotate[39];
  const result = await inspect(c, p => {
    const keys = Object.values(p.tracks)
      .flatMap(t => Object.values(t))
      .reduce((n, k) => n + k.length, 0);
    assert.ok(keys <= 1024);
    const head = p.tracks[p.bones.find(b => b.name === 'head').id].rotate;
    assert.ok(head.some(([i]) => i === 39));
    return suggestion(p, 'head', 39, time, -28);
  });
  assert.equal(result.animation.bones.head.rotate[39].value, 0);
  assert.equal(result.animation.bones.head.rotate.length, 55);
});
test('off-sheet keys are not editable even if an adjacent key touches the sampled time', async () => {
  const c = dense();
  let attempted = false;
  await assert.rejects(
    inspect(c, p => {
      const bone = p.bones.find(b => b.name === 'head').id;
      const shown = new Set(p.tracks[bone].rotate.map(row => row[0]));
      const keys = c.source.document.animations.take.bones.head.rotate;
      for (let i = 1; i < keys.length - 1; i++) {
        const frame =
          p.frames.findIndex(f => f.time >= keys[i - 1].time - 0.001 && f.time <= keys[i + 1].time + 0.001) + 1;
        if (frame && (!shown.has(i - 1) || !shown.has(i) || !shown.has(i + 1))) {
          attempted = true;
          return [
            { kind: 'timing', bone, frame, reason: '未确认的相邻帧', edits: [{ channel: 'rotate', key: i, delta: 2 }] }
          ];
        }
      }
      throw Error('Need a partial interval');
    }),
    { code: 'MOTION_INSPECTION_REPLY' }
  );
  assert.ok(attempted);
});
