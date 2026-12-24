// SPDX-License-Identifier: Apache-2.0
// The kit that `egret-migrate rewrite` puts into every project it begins: motions, timers and clips on a genuine engine.
// tests/fixtures/egret5-motion.json holds what Egret 5.4.1 showed after every frame for the same programs, measured in
// a browser under a controlled clock. The copies that are run read a page clock and a timer of this file's own; no global
// is changed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  measured = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/egret5-motion.json'), 'utf8'));

// A project in small: the files of the kit, and the entries that `@egret/2d` is made of under that name.
const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-kit-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
const put = (name, text) => {
  fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
  fs.writeFileSync(path.join(project, name), text);
};
put('package.json', '{ "type": "module" }');
put('node_modules/@egret/2d/package.json', '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }');
put(
  'node_modules/@egret/2d/index.mjs',
  ['@egret/engine', '@egret/engine/bitmapfont']
    .map(entry => `export * from ${JSON.stringify(import.meta.resolve(entry))};\n`)
    .join('')
);
put(
  'page-clock.mjs',
  `/** What the page's clock says. */
export const page = { now: 0 };
export const performance = { now: () => page.now };
/** What was thrown where nothing catches it. */
export const uncaught = [];
export const setTimeout = run => {
  try {
    run();
  } catch (error) {
    uncaught.push(error.message);
  }
};
`
);
for (const name of ['motion.ts', 'picture.ts'])
  put(
    name,
    `import { performance, setTimeout } from './page-clock.mjs';\n${fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit', name), 'utf8')}`
  );
const { move, stopMoves, repeat, clip, holdTime } = await import(pathToFileURL(path.join(project, 'motion.ts')).href),
  { uncaught, page } = await import(pathToFileURL(path.join(project, 'page-clock.mjs')).href);

/** A game as far as motions need one: a genuine engine, its scope and a layer, stepped at 60 frames a second. */
async function play(run) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    ui = scope.use(new egret.Sprite());
  engine.stage.addChild(ui);
  engine.advanceTime(0);
  let count = 0,
    begun = 0;
  const game = {
    engine,
    scope,
    ui,
    get time() {
      return engine.clock.elapsedSeconds - begun;
    }
  };
  /** Goes on by a frame, as the page does. */
  const frame = () => engine.advanceTime(++count / 60);
  const texture = egret.createTexture(
      egret.createImageData2D({ width: 24, height: 8, pixels: new Uint8Array(24 * 8 * 4) })
    ),
    type = egret.createAssetType('kit-sheet', egret.isTexture);
  engine.assets.register(type, { load: async () => texture, dispose: value => value.dispose() });
  const art = scope.use(await engine.assets.acquire(egret.createAssetRef(type, 'sheet')));
  try {
    await run({ game, frame, art, restart: () => (begun = engine.clock.elapsedSeconds) });
  } finally {
    await engine.dispose();
  }
}
const steps = (list, act) =>
  list.map(step =>
    step.to
      ? { to: step.to, seconds: step.ms / 1000, ...(step.ease && { ease: step.ease }) }
      : step.wait !== undefined
        ? { wait: step.wait / 1000 }
        : step.set
          ? { set: step.set }
          : { call: () => act(step) }
  );

test('RK01 a motion shows the values of Egret 5 after every frame, and calls find them', async () => {
  await play(async ({ game, frame }) => {
    let now = 0;
    const rows = Object.entries(measured.moves).map(([name, program]) => {
      const thing = { ...program.from },
        calls = [];
      const act = ({ call, does }) => {
        calls.push(`${call}@${now}:${Math.round(thing.x * 100) / 100}`);
        if (does?.stop) stopMoves(game, thing);
        if (does?.change) Object.assign(thing, does.change);
        if (does?.begin) move(game, thing, [{ to: does.begin[0], seconds: does.begin[1] / 1000 }]);
      };
      move(game, thing, steps(program.steps, act), { loop: program.loop === true });
      return { name, program, thing, calls, shown: [] };
    });
    for (now = 1; now <= 60; now++) {
      frame();
      for (const { program, thing, shown } of rows) {
        shown.push(Object.keys(program.from).map(key => Math.round(thing[key] * 1e6) / 1e6));
        if (program.meddle?.[now]) Object.assign(thing, program.meddle[now]);
      }
    }
    for (const { name, program, calls, shown } of rows) {
      const { frames } = program;
      assert.deepEqual(shown.slice(0, frames.length), frames, name);
      assert.deepEqual(
        calls.filter(one => Number(/@(\d+)/.exec(one)[1]) <= frames.length),
        program.calls,
        name
      );
      // What came to its end stays there. Only a loop goes on.
      if (!program.loop) assert.deepEqual(shown.at(-1), frames.at(-1), name);
    }
  });
});

