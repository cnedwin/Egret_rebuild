// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFrameTrace3D } from '@egret/engine/webgl2/world3d';
import { loadingTrace } from '../../examples/world3d/loading-trace.mjs';

test('loading diagnostics stay off by default and keep CPU, GPU and presentation independent', () => {
  let count = 0,
    disconnects = 0;
  const pending = [];
  class Observer {
    static supportedEntryTypes = ['resource', 'measure', 'long-animation-frame'];
    constructor() {
      count++;
    }
    observe(options) {
      assert.ok(options.buffered);
    }
    takeRecords() {
      return pending.splice(0);
    }
    disconnect() {
      disconnects++;
    }
  }
  assert.equal(loadingTrace({ Observer }), undefined);
  assert.equal(count, 0);
  const trace = loadingTrace({ enabled: true, createFrameTrace3D, capacity: 8, Observer });
  trace.span('retry', 80, 100, { attempt: 2, status: 503 });
  pending.push(
    {
      entryType: 'resource',
      name: 'https://example.org/game.pack?private=1',
      startTime: 1,
      duration: 89,
      responseStatus: 0
    },
    { entryType: 'measure', name: 'scene', startTime: 90, duration: 22 },
    { entryType: 'long-animation-frame', startTime: 100, duration: 69, presentationTime: 184 }
  );
  const tick = (id, start, outcome, metrics) =>
    trace.onFrameTiming(
      {
        id,
        callbackStartMs: start,
        callbackEndMs: start + 5,
        deltaSeconds: 0.016,
        updateMs: 2,
        renderMs: 3,
        outcome
      },
      metrics
    );
  tick(1, 100, 'refused');
  let gpuTime = { status: 'pending' };
  tick(2, 160, 'rendered', {
    cpuSubmissionMs: 1,
    triangles: 1,
    drawCalls: 1,
    passes: [
      {
        get gpuTime() {
          return gpuTime;
        }
      }
    ]
  });
  tick(3, 177, 'rendered');
  trace.onOverlayTiming({ id: 1, outcome: 'backpressure', pendingFrames: 1 });
  trace.onOverlayTiming({ id: 2, outcome: 'submitted', pendingFrames: 0 });
  trace.onOverlayTiming({ id: 3, outcome: 'retained' });
  const a = trace.report();
  assert.deepEqual(
    a.overlay.map(s => s.pendingFrames),
    [1, 0, undefined]
  );
  assert.equal(Object.hasOwn(a.overlay[2], 'pendingFrames'), false);
  assert.equal(a.firstSubmit, 165);
  assert.equal(a.frames[0].frameMs, 60);
  assert.equal(a.frames[0].renderMs, 3);
  assert.equal(a.frames[0].cpuSubmissionMs, 1);
  assert.equal(a.frames[0].gpuStatus, 'pending');
  assert.equal(a.frames[1].gpuStatus, 'not-measured');
  assert.equal(a.frames[0].gpuMs, null);
  assert.equal(a.slowFrames, 1);
  assert.deepEqual(a.timeline[0], { name: 'request/game.pack', start: 1, end: 90, status: 0 });
  assert.deepEqual(
    a.timeline.map(x => x.start),
    [1, 80, 90, 100, 184]
  );
  assert.equal(a.timeline[1].attempt, 2);
  assert.ok(!a.observed.includes('longtask'));
  gpuTime = { status: 'ready', milliseconds: 4 };
  assert.equal(trace.report().frames[0].gpuMs, 4);
  assert.equal(a.frames[0].gpuMs, null);
  for (let i = 0; i < 300; i++)
    pending.push({
      entryType: 'resource',
      name: 'https://example.org/chunk-' + i,
      startTime: i,
      duration: 1
    });
  trace.dispose();
  trace.dispose();
  assert.equal(disconnects, 1);
  tick(4, 194, 'rendered');
  trace.span('late', 200);
  assert.equal(trace.report().droppedRequests, 293);
  assert.equal(trace.report().timeline.length, 12);
  assert.equal(trace.report().timeline[0].name, 'retry');
  assert.equal(trace.report().timeline.at(-1).name, 'request/chunk-299');
  assert.equal(trace.report().frames.length, 2);
});

test('the first update remains visible without manufacturing a callback interval', () => {
  const trace = loadingTrace({ enabled: true, createFrameTrace3D, capacity: 3, Observer: null });
  for (const [id, start, updateMs, renderMs] of [
    [1, 0, 80, 5],
    [2, 90, 1, 1],
    [3, 107, 1, 1]
  ]) {
    trace.onFrameTiming({
      id,
      callbackStartMs: start,
      callbackEndMs: start + updateMs + renderMs,
      updateMs,
      renderMs,
      outcome: 'rendered'
    });
  }
  const report = trace.report();
  assert.deepEqual(report.firstCallback, { id: 1, start: 0, end: 85, updateMs: 80, renderMs: 5, outcome: 'rendered' });
  assert.deepEqual(
    report.frames.map(r => [r.id, r.frameMs, r.updateMs]),
    [
      [2, 90, 1],
      [3, 17, 1]
    ]
  );
  report.firstCallback.start = 9;
  assert.equal(trace.report().firstCallback.start, 0);
  trace.dispose();
});

test('a long capture keeps only the newest events and correctly paired samples', () => {
  const trace = loadingTrace({ enabled: true, createFrameTrace3D, capacity: 3, Observer: null });
  assert.throws(() => trace.span('negative', 2, 1), RangeError);
  for (let i = 0; i < 50000; ++i) {
    trace.span('input', i, i, { frame: i });
    if (i % 2 === 0)
      trace.onOverlayTiming({
        id: i / 2,
        callbackStartMs: i,
        callbackEndMs: i + 0.2,
        renderMs: 0.1,
        outcome: 'submitted'
      });
    trace.onFrameTiming({
      id: i,
      callbackStartMs: i,
      callbackEndMs: i + 0.5,
      updateMs: 0.2,
      renderMs: 0.3,
      outcome: 'rendered'
    });
  }
  trace.dispose();
  const report = trace.report();
  assert.equal(report.droppedEvents, 49997);
  assert.equal(report.dropped, 49996);
  assert.equal(report.droppedOverlay, 24997);
  assert.deepEqual(
    report.overlay.map(x => x.start),
    [49994, 49996, 49998]
  );
  assert.deepEqual(
    report.timeline.map(x => x.frame),
    [49997, 49998, 49999]
  );
  assert.deepEqual(
    report.frames.map(x => x.id),
    [49997, 49998, 49999]
  );
  assert.equal(report.p95Ms, 1);
});

test('a trace accounts for the timing of every pass, including compute', () => {
  const trace = createFrameTrace3D();
  const color = { kind: 'color', gpuTime: { status: 'ready', milliseconds: 2 } };
  const compute = { kind: 'compute', gpuTime: { status: 'ready', milliseconds: 3 } };
  trace.record(
    { frameMs: 6 },
    { drawCalls: 1, triangles: 1, cpuSubmissionMs: 1, passes: [color], allPasses: [compute, color] }
  );
  assert.equal(trace.report().frames[0].gpuMs, 5);
});
