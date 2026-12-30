// SPDX-License-Identifier: Apache-2.0
// Controlled device ports drive the built renderer. No real browser or GPU prototype is replaced.
import assert from 'node:assert/strict';
import test from 'node:test';
import { RenderTarget3D, Scene3D, createPerspectiveCamera3D } from '@egret/engine/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

function port(supported = true) {
  const lost = Promise.withResolvers();
  const faults = {};
  const maps = [],
    queries = [],
    writes = [],
    resolves = [],
    resources = [];
  const own = value => {
    const item = {
      ...value,
      destroyed: 0,
      destroy() {
        this.destroyed++;
      }
    };
    resources.push(item);
    return item;
  };
  const device = {
    features: new Set(supported ? ['timestamp-query'] : []),
    limits: { maxTextureDimension2D: 256 },
    lost: lost.promise,
    queue: { writeBuffer() {}, writeTexture() {}, submit() {} },
    createSampler: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createBindGroup: () => ({}),
    createTexture: () => ({ createView: () => ({}), destroy() {} }),
    createQuerySet(desc) {
      const query = own(desc);
      queries.push(query);
      return query;
    },
    createBuffer({ size, usage }) {
      if (!(usage & (0x200 | 1))) return { destroy() {} };
      if (faults.buffer && usage & 1) throw Error('read allocation refused');
      const words = new BigUint64Array(size / 8);
      return own({
        mapAsync() {
          const signal = Promise.withResolvers();
          maps.push({ ...signal, words });
          return signal.promise;
        },
        getMappedRange: () => words.buffer,
        unmap() {}
      });
    },
    createCommandEncoder: () => ({
      beginRenderPass(desc) {
        writes.push(desc.timestampWrites);
        return { setBindGroup() {}, end() {} };
      },
      resolveQuerySet(query, start, count) {
        if (faults.resolve) throw Error('resolve refused');
        resolves.push([query, start, count]);
      },
      copyBufferToBuffer() {},
      finish: () => ({})
    })
  };
  return { device, faults, lost, maps, queries, writes, resolves, resources };
}

async function setup(t, supported) {
  const mock = port(supported);
  const property = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { getPreferredCanvasFormat: () => 'rgba8unorm' }
  });
  t.after(() => {
    if (property) Object.defineProperty(navigator, 'gpu', property);
    else delete navigator.gpu;
  });
  const canvas = { getContext: () => ({ configure() {}, unconfigure() {} }) };
  const renderer = await createWebGPURenderer3D({ canvas, device: mock.device, shadows: false });
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({}),
    target = new RenderTarget3D(16, 8);
  t.after(() => {
    target.dispose();
    renderer.dispose();
  });
  const draw = () => renderer.render(scene, camera, target);
  const capture = (count = 1, options = {}) =>
    renderer.measureFrame(
      () => {
        for (let i = 0; i < count; i++) draw();
      },
      { gpuTiming: true, ...options }
    );
  return { ...mock, renderer, draw, capture };
}

async function settle(renderer, map, values) {
  map.words.set(values);
  map.resolve();
  await new Promise(resolve => setImmediate(resolve));
  renderer.pollFrameTimings();
}

test('WebGPU timing is opt-in and checks the borrowed device, including after restoration', async t => {
  const { renderer, draw, writes, queries, capture, lost } = await setup(t, false);
  draw();
  assert.equal(renderer.measureFrame(draw).gpuTime.status, 'disabled');
  const unsupported = capture();
  assert.equal(unsupported.gpuTime.status, 'unsupported');
  assert.equal(unsupported.passes[0].gpuTime.status, 'unsupported');
  assert.equal(queries.length, 0);
  assert.ok(writes.every(value => value === undefined));
  assert.throws(() => renderer.measureFrame(() => renderer.measureFrame(draw)), { code: 'WORLD3D_INPUT_INVALID' });
  assert.throws(() => renderer.measureFrame(async () => {}), { code: 'WORLD3D_INPUT_INVALID' });
  lost.resolve({ message: 'lost' });
  await lost.promise;
  assert.equal(capture().gpuTime.status, 'context-lost');
  const next = port();
  await renderer.restoreDevice(next.device);
  const recovered = capture();
  await settle(renderer, next.maps[0], [100n, 200n]);
  assert.equal(recovered.gpuTime.status, 'ready');
});

