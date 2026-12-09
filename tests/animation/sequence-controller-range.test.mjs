// SPDX-License-Identifier: Apache-2.0
// A sequence controller that plays part of its clip: the part named by frames or markers, plays that loop inside it,
// the markers and completion it reports, and seeks, through the built public entries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSequenceController, createSequenceResetSlot } from '@egret/engine/animation';
import { scene, summary, expectCode, egret } from './sequence-controller-fixture.mjs';
import { contentSetup } from './sequence-reset-fixture.mjs';

const profile = 'egret.sequence-control/1';
// Frames of 0.25 seconds start at 0, 0.25, 0.5 and 0.75; the markers sit on those starts and at the end.
const MARKERS = Object.freeze(
  [
    { id: 'a', timeSeconds: 0 },
    { id: 'b', timeSeconds: 0.25 },
    { id: 'c', timeSeconds: 0.5 },
    { id: 'd', timeSeconds: 0.75 },
    { id: 'e', timeSeconds: 1 }
  ].map(Object.freeze)
);
const told = list =>
  list.map(e =>
    e.kind === 'marker'
      ? [e.id, e.playIndex, e.timelineSeconds, e.positionSeconds]
      : ['complete', e.totalPlays, e.timelineSeconds]
  );

test('SR01 SequencePlayer.frameStartSeconds gives where each frame of a clip begins, and the end after the last', async () => {
  const f = await scene({ durations: [0.25, 0.5, 0.125, 0.125] });
  try {
    const { SequencePlayer } = egret;
    assert.deepEqual(
      [0, 1, 2, 3, 4].map(index => SequencePlayer.frameStartSeconds(f.clip, index)),
      [0, 0.25, 0.75, 0.875, 1]
    );
    for (const index of [-1, 5, 1.5, '1', NaN, undefined])
      assert.throws(() => SequencePlayer.frameStartSeconds(f.clip, index), { code: 'SEQ_INPUT_INVALID' });
    for (const clip of [{ ...f.clip }, null, undefined, {}, f.bitmap])
      assert.throws(() => SequencePlayer.frameStartSeconds(clip, 0), { code: 'SEQ_CLIP_INVALID' });
  } finally {
    await f.close();
  }
});

test('SR02 a range of frames takes in both frames it names, and its plays loop inside it', async () => {
  const f = await scene();
  try {
    const c = f.controller({ totalPlays: 'infinite', range: { start: 1, end: 2 } });
    f.engine.advanceTime(0);
    c.start();
    assert.deepEqual(summary(c), [0, 0, 0.25, 1, 'running']);
    const rows = [
      [0.25, [0.25, 0, 0.5, 2, 'running']],
      [0.5, [0.5, 1, 0.25, 1, 'running']],
      [0.875, [0.875, 1, 0.625, 2, 'running']],
      [1.5, [1.5, 3, 0.25, 1, 'running']]
    ];
    for (const [time, row] of rows) {
      f.engine.advanceTime(time);
      assert.deepEqual(summary(c), row, 'at ' + time);
    }
    // One frame is a range too.
    const single = f.controller({ totalPlays: 'infinite', range: { start: 2, end: 2 } }, f.target());
    single.start();
    f.engine.advanceTime(1.625);
    assert.deepEqual(summary(single), [0.125, 0, 0.625, 2, 'running']);
    f.engine.advanceTime(2);
    assert.deepEqual(summary(single), [0.5, 2, 0.5, 2, 'running']);
  } finally {
    await f.close();
  }
});

test('SR03 markers inside a range are told at their place in the clip each play, those outside never; it ends on its last frame', async () => {
  const f = await scene();
  try {
    const seen = [];
    const c = f.controller({
      totalPlays: 2,
      markers: MARKERS,
      range: { start: 'b', end: 'd' },
      onEvent(event) {
        seen.push(event);
      }
    });
    f.engine.advanceTime(0);
    c.start();
    assert.deepEqual(told(seen), [['b', 0, 0, 0.25]]);
    assert.deepEqual(summary(c), [0, 0, 0.25, 1, 'running']);
    f.engine.advanceTime(0.25);
    f.engine.advanceTime(0.5);
    assert.deepEqual(summary(c), [0.5, 1, 0.25, 1, 'running']);
    f.engine.advanceTime(1);
    assert.deepEqual(told(seen), [
      ['b', 0, 0, 0.25],
      ['c', 0, 0.25, 0.5],
      ['d', 0, 0.5, 0.75],
      ['b', 1, 0.5, 0.25],
      ['c', 1, 0.75, 0.5],
      ['d', 1, 1, 0.75],
      ['complete', 2, 1]
    ]);
    // Completed at the end of the range, showing the last frame inside it rather than the frame after it.
    assert.deepEqual(summary(c), [1, 1, 0.75, 2, 'completed']);
    const sample = c.getStatus().lastSample;
    assert.equal(sample.atEnd, false);
    assert.ok(sample.positionSeconds < 0.75 && sample.positionSeconds > 0.5);
    assert.deepEqual(
      seen.map(event => event.sequence),
      [1, 2, 3, 4, 5, 6, 7]
    );
  } finally {
    await f.close();
  }
});

