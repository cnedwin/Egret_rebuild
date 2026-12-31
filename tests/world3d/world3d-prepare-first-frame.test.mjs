// SPDX-License-Identifier: Apache-2.0
// The two public entries can submit a static picture without starting the game loop.
import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareFirstFrame3D as prepareGL } from '@egret/engine/webgl2/world3d';
import { prepareFirstFrame3D as prepareGPU } from '@egret/engine/webgpu/world3d';

function fixture() {
  const calls = [],
    pipelines = Promise.withResolvers(),
    submitted = Promise.withResolvers(),
    work = Promise.withResolvers();
  const scene = Object.freeze({ update: () => assert.fail('updated the game') }),
    camera = Object.freeze({});
  const renderer = {
    device: {
      queue: {
        onSubmittedWorkDone() {
          calls.push('wait');
          submitted.resolve();
          return work.promise;
        }
      }
    },
    preparePipelines(world, view) {
      assert.equal(world, scene);
      assert.equal(view, camera);
      calls.push('prepare');
      return pipelines.promise;
    },
    render(world, view) {
      assert.equal(world, scene);
      assert.equal(view, camera);
      calls.push('draw');
      return true;
    }
  };
  return { renderer, scene, camera, calls, pipelines, submitted, work };
}

test('a renderer from 7.6 can submit a loading picture without a preparation method', async () => {
  const { renderer, scene, camera, calls } = fixture();
  delete renderer.preparePipelines;
  delete renderer.device;
  assert.equal(await prepareGL(renderer, scene, camera), true);
  assert.deepEqual(calls, ['draw']);
});

test('WebGL2 draws once after preparation even when no program was prepared', async () => {
  const { renderer, scene, camera, calls, pipelines } = fixture();
  delete renderer.device;
  const result = prepareGL(renderer, scene, camera);
  assert.deepEqual(calls, ['prepare']);
  pipelines.resolve(false);
  assert.equal(await result, true);
  assert.deepEqual(calls, ['prepare', 'draw']);
});

test('WebGPU without async compilation still submits once and waits for the queue', async () => {
  const { renderer, scene, camera, calls, pipelines, submitted, work } = fixture();
  const result = prepareGPU(renderer, scene, camera);
  assert.deepEqual(calls, ['prepare']);
  pipelines.resolve(false);
  await submitted.promise;
  assert.deepEqual(calls, ['prepare', 'draw', 'wait']);
  assert.equal(await Promise.race([result, Promise.resolve('pending')]), 'pending');
  work.resolve();
  assert.equal(await result, true);
  assert.deepEqual(calls, ['prepare', 'draw', 'wait']);
});

test('an already cancelled request does no preparation', async () => {
  const { renderer, scene, camera, calls, pipelines, work } = fixture();
  pipelines.resolve(true);
  work.resolve();
  assert.equal(await prepareGPU(renderer, scene, camera, AbortSignal.abort()), false);
  assert.deepEqual(calls, []);
});

for (const change of ['abort', 'replace device']) {
  for (const phase of ['preparation', 'queue wait']) {
    test(`${change} during ${phase} invalidates the static picture`, async () => {
      const { renderer, scene, camera, calls, pipelines, submitted, work } = fixture();
      const controller = new AbortController();
      const result = prepareGPU(renderer, scene, camera, controller.signal);
      if (phase === 'queue wait') {
        pipelines.resolve(true);
        await submitted.promise;
      }
      if (change === 'abort') controller.abort();
      else renderer.device = { ...renderer.device }; // Even a replacement with the same queue is a new device.
      if (phase === 'preparation') pipelines.resolve(true);
      work.resolve();
      assert.equal(await result, false);
      assert.deepEqual(calls, phase === 'preparation' ? ['prepare'] : ['prepare', 'draw', 'wait']);
    });
  }
}

test('a refused draw returns false without waiting for any other work', async () => {
  const { renderer, scene, camera, calls, pipelines, work } = fixture();
  renderer.render = () => {
    calls.push('draw');
    return false;
  };
  pipelines.resolve(true);
  work.resolve();
  assert.equal(await prepareGPU(renderer, scene, camera), false);
  assert.deepEqual(calls, ['prepare', 'draw']);
});

for (const step of ['prepare', 'draw', 'wait']) {
  test(`a ${step} error reaches the caller unchanged`, async () => {
    const { renderer, scene, camera, pipelines } = fixture();
    const error = new Error(step);
    if (step === 'draw') {
      renderer.render = () => {
        throw error;
      };
    }
    if (step === 'wait') renderer.device.queue.onSubmittedWorkDone = () => Promise.reject(error);
    const result = prepareGPU(renderer, scene, camera);
    if (step === 'prepare') pipelines.reject(error);
    else pipelines.resolve(true);
    await assert.rejects(result, reason => reason === error);
  });
}
