// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import * as W from '@egret/engine/world3d';
import { atelierRevision, makeIdentity } from '../../examples/open-world/atelier/identity.mjs';
import { createActorStream, createPortraitPool } from '../../examples/open-world/atelier/stream.mjs';
import { createActorRoster } from '../../examples/open-world/atelier/roster.mjs';
import { createActorLoader } from '../../examples/open-world/atelier/actor.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));
const assemble = job => ({ ...job, dispose() {} });

function ports(t, options) {
  const list = [];
  const pool = createPortraitPool({
    ...options,
    worker() {
      const port = {
        stops: 0,
        postMessage(request) {
          const deliver = this.onmessage;
          const { requestId, recipe, quality, powerOfTwo, prepareBody, prepareOutfit } = request;
          this.request = request;
          this.send = (size = 8, changes = {}) => {
            const bytes = new Uint8Array(size);
            bytes[1] = recipe.id + 1;
            const job = {
              recipe,
              quality,
              powerOfTwo,
              body: prepareBody && {},
              outfitMap: prepareOutfit && {},
              pixels: bytes.subarray(1, 3),
              second: bytes.subarray(2, 4)
            };
            const data = structuredClone({ requestId, job, atelierRevision, ...changes }, { transfer: [bytes.buffer] });
            assert.equal(bytes.buffer.byteLength, 0);
            deliver({ data });
            return data;
          };
        },
        terminate() {
          this.stops++;
        }
      };
      list.push(port);
      return port;
    }
  });
  t.after(() => pool.dispose());
  function stream(extra) {
    const s = createActorStream({ worker: pool.worker, assemble, ...extra });
    t.after(() => s.dispose());
    return s;
  }
  return { pool, list, stream };
}

test('a reused worker isolates duplicate events, superseded transfers and late failures', async t => {
  const { pool, list, stream } = ports(t);
  const a = stream();
  const first = a.load({});
  const previous = list[0].send();
  assert.ok(await first);
  const second = a.load({ id: 1 });
  list[0].onmessage({ data: previous });
  list[0].onmessage({ data: { requestId: previous.requestId, failure: 'late' } });
  assert.equal(pool.stats.busy, 1);
  assert.equal(a.current.recipe.id, 0);
  list[0].send();
  assert.ok(await second);
  assert.equal(pool.stats.workersCreated, 1);
  const old = a.load({ id: 2 });
  const { send, onerror } = list[0];
  const next = a.load({ id: 3 });
  assert.equal(await old, false);
  assert.equal(list[0].stops, 1);
  assert.equal(list[0].onmessage, null);
  send();
  onerror({ message: 'obsolete' });
  assert.equal(a.current.recipe.id, 1);
  list[1].send();
  assert.ok(await next);
  assert.equal(a.current.recipe.id, 3);
  assert.equal(pool.stats.cancelled, 1);
  pool.dispose();
  assert.equal(list[1].stops, 1);
  await assert.rejects(a.load({}), /Closed portrait pool/);
  assert.equal(a.current.recipe.id, 3);
});

test('queued work is bounded and reprioritized, and close settles queued and running requests', async t => {
  const { pool, list, stream } = ports(t, { maxWorkers: 2, maxQueued: 2 });
  const streams = Array.from({ length: 5 }, () => stream());
  const a = streams[0].load({});
  const b = streams[1].load({ id: 1 });
  const c = streams[2].load({ id: 2 });
  const d = streams[3].load({ id: 3 });
  await assert.rejects(streams[4].load({}), /queue full/);
  assert.equal(pool.stats.busy, 2);
  assert.equal(pool.stats.queued, 2);
  streams[2].dispose();
  assert.equal(await c, false);
  assert.equal(pool.stats.queued, 1);
  list[0].send();
  assert.ok(await a);
  assert.equal(list[0].request.recipe.id, 3);
  const e = streams[4].load({});
  pool.dispose();
  pool.dispose();
  await Promise.all([b, d, e].map(result => assert.rejects(result, /Closed portrait pool/)));
  assert.equal(pool.stats.workers, 0);
  assert.equal(pool.stats.queued, 0);
  assert.ok(list.every(p => p.stops === 1));
  assert.equal(pool.stats.cancelled, 1);
});

