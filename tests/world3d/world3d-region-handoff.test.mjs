// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRegionHandoff3D } from '@egret/engine/webgl2/world3d';
import { createRegionHandoff3D as gpuHandoff } from '@egret/engine/webgpu/world3d';

const origin = { x: 0, z: 0 };
const region = (id, x = 0) => ({ id, x, z: 0 });
const flush = () => new Promise(resolve => setImmediate(resolve));
const invalid = { code: 'WORLD3D_INPUT_INVALID' };
const all = { maxStarts: 64, maxCommits: 64, budgetMs: Infinity };

function fixture(options = {}) {
  const starts = [],
    attached = [],
    discarded = [],
    detached = [],
    errors = [];
  const stream = createRegionHandoff3D({
    now: () => 0,
    prepare(id) {
      starts.push(id);
      return id;
    },
    attach(id, data, previous) {
      attached.push([id, data, previous]);
      return data;
    },
    detach: (id, handle) => detached.push([id, handle]),
    discard: (id, data) => discarded.push([id, data]),
    onError: (id, cause, phase) => errors.push([id, cause.message, phase]),
    ...options
  });
  return { stream, starts, attached, discarded, detached, errors };
}

test('both backends share region selection, ordered publication and bounded waiting data', async () => {
  assert.equal(createRegionHandoff3D, gpuHandoff);
  const jobs = new Map();
  const { stream, attached, discarded, detached } = fixture({
    maxPending: 2,
    maxRegions: 3,
    radius: 10,
    prepare(id) {
      const job = Promise.withResolvers();
      jobs.set(id, job);
      return job.promise;
    }
  });
  const regions = [region('outside', 20), region('far', 5), region('near', -2), region('a:b')];
  stream.focus(regions, origin);
  assert.deepEqual(stream.pump(all), { starts: 2, commits: 0 });
  assert.deepEqual([...jobs.keys()], ['a:b', 'near']);
  jobs.get('near').resolve(2);
  jobs.get('a:b').resolve(1);
  await flush();
  stream.focus(regions, origin);
  assert.deepEqual(stream.stats(), { wanted: 3, active: 0, queued: 1, pending: 0, ready: 2, failed: 0 });
  assert.deepEqual(stream.pump({ maxCommits: 0 }), { starts: 0, commits: 0 });
  assert.deepEqual(stream.pump(), { starts: 1, commits: 1 });
  assert.deepEqual(attached, [['a:b', 1, undefined]]);
  assert.equal(stream.get('a:b'), 1);
  assert.equal(stream.get('near'), undefined);
  stream.focus([], origin);
  assert.deepEqual(detached, [['a:b', 1]]);
  assert.deepEqual(discarded, [['near', 2]]);
  jobs.get('far').resolve(3);
  await flush();
  assert.deepEqual(discarded, [
    ['near', 2],
    ['far', 3]
  ]);
  stream.dispose();
});

test('invalidating and leaving cancel unresponsive jobs and discard late data exactly once', async () => {
  const jobs = [];
  const { stream, discarded, attached, errors } = fixture({
    maxPending: 1,
    prepare(id, signal) {
      const job = Promise.withResolvers();
      jobs.push({ ...job, signal });
      return job.promise;
    }
  });
  const focus = () => stream.focus([region('tile')], origin);
  focus();
  stream.pump();
  assert.equal(stream.invalidate('missing'), false);
  assert.equal(stream.invalidate('tile'), true);
  assert.equal(jobs[0].signal.aborted, true);
  await flush();
  stream.pump();
  stream.focus([], origin);
  focus();
  assert.equal(jobs[1].signal.aborted, true);
  await flush();
  stream.pump();
  jobs[2].resolve('current');
  jobs[1].reject(new Error('cancelled'));
  jobs[0].resolve('late');
  await flush();
  stream.pump();
  assert.deepEqual(attached, [['tile', 'current', undefined]]);
  stream.invalidate('tile');
  stream.pump();
  stream.dispose();
  stream.dispose();
  assert.equal(jobs[3].signal.aborted, true);
  jobs[3].resolve('closed');
  await flush();
  assert.deepEqual(discarded, [
    ['tile', 'late'],
    ['tile', 'closed']
  ]);
  assert.deepEqual(errors, []);
  assert.equal(stream.stats().wanted, 0);
  assert.throws(() => stream.pump(), { code: 'WORLD3D_DISPOSED' });
});

