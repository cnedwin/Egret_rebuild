// SPDX-License-Identifier: Apache-2.0
// Track reservations across region handoffs, including cancelled decodes that finish out of order.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRegionStream3D } from '@egret/engine/webgl2/world3d';

const origin = { x: 0, z: 0 };
const region = (id, x, bytes, peakBytes = bytes) => ({ id, x, z: 0, bytes, peakBytes });
const flush = () => new Promise(resolve => setImmediate(resolve));
const defaults = { maxBytes: 100, now: () => 0, load: async id => id, dispose() {} };

test('region bytes cap concurrent peaks, still start smaller prefetches and convert peaks to resident bytes', async () => {
  const disposed = [];
  const stream = createRegionStream3D({ ...defaults, dispose: value => disposed.push(value) });
  stream.focus([region('tiny', 2, 10), region('near', 1, 20, 60), region('here', 0, 30, 70)], origin);
  assert.equal(stream.pump(), 2);
  assert.equal(stream.status('here'), 'loading');
  assert.equal(stream.status('near'), 'queued');
  assert.equal(stream.status('tiny'), 'loading');
  const snapshot = stream.memory;
  await flush();
  assert.deepEqual(snapshot, { residentBytes: 0, loadingBytes: 80, peakBytes: 80 });
  assert.equal(stream.pump(), 1);
  assert.deepEqual(stream.memory, { residentBytes: 40, loadingBytes: 60, peakBytes: 100 });
  await flush();
  assert.deepEqual(stream.memory, { residentBytes: 60, loadingBytes: 0, peakBytes: 100 });
  stream.dispose();
  assert.deepEqual(disposed, ['here', 'near', 'tiny']);
  assert.deepEqual(stream.memory, { residentBytes: 0, loadingBytes: 0, peakBytes: 100 });
});

test('budget rejects impossible occupied sets atomically, skips oversized prefetch and validates estimates', async () => {
  const invalid = { code: 'WORLD3D_INPUT_INVALID' };
  for (const options of [{ maxBytes: 0 }, { maxBytes: Infinity }, { maxBytes: 1.5 }, { retainDistance: -1 }])
    assert.throws(() => createRegionStream3D({ ...defaults, ...options }), invalid);
  const stream = createRegionStream3D(defaults);
  for (const item of [
    { id: 'missing', ...origin },
    region('bad', 0, 0),
    region('bad', 0, 1.5),
    region('bad', 0, 20, 19),
    region('bad', 0, 20, Number.MAX_SAFE_INTEGER + 1)
  ])
    assert.throws(() => stream.focus([item], origin), invalid);
  const main = region('main', 0, 30, 90);
  stream.focus([main, region('huge', 1, 20, 110), region('large', 2, 20), region('small', 3, 10)], origin);
  assert.equal(stream.size, 2);
  assert.equal(stream.status('small'), 'queued');
  for (const next of [[region('huge', 0, 20, 110)], [main, region('other', 0, 20)]]) {
    assert.throws(() => stream.focus(next, origin), { code: 'WORLD3D_BUDGET' });
    assert.equal(stream.size, 2);
    assert.equal(stream.blocked, true);
  }
  assert.throws(() => stream.focus([region('main', 0, 1)], origin), invalid);
  assert.equal(stream.pump(), 2);
  await flush();
  assert.equal(stream.get('main'), 'main');
  stream.dispose();
  const unmetered = createRegionStream3D({ ...defaults, maxBytes: undefined });
  unmetered.focus([{ id: 'legacy', ...origin }], origin);
  unmetered.pump();
  await flush();
  assert.equal(unmetered.get('legacy'), 'legacy');
  assert.deepEqual(unmetered.memory, { residentBytes: 0, loadingBytes: 0, peakBytes: 0 });
  unmetered.dispose();
});

test('retention keeps in-flight and ready regions at the boundary but yields to nearer demand', async () => {
  const retired = [];
  const stream = createRegionStream3D({ ...defaults, radius: 2, retainDistance: 1, dispose: id => retired.push(id) });
  const items = [region('edge', 2, 70), region('far', 3, 10), region('near', -4, 60)];
  stream.focus(items, origin);
  assert.equal(stream.pump(), 1);
  stream.focus(items, { x: -1, z: 0 });
  assert.equal(stream.size, 1);
  await flush();
  stream.focus(items, { x: -1, z: 0 });
  assert.equal(stream.get('edge'), 'edge');
  stream.focus([...items, region('new', -2, 60)], { x: -1, z: 0 });
  assert.deepEqual(retired, ['edge']);
  assert.equal(stream.status('new'), 'queued');
  stream.dispose();
});

