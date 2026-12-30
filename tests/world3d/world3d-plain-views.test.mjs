// SPDX-License-Identifier: Apache-2.0
// Baking an impostor and capturing a cube wait for pixels many times. The game goes on drawing in between, with its own
// settings, and may change them.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { bakeImpostor3D, captureCubeTexture3D, createPostProcessSettings3D } from '@egret/engine/webgl2/world3d';

const PLAIN = { post: false, toneMapping: 'none', exposure: 1, viewport: undefined, autoClear: true };
/** A renderer that notes the settings of each draw and gives its pixels a turn of the event loop later. */
function noting() {
  const settings = () => ({
      post: renderer.postProcess.enabled,
      toneMapping: renderer.toneMapping,
      exposure: renderer.exposure,
      viewport: renderer.viewport,
      autoClear: renderer.autoClear
    }),
    baked = [],
    renderer = {
      postProcess: createPostProcessSettings3D(),
      toneMapping: 'aces',
      exposure: 1.7,
      viewport: [0, 0, 0.5, 1],
      autoClear: false,
      render(_scene, _camera, target) {
        if (target) baked.push(settings());
        return true;
      },
      async readRenderTargetPixels({ width, height }) {
        await new Promise(resolve => setImmediate(resolve));
        return new Uint8Array(width * height * 4).fill(200);
      }
    };
  renderer.postProcess.enabled = true;
  return { renderer, baked, settings };
}
const model = () => new W.Mesh3D(W.createBoxGeometry3D(), W.createStandardMaterial3D()),
  BAKES = {
    impostor: renderer => bakeImpostor3D(renderer, model(), { grid: 2, tile: 8, supersample: 1 }),
    cube: renderer => captureCubeTexture3D(renderer, new W.Scene3D(), [0, 0, 0], { size: 4 })
  };

for (const [name, bake] of Object.entries(BAKES)) {
  test(`PV01 ${name}: frames in between are drawn with the game's settings, and its changes stay`, async () => {
    const { renderer, baked, settings } = noting(),
      own = settings();
    let done = false;
    const result = bake(renderer).finally(() => (done = true));
    assert.deepEqual(settings(), own, 'the first view is drawn, and the settings are back before the wait');
    for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve));
    assert.equal(done, false);
    assert.deepEqual(settings(), own);
    renderer.exposure = 0.4;
    renderer.toneMapping = 'reinhard';
    await result;
    assert.deepEqual(settings(), { ...own, exposure: 0.4, toneMapping: 'reinhard' });
    assert.ok(baked.length >= 6);
    for (const each of baked) assert.deepEqual(each, PLAIN);
  });

  test(`PV02 ${name}: two at once leave the settings as they were`, async () => {
    const { renderer, baked, settings } = noting(),
      own = settings();
    await Promise.all([bake(renderer), bake(renderer)]);
    assert.deepEqual(settings(), own);
    for (const each of baked) assert.deepEqual(each, PLAIN);
  });
}

test('PV03 a view that throws or finds the device gone leaves the settings as they were', async () => {
  for (const render of [() => false, () => assert.fail('broken')]) {
    const { renderer, settings } = noting(),
      own = settings();
    renderer.render = render;
    for (const bake of Object.values(BAKES)) await assert.rejects(bake(renderer));
    assert.deepEqual(settings(), own);
  }
});
