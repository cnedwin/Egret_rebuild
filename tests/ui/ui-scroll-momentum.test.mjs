// SPDX-License-Identifier: Apache-2.0
// The glide of a scroll view after a pan is released, on a genuine Engine through the public entries: the speed of the
// release, the curve it slows by, the same distance at any rate of ticks or moves, a touch that catches it, the ends
// of the range, the time scale of the clock, its options, what stops it, a managed list and a game view that glide.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createEngine, DisplayObjectContainer, Sprite } from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createHoverInput } from '@egret/engine/input/hover';
import { createActionControl, createScrollControl, createUiRoot } from '@egret/engine/ui';
import { createPlayViewScrolls } from '@egret/engine/ui/view-session';
import { host } from '../helpers/engine.mjs';

const coded = code => error => error?.code === code;
const TAU = 0.325;
/** How far a glide of `speed` with the time constant `tau` has gone after `seconds`: the documented curve. */
const curve = (speed, seconds, tau = TAU) => speed * tau * (1 - Math.exp(-seconds / tau));
const near = (actual, expected, tolerance, message) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message}: ${actual} is not within ${tolerance} of ${expected}`
  );

/**
 * A genuine Engine with a viewport of 100 by 100 at the origin and a content container in it. The host's clock starts
 * at 0 and moves only when a case says so; contacts take their milliseconds from it.
 */
async function fixture(body) {
  const engine = await createEngine({ host: host().adapter }),
    scope = engine.createScope();
  const make = (parent, x, y, width, height) => {
    const node = scope.use(new DisplayObjectContainer());
    node.x = x;
    node.y = y;
    node.hitArea = { x: 0, y: 0, width, height };
    node.touchEnabled = true;
    parent.addChild(node);
    return node;
  };
  const viewport = make(engine.stage, 0, 0, 100, 100);
  viewport.clipRect = { x: 0, y: 0, width: 100, height: 100 };
  const content = scope.use(new DisplayObjectContainer());
  viewport.addChild(content);
  const input = createPointerInput({ engine, scope, width: 300, height: 300 }),
    hover = createHoverInput({ engine, scope, width: 300, height: 300 });
  const time = { seconds: 0 };
  engine.advanceTime(0);
  const to = seconds => {
    if (seconds <= time.seconds) return;
    time.seconds = seconds;
    engine.advanceTime(seconds);
  };
  /** Moves the host on by `duration` seconds, a tick every `step`. */
  const tick = (duration, step = 1 / 60) => {
    const end = time.seconds + duration;
    while (time.seconds < end - 1e-9) to(Math.min(end, time.seconds + step));
  };
  /** Ticks every `step` until the control stops gliding, for at most ten seconds. */
  const settle = (scroll, step = 1 / 60) => {
    const end = time.seconds + 10;
    while (scroll.gliding && time.seconds < end) tick(step, step);
    assert.equal(scroll.gliding, false, 'the glide ends by itself');
  };
  /**
   * A finger that begins at `y` and goes at `speed` units a second along y (negative is up), with a move every `every`
   * milliseconds (or at the times `times` gives) for `ms`, and lifts where its last move left it, `rest` milliseconds
   * later. The host's clock follows the moves, a tick before each, so the glide begins at the clock's time of the lift.
   */
  const fling = ({
    y = 90,
    x = 50,
    speed = -1200,
    ms = 200,
    every = 1000 / 60,
    times,
    type = 'touch',
    id = 1,
    rest = 0
  } = {}) => {
    // A contact's timestamps never go back: begin after the last one given, with the host's clock there too.
    to(stamp / 1000);
    const start = Math.max(time.seconds * 1000, stamp);
    const contact = input.begin({
      pointerId: id,
      pointerType: type,
      globalX: x,
      globalY: y,
      buttons: 1,
      timestamp: start
    });
    const offsets = times ?? Array.from({ length: Math.round(ms / every) }, (_, index) => every * (index + 1));
    let last = y,
      when = start;
    for (const after of offsets) {
      when = start + after;
      last = y + (speed * after) / 1000;
      to(when / 1000);
      input.move(contact, { globalX: x, globalY: last, buttons: 1, timestamp: when });
    }
    to((when + rest) / 1000);
    stamp = when + rest;
    input.end(contact, { globalX: x, globalY: last, buttons: 0, timestamp: stamp });
    return contact;
  };
  // The last timestamp given to a contact, in milliseconds.
  let stamp = 0;
  const at = () => (stamp = Math.max(time.seconds * 1000, stamp) + 0.001);
  const down = (x, y, id = 2, pointerType = 'touch') =>
    input.begin({ pointerId: id, pointerType, globalX: x, globalY: y, buttons: 1, timestamp: at() });
  const drag = (contact, x, y) => input.move(contact, { globalX: x, globalY: y, buttons: 1, timestamp: at() });
  const up = (contact, x, y) => input.end(contact, { globalX: x, globalY: y, buttons: 0, timestamp: at() });
  try {
    return await body({
      engine,
      scope,
      make,
      viewport,
      content,
      input,
      hover,
      time,
      tick,
      settle,
      fling,
      down,
      drag,
      up
    });
  } finally {
    hover.dispose();
    input.dispose();
    await engine.dispose();
  }
}
/** A vertical control over the fixture's viewport whose offsets and glide changes are kept. */
function control({ input, viewport, content }, options = {}) {
  const offsets = [],
    glides = [];
  const scroll = createScrollControl({
    viewportLength: 100,
    contentLength: 5000,
    pan: { input, target: viewport },
    onScroll: offset => {
      offsets.push(offset);
      content.y = -offset;
    },
    onGlideChange: gliding => glides.push(gliding),
    ...options
  });
  return { scroll, offsets, glides };
}

test('SM01 a released fling glides on the Engine clock along the documented curve and lands at v·τ', async () =>
  fixture(context => {
    const { tick, settle, fling, content } = context;
    const { scroll, offsets, glides } = control(context);
    // Up at 1200 units a second: the pan takes the contact at the first move, 20 units in, and follows 220 more.
    fling();
    assert.equal(scroll.panning, false);
    near(scroll.offset, 220, 1e-9, 'the content followed the finger after the slop');
    assert.deepEqual([scroll.gliding, glides], [true, [true]], 'the release glides');
    const released = scroll.offset;
    tick(TAU);
    near(scroll.offset - released, curve(1200, TAU), 1e-6, 'after τ it has gone v·τ·(1 − 1/e)');
    tick(0.5);
    near(scroll.offset - released, curve(1200, TAU + 0.5), 1e-6, 'and later on the same curve');
    settle(scroll);
    near(scroll.offset, released + 1200 * TAU, 1e-9, 'it lands where the curve goes, v·τ from the release');
    assert.deepEqual(glides, [true, false]);
    assert.equal(content.y, -scroll.offset);
    for (let index = 1; index < offsets.length; index++)
      assert.ok(offsets[index] > offsets[index - 1], 'it slows, never turns');
    const landed = scroll.offset;
    tick(1);
    assert.equal(scroll.offset, landed, 'a glide that has ended moves nothing');
  }));

test('SM02 the same fling goes the same distance at 30 and at 120 ticks a second, with moves at any rate', async () => {
  const measure = (every, step, times) =>
    fixture(context => {
      const { tick, settle, fling } = context;
      const { scroll } = control(context);
      fling({ every, times });
      const released = scroll.offset;
      tick(0.5, step);
      const half = scroll.offset - released;
      settle(scroll, step);
      return { released, half, whole: scroll.offset - released };
    });
  const slow = await measure(1000 / 60, 1 / 30),
    fast = await measure(1000 / 120, 1 / 120);
  // Moves at uneven times on the same path: a host that delivers moves late or early.
  const uneven = await measure(undefined, 1 / 45, [9, 21, 30, 47, 61, 70, 88, 101, 119, 130, 152, 166, 183, 200]);
  near(slow.released, fast.released, 1e-9, 'the pan itself is the same');
  for (const [label, run] of [
    ['30 ticks a second, a move every 1/60 s', slow],
    ['120 ticks a second, a move every 1/120 s', fast],
    ['45 ticks a second, moves at uneven times', uneven]
  ]) {
    near(run.half, curve(1200, 0.5), 1e-6, label + ': half a second into the glide');
    near(run.whole, 1200 * TAU, 1e-6, label + ': the whole glide');
  }
});

test('SM03 a touch that begins on the viewport catches a glide: the content stops, and a fast catch presses nothing', async () =>
  fixture(context => {
    const { tick, fling, down, drag, up, make, content } = context;
    const log = [];
    // A row that covers the whole content, so that every touch on the viewport lands on it.
    const row = make(content, 0, 0, 100, 5000);
    createActionControl({ input: context.input, target: row, onActivate: () => log.push('activate') });
    const { scroll, glides } = control(context);
    fling();
    tick(0.1);
    assert.equal(scroll.gliding, true);
    const caught = scroll.offset;
    let contact = down(50, 50);
    assert.deepEqual([scroll.gliding, glides], [false, [true, false]], 'the touch stops the glide at once');
    assert.equal(scroll.offset, caught, 'where it was');
    up(contact, 50, 50);
    assert.deepEqual(log, [], 'a glide caught while it moves fast presses nothing');
    tick(1);
    assert.equal(scroll.offset, caught, 'and it does not go on');
    contact = down(50, 50);
    up(contact, 50, 50);
    assert.deepEqual(log, ['activate'], 'a tap on content at rest presses as ever');
    // A slow glide, below minSpeed, is caught and the tap under it still presses.
    fling({ speed: -200 });
    assert.equal(scroll.gliding, true);
    tick(0.6);
    assert.equal(scroll.gliding, true, 'still sliding: 200 · e^(−0.6/τ) is about 32 units a second');
    contact = down(50, 50);
    assert.equal(scroll.gliding, false);
    up(contact, 50, 50);
    assert.deepEqual(log, ['activate', 'activate']);
    // The contact that catches a glide can pan on from where it caught it.
    fling();
    tick(0.05);
    const held = scroll.offset;
    contact = down(50, 80);
    drag(contact, 50, 60);
    assert.equal(scroll.panning, true);
    assert.equal(scroll.offset, held, 'the pan begins where the catch left the content');
    drag(contact, 50, 40);
    near(scroll.offset, held + 20, 1e-9, 'and follows the finger');
    context.time.seconds += 0.2;
    context.engine.advanceTime(context.time.seconds);
    up(contact, 50, 40);
    assert.equal(scroll.gliding, false, 'a finger that rested before it lifted does not glide');
  }));

test('SM04 a glide stops at the end of the range without overscroll, and a release at that end does not glide', async () =>
  fixture(context => {
    const { tick, settle, fling } = context;
    // The range is 0..300. A short fling pans 40 units and glides toward 430, past the end.
    const { scroll, offsets, glides } = control(context, { contentLength: 400 });
    fling({ ms: 50 });
    near(scroll.offset, 40, 1e-9, 'the pan');
    assert.equal(scroll.gliding, true);
    // The curve reaches 260 more, the end, at τ·ln 3 ≈ 0.357 s.
    tick(0.3);
    assert.equal(scroll.gliding, true);
    assert.ok(scroll.offset < 300);
    tick(0.1);
    assert.deepEqual([scroll.offset, scroll.gliding, glides], [300, false, [true, false]], 'it stops at the end');
    assert.ok(
      offsets.every(offset => offset >= 0 && offset <= 300),
      'no offset past the end is shown'
    );
    // At the end a fling that way pans nothing and glides nothing.
    fling();
    assert.deepEqual([scroll.offset, scroll.gliding], [300, false]);
    // The other way it glides back toward the start, and stops there.
    fling({ y: 10, speed: 1200, ms: 50 });
    assert.equal(scroll.gliding, true);
    settle(scroll);
    assert.equal(scroll.offset, 0);
    fling({ y: 10, speed: 1200 });
    assert.deepEqual([scroll.offset, scroll.gliding], [0, false], 'nor at the start');
    assert.ok(offsets.every(offset => offset >= 0 && offset <= 300));
  }));

test('SM05 a glide follows the time scale of the clock: held at 0 and while paused, slower at 0.5', async () =>
  fixture(context => {
    const { engine, tick, settle, fling } = context;
    const { scroll } = control(context);
    fling();
    const released = scroll.offset;
    engine.clock.setTimeScale(0);
    tick(1);
    assert.deepEqual([scroll.offset, scroll.gliding], [released, true], 'a time scale of 0 holds the glide');
    engine.clock.setTimeScale(0.5);
    tick(0.5);
    near(scroll.offset - released, curve(1200, 0.25), 1e-6, 'half a host second at 0.5 is a quarter second of glide');
    engine.clock.pause();
    tick(1);
    near(scroll.offset - released, curve(1200, 0.25), 1e-6, 'a paused clock holds it too');
    engine.clock.resume();
    engine.clock.setTimeScale(1);
    settle(scroll);
    near(scroll.offset - released, 1200 * TAU, 1e-6, 'and it lands where it would have');
  }));

test('SM06 momentum is on for touch by default; it can be turned off, given other pointers, slowed, capped or raised', async () =>
  fixture(context => {
    const { input, viewport, settle, fling } = context;
    const glideOf = (options, flung = {}) => {
      const { scroll } = control(context, options);
      fling(flung);
      const released = scroll.offset,
        gliding = scroll.gliding;
      if (gliding) settle(scroll);
      scroll.dispose();
      return { gliding, distance: scroll.offset - released };
    };
    const touchAndMouse = (momentum, type) =>
      glideOf({ pan: { input, target: viewport, pointerTypes: ['touch', 'mouse'], momentum } }, { type });
    assert.equal(glideOf({ pan: { input, target: viewport, momentum: false } }).gliding, false, 'off');
    assert.equal(glideOf({ pan: { input, target: viewport, momentum: true } }).gliding, true, 'on, as by default');
    assert.equal(touchAndMouse(undefined, 'mouse').gliding, false, 'a mouse that pans does not glide by default');
    assert.equal(touchAndMouse(undefined, 'touch').gliding, true);
    assert.equal(touchAndMouse({ pointerTypes: ['mouse'] }, 'mouse').gliding, true, 'unless named');
    assert.equal(touchAndMouse({ pointerTypes: ['mouse'] }, 'touch').gliding, false);
    const pan = momentum => ({ pan: { input, target: viewport, momentum } });
    near(glideOf(pan({ timeConstant: 0.5 })).distance, 1200 * 0.5, 1e-6, 'a longer time constant glides further');
    near(glideOf(pan({ maxSpeed: 500 })).distance, 500 * TAU, 1e-6, 'a faster release glides at maxSpeed');
    assert.equal(glideOf(pan({ minSpeed: 2000 })).gliding, false, 'a release slower than minSpeed does not glide');
    assert.equal(glideOf({}, { rest: 150 }).gliding, false, 'a finger held still before it lifts does not glide');
    // A cancelled contact leaves the content where it is.
    const { scroll } = control(context);
    const contact = context.down(50, 90);
    context.drag(contact, 50, 60);
    context.drag(contact, 50, 30);
    input.cancel(contact, 'pointercancel');
    assert.deepEqual([scroll.offset, scroll.gliding], [30, false]);
    scroll.dispose();
    const good = { viewportLength: 100, contentLength: 200 };
    for (const momentum of [
      null,
      'yes',
      1,
      [],
      { timeConstant: 0 },
      { timeConstant: 11 },
      { timeConstant: Number.NaN },
      { maxSpeed: 0 },
      { maxSpeed: -1 },
      { maxSpeed: Infinity },
      { minSpeed: -1 },
      { minSpeed: 9000 },
      { maxSpeed: 100, minSpeed: 101 },
      { pointerTypes: [] },
      { pointerTypes: ['finger'] },
      { pointerTypes: 'touch' }
    ])
      assert.throws(
        () => createScrollControl({ ...good, pan: { input, target: viewport, momentum } }),
        coded('UI_CONTROL_OPTIONS'),
        JSON.stringify(momentum)
      );
    assert.throws(() => createScrollControl({ ...good, onGlideChange: 'yes' }), coded('UI_CONTROL_OPTIONS'));
    const bare = createScrollControl(good);
    assert.equal(bare.gliding, false, 'a control without a pan never glides');
  }));

test('SM07 calls that scroll, the wheel, the thumb, disabling, shorter content and disposal each end a glide', async () =>
  fixture(context => {
    const { input, hover, viewport, make, tick, fling } = context;
    const thumb = make(context.engine.stage, 150, 0, 10, 100);
    const { scroll, glides, offsets } = control(context, {
      wheel: { hover, target: viewport, lineLength: 20 },
      thumb: { input, target: thumb, trackLength: 100 }
    });
    const flung = () => {
      fling();
      tick(0.05);
      assert.equal(scroll.gliding, true);
      return scroll.offset;
    };
    flung();
    assert.equal(scroll.scrollTo(100), true);
    assert.deepEqual([scroll.gliding, scroll.offset], [false, 100], 'scrollTo takes the offset over');
    tick(1);
    assert.equal(scroll.offset, 100);
    let at = flung();
    scroll.scrollBy(0);
    assert.deepEqual([scroll.gliding, scroll.offset], [false, at], 'scrollBy(0) stops it where it is');
    at = flung();
    hover.wheel({
      globalX: 50,
      globalY: 50,
      deltaX: 0,
      deltaY: 1,
      unit: 'line',
      timestamp: context.time.seconds * 1000
    });
    assert.deepEqual([scroll.gliding, scroll.offset], [false, at + 20], 'a turn of the wheel takes over');
    at = flung();
    const contact = context.down(155, 50, 3, 'mouse');
    assert.deepEqual([scroll.gliding, scroll.dragging, scroll.offset], [false, true, at], 'so does the thumb');
    context.up(contact, 155, 50);
    at = flung();
    scroll.setEnabled(false);
    assert.deepEqual([scroll.gliding, scroll.offset], [false, at], 'a disabled view does not glide');
    tick(0.5);
    assert.equal(scroll.offset, at);
    scroll.setEnabled(true);
    scroll.scrollTo(0);
    flung();
    // The content shrinks under the glide: it ends at the new end.
    scroll.setLengths(100, 400);
    tick(1);
    assert.deepEqual([scroll.offset, scroll.gliding], [300, false]);
    scroll.scrollTo(0);
    flung();
    const seen = offsets.length;
    scroll.dispose();
    assert.equal(scroll.gliding, false);
    tick(1);
    assert.equal(offsets.length, seen, 'a disposed view is told nothing more');
    assert.equal(glides.filter(gliding => gliding).length, glides.filter(gliding => !gliding).length);
  }));

test('SM08 a managed list glides after a fling from one of its rows and publishes each offset', async () => {
  const engine = await createEngine({ host: host().adapter }),
    scope = engine.createScope();
  const input = createPointerInput({ engine, scope, width: 200, height: 200 });
  const log = [],
    controls = new Map();
  try {
    const root = createUiRoot({
      engine,
      scope,
      id: 'panel',
      viewport: { width: 100, height: 60 },
      density: 1,
      origin: { x: 10, y: 10 },
      input,
      tree: {
        id: 'list',
        kind: 'virtualList',
        explicitWidth: 100,
        explicitHeight: 60,
        source: {
          revision: 1,
          records: Array.from({ length: 30 }, (_, index) => ({
            key: 'k' + index,
            contentVersion: 0,
            estimatedHeight: 20,
            value: index
          })),
          bind(context) {
            const content = context.scope.use(new DisplayObjectContainer()),
              back = content.addChild(context.scope.use(new Sprite()));
            back.graphics.beginFill(1).drawRect(0, 0, context.width, 20).endFill();
            controls.set(
              context.key,
              createActionControl({ input, target: context.target, onActivate: () => log.push(context.key) })
            );
            return { content, measuredHeight: 20 };
          },
          unbind({ key }) {
            controls.get(key)?.dispose();
            controls.delete(key);
          }
        }
      },
      limits: { overscan: 1, residentCap: 16 }
    });
    const list = root.list('list');
    const commit = async () => {
      for (let round = 0; round < 8; round++) {
        const token = await root.prepare();
        if (token.status !== 'pending') return root.commit(token);
      }
      throw Error('Unstable fixture');
    };
    await commit();
    let publishing = Promise.resolve();
    const scroll = createScrollControl({
      viewportLength: 60,
      contentLength: 600,
      pan: { input, target: list.target },
      onScroll: offset => {
        list.setScrollOffset(offset);
        publishing = publishing.then(commit);
      }
    });
    let seconds = 0;
    engine.advanceTime(0);
    // Up at 800 units a second from the fourth row, a move every 1/60 s for 50 ms, then lifted at once.
    const contact = input.begin({
      pointerId: 1,
      pointerType: 'touch',
      globalX: 50,
      globalY: 65,
      buttons: 1,
      timestamp: 0
    });
    for (let index = 1; index <= 3; index++) {
      seconds = index / 60;
      engine.advanceTime(seconds);
      input.move(contact, { globalX: 50, globalY: 65 - (800 * index) / 60, buttons: 1, timestamp: seconds * 1000 });
      await publishing;
    }
    input.end(contact, { globalX: 50, globalY: 65 - 40, buttons: 0, timestamp: seconds * 1000 });
    const released = scroll.offset;
    near(released, 800 / 30, 1e-9, 'the pan, two moves after the slop');
    assert.equal(scroll.gliding, true);
    while (scroll.gliding) {
      seconds += 1 / 60;
      engine.advanceTime(seconds);
      await publishing;
    }
    await publishing;
    near(scroll.offset - released, 800 * TAU, 1e-6, 'the list glides v·τ');
    assert.equal(list.snapshot().scrollOffset, scroll.offset, 'and shows where the glide landed');
    assert.deepEqual(log, [], 'no row was pressed');
    scroll.dispose();
    root.dispose();
  } finally {
    input.dispose();
    await engine.dispose();
  }
});

test('SM09 a scroll viewport of a game view glides the same way, and a touch catches it without a tap', async () =>
  fixture(async context => {
    const { engine, scope, input, tick, fling, down, up } = context;
    const game = {
      engine,
      surface: { pointer: input, stage: engine.stage, screen: { width: 300, height: 300, scale: 1 } },
      sprite(draw, layer) {
        const sprite = scope.use(new Sprite());
        (layer ?? engine.stage).addChild(sprite);
        return sprite;
      }
    };
    const scrolls = createPlayViewScrolls(game);
    const viewport = scope.use(new Sprite());
    engine.stage.addChild(viewport);
    viewport.hitArea = { x: 0, y: 0, width: 100, height: 100 };
    const panel = scrolls.create(viewport, 0, () => true);
    panel.layout(100, 100, 5000);
    // A part that covers the content, tapped through the input's own tap event.
    const part = game.sprite(undefined, panel.content);
    part.hitArea = { x: 0, y: 0, width: 100, height: 5000 };
    part.touchEnabled = true;
    const taps = [];
    part.on(input.events.tap, () => taps.push('tap'));
    fling();
    const released = panel.offset;
    near(released, 240, 1e-9, 'a game view pans by the whole way the finger went');
    tick(TAU);
    near(panel.offset - released, curve(1200, TAU), 1e-6, 'the glide follows the same curve');
    const caught = panel.offset;
    const contact = down(50, 50);
    up(contact, 50, 50);
    tick(1);
    assert.equal(panel.offset, caught, 'a touch caught it');
    assert.deepEqual(taps, [], 'and tapped nothing');
    const again = down(50, 50, 3);
    up(again, 50, 50);
    assert.deepEqual(taps, ['tap'], 'a tap at rest taps');
    // A second fling lands at v·τ; the game's own scroll call takes a third over.
    fling();
    const second = panel.offset;
    engine.clock.setTimeScale(0);
    tick(0.5);
    assert.equal(panel.offset, second, 'a time scale of 0 holds it');
    engine.clock.setTimeScale(1);
    const end = context.time.seconds + 10;
    while (panel.offset < second + 1200 * TAU - 1e-9 && context.time.seconds < end) tick(1 / 60);
    near(panel.offset - second, 1200 * TAU, 1e-9, 'it lands at v·τ');
    fling();
    tick(0.05);
    panel.scrollTo(0);
    tick(1);
    assert.equal(panel.offset, 0, 'scrollTo stops it');
    panel.dispose();
  }));

test('SM10 a strict consumer compiles against the momentum options and the glide, and its misuses are refused', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/ui-scroll-momentum.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
