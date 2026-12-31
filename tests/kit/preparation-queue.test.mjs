// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreparationQueue } from '@egret/engine/preparation';

const tick = () => new Promise(resolve => setImmediate(resolve));
const make = opts => createPreparationQueue({ now: () => 0, maxBytes: 16, ...opts });
const job = (key, run = () => true, bytes = 4, dispose) => ({ key, bytes, run, dispose });

test('a loading group shares work with a second panel, including pending uploads', async () => {
  let starts = 0,
    releases = 0;
  const q = make(),
    text = job(
      'first screen',
      () => (++starts === 1 ? 'more' : true),
      8,
      () => releases++
    );
  const p = q.warmup([text, job('hud', async () => true)]),
    borrowed = q.request(text);
  assert.equal(p.complete, false);
  assert.equal(q.advance(17), 0);
  assert.equal(q.advance(17, true), 2);
  await tick();
  assert.equal(p.complete, false);
  assert.equal(q.advance(0, true), 1);
  assert.equal(await p.ready, true);
  assert.ok(p.complete);
  p.release();
  assert.equal(p.complete, false);
  assert.equal(borrowed.state, 'ready');
  assert.equal(await borrowed.ready, true);
  assert.equal(starts, 2);
  borrowed.release();
  borrowed.release();
  assert.equal(q.request(text).state, 'ready');
  q.invalidate('first screen');
  assert.equal(releases, 1);
  q.dispose();
  q.dispose();
  assert.equal(q.status().bytes, 0);
});

test('a failed upload releases group pins and settles other waiters without a frame loop', async () => {
  const q = make({ maxActive: 2 }),
    late = Promise.withResolvers();
  const shared = q.request(job('shared', () => late.promise));
  const g = q.warmup([job('upload', () => false), job('shared'), job('left')]);
  q.advance();
  assert.equal(await g.ready, false);
  assert.equal(q.status().pinned, 1);
  assert.equal(g.complete, false);
  assert.equal(q.status().failed, 1);
  assert.equal(shared.state, 'pending');
  late.resolve(true);
  assert.equal(await shared.ready, true);
  q.dispose();
  assert.equal(shared.state, 'cancelled');
  const tiny = make({ maxBytes: 3 });
  assert.equal(await tiny.warmup([job('big')]).ready, false);
  assert.equal(tiny.status().entries, 0);
});

test('the main frame, uploads and synchronous slice overruns have separate limits', () => {
  let t = 0;
  const q = make({ now: () => t, uploadBytesPerFrame: 7, frameMs: 10, reserveMs: 2, budgetMs: 2, loadingMs: 4 });
  const work = key => ({
    ...job(key, () => {
      t += 1;
      return true;
    }),
    uploadBytes: 4
  });
  q.request(work('a'));
  q.request(work('b'));
  assert.equal(q.advance(8), 0);
  assert.equal(q.advance(), 1);
  assert.equal(q.advance(), 1);
  assert.equal(q.request({ ...work('too big'), uploadBytes: 8 }).state, 'failed');
  q.request(
    job('cost', () => {
      t += 3;
      return true;
    }),
    2
  );
  q.request(job('next'));
  assert.equal(q.advance(), 1);
  assert.equal(q.status().overruns, 1);
  assert.equal(q.advance(), 1);
  assert.equal(q.status().bytes, 16);
  q.dispose();
});

test('withdraw a prediction during transfer without accepting a stale reply or freeing its reservation early', async () => {
  const late = Promise.withResolvers(),
    events = [];
  const q = make({ maxBytes: 8 });
  const a = job(
    'a',
    signal => {
      signal.addEventListener('abort', () => events.push('abort'));
      return late.promise;
    },
    4,
    () => events.push('release')
  );
  assert.equal(q.forecast([{ task: a, etaMs: 20, leadMs: 40 }]), 1);
  q.advance();
  q.forecast([]);
  assert.deepEqual(events, ['abort']);
  assert.equal(q.status().active, 1);
  assert.equal(q.status().bytes, 4);
  const fresh = q.request(job('a'));
  assert.equal(q.status().bytes, 8);
  q.advance();
  assert.equal(await fresh.ready, true);
  late.resolve(true);
  await tick();
  assert.equal(q.status().bytes, 4);
  assert.equal(fresh.state, 'ready');
  assert.deepEqual(events, ['abort', 'release']);
  q.dispose();
});

