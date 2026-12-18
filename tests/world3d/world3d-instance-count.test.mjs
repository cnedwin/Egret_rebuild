// SPDX-License-Identifier: Apache-2.0
// InstancedMesh3D.count is a plain field, as it was in 7.2: it keeps what is written, and a subclass may declare it
// again. What reads it takes it as a whole number from 0 to capacity: a larger value, Infinity included, as capacity, a
// fraction as its whole part, and a negative value or NaN as 0. The bounds, picking, a saved scene and both renderers'
// upload and draw read it so, and all of them stop at the last row of the instance colors a caller assigned.
// Checked on the recording stand-ins of tests/fixtures/world3d-recording.mjs through the public entries; IC08 compiles
// tests/types/world3d-instance-count.ts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  InstancedMesh3D,
  Raycaster3D,
  Scene3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D,
  deserializeScene3D,
  serializeScene3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';

const mesh = (capacity = 4) => new InstancedMesh3D(createBoxGeometry3D({}), createStandardMaterial3D({}), capacity);
/** A subclass that gives count its own initial value, as a 7.2 subclass could. */
class Pool extends InstancedMesh3D {
  count = 0;
}
/** Values outside a whole number from 0 to a capacity of 4, and what a reader takes each as. */
const ODD = [
  [9, 4],
  [Number.POSITIVE_INFINITY, 4],
  [4.5, 4],
  [2.9, 2],
  [0.5, 0],
  [-1, 0],
  [Number.NEGATIVE_INFINITY, 0],
  [Number.NaN, 0]
];

test('IC01 count keeps what is written, and so does a copy', () => {
  const instances = mesh(4);
  assert.equal(instances.count, 4);
  for (const value of [3, 0, 4, ...ODD.map(([written]) => written)]) {
    instances.count = value;
    assert.equal(instances.count, value, String(value));
  }
  instances.count = 9;
  assert.equal(instances.clone().count, 9);
  const pool = new Pool(createBoxGeometry3D({}), createStandardMaterial3D({}), 4);
  assert.equal(pool.count, 0);
  pool.count = 9;
  assert.equal(pool.count, 9);
});

test('IC02 bounds stay finite when count is beyond capacity, also in a subclass that declares count', () => {
  for (const instances of [mesh(4), new Pool(createBoxGeometry3D({}), createStandardMaterial3D({}), 4)]) {
    for (let i = 0; i < 4; i++) instances.setTransformAt(i, [i, 0, 0]);
    instances.count = 6;
    const sphere = instances.worldBoundingSphere;
    assert.ok([...sphere].every(Number.isFinite), String([...sphere]));
  }
});

test('IC03 picking finds only the instances a draw shows', () => {
  const root = new Scene3D();
  const instances = mesh(4);
  // Four unit boxes along x, each under its own downward ray.
  const at = [-3, -1, 1, 3];
  at.forEach((x, i) => instances.setTransformAt(i, [x, 0, 0]));
  root.addChild(instances);
  const ray = new Raycaster3D();
  const picked = () =>
    at.flatMap(x =>
      ray
        .set([x, 5, 0], [0, -1, 0])
        .intersect(root, { firstHitOnly: true })
        .map(hit => hit.instanceId)
    );
  for (const [written, shown] of [[4, 4], ...ODD]) {
    instances.count = written;
    assert.deepEqual(picked(), [0, 1, 2, 3].slice(0, shown), String(written));
  }
});

test('IC04 a saved scene states the count a draw shows, with as many rows, and loads it again', () => {
  for (const [written, shown] of [[3, 3], ...ODD]) {
    const root = new Scene3D(),
      instances = mesh(4);
    for (let i = 0; i < 4; i++) instances.setTransformAt(i, [i + 1, 0, 0]);
    instances.setColorAt(0, 1, 0, 0);
    instances.count = written;
    root.addChild(instances);
    const saved = JSON.parse(JSON.stringify(serializeScene3D(root)));
    const entry = saved.nodes.find(node => node.type === 'instanced');
    assert.equal(entry.count, shown, String(written));
    assert.equal(Buffer.from(entry.instanceMatrices.data, 'base64').byteLength, shown * 16 * 4, String(written));
    assert.equal(Buffer.from(entry.instanceColors.data, 'base64').byteLength, shown * 3 * 4, String(written));
    const restored = deserializeScene3D(saved);
    const copy = restored.root.children.find(child => child instanceof InstancedMesh3D);
    assert.equal(copy.count, shown, String(written));
    // Saved rows come back in place; the rest keep the identity a new mesh starts with.
    assert.deepEqual(
      [0, 1, 2, 3].map(i => copy.instanceMatrices[i * 16 + 12]),
      [1, 2, 3, 4].map((x, i) => (i < shown ? x : 0)),
      String(written)
    );
    restored.dispose();
  }
});