test('worker dispatch, transfer, protocol and assembly refusals cannot replace the actor or poison a retry', async t => {
  const { pool, list, stream } = ports(t, { cacheBytes: 64 });
  let refuse = false;
  const a = stream({
    assemble(job) {
      if (refuse) throw Error('bad assembly');
      return assemble(job);
    }
  });
  const first = a.load({});
  list[0].send();
  await first;
  const live = a.current;
  for (const [fail, expected] of [
    [p => p.onmessageerror(), /transfer/],
    [p => p.onerror({ message: 'offline' }), /offline/],
    [p => p.send(8, { requestId: undefined }), /request id/],
    [p => p.send(8, { atelierRevision: 'other' }), /revision/],
    [p => p.send(8, { job: { recipe: {}, quality: 'hero' } }), /Mismatched/],
    [p => p.send(8, { job: null, failure: 'bad portrait' }), /bad portrait/]
  ]) {
    const pending = a.load({ id: 1 });
    fail(list.at(-1));
    await assert.rejects(pending, expected);
    assert.equal(list.at(-1).stops, 1);
    assert.equal(pool.stats.entries, 1);
    assert.equal(a.current, live);
  }
  refuse = true;
  const bad = a.load({ id: 1 });
  list.at(-1).send();
  await assert.rejects(bad, /bad assembly/);
  assert.equal(pool.stats.entries, 1);
  refuse = false;
  const retry = a.load({ id: 1 });
  list.at(-1).send();
  assert.ok(await retry);
  assert.equal(pool.stats.entries, 2);
  list.at(-1).postMessage = () => {
    throw Error('bad port');
  };
  list.at(-1).terminate = () => {
    throw Error('bad release');
  };
  await assert.rejects(a.load({ id: 2 }), /bad port/);
  assert.match(pool.lastReleaseError.message, /bad release/);
  assert.equal(pool.stats.workers, 0);
});

test('LRU charges unique backing bytes and never lends mutable cache data', async t => {
  const { pool, list, stream } = ports(t, { cacheBytes: 16 });
  const a = stream();
  async function miss(id, bytes = 8) {
    const p = a.load({ id });
    assert.equal(pool.stats.busy, 1);
    list[0].send(bytes);
    assert.ok(await p);
  }
  await miss(0);
  assert.equal(pool.stats.bytes, 8);
  const data = a.current.pixels;
  data[0] = 31;
  structuredClone(data.buffer, { transfer: [data.buffer] });
  await miss(1);
  assert.ok(await a.load(makeIdentity({ face: { jaw: 0 } })));
  assert.equal(a.current.pixels[0], 1);
  assert.equal(a.current.pixels.buffer, a.current.second.buffer);
  a.current.pixels[1] = 87;
  assert.equal(a.current.second[0], 87);
  await miss(2);
  assert.equal(pool.stats.evictions, 1);
  assert.equal(pool.stats.bytes, 16);
  assert.ok(await a.load({}));
  assert.equal(a.current.second[0], 0);
  await miss(1);
  assert.equal(pool.stats.hits, 2);
  await miss(3, 17);
  assert.equal(pool.stats.entries, 2);
  assert.equal(pool.stats.peakBytes, 16);
  pool.clear();
  assert.equal(pool.stats.bytes, 0);
  assert.equal(pool.stats.entries, 0);
  assert.equal(a.current.recipe.id, 3);
});

test('a shared pool separates normalized identities, quality, grid, prepared body and outfit', async t => {
  const { pool, list, stream } = ports(t, { cacheBytes: 64 });
  const variants = [
    [{}, 'play', {}],
    [{ face: { mouth: 0.01 } }, 'play', {}],
    [{}, 'hero', {}],
    [{}, 'play', { prepareBody: true }],
    [{}, 'play', { prepareOutfit: true }],
    [{}, 'play', { powerOfTwo: true }]
  ];
  for (const [recipe, quality, options] of variants) {
    const a = stream(options);
    const p = a.load(recipe, quality);
    list[0].send();
    assert.ok(await p);
    a.dispose();
    const b = stream({ ...options, strictWorker: true });
    assert.ok(await b.load(makeIdentity(recipe), quality));
    assert.equal(b.current.quality, quality);
  }
  assert.equal(pool.stats.generated, variants.length);
  assert.equal(pool.stats.hits, variants.length);
  assert.equal(pool.stats.entries, variants.length);
  pool.dispose();
  assert.equal(pool.stats.bytes, 0);
});

test('roster priorities follow the live camera while the physical worker is occupied', t => {
  const { pool, list } = ports(t);
  const roster = createActorRoster(W, { worker: pool.worker, maxActive: 4 });
  t.after(() => roster.dispose());
  for (let id = 0; id < 4; id++) roster.set(id, { id }, { distance: id + 1 });
  roster.update(0);
  assert.equal(pool.stats.queued, 3);
  roster.view(3, { focus: true });
  list[0].send();
  assert.equal(list[0].request.recipe.id, 3);
  roster.view(2, { distance: 0 });
  list[0].send();
  assert.equal(list[0].request.recipe.id, 2);
  roster.dispose();
  assert.equal(pool.stats.busy, 0);
  assert.equal(pool.stats.queued, 0);
});

