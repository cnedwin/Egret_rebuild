// SPDX-License-Identifier: Apache-2.0
// Drive the browser-independent Play pad through the same public pointer sessions used on the glass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createPlayTouchPad, replayPlayTouchTrace } from '@egret/engine/play';
import { host } from '../helpers/engine.mjs';

async function fixture(run, options = {}) {
  const engine = await createEngine({ host: host().adapter });
  try {
    const scope = engine.createScope();
    const input = createPointerInput({ engine, scope, width: 960, height: 480 });
    const pad = scope.use(
      createPlayTouchPad(input, {
        radius: 60,
        deadZone: 6,
        handoff: 12,
        pinch: true,
        pick: (x, y) => (y < 60 ? undefined : x < 400 ? 'stick' : x < 700 ? 'field' : { button: 'skill' }),
        ...options
      })
    );
    let timestamp = 0;
    const point = (globalX, globalY, buttons = 1) => ({ globalX, globalY, buttons, timestamp: ++timestamp });
    const finger = (pointerId, x, y = 250, pointerType = 'touch') => {
      const session = input.begin({ pointerId, pointerType, ...point(x, y) });
      assert.ok(session);
      return {
        move: (to, height = y) => input.move(session, point(to, height)),
        up: () => input.end(session, point(x, y, 0)),
        cancel: () => input.cancel(session, 'pointercancel')
      };
    };
    run({ pad, input, finger });
  } finally {
    await engine.dispose();
  }
}

test('a deliberate handoff leaves the other thumb on its skill, even with negative pointer IDs', () =>
  fixture(({ pad, finger }) => {
    const a = finger(-4, 130),
      skill = finger(-3, 740);
    a.move(220);
    const b = finger(-2, 290);
    b.move(279);
    const before = pad.read();
    assert.equal(before.x, 1);
    assert.deepEqual(before.pressed, ['skill']);
    b.move(212);
    a.move(280);
    a.up();
    const after = pad.read();
    assert.equal(after.x, -1);
    assert.deepEqual(after.held, ['skill']);
    assert.deepEqual(after.pressed, []);
    skill.up();
    b.up();
    assert.equal(pad.read().x, 0);
    for (const ending of ['up', 'cancel']) {
      const old = finger(-4, 130),
        fresh = finger(-2, 290);
      old[ending]();
      fresh.move(360);
      assert.equal(pad.read().x, 1);
      fresh.up();
    }
  }));

test('pinch rebases a surviving stick from either admission order without a lurch', () =>
  fixture(({ pad, finger }) => {
    for (const reverse of [false, true]) {
      const field = reverse ? finger(1, 500) : undefined;
      const left = finger(2, 300),
        right = field ?? finger(1, 500);
      left.move(260);
      right.move(560);
      const zoom = pad.read();
      assert.equal(zoom.scale, 1.5);
      assert.equal(zoom.x, 0);
      right.cancel();
      assert.equal(pad.read().x, 0);
      left.move(190);
      assert.equal(pad.read().x, -1);
      const stray = finger(3, 500);
      stray.move(630);
      assert.equal(pad.read().scale, 1);
      left.up();
      stray.up();
    }
  }));

test('automatic loading keeps only a live direction and discards presses at both boundaries', () =>
  fixture(({ pad, finger }) => {
    const left = finger(2, 100),
      skill = finger(1, 800);
    left.move(170);
    pad.setLoading(true);
    skill.up();
    const held = finger(5, 730);
    assert.equal(pad.read().x, 0);
    left.move(30);
    pad.setLoading(false);
    const live = pad.read();
    assert.equal(live.x, -1);
    assert.deepEqual(live.pressed, []);
    assert.deepEqual(live.held, []);
    held.up();
    pad.setLoading(true);
    left.up();
    pad.setLoading(false);
    assert.equal(pad.read().x, 0);
    pad.setLoading(true);
    const fresh = finger(1, 150);
    fresh.move(150, 162);
    pad.setLoading(false);
    assert.equal(pad.read().y, -1);
    pad.reset();
    fresh.move(150, 400);
    assert.equal(pad.read().y, 0);
  }));

test('system cancellation and disposal terminate only the observed controls', () =>
  fixture(({ input, pad, finger }) => {
    for (const reason of ['viewport', 'hidden', 'blur', 'pagehide', 'suspended', 'lostcapture']) {
      const a = finger(-25, 110);
      a.move(215);
      finger(5, 740);
      input.cancelAll(reason);
      const frame = pad.read();
      assert.equal(frame.x, 0);
      assert.deepEqual(frame.held, []);
      assert.deepEqual(frame.pressed, []);
    }
    const mouse = finger(2, 180, 150, 'mouse');
    mouse.move(360);
    assert.equal(pad.read().x, 0);
    const touch = finger(-25, 110);
    touch.move(200);
    pad.dispose();
    pad.dispose();
    assert.equal(input.contacts.length, 2);
    assert.equal(pad.read().x, 0);
    touch.up();
    mouse.up();
  }));