function scene(instances) {
  const root = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  camera.setPosition(0, 0, 6).lookAt(0, 0, 0);
  root.addChild(camera);
  root.addChild(instances);
  return { root, camera };
}
async function draws(t, prepare) {
  const gl = recordingGL();
  const webgl2 = createWebGL2Renderer3D({ canvas: gl.canvas, antialias: false });
  const gpu = recordingGPU(t);
  const webgpu = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, antialias: false });
  const result = {};
  for (const [name, renderer, recorder] of [
    ['webgl2', webgl2, gl],
    ['webgpu', webgpu, gpu]
  ]) {
    const instances = mesh(4);
    for (let i = 0; i < 4; i++) instances.setTransformAt(i, [i - 1.5, 0, 0], undefined, 0.4);
    prepare(instances);
    const { root, camera } = scene(instances);
    assert.equal(renderer.render(root, camera), true);
    const taken = recorder.take();
    result[name] = { refusals: taken.refusals, instances: taken.draws.map(draw => draw.instances) };
  }
  return result;
}

test('IC05 a count beyond capacity draws capacity instances on both backends', async t => {
  const result = await draws(t, instances => {
    instances.count = 9;
  });
  for (const side of ['webgl2', 'webgpu']) {
    assert.deepEqual(result[side].refusals, [], side);
    assert.deepEqual(result[side].instances, [4], side);
  }
});

test('IC06 Infinity draws capacity, a fraction its whole part, and a negative count or NaN nothing, on both backends', async t => {
  for (const [written, shown] of ODD.slice(1)) {
    const result = await draws(t, instances => {
      instances.count = written;
    });
    for (const side of ['webgl2', 'webgpu']) {
      assert.deepEqual(result[side].refusals, [], side + ' ' + written);
      assert.deepEqual(result[side].instances, shown ? [shown] : [], side + ' ' + written);
    }
  }
});

test('IC07 instance colors shorter than count limit the upload and the draw alike on both backends', async t => {
  const result = await draws(t, instances => {
    instances.setColorAt(0, 1, 0, 0);
    // A caller may replace the public array; this one holds two instances.
    instances.instanceColors = new Float32Array([1, 0, 0, 0, 1, 0]);
  });
  for (const side of ['webgl2', 'webgpu']) {
    assert.deepEqual(result[side].refusals, [], side);
    assert.deepEqual(result[side].instances, [2], side);
  }
});

test('IC08 a subclass may declare count again or give it its own value, as in 7.2', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/world3d-instance-count.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('IC09 instance colors shorter than count limit picking, the bounds and a saved scene as they limit the draw', () => {
  const root = new Scene3D();
  const instances = mesh(4);
  const at = [-3, -1, 1, 3];
  at.forEach((x, i) => instances.setTransformAt(i, [x, 0, 0]));
  // A caller may replace the public array; this one holds two RGB rows.
  instances.instanceColors = new Float32Array([1, 0, 0, 0, 1, 0]);
  root.addChild(instances);
  const ray = new Raycaster3D();
  const picked = at.flatMap(x =>
    ray
      .set([x, 5, 0], [0, -1, 0])
      .intersect(root, { firstHitOnly: true })
      .map(hit => hit.instanceId)
  );
  assert.deepEqual(picked, [0, 1]);
  // The bounds hold the two drawn boxes, at x = -3 and -1, and not the two beyond them.
  const sphere = instances.worldBoundingSphere;
  assert.ok(sphere[0] - sphere[3] < -3 && sphere[0] + sphere[3] < 0, String([...sphere]));
  const saved = JSON.parse(JSON.stringify(serializeScene3D(root)));
  const entry = saved.nodes.find(node => node.type === 'instanced');
  assert.equal(entry.count, 2);
  assert.equal(Buffer.from(entry.instanceMatrices.data, 'base64').byteLength, 2 * 16 * 4);
  assert.equal(Buffer.from(entry.instanceColors.data, 'base64').byteLength, 2 * 3 * 4);
  const restored = deserializeScene3D(saved);
  const copy = restored.root.children.find(child => child instanceof InstancedMesh3D);
  assert.equal(copy.count, 2);
  restored.dispose();
  assert.equal(instances.count, 4);
});
