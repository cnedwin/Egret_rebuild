// SPDX-License-Identifier: Apache-2.0
// Exercise the public host contract without requiring DXR or a graphical adapter on CI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as W from '@egret/engine/world3d';

import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGPU } from '../fixtures/world3d-recording.mjs';

function fixture() {
  const scene = new W.Scene3D();
  const camera = W.createPerspectiveCamera3D({ aspect: 1.6 });
  camera.setPosition(2, 2, 6).lookAt(0, 0, 0);
  const sun = W.createDirectionalLight3D();
  sun.setPosition(5, 8, 1).lookAt(0, 0, 0);
  scene.addChild(sun);
  const receiver = W.createStandardMaterial3D();
  const mesh = new W.Mesh3D(W.createBoxGeometry3D(), receiver);
  scene.addChild(mesh);
  const water = W.createStandardMaterial3D();
  let open = 0,
    close = 0,
    tick = 0,
    fail = false;
  const calls = [];
  const host = {
    probe() {
      return { available: true, dedicatedMiB: 16000 };
    },
    open(positions, albedo, width, height) {
      assert.equal(positions.length, 108);
      assert.equal(albedo.length, 36);
      assert.equal(width, 512);
      assert.equal(height, 400);
      open++;
    },
    frame(params, out) {
      if (fail) throw Error('device lost');
      calls.push({ view: params.slice(), out });
      return { gpuMs: 0.2 };
    },
    close() {
      close++;
    }
  };
  const options = { host, water, receivers: [receiver], sun, now: () => ++tick };
  return {
    scene,
    camera,
    sun,
    options,
    calls,
    count: () => [open, close],
    lose: () => {
      fail = true;
    }
  };
}
test('static positions are built once, while camera, sun and effects remain live', () => {
  const f = fixture();
  const rays = W.createLiveRays3D(f.scene, f.options);
  assert.ok(rays.update(f.camera));
  assert.equal(rays.stats.samples, 16);
  f.camera.setPosition(3, 2, 6);
  f.sun.setPosition(4, 1, 5).lookAt(0, 0, 0);
  assert.ok(rays.update(f.camera, { shadows: false }));
  assert.equal(f.calls[0].out, f.calls[1].out);
  assert.equal(f.calls[1].view[0], 3);
  assert.equal(f.calls[1].view[21], 0);
  assert.notEqual(f.calls[0].view[16], f.calls[1].view[16]);
  assert.ok(!rays.update(f.camera, { reflections: false, shadows: false }));
  assert.deepEqual(f.count(), [1, 0]);
  rays.invalidate();
  assert.ok(rays.update(f.camera, { level: 3 }));
  assert.equal(f.calls[2].view[20], 0);
  rays.dispose();
  rays.dispose();
  assert.deepEqual(f.count(), [2, 2]);
  assert.throws(() => rays.update(f.camera), /WORLD3D_DISPOSED/);
});
test('unsupported hardware, disabled tier and excess triangles do not open the native scene', () => {
  for (const option of [{ host: undefined }, { maxTier: 'raster' }, { maxTriangles: 1 }]) {
    const f = fixture();
    const rays = W.createLiveRays3D(f.scene, { ...f.options, ...option });
    assert.equal(rays.update(f.camera), false);
    assert.equal(rays.stats.tier, 'raster');
    assert.deepEqual(f.count(), [0, 0]);
    rays.dispose();
  }
});
test('an unavailable view or competing owner cannot reuse a stale image or close the first session', () => {
  const f = fixture();
  const a = W.createLiveRays3D(f.scene, f.options);
  const b = W.createLiveRays3D(f.scene, f.options);
  assert.ok(a.update(f.camera));
  assert.equal(b.update(f.camera), false);
  b.dispose();
  assert.equal(a.update(W.createOrthographicCamera3D()), false);
  assert.equal(a.stats.active, false);
  assert.deepEqual(f.count(), [1, 0]);
  f.lose();
  assert.equal(a.update(f.camera), false);
  assert.equal(a.stats.tier, 'raster');
  assert.equal(a.stats.reason, 'device lost');
  assert.equal(a.update(f.camera), false);
  assert.deepEqual(f.count(), [1, 1]);
  a.dispose();
});
test('reducing dispatch size and changing aspect do not recapture geometry or rebuild the scene', () => {
  const f = fixture();
  const rays = W.createLiveRays3D(f.scene, { ...f.options, skipBackfaces: true, budgetMs: 0.5 });
  assert.ok(rays.prepare(f.camera));
  for (let i = 0; i < 360; i++) assert.ok(rays.update(f.camera));
  const first = f.calls[0];
  assert.equal(first.view[22], 1);
  assert.equal(first.view[23], 512 + 320 * 1024);
  assert.equal(f.calls[120].view[23], 384 + 240 * 1024);
  assert.equal(f.calls[240].view[23], 256 + 160 * 1024);
  assert.equal(first.out, f.calls[359].out);
  assert.equal(rays.update(f.camera), false);
  assert.equal(rays.stats.tier, 'raster');
  assert.deepEqual(f.count(), [1, 1]);
  rays.dispose();
});
test('loading warms the raster fallback first and never charges warmup to the measured window', () => {
  const f = fixture();
  const rays = W.createLiveRays3D(f.scene, f.options);
  const passes = [];
  assert.ok(rays.warmup(f.camera, () => passes.push(rays.stats.active)));
  assert.deepEqual(passes, [false, true]);
  assert.equal(rays.stats.frames, 0);
  assert.equal(rays.stats.active, false);
  assert.equal(rays.update(f.camera), true);
  assert.deepEqual(f.count(), [1, 0]);
  assert.throws(
    () =>
      rays.warmup(f.camera, () => {
        throw Error('draw');
      }),
    /draw/
  );
  assert.equal(rays.stats.active, false);
  rays.dispose();
});

test('sun misses retain map shadows, black hits retain coverage and opaque water respects fog', async t => {
  const rec = recordingGPU(t);
  const renderer = await createWebGPURenderer3D({ canvas: rec.canvas, device: rec.device, antialias: false });
  const f = fixture();
  f.scene.fog = { kind: 'linear', color: [1, 1, 1], near: 1, far: 2 };
  f.scene.children.find(o => o.material).receiveShadow = true;
  const pool = new W.Mesh3D(W.createPlaneGeometry3D(), f.options.water);
  f.scene.addChild(pool);
  const rays = W.createLiveRays3D(f.scene, { ...f.options, filter: m => m !== pool, distance: 2 });
  try {
    assert.ok(rays.update(f.camera));
    renderer.render(f.scene, f.camera);
    const shaders = rec.take().draws.map(d => d.source);
    const sun = shaders.find(s => s.includes('sunTaps'));
    const water = shaders.find(s => s.includes('let reflectedRay'));
    assert.match(sun, /select\(vec4f\(visible\),.*254\.0.*sunTaps > vec4f\(0\.0\)/);
    assert.match(water, /sign\(textureGather\(0,/);
    assert.match(water, /clear = 1\.0 - clamp\(fog[\s\S]+let cover = hit[^;]+\* clear;/);
    assert.doesNotMatch(water, /var through =/);
    rays.update(f.camera, { reflections: false, shadows: false });
    renderer.render(f.scene, f.camera);
    for (const d of rec.take().draws) assert.doesNotMatch(d.source, /sunTaps|reflectedRay/);
  } finally {
    rays.dispose();
    renderer.dispose();
  }
});
