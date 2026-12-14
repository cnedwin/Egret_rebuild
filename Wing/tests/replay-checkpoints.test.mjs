// SPDX-License-Identifier: Apache-2.0
// Exercise the stage controller and public Wing setup with a test-owned 3D host and screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wingPlay3d } from '../public/runtime/wing-sdk.mjs';

async function stage(t, { adapter = true, exported = false } = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  });
  const messages = [],
    state = { pos: 0 },
    displayed = [];
  let host,
    draws = 0,
    finished = 0,
    record,
    changed = false;
  const game = {
    pointer: { x: 0, y: 0, down: false },
    sfx: { play() {} },
    time: 0,
    timeScale: 1,
    keys: {
      down: k => ['e', 'l', 'u', 'pad:l1'].includes(k),
      pressed: k => k === 'l',
      released: k => k === 'u',
      axis: () => ({ x: 1, y: 0 }),
      look: () => ({ x: 0.25, y: -0.5 }),
      gamepad: () => ({ standard: true, id: 'private' })
    },
    restart() {
      throw Error('replay must not restart the player');
    }
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener() {},
    parent: { postMessage: m => messages.push(m) },
    __WING_STANDALONE_EGRET__: true,
    ...(exported ? { __WING_INLINE_BOOT__: {} } : {}),
    Egret: {
      async play3d(options) {
        host = options;
        await options.setup(game);
        return game;
      }
    }
  };
  const hooks = {
    id: 'test/v1',
    stepSeconds: 1 / 60,
    capture(copy) {
      return copy?.board ?? state;
    },
    restore(data) {
      return { board: data };
    },
    advance({ board }, intent) {
      board.pos += intent.delta + (changed ? 1 : 0);
      return board.pos;
    },
    draw({ board }, dt, value) {
      assert.equal(value, board.pos);
      assert.equal(dt, 1 / 60);
      draws++;
      displayed.push(board.pos);
    },
    finish() {
      finished++;
    }
  };
  await wingPlay3d({
    async setup(g, w) {
      w.scenes.register('play', {
        setup() {
          if (adapter) record = w.replay?.bind(hooks);
        }
      });
      w.scenes.register('home', {});
      await w.scenes.start('play', g);
    },
    update() {
      const intent = { delta: 2 };
      record?.(intent);
      state.pos += intent.delta;
      intent.delta = 17;
    }
  });
  const ctrl = window.__wingController;
  const play = (frames, dt = 1 / 60) => {
    for (let i = 0; i < frames; i++) host.update(dt);
  };
  return {
    ctrl,
    play,
    state,
    displayed,
    hooks,
    messages,
    get draws() {
      return draws;
    },
    get finished() {
      return finished;
    },
    change() {
      changed = true;
    },
    host,
    game
  };
}

test('recent inputs include the guard, skill, item, routed pad buttons and look axes', async t => {
  const { ctrl, play } = await stage(t);
  play(1);
  const input = ctrl.runtime.currentRunInputs[0];
  assert.deepEqual([...input.held].sort(), ['e', 'l', 'pad:l1', 'u']);
  assert.deepEqual(input.pressed, ['l']);
  assert.deepEqual(input.released, ['u']);
  assert.deepEqual([input.lx, input.ly], [0.25, -0.5]);
  assert.ok(!JSON.stringify(input).includes('private'));
});

test('a partial checkpoint replays fixed actions on a private board, leaving the paused round intact', async t => {
  const s = await stage(t);
  s.play(337);
  s.ctrl.setPaused(true);
  const { replay } = await s.ctrl.captureNow();
  assert.equal(replay.actions.length - replay.skip, 300);
  assert.equal(replay.expected.pos, 674);
  assert.equal(s.ctrl.runtime.round, 1);
  await s.ctrl.replayRecentInputs(5, replay);
  assert.equal(s.ctrl.runtime.replaying, true);
  s.play(601, 1 / 120);
  assert.equal(s.displayed[0], 76);
  assert.equal(s.displayed.at(-1), 674);
  assert.equal(s.draws, 300);
  assert.equal(s.finished, 1);
  assert.equal(s.state.pos, 674);
  assert.equal(s.ctrl.runtime.replaying, false);
  assert.equal(s.ctrl.runtime.pausedByStudio, true);
  assert.equal(s.ctrl.runtime.round, 1);
  assert.equal(s.messages.find(m => m.type === 'replay-finished').matched, true);
  assert.equal(s.ctrl.runtime.currentRunInputs.length, 337);
  s.change();
  await s.ctrl.replayRecentInputs(5, replay);
  s.play(301);
  assert.equal(s.messages.filter(m => m.type === 'replay-finished').at(-1).matched, false);
  assert.equal(s.state.pos, 674);
});

