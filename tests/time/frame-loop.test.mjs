// SPDX-License-Identifier: Apache-2.0
// The frame loop of a page, driven here by a display the test owns: steps, clock, skipped frames, stops and failures.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';
import { createBrowserFrameLoop } from '@egret/engine/web/loop';
import { host } from '../helpers/engine.mjs';
import { random } from '../helpers/seeded-random.mjs';

const coded = code => error => error?.code === code;
/** A display whose frames the test presents one by one, at the milliseconds it names. */
function display() {
  let next,
    handles = 0;
  const cancelled = [];
  return {
    requestFrame(callback) {
      next = callback;
      return ++handles;
    },
    cancelFrame(handle) {
      cancelled.push(handle);
      next = undefined;
    },
    present(milliseconds) {
      const callback = next;
      next = undefined;
      assert.ok(callback, 'a frame was asked for');
      callback(milliseconds);
    },
    get waiting() {
      return next !== undefined;
    },
    cancelled
  };
}
/** An Engine stand-in that records what it is asked. */
function recorder(maxDeltaSeconds = 0.5) {
  const calls = [];
  return {
    calls,
    clock: { maxDeltaSeconds },
    advanceTime(seconds) {
      calls.push('time ' + seconds.toFixed(3));
    },
    renderSharedFrame(frame) {
      calls.push('draw ' + frame.width);
    }
  };
}
const FRAME = Object.freeze({ width: 320, height: 180 });

test('FL10 a clean frame skips submission without skipping time, and backpressure keeps a requested frame pending', () => {
  const screen = display(),
    engine = recorder();
  let dirty = false,
    pendingFrames = 0,
    updates = 0;
  const draw = engine.renderSharedFrame;
  engine.renderSharedFrame = frame => {
    draw(frame);
    dirty = false;
  };
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    host: { getStatus: () => ({ pendingFrames }) },
    update() {
      if (++updates === 2) dirty = true;
    },
    shouldRender: () => dirty,
    ...screen
  });
  loop.start();
  screen.present(0);
  assert.deepEqual(engine.calls, ['time 0.000']);
  pendingFrames = 2;
  screen.present(16);
  assert.equal(loop.snapshot().skipped, 1);
  pendingFrames = 0;
  screen.present(32);
  screen.present(48);
  assert.deepEqual(engine.calls, ['time 0.000', 'time 0.016', 'time 0.032', 'draw 320', 'time 0.048']);
  assert.equal(loop.snapshot().frames, 1);
  assert.equal(updates, 4);
  loop.dispose();
});

test('FL01 each frame advances the clock, steps the game and draws, in that order', () => {
  const screen = display(),
    engine = recorder(),
    steps = [];
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    update: delta => {
      engine.calls.push('step');
      steps.push(delta);
    },
    ...screen
  });
  assert.ok(Object.isFrozen(loop));
  assert.deepEqual([loop.state, screen.waiting], ['idle', false]);
  loop.start();
  loop.start();
  assert.deepEqual([loop.state, screen.waiting], ['running', true]);
  screen.present(1000);
  screen.present(1016);
  screen.present(1048);
  assert.deepEqual(engine.calls, [
    'time 0.000',
    'step',
    'draw 320',
    'time 0.016',
    'step',
    'draw 320',
    'time 0.048',
    'step',
    'draw 320'
  ]);
  assert.deepEqual(
    steps.map(s => +s.toFixed(3)),
    [0, 0.016, 0.032]
  );
  assert.deepEqual(loop.snapshot(), {
    state: 'running',
    steps: 3,
    frames: 3,
    skipped: 0,
    seconds: 0.048,
    failure: undefined
  });
});

test('FL02 a long gap is one step of the longest length, and time stopped is not played back', () => {
  const screen = display(),
    engine = recorder(0.05),
    steps = [];
  // The Engine's clock takes less than the step asked for, so the clock's limit is the longest step.
  const loop = createBrowserFrameLoop({
    engine,
    frame: () => FRAME,
    update: delta => steps.push(+delta.toFixed(3)),
    maxStepSeconds: 0.1,
    ...screen
  });
  loop.start();
  screen.present(0);
  screen.present(16);
  // The tab was hidden for a minute.
  screen.present(60016);
  assert.deepEqual(steps, [0, 0.016, 0.05]);
  loop.stop();
  assert.deepEqual([loop.state, screen.waiting, screen.cancelled.length], ['idle', false, 1]);
  loop.stop();
  loop.start();
  screen.present(120000);
  screen.present(120010);
  assert.deepEqual(steps, [0, 0.016, 0.05, 0, 0.01]);
  assert.equal(+loop.snapshot().seconds.toFixed(3), 0.076);
  // A display whose time goes back gives a step of zero, never a negative one.
  screen.present(119000);
  assert.equal(steps.at(-1), 0);
});

test('FL03 while the Host holds its frames a frame is skipped, the game still steps, and nothing fails', () => {
  const screen = display(),
    engine = recorder();
  let pending = 0,
    steps = 0;
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    host: { getStatus: () => ({ pendingFrames: pending }) },
    update: () => {
      steps++;
    },
    ...screen
  });
  loop.start();
  screen.present(0);
  pending = 2;
  screen.present(16);
  screen.present(32);
  pending = 1;
  screen.present(48);
  assert.deepEqual([steps, loop.snapshot().frames, loop.snapshot().skipped, loop.state], [4, 2, 2, 'running']);
  // A Host made to take more frames is drawn to until it holds that many.
  const other = display(),
    three = createBrowserFrameLoop({
      engine: recorder(),
      frame: FRAME,
      host: { getStatus: () => ({ pendingFrames: 2 }) },
      maxPendingFrames: 3,
      ...other
    });
  three.start();
  other.present(0);
  assert.equal(three.snapshot().frames, 1);
  // Without a Host, a frame the Engine reports as refused for backpressure is counted as skipped.
  const bare = display(),
    refusing = {
      clock: { maxDeltaSeconds: 1 },
      advanceTime() {},
      renderSharedFrame() {
        throw new egret.EgretError('FRAME_RENDER_FAILED', { cause: new egret.EgretError('WEBGL2_BACKPRESSURE') });
      }
    };
  const tolerant = createBrowserFrameLoop({ engine: refusing, frame: FRAME, ...bare });
  tolerant.start();
  bare.present(0);
  bare.present(16);
  assert.deepEqual([tolerant.state, tolerant.snapshot().skipped, tolerant.snapshot().frames], ['running', 2, 0]);
});

