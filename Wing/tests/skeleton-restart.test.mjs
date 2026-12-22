// SPDX-License-Identifier: Apache-2.0
// The pause menu can return directly to the title without passing the end screen's replay button.
import assert from 'node:assert/strict';
import test from 'node:test';

for (const skeleton of [
  {
    name: 'adventure',
    first: 'world',
    progress: { place: 'forest', fight: { foe: 'wolf', hp: 2 }, done: ['wolf'] },
    ...(await import('../server/skeletons/adventure/src/data.ts')),
    ...(await import('../server/skeletons/adventure/src/state.ts')),
    ...(await import('../server/skeletons/adventure/src/scenes/screens.ts'))
  },
  {
    name: 'deduction',
    first: 'scene',
    progress: { examined: ['door'], checks: 2, open: 1, hintsUsed: 1, filled: { suspect: 'A' } },
    ...(await import('../server/skeletons/deduction/src/data.ts')),
    ...(await import('../server/skeletons/deduction/src/state.ts')),
    ...(await import('../server/skeletons/deduction/src/scenes/screens.ts'))
  },
  {
    name: 'management',
    first: 'prepare',
    progress: { day: 4, money: 80, stock: { tea: 3 }, levels: { room: 1 }, served: 4 },
    ...(await import('../server/skeletons/management/src/data.ts')),
    ...(await import('../server/skeletons/management/src/state.ts')),
    ...(await import('../server/skeletons/management/src/scenes/screens.ts'))
  },
  {
    name: 'strategy',
    first: 'map',
    progress: { turn: 8, selected: 'city', battle: { from: 'city' } },
    ...(await import('../server/skeletons/strategy/src/data.ts')),
    ...(await import('../server/skeletons/strategy/src/state.ts')),
    ...(await import('../server/skeletons/strategy/src/scenes/title.ts'))
  },
  {
    name: 'romance',
    first: 'day',
    progress: { day: 3, bag: ['book'], actions: 8, affection: { lin: 30 }, talks: 1 },
    ...(await import('../server/skeletons/romance/src/data.ts')),
    ...(await import('../server/skeletons/romance/src/state.ts')),
    ...(await import('../server/skeletons/romance/src/scenes/screens.ts'))
  },
  {
    name: 'action3d',
    first: 'arena',
    progress: { wave: 2, score: 100, hp: 1, defeated: 3 },
    ...(await import('../server/skeletons/action3d/src/data.ts')),
    ...(await import('../server/skeletons/action3d/src/state.ts')),
    ...(await import('../server/skeletons/action3d/src/scenes/screens.ts'))
  },
  {
    name: 'strategy3d',
    first: 'map',
    progress: { turn: 6, selected: 'city', battle: { from: 'city' } },
    ...(await import('../server/skeletons/strategy3d/src/data.ts')),
    ...(await import('../server/skeletons/strategy3d/src/state.ts')),
    ...(await import('../server/skeletons/strategy3d/src/scenes/title.ts'))
  }
]) {
  test(`${skeleton.name} starts fresh when returning to the title mid-game`, () => {
    let title;
    let current;
    let press;
    const wing = {
      tune: (_key, value) => value,
      table: (_key, rows) => structuredClone(rows),
      scenes: {
        register(name, scene) {
          if (name === 'title') title = scene;
        },
        goto(name) {
          current = name;
        }
      }
    };
    const game = {
      text() {},
      rect() {},
      look() {},
      ground() {},
      follow() {},
      sfx: { play() {} },
      button(_label, _style, action) {
        press = action;
      }
    };
    const start = () => {
      current = 'title';
      title.setup(game, wing);
      press();
      assert.equal(current, skeleton.first);
    };
    skeleton.loadData(wing);
    const register = skeleton.registerTitle ?? skeleton.registerScreens;
    register(wing);
    start();
    const { state } = skeleton;
    const fresh = structuredClone(state);
    Object.assign(state, skeleton.progress);
    if (state.regions) state.regions[0].troops = 800;
    if (state.record) {
      state.record.endings.push('lin');
      fresh.record = { plays: 2, endings: ['lin'] };
    }
    start();
    assert.deepEqual(state, fresh);
  });
}
