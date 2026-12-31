// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { getEventListeners } from 'node:events';
import { yieldPreparationFrame3D as waitGL } from '@egret/engine/webgl2/world3d';
import { yieldPreparationFrame3D as waitGPU } from '@egret/engine/webgpu/world3d';

function loop(t) {
  const frames = new Map(),
    tasks = new Map();
  const own = (name, value) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (had) Object.defineProperty(globalThis, name, had);
      else delete globalThis[name];
    });
  };
  let id = 0;
  function schedule(set, callback) {
    set.set(id, callback);
    return id++;
  }
  function run(set) {
    const work = Array.from(set.values());
    set.clear();
    for (const callback of work) callback();
  }
  own('requestAnimationFrame', callback => schedule(frames, callback));
  own('cancelAnimationFrame', key => frames.delete(key));
  own('setTimeout', callback => schedule(tasks, callback));
  own('clearTimeout', key => tasks.delete(key));
  return { frames, tasks, run };
}

for (const [name, pause] of [
  ['WebGL2', waitGL],
  ['WebGPU', waitGPU]
]) {
  test(name + ' splits preparation across callbacks and resumes outside their microtasks', async t => {
    const { frames, tasks, run } = loop(t);
    const controller = new AbortController();
    let slices = 0;
    const job = (async () => {
      for (let i = 0; i < 2; i++) {
        await pause(controller.signal);
        slices++;
      }
    })();
    for (let i = 0; i < 2; i++) {
      run(tasks);
      assert.equal(frames.size, 1);
      run(frames);
      await Promise.resolve();
      assert.equal(slices, i);
      assert.equal(tasks.size, 1);
      run(tasks);
      await Promise.resolve();
      assert.equal(slices, i + 1);
    }
    await job;
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  });
}

for (const stage of ['before', 'frame', 'task']) {
  test('preparation cancellation cleans up during ' + stage, async t => {
    const { frames, tasks, run } = loop(t);
    const controller = new AbortController();
    const reason = new Error('leave view');
    if (stage === 'before') controller.abort(reason);
    const next = waitGPU(controller.signal);
    if (stage === 'task') run(frames);
    controller.abort(reason);
    await assert.rejects(next, error => error.code === 'WORLD3D_RESOURCE_FAILED' && error.cause === reason);
    assert.equal(frames.size + tasks.size, 0);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  });
}

test('no implicit zero-delay loop without animation callbacks', async () => {
  await assert.rejects(waitGPU(), { code: 'WORLD3D_CONTEXT_UNAVAILABLE' });
});

for (const stage of ['frame', 'task']) {
  test('recheck cancellation even if a preceding listener stopped the abort event before ' + stage, async t => {
    const { frames, tasks, run } = loop(t);
    const controller = new AbortController();
    controller.signal.addEventListener('abort', event => event.stopImmediatePropagation(), { once: true });
    const next = waitGPU(controller.signal);
    if (stage === 'task') run(frames);
    controller.abort();
    run(frames);
    run(tasks);
    await assert.rejects(next, error => error.code === 'WORLD3D_RESOURCE_FAILED');
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  });
}
