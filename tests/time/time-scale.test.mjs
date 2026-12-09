// SPDX-License-Identifier: Apache-2.0
// The time scale of the Engine's clock: slow motion, a hold and fast forward for every consumer of the clock at once,
// through the public entries alone. Expected times are dyadic, so every sum below is exact in binary64.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EgretError, after, animate, createEngine, createTimer } from '@egret/engine';
import { host } from '../helpers/engine.mjs';

const coded = code => error => error instanceof EgretError && error.code === code;
async function withEngine(options, run) {
  const engine = await createEngine({ host: host().adapter, ...options });
  try {
    await run(engine, engine.createScope());
  } finally {
    await engine.dispose();
  }
}
const observe = clock => [clock.state, clock.elapsedSeconds, clock.tickId, clock.timeScale];

test('TS01 the clock starts at a scale of 1, and setTimeScale takes a finite number from 0 to 16 alone', async () => {
  const engine = await createEngine({ host: host().adapter });
  const clock = engine.clock;
  try {
    assert.equal(clock.timeScale, 1);
    let coercions = 0;
    const object = {
      valueOf() {
        coercions++;
        return 1;
      }
    };
    for (const bad of [undefined, null, '0.5', NaN, Infinity, -Infinity, -0.5, 16.5, object, [1]]) {
      assert.throws(() => clock.setTimeScale(bad), coded('CLOCK_TIME_SCALE_INVALID'), String(bad));
      assert.equal(clock.timeScale, 1);
    }
    assert.equal(coercions, 0);
    clock.setTimeScale(-0);
    assert.ok(Object.is(clock.timeScale, 0));
    clock.setTimeScale(16);
    assert.equal(clock.timeScale, 16);
    clock.setTimeScale(0.5);
    assert.equal(clock.timeScale, 0.5);
    // A scale is no pause: the clock keeps running at any scale, and pause keeps the scale.
    clock.setTimeScale(0);
    assert.equal(clock.state, 'running');
    clock.pause();
    clock.setTimeScale(2);
    assert.deepEqual(observe(clock), ['paused', 0, 0, 2]);
    clock.resume();
    // The same frozen facade: a getter without a setter, a method that checks its receiver.
    const getter = Object.getOwnPropertyDescriptor(clock, 'timeScale');
    assert.equal(typeof getter.get, 'function');
    assert.equal(getter.set, undefined);
    assert.equal(Reflect.set(clock, 'timeScale', 4), false);
    const method = Object.getOwnPropertyDescriptor(clock, 'setTimeScale');
    assert.equal(method.writable, false);
    for (const receiver of [{}, Object.create(clock), new Proxy(clock, {}), undefined]) {
      assert.throws(() => getter.get.call(receiver), coded('CLOCK_INVALID'));
      assert.throws(() => method.value.call(receiver, 1), coded('CLOCK_INVALID'));
    }
    assert.equal(clock.timeScale, 2);
  } finally {
    await engine.dispose();
  }
  assert.equal(clock.timeScale, 2);
  assert.throws(() => clock.setTimeScale(1), coded('ENGINE_CLOSED'));
});

test('TS02 at a scale of 1 every tick is what it was, and a tick still holds its three numbers alone', () =>
  withEngine({}, (engine, scope) => {
    const ticks = [];
    engine.clock.onTick(scope, tick => {
      ticks.push(tick);
    });
    assert.equal(engine.advanceTime(10), undefined);
    assert.deepEqual(engine.advanceTime(10.125), { tickId: 1, elapsedSeconds: 0.125, deltaSeconds: 0.125 });
    engine.clock.setTimeScale(1);
    assert.deepEqual(engine.advanceTime(10.375), { tickId: 2, elapsedSeconds: 0.375, deltaSeconds: 0.25 });
    assert.equal(ticks.length, 2);
    for (const tick of ticks) {
      assert.ok(Object.isFrozen(tick));
      assert.deepEqual(Reflect.ownKeys(tick).sort(), ['deltaSeconds', 'elapsedSeconds', 'tickId']);
    }
  }));