test('FL04 a failure stops the loop and is told once; started again, the loop runs', () => {
  const screen = display(),
    engine = recorder(),
    told = [];
  let fail = true;
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    update: () => {
      if (fail) throw new Error('rule');
    },
    onError: error => told.push(error.message),
    ...screen
  });
  loop.start();
  screen.present(0);
  assert.deepEqual(
    [loop.state, screen.waiting, told, loop.snapshot().failure.message],
    ['failed', false, ['rule'], 'rule']
  );
  fail = false;
  loop.start();
  screen.present(100);
  assert.deepEqual([loop.state, loop.snapshot().failure, loop.snapshot().frames], ['running', undefined, 1]);
  // Without a listener the failure leaves the display's callback, where a page's console shows it.
  const quiet = display(),
    silent = createBrowserFrameLoop({
      engine: {
        clock: { maxDeltaSeconds: 1 },
        advanceTime() {},
        renderSharedFrame() {
          throw new egret.EgretError('FRAME_RENDER_FAILED', { cause: new Error('lost') });
        }
      },
      frame: FRAME,
      ...quiet
    });
  silent.start();
  assert.throws(() => quiet.present(0), coded('FRAME_RENDER_FAILED'));
  assert.deepEqual([silent.state, quiet.waiting], ['failed', false]);
});

// Break caught: a Host that had said it was free refused a frame for what it still held, or the device had no memory
// for one frame, and the game stood still for good.
test('FL04b a frame refused for want of room is skipped, with a Host too, and any other refusal stops the loop', () => {
  for (const host of [undefined, { getStatus: () => ({ pendingFrames: 0 }) }])
    for (const prefix of ['WEBGL2', 'WEBGPU']) {
      const screen = display(),
        refusals = ['_BACKPRESSURE', '_OUT_OF_MEMORY', '_BACKPRESSURE', undefined, '_RENDER_FAILED'],
        samples = [],
        told = [];
      const loop = createBrowserFrameLoop({
        engine: {
          clock: { maxDeltaSeconds: 1 },
          advanceTime() {},
          renderSharedFrame() {
            const code = refusals.shift();
            if (code !== undefined)
              throw new egret.EgretError('FRAME_RENDER_FAILED', { cause: new egret.EgretError(prefix + code) });
          }
        },
        frame: FRAME,
        ...(host === undefined ? {} : { host }),
        onError: error => told.push(error.cause.code),
        onFrameTiming: sample => samples.push(sample.outcome),
        ...screen
      });
      loop.start();
      for (let i = 0; i < 4; i++) {
        screen.present(16 * i);
        assert.equal(loop.state, 'running');
      }
      assert.deepEqual([loop.snapshot().skipped, loop.snapshot().frames], [3, 1]);
      assert.deepEqual(samples, ['backpressure', 'backpressure', 'backpressure', 'rendered']);
      screen.present(64);
      assert.deepEqual([loop.state, told], ['failed', [prefix + '_RENDER_FAILED']]);
    }
});

test('FL05 an update may stop or dispose the loop; a disposed loop takes nothing more; bad options are refused', () => {
  const screen = display(),
    engine = recorder();
  let loop;
  loop = createBrowserFrameLoop({ engine, frame: FRAME, update: () => loop.stop(), ...screen });
  loop.start();
  screen.present(0);
  assert.deepEqual([loop.state, screen.waiting, loop.snapshot().frames, loop.snapshot().steps], ['idle', false, 0, 1]);
  loop.start();
  loop.dispose();
  loop.dispose();
  assert.deepEqual([loop.state, screen.waiting], ['closed', false]);
  assert.throws(() => loop.start(), coded('FRAME_LOOP_CLOSED'));
  loop.stop();
  assert.equal(loop.snapshot().state, 'closed');
  const good = { engine: recorder(), frame: FRAME, ...display() };
  for (const bad of [
    null,
    7,
    { ...good, engine: undefined },
    { ...good, engine: {} },
    { ...good, frame: undefined },
    { ...good, host: {} },
    { ...good, maxPendingFrames: 0 },
    { ...good, maxPendingFrames: 1.5 },
    { ...good, update: 'step' },
    { ...good, onError: 1 },
    { ...good, maxStepSeconds: 0 },
    { ...good, maxStepSeconds: NaN },
    { ...good, engine: { ...recorder(), clock: {} } },
    { ...good, requestFrame: 1 },
    { ...good, cancelFrame: 'x' },
    { ...good, frameRate: 9.9 },
    { ...good, frameRate: null }
  ])
    assert.throws(() => createBrowserFrameLoop(bad), coded('FRAME_LOOP_OPTIONS_INVALID'));
});

test('FL06 with a real Engine the loop moves its clock and a tween, through a gap the clock alone would refuse', async () => {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    screen = display();
  try {
    const sprite = scope.use(new egret.Sprite());
    engine.stage.addChild(sprite);
    const ticks = [];
    engine.clock.onTick(scope, tick => {
      ticks.push(+tick.deltaSeconds.toFixed(3));
    });
    let drawn = 0;
    const loop = createBrowserFrameLoop({
      engine: {
        clock: engine.clock,
        advanceTime: seconds => engine.advanceTime(seconds),
        renderSharedFrame: frame => {
          drawn++;
          return engine.captureSharedFrame(frame);
        }
      },
      frame: FRAME,
      ...screen
    });
    loop.start();
    screen.present(5000);
    screen.present(5020);
    // A gap longer than the clock takes: given to the clock raw it is refused; the loop gives one longest step.
    screen.present(5020 + 1000 * (engine.clock.maxDeltaSeconds + 5));
    assert.equal(loop.state, 'running');
    assert.deepEqual(ticks, [0.02, +Math.min(0.1, engine.clock.maxDeltaSeconds).toFixed(3)]);
    assert.equal(
      +engine.clock.elapsedSeconds.toFixed(3),
      +(0.02 + Math.min(0.1, engine.clock.maxDeltaSeconds)).toFixed(3)
    );
    assert.equal(drawn, 3);
    loop.dispose();
  } finally {
    scope.dispose();
    await engine.dispose();
  }
});