test('late results retain their charge across abort, same-id refocus and reentrant disposal', async () => {
  let finish;
  const visits = [];
  const items = [region('a', 0, 80, 100)];
  const stream = createRegionStream3D({
    ...defaults,
    load(id, context) {
      if (finish) return Promise.resolve('current');
      context.signal.addEventListener('abort', () => {
        stream.focus(items, origin);
        visits.push(['abort', stream.pump()]);
      });
      return new Promise(resolve => {
        finish = resolve;
      });
    },
    dispose(value) {
      visits.push([value, stream.pump()]);
    }
  });
  stream.focus(items, origin);
  stream.pump();
  stream.focus([], origin);
  assert.equal(stream.memory.loadingBytes, 100);
  finish('stale');
  await flush();
  assert.equal(stream.pump(), 1);
  await flush();
  assert.equal(stream.get('a'), 'current');
  stream.focus([region('b', 0, 90)], origin);
  assert.deepEqual(visits, [
    ['abort', 0],
    ['stale', 0],
    ['current', 0]
  ]);
  assert.equal(stream.memory.residentBytes, 0);
  stream.dispose();
});

test('fail-fast retries and fallback wait for previously launched decode work to release its reservation', async () => {
  let finish;
  const attempts = [];
  const stream = createRegionStream3D({
    ...defaults,
    retries: 1,
    async load(id, context) {
      attempts.push(context.attempt);
      if (context.attempt > 1) throw Error('offline');
      return Promise.all([
        context.schedule(
          'decode',
          () =>
            new Promise(resolve => {
              finish = resolve;
            })
        ),
        context.schedule('decode', () => Promise.reject(Error('bad chunk')))
      ]);
    },
    async fallback(id, context) {
      attempts.push(context.attempt);
      return context.schedule('upload', () => 'local');
    }
  });
  stream.focus([region('a', 0, 10, 100)], origin);
  assert.equal(stream.pump(), 3);
  await flush();
  assert.equal(stream.memory.loadingBytes, 100);
  assert.equal(stream.pump(), 0);
  finish();
  await flush();
  assert.equal(stream.pump(), 1);
  await flush();
  assert.equal(stream.pump(), 2);
  await flush();
  assert.deepEqual(attempts, [1, 2, 3]);
  assert.equal(stream.usingFallback('a'), true);
  assert.deepEqual(stream.memory, { residentBytes: 10, loadingBytes: 0, peakBytes: 100 });
  stream.dispose();
});

test('repeated room changes bound simultaneous buffers and release even in-flight results after shutdown', async () => {
  const kb = 1024;
  async function run(maxBytes) {
    let live = 0;
    let peak = 0;
    let starts = 0;
    let retired = 0;
    function allocate(size) {
      const buffer = new ArrayBuffer(size);
      live += size;
      peak = Math.max(peak, live);
      return buffer;
    }
    function release(buffer) {
      live -= buffer.byteLength;
      buffer.transfer(0);
    }
    const stream = createRegionStream3D({
      ...defaults,
      maxBytes,
      async load() {
        starts++;
        const result = allocate(24 * kb);
        const scratch = allocate(56 * kb);
        await flush();
        release(scratch);
        return result;
      },
      dispose(result) {
        release(result);
        retired++;
      }
    });
    for (let room = 0; room < 20; room++) {
      const parts = [0, 1, 2].map(i => region(`${room}/${i}`, 0, 24 * kb, 80 * kb));
      stream.focus(parts, origin);
      assert.equal(live, 0);
      for (let frame = 0; frame < 3 && stream.blocked; frame++) {
        stream.pump();
        if (maxBytes) assert.equal(live, stream.memory.residentBytes + stream.memory.loadingBytes);
        await flush();
      }
      assert.equal(stream.blocked, false);
      assert.equal(live, 72 * kb);
    }
    stream.focus([region('last', 0, 24 * kb, 80 * kb)], origin);
    stream.pump();
    stream.dispose();
    assert.equal(live, 80 * kb);
    if (maxBytes) assert.equal(stream.memory.loadingBytes, live);
    await flush();
    assert.equal(stream.memory.loadingBytes, 0);
    assert.equal(live, 0);
    assert.equal(starts, 61);
    assert.equal(retired, starts);
    if (maxBytes) assert.equal(stream.memory.peakBytes, peak);
    return peak;
  }
  assert.equal(await run(undefined), 240 * kb);
  assert.equal(await run(128 * kb), 128 * kb);
});

test('a winning decode cancels unfinished competitors and releases their reservation', async () => {
  let aborted = 0;
  const stream = createRegionStream3D({
    ...defaults,
    concurrency: 1,
    load: async (id, ctx) => {
      if (id === 'next') return id;
      return Promise.race([
        ctx.schedule('decode', () => 'cached'),
        ctx.schedule(
          'decode',
          () =>
            new Promise(resolve => {
              ctx.signal.addEventListener(
                'abort',
                () => {
                  aborted++;
                  resolve('cancelled');
                },
                { once: true }
              );
            })
        )
      ]);
    }
  });
  stream.focus([region('first', 0, 20, 100)], origin);
  assert.equal(stream.pump(), 3);
  await flush();
  assert.equal(stream.get('first'), 'cached');
  stream.focus([region('next', 0, 20, 100)], origin);
  await flush();
  assert.equal(aborted, 1);
  assert.equal(stream.pump(), 1);
  await flush();
  assert.equal(stream.get('next'), 'next');
  stream.dispose();
  assert.deepEqual(stream.memory, { residentBytes: 0, loadingBytes: 0, peakBytes: 100 });
});