test('pass pairs resolve asynchronously once and the span includes gaps without rounding equal ticks to zero', async t => {
  const { renderer, capture, writes, resolves, maps, queries } = await setup(t);
  const frame = capture(3);
  assert.equal(frame.gpuTime.status, 'pending');
  assert.equal(frame.gpuCoverage.pending, 3);
  assert.deepEqual(
    frame.passes.map(p => [p.kind, p.view, p.viewIndex, p.width, p.height]),
    [0, 1, 2].map(i => ['color', 'offscreen', i, 16, 8])
  );
  assert.deepEqual(
    writes.map(w => [w.beginningOfPassWriteIndex, w.endOfPassWriteIndex]),
    [
      [0, 1],
      [2, 3],
      [4, 5]
    ]
  );
  assert.deepEqual(resolves, [[queries[0], 0, 6]]);
  const base = 2n ** 60n;
  await settle(
    renderer,
    maps[0],
    [0n, 1000000n, 2000000n, 2000000n, 3000000n, 3500000n].map(x => base + x)
  );
  assert.deepEqual(frame.gpuTime, { status: 'ready', milliseconds: 3.5 });
  assert.deepEqual(
    frame.passes.map(p => p.gpuTime.status),
    ['ready', 'equal', 'ready']
  );
  assert.equal(frame.passes[1].gpuTime.milliseconds, undefined);
  assert.equal(frame.gpuCoverage.validRatio, 2 / 3);
  assert.ok(Object.isFrozen(frame) && Object.isFrozen(frame.passes[0]) && Object.isFrozen(frame.gpuTime));
  for (const [values, status] of [
    [[20n, 20n], 'equal'],
    [[21n, 20n], 'inverted'],
    [[0n, 20n], 'unavailable']
  ]) {
    const next = capture();
    await settle(renderer, maps.at(-1), values);
    assert.deepEqual(next.gpuTime, { status });
    assert.deepEqual(next.passes[0].gpuTime, { status });
    assert.equal(next.gpuCoverage.validRatio, 0);
  }
});

test('bounded slots never block draws or publish truncated spans, failed maps release capacity', async t => {
  const { renderer, capture, queries, maps, writes } = await setup(t);
  const frames = Array.from({ length: 4 }, () => capture());
  assert.equal(capture().gpuTime.status, 'busy');
  assert.equal(queries.length, 4);
  assert.equal(writes.at(-1), undefined);
  maps[0].reject(Error('map refused'));
  await new Promise(resolve => setImmediate(resolve));
  renderer.pollFrameTimings();
  assert.equal(frames[0].gpuTime.status, 'unavailable');
  const over = capture(65);
  assert.equal(over.passes[64].gpuTime.status, 'overflow');
  assert.equal(writes.at(-1), undefined);
  await settle(
    renderer,
    maps.at(-1),
    Array.from({ length: 128 }, (_, i) => BigInt(i + 1))
  );
  assert.equal(over.gpuTime.status, 'overflow');
  assert.equal(over.gpuCoverage.ready, 64);
  assert.equal(over.gpuCoverage.validRatio, 64 / 65);
  renderer.dispose();
  assert.equal(frames[1].gpuTime.status, 'unavailable');
  assert.ok(queries.every(q => q.destroyed === 1));
  assert.throws(() => capture(), { code: 'WORLD3D_DISPOSED' });
});

test('a GPU pass limit measures a 98-pass upload without changing the next frame or stealing a busy slot', async t => {
  const { renderer, capture, queries, maps, resolves, writes } = await setup(t);
  const first = capture();
  await settle(renderer, maps[0], [100n, 200n]);
  assert.equal(first.gpuTime.status, 'ready');
  const upload = capture(98, { gpuPassLimit: 128 });
  assert.equal(queries[0].destroyed, 1);
  assert.equal(queries[1].count, 256);
  assert.equal(resolves.at(-1)[2], 196);
  assert.equal(writes.at(-1).endOfPassWriteIndex, 195);
  await settle(
    renderer,
    maps[1],
    Array.from({ length: 196 }, (_, i) => 1000000n * BigInt(i + 1))
  );
  assert.deepEqual(upload.gpuTime, { status: 'ready', milliseconds: 195 });
  assert.deepEqual(upload.gpuCoverage, { total: 98, ready: 98, pending: 0, validRatio: 1 });
  const normal = capture(65);
  assert.equal(normal.gpuTime.status, 'overflow');
  assert.equal(queries.length, 2);
  assert.equal(writes.at(-1), undefined);
  for (let i = 0; i < 3; i++) capture();
  assert.equal(capture(1, { gpuPassLimit: 256 }).gpuTime.status, 'busy');
  assert.equal(queries.length, 5);
  renderer.dispose();
  assert.ok(queries.every(query => query.destroyed === 1));
});

