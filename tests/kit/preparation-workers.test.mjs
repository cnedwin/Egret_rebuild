// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { createPreparationQueue, createPreparationWorkers } from '@egret/engine/preparation';
import { atelierRevision } from '../../examples/open-world/atelier/identity.mjs';

function port() {
  const listeners = new Map();
  return {
    listeners,
    sent: [],
    stops: 0,
    addEventListener(type, listener) {
      assert.ok(!listeners.has(type));
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
    postMessage(message, transfer) {
      this.sent.push({ message, transfer });
    },
    reply(data) {
      listeners.get('message')({ data });
    },
    terminate() {
      this.stops++;
    }
  };
}

function manual(t, options) {
  const workers = [];
  const pool = createPreparationWorkers({
    createWorker() {
      const worker = port();
      workers.push(worker);
      return worker;
    },
    ...options
  });
  t.after(() => pool.close());
  return { pool, workers };
}

test('preparation workers are lazy, bounded and take waiting work by priority, then arrival', async t => {
  const { pool, workers } = manual(t, { concurrency: 2, maxQueued: 3 });
  assert.equal(workers.length, 0);
  const first = pool.run('one'),
    second = pool.run('two');
  const low = pool.run('later', { priority: -1 });
  const a = pool.run('a', { priority: 7 }),
    b = pool.run('b', { priority: 7 });
  assert.deepEqual([pool.active, pool.queued, workers.length], [2, 3, 2]);
  await assert.rejects(pool.run('full', { priority: 10 }), { code: 'PREPARATION_WORKER_FULL' });
  const [left, right] = workers;
  right.reply(2);
  left.reply(1);
  left.reply(4);
  right.reply(3);
  left.reply(5);
  assert.deepEqual(await Promise.all([first, second, a, b, low]), [1, 2, 3, 4, 5]);
  assert.deepEqual(
    workers.map(w => w.sent.map(s => s.message)),
    [
      ['one', 'b', 'later'],
      ['two', 'a']
    ]
  );
  assert.deepEqual([pool.active, pool.queued], [0, 0]);
  pool.close();
  pool.close();
  assert.deepEqual(
    workers.map(w => [w.stops, w.listeners.size]),
    [
      [1, 0],
      [1, 0]
    ]
  );
});

test('a queued cancellation never sends, an active one retires its worker even if a reply is on its way', async t => {
  const { pool, workers } = manual(t, { maxQueued: 1 });
  const a = new AbortController(),
    b = new AbortController();
  const old = pool.run('old', { signal: a.signal });
  const stale = workers[0].listeners.get('message');
  const buffer = new ArrayBuffer(4);
  const skip = pool.run(buffer, { signal: b.signal, transfer: [buffer] });
  const reason = new Error('left the region');
  b.abort(reason);
  await assert.rejects(skip, error => error === reason);
  await assert.rejects(pool.run('already gone', { signal: b.signal }), error => error === reason);
  assert.deepEqual([pool.active, pool.queued, buffer.byteLength], [1, 0, 4]);
  const transfer = [buffer];
  const next = pool.run(buffer, { transfer });
  transfer.length = 0;
  a.abort(reason);
  await assert.rejects(old, error => error === reason);
  assert.deepEqual([workers[0].stops, workers[0].listeners.size, workers[0].sent.length], [1, 0, 1]);
  assert.equal(workers[1].sent[0].transfer[0], buffer);
  stale({ data: 'obsolete' });
  workers[1].reply('current');
  assert.equal(await next, 'current');
});

test('timeouts start at dispatch, cancel on settlement and cannot interrupt the following request', async t => {
  const timers = [];
  const { pool, workers } = manual(t, {
    timeoutMs: 40,
    schedule(fire, delay) {
      assert.equal(delay, 40);
      const timer = { fire, clears: 0 };
      timers.push(timer);
      return () => timer.clears++;
    }
  });
  const first = pool.run(1),
    second = pool.run(2),
    third = pool.run(3);
  assert.equal(timers.length, 1);
  timers[0].fire();
  await assert.rejects(first, { code: 'PREPARATION_WORKER_TIMEOUT' });
  assert.equal(workers[0].stops, 1);
  workers[1].reply(2);
  timers[1].fire();
  workers[1].reply(3);
  assert.deepEqual(await Promise.all([second, third]), [2, 3]);
  assert.deepEqual(
    timers.map(timer => timer.clears),
    [1, 1, 1]
  );
  assert.equal(workers.length, 2);
});

test('closing rejects every request and releases listeners, even if a worker refuses termination', async t => {
  const { pool, workers } = manual(t, { concurrency: 2 });
  const { signal } = new AbortController();
  const all = [0, 1, 2, 3].map(n => pool.run(n, { signal }));
  workers[0].terminate = () => {
    throw new Error('host already stopped');
  };
  pool.close();
  assert.deepEqual([pool.closed, pool.active, pool.queued], [true, 0, 0]);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
  assert.equal(workers[1].stops, 1);
  for (const pending of [...all, pool.run('closed')])
    await assert.rejects(pending, { code: 'PREPARATION_WORKER_CLOSED' });
});

test('factory, port, send and worker failures reject just their request and do not reuse a broken worker', async t => {
  const crash = new Error('script failed');
  const incompatible = {
    stops: 0,
    terminate() {
      this.stops++;
    }
  };
  const unsent = port(),
    live = port(),
    fresh = port(),
    last = port();
  unsent.postMessage = () => {
    throw crash;
  };
  const starts = [null, incompatible, unsent, live, fresh, last];
  const { pool } = manual(t, {
    createWorker() {
      const worker = starts.shift();
      if (worker === null) throw crash;
      return worker;
    }
  });
  for (const input of ['factory', 'port', 'send'])
    await assert.rejects(pool.run(input), { code: 'PREPARATION_WORKER_FAILED' });
  assert.deepEqual([incompatible.stops, unsent.stops], [1, 1]);
  const error = pool.run('error'),
    decode = pool.run('decode'),
    normal = pool.run('normal');
  live.listeners.get('error')({ error: crash });
  fresh.listeners.get('messageerror')({});
  last.reply({ failure: 'application refusal' });
  await assert.rejects(error, { code: 'PREPARATION_WORKER_FAILED', cause: crash });
  await assert.rejects(decode, { code: 'PREPARATION_WORKER_FAILED' });
  assert.deepEqual(await normal, { failure: 'application refusal' });
  assert.deepEqual([live.stops, fresh.stops, last.stops], [1, 1, 0]);
  last.listeners.get('error')({ message: 'idle crash' });
  assert.equal(last.stops, 1);
});

test('a one-shot worker is never reused and a zero queue refuses to wait', async t => {
  const { pool, workers } = manual(t, { reuse: false, maxQueued: 0 });
  for (let n = 0; n < 2; n++) {
    const answer = pool.run(n);
    await assert.rejects(pool.run('extra'), { code: 'PREPARATION_WORKER_FULL' });
    workers[n].reply(n);
    assert.equal(await answer, n);
    assert.equal(workers[n].stops, 1);
  }
});

test('bad limits and invalid requests start no worker', async t => {
  for (const option of [
    { createWorker: null },
    { concurrency: 0 },
    { concurrency: 1.5 },
    { maxQueued: -1 },
    { maxQueued: Infinity },
    { timeoutMs: 50 },
    { timeoutMs: -1 },
    { reuse: 1 }
  ])
    assert.throws(() => createPreparationWorkers({ createWorker: port, ...option }), {
      code: 'PREPARATION_WORKER_INVALID'
    });
  const { pool, workers } = manual(t);
  await assert.rejects(pool.run(null, { priority: NaN }), { code: 'PREPARATION_WORKER_INVALID' });
  await assert.rejects(pool.run(null, { transfer: {} }), { code: 'PREPARATION_WORKER_INVALID' });
  assert.equal(workers.length, 0);
});

test('reentrant cancellation during creation or scheduling releases the port without sending', async t => {
  const worker = port();
  const controller = new AbortController();
  const { pool } = manual(t, {
    createWorker() {
      controller.abort(new Error('withdrawn'));
      return worker;
    }
  });
  await assert.rejects(pool.run(1, { signal: controller.signal }), /withdrawn/);
  assert.deepEqual([worker.stops, worker.sent.length, pool.active], [1, 0, 0]);
  let cleared = false;
  const instant = manual(t, {
    timeoutMs: 1,
    schedule(callback) {
      callback();
      return () => {
        cleared = true;
      };
    }
  });
  await assert.rejects(instant.pool.run(2), { code: 'PREPARATION_WORKER_TIMEOUT' });
  assert.equal(cleared, true);
  assert.deepEqual([instant.workers[0].stops, instant.workers[0].sent.length], [1, 0]);
});

test('a cancellation inside listener registration cannot leave a listener or submit a stale job', async t => {
  const worker = port();
  const controller = new AbortController();
  const add = worker.addEventListener;
  worker.addEventListener = (type, listener) => {
    if (type === 'message') controller.abort(new Error('removed during registration'));
    add.call(worker, type, listener);
  };
  const { pool } = manual(t, { createWorker: () => worker });
  await assert.rejects(pool.run(1, { signal: controller.signal }), /removed during registration/);
  assert.deepEqual([worker.stops, worker.listeners.size, worker.sent.length], [1, 0, 0]);

  let abort;
  const signal = {
    reason: new Error('withdrawn during check'),
    addEventListener(type, callback) {
      abort = callback;
    },
    removeEventListener() {
      abort = undefined;
    },
    get aborted() {
      abort?.();
      return false;
    }
  };
  await assert.rejects(pool.run(2, { signal }), /withdrawn during check/);
  assert.deepEqual([pool.active, pool.queued], [0, 0]);
});

test('invalidation in the preparation queue aborts its worker and a later request can complete', async t => {
  const { pool, workers } = manual(t);
  const queue = createPreparationQueue({ now: () => 0, maxBytes: 8 });
  t.after(() => queue.dispose());
  const task = { key: 'portrait', bytes: 4, run: signal => pool.run('build', { signal }) };
  const first = queue.request(task);
  queue.advance();
  assert.equal(pool.active, 1);
  queue.invalidate(task.key);
  assert.equal(await first.ready, false);
  assert.deepEqual([pool.active, workers[0].stops], [0, 1]);
  const second = queue.request(task);
  queue.advance();
  workers[1].reply(true);
  assert.equal(await second.ready, true);
  second.release();
});

test('a real atelier thread accepts unchanged requests, transfers buffers and exits on cancellation and close', {
  timeout: 30000
}, async t => {
  const threads = [];
  const { pool } = manual(t, {
    createWorker() {
      const thread = new Worker(
        `import { workerData, parentPort } from 'node:worker_threads';
           globalThis.self = { postMessage: (data, transfer) => parentPort.postMessage(data, transfer) };
           await import(workerData);
           parentPort.on('message', data => self.onmessage({ data }));`,
        {
          eval: true,
          execArgv: ['--input-type=module'],
          workerData: new URL('../../examples/open-world/atelier/worker.mjs', import.meta.url).href
        }
      );
      const target = new EventTarget();
      thread.on('message', data => target.dispatchEvent(new MessageEvent('message', { data })));
      for (const type of ['error', 'messageerror'])
        thread.on(type, error => target.dispatchEvent(Object.assign(new Event(type), { error })));
      threads.push(thread);
      return Object.assign(target, {
        postMessage: (data, transfer) => thread.postMessage(data, transfer),
        terminate() {
          thread.stopped = thread.terminate();
        }
      });
    }
  });
  t.after(async () => {
    pool.close();
    for (const thread of threads) await (thread.stopped ?? thread.terminate());
  });
  const request = { recipe: { id: 3 }, quality: 'play', prepareBody: true, atelierRevision };
  const controller = new AbortController();
  const old = pool.run(request, { signal: controller.signal });
  controller.abort(new Error('superseded'));
  await assert.rejects(old, /superseded/);
  const bytes = new Uint8Array([1, 2, 3]);
  const wrong = pool.run({ ...request, atelierRevision: 'old' });
  const ready = pool.run({ ...request, bytes }, { transfer: [bytes.buffer] });
  assert.equal(bytes.byteLength, 3);
  assert.match((await wrong).failure, /revision/);
  assert.equal(bytes.byteLength, 0);
  const { job, atelierRevision: revision } = await ready;
  assert.equal(revision, atelierRevision);
  assert.equal(job.recipe.id, 3);
  assert.ok(job.body);
  pool.close();
  assert.equal(threads.length, 2);
  for (const thread of threads) {
    assert.ok(thread.stopped);
    await thread.stopped;
    assert.equal(thread.threadId, -1);
  }
});