test('FL07 a strict consumer compiles against the entry, and misuses are refused; the entry has its factory alone', async () => {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/loop.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(Object.keys(await import('@egret/engine/web/loop')), ['createBrowserFrameLoop']);
  for (const entry of ['@egret/engine', '@egret/engine/webgl2', '@egret/runtime'])
    assert.equal('createBrowserFrameLoop' in (await import(entry)), false, entry);
});

test('FL08 with catchUpSeconds a slow frame is played back as several steps before one draw', () => {
  const screen = display(),
    engine = recorder(0.05),
    steps = [];
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    update: delta => steps.push(+delta.toFixed(3)),
    maxStepSeconds: 0.04,
    catchUpSeconds: 0.25,
    ...screen
  });
  loop.start();
  screen.present(0);
  // A frame of 130 ms: four steps, the last one short, then one draw.
  screen.present(130);
  assert.deepEqual(steps, [0, 0.04, 0.04, 0.04, 0.01]);
  assert.deepEqual(engine.calls.slice(-2), ['time 0.130', 'draw 320']);
  assert.equal(engine.calls.filter(call => call.startsWith('draw')).length, 2);
  // A hidden minute is played back only up to catchUpSeconds.
  screen.present(60130);
  assert.equal(
    +steps
      .slice(5)
      .reduce((sum, step) => sum + step, 0)
      .toFixed(3),
    0.25
  );
  assert.ok(steps.slice(5).every(step => step <= 0.04));
  assert.equal(+loop.snapshot().seconds.toFixed(3), 0.38);
  // An ordinary frame is one step as before.
  screen.present(60146);
  assert.equal(steps.at(-1), 0.016);
  loop.dispose();
  for (const catchUpSeconds of [-1, NaN, Infinity, '1'])
    assert.throws(
      () => createBrowserFrameLoop({ engine, frame: FRAME, catchUpSeconds, ...display() }),
      coded('FRAME_LOOP_OPTIONS_INVALID')
    );
});

test('render preparation runs only for a wanted and provisionally admitted frame', () => {
  const screen = display(),
    engine = recorder();
  let pending = 2,
    wants = true;
  const loop = createBrowserFrameLoop({
    engine,
    frame: () => {
      engine.calls.push('frame');
      return FRAME;
    },
    host: { getStatus: () => ({ pendingFrames: pending }) },
    shouldRender: () => wants,
    update: () => engine.calls.push('update'),
    beforeRender: () => engine.calls.push('prepare'),
    ...screen
  });
  loop.start();
  screen.present(0);
  pending = 0;
  wants = false;
  screen.present(16);
  wants = true;
  screen.present(32);
  assert.deepEqual(engine.calls, [
    'time 0.000',
    'update',
    'time 0.016',
    'update',
    'time 0.032',
    'update',
    'prepare',
    'frame',
    'draw 320'
  ]);
  assert.equal(loop.snapshot().skipped, 1);
  loop.dispose();
});

test('explicit render retry skips only the failed submission, keeps simulation time, resets after success and stops at the bound', () => {
  const screen = display(),
    engine = recorder();
  const refusal = new egret.EgretError('FRAME_RENDER_FAILED', { cause: new egret.EgretError('WEBGL2_GEOMETRY_RANGE') });
  let fail = true,
    pending = 0,
    updates = 0;
  const accepted = [],
    fatal = [];
  const draw = engine.renderSharedFrame;
  engine.renderSharedFrame = function (frame) {
    if (fail) throw refusal;
    return draw.call(this, frame);
  };
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    host: { getStatus: () => ({ pendingFrames: pending }) },
    update: () => updates++,
    renderRetry: {
      maxConsecutive: 2,
      shouldRetry(error, attempt) {
        assert.equal(error, refusal);
        accepted.push(attempt);
        return true;
      }
    },
    onError: error => fatal.push(error),
    ...screen
  });
  loop.start();
  screen.present(0);
  pending = 2;
  screen.present(16);
  pending = 0;
  screen.present(32);
  fail = false;
  screen.present(48);
  fail = true;
  screen.present(64);
  screen.present(80);
  screen.present(96);
  assert.deepEqual(accepted, [1, 2, 1, 2]);
  assert.deepEqual(fatal, [refusal]);
  assert.equal(updates, 7);
  assert.equal(loop.snapshot().frames, 1);
  assert.equal(loop.snapshot().skipped, 1);
  assert.equal(loop.snapshot().recoveredRenderFailures, 4);
  assert.equal(loop.state, 'failed');
  assert.equal(screen.waiting, false);
  loop.dispose();
});

test('retry policy does not swallow update, frame-construction or preparation errors; decline and disposal stay terminal', () => {
  for (const stage of ['update', 'frame', 'prepare', 'render', 'dispose']) {
    const display_ = display(),
      engine = recorder(),
      fault = new Error(stage);
    let retries = 0,
      loop;
    const errors = [];
    loop = createBrowserFrameLoop({
      engine: {
        ...engine,
        renderSharedFrame: () => {
          throw fault;
        }
      },
      frame: () => {
        if (stage === 'frame') throw fault;
        return FRAME;
      },
      update: () => {
        if (stage === 'update') throw fault;
      },
      beforeRender: () => {
        if (stage === 'prepare') throw fault;
        if (stage === 'dispose') loop.dispose();
      },
      renderRetry: {
        maxConsecutive: 1,
        shouldRetry: () => {
          retries++;
          return false;
        }
      },
      onError: e => errors.push(e),
      ...display_
    });
    loop.start();
    display_.present(0);
    assert.equal(retries, stage === 'render' ? 1 : 0);
    assert.equal(loop.state, stage === 'dispose' ? 'closed' : 'failed');
    assert.deepEqual(errors, stage === 'dispose' ? [] : [fault]);
    assert.equal(display_.waiting, false);
    loop.dispose();
  }
});

