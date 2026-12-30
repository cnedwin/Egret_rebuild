// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRiver3D, createPerspectiveCamera3D, Scene3D, Geometry3D } from '@egret/engine/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { recordCalls, recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, a + ' vs ' + b);
const straight = {
  points: [
    { x: 0, z: -8, width: 8, speed: 2, depth: 1.25 },
    { x: 0, z: 8, width: 8, speed: 2, depth: 1.25 }
  ],
  height: -1.65,
  step: 0.5,
  across: 16,
  chunkRows: 7
};
const bent = {
  ...straight,
  points: [
    { x: -4, z: -24, width: 6, speed: 1 },
    { x: 4, z: -8, width: 8, speed: 2 },
    { x: -4, z: 8, width: 6, speed: 1.5 },
    { x: 4, z: 24, width: 8, speed: 1 }
  ]
};

test('river chunks agree at every join, including their flow texels, independently of the split', () => {
  const river = createRiver3D(bent),
    whole = createRiver3D({ ...bent, chunkRows: 512 });
  assert.ok(river.chunks.length > 3);
  assert.equal(whole.chunks.length, 1);
  const stride = bent.across + 1;
  for (const key of ['position', 'normal', 'uv']) {
    let start = 0;
    const full = whole.chunks[0].geometry.getAttribute(key).data;
    for (const chunk of river.chunks) {
      const { data, itemSize } = chunk.geometry.getAttribute(key);
      assert.deepEqual(data, full.subarray(start, start + data.length));
      start += data.length - stride * itemSize;
    }
    assert.equal(start + stride * (key === 'uv' ? 2 : 3), full.length);
  }
  assert.deepEqual(river.material.shader.textures[0].source, whole.material.shader.textures[0].source);
  for (const p of bent.points) {
    const s = river.sample(p.x, p.z);
    near(s.bankDistance, p.width * 0.5);
    near(Math.hypot(s.vx, s.vz), p.speed);
    assert.deepEqual(s, whole.sample(p.x, p.z));
  }
  assert.ok(river.sample(-4, -24).vx > 0);
  assert.ok(river.sample(0, 0).vx < 0);
  river.dispose();
  whole.dispose();
});

test('drift follows world velocity, while bank depth and foam do not depend on the camera or the clock', () => {
  const river = createRiver3D(straight);
  const mid = river.sample(0, 0),
    edge = river.sample(3.75, 0);
  near(mid.vx, 0);
  near(mid.vz, 2);
  near(mid.height, -1.65);
  near(mid.distance, 8);
  near(edge.bankDistance, 0.25);
  assert.ok(edge.depth < mid.depth && edge.vz < mid.vz && edge.foam > mid.foam);
  near(river.sample(4, 0).vz, 0);
  assert.equal(river.sample(4.01, 0), undefined);
  assert.equal(river.sample(0, 8.01), undefined);
  const shader = river.material.shader;
  const texture = shader.textures[0];
  const version = texture.version;
  river.update(0.5);
  assert.notEqual(shader.uniforms[0], 0);
  assert.deepEqual(river.sample(3.75, 0), edge);
  assert.equal(texture.version, version);
  assert.ok(river.chunks.every(chunk => chunk.material === river.material));
  river.dispose();
});

test('rock diverts the upstream current on both sides and leaves foam downstream', () => {
  const obstacles = [{ x: 0, z: 0, radius: 1 }];
  const river = createRiver3D({ ...straight, obstacles });
  obstacles[0].x = 200;
  const left = river.sample(-0.8, -1),
    right = river.sample(0.8, -1);
  assert.ok(left.vx < 0 && right.vx > 0);
  near(left.vx, -right.vx);
  near(river.sample(0, 0).vz, 0);
  near(river.sample(0, 0).depth, 0);
  assert.ok(river.sample(0, 2).foam > river.sample(0, -2).foam);
  const dry = createRiver3D({ ...straight, water: { foamWidth: 0 }, obstacles: [{ x: 0, z: 0, radius: 1 }] });
  near(dry.sample(0, 2).foam, 0);
  near(dry.sample(4, 2).foam, 0);
  river.dispose();
  dry.dispose();
});