test('invalid budgets fail before any generation', () => {
  const worker = () => assert.fail('unexpected worker creation');
  for (const options of [{ maxWorkers: 0 }, { maxQueued: -1 }, { cacheBytes: 1.2 }, { cacheBytes: Infinity }])
    assert.throws(() => createPortraitPool({ worker, ...options }), RangeError);
  assert.throws(() => createPortraitPool({}), TypeError);
  for (const demoteDelay of [Infinity, -1, NaN]) assert.throws(() => createActorRoster(W, { demoteDelay }), RangeError);
});

test('a waiting request can reuse a fresh transfer, and stale assembly failure leaves the live snapshot intact', async t => {
  const { pool, list, stream } = ports(t, { cacheBytes: 16 });
  const gate = Promise.withResolvers();
  let delayed = true;
  const first = stream({ assemble: job => (delayed ? gate.promise : assemble(job)) });
  const second = stream();
  const slow = first.load({});
  const fast = second.load({});
  assert.equal(pool.stats.queued, 1);
  list[0].send();
  assert.ok(await fast);
  assert.equal(pool.stats.hits, 1);
  assert.equal(pool.stats.generated, 1);
  delayed = false;
  assert.ok(await first.load({}));
  assert.notEqual(first.current.pixels.buffer, second.current.pixels.buffer);
  gate.reject(Error('obsolete assembly'));
  assert.equal(await slow, false);
  assert.equal(pool.stats.entries, 1);
  assert.equal(pool.stats.hits, 2);
});

test('a roster grants one copy per frame even to identical portraits on a cold queue', async t => {
  for (const warm of [true, false]) {
    const { pool, list, stream } = ports(t, { cacheBytes: 8 });
    if (warm) {
      const prepared = stream().load({}, 'play');
      list[0].send();
      await prepared;
    }
    const roster = createActorRoster(W, { worker: pool.worker, maxActive: 3, perFrame: 1 });
    t.after(() => roster.dispose());
    for (const id of [0, 1, 2]) roster.set(id, {});
    roster.update(0);
    if (!warm) list[0].send();
    await settle();
    assert.equal(pool.stats.hits, 0);
    for (const id of [1, 2]) {
      roster.view(id, { focus: true });
      roster.update(0);
      await settle();
      roster.view(id, { focus: false });
      assert.equal(pool.stats.hits, id);
    }
    assert.equal(pool.stats.generated, 1);
    roster.dispose();
    await settle();
    assert.equal(roster.pending, 0);
  }
});

test('a reply bearing the id of a different busy worker rejects instead of waiting forever', async t => {
  const { pool, list, stream } = ports(t, { maxWorkers: 2 });
  const a = stream().load({});
  const b = stream().load({ id: 1 });
  const id = list[0].request.requestId;
  assert.notEqual(id, list[1].request.requestId);
  list[1].send(8, { requestId: id });
  assert.equal(pool.stats.busy, 1);
  assert.equal(list[1].stops, 1);
  await assert.rejects(b, /request id/);
  list[0].send();
  assert.ok(await a);
  assert.equal(pool.stats.busy, 0);
});

test('overlapping stage grants settle the first waiter and leave the previous actor alive', async t => {
  let first, failed;
  const roster = createActorRoster(W, {
    splitAssembly: true,
    async stage(key, actor, cancelled, grant) {
      if (actor.recipe.id !== 1) return;
      failed = actor;
      first = grant();
      await Promise.all([first, grant()]);
      assert.fail('two simultaneous grants');
    }
  });
  t.after(() => roster.dispose());
  roster.set('a', {}, { quality: 'far' });
  roster.update(0);
  await settle();
  roster.update(0);
  const live = roster.get('a');
  assert.ok(live);
  roster.set('a', { id: 1 });
  roster.update(0);
  await settle();
  assert.match(roster.error('a').message, /grant already waiting/);
  assert.equal(await first, false);
  assert.equal(roster.pending, 0);
  assert.equal(roster.get('a'), live);
  assert.ok(failed.figure.meshes.coat.geometry.isDisposed);
  assert.equal(live.figure.meshes.coat.geometry.isDisposed, false);
});

test('disposing a whole roster never spins up workers to drain its discarded queue', async t => {
  const { pool, list } = ports(t);
  const roster = createActorRoster(W, { worker: pool.worker, maxActive: 3 });
  for (const id of [0, 1, 2]) roster.set(id, { id });
  roster.update(0);
  assert.equal(pool.stats.queued, 2);
  roster.dispose();
  await settle();
  assert.equal(pool.stats.workersCreated, 1);
  assert.equal(pool.stats.cancelled, 3);
  assert.equal(pool.stats.workers, 0);
  assert.equal(list[0].stops, 1);
});

