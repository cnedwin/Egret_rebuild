// SPDX-License-Identifier: Apache-2.0
// Model replies are untrusted pose data. Only a newly named action can be proposed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { proposeMotion } from '../server/retro-motion.mjs';
const source = {
  version: 'v1',
  slotId: 'hero',
  document: {
    format: 'egret.bones/1',
    skeleton: { height: 120, fps: 30 },
    bones: [{ name: 'root' }, { name: '头', parent: 'root', y: 80 }],
    animations: { idle: {} },
    _wingBonesMeta: { previewUrl: 'private.png' }
  }
};
const input = {
  version: 'v1',
  slotId: 'hero',
  bone: '头',
  mode: 'ai',
  prompt: '缓慢抬头，停一下，再轻轻落下',
  duration: 2,
  name: '抬头'
};
const valid = {
  summary: '抬头后略微回落',
  keys: [
    { at: 0.25, pose: { b1: { rotate: 15 }, b0: { y: 0.02 } }, ease: 'out' },
    { at: 0.75, pose: { b1: { rotate: -4 } }, ease: 'in' }
  ]
};
function ai(reply, observed = []) {
  return {
    loadRawConfig: () => ({ preferredBrain: 'openai' }),
    pickAvailableLlm: () => 'openai',
    generateMultimodalText: async request => {
      observed.push(request);
      return { text: JSON.stringify(reply) };
    }
  };
}
test('motion keys are compiled with easing and settle at rest without copying artwork or project data into the prompt', async () => {
  const sent = [],
    before = structuredClone(source);
  const result = await proposeMotion(input, source, ai(valid, sent));
  assert.deepEqual(source, before);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].userPrompt.includes('private.png'), false);
  assert.equal(sent[0].userPrompt.includes('idle'), false);
  assert.deepEqual(sent[0].attachments, []);
  assert.equal(result.animation.bones.root.translatey[1].value, 2.4);
  const keys = result.animation.bones['头'].rotate;
  assert.equal(keys[1].time, 0.5);
  assert.equal(keys[1].value, 15);
  assert.equal(keys.at(-1).time, 2);
  assert.equal(keys.at(-1).value, 0);
  assert.equal(keys[0].curve.length, 4);
  assert.equal(result.summary, valid.summary);
});
test('invalid action requests never invoke a model, and local presets work offline', async () => {
  const sent = [];
  for (const change of [
    { duration: 0.01 },
    { duration: 100 },
    { duration: '1' },
    { prompt: '' },
    { bone: 'missing' },
    { name: 'idle' },
    { name: '__proto__' },
    { files: [] },
    { mode: 'unknown' }
  ]) {
    await assert.rejects(proposeMotion({ ...input, ...change }, source, ai(valid, sent)), { status: 400 });
  }
  for (const mode of ['nod', 'swing', 'jump', 'breath']) {
    const { animation } = await proposeMotion({ ...input, mode, prompt: '' }, source, ai(valid, sent));
    assert.deepEqual(Object.keys(animation.bones), ['头']);
  }
  assert.equal(sent.length, 0);
});
test('reject edits outside the pose contract, invalid timing and non-moving replies', async () => {
  for (const change of [
    { slots: {} },
    { scripts: 'not allowed' },
    { keys: [] },
    { keys: [...valid.keys].reverse() },
    { keys: [...valid.keys, valid.keys[1]] },
    ...[
      { at: 1 },
      { at: -1 },
      { bone: 'foo' },
      { pose: { missing: { rotate: 2 } } },
      { pose: { b0: { x: 2345 } } },
      { pose: { b0: { rotate: 0 } } },
      { events: ['hit'] },
      { ease: 'none' },
      { pose: { b0: { width: 35 } } }
    ].map(first => ({
      keys: [
        { ...valid.keys[0], ...first },
        { at: 0.75, pose: { b0: { rotate: 0 } } }
      ]
    }))
  ])
    await assert.rejects(proposeMotion(input, source, ai({ ...valid, ...change })), { status: 502 });
});

test('the focus must actually move even if a different bone has valid keys', async () => {
  for (const pose of [{ b0: { y: 0.01 } }, { b1: { rotate: 0 }, b0: { y: 0.03 } }]) {
    const reply = { ...valid, keys: valid.keys.map(k => ({ ...k, pose })) };
    await assert.rejects(proposeMotion(input, source, ai(reply)), { status: 502 });
  }
});
test('closing the motion dialog cancels the selected provider and discards late replies', async () => {
  const cancel = new AbortController(),
    sent = [];
  const waiting = proposeMotion(input, source, ai(valid, sent), cancel.signal);
  cancel.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].signal.aborted, true);
  await assert.rejects(proposeMotion(input, source, ai(valid, sent), cancel.signal), { name: 'AbortError' });
  assert.equal(sent.length, 1);
});