test('a failed refresh keeps the old handle until a successful replacement and allows in-place reuse', async () => {
  let revision = 0;
  const seen = [];
  const { stream, detached, discarded, errors } = fixture({
    prepare() {
      if (++revision === 2) throw Error('prepare');
      return revision;
    },
    attach(id, data, previous) {
      seen.push(previous);
      if (data === 3) throw Error('attach');
      if (data === 4) return previous;
      return { data };
    }
  });
  stream.focus([region('r')], origin);
  async function publish() {
    stream.pump();
    await flush();
    return stream.pump().commits;
  }
  await publish();
  const first = stream.get('r');
  for (const attempt of [0, 1, 1]) {
    stream.invalidate('r');
    assert.equal(stream.get('r'), first);
    assert.equal(await publish(), attempt);
    assert.equal(stream.get('r'), first);
    assert.equal(stream.stats().failed, revision < 4 ? 1 : 0);
    assert.deepEqual(detached, []);
  }
  stream.invalidate('r');
  await publish();
  assert.deepEqual(stream.get('r'), { data: 5 });
  assert.deepEqual(seen, [undefined, first, first, first]);
  assert.deepEqual(detached, [['r', first]]);
  assert.deepEqual(discarded, [['r', 3]]);
  assert.deepEqual(errors, [
    ['r', 'prepare', 'prepare'],
    ['r', 'attach', 'attach']
  ]);
  stream.dispose();
  assert.deepEqual(detached, [
    ['r', first],
    ['r', { data: 5 }]
  ]);
});

test('timeouts work at pump and on a late reply between frames, without blocking retries', async () => {
  let clock = 0;
  const jobs = [];
  const { stream, discarded, errors } = fixture({
    now: () => clock,
    timeoutMs: 4,
    maxPending: 1,
    prepare(id, signal) {
      const job = Promise.withResolvers();
      jobs.push({ ...job, signal });
      return job.promise;
    }
  });
  stream.focus([region('x')], origin);
  stream.pump();
  clock = 4;
  stream.pump();
  await flush();
  assert.equal(jobs[0].signal.aborted, true);
  assert.equal(stream.stats().failed, 1);
  stream.invalidate('x');
  stream.pump();
  clock = 9;
  jobs[1].resolve(2);
  await flush();
  assert.equal(stream.stats().failed, 1);
  assert.deepEqual(
    errors.map(e => e[2]),
    ['timeout', 'timeout']
  );
  stream.invalidate('x');
  stream.pump();
  jobs[2].resolve(3);
  jobs[0].resolve(1);
  await flush();
  stream.pump();
  assert.deepEqual(discarded, [
    ['x', 2],
    ['x', 1]
  ]);
  assert.equal(stream.get('x'), 3);
  stream.dispose();
});

test('the same soft deadline covers both attachment attempts and new work', async () => {
  let clock = 0;
  const { stream } = fixture({
    maxPending: 2,
    now: () => clock,
    prepare(id) {
      clock += 3;
      return id;
    },
    attach(id) {
      clock += 2;
      return id;
    }
  });
  stream.focus([region('x'), region('y', 1), region('z', 2)], origin);
  assert.deepEqual(stream.pump({ budgetMs: 0 }), { starts: 0, commits: 0 });
  assert.deepEqual(stream.pump({ budgetMs: 2 }), { starts: 1, commits: 0 });
  await flush();
  assert.deepEqual(stream.pump({ maxCommits: 0, maxStarts: 1 }), { starts: 1, commits: 0 });
  await flush();
  assert.deepEqual(stream.pump({ maxCommits: 2, budgetMs: 2 }), { starts: 0, commits: 1 });
  assert.deepEqual(stream.pump({ maxStarts: 0 }), { starts: 0, commits: 1 });
  assert.equal(stream.stats().active, 2);
  stream.dispose();
});