test('river owns one flow map and one optional reflection across every reach, even on disposal failure', () => {
  const river = createRiver3D({ ...straight, water: { reflectionSize: 64 } });
  const scene = new Scene3D();
  scene.addChild(river.root);
  const field = river.material.shader.textures[0],
    reflection = river.reflection.texture;
  assert.equal(reflection, river.material.reflectionMap);
  river.chunks[0].geometry.onDispose(() => {
    throw new Error('listener');
  });
  assert.throws(() => river.dispose(), /listener/);
  assert.equal(river.root.parent, undefined);
  assert.ok(river.chunks.every(mesh => mesh.geometry.isDisposed));
  assert.ok(river.material.isDisposed && field.isDisposed && reflection.isDisposed);
  river.dispose();
  assert.throws(() => river.sample(0, 0), { code: 'WORLD3D_DISPOSED' });
});

test('invalid or over-budget rivers fail before unbounded subdivision or texture creation', () => {
  for (const override of [
    { points: [] },
    { points: [straight.points[0], straight.points[0]] },
    { points: [straight.points[0], straight.points[1], straight.points[0]] },
    { step: NaN },
    { across: 0 },
    { height: Infinity },
    { chunkRows: 0 },
    { obstacles: [{ x: 0, z: 0, radius: -1 }] },
    { obstacles: new Array(2) }
  ])
    assert.throws(() => createRiver3D({ ...straight, ...override }), { code: 'WORLD3D_INPUT_INVALID' });
  for (const override of [{ step: 1e-9 }, { across: 10000 }])
    assert.throws(() => createRiver3D({ ...straight, ...override }), { code: 'WORLD3D_BUDGET' });
});

test('the analytic flow agrees with its quantized map at vertices, including chunks and the far bank', () => {
  const river = createRiver3D({ ...bent, obstacles: [{ x: 0, z: 0, radius: 1 }] });
  const shader = river.material.shader,
    { data, width, height } = shader.textures[0].source;
  const out = river.sample(0, 0);
  for (const { geometry } of river.chunks) {
    const p = geometry.getAttribute('position').data,
      uv = geometry.getAttribute('uv').data;
    for (let i = 0; i < geometry.vertexCount; i++) {
      const u = Math.floor(uv[2 * i] * width),
        v = Math.floor(uv[2 * i + 1] * height);
      const offset = (u + width * v) * 4;
      assert.equal(river.sample(p[i * 3], p[i * 3 + 2], out), out);
      near((data[offset] - 128) * shader.uniforms[1], out.vx, shader.uniforms[1] * 0.501);
      near((data[offset + 1] - 128) * shader.uniforms[1], out.vz, shader.uniforms[1] * 0.501);
      near(data[offset + 2] / 255, 1 / (1 + out.depth), 0.501 / 255);
      near(data[offset + 3] / 255, out.foam, 0.501 / 255);
    }
  }
  river.dispose();
});

test('river disposal leaves a caller replacement geometry alone', () => {
  const river = createRiver3D(straight);
  const original = river.chunks[0].geometry,
    replacement = new Geometry3D();
  river.chunks[0].geometry = replacement;
  river.dispose();
  assert.ok(original.isDisposed);
  assert.equal(replacement.isDisposed, false);
  replacement.dispose();
});