test('invalid GPU pass limits fail before the draw and keep the recorder usable', async t => {
  const { renderer, queries, capture } = await setup(t);
  let calls = 0;
  for (const gpuPassLimit of [0, -1, 257, 1.5, NaN, Infinity, '128', null])
    assert.throws(() => renderer.measureFrame(() => calls++, { gpuTiming: true, gpuPassLimit }), {
      code: 'WORLD3D_INPUT_INVALID'
    });
  assert.equal(calls, 0);
  assert.equal(queries.length, 0);
  const one = capture(2, { gpuPassLimit: 1 });
  assert.equal(one.gpuTime.status, 'overflow');
  assert.equal(one.passes[1].gpuTime.status, 'overflow');
});

test('late completions cannot publish into a lost device or its replacement', async t => {
  const { renderer, capture, lost, maps } = await setup(t);
  const old = capture();
  lost.resolve({ message: 'lost' });
  await lost.promise;
  assert.equal(old.gpuTime.status, 'context-lost');
  const fresh = port();
  await renderer.restoreDevice(fresh.device);
  const next = capture();
  await settle(renderer, maps[0], [1n, 900n]);
  assert.equal(old.passes[0].gpuTime.status, 'context-lost');
  assert.equal(next.gpuTime.status, 'pending');
  await settle(renderer, fresh.maps[0], [1n, 501n]);
  assert.equal(next.gpuTime.milliseconds, 0.0005);
  renderer.dispose();
  assert.ok(fresh.resources.every(r => r.destroyed === 1));
});

test('empty, aborted and out-of-order frames cannot reuse a stale duration', async t => {
  const { renderer, draw, capture, maps, queries } = await setup(t);
  const empty = capture(0);
  assert.equal(empty.gpuTime.status, 'unavailable');
  assert.equal(empty.gpuCoverage.validRatio, null);
  assert.equal(maps.length, 0);
  const error = Error('draw failed');
  assert.throws(
    () =>
      renderer.measureFrame(
        () => {
          draw();
          throw error;
        },
        { gpuTiming: true }
      ),
    e => e === error
  );
  assert.equal(queries[0].destroyed, 1);
  assert.equal(maps.length, 0);
  const backward = capture(2);
  await settle(renderer, maps[0], [20n, 30n, 10n, 40n]);
  assert.deepEqual(backward.gpuTime, { status: 'inverted' });
  const first = capture(),
    second = capture();
  await settle(renderer, maps[2], [10n, 210n]);
  assert.equal(first.gpuTime.status, 'pending');
  assert.equal(second.gpuTime.milliseconds, 0.0002);
  await settle(renderer, maps[1], [10n, 110n]);
  assert.equal(first.gpuTime.milliseconds, 0.0001);
  assert.equal(second.gpuTime.milliseconds, 0.0002);
});

test('a failed timestamp allocation or resolve leaves the original draw and later samples intact', async t => {
  const { renderer, capture, writes, queries, resources, faults, maps } = await setup(t);
  faults.buffer = true;
  assert.equal(capture().gpuTime.status, 'unavailable');
  assert.equal(writes[0], undefined);
  assert.equal(queries[0].destroyed, 1);
  faults.buffer = false;
  faults.resolve = true;
  const missed = capture();
  assert.deepEqual(missed.passes[0].gpuTime, { status: 'unavailable' });
  assert.equal(missed.gpuCoverage.validRatio, 0);
  assert.ok(resources.every(r => r.destroyed === 1));
  faults.resolve = false;
  const good = capture();
  await settle(renderer, maps[0], [100n, 300n]);
  assert.equal(good.gpuCoverage.validRatio, 1);
});

test('timing buffers share the renderer memory budget and survive only until disposal', async t => {
  const { renderer, draw, capture, maps } = await setup(t);
  draw();
  const before = renderer.memory.usedBytes;
  assert.equal(renderer.memory.byCategory.readback.bytes, 0);
  capture();
  assert.equal(renderer.memory.byCategory.readback.bytes, 2048);
  assert.equal(renderer.memory.usedBytes, before + 2048);
  await settle(renderer, maps[0], [100n, 200n]);
  capture();
  assert.equal(renderer.memory.byCategory.readback.count, 2);
  renderer.dispose();
  assert.equal(renderer.memory.usedBytes, 0);
});
