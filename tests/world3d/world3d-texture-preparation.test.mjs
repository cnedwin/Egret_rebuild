// SPDX-License-Identifier: Apache-2.0
// Public renderers with test-owned ports. These tests check upload data and draw bindings, not pixels or frame rates.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Mesh3D,
  Scene3D,
  Texture3D,
  createPerspectiveCamera3D,
  createPlaneGeometry3D,
  createStandardMaterial3D,
  createStreamedTexture3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';
import { writeKtx2 } from '../../tools/lib/textures3d.mjs';

const turn = () => new Promise(resolve => setImmediate(resolve));

async function setup(t, backend) {
  const writes = [],
    scene = new Scene3D(),
    geometry = createPlaneGeometry3D({ width: 2, height: 2 }),
    camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.01, far: 1000 });
  camera.setPosition(0, 0, 2);
  let renderer,
    check = () => {};
  if (backend === 'webgl2') {
    const { gl, canvas } = recordingGL();
    gl.fenceSync = () => ({});
    gl.clientWaitSync = () => gl.CONDITION_SATISFIED;
    gl.getError = () => gl.NO_ERROR;
    const fixed = new Set();
    let bound;
    const { bindTexture, texStorage2D, texImage2D, getParameter } = gl;
    gl.bindTexture = (target, handle) => {
      if (target === gl.TEXTURE_2D) bound = handle;
      bindTexture(target, handle);
    };
    gl.texStorage2D = (...args) => {
      fixed.add(bound);
      texStorage2D(...args);
    };
    gl.texImage2D = (...args) => {
      assert.ok(!fixed.has(bound), 'immutable storage cannot be redefined');
      texImage2D(...args);
    };
    gl.compressedTexSubImage2D = (_target, level, _x, top, _w, _h, _format, data) =>
      writes.push({ handle: bound, level, top, data });
    gl.texSubImage2D = (_target, level, _x, top, _w, _h, _format, _type, data) =>
      writes.push({ handle: bound, level, top, data });
    renderer = createWebGL2Renderer3D({ canvas, antialias: false });
    const original = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, original);
    const state = new Map([
      [gl.UNPACK_ALIGNMENT, 8],
      [gl.UNPACK_FLIP_Y_WEBGL, true],
      [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true]
    ]);
    gl.getParameter = key => (key === gl.TEXTURE_BINDING_2D ? bound : (state.get(key) ?? getParameter(key)));
    gl.pixelStorei = (key, value) => state.set(key, value);
    check = () => {
      assert.equal(bound, original);
      assert.deepEqual([...state.values()], [8, true, true]);
    };
  } else {
    const { device, canvas, refusals } = recordingGPU(t);
    renderer = await createWebGPURenderer3D({ device, canvas, antialias: false });
    const { writeTexture } = device.queue;
    device.queue.writeTexture = (to, data, layout, size) => {
      const { offset = 0, bytesPerRow, rowsPerImage } = layout;
      writes.push({
        handle: to.texture,
        level: to.mipLevel ?? 0,
        top: to.origin?.[1] ?? 0,
        data: new Uint8Array(data, offset, bytesPerRow * rowsPerImage)
      });
      writeTexture(to, data, layout, size);
    };
    check = () => assert.deepEqual(refusals, []);
  }
  const add = map => {
    const material = createStandardMaterial3D({ map });
    t.after(() => {
      material.dispose();
      map.dispose();
    });
    return scene.addChild(new Mesh3D(geometry, material));
  };
  t.after(() => {
    renderer.dispose();
    geometry.dispose();
  });
  return { renderer, scene, camera, writes, add, check };
}