test('the bounded logical trace round-trips mixed gestures, skill taps and pauses without live input', () =>
  fixture(({ input, pad, finger }) => {
    const finish = pad.record(100);
    const frames = [];
    const a = finger(-28, 280),
      b = finger(3, 600);
    b.move(660);
    frames.push(pad.read());
    b.up();
    a.move(205);
    finger(3, 710).up();
    frames.push(pad.read());
    assert.deepEqual(frames[1].pressed, ['skill']);
    pad.setLoading(true);
    a.move(165);
    pad.setLoading(false);
    const c = finger(3, 130);
    c.move(210);
    frames.push(pad.read());
    input.cancelAll('viewport');
    pad.reset();
    frames.push(pad.read());
    const trace = JSON.parse(JSON.stringify(finish()));
    assert.equal(trace.truncated, false);
    assert.ok(trace.steps.some(s => s.pointerId === -28));
    assert.ok(trace.steps.some(s => s.reason === 'viewport'));
    assert.deepEqual(replayPlayTouchTrace(trace), frames);
    assert.deepEqual(replayPlayTouchTrace(trace), frames);
    assert.equal(input.contacts.length, 0);
    assert.throws(() => pad.record(Infinity));
    const stop = pad.record(2);
    finger(-28, 280).up();
    pad.read();
    const cut = stop();
    assert.equal(cut.truncated, true);
    assert.equal(cut.steps.length, 2);
    assert.throws(() => replayPlayTouchTrace({ ...trace, version: 0 }));
    assert.throws(() => replayPlayTouchTrace({ ...trace, steps: [{ kind: 'move', id: 1, x: NaN, y: 0 }] }));
  }));

test('handoff and pinch require opt-in, excluded touches stay outside the pad', () =>
  fixture(
    ({ pad, finger }) => {
      const a = finger(1, 160),
        b = finger(2, 290),
        c = finger(3, 560);
      b.move(370);
      c.move(680);
      finger(4, 100, 28).move(300);
      const frame = pad.read();
      assert.equal(frame.x, 0);
      assert.equal(frame.scale, 1);
      a.move(260);
      assert.equal(pad.read().x, 1);
    },
    { handoff: undefined, pinch: false }
  ));

test('global interruption drops a pending zoom and a quick tap, contact cancellation only drops that finger', () =>
  fixture(({ input, pad, finger }) => {
    const left = finger(1, 250);
    const other = finger(2, 550);
    other.move(660);
    finger(3, 730).up();
    input.cancelAll('hidden');
    const frame = pad.read();
    assert.equal(frame.scale, 1);
    assert.deepEqual(frame.pressed, []);
    left.move(210);
    const steady = finger(1, 170),
      skill = finger(3, 730);
    steady.move(270);
    skill.cancel();
    assert.equal(pad.read().x, 1);
    steady.up();
  }));

test('trace admission bounds playback and rejects an invalid contact sequence', () =>
  fixture(({ pad, finger }) => {
    const first = finger(1, 100);
    assert.throws(() => pad.record());
    first.up();
    const finish = pad.record();
    assert.throws(() => pad.record());
    finger(-2, 220).up();
    const trace = finish();
    const [begin, end] = trace.steps;
    for (const steps of [
      [end],
      [begin, begin],
      [begin, { ...end, pointerId: 4 }],
      [{ ...begin, pointerId: -1 }],
      Array.from({ length: 33 }, (_, id) => ({ ...begin, id, pointerId: id }))
    ])
      assert.throws(() => replayPlayTouchTrace({ ...trace, steps }));
    assert.throws(() => replayPlayTouchTrace({ ...trace, settings: { radius: 0 } }));
    assert.throws(() => replayPlayTouchTrace({ ...trace, steps: Array(65537).fill({ kind: 'read' }) }));
  }));

test('a single suspended contact releases its button only, a global suspension retires the entire pad', () =>
  fixture(({ input, pad, finger }) => {
    const finish = pad.record();
    const thumb = finger(-104, 190);
    thumb.move(260);
    finger(-103, 790);
    const skill = input.contacts.find(c => c.session.pointerId === -103);
    input.cancel(skill.session, 'suspended');
    const held = pad.read();
    assert.equal(held.x, 1);
    assert.deepEqual(held.held, []);
    assert.deepEqual(held.pressed, []);
    finger(-103, 790);
    input.setInteractive(false);
    const stopped = pad.read();
    assert.equal(stopped.x, 0);
    assert.deepEqual(stopped.held, []);
    assert.deepEqual(stopped.pressed, []);
    input.setInteractive(true);
    assert.deepEqual(replayPlayTouchTrace(finish()), [held, stopped]);
  }));