test('render retry validates a small explicit limit and a callable decision', () => {
  for (const renderRetry of [
    null,
    { maxConsecutive: 0, shouldRetry: () => true },
    { maxConsecutive: 9, shouldRetry: () => true },
    { maxConsecutive: 1.2, shouldRetry: () => true },
    { maxConsecutive: 1, shouldRetry: true }
  ]) {
    assert.throws(
      () => createBrowserFrameLoop({ engine: recorder(), frame: FRAME, renderRetry, ...display() }),
      coded('FRAME_LOOP_OPTIONS_INVALID')
    );
  }
});

test('a presentation callback may restart or dispose without a second request or a resurrected loop', () => {
  const screen = display(),
    engine = recorder();
  let loop,
    restarted = false;
  loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    beforeRender() {
      if (!restarted) {
        restarted = true;
        loop.stop();
        loop.start();
      }
    },
    ...screen
  });
  loop.start();
  screen.present(0);
  assert.equal(loop.snapshot().frames, 0);
  assert.ok(screen.waiting);
  screen.present(16);
  assert.equal(loop.snapshot().frames, 1);
  loop.dispose();
  const next = display(),
    errors = [];
  const fault = new Error('render');
  loop = createBrowserFrameLoop({
    engine: {
      ...engine,
      renderSharedFrame() {
        throw fault;
      }
    },
    frame: FRAME,
    renderRetry: {
      maxConsecutive: 1,
      shouldRetry() {
        loop.dispose();
        return false;
      }
    },
    onError: e => errors.push(e),
    ...next
  });
  loop.start();
  next.present(0);
  assert.equal(loop.state, 'closed');
  assert.equal(next.waiting, false);
  assert.deepEqual(errors, []);
});
test('a throwing retry decision preserves both errors and stops the loop', () => {
  const screen = display(),
    engine = recorder(),
    fault = new Error('render'),
    decision = new Error('decision');
  const errors = [];
  const loop = createBrowserFrameLoop({
    engine: {
      ...engine,
      renderSharedFrame() {
        throw fault;
      }
    },
    frame: FRAME,
    renderRetry: {
      maxConsecutive: 1,
      shouldRetry() {
        throw decision;
      }
    },
    onError: e => errors.push(e),
    ...screen
  });
  loop.start();
  screen.present(0);
  assert.equal(loop.state, 'failed');
  assert.equal(screen.waiting, false);
  assert.equal(errors[0].code, 'FRAME_LOOP_RENDER_RETRY_FAILED');
  assert.deepEqual(errors[0].cause.errors, [fault, decision]);
});

test('throwing reentrant presentation callbacks cannot resurrect a disposed loop or leave a queued restart', () => {
  for (const stage of ['prepare', 'retry'])
    for (const operation of ['dispose', 'restart']) {
      const screen = display(),
        engine = recorder(),
        fault = new Error(stage),
        errors = [];
      let loop;
      const reentry = () => {
        if (operation === 'dispose') loop.dispose();
        else {
          loop.stop();
          loop.start();
        }
        throw fault;
      };
      loop = createBrowserFrameLoop({
        engine:
          stage === 'retry'
            ? {
                ...engine,
                renderSharedFrame() {
                  throw new Error('render');
                }
              }
            : engine,
        frame: FRAME,
        ...(stage === 'prepare'
          ? { beforeRender: reentry }
          : { renderRetry: { maxConsecutive: 1, shouldRetry: reentry } }),
        onError: error => errors.push(error),
        ...screen
      });
      loop.start();
      screen.present(0);
      assert.equal(loop.state, operation === 'dispose' ? 'closed' : 'failed', stage + ':' + operation);
      assert.equal(screen.waiting, false);
      assert.equal(errors.length, 1);
      if (stage === 'retry') {
        assert.equal(errors[0].code, 'FRAME_LOOP_RENDER_RETRY_FAILED');
        assert.equal(errors[0].cause.errors[1], fault);
      } else assert.equal(errors[0], fault);
      if (operation === 'dispose') assert.throws(() => loop.start(), coded('FRAME_LOOP_CLOSED'));
      loop.dispose();
    }
});

test('restart during clock, update, wanted-frame or Host admission does not run old presentation work', () => {
  for (const stage of ['clock', 'update', 'wanted', 'host']) {
    const screen = display(),
      engine = recorder();
    let loop,
      restarted = false,
      prepared = 0;
    const restart = where => {
      if (stage === where && !restarted) {
        restarted = true;
        loop.stop();
        loop.start();
      }
    };
    const advance = engine.advanceTime;
    engine.advanceTime = function (t) {
      advance.call(this, t);
      restart('clock');
    };
    loop = createBrowserFrameLoop({
      engine,
      frame: FRAME,
      update() {
        restart('update');
      },
      shouldRender() {
        restart('wanted');
        return true;
      },
      host: {
        getStatus() {
          restart('host');
          return { pendingFrames: 0 };
        }
      },
      beforeRender() {
        prepared++;
      },
      ...screen
    });
    loop.start();
    screen.present(0);
    assert.equal(prepared, 0, stage);
    assert.equal(loop.snapshot().frames, 0);
    assert.equal(screen.waiting, true);
    screen.present(16);
    assert.equal(prepared, 1);
    assert.equal(loop.snapshot().frames, 1);
    loop.dispose();
  }
});