test('TS03 slow motion: game time and each step are the host step times the scale, from the next sample on', () =>
  withEngine({}, (engine, scope) => {
    const ticks = [];
    engine.clock.onTick(scope, tick => {
      ticks.push(tick);
      // A change inside a tick applies from the next sample.
      if (tick.tickId === 2) engine.clock.setTimeScale(2);
    });
    engine.advanceTime(0);
    engine.clock.setTimeScale(0.5);
    assert.deepEqual(engine.advanceTime(0.125), { tickId: 1, elapsedSeconds: 0.0625, deltaSeconds: 0.0625 });
    assert.deepEqual(engine.advanceTime(0.375), { tickId: 2, elapsedSeconds: 0.1875, deltaSeconds: 0.125 });
    assert.equal(engine.clock.timeScale, 2);
    assert.deepEqual(engine.advanceTime(0.5), { tickId: 3, elapsedSeconds: 0.4375, deltaSeconds: 0.25 });
    assert.equal(ticks.length, 3);
    // The limit of one step is the host's own step, before the scale.
    engine.clock.setTimeScale(0.25);
    assert.throws(() => engine.advanceTime(0.875), coded('CLOCK_DELTA_LIMIT'));
    assert.deepEqual(engine.advanceTime(0.75), { tickId: 4, elapsedSeconds: 0.5, deltaSeconds: 0.0625 });
  }));

test('TS04 a scale of 0 holds game time; samples are still taken, so time does not jump when it moves again', () =>
  withEngine({}, (engine, scope) => {
    let calls = 0;
    engine.clock.onTick(scope, () => {
      calls++;
    });
    engine.advanceTime(0);
    assert.deepEqual(engine.advanceTime(0.125), { tickId: 1, elapsedSeconds: 0.125, deltaSeconds: 0.125 });
    engine.clock.setTimeScale(0);
    for (const source of [0.25, 0.375, 0.375, 0.5]) assert.equal(engine.advanceTime(source), undefined);
    assert.deepEqual(observe(engine.clock), ['running', 0.125, 1, 0]);
    assert.equal(calls, 1);
    // Held samples are still checked as samples.
    assert.throws(() => engine.advanceTime(0.25), coded('CLOCK_SOURCE_BACKWARDS'));
    assert.throws(() => engine.advanceTime(1), coded('CLOCK_DELTA_LIMIT'));
    engine.clock.setTimeScale(1);
    assert.deepEqual(engine.advanceTime(0.625), { tickId: 2, elapsedSeconds: 0.25, deltaSeconds: 0.125 });
    assert.equal(calls, 2);
  }));

test('TS05 a step too small to move game time is kept for a later sample instead of lost or ticked as nothing', () =>
  withEngine({}, (engine, scope) => {
    const ticks = [];
    engine.clock.onTick(scope, tick => {
      ticks.push(tick);
    });
    engine.advanceTime(0);
    engine.advanceTime(0.25);
    // 0.125 seconds at 2^-52 is 2^-55, half a unit of the last place of 0.25: alone it does not move the clock.
    engine.clock.setTimeScale(2 ** -52);
    assert.equal(engine.advanceTime(0.375), undefined);
    assert.deepEqual(observe(engine.clock), ['running', 0.25, 1, 2 ** -52]);
    // With the time kept from the sample before, it does: one whole unit of the last place.
    assert.deepEqual(engine.advanceTime(0.5), { tickId: 2, elapsedSeconds: 0.25 + 2 ** -54, deltaSeconds: 2 ** -54 });
    assert.equal(ticks.length, 2);
    assert.ok(ticks.every(tick => tick.deltaSeconds > 0));
  }));

