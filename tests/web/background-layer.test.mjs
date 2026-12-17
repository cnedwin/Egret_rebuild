// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackgroundLayer, mountBackgroundPainter } from '@egret/engine/web/background';

const after = ms => new Promise(resolve => setTimeout(resolve, ms));
const input = value => ({ value });
const full = { x: 0, y: 0, w: 10, h: 10 };
const options = { timeout: 5000 };

function fixture({ noWorker = false, badLaunch = false, makeLocal, ...config } = {}) {
  const workers = [],
    draws = [],
    deferred = new Map(),
    assets = [];
  let latest = 0,
    surfaces = 0;
  class Canvas extends EventTarget {
    constructor() {
      super();
      surfaces++;
    }
    width = 10;
    height = 10;
    getContext() {
      return {
        canvas: this,
        isContextLost: () => !!this.lost,
        setTransform() {},
        save() {},
        restore() {},
        beginPath() {},
        rect() {},
        clip() {},
        drawImage(source) {
          draws.push(source.tag);
        }
      };
    }
  }
  class Port {
    posts = [];
    postMessage(msg) {
      this.posts.push(msg);
    }
    constructor() {
      if (badLaunch) throw Error('Module worker blocked');
      workers.push(this);
    }
    terminate() {
      this.closed = true;
    }
    reply(id, parts = [part(id)]) {
      this.onmessage({ data: { id, parts, cost: { initMs: 0, paintMs: 1, snapshotMs: 0 } } });
    }
  }
  function part(id) {
    const bitmap = {
      width: 10,
      height: 10,
      tag: id,
      closed: 0,
      close() {
        this.closed++;
      }
    };
    assets.push(bitmap);
    return { ...full, bitmap };
  }
  const canvas = new Canvas(),
    host = {
      Worker: noWorker ? null : Port,
      OffscreenCanvas: Canvas,
      createImageBitmap() {},
      requestIdleCallback(fn) {
        deferred.set(++latest, fn);
        return latest;
      },
      cancelIdleCallback(ticket) {
        deferred.delete(ticket);
      }
    };
  const adapter = {
    capture: (_, data) => data,
    create:
      makeLocal ??
      (() => ({
        draw(g, r) {
          g.canvas.tag = r.value;
          return full;
        }
      }))
  };
  const layer = createBackgroundLayer(canvas.getContext(), adapter, {
    host,
    workerURL: 'worker.mjs',
    deadlineMs: 2000,
    ...config
  });
  return {
    layer,
    workers,
    draws,
    assets,
    part,
    canvas,
    surfaces: () => surfaces,
    idle() {
      for (const [k, fn] of deferred) {
        deferred.delete(k);
        fn();
      }
    }
  };
}

test('the background surface is opt-in', async () => {
  const main = await import('@egret/engine');
  assert.deepEqual(Object.keys(await import('@egret/engine/web/background')), [
    'createBackgroundLayer',
    'mountBackgroundPainter'
  ]);
  assert(!('createBackgroundLayer' in main));
  assert(!('mountBackgroundPainter' in main));
  assert.throws(() => mountBackgroundPainter({}), /worker/i);
});

test('one active, one latest, latest ready, immutable state and stale bitmap close', options, async () => {
  const { layer: r, workers, draws, assets } = fixture();
  const requests = [r.paint(input(1))],
    ready = r.ready(),
    final = input(501);
  for (let i = 2; i <= 500; i++) requests.push(r.paint(input(i)));
  requests.push(r.paint(final));
  final.value = 'changed';
  const [w] = workers;
  assert.equal(w.posts.length, 2);
  assert.equal(w.posts[1].cancel, 1);
  w.reply(1);
  assert.equal(w.posts.length, 3);
  assert.equal(w.posts[2].record.value, 501);
  assert.equal(w.posts[2].visible, 0);
  w.reply(501);
  assert.equal(await ready, true);
  assert.equal((await Promise.all(requests)).filter(Boolean).length, 1);
  assert.deepEqual(draws, [501]);
  assert.equal(r.status().coalesced, 500);
  r.dispose();
  w.reply(501);
  assert.deepEqual(
    assets.map(a => a.closed),
    [1, 1, 1]
  );
});