test('forecast considers proximity and confidence, shares pins, and never displaces a live actor', async () => {
  const log = [],
    q = make({ maxBytes: 8, maxSteps: 1 });
  const task = key =>
    job(key, () => {
      log.push(key);
      return true;
    });
  const hint = (key, etaMs, likelihood = 1) => ({ task: task(key), etaMs, leadMs: 120, likelihood });
  assert.equal(
    q.forecast([hint('far', 121), hint('low', 10, 0.1), hint('soon', 20), hint('here', 0), hint('soon', 90)]),
    2
  );
  assert.equal(q.advance(), 1);
  assert.deepEqual(log, ['here']);
  const t = q.request(task('soon'));
  assert.equal(q.forecast([]), 0);
  q.advance();
  assert.equal(await t.ready, true);
  assert.deepEqual(log, ['here', 'soon']);
  const next = q.request(task('arrived'));
  assert.equal(t.state, 'ready');
  assert.equal(q.status().evicted, 1);
  assert.equal(q.predict(task('other')), false);
  q.advance();
  assert.equal(await next.ready, true);
  q.dispose();
});

test('explicit demand precedes expired predictions and can reclaim a worker slot on cancellation', async () => {
  const q = make({ maxSteps: 1, maxBytes: 128, keepFrames: 1, maxActive: 1 });
  const late = Promise.withResolvers();
  q.predict(
    job('active', s => {
      s.addEventListener('abort', () => late.reject(Error('stopped')));
      return late.promise;
    })
  );
  for (let i = 0; i < 16; i++) q.predict(job(String(i)));
  q.advance();
  const first = q.request(job('first'));
  q.advance();
  await tick();
  q.advance();
  assert.equal(await first.ready, true);
  assert.equal(q.status().failed, 0);
  q.advance();
  assert.equal(q.status().evicted, 1);
  q.dispose();
});

test('rejection, last-owner cancellation, invalidation and reentrant closing cannot leak or double-release', async () => {
  const q = make();
  let count = 0;
  const t = q.request(
    job(
      'x',
      () => Promise.reject(Error('test')),
      3,
      () => {
        count++;
        throw Error('release');
      }
    )
  );
  q.advance();
  assert.equal(await t.ready, false);
  assert.match(t.error.message, /test/);
  assert.equal(q.status().lastReleaseError.message, 'release');
  const cancelled = q.request(
    job(
      'y',
      () => assert.fail(),
      4,
      () => count++
    )
  );
  cancelled.release();
  assert.equal(await cancelled.ready, false);
  const z = q.request(
    job(
      'z',
      () => {
        q.dispose();
        return true;
      },
      4,
      () => count++
    )
  );
  q.advance();
  assert.equal(await z.ready, false);
  assert.equal(q.status().entries, 0);
  assert.equal(count, 3);
  const another = make();
  assert.throws(
    () =>
      another.request({
        ...job('trap'),
        get bytes() {
          another.dispose();
          return 1;
        }
      }),
    { code: 'PREPARATION_CLOSED' }
  );
  assert.equal(another.status().bytes, 0);
});