// Recording devices verify submissions and lifetimes. They cannot validate pixels or shader compilation.
test('both renderers share a single flow map across reaches and do not upload it on time changes', async t => {
  const river = createRiver3D({ ...straight, water: { reflectionMask: true, refractionDepthTest: true } });
  const scene = new Scene3D();
  scene.addChild(river.root);
  const camera = createPerspectiveCamera3D({ fov: 70, aspect: 2, near: 0.1, far: 80 });
  camera.setPosition(0, 23, 4).lookAt(0, -1.65, 0);
  const gl = recordingGL(),
    log = recordCalls(gl);
  const webgl = createWebGL2Renderer3D({ canvas: gl.canvas });
  t.after(() => webgl.dispose());
  const gpu = recordingDevice(t);
  const webgpu = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device });
  t.after(() => webgpu.dispose());
  const { width, height } = river.material.shader.textures[0].source;
  const glUploads = calls => calls.filter(([name, , , , w, h]) => name === 'texImage2D' && w === width && h === height);
  const gpuUploads = frame => frame.writes.filter(w => w.texture?.width === width && w.texture.height === height);
  webgl.render(scene, camera);
  webgpu.render(scene, camera);
  const glFirst = log.take(),
    gpuFirst = gpu.take();
  assert.equal(glUploads(glFirst).length, 1);
  assert.ok(glFirst.some(([name, , source]) => name === 'shaderSource' && source.includes('riverSlope')));
  assert.equal(gpuUploads(gpuFirst).length, 1);
  const texture = gpuUploads(gpuFirst)[0].texture;
  river.update(0.4);
  webgl.render(scene, camera);
  webgpu.render(scene, camera);
  const glNext = log.take(),
    gpuNext = gpu.take();
  assert.equal(glUploads(glNext).length, 0);
  assert.equal(gpuUploads(gpuNext).length, 0);
  const draws = gpuNext.draws.filter(d => d.pipeline.code.includes('riverSlope'));
  assert.equal(draws.length, river.chunks.length);
  assert.ok(draws.every(d => gpu.bound(d, 1, 19).texture === texture));
  assert.ok(gpu.live.has(texture));
  river.dispose();
  assert.ok(!gpu.live.has(texture));
});

test('overlapping boulders form one obstruction on all three river-bend leaf paths', () => {
  const points = [
    [-6, -56, 10, 1.5, 1.1],
    [-4, -24, 8, 1.2, 1.25],
    [4, -8, 9, 1.1, 1.45],
    [-4, 8, 8.5, 0.62, 1.6],
    [4, 24, 10, 1.5, 1.1],
    [8, 56, 11, 1.4, 1]
  ].map(([x, z, width, depth, speed]) => ({ x, z, width, depth, speed }));
  const piers = [1.6, 6.4].map(x => ({ x, z: -8, radius: 0.42 }));
  const rocks = [
    { x: 0.5, z: 0.85, radius: 1.05 },
    { x: 1.63, z: 1.4, radius: 0.51 },
    { x: -3.85, z: 1.5, radius: 0.7 },
    { x: -1.4, z: 5.7, radius: 0.55 }
  ];
  const obstacles = [...piers, ...rocks];
  const options = { points, step: 0.25, across: 40, chunkRows: 64 };
  const river = createRiver3D({ ...options, obstacles });
  const reverse = createRiver3D({ ...options, obstacles: [...obstacles].reverse() });
  assert.deepEqual(river.material.shader.textures[0].source, reverse.material.shader.textures[0].source);
  for (const [x0, z0] of [
    [-2.7, 2.15],
    [0.55, -2.7],
    [3.9, -3.5]
  ]) {
    for (const hz of [30, 60, 120]) {
      let x = x0,
        z = z0;
      for (let i = 0; i < hz * 10; i++) {
        const s = river.sample(x, z);
        assert.ok(s && s.depth > 0, 'a leaf entered rock or left the channel');
        x += s.vx / hz;
        z += s.vz / hz;
      }
      assert.ok(z > 2, 'a leaf stalled before clearing the overlapping boulders');
    }
  }
  river.dispose();
  reverse.dispose();
});

test('a rock slows the incoming centre streamline smoothly, while off-centre flow can pass', () => {
  const river = createRiver3D({ ...straight, obstacles: [{ x: 0, z: 0, radius: 1 }] });
  const upstream = river.sample(0, -1.001),
    side = river.sample(1.001, 0);
  near(upstream.vx, 0);
  assert.ok(upstream.vz > 0 && upstream.vz < 0.001);
  assert.ok(side.vz > upstream.vz && side.vz < 0.1);
  assert.ok(river.sample(1.1, 0).vz > 2);
  river.dispose();
});