test('RK02 a timer rings in the frame in which the Timer of Egret 5 does', async () => {
  await play(async ({ game, frame }) => {
    const rang = new Map();
    let now = 0;
    for (const [milliseconds] of measured.timers)
      repeat(game, { seconds: milliseconds / 1000, times: 1, call: () => rang.set(milliseconds, now) });
    for (now = 1; now <= 124; now++) frame();
    assert.deepEqual(
      [...rang].sort(([a], [b]) => a - b),
      measured.timers
    );
  });
});

test('RK03 a timer counts its calls, goes on for ever without a number, and ends with what it belongs to', async () => {
  await play(async ({ game, frame }) => {
    const heard = { three: [], ever: [], none: [], owned: [], stopped: [] },
      owner = game.scope.use(new egret.Sprite());
    game.ui.addChild(owner);
    repeat(game, { seconds: 0.05, times: 3, call: count => heard.three.push(count) });
    repeat(game, { seconds: 0.05, call: count => heard.ever.push(count) });
    // As the Timer of Egret 5: no number of times at all.
    repeat(game, { seconds: 0.05, times: 0, call: count => heard.none.push(count) });
    repeat(game, { seconds: 0.05, owner, call: count => heard.owned.push(count) });
    const stop = repeat(game, { seconds: 0.05, call: count => heard.stopped.push(count) });
    for (let i = 0; i < 6; i++) frame();
    owner.dispose();
    stop();
    for (let i = 0; i < 9; i++) frame();
    assert.deepEqual(heard, {
      three: [1, 2, 3],
      ever: [1, 2, 3, 4, 5],
      none: [1, 2, 3, 4, 5],
      owned: [1, 2],
      stopped: [1, 2]
    });
  });
});

test('RK04 a motion is held, stopped and replaced, and ends when its thing is removed', async () => {
  await play(async ({ game, frame }) => {
    const node = game.scope.use(new egret.Sprite());
    game.ui.addChild(node);
    const run = move(game, node, [{ to: { x: 60 }, seconds: 1 }]);
    frame();
    frame();
    frame();
    assert.equal(node.x, 3);
    run.paused = true;
    frame();
    assert.deepEqual([node.x, run.moving, run.paused], [3, true, true]);
    run.paused = false;
    frame();
    frame();
    frame();
    assert.equal(node.x, 6);
    // Another motion of the same thing takes the place of the first; what only belongs to the thing goes on.
    const other = { width: 0 },
      belongs = move(game, other, [{ to: { width: 60 }, seconds: 1 }], { owner: node }),
      next = move(game, node, [{ to: { y: 60 }, seconds: 1 }], { replace: true });
    frame();
    frame();
    frame();
    assert.deepEqual([node.x, node.y, other.width], [6, 3, 3]);
    assert.deepEqual([run.moving, belongs.moving, next.moving], [false, true, true]);
    stopMoves(game, node);
    assert.deepEqual([belongs.moving, next.moving], [false, false]);
    const last = move(game, node, [{ to: { x: 60 }, seconds: 1 }]);
    node.dispose();
    frame();
    assert.equal(last.moving, false, 'a removed node is written no more');
  });
});

test('RK05 what hears of a motion may remove its thing, whatever comes next', async () => {
  await play(async ({ game, frame }) => {
    for (const then of [{ set: { x: 1 } }, { call: () => assert.fail('it goes on after its thing is gone') }]) {
      const node = game.scope.use(new egret.Sprite());
      game.ui.addChild(node);
      const run = move(game, node, [{ to: { x: 100 }, seconds: 0.05 }, then, { to: { x: 0 }, seconds: 0.05 }], {
        onChange: () => {
          if (node.x === 100) node.dispose();
        }
      });
      for (let i = 0; i < 9; i++) frame();
      assert.deepEqual([node.isDisposed, run.moving], [true, false]);
    }
  });
});

test('RK06 a restart of the game calls motions and timers off', async () => {
  await play(async ({ game, frame, restart }) => {
    const thing = { x: 0 };
    let calls = 0;
    move(game, thing, [{ to: { x: 60 }, seconds: 1 }]);
    repeat(game, { seconds: 0.05, call: () => calls++ });
    for (let i = 0; i < 6; i++) frame();
    assert.deepEqual([thing.x, calls], [6, 2]);
    restart();
    for (let i = 0; i < 9; i++) frame();
    assert.deepEqual([thing.x, calls], [6, 2]);
    // What is begun after it moves as before.
    move(game, thing, [{ to: { x: 66 }, seconds: 1 }]);
    for (let i = 0; i < 3; i++) frame();
    assert.equal(thing.x, 9);
  });
});

