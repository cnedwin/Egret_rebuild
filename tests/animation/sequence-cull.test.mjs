// SPDX-License-Identifier: Apache-2.0
// Culling of 2D sequence controllers, through the built public entries: a controller whose bitmap cannot be seen
// moves its time on, tells its markers and completion on time, and leaves the bitmap's frame until it can be seen
// again; what "seen" means; a view shared by many controllers and set again; status, refusals, a RESET successor;
// and culling off by default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createSequenceController, createSequenceCullView, createSequenceResetSlot } from '@egret/engine/animation';
import { scene, expectCode, egret } from './sequence-controller-fixture.mjs';
import { contentSetup } from './sequence-reset-fixture.mjs';

// The fixture's clip has four frames of 0.25 seconds; its bitmaps are 1 by 1 and start at the stage's origin.
const VIEW = Object.freeze({ x: 0, y: 0, width: 100, height: 100 });
const MARKERS = Object.freeze(
  [
    { id: 'a', timeSeconds: 0.25 },
    { id: 'b', timeSeconds: 0.5 },
    { id: 'c', timeSeconds: 0.75 }
  ].map(Object.freeze)
);
const told = list =>
  list.map(e =>
    e.kind === 'marker'
      ? [e.id, e.playIndex, e.timelineSeconds, e.clockTickId]
      : ['complete', e.timelineSeconds, e.clockTickId]
  );
/** The frame a bitmap shows, read from its crop: the fixture's frames are one unit wide, side by side. */
const shown = bitmap => bitmap.sourceRect.x;

test('SC01 a culled controller moves its time on and tells its markers and completion on time; its frame waits', async () => {
  const f = await scene();
  try {
    const culledEvents = [],
      plainEvents = [];
    const culled = f.controller({
      markers: MARKERS,
      onEvent: e => void culledEvents.push(e),
      cull: createSequenceCullView(VIEW)
    });
    const twin = f.target();
    const plain = f.controller({ markers: MARKERS, onEvent: e => void plainEvents.push(e) }, twin);
    f.engine.advanceTime(0);
    culled.start();
    plain.start();
    assert.equal(shown(f.bitmap), 0);
    // Off the view to the right: the next ticks move time and leave frame 0.
    f.bitmap.x = 500;
    f.engine.advanceTime(0.375);
    let status = culled.getStatus();
    assert.deepEqual(
      [status.elapsedSeconds, status.positionSeconds, status.culled, status.lastSample.frameIndex, shown(f.bitmap)],
      [0.375, 0.375, true, 0, 0]
    );
    assert.equal(shown(twin), 1, 'the twin in view shows frame 1');
    f.engine.advanceTime(0.625);
    assert.deepEqual([culled.getStatus().culled, shown(f.bitmap), shown(twin)], [true, 0, 2]);
    assert.deepEqual(told(culledEvents), told(plainEvents), 'the markers are told at the same ticks and times');
    assert.deepEqual(told(culledEvents), [
      ['a', 0, 0.25, 1],
      ['b', 0, 0.5, 2]
    ]);
    // Back in view, the next tick shows the frame of the place reached.
    f.bitmap.x = 50;
    f.engine.advanceTime(0.6875);
    status = culled.getStatus();
    assert.deepEqual([status.culled, status.lastSample.frameIndex, shown(f.bitmap)], [false, 2, 2]);
    // Out again, it tells its last marker and completes on time, and shows the frame it ends on.
    f.bitmap.x = -500;
    f.engine.advanceTime(0.8125);
    assert.deepEqual([culled.getStatus().culled, shown(f.bitmap)], [true, 2]);
    f.engine.advanceTime(1.25);
    assert.equal(culled.getStatus().state, 'completed');
    assert.equal(shown(f.bitmap), 3, 'a completion always shows the frame it ends on');
    assert.deepEqual(told(culledEvents), told(plainEvents));
    assert.deepEqual(told(culledEvents).slice(-2), [
      ['c', 0, 0.75, 4],
      ['complete', 1, 5]
    ]);
  } finally {
    await f.close();
  }
});