test('the transferred portrait survives both LOD boundaries and fresh rigs own separate poses, images and clothing', async t => {
  const exits = [];
  let delivery;
  function worker() {
    const thread = new Worker(
      `import {workerData,parentPort} from 'node:worker_threads';
       globalThis.self={postMessage:(data,transfer)=>parentPort.postMessage(data,transfer)};
       await import(workerData);
       parentPort.on('message',data=>self.onmessage({data}));`,
      {
        eval: true,
        execArgv: ['--input-type=module'],
        workerData: new URL('../../examples/open-world/atelier/worker.mjs', import.meta.url).href
      }
    );
    const port = {
      postMessage(data) {
        const signal = Promise.withResolvers();
        delivery = signal.promise;
        thread.once('message', data => {
          port.onmessage?.({ data });
          signal.resolve();
        });
        thread.once('error', signal.reject);
        thread.postMessage(data);
      },
      terminate() {
        exits.push(thread.terminate());
      }
    };
    return port;
  }
  const cacheBytes = 64 * 1024 * 1024;
  const pool = createPortraitPool({ worker, cacheBytes });
  const shared = { worker: pool.worker, strictWorker: true, prepareBody: true, prepareOutfit: true };
  const roster = createActorRoster(W, {
    ...shared,
    demoteDelay: 0.2,
    splitAssembly: true,
    stage: (key, next) => next.quality === 'far' || next.outfit(true)
  });
  const loader = createActorLoader(W, shared);
  t.after(async () => {
    roster.dispose();
    loader.dispose();
    pool.dispose();
    await Promise.all(exits);
  });
  async function tick(dt) {
    delivery = undefined;
    roster.update(dt);
    await delivery;
    await settle();
    assert.equal(roster.error('actor'), undefined);
  }
  async function move(distance, quality) {
    roster.view('actor', { distance });
    for (let step = 0; roster.pending && step < 12; step++) await tick(0.1);
    assert.equal(roster.pending, 0);
    assert.equal(roster.get('actor').quality, quality);
    return roster.get('actor');
  }
  const recipe = makeIdentity({});
  roster.set('actor', recipe, { quality: 'auto', distance: 3.5 });
  const close = await move(3.5, 'hero');
  roster.view('actor', { distance: 5.5 });
  await tick(0.1);
  assert.equal(await move(4.8, 'hero'), close);
  const mid = await move(5.5, 'play');
  assert.ok(close.figure.meshes.coat.geometry.isDisposed);
  const original = mid.head.images.eyeMap.source.data[0];
  mid.head.images.eyeMap.source.data[0] ^= 255;
  assert.ok(await loader.load(recipe, 'play'));
  const other = loader.current;
  assert.equal(other.head.images.eyeMap.source.data[0], original);
  assert.notEqual(other.head.images.eyeMap, mid.head.images.eyeMap);
  assert.notEqual(other.figure.skeleton, mid.figure.skeleton);
  assert.ok(await other.outfit(true));
  const atlas = a => a.dress.get('overcoat').material.map.source.data;
  assert.notEqual(atlas(other).buffer, atlas(mid).buffer);
  other.options.gaze = [-1, 0];
  mid.options.gaze = [1, 0];
  other.update(0.1);
  mid.update(0.1);
  assert.notEqual(other.head.images.eyeMap.offset[0], mid.head.images.eyeMap.offset[0]);
  await move(3.5, 'hero');
  await move(5.5, 'play');
  roster.view('actor', { distance: 20 });
  await tick(0.1);
  assert.equal(roster.get('actor').quality, 'play');
  await move(20, 'far');
  await move(16, 'play');
  await move(20, 'far');
  const final = await move(16, 'play');
  assert.equal(final.head.images.eyeMap.source.data[0], original);
  assert.equal(pool.stats.generated, 2);
  assert.equal(pool.stats.hits, 5);
  assert.equal(pool.stats.workersCreated, 1);
  assert.equal(pool.stats.entries, 2);
  assert.ok(pool.stats.bytes > 0 && pool.stats.peakBytes <= cacheBytes);
  roster.dispose();
  assert.ok(final.head.images.eyeMap.isDisposed);
  assert.equal(other.head.images.eyeMap.isDisposed, false);
  loader.dispose();
  // A fresh scene can rebuild all render resources from CPU data alone.
  const restored = createActorLoader(W, shared);
  t.after(() => restored.dispose());
  assert.ok(await restored.load(recipe, 'play'));
  assert.equal(pool.stats.hits, 6);
  assert.equal(restored.current.head.images.eyeMap.source.data[0], original);
  pool.dispose();
  assert.equal(pool.stats.bytes, 0);
  assert.equal(pool.stats.workers, 0);
  assert.equal(exits.length, 1);
  assert.equal(restored.current.head.images.eyeMap.isDisposed, false);
});