for (const backend of ['webgl2', 'webgpu']) {
  test(backend + ' shares a byte budget across texture rows, preserving flip, data and source changes', async t => {
    const { renderer, scene, camera, writes, add, check } = await setup(t, backend);
    const pixels = new Uint8Array(48).fill(11, 0, 24).fill(22, 24);
    const color = new Texture3D({ width: 6, height: 2, data: pixels }, { flipY: true, mipmaps: false });
    const normal = new Texture3D({ width: 4, height: 2, data: new Uint16Array(32).fill(0x3c00) });
    const mesh = add(color);
    mesh.beforeRender = () => assert.fail('preparation called a draw hook');
    add(normal);
    add(new Texture3D({ width: 1, height: 1, data: new Uint8Array(4) })).visible = false;
    const budget = 50;
    let cursor = 0;
    await renderer.prepareSceneTextures(scene, camera, {
      budgetMs: 16,
      maxBytesPerSlice: budget,
      yieldFrame: async () => {
        check();
        const bytes = writes.slice(cursor).reduce((sum, row) => sum + row.data.byteLength, 0);
        assert.ok(bytes <= budget, 'uploaded ' + bytes + ' in one slice');
        cursor = writes.length;
      }
    });
    assert.equal(cursor, writes.length, 'last upload followed by a yield');
    const bytes = writes.map(({ data }) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    assert.deepEqual(
      Buffer.concat(bytes),
      Buffer.concat([pixels.slice(24), pixels.slice(0, 24), new Uint8Array(normal.source.data.buffer)])
    );
    mesh.beforeRender = undefined;
    color.setSource({ width: 1, height: 1, data: new Uint8Array(4).fill(44) });
    renderer.render(scene, camera);
    assert.equal(renderer.info.textureResidency.fullBytes, 4 + normal.source.data.byteLength);
  });

  test(backend + ' prepares only a 4K KTX2 tail and hands demand to the existing streamer', async t => {
    const { renderer, scene, camera, writes, add, check } = await setup(t, backend);
    const levels = Array.from({ length: 13 }, (_, mip) =>
      new Uint8Array(Math.ceil(Math.max(1, 4096 >> mip) / 4) ** 2 * 16).fill(mip + 1)
    );
    const bytes = writeKtx2('bc7', 4096, 4096, levels);
    let reads = 0;
    const texture = await createStreamedTexture3D(
      async (start, count) => {
        reads++;
        return bytes.slice(start, start + count);
      },
      { tailEdge: 512 }
    );
    const opened = reads;
    add(texture);
    add(texture);
    const info = renderer.info.textureStreaming;
    let at = 0;
    await renderer.prepareSceneTextures(scene, camera, {
      maxBytesPerSlice: 65536,
      maxPerSlice: 1,
      yieldFrame: async () => {
        check();
        assert.ok(writes.slice(at).reduce((n, row) => n + row.data.byteLength, 0) <= 65536);
        at = writes.length;
      }
    });
    assert.equal(reads, opened);
    assert.equal(info.textures, 1);
    assert.equal(info.residentBytes, texture.chainBytes(3));
    assert.equal(new Set(writes.map(row => row.handle)).size, 1);
    assert.equal(
      writes.reduce((sum, row) => sum + row.data.byteLength, 0),
      texture.chainBytes(3)
    );
    for (const { level, data } of writes) assert.equal(data[0], level + 4);
    renderer.textureStreaming.fadeSeconds = 0;
    renderer.textureStreaming.detailBias = -14;
    renderer.textureStreaming.uploadMsPerFrame = 1000;
    for (let frame = 0; frame < 60 && info.residentBytes !== texture.chainBytes(0); frame++) {
      renderer.render(scene, camera);
      await turn();
      assert.ok(info.frameUploadBytes <= renderer.textureStreaming.uploadBytesPerFrame);
    }
    assert.ok(reads > opened);
    assert.equal(info.residentBytes, texture.chainBytes(0));
    assert.equal(info.failures, 0);
    texture.dispose();
    assert.equal(info.residentBytes, 0);
  });

  test(backend + ' rejects invalid limits, handles one oversized row and reuses the current binding', async t => {
    const { renderer, scene, camera, writes, add } = await setup(t, backend);
    const map = new Texture3D({ width: 8, height: 3, data: new Uint8Array(96) }, { mipmaps: false });
    add(map);
    for (const options of [{ budgetMs: NaN }, { maxBytesPerSlice: 0 }, { maxPerSlice: 1.2 }, { signal: {} }])
      await assert.rejects(renderer.prepareSceneTextures(scene, camera, options), { code: 'WORLD3D_INPUT_INVALID' });
    await assert.rejects(renderer.prepareSceneTextures(scene, camera, { signal: AbortSignal.abort() }), {
      code: 'WORLD3D_RESOURCE_FAILED'
    });
    assert.deepEqual(writes, []);
    let previous = 0;
    await renderer.prepareSceneTextures(scene, camera, {
      maxBytesPerSlice: 1,
      yieldFrame: async () => {
        assert.ok(writes.length - previous <= 1);
        previous = writes.length;
      }
    });
    assert.deepEqual(
      writes.map(row => row.top),
      [0, 1, 2]
    );
    await renderer.prepareSceneTextures(scene, camera, { yieldFrame: turn });
    assert.equal(writes.length, 3);
  });
}