test('bad clocks and invalid budgets fail explicitly, idle frames do no work', () => {
  for (const options of [
    { maxEntries: 0 },
    { maxActive: 0 },
    { budgetMs: 0 },
    { frameMs: 16, reserveMs: 17 },
    { maxBytes: -1 },
    { keepFrames: NaN }
  ])
    assert.throws(() => make(options));
  const q = make({ now: () => NaN });
  assert.equal(q.advance(), 0);
  q.request(job('foo'));
  assert.throws(() => q.advance(), { code: 'PREPARATION_INVALID' });
  assert.throws(() => q.request(job('foo', undefined, 8)));
  assert.throws(() => q.forecast([{ task: job('fog'), etaMs: -2, leadMs: 0 }]));
  assert.throws(() => q.warmup([job('new'), job('bad', undefined, -1)]));
  assert.equal(q.status().entries, 1);
  q.dispose();
});
test('an invalidated ready member releases a loading group without another frame', async () => {
  const q = make();
  let aborted = 0;
  const batch = q.warmup([
    job('first'),
    job(
      'second',
      s =>
        new Promise(resolve =>
          s.addEventListener('abort', () => {
            aborted++;
            resolve(true);
          })
        )
    )
  ]);
  q.advance();
  assert.equal(batch.tickets[0].state, 'ready');
  q.invalidate('first');
  assert.equal(aborted, 1);
  assert.equal(await batch.ready, false);
  await tick();
  assert.equal(q.status().pinned, 0);
  assert.equal(q.status().entries, 0);
  const tiny = make({ maxBytes: 4 });
  const refused = tiny.warmup([job('a', () => assert.fail('already refused')), job('b')]);
  assert.equal(tiny.advance(), 0);
  assert.equal(await refused.ready, false);
});

test('a callback cannot corrupt the ledger and a withdrawn priority no longer wins', async () => {
  const q = make({ maxSteps: 1 });
  const t = job('a', function () {
    this.bytes = 40;
    return true;
  });
  const low = q.request(t, 1),
    high = q.request(t, 9),
    other = q.request(job('b'), 4);
  high.release();
  q.advance();
  assert.equal(other.state, 'ready');
  q.advance();
  assert.equal(await low.ready, false);
  assert.ok(low.error instanceof TypeError);
  q.dispose();
  assert.equal(q.status().bytes, 0);
});

test('a slow speculative transfer yields its slot to a demand on the next frame', async () => {
  const q = make({ maxActive: 1 });
  q.predict(job('speculation', s => new Promise(resolve => s.addEventListener('abort', () => resolve(false)))));
  q.advance();
  const ticket = q.request(job('demand'));
  q.advance();
  await tick();
  q.advance();
  assert.equal(await ticket.ready, true);
  q.dispose();
});

test('releasing a request restores the latest prediction without promoting the request', () => {
  const q = make({ maxSteps: 1 }),
    order = [];
  const task = key =>
    job(key, () => {
      order.push(key);
      return true;
    });
  const a = task('a'),
    b = task('b');
  q.predict(a, 100);
  q.predict(b, 5);
  const first = q.request(a, 0);
  q.request(task('needed'), 1);
  q.advance();
  assert.deepEqual(order, ['needed']);
  first.release();
  q.advance();
  assert.deepEqual(order, ['needed', 'a']);
  q.dispose();
});

test('forecasts replace their own scores while tickets retain their separate priorities', () => {
  for (const [hint, direct, expected] of [
    [0.9, 0.1, 'a'],
    [0.3, 0.1, 'b'],
    [0, 0.8, 'a'],
    [0, 0.1, 'b']
  ]) {
    const q = make({ maxSteps: 1 }),
      order = [];
    const a = job('a', () => {
      order.push('a');
      return true;
    });
    q.predict(a, 1);
    q.predict(
      job('b', () => {
        order.push('b');
        return true;
      }),
      0.5
    );
    const forecast = likelihood => q.forecast([{ task: a, etaMs: 0, leadMs: 1, likelihood }]);
    forecast(1);
    const t = q.request(a, 7);
    q.predict(a, direct);
    forecast(hint);
    t.release();
    q.advance();
    assert.deepEqual(order, [expected]);
    q.dispose();
  }
});

test('unsettled preemption stays charged even when the reader ignores abort', async () => {
  const q = make({ maxActive: 1 }),
    late = Promise.withResolvers();
  let signal;
  q.predict(
    job('pending', s => {
      signal = s;
      return late.promise;
    })
  );
  q.advance();
  const needed = q.request(job('needed'));
  q.advance();
  await tick();
  q.advance();
  assert.ok(signal.aborted);
  assert.equal(needed.state, 'pending');
  assert.equal(q.status().active, 1);
  assert.equal(q.status().bytes, 8);
  late.resolve(true);
  await tick();
  q.advance();
  assert.equal(await needed.ready, true);
  assert.equal(q.status().bytes, 4);
  q.dispose();
});