test('FL11 opt-in timings distinguish retained frames, Host admission and render calls without changing steps', () => {
  const screen = display(),
    engine = recorder(),
    samples = [];
  let dirty = false,
    pending = 0,
    admissionChecks = 0;
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    ...screen,
    host: {
      getStatus() {
        admissionChecks++;
        return { pendingFrames: pending };
      }
    },
    shouldRender: () => dirty,
    onFrameTiming: sample => samples.push(sample)
  });
  loop.start();
  screen.present(1000);
  dirty = true;
  pending = 2;
  screen.present(1016);
  pending = 0;
  screen.present(1048);
  assert.deepEqual(
    samples.map(s => [s.id, s.rafTimestampMs, s.outcome, s.pendingFrames]),
    [
      [1, 1000, 'retained', undefined],
      [2, 1016, 'backpressure', 2],
      [3, 1048, 'rendered', 0]
    ]
  );
  for (const sample of samples) {
    assert.ok(Object.isFrozen(sample));
    assert.ok(sample.callbackEndMs >= sample.callbackStartMs);
    for (const k of ['updateMs', 'decisionMs', 'hostCheckMs', 'prepareMs', 'renderMs'])
      assert.ok(Number.isFinite(sample[k]) && sample[k] >= 0, k);
  }
  assert.equal(admissionChecks, 2);
  assert.equal(loop.snapshot().steps, 3);
  assert.equal(loop.snapshot().frames, 1);
  loop.dispose();
});

test('FL12 timing subscribers are observational and invalid options fail early', () => {
  const screen = display(),
    engine = recorder();
  assert.throws(() => createBrowserFrameLoop({ engine, frame: FRAME, onFrameTiming: true, ...screen }), {
    code: 'FRAME_LOOP_OPTIONS_INVALID'
  });
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    onFrameTiming() {
      throw Error('diagnostics');
    },
    ...screen
  });
  loop.start();
  screen.present(1000);
  screen.present(1016);
  assert.equal(loop.snapshot().frames, 2);
  assert.equal(loop.state, 'running');
  loop.dispose();
});

test('afterFrame runs once after each valid display turn, including retained, backpressure and explicit retry', () => {
  const screen = display(),
    engine = recorder(0.05),
    calls = [],
    samples = [];
  let mode = 'draw';
  engine.renderSharedFrame = () => {
    calls.push('draw');
    if (mode === 'retry') throw new Error('draw fault');
  };
  const loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    ...screen,
    maxStepSeconds: 0.05,
    catchUpSeconds: 0.15,
    update: () => calls.push('update'),
    shouldRender: () => mode !== 'retain',
    host: { getStatus: () => ({ pendingFrames: mode === 'busy' ? 2 : 0 }) },
    beforeRender: () => calls.push('prepare'),
    renderRetry: {
      maxConsecutive: 1,
      shouldRetry: () => {
        calls.push('retry');
        return true;
      }
    },
    afterFrame() {
      assert.equal(screen.waiting, false, 'the next frame is not requested before afterFrame');
      calls.push('after');
    },
    onFrameTiming: sample => samples.push(sample)
  });
  loop.start();
  for (const [at, next, expected] of [
    [0, 'draw', ['update', 'prepare', 'draw', 'after']],
    [150, 'retain', ['update', 'update', 'update', 'after']],
    [166, 'busy', ['update', 'after']],
    [182, 'retry', ['update', 'prepare', 'draw', 'retry', 'after']],
    [198, 'draw', ['update', 'prepare', 'draw', 'after']]
  ]) {
    mode = next;
    calls.length = 0;
    screen.present(at);
    assert.deepEqual(calls, expected, next);
    assert.equal(screen.waiting, true);
  }
  assert.deepEqual(
    samples.map(s => s.outcome),
    ['rendered', 'retained', 'backpressure', 'retry', 'rendered']
  );
  assert.ok(samples.every(s => Number.isFinite(s.afterFrameMs) && s.afterFrameMs >= 0));
  assert.equal(loop.snapshot().frames, 2);
  assert.equal(loop.snapshot().recoveredRenderFailures, 1);
  loop.dispose();
});

test('afterFrame never runs for interrupted or fatal frame paths, including render-time disposal or restart', () => {
  for (const where of ['clock', 'update', 'wanted', 'host', 'prepare', 'frame', 'render', 'retry']) {
    for (const operation of ['dispose', 'restart', 'throw']) {
      const screen = display(),
        engine = recorder(),
        fault = new Error('fault'),
        errors = [],
        samples = [];
      let loop,
        after = 0,
        fired = false;
      const interrupt = stage => {
        if (where !== stage || fired) return;
        fired = true;
        if (operation === 'dispose') loop.dispose();
        else if (operation === 'restart') {
          loop.stop();
          loop.start();
        } else throw fault;
      };
      engine.advanceTime = () => interrupt('clock');
      engine.renderSharedFrame = () => {
        interrupt('render');
        if (where === 'retry') throw new Error('retry me');
      };
      loop = createBrowserFrameLoop({
        engine,
        ...screen,
        frame: () => {
          interrupt('frame');
          return FRAME;
        },
        update: () => interrupt('update'),
        shouldRender: () => {
          interrupt('wanted');
          return true;
        },
        host: {
          getStatus() {
            interrupt('host');
            return { pendingFrames: 0 };
          }
        },
        beforeRender: () => interrupt('prepare'),
        renderRetry: {
          maxConsecutive: 1,
          shouldRetry: () => {
            interrupt('retry');
            return where === 'retry';
          }
        },
        afterFrame: () => {
          after++;
        },
        onError: e => errors.push(e),
        onFrameTiming: s => samples.push(s)
      });
      loop.start();
      screen.present(0);
      assert.equal(after, 0, where + ':' + operation);
      assert.equal(samples[0].afterFrameMs, 0);
      assert.equal(loop.state, operation === 'dispose' ? 'closed' : operation === 'restart' ? 'running' : 'failed');
      assert.equal(screen.waiting, operation === 'restart');
      assert.equal(errors.length, operation === 'throw' ? 1 : 0);
      loop.dispose();
    }
  }
});