test('SR04 a range that runs to the end of the clip completes on the last frame, as the whole clip does', async () => {
  const f = await scene();
  try {
    const c = f.controller({ range: { start: 2 } });
    f.engine.advanceTime(0);
    c.start();
    assert.deepEqual(summary(c), [0, 0, 0.5, 2, 'running']);
    f.engine.advanceTime(0.5);
    assert.deepEqual(summary(c), [0.5, 0, 1, 3, 'completed']);
    assert.equal(c.getStatus().lastSample.atEnd, true);
  } finally {
    await f.close();
  }
});

test('SR05 seek moves through the plays of the range; a time past its last play is refused and changes nothing', async () => {
  const f = await scene();
  try {
    const c = f.controller({ totalPlays: 3, range: { start: 1, end: 2 } });
    f.engine.advanceTime(0);
    c.start();
    c.seek({ timeSeconds: 0.75 });
    assert.deepEqual(summary(c), [0.75, 1, 0.5, 2, 'running']);
    expectCode(() => c.seek({ timeSeconds: 1.75 }), 'ANIMATION_TIME_LIMIT');
    assert.deepEqual(summary(c), [0.75, 1, 0.5, 2, 'running']);
    c.seek({ timeSeconds: 1.5 });
    assert.deepEqual(summary(c), [1.5, 2, 0.75, 2, 'completed']);
  } finally {
    await f.close();
  }
});

test('SR06 a range is a part of the clip that goes forward: anything else is refused before the bitmap is taken', async () => {
  const f = await scene();
  try {
    for (const range of [
      { start: 2, end: 1 },
      { start: 'b', end: 'b' },
      { start: 'd', end: 'b' },
      { start: 3, end: 'd' },
      { start: 4 },
      { end: 4 },
      { start: -1 },
      { start: 1.5 },
      { start: NaN },
      { start: 'nope' },
      { start: '1' },
      { end: null },
      { first: 0 },
      7,
      null,
      [1, 2]
    ])
      expectCode(() => f.controller({ markers: MARKERS, range }), 'ANIMATION_OPTIONS_INVALID');
    // Nothing was claimed: the same bitmap still takes a controller.
    const c = f.controller({ markers: MARKERS, range: { start: 'a', end: 'e' } });
    assert.equal(c.getStatus().state, 'idle');
  } finally {
    await f.close();
  }
});

test('SR07 a range of the whole clip plays and reports as no range does', async () => {
  const f = await scene();
  try {
    const plain = [],
      whole = [];
    const a = f.controller({ totalPlays: 2, markers: MARKERS, onEvent: e => void plain.push(e) });
    const b = f.controller(
      { totalPlays: 2, markers: MARKERS, range: { start: 0, end: 3 }, onEvent: e => void whole.push(e) },
      f.target()
    );
    f.engine.advanceTime(0);
    a.start();
    b.start();
    for (const time of [0.25, 0.625, 1, 1.375, 2]) {
      f.engine.advanceTime(time);
      assert.deepEqual(summary(b), summary(a), 'at ' + time);
      assert.deepEqual(b.getStatus().lastSample, a.getStatus().lastSample);
    }
    assert.deepEqual(told(whole), told(plain));
    assert.equal(b.getStatus().state, 'completed');
  } finally {
    await f.close();
  }
});

test('SR08 a reset slot gives its successor the range of its playback, and does not carry a ranged controller over', async () => {
  const s = await contentSetup();
  try {
    // The content clip has two frames, of 0.125 and 0.25 seconds.
    const scope = s.engine.createScope(),
      resources = s.engine.createScope(),
      group = s.loader.load(resources, ['e_sequence']);
    await group.ready;
    const container = scope.use(new egret.DisplayObjectContainer());
    s.engine.stage.addChild(container);
    const bitmap = resources.use(new egret.Bitmap(group.getImage('e_page')));
    container.addChild(bitmap);
    const playback = { profile, totalPlays: 'infinite', range: { start: 1, end: 1 } };
    const controller = createSequenceController(s.engine, resources, bitmap, group.getSequence('e_sequence'), playback);
    controller.start();
    s.engine.advanceTime(0);
    assert.equal(controller.getStatus().positionSeconds, 0.125);
    const slot = createSequenceResetSlot(s.engine, scope, container, { version: 'old', bitmap, controller });
    assert.throws(
      () => slot.requestPreserving({ version: 'kept', loader: s.loader, imageId: 'e_page', sequenceId: 'e_sequence' }),
      { code: 'SEQUENCE_RESET_PRESERVE_STATE' }
    );
    const ticket = slot.request({
      policy: 'reset',
      version: 'next',
      loader: s.loader,
      imageId: 'e_page',
      sequenceId: 'e_sequence',
      playback
    });
    await ticket.ready;
    ticket.capture({ width: 8, height: 4, clearColor: 0, clearAlpha: 1, outputAlpha: 'opaque' });
    const active = ticket.commit();
    assert.deepEqual(
      [active.controller.getStatus().state, active.controller.getStatus().positionSeconds],
      ['paused', 0.125]
    );
    active.controller.resume();
    s.engine.advanceTime(0.25);
    s.engine.advanceTime(0.375);
    assert.deepEqual(
      [active.controller.getStatus().playIndex, active.controller.getStatus().positionSeconds],
      [1, 0.25]
    );
  } finally {
    await s.close();
  }
});
