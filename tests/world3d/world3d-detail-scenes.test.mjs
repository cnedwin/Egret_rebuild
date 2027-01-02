// SPDX-License-Identifier: Apache-2.0
// Four permanent, asset-free controls. Device recording tests draw state, not GPU time or pixels.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { detailModels, normalTiles } from '../../tools/world3d/detail-assets.mjs';
import { detailScene } from '../../tools/world3d/detail-scenes.mjs';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';

async function device(t) {
  const { device, canvas } = recordingDevice(t);
  const renderer = await createWebGPURenderer3D({ device, canvas });
  t.after(() => renderer.dispose());
  return renderer;
}

test('T1 a 4K static relief and eight independent streamed tails fill before their first view', async t => {
  const renderer = await device(t);
  const fixture = await detailScene('T1', 'new', async () => normalTiles(4096));
  const { tiles, scene, camera } = fixture;
  fixture.update(0);
  assert.equal(
    tiles[4].source.levels.reduce((s, b) => s + b.length, 0),
    22369648
  );
  assert.equal(tiles[0].chainBytes(tiles[0].tailLevel), 349552);
  let slices = 0;
  await renderer.prepareSceneTextures(scene, camera, {
    maxBytesPerSlice: 2 * 1024 * 1024,
    yieldFrame: async () => {
      slices++;
    }
  });
  assert.ok(slices >= 12);
  assert.equal(renderer.render(scene, camera), true);
  assert.equal(renderer.info.textureStreaming.textures, 8);
  for (const texture of tiles) texture.dispose();
  assert.equal(renderer.info.textureStreaming.textures, 0);
});

test('T2 a hundred 32-joint mounts switch ten live rows twice without losing saddles', async t => {
  const renderer = await device(t);
  const { scene, camera, actors, crowd, update, stats } = await detailScene('T2', 'new');
  assert.equal(actors.length, 100);
  assert.equal(stats().bones, 32);
  for (let i = 0; i <= 60; i++) {
    update(i);
    if (![0, 29, 30, 59, 60].includes(i)) continue;
    renderer.render(scene, camera);
    assert.equal(stats().baked, i % 60 < 30 ? 90 : 100);
    assert.equal(crowd.drawCount, stats().baked);
    for (const { trim, mesh } of actors.slice(0, 5)) {
      assert.ok(Math.abs(trim.position[0] - mesh.matrixWorld[12]) < 0.001);
      assert.ok(Math.abs(trim.position[1] - 1.61) < 0.001);
    }
  }
  for (const a of actors) a.hand.dispose();
});

test('T3 0/2/4/5 keep an available stone, including while level 4 is late', async t => {
  const renderer = await device(t);
  const models = detailModels();
  assert.ok(models.attempts[0].minIou < 0.975);
  assert.ok(models.attempts.at(-1).minIou >= 0.975);
  const { scene, camera, lods, update } = await detailScene('T3', 'new', async () =>
    new TextEncoder().encode(JSON.stringify(models))
  );
  const selected = new Set();
  for (const i of [0, 5, 25, 50, 61, 62, 90, 120]) {
    update(i);
    assert.ok(renderer.render(scene, camera));
    for (const l of lods) {
      assert.equal(l.levels.filter(v => v.object.visible).length, 1);
      if (i === 0) assert.notEqual(l.currentSource, 4);
      selected.add(l.currentSource);
    }
  }
  assert.deepEqual(selected, new Set([0, 2, 4, 5]));
});

test('T4 214 instances and a gate keep every visible and shadow row with fewer ranges', async t => {
  const renderer = await device(t);
  const raw = await detailScene('T4', 'base');
  const packed = await detailScene('T4', 'new');
  assert.equal(
    raw.group.reduce((sum, item) => sum + item.capacity, 0),
    214
  );
  let fewer = 0;
  for (let i = 0; i < 120; i += 13) {
    for (const f of [raw, packed]) {
      f.update(i);
      renderer.render(f.scene, f.camera);
    }
    for (const [index, mass] of packed.group.entries()) {
      const a = raw.group[index].stats,
        b = mass.stats;
      assert.equal(a.visible, b.visible);
      assert.equal(a.shadowVisible, b.shadowVisible);
      assert.ok(a.ranges >= b.ranges && a.shadowRanges >= b.shadowRanges);
      fewer += a.ranges + a.shadowRanges - b.ranges - b.shadowRanges;
    }
  }
  assert.ok(fewer > 0);
});