test('TS06 fast forward: a game step longer than maxDeltaSeconds is given as equal ticks no longer than it', () =>
  withEngine({}, (engine, scope) => {
    const ticks = [],
      late = [];
    engine.clock.onTick(scope, tick => {
      ticks.push(tick);
      assert.equal(engine.clock.elapsedSeconds, tick.elapsedSeconds);
      assert.equal(engine.clock.tickId, tick.tickId);
      // A handler added during a tick is called from the next tick of the same sample.
      if (tick.tickId === 1)
        engine.clock.onTick(scope, value => {
          late.push(value.tickId);
        });
    });
    engine.advanceTime(0);
    engine.clock.setTimeScale(4);
    const last = engine.advanceTime(0.25);
    assert.deepEqual(
      ticks.map(tick => [tick.tickId, tick.elapsedSeconds, tick.deltaSeconds]),
      [
        [1, 0.25, 0.25],
        [2, 0.5, 0.25],
        [3, 0.75, 0.25],
        [4, 1, 0.25]
      ]
    );
    assert.equal(last, ticks[3]);
    assert.deepEqual(late, [2, 3, 4]);
    engine.clock.setTimeScale(3);
    engine.advanceTime(0.375);
    assert.deepEqual(
      ticks.slice(4).map(tick => [tick.tickId, tick.elapsedSeconds, tick.deltaSeconds]),
      [
        [5, 1.1875, 0.1875],
        [6, 1.375, 0.1875]
      ]
    );
  }));

test('TS07 a pause or a failure inside a fast-forwarded sample ends it; the ticks still to come are not given', async () => {
  await withEngine({}, (engine, scope) => {
    const seen = [];
    engine.clock.onTick(scope, tick => {
      seen.push(tick.tickId);
      if (tick.tickId === 2) engine.clock.pause();
    });
    engine.advanceTime(0);
    engine.clock.setTimeScale(4);
    assert.deepEqual(engine.advanceTime(0.25), { tickId: 2, elapsedSeconds: 0.5, deltaSeconds: 0.25 });
    assert.deepEqual(seen, [1, 2]);
    assert.deepEqual(observe(engine.clock), ['paused', 0.5, 2, 4]);
    engine.clock.resume();
    assert.equal(engine.advanceTime(0.5), undefined);
    assert.deepEqual(engine.advanceTime(0.5625), { tickId: 3, elapsedSeconds: 0.75, deltaSeconds: 0.25 });
  });
  await withEngine({}, (engine, scope) => {
    const failure = new Error('second tick');
    engine.clock.onTick(scope, tick => {
      if (tick.tickId === 2) throw failure;
    });
    engine.advanceTime(0);
    engine.clock.setTimeScale(4);
    assert.throws(
      () => engine.advanceTime(0.25),
      error => error.code === 'CLOCK_CALLBACK_FAILED' && error.cause === failure
    );
    assert.deepEqual(observe(engine.clock), ['running', 0.5, 2, 4]);
  });
});

/** Runs the same game for two real seconds sampled at `hertz`, and reports what each consumer reached. */
async function play(scale, hertz) {
  let result;
  await withEngine({}, (engine, scope) => {
    let timerCalls = 0,
      fired = 0,
      value = 0;
    const target = { x: 0 };
    engine.advanceTime(0);
    engine.clock.setTimeScale(scale);
    createTimer(engine, scope, 0.125)
      .onTimer(() => {
        timerCalls++;
      })
      .start();
    after(engine, scope, 0.75, () => {
      fired++;
    });
    engine
      .createTween(scope, {
        from: 0,
        to: 300,
        durationSeconds: 8,
        onUpdate(next) {
          value = next;
          return undefined;
        }
      })
      .start();
    animate(engine, scope, target).to({ x: 600 }, 16).start();
    for (let sample = 1; sample <= 2 * hertz; sample++) engine.advanceTime(sample / hertz);
    result = { elapsed: engine.clock.elapsedSeconds, timerCalls, fired, value, x: target.x };
  });
  return result;
}

