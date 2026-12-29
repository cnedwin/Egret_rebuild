// SPDX-License-Identifier: Apache-2.0
// The example's ordering and ownership contract on recording ports. Renderer cache behavior is covered in
// world3d-renderer-lifetime.test.mjs and world3d-webgpu-pipeline-warmup.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  RenderTarget3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createPlaneGeometry3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import { prepareTransition } from '../../examples/world3d/prepare-transition.mjs';

test('WebGL2 stages only selected buffers and preserves draw variants and future ordinary materials', async t => {
  const shared = createBoxGeometry3D(),
    future = createPlaneGeometry3D();
  const solid = createStandardMaterial3D(),
    cutout = createStandardMaterial3D({ depthWrite: false });
  t.after(() => [shared, future, solid, cutout].forEach(resource => resource.dispose()));
  shared.clearGroups().addGroup(0, 6, 0).addGroup(6, 6, 0).addGroup(12, 24, 1);
  const mesh = new Mesh3D(shared, [solid, cutout]);
  mesh.castShadow = true;
  const crowd = new InstancedMesh3D(shared, solid, 2);
  crowd.castShadow = false;
  const mirror = { layerMask: 1 };
  const webgl = {
    meshes: [mesh, mesh, crowd],
    passes: [{ fog: true }, { reflection: mirror }, { pass: 'shadow' }, { pass: 'depth-prepass' }],
    programOnly: [{ geometry: future, material: solid, receiveShadow: false }],
    includeAutoInstancing: true,
    budgetMs: 1,
    maxPerSlice: 2
  };
  const controller = new AbortController();
  const calls = [];
  const port = {
    async preparePrograms(requests, options) {
      assert.equal(options.includeAutoInstancing, true);
      calls.push(requests);
    },
    async prepareGeometries(geometries, options) {
      assert.deepEqual(geometries, [shared]);
      assert.deepEqual(options, { budgetMs: 1, maxPerSlice: 2, signal: controller.signal });
    }
  };
  for (let visit = 0; visit < 2; visit++) {
    const result = await prepareTransition(port, { webgl, signal: controller.signal });
    assert.deepEqual(result, { backend: 'webgl2', programRequests: 11, uniqueGeometries: 1 });
    const requests = calls[visit];
    assert.equal(requests.filter(r => r.mesh === crowd).length, 3);
    assert.equal(requests.filter(r => r.reflection === mirror).length, 3);
    assert.equal(requests.filter(r => r.pass === 'shadow').length, 2);
    assert.equal(requests.filter(r => r.pass === 'depth-prepass').length, 2);
    assert.deepEqual(requests.at(-1), webgl.programOnly[0]);
    for (const resource of [shared, future, solid, cutout]) assert.equal(resource.isDisposed, false);
  }
});

test('an aborted upload waits for shader work, preserves both failures and never starts a cancelled visit', async () => {
  const controller = new AbortController(),
    pending = Promise.withResolvers();
  const upload = new Error('upload'),
    shader = new Error('shader');
  let started = 0,
    settled = false;
  const port = {
    async preparePrograms() {
      started++;
      await pending.promise;
      throw shader;
    },
    async prepareGeometries() {
      controller.abort(upload);
      throw upload;
    }
  };
  const first = prepareTransition(port, { signal: controller.signal }).finally(() => {
    settled = true;
  });
  await assert.rejects(prepareTransition(port, { signal: controller.signal }), error => error === upload);
  assert.equal(started, 1);
  assert.equal(settled, false);
  pending.resolve();
  await assert.rejects(
    first,
    error => error instanceof AggregateError && error.errors[0] === shader && error.errors[1] === upload
  );
});

test('WebGPU distinguishes unsupported async compilation and refuses a stale completion', async () => {
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D();
  const controller = new AbortController();
  const mirror = new RenderTarget3D(128, 128);
  let ready = false,
    expectedTarget;
  const port = {
    async preparePipelines(s, c, target) {
      assert.equal(s, scene);
      assert.equal(c, camera);
      assert.equal(target, expectedTarget);
      return ready;
    }
  };
  const options = { scene, camera, signal: controller.signal };
  assert.deepEqual(await prepareTransition(port, options), { backend: 'webgpu', pipelinesReady: false });
  ready = true;
  assert.deepEqual(await prepareTransition(port, options), { backend: 'webgpu', pipelinesReady: true });
  expectedTarget = mirror;
  try {
    const result = await prepareTransition(port, { ...options, target: mirror });
    assert.equal(result.pipelinesReady, true);
    assert.equal(mirror.isDisposed, false);
  } finally {
    mirror.dispose();
    expectedTarget = undefined;
  }
  const pending = prepareTransition(port, options);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});