test('afterFrame failures are normal loop failures and callback restart/disposal cannot leave duplicate requests', () => {
  for (const operation of ['stop', 'dispose', 'restart', 'throw', 'restart-throw', 'dispose-throw']) {
    const screen = display(),
      engine = recorder(),
      fault = new Error('afterFrame'),
      errors = [],
      samples = [];
    let loop,
      called = 0;
    loop = createBrowserFrameLoop({
      engine,
      frame: FRAME,
      ...screen,
      afterFrame() {
        called++;
        if (operation.startsWith('restart')) {
          loop.stop();
          loop.start();
        }
        if (operation.startsWith('dispose')) loop.dispose();
        if (operation === 'stop') loop.stop();
        if (operation.includes('throw')) throw fault;
      },
      onError: e => errors.push(e),
      onFrameTiming: s => samples.push(s)
    });
    loop.start();
    screen.present(0);
    assert.equal(called, 1);
    assert.equal(
      loop.state,
      operation.startsWith('dispose')
        ? 'closed'
        : operation.includes('throw')
          ? 'failed'
          : operation === 'restart'
            ? 'running'
            : 'idle'
    );
    assert.equal(screen.waiting, operation === 'restart');
    assert.equal(loop.snapshot().frames, 1, 'the preceding completed draw still counts');
    assert.deepEqual(errors, operation.includes('throw') ? [fault] : []);
    assert.equal(samples[0].outcome, operation.includes('throw') ? 'failed' : 'rendered');
    assert.ok(samples[0].afterFrameMs >= 0);
    loop.dispose();
  }
});

test('afterFrame also follows a direct backpressure refusal; invalid options and default timing stay strict', () => {
  const screen = display(),
    engine = recorder(),
    calls = [],
    samples = [];
  for (const afterFrame of [false, 1, null, {}])
    assert.throws(
      () => createBrowserFrameLoop({ engine, frame: FRAME, ...screen, afterFrame }),
      coded('FRAME_LOOP_OPTIONS_INVALID')
    );
  engine.renderSharedFrame = () => {
    throw new egret.EgretError('FRAME_RENDER_FAILED', { cause: new egret.EgretError('WEBGL2_BACKPRESSURE') });
  };
  let loop = createBrowserFrameLoop({
    engine,
    frame: FRAME,
    ...screen,
    afterFrame: () => calls.push('after'),
    onFrameTiming: s => samples.push(s)
  });
  loop.start();
  screen.present(0);
  assert.deepEqual(calls, ['after']);
  assert.equal(samples[0].outcome, 'backpressure');
  assert.ok(samples[0].afterFrameMs >= 0);
  loop.dispose();
  loop = createBrowserFrameLoop({ engine: recorder(), frame: FRAME, ...screen, onFrameTiming: s => samples.push(s) });
  loop.start();
  screen.present(16);
  assert.equal(Object.hasOwn(samples.at(-1), 'afterFrameMs'), false);
  loop.dispose();
});

/**
 * The callbacks of a display in milliseconds, for so many seconds: each up to `jitter` early or late, and as whole
 * milliseconds where a browser gives no more.
 */
function* callbacks(hz, seconds, { jitter = 0, whole = false, seed = 1 } = {}) {
  const dice = random(seed);
  for (let i = 0; i < hz * seconds; i++) {
    const at = 1000 + (i * 1000) / hz + jitter * (dice.below(2001) / 1000 - 1);
    yield whole ? Math.round(at) : at;
  }
}
/** What a loop with a limit makes of these callbacks: which were frames, when, and the seconds they gave the game. */
function paced(frameRate, times, options = {}) {
  const screen = display(),
    taken = [],
    at = [];
  let index = 0,
    now = 0,
    played = 0;
  const loop = createBrowserFrameLoop({
    engine: recorder(),
    frame: FRAME,
    frameRate,
    update(delta) {
      played += delta;
      if (taken.at(-1) === index) return;
      taken.push(index);
      at.push(now);
    },
    ...options,
    ...screen
  });
  loop.start();
  for (now of times) {
    screen.present(now);
    index++;
  }
  loop.dispose();
  const gaps = at.slice(1).map((time, i) => time - at[i]);
  return {
    played,
    gaps,
    elapsed: (now - at[0]) / 1000,
    // Callbacks of the display from one frame to the next.
    strides: [...new Set(taken.slice(1).map((mine, i) => mine - taken[i]))],
    average: (1000 * gaps.length) / (at.at(-1) - at[0])
  };
}

test('FL13 a callback that comes before a frame is due does nothing at all, and the next step has its time', () => {
  const screen = display(),
    calls = [],
    heard = name => () => void calls.push(name),
    steps = [];
  const loop = createBrowserFrameLoop({
    engine: { clock: { maxDeltaSeconds: 0.5 }, advanceTime: heard('time'), renderSharedFrame: heard('draw') },
    frame: () => (heard('frame')(), FRAME),
    host: { getStatus: () => (heard('host')(), { pendingFrames: 0 }) },
    update: delta => (heard('update')(), steps.push(+delta.toFixed(3))),
    shouldRender: () => (heard('wanted')(), true),
    beforeRender: heard('prepare'),
    afterFrame: heard('after'),
    onFrameTiming: heard('timing'),
    frameRate: 30,
    ...screen
  });
  const whole = ['time', 'update', 'wanted', 'host', 'prepare', 'frame', 'draw', 'after', 'timing'];
  loop.start();
  // 60 frames a second: every other one is left out.
  for (const [now, expected] of [
    [0, whole],
    [16.7, []],
    [33.3, whole],
    [50, []],
    [66.7, whole]
  ]) {
    calls.length = 0;
    const before = loop.snapshot();
    screen.present(now);
    assert.deepEqual(calls, expected, 'at ' + now);
    assert.equal(screen.waiting, true, 'the next callback is asked for either way');
    if (expected.length === 0) assert.deepEqual(loop.snapshot(), before);
  }
  assert.deepEqual(steps, [0, 0.033, 0.033]);
  assert.deepEqual([loop.snapshot().steps, loop.snapshot().frames, loop.snapshot().skipped], [3, 3, 0]);
  loop.dispose();
});