test('TS08 what a game reaches depends on the time and the scale, not on how often the host samples', async () => {
  for (const [scale, elapsed] of [
    [0.5, 1],
    [3, 6],
    [8, 16]
  ]) {
    const often = await play(scale, 64),
      seldom = await play(scale, 16);
    assert.deepEqual(often, seldom, 'scale ' + scale);
    assert.equal(often.elapsed, elapsed);
    assert.equal(often.timerCalls, elapsed / 0.125);
    assert.equal(often.fired, elapsed >= 0.75 ? 1 : 0);
    assert.equal(often.value, Math.min(300, elapsed * 37.5));
    assert.equal(often.x, Math.min(600, elapsed * 37.5));
  }
});

test('TS09 tweens, motions, timers and calls after a delay all slow down, hold and go on with the clock', () =>
  withEngine({}, (engine, scope) => {
    const offered = [],
      target = { x: 0 };
    let timerCalls = 0,
      fired = 0;
    engine.advanceTime(0);
    const tween = engine.createTween(scope, {
      from: 0,
      to: 100,
      durationSeconds: 1,
      onUpdate(value) {
        offered.push(value);
        return undefined;
      }
    });
    tween.start();
    const motion = animate(engine, scope, target).to({ x: 100 }, 1).start();
    const timer = createTimer(engine, scope, 0.25, 0)
      .onTimer(() => {
        timerCalls++;
      })
      .start();
    const delayed = after(engine, scope, 1, () => {
      fired++;
    });
    engine.clock.setTimeScale(0.5);
    for (let sample = 1; sample <= 8; sample++) engine.advanceTime(sample / 8);
    assert.deepEqual([tween.value, target.x, timerCalls, fired, delayed.done], [50, 50, 2, 0, false]);
    assert.equal(offered.length, 8);
    engine.clock.setTimeScale(0);
    for (let sample = 9; sample <= 16; sample++) engine.advanceTime(sample / 8);
    assert.deepEqual([tween.value, target.x, timerCalls, fired, offered.length], [50, 50, 2, 0, 8]);
    engine.clock.setTimeScale(0.5);
    for (let sample = 17; sample <= 24; sample++) engine.advanceTime(sample / 8);
    assert.deepEqual(
      [tween.state, tween.value, target.x, motion.state, timerCalls, fired, delayed.done],
      ['completed', 100, 100, 'finished', 4, 1, true]
    );
    assert.equal(timer.currentCount, 4);
  }));

test('TS10 sequence playback and sequence controllers run on the scaled clock', async () => {
  const { scene, summary } = await import('../animation/sequence-controller-fixture.mjs');
  const f = await scene();
  try {
    const controller = f.controller({ totalPlays: 'infinite' });
    const playback = f.engine.createSequencePlayback(f.scope, f.target(), f.clip, { mode: 'loop' });
    f.engine.advanceTime(0);
    controller.start();
    playback.start();
    f.engine.clock.setTimeScale(0.5);
    f.engine.advanceTime(0.5);
    assert.deepEqual(summary(controller), [0.25, 0, 0.25, 1, 'running']);
    assert.equal(playback.elapsedSeconds, 0.25);
    assert.equal(playback.lastSample.frameIndex, 1);
    f.engine.clock.setTimeScale(0);
    f.engine.advanceTime(1);
    assert.deepEqual(summary(controller), [0.25, 0, 0.25, 1, 'running']);
    assert.equal(playback.elapsedSeconds, 0.25);
    // A controller's own rate multiplies the clock's scale.
    f.engine.clock.setTimeScale(0.5);
    controller.setRate(4);
    f.engine.advanceTime(1.25);
    assert.deepEqual(summary(controller), [0.75, 0, 0.75, 3, 'running']);
    assert.equal(playback.elapsedSeconds, 0.375);
  } finally {
    await f.close();
  }
});
