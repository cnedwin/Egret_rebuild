// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { assembleActor, createActorLoader } from '../../examples/open-world/atelier/actor.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';

const input = { id: 0 };
// Each entry pairs play and hero. The RGB samples come from the original fields
// at the glint in UV space. Allow a rounding step across math libraries.
const maps = {
  thicknessMap: { original: [48, 128], power: [64, 128], play: [250, 22, 0], hero: [250, 22, 0] },
  faceShadowMap: { original: [72, 192], power: [64, 256], play: [162, 97, 255], hero: [161, 99, 255] },
  metallicRoughnessMap: { original: [192, 512], power: [128, 512], play: [255, 237, 0], hero: [255, 232, 0] },
  threads: { original: [288, 768], power: [256, 512], play: [218, 212, 208], hero: [219, 214, 210] },
  strandMap: { original: [192, 512], power: [256, 512], play: [135, 232, 255], hero: [163, 233, 255] },
  weave: { original: [192, 512], power: [128, 512], play: [251, 251, 251], hero: [245, 245, 245] },
  sparkle: { original: [96, 256], power: [128, 256], play: [166, 179, 188], hero: [200, 216, 228] },
  eyeMap: { original: [192, 512], power: [256, 512], play: [107, 107, 108], hero: [122, 122, 123] },
  pigment: { original: [384, 1024], power: [512, 1024], play: [199, 187, 193], hero: [201, 190, 196] }
};

function square(image, side, name) {
  assert.deepEqual([image.width, image.height], [side, side], name);
  assert.ok(image.data instanceof Uint8Array, name);
  assert.equal(image.data.length, side * side * 4, name);
}

function sample({ width, height, data }, u, v, rgb, tolerance, name) {
  const i = 4 * (Math.floor(v * height) * width + Math.floor(u * width));
  assert.equal(data[i + 3], 255, name);
  for (const [c, expected] of rgb.entries()) assert.ok(Math.abs(data[i + c] - expected) <= tolerance, name);
}

async function outfit(actor, side) {
  assert.equal(await actor.outfit(true), true);
  const coat = actor.dress.get('overcoat');
  const map = coat.material.map;
  assert.equal(map.colorSpace, 'srgb');
  square(map.source, side, 'brocade');
  // The collar medallion, hem and cuffs keep their thirds even at widths
  // that are not multiples of three. The weave adds up to five units of noise.
  sample(map.source, 0.5, 0.2, [218, 188, 133], 6, 'medallion');
  sample(map.source, 0.007, 0.5, [109, 156, 132], 6, 'hem');
  sample(map.source, 0.007, 0.83, [45, 98, 94], 6, 'cuff');

  // Locate the four pieces on the uncut coat. Check the finished UVs in
  // texels, independently of the atlas builder. Both sleeves share one strip.
  const plain = actor.dress.get('plain').geometry.getAttribute('uv').data;
  const uv = coat.geometry.getAttribute('uv').data;
  assert.equal(uv.length, plain.length);
  const bounds = [];
  for (let i = 0; i < uv.length; i += 2) {
    if (!i || plain[i + 1] < plain[i - 1]) bounds.push([side, 0, side, 0]);
    const b = bounds.at(-1);
    const u = uv[i] * side,
      v = uv[i + 1] * side;
    b[0] = Math.min(b[0], u);
    b[1] = Math.max(b[1], u);
    b[2] = Math.min(b[2], v);
    b[3] = Math.max(b[3], v);
  }
  const third = Math.round(side / 3);
  const cuff = [2, side - 2, side - third + 2, side - 2];
  assert.deepEqual(
    bounds.map(piece => piece.map(Math.round)),
    [[2, side - 2, 2, third - 2], [2, side - 2, third + 2, side - third - 2], cuff, cuff]
  );
}

for (const [index, quality] of ['play', 'hero'].entries()) {
  test(`${quality} preserves the original portrait and brocade unless explicitly requested`, async t => {
    const original = preparePortrait(input, quality);
    const disabled = preparePortrait(input, quality, { powerOfTwo: false });
    const fields = ['recipe', 'quality', 'headScale', 'eyeDrop', 'collar', 'face', 'ornaments', 'locks', 'images'];
    for (const job of [original, disabled]) {
      assert.deepEqual(Object.keys(job).sort(), fields.toSorted());
      assert.deepEqual(Object.keys(job.images).sort(), Object.keys(maps).sort());
    }
    for (const [name, expected] of Object.entries(maps)) {
      const image = original.images[name];
      square(image, expected.original[index], name);
      sample(image, 0.585, 0.552, expected[quality], 1, name);
      square(disabled.images[name], expected.original[index], name);
      assert.equal(Buffer.compare(image.data, disabled.images[name].data), 0, name);
    }
    const actor = await assembleActor(W, original);
    t.after(() => actor.dispose());
    await outfit(actor, 768);
  });

  test(`${quality} uses per-map power-of-two sizes and keeps the outfit panels aligned`, async t => {
    const prepareBody = quality === 'play';
    const job = preparePortrait(input, quality, { powerOfTwo: true, prepareBody });
    assert.equal(job.powerOfTwo, true);
    assert.equal(Object.hasOwn(job, 'body'), prepareBody);
    assert.deepEqual(Object.keys(job.images).sort(), Object.keys(maps).sort());
    const actor = await assembleActor(W, job);
    t.after(() => actor.dispose());
    for (const [name, expected] of Object.entries(maps)) {
      const texture = actor.head.images[name];
      assert.equal(texture.colorSpace, 'linear');
      square(texture.source, expected.power[index], name);
    }
    await outfit(actor, quality === 'play' ? 512 : 1024);
  });
}

test('inline portrait preparation honors the texture option', async t => {
  const loader = createActorLoader(W, { powerOfTwo: true });
  t.after(() => loader.dispose());
  assert.equal(await loader.load(input, 'play'), true);
  square(loader.current.head.images.pigment.source, 512, 'pigment');
  await outfit(loader.current, 512);
});

test('a worker ignoring the requested texture sizes cannot displace the live actor', async t => {
  let legacy;
  let stopped = 0;
  const loader = createActorLoader(W, {
    powerOfTwo: true,
    worker: () => ({
      postMessage({ recipe, quality, powerOfTwo }) {
        assert.equal(powerOfTwo, true);
        const job = legacy ?? preparePortrait(recipe, quality, { powerOfTwo });
        this.onmessage({ data: { job } });
      },
      terminate() {
        stopped++;
      }
    })
  });
  t.after(() => loader.dispose());
  assert.equal(await loader.load(input, 'play'), true);
  const live = loader.current;
  // Keep the recipe and quality valid. A stale worker may ignore the option
  // altogether, or echo it without actually resizing its images.
  const old = preparePortrait(input, 'play');
  for (const [reply, reason] of [
    [old, /Mismatched portrait job/],
    [{ ...old, powerOfTwo: true }, /Mismatched portrait texture/]
  ]) {
    legacy = reply;
    await assert.rejects(loader.load(input, 'play'), reason);
    assert.equal(loader.current, live);
    assert.equal(loader.pending, false);
    assert.equal(live.head.images.pigment.isDisposed, false);
    live.update(1 / 60);
  }
  assert.equal(stopped, 3);
});