// Break caught: halve the rate where a callback comes a moment early, or let frames through above it.
test('FL14 on any display, however uneven its callbacks, a limit is kept on the average and never leaves a long gap', () => {
  // 62.5 is a page that a tool steps by 16 ms.
  for (const hz of [59.94, 60, 60.02, 62.5, 75, 90, 120, 144])
    for (const frameRate of [10, 30, 45, 50, 60])
      for (const noise of [{}, { whole: true }, { jitter: 1 }, { jitter: 2 }]) {
        const { average, gaps } = paced(frameRate, callbacks(hz, 40, noise)),
          told = `${frameRate} on ${hz} Hz with ${JSON.stringify(noise)}: `,
          most = Math.min(frameRate, hz),
          off = noise.jitter ?? (noise.whole ? 0.5 : 0),
          [frame, step] = [1000 / hz, 1000 / most];
        assert.ok(average <= frameRate + 0.05, told + average);
        assert.ok(average >= most * (1 - 0.005 - 0.01 * off), told + average);
        assert.ok(Math.max(...gaps) <= step + frame + 2 * off + 1e-6, told + Math.max(...gaps));
        assert.ok(Math.min(...gaps) >= step - frame - 2 * off - 1e-6, told + Math.min(...gaps));
      }
});

// Break caught: now and then a frame a callback too soon and the next one too late. Two callbacks of 59.94 Hz take a
// little longer than a frame at 30, so such a display falls behind all the time.
test('FL15 a limit the display holds a whole number of times takes every callback, every other one, or every third', () => {
  for (const [hz, frameRate, stride] of [
    [60, 60, 1],
    [59.94, 60, 1],
    [60, 30, 2],
    [59.94, 30, 2],
    [120, 60, 2],
    [120, 30, 4],
    [90, 45, 2],
    [90, 30, 3],
    [144, 48, 3]
  ])
    for (const noise of [
      {},
      { whole: true },
      { jitter: 1 },
      ...(hz < 100 ? [{ jitter: 2 }, { jitter: 2, seed: 7 }] : [])
    ])
      assert.deepEqual(
        paced(frameRate, callbacks(hz, 60, noise)).strides,
        [stride],
        `${frameRate} on ${hz} Hz with ${JSON.stringify(noise)}`
      );
  // Frames 16.6 ms apart are a little more than 60 a second: 60 of them are taken, and one is left out now and then.
  for (const noise of [{}, { jitter: 2 }]) {
    const { average, strides } = paced(60, callbacks(1000 / 16.6, 60, noise));
    assert.ok(average > 59.9 && average <= 60.05, String(average));
    assert.deepEqual(strides.sort(), [1, 2]);
  }
});

test('FL16 a loop that has fallen behind goes on at its pace, with nothing drawn to make up for it', () => {
  for (const away of [70, 700, 60000]) {
    // Four seconds, with nothing shown for a while after the second.
    const { gaps, played } = paced(
      30,
      [...callbacks(60, 4)].map(time => (time < 3000 ? time : time + away))
    );
    const late = gaps.findIndex(gap => gap > 40);
    assert.ok(late >= 58 && gaps[late] >= away && gaps[late] < away + 40, away + ' ms: ' + gaps[late]);
    assert.ok(
      [...gaps.slice(0, late), ...gaps.slice(late + 1)].every(gap => Math.abs(gap - 1000 / 30) < 1e-6),
      away + ' ms: ' + gaps
    );
    // It is one step of the longest length, as without a limit.
    assert.ok(
      Math.abs(played - (gaps.length - 1) / 30 - Math.min(0.1, gaps[late] / 1000)) < 0.01,
      away + ' ms: ' + played
    );
  }
});

// Break caught: a game that asks for fewer steps goes slower, by what the longest step cuts off each of them.
test('FL17 the game goes at its own speed at every rate, at 10 a second on 75 Hz too', () => {
  for (const [frameRate, hz, jitter, options] of [
    [10, 60, 2, {}],
    [10, 75, 2, {}],
    [10, 144, 0.5, {}],
    [30, 60, 2, { maxStepSeconds: 1 / 30 }],
    [30, 60, 2, { maxStepSeconds: 1 / 60, catchUpSeconds: 0.1 }],
    [45, 60, 2, {}],
    // A tool that steps a page by 16 ms of its own clock, however fast it goes about it.
    [30, 62.5, 0, {}],
    [60, 62.5, 0, {}]
  ])
    for (const noise of [{}, { whole: true }, { jitter }]) {
      const { played, elapsed } = paced(frameRate, callbacks(hz, 60, noise), options);
      // All but the frame that is under way, and what one display frame more leaves for it.
      assert.ok(
        elapsed - played < 1 / frameRate + 0.03 && played <= elapsed + 1e-6,
        `${frameRate} on ${hz} Hz ${JSON.stringify({ ...options, ...noise })}: ${played} of ${elapsed} s`
      );
    }
});

