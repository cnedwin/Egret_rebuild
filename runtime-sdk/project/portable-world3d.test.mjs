// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createEngine, Sprite } from '@egret/engine';
import {
  Scene3D, Mesh3D, Texture3D, createPerspectiveCamera3D, createStandardMaterial3D, loadGltf3D
} from '@egret/engine/world3d';
import { createPortableScene } from './portable-scene.mjs';
import { createPortableWorld3D } from './portable-world3d.mjs';
import { createWorldProjectEncoder } from './world3d-frame.mjs';

const example = new URL('../examples/portable-world3d/', import.meta.url);

test('portable static World3D emits a full Android packet, retires ownership and restores the same atlas', async () => {
  const pixels = new Uint8Array(await readFile(new URL('paint.rgba', example)));
  const model = await loadGltf3D(new Uint8Array(await readFile(new URL('gate.glb', example))));
  const source = { width: 8, height: 8, data: pixels };
  const texture = new Texture3D(source);
  const material = createStandardMaterial3D({ map: texture });
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 20 }).setPosition(0, 0, 4);
  const scene = new Scene3D();
  const mesh = new Mesh3D(model.geometries[0], material);
  scene.addChild(mesh);
  const view = () => ({ scene, camera });
  const uploads = [];
  let opaque = false;
  const player = createPortableScene({
    upload(id, width, height, data, worldColor) {
      uploads.push({ id, width, height, data: Buffer.from(data), worldColor });
      return true;
    }
  }, async host => {
    const engine = await createEngine({ host });
    const hud = new Sprite();
    engine.stage.addChild(hud);
    hud.graphics.beginFill(0x33aa77).drawRect(2, 4, 6, 8).endFill();
    return {
      width: 160, height: 120,
      pages: [{ slot: 3, source, width: 8, height: 8, pixels: () => pixels, worldColor: true }],
      world3D: createPortableWorld3D(view),
      capture: () => engine.captureSharedFrame({ width: 160, height: 120, clearAlpha: opaque ? 1 : 0 }),
      async close() {
        hud.dispose();
        texture.dispose();
        material.dispose();
        model.dispose();
        await engine.dispose();
      }
    };
  });
  try {
    await player.start();
    assert.equal(player.publish(), true);
    const first = Buffer.from(player.frame(7));
    assert.equal(first.subarray(0, 4).toString(), 'E3D2');
    const hud = first.subarray(first.length - first.readUInt32LE(8));
    assert.equal(hud.subarray(0, 4).toString(), 'EGR2');
    assert.equal(hud[16], 0);
    assert.equal(hud.readUInt32LE(20), 1);
    const pageIds = new Map([[source, 3]]);
    assert.deepEqual(first, Buffer.from(createWorldProjectEncoder()(view(), hud, pageIds)));
    assert.throws(() => createPortableWorld3D(view).encode(hud, new Map()), /live page/);
    player.pause();
    assert.throws(() => player.frame(8), /unavailable/);
    player.resume();
    assert.equal(player.publish(), true);
    assert.deepEqual(Buffer.from(player.frame(7)), first);
    assert.deepEqual(uploads, Array(2).fill({ id: 3, width: 8, height: 8, data: Buffer.from(pixels), worldColor: true }));
    mesh.setPosition(0.25, 0, 0);
    const changed = Buffer.from(player.frame(8));
    assert.equal(changed.subarray(0, 4).toString(), 'E3D2');
    assert.equal(changed.readUInt32LE(12), 1); // no unacknowledged resident geometry references
    assert.notDeepEqual(changed, first);
    material.map = undefined;
    assert.equal(Buffer.from(player.frame(9)).subarray(0, 4).toString(), 'E3D1');
    scene.fog = { kind: 'exponential', density: 0.02, color: [0, 0, 0] };
    assert.throws(() => player.frame(10), /extended lighting/);
    scene.fog = undefined;
    material.emissive.set([1, 0, 0]);
    assert.throws(() => player.frame(10), /full static/);
    opaque = true;
    assert.throws(() => player.frame(11), /transparent normal EGR2/);
  } finally { await player.close(); }
  assert.equal(model.geometries[0].isDisposed, true);
  assert.equal(texture.isDisposed, true);
  assert.throws(() => player.frame(10), /unavailable/);
});
