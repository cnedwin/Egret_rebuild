// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFrameStallMonitor } from '@egret/engine/preparation';

test('a tick closes the previous interval, even the first one, and thresholds are strict', () => {
  let time = 100;
  const m = createFrameStallMonitor({ now: () => time, warnMs: 10, blockMs: 20, capacity: 2 });
  m.frame('loading');
  assert.equal(m.report().frames, 0);
  time += 50;
  m.frame('quiet');
  const first = m.report();
  assert.equal(first.recent[0].label, 'loading');
  assert.equal(first.recent[0].frame, 1);
  assert.equal(first.recent[0].unattributedMs, 50);
  m.measure('omitted with the quiet frame', () => {
    time += 10;
  });
  m.frame('draw');
  time += 20;
  m.frame('ready');
  time += 21;
  m.frame();
  const report = m.report();
  assert.deepEqual(
    [report.frames, report.peakFrame, report.peakMs, report.warnings, report.blocks, report.warnMs, report.blockMs],
    [4, 1, 50, 3, 2, 10, 20]
  );
  assert.deepEqual(
    report.recent.map(r => [r.frame, r.label, r.intervalMs, r.stages.length]),
    [
      [3, 'draw', 20, 0],
      [4, 'ready', 21, 0]
    ]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  assert.equal(first.recent[0].label, 'loading');
  m.reset();
  assert.equal(m.report().frames, 0);
  assert.equal(m.report().peakMs, 0);
  assert.deepEqual(m.report().recent, []);
  time = 0;
  m.frame();
  assert.equal(m.report().frames, 0);
});

test('only exclusive synchronous work counts, including nested failures and repeated labels', () => {
  let time = 0;
  const m = createFrameStallMonitor({ now: () => time });
  const failure = new Error('stop');
  m.frame();
  time += 7;
  const result = m.measure('build', () => {
    time += 8;
    assert.throws(
      () =>
        m.measure('__proto__', () => {
          time += 9;
          m.measure('build', () => {
            time += 10;
          });
          throw failure;
        }),
      e => e === failure
    );
    time += 11;
    return 42;
  });
  assert.equal(result, 42);
  time += 12;
  m.frame();
  const report = m.report();
  assert.equal(report.warnMs, 1000 / 30);
  assert.equal(report.blockMs, 50);
  const sample = report.recent[0];
  assert.equal(sample.intervalMs, 57);
  assert.equal(sample.unattributedMs, 19);
  assert.deepEqual(sample.stages, [
    { label: 'build', ms: 29, calls: 2, errors: 0 },
    { label: '__proto__', ms: 9, calls: 1, errors: 1 }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  m.reset();
  assert.equal(sample.stages[0].ms, 29);
});

test('stage names and past records stay bounded, without losing totals or sharing mutable state', () => {
  let time = 0;
  const m = createFrameStallMonitor({ now: () => time, capacity: 1 });
  m.frame('constructor');
  for (let i = 0; i < 100; i++)
    m.measure(String(i), () => {
      time += 1;
    });
  m.measure('0', () => {
    time += 2;
  });
  m.frame();
  const first = m.report().recent[0];
  assert.equal(first.stages.length, 33);
  assert.deepEqual(first.stages[0], { label: '0', ms: 3, calls: 2, errors: 0 });
  assert.deepEqual(first.stages[32], { label: null, ms: 68, calls: 68, errors: 0 });
  assert.equal(first.unattributedMs, 0);
  for (let i = 0; i < 300; i++) {
    m.measure('constructor', () => {
      time += 102;
    });
    m.frame();
  }
  const last = m.report();
  assert.equal(last.peakFrame, 1);
  assert.equal(last.blocks, 301);
  assert.equal(last.recent.length, 1);
  assert.equal(last.recent[0].frame, 301);
  assert.deepEqual(last.recent[0].stages, [{ label: 'constructor', ms: 102, calls: 1, errors: 0 }]);
  assert.equal(first.stages[0].ms, 3);
});

test('a clock cannot reenter and a measured stage cannot change frame or reset the run', () => {
  let time = 10;
  const busy = { code: 'FRAME_STALL_BUSY' };
  const m = createFrameStallMonitor({
    now() {
      assert.throws(() => m.reset(), busy);
      assert.throws(() => m.frame(), busy);
      assert.throws(() => m.measure('read', () => 0), busy);
      return time;
    }
  });
  assert.throws(() => m.measure('early', () => 0), { code: 'FRAME_STALL_NOT_STARTED' });
  m.frame('A');
  m.measure('work', () => {
    assert.throws(() => m.frame('B'), busy);
    assert.throws(() => m.reset(), busy);
    assert.equal(m.report().frames, 0);
    time += 40;
  });
  time -= 1;
  assert.throws(() => m.frame(), { code: 'FRAME_STALL_CLOCK_INVALID' });
  time += 1;
  m.frame();
  const report = m.report();
  assert.equal(report.recent[0].label, 'A');
  assert.equal(report.recent[0].intervalMs, 40);
  assert.equal(report.recent[0].stages[0].ms, 40);
  assert.equal(report.blocks, 0);
});

test('clock failure cannot mask a game exception or leave a stage open', () => {
  let time = 10;
  const m = createFrameStallMonitor({ now: () => time });
  const failure = new Error('game');
  m.frame();
  assert.throws(
    () =>
      m.measure('game', () => {
        time = Number.NaN;
        throw failure;
      }),
    e => e === failure
  );
  time = 70;
  m.frame();
  const sample = m.report().recent[0];
  assert.equal(sample.unattributedMs, 60);
  assert.equal(sample.stages[0].errors, 1);
  m.reset();
});

test('invalid limits, labels and clocks fail before advancing', () => {
  for (const options of [
    { now: false },
    { warnMs: 0 },
    { blockMs: Infinity },
    { warnMs: 20, blockMs: 19 },
    { capacity: 0 },
    { capacity: 1.5 },
    { capacity: 1025 }
  ]) {
    assert.throws(() => createFrameStallMonitor({ now: () => 0, ...options }), { code: 'FRAME_STALL_INVALID' });
  }
  const m = createFrameStallMonitor({ now: () => Infinity });
  assert.throws(() => m.frame('x'.repeat(129)), { code: 'FRAME_STALL_INVALID' });
  assert.throws(() => m.frame({}), { code: 'FRAME_STALL_INVALID' });
  assert.throws(() => m.frame(), { code: 'FRAME_STALL_CLOCK_INVALID' });
  assert.equal(m.report().frames, 0);
});