test('running forecasts promote, TTL and trim release speculative frames', options, async () => {
  const { layer: r, idle, workers, draws, assets } = fixture({ warmTTL: 8 });
  const prep = r.prepare(input(9));
  idle();
  const visible = r.paint(input(9));
  workers[0].reply(1);
  assert.ok((await prep) && (await visible));
  assert.equal(r.status().promotions, 1);
  const second = r.prepare(input(10));
  idle();
  workers[0].reply(3);
  assert.ok(await second);
  assert.deepEqual(draws, [1]);
  assert.equal(assets[1].closed, 0);
  await after(18);
  assert.equal(assets[1].closed, 1);
  const third = r.prepare(input(11));
  idle();
  workers[0].reply(4);
  await third;
  r.trim();
  assert.equal(assets[2].closed, 1);
  assert.equal(r.status().bytesReserved, 0);
  assert.ok(workers[0].closed);
  r.dispose();
});

test('failed worker first-frame transfer repairs via local drawing and closes late results', options, async () => {
  const { layer: r, workers, draws, assets, part } = fixture();
  const done = r.paint(input(5));
  const bad = part(1);
  bad.bitmap.width = 4;
  workers[0].reply(1, [bad]);
  assert.ok(await done);
  assert.match(r.status().reason, /Invalid patch/);
  workers[0].reply(1);
  assert.deepEqual(
    assets.map(a => a.closed),
    [1, 1]
  );
  assert.deepEqual(draws, [5]);
  r.dispose();
});

test('timeouts, missing worker, CSP-like constructor failure, transfer and adapter limits', options, async () => {
  for (const cfg of [
    { deadlineMs: 12 },
    { noWorker: true },
    { badLaunch: true },
    { budgetBytes: 500 },
    { error: true }
  ]) {
    const { layer: r, workers, draws } = fixture(cfg);
    const visible = r.paint(input(7));
    if (cfg.error) workers[0].onmessageerror();
    assert.ok(await visible);
    assert.deepEqual(draws, [7]);
    assert.equal(r.status().mode, 'local');
    assert.ok(r.status().reason);
    assert.equal(await r.prepare(input(7)), false);
    r.dispose();
  }
  const { layer: r, draws } = fixture({ budgetBytes: 399 });
  assert.equal(await r.paint(input(0)), false);
  assert.equal(r.status().reason, 'Surface budget');
  assert.deepEqual(draws, []);
  r.dispose();
});

test('failure while awaiting local assets does not strand the newer request', options, async () => {
  let fail,
    attempts = 0;
  const { layer: r, draws } = fixture({
    noWorker: true,
    makeLocal() {
      if (!attempts++)
        return new Promise((_, reject) => {
          fail = reject;
        });
      return {
        draw(g, record) {
          g.canvas.tag = record.value;
          return full;
        }
      };
    }
  });
  const original = r.paint(input(1));
  await Promise.resolve();
  const replacement = r.paint(input(2));
  fail(Error('stale image unavailable'));
  assert.equal(await original, false);
  const result = await replacement;
  r.dispose();
  assert.equal(result, true);
  assert.deepEqual(draws, [2]);
});

test('new idle intent retracts an obsolete hint even if its own frame is cached', options, async () => {
  const { layer: r, idle, workers } = fixture();
  const a = r.prepare(input(1));
  idle();
  workers[0].reply(1);
  await a;
  const b = r.prepare(input(2));
  assert.ok(await r.prepare(input(1)));
  idle();
  assert.equal(workers[0].posts.length, 1);
  assert.equal(await b, false);
  r.dispose();
});

