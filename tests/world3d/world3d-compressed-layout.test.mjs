// SPDX-License-Identifier: Apache-2.0
// How both renderers lay out a block-compressed mip chain, through the public entries on the recording stand-ins of
// tests/fixtures/world3d-recording.mjs. Each level halves the one before it, down to 1, and stores whole 4x4 blocks.
// WebGL2 uploads each level at its own size. WebGPU makes the texture in whole blocks, its base rounded up to them, and
// copies each level as the blocks the chain stores for it, inside that level. Both read exactly the bytes the chain
// stores. The rounding is documented, and so is what it leaves: WebGPU samples the rounded base, so a base whose edges
// are not multiples of 4 is sampled over a slightly larger area than on WebGL2.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CubeTexture3D,
  Mesh3D,
  Scene3D,
  Texture3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';

const BLOCK = { 'bc1': 8, 'bc7': 16, 'etc2-rgb8': 8, 'etc2-rgba8': 16, 'astc-4x4': 16 };
const halve = (size, level) => Math.max(1, size >> level);
const blocks = size => Math.ceil(size / 4);

function chain(format, width, height, count) {
  const levels = [];
  for (let level = 0; level < count; level++)
    levels.push(
      new Uint8Array(blocks(halve(width, level)) * blocks(halve(height, level)) * BLOCK[format]).fill(level + 1)
    );
  return { width, height, format, levels };
}

const CASES = [
  { name: 'etc2-rgb8 18x18, full chain', source: chain('etc2-rgb8', 18, 18, 5) },
  { name: 'bc7 16x8, full chain', source: chain('bc7', 16, 8, 5) },
  { name: 'astc-4x4 6x10, two levels', source: chain('astc-4x4', 6, 10, 2) },
  { name: 'etc2-rgba8 cube 6x6, three levels', source: chain('etc2-rgba8', 6, 6, 3), cube: true }
];

async function render(t, { source, cube }) {
  const gl = recordingGL();
  const webgl2 = createWebGL2Renderer3D({ canvas: gl.canvas, antialias: false });
  const gpu = recordingGPU(t);
  const webgpu = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, antialias: false });
  const sides = {};
  for (const [name, renderer, recorder] of [
    ['webgl2', webgl2, gl],
    ['webgpu', webgpu, gpu]
  ]) {
    const root = new Scene3D();
    const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
    camera.setPosition(0, 0, 4).lookAt(0, 0, 0);
    root.addChild(camera);
    const options = { mipmaps: source.levels.length > 1, colorSpace: 'linear' };
    if (cube)
      root.background = new CubeTexture3D(
        Array.from({ length: 6 }, () => source),
        options
      );
    else
      root.addChild(
        new Mesh3D(createBoxGeometry3D({}), createUnlitMaterial3D({ map: new Texture3D(source, options) }))
      );
    assert.equal(renderer.render(root, camera), true, name);
    sides[name] = recorder.take();
  }
  return sides;
}

for (const item of CASES) {
  test(`CL ${item.name}: both backends upload every level as the blocks the chain stores`, async t => {
    const { source } = item;
    const faces = item.cube ? 6 : 1;
    const { webgl2, webgpu } = await render(t, item);
    assert.deepEqual(webgl2.refusals, [], 'webgl2');
    assert.deepEqual(webgpu.refusals, [], 'webgpu');
    // WebGL2: each level at its own size, with the bytes the chain stores for it.
    const levels = webgl2.textures.filter(upload => upload.format !== undefined && upload.level !== undefined);
    assert.equal(levels.length, source.levels.length * faces);
    for (const upload of levels) {
      assert.deepEqual(
        [upload.width, upload.height, upload.bytes],
        [halve(source.width, upload.level), halve(source.height, upload.level), source.levels[upload.level].byteLength],
        `webgl2 level ${upload.level}`
      );
    }
    // WebGPU: the base rounded up to whole blocks, and each level copied as its whole blocks.
    assert.deepEqual(
      webgpu.textures.map(made => [made.width, made.height, made.levels]),
      [[blocks(source.width) * 4, blocks(source.height) * 4, source.levels.length]]
    );
    const copies = webgpu.uploads.filter(upload => upload.texture === webgpu.textures[0].texture);
    assert.equal(copies.length, source.levels.length * faces);
    for (const copy of copies) {
      const width = halve(source.width, copy.mipLevel),
        height = halve(source.height, copy.mipLevel);
      assert.deepEqual(
        [copy.size[0], copy.size[1], copy.bytes],
        [blocks(width) * 4, blocks(height) * 4, source.levels[copy.mipLevel].byteLength],
        `webgpu level ${copy.mipLevel} layer ${copy.layer}`
      );
    }
    assert.deepEqual(
      [...new Set(copies.map(copy => copy.layer))].sort(),
      Array.from({ length: faces }, (_, i) => i)
    );
  });
}