test('FL18 the limit is read and set at any time, stays through stop and start, and what is no rate is refused', () => {
  const screen = display(),
    steps = [];
  let now = 0,
    during;
  const loop = createBrowserFrameLoop({
    engine: recorder(),
    frame: FRAME,
    update(delta) {
      steps.push(+delta.toFixed(3));
      during?.();
    },
    ...screen
  });
  /** Some callbacks of a display of 100 Hz, and the steps they made. */
  const after = count => {
    steps.length = 0;
    for (let i = 0; i < count; i++) screen.present((now += 10));
    return [...steps];
  };
  assert.equal(loop.frameRate, undefined);
  loop.start();
  assert.deepEqual(after(4), [0, 0.01, 0.01, 0.01]);
  loop.frameRate = 50;
  assert.equal(loop.frameRate, 50);
  assert.deepEqual(after(6), [0.02, 0.02, 0.02], 'the first is due from the last frame drawn');
  loop.frameRate = undefined;
  assert.deepEqual(after(4), [0.01, 0.01, 0.01, 0.01]);
  // Set by the game in its own step. Set again to what it is, it neither holds frames back nor lets more through.
  during = () => (loop.frameRate = 75);
  assert.equal(after(1).length, 1);
  assert.equal(after(400).length, 300);
  loop.frameRate = 20;
  during = undefined;
  assert.deepEqual(after(10), [0.05, 0.05]);
  loop.stop();
  loop.start();
  now += 5000;
  assert.deepEqual(
    [loop.frameRate, after(6)],
    [20, [0, 0.05]],
    'the first callback is a frame, and no time stopped is played'
  );
  // A display whose time goes back makes a step of zero, as ever, and is followed from there.
  now -= 3000;
  assert.deepEqual(after(6), [0, 0.05]);
  const refused = error =>
    error.code === 'FRAME_LOOP_OPTIONS_INVALID' &&
    error.cause.message === 'frameRate is a number from 10 to 1000 frames a second, or undefined for no limit' &&
    error.message.includes('from 10 to 1000');
  for (const bad of [0, 9.99, 1000.1, -30, NaN, Infinity, '30', null, true, {}]) {
    assert.throws(() => (loop.frameRate = bad), refused, String(bad));
    assert.equal(loop.frameRate, 20, 'and changes nothing');
    assert.throws(
      () => createBrowserFrameLoop({ engine: recorder(), frame: FRAME, frameRate: bad, ...display() }),
      refused
    );
  }
  for (const good of [10, 29.97, 1000]) assert.equal(((loop.frameRate = good), loop.frameRate), good);
  loop.dispose();
  loop.frameRate = undefined;
  assert.deepEqual([loop.state, loop.frameRate], ['closed', undefined]);
});

test('FL19 a display that fails on a callback left out ends the loop as on any other, and it can be started again', () => {
  const fault = new Error('no more frames'),
    screen = display();
  for (const isTold of [false, true]) {
    const told = [];
    let broken = false;
    const loop = createBrowserFrameLoop({
      engine: recorder(),
      frame: FRAME,
      frameRate: 30,
      ...(isTold && { onError: error => told.push(error) }),
      cancelFrame: screen.cancelFrame,
      requestFrame(callback) {
        if (broken) throw fault;
        return screen.requestFrame(callback);
      }
    });
    loop.start();
    screen.present(0);
    broken = true;
    if (isTold) screen.present(16);
    else assert.throws(() => screen.present(16), fault);
    assert.deepEqual([loop.state, loop.snapshot().failure, told], ['failed', fault, isTold ? [fault] : []]);
    broken = false;
    loop.start();
    screen.present(5000);
    assert.deepEqual([loop.state, loop.snapshot().steps, loop.snapshot().seconds], ['running', 2, 0]);
    loop.dispose();
  }
});

// Break caught: a new number forgets how early or late the last frame was. Where 59 and 60 took turns a display of 75 Hz
// had all of its 75 frames taken, and one of 90 Hz only 45.
test('FL20 numbers that take turns, frame after frame, hold the average as one that stays does', () => {
  for (const hz of [60, 75, 90, 120, 144])
    for (const [less, more] of [
      [59, 60],
      [49, 50],
      [45, 46],
      [30, 31],
      [30, 60]
    ])
      for (const who of ['the game', 'the page']) {
        const screen = display(),
          at = [];
        let now = 0;
        const turn = () => (loop.frameRate = loop.frameRate === more ? less : more);
        const loop = createBrowserFrameLoop({
          engine: recorder(),
          frame: FRAME,
          frameRate: more,
          update() {
            at.push(now);
            if (who === 'the game') turn();
          },
          ...screen
        });
        loop.start();
        for (now of callbacks(hz, 20, { jitter: 1 })) {
          const taken = at.length;
          screen.present(now);
          if (who === 'the page' && at.length > taken) turn();
        }
        loop.dispose();
        // Half of the waits are those of one number, and half those of the other.
        const wanted = 2 / (1 / less + 1 / more),
          average = (1000 * (at.length - 1)) / (at.at(-1) - at[0]);
        assert.ok(
          average <= wanted * 1.02 && average >= wanted * 0.98,
          `${less} and ${more} on ${hz} Hz, set by ${who}: ${average} of ${wanted}`
        );
      }
});

// Break caught: a limit set as the loop runs takes all the time before it for one frame of the display, so that its first
// frame comes too soon; or its first step holds what the longest step had left out under an earlier limit.
test('FL21 a limit set as the loop runs holds from its first frame on, whether or not there was one before', () => {
  for (const hz of [60, 75, 90, 120, 144])
    for (const before of [undefined, 10])
      for (const limit of [24, 30, 50, 60]) {
        const screen = display(),
          times = [...callbacks(hz, 3, { jitter: 1 })],
          steps = [];
        let now = 0;
        const showSecond = () => {
          for (now of times.splice(0, hz)) screen.present(now);
        };
        const loop = createBrowserFrameLoop({
          engine: recorder(),
          frame: FRAME,
          frameRate: before,
          update: delta => steps.push([now, 1000 * delta]),
          ...screen
        });
        loop.start();
        showSecond();
        loop.frameRate = undefined;
        showSecond();
        const begun = steps.length - 1;
        loop.frameRate = limit;
        showSecond();
        loop.dispose();
        for (let i = begun + 1; i < steps.length; i++) {
          const [at, step] = steps[i],
            what = `${limit} after ${before} on ${hz} Hz, frame ${i - begun}: `,
            soon = steps[begun][0] + (1000 * (i - begun)) / limit - at;
          assert.ok(Math.abs(step - (at - steps[i - 1][0])) < 1e-6, `${what}a step of ${step} ms`);
          assert.ok(soon < 500 / hz + 2, `${what}${soon} ms too soon`);
        }
      }
});