test('callbacks can invalidate, leave and dispose without duplicating ownership', async () => {
  let revision = 0;
  const { stream, discarded, detached } = fixture({
    prepare(id) {
      if (++revision === 1) stream.invalidate(id);
      return revision;
    },
    attach(id, data, previous) {
      if (data === 2) stream.invalidate(id);
      if (data === 4) {
        stream.dispose();
        return previous;
      }
      return data;
    }
  });
  stream.focus([region('x')], origin);
  for (let i = 0; i < 4; i++) {
    stream.pump();
    await flush();
  }
  assert.equal(stream.get('x'), 3);
  stream.invalidate('x');
  stream.pump();
  await flush();
  stream.pump();
  assert.deepEqual(discarded, [['x', 1]]);
  assert.deepEqual(detached, [
    ['x', 2],
    ['x', 3]
  ]);
  assert.equal(stream.stats().active, 0);
});

test('bad limits and invalid focus changes leave the last good selection intact', async () => {
  for (const args of [{ timeoutMs: 0 }, { maxPending: 0 }, { maxPending: 65 }, { prepare: false }, { attach: null }])
    assert.throws(() => fixture(args), invalid);
  const { stream, detached } = fixture();
  stream.focus([region('x')], origin);
  stream.pump();
  await flush();
  stream.pump();
  assert.throws(() => stream.focus([region('x'), region('x')], origin), invalid);
  assert.throws(() => stream.focus([region('bad', NaN)], origin), invalid);
  assert.throws(() => stream.focus([], { x: Infinity, z: 0 }), invalid);
  for (const limits of [{ budgetMs: NaN }, { maxStarts: 0.2 }, { maxCommits: -1 }])
    assert.throws(() => stream.pump(limits), invalid);
  assert.equal(stream.get('x'), 'x');
  assert.equal(stream.stats().active, 1);
  assert.deepEqual(detached, []);
  stream.dispose();
});

test('attachment is synchronous even if a callback accidentally returns a promise', async () => {
  assert.throws(() => fixture({ attach: async () => ({}) }), invalid);
  let version = 0;
  const delayed = Promise.withResolvers();
  const { stream, errors, detached, discarded } = fixture({
    prepare: () => ++version,
    attach(id, data) {
      if (data === 2) return delayed.promise;
      if (data === 3) return Promise.reject(Error('late rejection'));
      return data;
    }
  });
  stream.focus([region('x')], origin);
  for (let i = 1; i <= 3; i++) {
    if (i > 1) stream.invalidate('x');
    stream.pump();
    await flush();
    stream.pump();
    assert.equal(stream.get('x'), 1);
  }
  assert.deepEqual(
    errors.map(e => e[2]),
    ['attach', 'attach']
  );
  stream.dispose();
  delayed.resolve(2);
  await flush();
  assert.deepEqual(detached, [
    ['x', 1],
    ['x', 2]
  ]);
  assert.deepEqual(discarded, [['x', 3]]);
});

test('repeated refreshes and exits release each payload once despite faults and out-of-order replies', async () => {
  const pending = [],
    created = [],
    discarded = [],
    detached = [],
    accepted = [];
  let time = 0,
    version = 0,
    seed = 71,
    failures = 0;
  const next = n => (seed = Math.imul(seed, 48271) >>> 0) % n;
  const { stream } = fixture({
    now: () => time,
    timeoutMs: 10,
    maxPending: 3,
    prepare() {
      const value = ++version;
      created.push(value);
      if (value % 3 === 0) return value;
      return new Promise(resolve => pending.push(() => resolve(value)));
    },
    attach(id, value) {
      if (value % 7 === 0) throw Error('attachment failed');
      accepted.push(value);
      return value;
    },
    detach(id, value) {
      detached.push(value);
      if (value % 5 === 0) throw Error('cleanup failed');
    },
    discard(id, value) {
      discarded.push(value);
    },
    onError() {
      failures++;
      throw Error('diagnostics failed');
    }
  });
  let x = 0;
  for (let step = 0; step < 1000; step++) {
    x += next(3) - 1;
    const regions = [-2, -1, 0, 1, 2].map(i => region(String(x + i), x + i));
    stream.focus(regions, { x, z: 0 });
    if (next(3) === 0) stream.invalidate(String(x));
    if (pending.length) pending.splice(next(pending.length), 1)[0]();
    await flush();
    stream.pump({ maxStarts: next(4), maxCommits: next(3) });
    const state = stream.stats();
    assert.ok(state.pending + state.ready <= 3 && state.active <= state.wanted);
    time += next(5);
  }
  stream.dispose();
  for (const resolve of pending) resolve();
  await flush();
  const sorted = list => list.sort((a, b) => a - b);
  assert.ok(failures > 0 && accepted.length > 0 && discarded.length > 0);
  assert.deepEqual(sorted(detached), sorted(accepted));
  assert.deepEqual(sorted([...discarded, ...accepted]), created);
});

