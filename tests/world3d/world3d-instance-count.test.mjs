// SPDX-License-Identifier: Apache-2.0
// InstancedMesh3D.count is documented as "at most capacity". The mesh now keeps it so: a larger value is stored as
// capacity, a fraction is truncated, and a value below 0 or not finite is stored as 0. Both renderers then size the
// instance upload and the draw by one number, which also never exceeds what the instance colors a caller assigned
// hold. Checked on the recording stand-ins of tests/fixtures/world3d-recording.mjs through the public entries.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D,
  Scene3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';

const mesh = (capacity = 4) => new InstancedMesh3D(createBoxGeometry3D({}), createStandardMaterial3D({}), capacity);

test('IC01 count is kept between 0 and capacity', () => {
  const instances = mesh(4);
  assert.equal(instances.count, 4);
  for (const [value, kept] of [
    [3, 3],
    [0, 0],
    [9, 4],
    [4, 4],
    [2.9, 2],
    [-1, 0],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [Number.NEGATIVE_INFINITY, 0]
  ]) {
    instances.count = value;
    assert.equal(instances.count, kept, String(value));
  }
  instances.count = 9;
  assert.equal(instances.clone().count, 4);
});

test('IC02 bounds stay finite when count is assigned beyond capacity', () => {
  const instances = mesh(4);
  for (let i = 0; i < 4; i++) instances.setTransformAt(i, [i, 0, 0]);
  instances.count = 6;
  const sphere = instances.worldBoundingSphere;
  assert.ok([...sphere].every(Number.isFinite), String([...sphere]));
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

test('IC03 a count assigned beyond capacity draws capacity instances on both backends', async t => {
  const result = await draws(t, instances => {
    instances.count = 9;
  });
  for (const side of ['webgl2', 'webgpu']) {
    assert.deepEqual(result[side].refusals, [], side);
    assert.deepEqual(result[side].instances, [4], side);
  }
});

test('IC04 instance colors shorter than count limit the upload and the draw alike on both backends', async t => {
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
