// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { assembleActor, createActorLoader } from '../../examples/open-world/atelier/actor.mjs';
import { preparePortrait, buffers } from '../../examples/open-world/atelier/prepare.mjs';

const input = { id: 0 };
// Each entry pairs play and hero. The RGB samples come from the authored fields
// at the glint in UV space. Allow a rounding step across math libraries.
const maps = {
  thicknessMap: { original: [48, 128], power: [64, 128], play: [247, 44, 0], hero: [247, 43, 0] },
  faceShadowMap: { original: [72, 192], power: [64, 256], play: [162, 97, 255], hero: [161, 99, 255] },
  metallicRoughnessMap: { original: [192, 512], power: [128, 512], play: [255, 242, 0], hero: [255, 255, 0] },
  threads: { original: [288, 768], power: [256, 512], play: [223, 231, 248], hero: [227, 236, 254] },
  strandMap: { original: [192, 512], power: [256, 512], play: [168, 197, 255], hero: [159, 189, 255] },
  weave: { original: [192, 512], power: [128, 512], play: [251, 251, 251], hero: [245, 245, 245] },
  sparkle: { original: [96, 256], power: [128, 256], play: [133, 143, 151], hero: [200, 216, 228] },
  eyeMap: { original: [192, 512], power: [256, 512], play: [78, 74, 71], hero: [86, 83, 81] },
  pigment: { original: [384, 1024], power: [512, 1024], play: [219, 211, 216], hero: [220, 213, 218] }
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
    bounds.map((piece) => piece.map(Math.round)),
    [[2, side - 2, 2, third - 2], [2, side - 2, third + 2, side - third - 2], cuff, cuff]
  );
}

for (const [index, quality] of ['play', 'hero'].entries()) {
  const channels =
    quality === 'play'
      ? maps
      : { ...maps, normalMap: { original: [0, 1024], power: [0, 1024], hero: [126, 124, 255] } };
  test(`${quality} keeps the authored size and colors with power-of-two sizing off`, async (t) => {
    const original = preparePortrait(input, quality);
    const disabled = preparePortrait(input, quality, { powerOfTwo: false });
    const fields = [
      'recipe',
      'quality',
      'headScale',
      'eyeDrop',
      'clothTile',
      'collar',
      'face',
      'ornaments',
      'locks',
      'images'
    ];
    assert.deepEqual(disabled.clothTile, original.clothTile);
    for (const job of [original, disabled]) {
      square(job.clothTile, index ? 256 : 128, 'embroidery');
      assert.deepEqual(Object.keys(job).sort(), fields.toSorted());
      assert.deepEqual(Object.keys(job.images).sort(), Object.keys(channels).sort());
    }
    for (const [name, expected] of Object.entries(channels)) {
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

  test(`${quality} uses per-map power-of-two sizes and keeps the outfit panels aligned`, async (t) => {
    const prepareBody = quality === 'play';
    const job = preparePortrait(input, quality, { powerOfTwo: true, prepareBody });
    assert.equal(job.powerOfTwo, true);
    assert.equal(Object.hasOwn(job, 'body'), prepareBody);
    assert.deepEqual(Object.keys(job.images).sort(), Object.keys(channels).sort());
    const actor = await assembleActor(W, job);
    t.after(() => actor.dispose());
    for (const [name, expected] of Object.entries(channels)) {
      const texture = actor.head.images[name];
      assert.equal(texture.colorSpace, 'linear');
      square(texture.source, expected.power[index], name);
    }
    await outfit(actor, quality === 'play' ? 512 : 1024);
  });
}

test('inline portrait preparation honors the texture option', async (t) => {
  const loader = createActorLoader(W, { powerOfTwo: true });
  t.after(() => loader.dispose());
  assert.equal(await loader.load(input, 'play'), true);
  square(loader.current.head.images.pigment.source, 512, 'pigment');
  await outfit(loader.current, 512);
});

test('a worker ignoring the requested texture sizes cannot displace the live actor', async (t) => {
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

test('background sewing survives transfer, sitting, refitting and two levels of detail', async (t) => {
  for (const [id, quality] of [
    [0, 'play'],
    [3, 'hero']
  ]) {
    const input = { id };
    const original = preparePortrait(input, quality, { powerOfTwo: true, prepareBody: true });
    assert.equal(original.garment, undefined);
    assert.equal(original.outfitMap, undefined);
    const ref = await assembleActor(W, original);
    t.after(() => ref.dispose());
    const raw = preparePortrait(input, quality, { powerOfTwo: true, prepareBody: true, prepareOutfit: true });
    const job = structuredClone(raw, { transfer: buffers(raw) });
    assert.equal(raw.garment.positions.byteLength, 0);
    assert.equal(raw.outfitMap.data.byteLength, 0);
    await assert.rejects(
      assembleActor(W, { ...job, outfitMap: { ...job.outfitMap, width: 1 } }),
      /Invalid prepared outfit/
    );
    const worker = await assembleActor(W, job);
    t.after(() => worker.dispose());
    await Promise.all([ref.outfit(true), worker.outfit(true)]);
    assert.equal(worker.dress.get('overcoat').material.map.source.data, job.outfitMap.data);
    const compare = () => {
      const a = ref.dress.get('atelierRobe').geometry,
        b = worker.dress.get('atelierRobe').geometry;
      for (const key of ['position', 'normal', 'color', 'uv', 'weights', 'joints']) {
        const left = a.getAttribute(key).data,
          right = b.getAttribute(key).data;
        assert.equal(right.length, left.length);
        assert.equal(
          right.findIndex((v, i) => v !== left[i]),
          -1,
          quality + ' ' + key
        );
      }
      assert.deepEqual(b.index.data, a.index.data);
    };
    compare();
    for (const a of [ref, worker]) {
      a.actions.set('meditate');
      for (let i = 0; i < 12; i++) a.update(1 / 20);
    }
    compare();
    for (const a of [ref, worker]) {
      assert.ok(await a.outfit(false));
      assert.ok(await a.outfit(true));
      a.update(1 / 30);
    }
    compare();
  }
});