test('reject host objects and check context lost, restore, trim and double disposal', options, async () => {
  const { layer: r, canvas, workers, draws } = fixture();
  assert.throws(() => r.paint({ state: new Map() }), /Non-JSON/);
  assert.throws(() => r.paint({ state: new Date() }), /Non-JSON/);
  const job = r.paint(input(6));
  canvas.dispatchEvent(new Event('contextlost'));
  assert.equal(await job, false);
  canvas.dispatchEvent(new Event('contextrestored'));
  workers[0].reply(1);
  workers[1].reply(2);
  assert.ok(await r.ready());
  assert.deepEqual(draws, [2]);
  const final = r.paint(input(7));
  r.dispose();
  r.dispose();
  assert.equal(await final, false);
  assert.equal(await r.ready(), false);
  canvas.dispatchEvent(new Event('contextrestored'));
  assert.equal(workers.length, 2);
});

test('ready follows the front canvas through trim, loss, restoration and resize', options, async () => {
  const { layer, workers, canvas, assets, idle } = fixture();
  try {
    const first = layer.paint(input(1));
    workers[0].reply(1);
    assert.ok(await first);
    layer.trim();
    assert.ok(await layer.ready(), 'trim preserves the front pixels');
    const prediction = layer.prepare(input(2));
    idle();
    workers[1].reply(2);
    assert.ok(await prediction);
    canvas.dispatchEvent(new Event('contextlost'));
    assert.ok(workers[1].closed);
    assert.equal(assets[1].closed, 1);
    assert.equal(await layer.ready(), false);
    assert.equal(await layer.paint(input(3)), false);
    canvas.dispatchEvent(new Event('contextrestored'));
    assert.equal(workers[2].posts[0].record.value, 3);
    workers[2].reply(4);
    assert.ok(await layer.ready());
    canvas.lost = true;
    assert.equal(await layer.ready(), false, 'loss may precede the event');
    canvas.lost = false;
    canvas.width++;
    assert.equal(await layer.ready(), false);
  } finally {
    layer.dispose();
  }
  canvas.dispatchEvent(new Event('contextrestored'));
  assert.equal(workers.length, 3);
});

test('a lost staging canvas cannot publish stale pixels or reuse its painter after restoration', options, async () => {
  let staging,
    created = 0,
    released = 0;
  const { layer, draws } = fixture({
    noWorker: true,
    makeLocal() {
      created++;
      return {
        draw(ctx, record) {
          staging = ctx.canvas;
          if (record.value === 3) staging.lost = true;
          if (!ctx.isContextLost()) staging.tag = record.value;
          return { x: 2, y: 2, w: 1, h: 1 };
        },
        dispose() {
          released++;
        }
      };
    }
  });
  try {
    assert.ok(await layer.paint(input(1)));
    const first = staging;
    first.lost = true;
    assert.ok(await layer.paint(input(2)));
    assert.deepEqual(draws, [1, 2]);
    assert.equal(first.width, 0);
    assert.equal(layer.status().pixels, 100);
    assert.equal(await layer.paint(input(3)), false, 'loss during the draw');
    assert.equal(layer.status().presented, 2);
    assert.equal(layer.status().bytesReserved, 0);
    assert.equal(await layer.ready(), false);
    assert.ok(await layer.paint(input(4)));
    const old = staging;
    old.dispatchEvent(new Event('contextlost'));
    old.dispatchEvent(new Event('contextrestored'));
    assert.ok(await layer.paint(input(5)));
    assert.equal(old.width, 0);
    assert.equal(layer.status().pixels, 100);
    assert.deepEqual(draws, [1, 2, 4, 5]);
    assert.equal(created, 4);
    layer.trim();
    assert.equal(released, created);
  } finally {
    layer.dispose();
  }
  assert.equal(released, created);
});

