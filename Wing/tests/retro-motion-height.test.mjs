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
  prompt: '保留轻微呼吸。',
  inspect: true,
  visual: 'preview'
};
function setup() {
  const { document, atlasText, png } = expressionFixture();
  document.skeleton = {};
  const costume = structuredClone(document.skins[0]);
  costume.name = 'tall';
  costume.attachments.face.face.height = 192;
  document.skins.push(costume);
  document.bones[0].scaleY = 1.5;
  const source = {
    document,
    atlasText,
    pages: { 'face.png': 'data:image/png;base64,' + png.toString('base64') },
    slotId: 'face',
    version: 'v1'
  };
  const calls = [];
  const model = {
    loadRawConfig: () => ({
      preferredBrain: 'openai',
      openai: { baseUrl: 'https://example.invalid', textModel: 'vision', apiKey: 'fixture' }
    }),
    pickAvailableLlm: () => 'openai',
    async generateMultimodalText({ userPrompt }) {
      calls.push(JSON.parse(userPrompt));
      return { text: JSON.stringify({ observation: '轻微呼吸', findings: [] }) };
    }
  };
  return { document, source, model, calls };
}

test('inspection uses the selected bind pose in world units without changing the saved rig', async () => {
  const { source, model, calls } = setup();
  const original = structuredClone(source);
  for (const [skin, height] of [
    [undefined, 192],
    ['tall', 288]
  ]) {
    const req = { ...request, skin };
    const preview = await proposeMotion(req, source, model);
    const explicit = structuredClone(source);
    explicit.document.skeleton.height = height;
    const expected = await proposeMotion(req, explicit, model);
    assert.equal(preview.digest, expected.digest);
    assert.deepEqual(preview.frames, expected.frames);
    const checked = await proposeMotion({ ...req, visual: preview.digest }, source, model);
    assert.ok(checked.unchanged);
    assert.equal(calls.at(-1).height, height);
    assert.equal(calls.at(-1).maxTranslation, height * 0.06);
  }
  assert.equal(calls.length, 2);
  assert.deepEqual(source, original);
});

test('a change of skin still needs a fresh preview when height is omitted', async () => {
  const { source, model, calls } = setup();
  const { digest } = await proposeMotion(request, source, model);
  await assert.rejects(proposeMotion({ ...request, skin: 'tall', visual: digest }, source, model), {
    code: 'MOTION_PREVIEW_STALE'
  });
  assert.equal(calls.length, 0);
});

test('omitted height is not a fallback for other editing modes or an explicitly invalid height', async () => {
  const { source, document, model } = setup();
  for (const req of [
    { ...request, inspect: undefined },
    { ...request, mode: 'jump', reference: undefined, visual: undefined, inspect: undefined },
    { ...request, reference: undefined, visual: undefined, inspect: undefined }
  ])
    await assert.rejects(proposeMotion(req, source, model), { code: 'MOTION_INVALID' });
  for (const value of [undefined, null, '120', 0, -1, NaN, Infinity, 100001]) {
    document.skeleton.height = value;
    await assert.rejects(proposeMotion(request, source, model), { code: 'MOTION_INVALID' });
  }
});

test('missing artwork, collapsed or oversized bounds and over-budget rigs still fail locally', async () => {
  const { source, document, model, calls } = setup();
  for (const scale of [0, 1000]) {
    document.bones[0].scaleY = scale;
    await assert.rejects(proposeMotion(request, source, model), { code: 'MOTION_INVALID' });
  }
  document.bones[0].scaleY = 1;
  document.slots = [];
  document.skins = [];
  delete document.expressions;
  await assert.rejects(proposeMotion(request, source, model), { code: 'MOTION_INVALID' });
  while (document.bones.length <= 128) document.bones.push({ name: 'extra' + document.bones.length, parent: 'root' });
  await assert.rejects(proposeMotion(request, source, model), { code: 'MOTION_RIG' });
  assert.equal(calls.length, 0);
});