test('a synchronous preparation failure retains its slot through the current pump', async () => {
  const { stream } = fixture({
    maxPending: 2,
    prepare(id) {
      if (id === 'bad') throw Error('failed');
      return id;
    }
  });
  stream.focus([region('waiting'), region('bad', 1), region('next', 2)], origin);
  stream.pump({ maxStarts: 1 });
  await flush();
  assert.deepEqual(stream.pump({ maxCommits: 0 }), { starts: 1, commits: 0 });
  assert.deepEqual(stream.stats(), { wanted: 3, active: 0, queued: 1, pending: 1, ready: 1, failed: 0 });
  assert.equal(stream.pump({ maxCommits: 0 }).starts, 0);
  await flush();
  assert.equal(stream.stats().failed, 1);
  assert.equal(stream.pump({ maxCommits: 0 }).starts, 1);
  await flush();
  assert.equal(stream.pump(all).commits, 2);
  stream.dispose();
});

test('synchronous refocus from abort never lends a retired job to the next request for the same ID', async () => {
  for (const order of ['old first', 'new first', 'old rejected', 'new times out']) {
    const regions = [region('a')];
    const jobs = [];
    let time = 0;
    const { stream, attached, discarded, detached, errors } = fixture({
      maxPending: 1,
      radius: 1,
      timeoutMs: 5,
      now: () => time,
      prepare(id, signal) {
        if (!jobs.length) signal.addEventListener('abort', () => stream.focus(regions, origin));
        const job = Promise.withResolvers();
        jobs.push({ ...job, signal });
        return job.promise;
      }
    });
    stream.focus(regions, origin);
    stream.pump();
    // The outgoing focus still lists 'a' as a candidate but no longer selects it.
    stream.focus(regions, { x: 150, z: 0 });
    await flush();
    assert.equal(jobs[0].signal.aborted, true);
    assert.equal(stream.pump().starts, 1);
    const [old, current] = jobs;
    if (order === 'new first') {
      current.resolve('new');
      await flush();
      old.resolve('old');
    } else {
      if (order === 'old rejected') old.reject(Error('cancelled'));
      else old.resolve('old');
      await flush();
      if (order === 'new times out') {
        time = 5;
        stream.pump();
        await flush();
        assert.equal(current.signal.aborted, true);
        assert.deepEqual(
          errors.map(e => e[2]),
          ['timeout']
        );
        assert.equal(stream.invalidate('a'), true);
        assert.equal(stream.pump().starts, 1);
        current.resolve('expired');
        jobs[2].resolve('new');
      } else current.resolve('new');
    }
    await flush();
    assert.equal(stream.pump().commits, 1);
    assert.equal(stream.get('a'), 'new');
    assert.deepEqual(attached, [['a', 'new', undefined]]);
    const expected = order === 'old rejected' ? [] : [['a', 'old']];
    if (order === 'new times out') expected.push(['a', 'expired']);
    else assert.deepEqual(errors, []);
    assert.deepEqual(discarded, expected);
    assert.equal(stream.stats().pending, 0);
    stream.dispose();
    assert.deepEqual(detached, [['a', 'new']]);
  }
});

test('an excluded candidate is already absent to diagnostics and invalidation during cancellation', async () => {
  let seen, renewed;
  const { stream } = fixture({
    radius: 1,
    prepare(id, signal) {
      signal.addEventListener('abort', () => {
        seen = stream.stats();
        renewed = stream.invalidate(id);
      });
      return new Promise(() => {});
    }
  });
  const regions = [region('a')];
  stream.focus(regions, origin);
  stream.pump();
  stream.focus(regions, { x: 150, z: 0 });
  await flush();
  assert.deepEqual(seen, { wanted: 0, active: 0, queued: 0, pending: 0, ready: 0, failed: 0 });
  assert.equal(renewed, false);
  stream.dispose();
});