test('a warm result for an old size cannot change the visible frame', options, async () => {
  const { layer: r, workers, draws, canvas, idle, assets } = fixture();
  const prepared = r.prepare(input(9));
  idle();
  workers[0].reply(1);
  assert(await prepared);
  canvas.width = 11;
  const done = r.paint(input(9));
  assert.equal(assets[0].closed, 1);
  assert.equal(workers[0].closed, true);
  assert.equal(r.status().hasPrediction, false);
  r.dispose();
  assert.equal(await done, false);
  assert.deepEqual(draws, []);
});

test('idle intent and late create cannot retain work after disposal', options, async () => {
  const scheduled = fixture(),
    promise = scheduled.layer.prepare(input(6));
  scheduled.layer.dispose();
  scheduled.idle();
  assert.equal(await promise, false);
  assert.equal(scheduled.workers.length, 0);
  let resolve,
    closed = 0;
  const { layer, draws } = fixture({
    noWorker: true,
    makeLocal: () =>
      new Promise(r => {
        resolve = r;
      })
  });
  const pending = layer.paint(input(1));
  await Promise.resolve();
  layer.dispose();
  resolve({
    draw() {
      assert.fail('disposed');
    },
    dispose() {
      closed++;
    }
  });
  assert.equal(await pending, false);
  await Promise.resolve();
  assert.equal(closed, 1);
  assert.deepEqual(draws, []);
});

test('dirty rectangles round out, merge, preserve disjoint patches, and repair invalid bounds', options, async () => {
  const a = { x: -0.2, y: 0.1, w: 2.2, h: 2.7 },
    b = { x: 1, y: 2, w: 2, h: 1 },
    c = { x: 7, y: 7, w: 1, h: 1 };
  const { layer: r } = fixture({
    noWorker: true,
    makeLocal: () => ({
      draw(g, record) {
        return record;
      }
    })
  });
  const counts = [];
  for (const change of [null, [a, b, c], null, [], { ...a, y: 10 }, { ...full, w: 8 }, Array(25).fill(c)]) {
    assert(await r.paint(change));
    counts.push(r.status().pixels);
  }
  assert.deepEqual(counts, [100, 10, 0, 100, 100, 100, 100]);
  r.dispose();
});

test('a stalled local decoder pins no backing store after timeout', options, async () => {
  const { layer, surfaces } = fixture({
    noWorker: true,
    deadlineMs: 10,
    makeLocal: () => new Promise(() => {})
  });
  const before = surfaces();
  assert.equal(await layer.paint(input(1)), false);
  assert.equal(layer.status().bytesReserved, 0);
  assert.equal(layer.status().reason, 'Local asset timeout');
  assert.equal(surfaces(), before);
  layer.dispose();
});

test('reject asynchronous painting without publishing an unfinished surface', options, async () => {
  const { layer, draws } = fixture({
    noWorker: true,
    makeLocal: () => ({
      async draw() {
        return full;
      }
    })
  });
  assert.equal(await layer.paint(input(1)), false);
  assert.match(layer.status().reason, /synchronous/);
  assert.deepEqual(draws, []);
  layer.dispose();
});

test('a partial frame with a malformed final tile is rejected before any copy', options, async () => {
  const { layer, workers, part, draws, assets } = fixture();
  const ok = layer.paint(input(1));
  workers[0].reply(1);
  assert(await ok);
  const second = layer.paint(input(2));
  const a = part(21),
    b = part(22);
  b.x = 2;
  workers[0].reply(2, [a, b]);
  assert(await second);
  assert.equal(layer.status().mode, 'local');
  assert.deepEqual(draws, [1, 2]);
  assert.deepEqual(
    assets.map(a => a.closed),
    [1, 1, 1]
  );
  layer.dispose();
});

test('strict consumer and optional module graph stay independent of the default player', async () => {
  const { spawnSync } = await import('node:child_process');
  const { entryMap } = await import('../../tools/entry-map.mjs');
  const map = entryMap(),
    entry = '@egret/engine/web/background';
  assert.deepEqual(map.includes[entry], []);
  assert.equal(map.partOf[entry], undefined);
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/background.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
