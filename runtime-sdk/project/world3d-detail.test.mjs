// SPDX-License-Identifier: Apache-2.0
// Exercise the platform sessions with controlled clocks and inspect their actual E3DB draws and E3G1 uploads.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '@egret/engine';
import {
  Lod3D,
  Mesh3D,
  Scene3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createAndroidPortableProject } from './portable-android.mjs';
import { createIosScene } from '../ios/scene.mjs';
import { createPortableWorld3D } from './portable-world3d.mjs';

for (const platform of ['Android', 'iOS']) {
  test(platform + ' adjusts LOD only across acknowledged frames and replays the exact selected geometry', async () => {
    const scene = new Scene3D(),
      camera = createPerspectiveCamera3D();
    camera.setPosition(0, 0, 7).lookAt(0, 0, 0);
    const lod = new Lod3D(),
      material = createUnlitMaterial3D({});
    const geometry = [4, 2, 1].map(widthSegments => createBoxGeometry3D({ widthSegments }));
    [0, 8, 10].forEach((distance, index) => lod.addLevel(new Mesh3D(geometry[index], material), distance));
    scene.background = [0, 0, 0];
    scene.addChild(lod);
    const world = createPortableWorld3D(() => ({ scene, camera }), {
      residentGeometry: true,
      streamGeometry: true,
      composableWorld3D: true
    });
    const width = 144,
      height = 96;
    async function openGame(host) {
      const engine = await createEngine({ host });
      return {
        width,
        height,
        pages: [],
        world3D: world,
        capture: () => engine.captureSharedFrame({ width, height, clearAlpha: 0 }),
        close: () => engine.dispose()
      };
    }

    let time = 1000,
      index = 0,
      epoch = 1;
    const bridge = {
      projectFrameVersion: () => 8,
      portableWorldVersion: () => 10,
      worldInstancingVersion: () => 1,
      worldMixedMaterialsVersion: () => 1,
      worldComposableVersion: () => 20,
      now: () => time
    };
    const android = platform === 'Android';
    const session = android
      ? createAndroidPortableProject({ width, height, openGame }, bridge)
      : createIosScene(bridge, openGame);

    // One 132-byte draw followed by the optional effects and the HUD.
    function inspect(packet) {
      const view = new DataView(packet),
        word = at => view.getUint32(at, true);
      assert.equal(word(0), 0x42443345);
      assert.equal(word(4), index - 1);
      assert.equal(word(16) & 0xffff, 1);
      const id = word(packet.byteLength - word(8) - (word(16) >>> 16) - 132);
      const batches = word(168);
      if (batches) {
        assert.equal(batches, 1);
        const batch = new DataView(session.worldGeometryBatch(epoch, index - 1, 0));
        assert.equal(batch.getUint32(24, true), id);
        assert.equal(batch.getUint32(32, true), geometry.find(g => g.id === id).drawCount);
      }
      return { id, batches, reset: word(160) & 1 };
    }
    function next(ms = 50, ack = index - 1) {
      time += ms;
      const packet = session.frame(android ? time : index, epoch, ack);
      index++;
      const draw = inspect(packet);
      assert.equal(draw.id, geometry[lod.currentLevel].id);
      return draw;
    }
    function advance(frames, ms = 50) {
      let draw;
      for (let i = 0; i < frames; i++) draw = next(ms);
      return draw;
    }
    const [high, medium, low] = geometry.map(g => g.id);
    try {
      await session.start();
      if (!android) assert.ok(session.publish());
      assert.deepEqual(next(), { id: high, batches: 1, reset: 1 });
      assert.deepEqual(advance(40), { id: medium, batches: 1, reset: 0 });
      assert.deepEqual(advance(40), { id: low, batches: 1, reset: 0 });
      assert.deepEqual(next(), { id: low, batches: 0, reset: 0 });
      lod.setScale(3);
      assert.equal(next().id, high, 'a large foreground model keeps the authored distance');
      assert.equal(inspect(session.recoverWorldFrame(epoch, index - 1)).id, high);
      lod.setScale(1);
      assert.equal(next().id, low);
      // A retry replays the captured frame even after the game changes its visible selection.
      lod.select(0, 0, 2);
      assert.equal(lod.currentLevel, 0);
      assert.deepEqual(inspect(session.recoverWorldFrame(epoch, index - 1)), { id: low, batches: 1, reset: 1 });
      assert.equal(lod.currentLevel, 0);
      assert.deepEqual(next(), { id: low, batches: 0, reset: 0 });
      assert.deepEqual(next(50, -1), { id: high, batches: 1, reset: 1 });
      assert.equal(advance(80).id, low);
      assert.deepEqual(
        advance(1200, 1000 / 60),
        { id: high, batches: 0, reset: 0 },
        'restored detail reuses retained geometry'
      );
      assert.equal(advance(80).id, low);
      epoch++;
      assert.deepEqual(next(), { id: high, batches: 1, reset: 1 });
    } finally {
      await session.close();
      for (const g of geometry) g.dispose();
      material.dispose();
    }
  });
}