test('SC02 a bitmap cannot be seen when it or a container above it is hidden, it is off the stage, or it misses the view', async () => {
  const f = await scene();
  try {
    const view = createSequenceCullView(VIEW);
    const c = f.controller({ totalPlays: 'infinite', cull: view });
    f.engine.advanceTime(0);
    c.start();
    let time = 0;
    /** One tick of 0.25 seconds: whether it was culled and the frame the bitmap shows after it. */
    const step = () => {
      time += 0.25;
      f.engine.advanceTime(time);
      return [c.getStatus().culled, shown(f.bitmap)];
    };
    assert.deepEqual(step(), [false, 1], 'in view');
    f.bitmap.visible = false;
    assert.deepEqual(step(), [true, 1], 'hidden itself');
    f.bitmap.visible = true;
    assert.deepEqual(step(), [false, 3], 'shown again: the frame of the place reached');
    const box = f.scope.use(new egret.DisplayObjectContainer());
    f.engine.stage.addChild(box);
    box.addChild(f.bitmap);
    box.visible = false;
    assert.deepEqual(step(), [true, 3], 'in a hidden container');
    box.visible = true;
    box.removeChild(f.bitmap);
    assert.deepEqual(step(), [true, 3], 'on no stage');
    box.addChild(f.bitmap);
    // A container moved as a camera moves a world: the bitmap's place on the stage is what counts.
    box.x = -10;
    assert.deepEqual(step(), [true, 3], 'carried off the view by its container');
    view.set(VIEW, 10);
    assert.deepEqual(step(), [false, 3], 'a margin of 10 takes it in, its right edge at x = -9');
    box.x = -0.5;
    view.set(VIEW);
    assert.deepEqual(step(), [false, 0], 'half in view is in view');
    box.scaleX = 4;
    box.x = 101;
    assert.deepEqual(step(), [true, 0], 'scaled and moved past the right edge');
    box.x = 100;
    assert.deepEqual(step(), [false, 2], 'touching the edge is in view');
    box.x = 200;
    view.set(undefined);
    assert.deepEqual(step(), [false, 3], 'a view set to undefined culls nothing');
  } finally {
    await f.close();
  }
});

test('SC03 one view serves many controllers; set again, as after a resize, it reaches each at its next tick', async () => {
  const f = await scene();
  try {
    const view = createSequenceCullView();
    assert.deepEqual([view.view, view.margin], [undefined, 0], 'a view made empty culls nothing');
    const bitmaps = [f.bitmap, f.target(), f.target()];
    bitmaps.forEach((bitmap, index) => (bitmap.x = 150 + index * 100));
    const controllers = bitmaps.map(bitmap => f.controller({ totalPlays: 'infinite', cull: view }, bitmap));
    f.engine.advanceTime(0);
    for (const controller of controllers) controller.start();
    f.engine.advanceTime(0.25);
    assert.deepEqual(
      controllers.map(c => c.getStatus().culled),
      [false, false, false]
    );
    view.set({ x: 0, y: 0, width: 200, height: 100 }, 60);
    assert.deepEqual([view.view, view.margin], [{ x: 0, y: 0, width: 200, height: 100 }, 60]);
    assert.ok(Object.isFrozen(view.view), 'the view read back is a frozen copy');
    f.engine.advanceTime(0.5);
    assert.deepEqual(
      controllers.map(c => [c.getStatus().culled, shown(bitmaps[controllers.indexOf(c)])]),
      [
        [false, 2],
        [false, 2],
        [true, 1]
      ],
      'the third, at x = 350, is past the widened view, which ends at 260'
    );
    view.set({ x: 0, y: 0, width: 400, height: 100 });
    f.engine.advanceTime(0.75);
    assert.deepEqual(
      controllers.map(c => [c.getStatus().culled, shown(bitmaps[controllers.indexOf(c)])]),
      [
        [false, 3],
        [false, 3],
        [false, 3]
      ]
    );
    // A view is judged at each tick: a refused change leaves it as it was.
    expectCode(() => view.set({ x: 0, y: 0, width: 0, height: 1 }), 'ANIMATION_OPTIONS_INVALID');
    assert.deepEqual(view.view, { x: 0, y: 0, width: 400, height: 100 });
    const get = Object.getOwnPropertyDescriptor(view, 'view').get;
    expectCode(() => get.call({}), 'ANIMATION_OPTIONS_INVALID');
    expectCode(() => view.set.call(Object.create(view), VIEW), 'ANIMATION_OPTIONS_INVALID');
    assert.ok(Object.isFrozen(view));
  } finally {
    await f.close();
  }
});

test('SC04 culling is off unless asked for: a controller off the view updates its frame every tick', async () => {
  const f = await scene();
  try {
    const c = f.controller({ totalPlays: 'infinite' });
    f.bitmap.x = 1000;
    f.bitmap.visible = false;
    f.engine.advanceTime(0);
    c.start();
    f.engine.advanceTime(0.5);
    assert.deepEqual([c.getStatus().culled, shown(f.bitmap)], [false, 2]);
  } finally {
    await f.close();
  }
});