test('a stale, damaged, oversized or raw-input-only clip cannot change the current round', async t => {
  const s = await stage(t);
  s.play(20);
  const { replay } = await s.ctrl.captureNow();
  assert.ok(replay);
  const bad = [
    [],
    { ...replay, projectId: 'other' },
    { ...replay, id: 'other' },
    { ...replay, scene: 'other' },
    { ...replay, version: 2 },
    { ...replay, stepSeconds: 1 / 30 },
    { ...replay, skip: -1 },
    { ...replay, actions: [{}], skip: 1 },
    { ...replay, actions: [null] },
    { ...replay, checkpoint: { pos: NaN } },
    { ...replay, checkpoint: { junk: '水'.repeat(190000) } },
    { ...replay, actions: Array(901).fill({ delta: 1 }) }
  ];
  for (const clip of bad) {
    assert.equal(await s.ctrl.replayRecentInputs(5, clip), null);
    assert.equal(s.ctrl.runtime.replaying, false);
  }
  assert.equal(s.messages.filter(m => m.type === 'replay-unavailable').length, bad.length);
  assert.equal(s.draws, 0);
  assert.equal(s.state.pos, 40);
  s.hooks.draw = () => {
    throw Error('bad frame');
  };
  await s.ctrl.replayRecentInputs(5, replay);
  s.play(1);
  assert.equal(s.finished, 1);
  assert.equal(s.ctrl.runtime.replaying, false);
  assert.equal(s.messages.at(-1).type, 'replay-unavailable');
  s.play(1);
  assert.equal(s.state.pos, 42);
});

test('cancellation, setup and teardown do not retain an adapter or drift the live board', async t => {
  const s = await stage(t);
  s.play(1100);
  const { replay } = await s.ctrl.captureNow();
  assert.equal(replay.actions.length - replay.skip, 300);
  await s.ctrl.replayRecentInputs(5);
  s.play(4);
  s.ctrl.setPaused(true);
  assert.equal(s.finished, 1);
  assert.equal(s.ctrl.runtime.replaying, false);
  assert.equal(s.state.pos, 2200);
  await s.ctrl.replayRecentInputs(5, replay);
  s.play(2);
  await s.host.setup(s.game);
  assert.equal(s.finished, 2);
  assert.equal((await s.ctrl.captureNow()).replay, null);
  assert.equal(s.ctrl.runtime.replaying, false);
});

for (const config of [{ adapter: false }, { exported: true }]) {
  test('a game without stage checkpoints never replays into live progress ' + JSON.stringify(config), async t => {
    const s = await stage(t, config);
    s.play(4);
    assert.equal((await s.ctrl.captureNow()).replay, null);
    assert.equal(await s.ctrl.replayRecentInputs(), null);
    assert.equal(s.ctrl.runtime.replaying, false);
    assert.equal(s.ctrl.runtime.round, 1);
    assert.equal(s.messages.at(-1).type, 'replay-unavailable');
    s.play(1);
    assert.equal(s.state.pos, 10);
  });
}

test('a broken recording restarts at the next valid checkpoint and a failed prefix releases its copy', async t => {
  const s = await stage(t);
  s.play(2);
  s.state.pos = Infinity;
  s.play(59);
  assert.equal((await s.ctrl.captureNow()).replay, null);
  s.state.pos = 0;
  s.play(63);
  const { replay } = await s.ctrl.captureNow();
  assert.equal(replay.actions.length, 63);
  s.hooks.advance = () => {
    throw Error('bad prefix');
  };
  assert.equal(await s.ctrl.replayRecentInputs(1, { ...replay, skip: 3 }), null);
  assert.equal(s.finished, 1);
  assert.equal(s.ctrl.runtime.replaying, false);
  assert.equal(s.state.pos, 126);
});

test('rule comparison ignores save property order and respects exact numeric values', async t => {
  const s = await stage(t);
  s.hooks.capture = board =>
    board ? { pos: board.board.pos, items: [{ id: 1 }] } : { items: [{ id: 1 }], pos: s.state.pos };
  s.play(2);
  const { replay } = await s.ctrl.captureNow();
  for (const drift of [0, 0.00000001]) {
    replay.expected.pos += drift;
    await s.ctrl.replayRecentInputs(5, replay);
    s.play(3);
    assert.equal(s.messages.filter(m => m.type === 'replay-finished').at(-1).matched, !drift);
  }
});