test('RK07 a clip shows the frames of Egret 5 and tells of the same marks, laps and ends', async () => {
  await play(async ({ game, frame, art }) => {
    let now = 0;
    const rows = Object.entries(measured.clips).map(([name, { start, later, frames, said }]) => {
      const heard = [],
        shown = clip(game, {
          file: measured.clip,
          name: 'made',
          art,
          onLabel: label => heard.push(`label ${label}@${now}`),
          onLap: () => heard.push(`lap@${now}`),
          onEnd: () => heard.push(`complete@${now}`)
        }),
        act = ([what, value, times] = []) => {
          if (what === 'play') shown.play(value, times);
          else if (what === 'stop') shown.stop(value);
          else if (what === 'rate') shown.rate = value;
          else if (what === 'on') shown.play();
        };
      heard.length = 0;
      act(start);
      act(later?.[0]);
      return { name, shown, act, later, frames, said, heard, seen: [shown.frame] };
    });
    for (now = 1; now <= 24; now++) {
      frame();
      for (const { shown, act, later, seen } of rows) {
        seen.push(shown.frame);
        act(later?.[now]);
      }
    }
    for (const { name, frames, said, heard, seen } of rows) {
      assert.deepEqual(seen, frames, name);
      assert.deepEqual(heard, said, name);
    }
    // Without a number a clip plays once, as in Egret 5; a label that it does not have is a mistake of the caller.
    const once = clip(game, { file: measured.clip, name: 'made', art });
    once.play(1);
    for (let i = 0; i < 60; i++) frame();
    assert.deepEqual([once.frame, once.frames], [6, 6]);
    assert.throws(() => once.play('no such label'), /no label no such label/);
  });
});

// Break caught: one error in what a motion or a timer calls, with which Egret 5 went on, stopping the whole game.
test('RK08 an error in what the game gave is thrown to the page, and the motion and the game go on', async () => {
  await play(async ({ game, frame, art }) => {
    const wrong = what => () => {
        throw new Error(what);
      },
      box = {
        x: 0,
        seen: 0,
        set tint(_value) {
          throw new Error('set');
        }
      },
      told = [];
    move(game, box, [
      { call: wrong('call') },
      { to: { x: 30 }, seconds: 0.1 },
      { set: { tint: 1 } },
      { call: () => told.push('end') }
    ]);
    move(game, { y: 0 }, [{ to: { y: 1 }, seconds: 0.02 }], { onChange: wrong('change') });
    let rung = 0;
    repeat(game, {
      seconds: 0.05,
      times: 2,
      call: () => {
        rung++;
        wrong('timer')();
      }
    });
    const file = {
      mc: {
        a: { frameRate: 60, labels: [], events: [{ name: 'mark', frame: 2 }], frames: [{ res: 'p' }, { res: 'p' }] }
      },
      res: { p: { x: 0, y: 0, w: 8, h: 8 } }
    };
    clip(game, { file, name: 'a', art, onLabel: wrong('label'), onLap: wrong('lap'), onEnd: wrong('end') }).play(1, 2);
    for (let i = 0; i < 12; i++) frame();
    assert.deepEqual([box.x, told, rung], [30, ['end'], 2]);
    const all = Object.fromEntries(['call', 'set', 'change', 'timer', 'label', 'lap', 'end'].map(name => [name, 0]));
    for (const message of uncaught) all[message]++;
    assert.deepEqual(all, { call: 1, set: 1, change: 2, timer: 2, label: 2, lap: 1, end: 1 });
  });
});

test('RK09 what moves stands still while the player is away, and is where it would be by now once they are back', async t => {
  t.after(() => (page.now = 0));
  await play(async ({ game, frame }) => {
    const thing = { x: 0 },
      rang = [];
    let frames = 0;
    /** Goes on by a frame, in the game and by the clock of the page. */
    const go = count => {
      for (let i = 0; i < count; i++) {
        page.now = (++frames * 1000) / 60 + late;
        frame();
      }
    };
    let late = 0;
    page.now = 0;
    move(game, thing, [{ to: { x: 600 }, seconds: 10 }]);
    repeat(game, { seconds: 0.1, call: count => rang.push(count) });
    go(6);
    assert.deepEqual([thing.x, rang], [6, [1]]);
    // Frames still come where another window only lies in front.
    holdTime(game, true);
    holdTime(game, true);
    go(60);
    assert.deepEqual([thing.x, rang], [6, [1]]);
    // A hidden page has none, and the engine leaves that time out.
    late = 3000;
    holdTime(game, false);
    go(1);
    assert.deepEqual([Math.round(thing.x * 100) / 100, rang], [246.96, [1, 2]]);
    go(3);
    assert.equal(Math.round(thing.x * 100) / 100, 249.96);
    // Who comes back at once has lost nothing.
    holdTime(game, true);
    holdTime(game, false);
    go(3);
    assert.equal(Math.round(thing.x * 100) / 100, 252.96);
  });
});