test('SC05 commands show the place reached; a paused tick has no frame to leave', async () => {
  const f = await scene();
  try {
    const c = f.controller({ totalPlays: 'infinite', cull: createSequenceCullView(VIEW, 5) });
    f.engine.advanceTime(0);
    c.start();
    f.bitmap.y = -50;
    f.engine.advanceTime(0.375);
    assert.deepEqual([c.getStatus().culled, shown(f.bitmap)], [true, 0]);
    c.seek({ timeSeconds: 0.625 });
    assert.equal(shown(f.bitmap), 2, 'a seek shows its place');
    f.engine.advanceTime(0.5);
    assert.deepEqual([c.getStatus().culled, c.getStatus().positionSeconds, shown(f.bitmap)], [true, 0.75, 2]);
    c.pause();
    assert.equal(shown(f.bitmap), 3, 'a pause shows the place it stops at');
    f.engine.advanceTime(1);
    assert.equal(c.getStatus().culled, false, 'a paused tick has no frame to leave');
    c.resume();
    f.bitmap.y = 0;
    f.engine.advanceTime(1.25);
    assert.deepEqual([c.getStatus().culled, shown(f.bitmap)], [false, 0]);
  } finally {
    await f.close();
  }
});

test('SC06 views and options that are not sound are refused, and no getter runs', async () => {
  const f = await scene();
  try {
    let reads = 0;
    const getter = Object.defineProperty({ y: 0, width: 1, height: 1 }, 'x', {
      enumerable: true,
      get() {
        reads++;
        return 0;
      }
    });
    for (const [view, margin] of [
      [null, 0],
      [1, 0],
      [{}, 0],
      [[0, 0, 1, 1], 0],
      [{ ...VIEW, width: 0 }, 0],
      [{ ...VIEW, height: -1 }, 0],
      [{ ...VIEW, x: Infinity }, 0],
      [{ ...VIEW, y: '0' }, 0],
      [{ ...VIEW, x: 2e9 }, 0],
      [{ ...VIEW, depth: 1 }, 0],
      [getter, 0],
      [VIEW, -1],
      [VIEW, Number.NaN],
      [VIEW, 2e9],
      [VIEW, '1'],
      [VIEW, null]
    ])
      expectCode(() => createSequenceCullView(view, margin), 'ANIMATION_OPTIONS_INVALID');
    assert.equal(reads, 0, 'a view is read from its own data fields alone');
    // Only a view made by createSequenceCullView culls; a lookalike is refused before the bitmap is claimed.
    const real = createSequenceCullView(VIEW);
    for (const cull of [{ view: VIEW }, VIEW, { ...real }, Object.create(real), null, 1])
      expectCode(() => f.controller({ cull }), 'ANIMATION_OPTIONS_INVALID');
    const c = f.controller({ cull: real });
    assert.equal(c.getStatus().culled, false);
  } finally {
    await f.close();
  }
});

test('SC07 a RESET successor culls against the view of its own playback', async () => {
  const s = await contentSetup();
  try {
    const profile = 'egret.sequence-control/1';
    const scope = s.engine.createScope(),
      resources = s.engine.createScope(),
      group = s.loader.load(resources, ['e_sequence']);
    await group.ready;
    const container = scope.use(new egret.DisplayObjectContainer());
    s.engine.stage.addChild(container);
    const bitmap = resources.use(new egret.Bitmap(group.getImage('e_page')));
    container.addChild(bitmap);
    const controller = createSequenceController(s.engine, resources, bitmap, group.getSequence('e_sequence'), {
      profile,
      totalPlays: 'infinite'
    });
    controller.start();
    s.engine.advanceTime(0);
    const slot = createSequenceResetSlot(s.engine, scope, container, { version: 'old', bitmap, controller });
    const ticket = slot.request({
      policy: 'reset',
      version: 'next',
      loader: s.loader,
      imageId: 'e_page',
      sequenceId: 'e_sequence',
      playback: { profile, totalPlays: 'infinite', cull: createSequenceCullView(VIEW) }
    });
    await ticket.ready;
    ticket.capture({ width: 8, height: 4, clearColor: 0, clearAlpha: 1, outputAlpha: 'opaque' });
    const active = ticket.commit();
    active.controller.resume();
    container.visible = false;
    s.engine.advanceTime(0.25);
    assert.equal(active.controller.getStatus().culled, true);
    container.visible = true;
    s.engine.advanceTime(0.375);
    assert.equal(active.controller.getStatus().culled, false);
  } finally {
    await s.close();
  }
});

test('SC08 a strict consumer compiles against the cull view, the option and the status, and their misuses are refused', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/sequence-cull.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
