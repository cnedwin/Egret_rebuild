// SPDX-License-Identifier: Apache-2.0
// The kit that `egret-migrate rewrite` puts into every project it begins: motions, timers and clips on a genuine engine.
// tests/fixtures/egret5-motion.json holds what Egret 5.4.1 showed after every frame for the same programs, measured in
// a browser under a controlled clock. The copies that are run read a page clock and a timer of this file's own; no global
// is changed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { planScreen } from '@egret/engine/web/screen';
import { createSkinUi } from '@egret/engine/web/skin';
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
  ['@egret/engine', '@egret/engine/bitmapfont', '@egret/engine/shader2d']
    .map(entry => `export * from ${JSON.stringify(import.meta.resolve(entry))};\n`)
    .join('')
);
put(
  'page-clock.mjs',
  `/** What the page's clock says, and what waits for its next picture. */
export const page = { now: 0, waits: [] };
export const performance = { now: () => page.now };
export const requestAnimationFrame = run => page.waits.push(run);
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
    `import { performance, requestAnimationFrame, setTimeout } from './page-clock.mjs';\n${fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit', name), 'utf8')}`
  );
for (const name of ['effects.ts', 'frames.ts', 'shading.ts'])
  put(name, fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit', name), 'utf8'));
put(
  'quick-clock.mjs',
  `/** The waits that were asked for. They take no time here. */
export const waits = [];
/** Who hears of each of them. */
export const hears = { wait() {} };
export const setTimeout = (run, milliseconds) => {
  waits.push(milliseconds);
  hears.wait(milliseconds);
  queueMicrotask(run);
};
`
);
put(
  'files.ts',
  `import { setTimeout } from './quick-clock.mjs';\n${fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit/files.ts'), 'utf8')}`
);
put('stage.ts', "export const STAGE = { width: 750, height: 1334, fit: 'fixedWidth' };");
put(
  'app/sharpness.ts',
  fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/template/src/app/sharpness.ts'), 'utf8')
);
const { waits, hears } = await import(pathToFileURL(path.join(project, 'quick-clock.mjs')).href);
const { sharpness, sharpnessIn } = await import(pathToFileURL(path.join(project, 'app/sharpness.ts')).href),
  { watchFrames, spareFrame, sparing } = await import(pathToFileURL(path.join(project, 'frames.ts')).href);
const { haloed, setEffect, prepareEffects, GRAY, tinted, filled } = await import(
  pathToFileURL(path.join(project, 'effects.ts')).href
);
const { move, moveWithScreen, stopMoves, repeat, clip, holdTime, timer } = await import(
    pathToFileURL(path.join(project, 'motion.ts')).href
  ),
  { uncaught, page, performance: clock } = await import(pathToFileURL(path.join(project, 'page-clock.mjs')).href);

/** A game as far as motions need one: a genuine engine, its scope and a layer. Its page was opened `at` milliseconds before. */
async function play(run, { at = 0, frameRate } = {}) {
  page.now = at;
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
    ...(frameRate && { frameRate }),
    get time() {
      return engine.clock.elapsedSeconds - begun;
    }
  };
  /** Goes on by a frame, as the page and its clock do. */
  const frame = () => {
    count++;
    page.now = Math.max(page.now, at + (count * 1000) / (frameRate ?? 60));
    engine.advanceTime(count / (frameRate ?? 60));
  };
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

test('RK02 what a game adds up from frame to frame comes out as with egret.getTimer', async () => {
  await play(async ({ game, frame }) => {
    let last = timer(game),
      wait = 700,
      frames = 0;
    const lengths = new Set();
    while (wait > 0 && frames < 60) {
      frame();
      frames++;
      const now = timer(game);
      lengths.add(now - last);
      wait -= now - last;
      last = now;
    }
    // Sixty frames a second are 700 milliseconds after 42 of them, and never one later for the sake of a fraction.
    assert.deepEqual([frames, [...lengths].sort()], [42, [16, 17]]);
  });
});

test('RK02 the time counts from when the page was opened, whenever it is first asked for', async t => {
  await play(
    async ({ game, frame }) => {
      assert.equal(timer(game), 1250);
      frame();
      assert.equal(timer(game), 1267);
    },
    { at: 1250.4 }
  );
  // Its milliseconds are those of `Date.now()`, which begin where the page was opened.
  t.after(() => delete clock.timeOrigin);
  clock.timeOrigin = 1.7e12 + 0.7;
  await play(
    async ({ game, frame }) => {
      assert.equal(timer(game), 1251);
      frame();
      assert.equal(timer(game), 1267);
    },
    { at: 1250.4 }
  );
});

// Break caught: a game of 30 frames a second, as most of Egret 5 are, whose timers of 50 milliseconds rang every 67, and
// in which what a finger began between two frames ran ahead by half a frame.
for (const { after, began, frames, timers, x, clip: shown, inner } of measured.thirty.begun)
  test(`RK02 a game of 30 frames a second goes by the pictures of the screen, begun ${after ? 'between two frames' : 'at a frame'}`, async () => {
    await play(
      async ({ game, frame, art }) => {
        // Something has moved before, as in any game.
        move(game, { x: 0 }, [{ to: { x: 1 }, seconds: 9 }]);
        frame();
        // Once the frame is over, its microtasks run, and the finger may come.
        await null;
        page.now += (after * 1000) / 60;
        const start = timer(game),
          rang = timers.map(([milliseconds]) => {
            const times = [];
            repeat(game, { seconds: milliseconds / 1000, times: 4, call: () => times.push(timer(game) - start) });
            return times;
          }),
          thing = { x: 0 },
          later = { x: 0 },
          laterRang = [],
          film = clip(game, { file: measured.clip, name: 'made', art });
        assert.equal(start, began);
        move(game, thing, [{ to: { x: 500 }, seconds: 0.5 }]);
        film.play(1, 2);
        repeat(game, {
          ...{ seconds: 0.05, times: 1 },
          call: () => {
            move(game, later, [{ to: { x: 200 }, seconds: 0.2 }]);
            repeat(game, { seconds: 0.05, times: 3, call: () => laterRang.push(timer(game) - start) });
          }
        });
        const upTo = (rings, picture) => rings.filter(([one]) => one <= picture).map(([, time]) => time);
        for (const picture of frames) {
          frame();
          const what = `picture ${picture}`;
          timers.forEach(([milliseconds, rings], n) =>
            assert.deepEqual(rang[n], upTo(rings, picture), `${what}, a timer of ${milliseconds}`)
          );
          assert.deepEqual(
            [thing.x, film.frame, later.x],
            [x[picture - 1], shown[picture - 1], inner.x[picture - 1]],
            what
          );
          assert.deepEqual(laterRang, upTo(inner.timer, picture), what);
        }
      },
      { at: 1900 / 3, frameRate: 30 }
    );
  });

// Break caught: what the first press of a game begins running ahead by the part of the frame that was over.
test('RK02 a clock that is first asked for between two frames does not count the whole of the next one', async () => {
  await play(
    async ({ game, frame }) => {
      frame();
      await null;
      page.now += 1000 / 60;
      const thing = { x: 0 },
        start = timer(game);
      move(game, thing, [{ to: { x: 500 }, seconds: 0.5 }]);
      for (const passed of [17, 50, 83, 117]) {
        frame();
        assert.deepEqual([thing.x, timer(game) - start], [passed, passed]);
      }
    },
    { at: 1900 / 3, frameRate: 30 }
  );
});

// Break caught: a time that goes back in the frame after a press, or stands still for as long as the game was paused.
test('RK02 the time never goes back, and a game that stands still has none', async () => {
  await play(async ({ game, frame }) => {
    const { engine } = game;
    timer(game);
    frame();
    // However long the game works at a frame, all of it happens at one time.
    page.now += 5;
    assert.equal(timer(game), 16);
    await null;
    assert.equal(timer(game), 21);
    page.now += 4;
    assert.equal(timer(game), 25);
    // The time of a frame is that of the picture before it, which may be earlier than the press.
    engine.advanceTime(1 / 60 + 0.005);
    assert.equal(timer(game), 25);
    page.now = 2000 / 60;
    engine.advanceTime(2 / 60);
    assert.equal(timer(game), 33);
    // `game.pause` for ten seconds, with a press in the menu.
    await null;
    page.now += 10000;
    assert.equal(timer(game), 50);
    for (const [frames, time] of [
      [3, 50],
      [4, 66]
    ]) {
      engine.advanceTime(frames / 60);
      assert.equal(timer(game), time);
    }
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
    assert.equal(timer(game), 4116);
    go(3);
    assert.equal(Math.round(thing.x * 100) / 100, 249.96);
    // Who comes back at once has lost nothing.
    holdTime(game, true);
    holdTime(game, false);
    go(3);
    assert.equal(Math.round(thing.x * 100) / 100, 252.96);
  });
});

// Break caught: a countdown was over at once for a player who had paused the game, taken a call and pressed Go on.
test('RK09 a paused game goes on from where it was, however long the player was away meanwhile', async t => {
  t.after(() => (page.now = 0));
  // The player pauses it before they go, or it pauses itself when they do.
  for (const pausesItself of [false, true])
    await play(async ({ game, frame }) => {
      const thing = { x: 0 },
        rang = [];
      move(game, thing, [{ to: { x: 600 }, seconds: 10 }]);
      repeat(game, { seconds: 0.1, call: count => rang.push(count) });
      for (let i = 0; i < 6; i++) frame();
      game.paused = !pausesItself;
      // A page may hear twice that it is hidden.
      holdTime(game, true);
      holdTime(game, true);
      game.paused = true;
      page.now += 120_000;
      holdTime(game, false);
      game.paused = false;
      frame();
      // One frame more than the hundred milliseconds before.
      assert.deepEqual([Math.round(thing.x * 100) / 100, rang, timer(game)], [6.96, [1], 116]);
    });
});

/**
 * The light around a picture as the kit first painted it, one point after the other. It was measured against Egret 5, so
 * every faster way has to give the same bytes.
 */
function lightOf({ imageData, sourceRect, width, height }, halo) {
  const { color, alpha = 1, blur = 6, blurY = blur, strength = 2, distance = 0, angle = 0 } = halo,
    away = (degrees, far) => [Math.cos((degrees * Math.PI) / 180) * far, Math.sin((degrees * Math.PI) / 180) * far],
    looks = [1, 2, 3, 4, 5, 6].flatMap(ring => {
      const share = (7 - ring) / 22.75 / 24;
      return [
        ...Array.from({ length: 24 }, (_, i) => [...away(i * 15, ring / 7), share]),
        ...Array.from({ length: 4 }, (_, i) => [...away(-3.75 - i * 7.5, ring / 7), share / 2])
      ];
    }),
    [dx, dy] = away(angle, distance),
    [left, top] = [Math.max(0, Math.ceil(blur - dx)), Math.max(0, Math.ceil(blurY - dy))],
    across = width + left + Math.max(0, Math.ceil(blur + dx)),
    down = height + top + Math.max(0, Math.ceil(blurY + dy)),
    from = egret.copyImageData2DPixels(imageData),
    pixel = (x, y) => ((y + sourceRect.y) * imageData.width + x + sourceRect.x) * 4,
    light = new Float32Array(across * down),
    reach = new Map(),
    page = new Uint8Array(across * down * 4);
  for (const [lookX, lookY, share] of looks) {
    const x = dx - lookX * blur,
      y = dy - lookY * blurY;
    for (const [cx, cy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1]
    ]) {
      const [px, py] = [Math.floor(x) + cx, Math.floor(y) + cy],
        part = share * (1 - Math.abs(x - px)) * (1 - Math.abs(y - py)),
        known = reach.get(`${px} ${py}`);
      if (known !== undefined) known[2] += part;
      else if (part > 0) reach.set(`${px} ${py}`, [px, py, part]);
    }
  }
  for (const [x, y, part] of reach.values())
    for (let row = 0; row < height; row++)
      for (let column = 0; column < width; column++)
        light[(row + y + top) * across + column + x + left] += part * from[pixel(column, row) + 3];
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      const inside = x >= left && y >= top && x < left + width && y < top + height,
        at = inside ? pixel(x - left, y - top) : 0,
        own = inside ? from[at + 3] / 255 : 0,
        lit = Math.min(1, (light[y * across + x] / 255) * strength * alpha) * (1 - own),
        to = (y * across + x) * 4;
      if (own + lit === 0) continue;
      for (let i = 0; i < 3; i++)
        page[to + i] = Math.round(
          ((inside ? from[at + i] * own : 0) + ((color >> (16 - 8 * i)) & 255) * lit) / (own + lit)
        );
      page[to + 3] = Math.round((own + lit) * 255);
    }
  return { across, down, left, top, page };
}

test('RK10 the light around a picture is painted in steps, and is what it was point by point to the last bit', async () => {
  let seed = 7;
  const chance = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32,
    painted = [];
  const game = {
    browser: {
      textureFromPixels: async (across, down, page) => {
        painted.push({ across, down, page });
        return {};
      }
    }
  };
  /** A picture on a page of others: a disc that fades out, a box with hard edges, dust, or nothing. */
  const pictureOf = (kind, width, height) => {
    const [pageWidth, pageHeight, x, y] = [width + 7, height + 5, 3, 2],
      pixels = new Uint8Array(pageWidth * pageHeight * 4).map(() => 255 * chance());
    for (let row = 0; row < height; row++)
      for (let column = 0; column < width; column++) {
        const at = ((row + y) * pageWidth + column + x) * 4,
          far = Math.hypot((column + 0.5) / width - 0.5, (row + 0.5) / height - 0.5) * 2;
        pixels[at + 3] = {
          disc: Math.max(0, 255 * (1 - far)),
          box: far < 0.6 ? 255 : 0,
          dust: chance() < 0.02 ? 255 * chance() : 0,
          any: 255 * chance(),
          none: 0
        }[kind];
      }
    const imageData = egret.createImageData2D({ width: pageWidth, height: pageHeight, pixels });
    return { value: { imageData, sourceRect: { x, y, width, height }, width, height } };
  };
  const cases = [
    ['disc', 48, 40, { color: 0xff9a3c, alpha: 0.9, blur: 18 }],
    ['disc', 33, 57, { color: 0x102030, blur: 9, distance: 12, angle: 45, strength: 1 }],
    ['disc', 40, 40, { color: 0xffffff, alpha: 0.35, blur: 7.5, blurY: 2.25, strength: 6 }],
    ['box', 31, 30, { color: 0, blur: 10, distance: 40, angle: 200, strength: 0.7 }],
    ['box', 24, 24, { color: 0x00ff80, blur: 60, strength: 255 }],
    ['dust', 50, 34, { color: 0x8040ff, blur: 5 }],
    ['any', 37, 29, { color: 0x336699 }],
    ['any', 20, 20, { color: 0xc0ffee, blur: 0, distance: 3, angle: 90 }],
    ['none', 16, 16, { color: 0xffffff, blur: 4 }],
    ...Array.from({ length: 12 }, () => [
      ['disc', 'box', 'dust', 'any'][Math.floor(4 * chance())],
      1 + Math.floor(40 * chance()),
      1 + Math.floor(40 * chance()),
      {
        color: Math.floor(0x1000000 * chance()),
        alpha: chance(),
        blur: 24 * chance(),
        blurY: 24 * chance(),
        strength: 5 * chance(),
        distance: 20 * chance(),
        angle: 360 * chance()
      }
    ])
  ];
  for (const [kind, width, height, halo] of cases) {
    const art = pictureOf(kind, width, height),
      { left, top } = await haloed(game, art, halo),
      { page, ...size } = lightOf(art.value, halo),
      made = painted.pop();
    assert.deepEqual({ across: made.across, down: made.down, left, top }, size, `${kind} ${JSON.stringify(halo)}`);
    assert.ok(Buffer.from(made.page).equals(page), `${kind} ${width} × ${height} ${JSON.stringify(halo)}`);
  }
  // Something else has its turn while a large picture is painted.
  let turns = 0,
    done = false;
  const other = () => {
    turns++;
    if (!done) setTimeout(other, 0);
  };
  setTimeout(other, 0);
  await haloed(game, pictureOf('disc', 300, 300), { color: 0xff9a3c, blur: 24 });
  done = true;
  assert.ok(turns > 1, `${turns}`);
});

/** The same with a Host that compiles shaders when it is told to, or that has none. */
async function shaded(run, { hasShaders = true } = {}) {
  await play(async ({ game, frame, art }) => {
    const waiting = [],
      prepareShaders2D = shaders =>
        new Promise(resolve =>
          waiting.push(() => {
            for (const shader of shaders) shader.compiled?.(adapter);
            resolve();
          })
        ),
      adapter = hasShaders ? { prepareShaders2D } : {};
    game.browser = { host: adapter };
    const picture = given => Object.assign(new egret.Bitmap(art), given),
      group = (...inside) => {
        const node = new egret.Sprite();
        inside.forEach(one => node.addChild(one));
        return node;
      };
    /** Lets the Host compile, and waits until the kit has heard of it. */
    const compile = async () => {
      const ready = prepareEffects(game);
      for (let i = 0; i < 200 && hasShaders && !waiting.length; i++) await new Promise(go => setTimeout(go, 5));
      waiting.splice(0).forEach(go => go());
      await ready;
    };
    await run({ game, frame, picture, group, compile, show: node => game.ui.addChild(node) });
  });
}
const wayOf = node =>
  [
    node.material && 'material',
    node.filters && `filters ${node.filters.length}`,
    node.renderEffect && Object.keys(node.renderEffect).filter(key => node.renderEffect[key])
  ]
    .filter(Boolean)
    .flat()
    .join(' ');

test('RK11 a matrix alone is a shader as soon as there is one, and the effect of the engine until then', async () => {
  await shaded(async ({ picture, show, compile }) => {
    const icon = show(picture()),
      other = show(picture());
    setEffect(icon, { matrix: GRAY });
    assert.equal(wayOf(icon), 'colorMatrix');
    assert.deepEqual([...icon.renderEffect.colorMatrix], [...GRAY]);
    await compile();
    assert.equal(wayOf(icon), 'material');
    setEffect(other, { matrix: tinted(0x80ff40) });
    assert.equal(other.material, icon.material, 'one material, so that they are drawn at once');
    setEffect(other, { matrix: filled(0xff0000), alpha: 0.5 });
    assert.equal(wayOf(other), 'colorMatrix', 'what fades as a whole is one picture');
    for (const node of [icon, other]) setEffect(node);
    assert.deepEqual([icon, other].map(wayOf), ['', '']);
  });
  await shaded(
    async ({ picture, show, compile }) => {
      const icon = show(picture());
      await compile();
      setEffect(icon, { matrix: GRAY });
      setEffect(icon, { blur: 12, blurY: 0 });
      assert.equal(wayOf(icon), 'blurRadius');
    },
    { hasShaders: false }
  );
});

test('RK12 what a shader would show otherwise than one picture keeps the effect of the engine', async () => {
  await shaded(async ({ frame, picture, group, show, compile }) => {
    await compile();
    const bright = [1.4, 0, 0, 0, 30, 0, 1.4, 0, 0, 30, 0, 0, 1.4, 0, 30, 0, 0, 0, 1, 0],
      way = (node, matrix = GRAY) => {
        show(node);
        setEffect(node, { matrix });
        return wayOf(node);
      };
    assert.equal(way(group(picture(), group(picture({ alpha: 0.5 })))), 'material');
    assert.equal(way(picture(), bright), 'material');
    assert.equal(way(group(picture()), bright), 'colorMatrix', 'colours cut off before they are mixed');
    // A `SkinPicture` is a box too, and has one picture in it.
    const inSkin = (...inside) => Object.assign(group(...inside), { picture: 'icon', look: { picture: 'icon' } });
    assert.equal(way(inSkin(picture()), bright), 'material', 'one picture of a skin');
    assert.equal(way(inSkin(picture({ blendMode: 'add' })), bright), 'colorMatrix');
    assert.equal(way(inSkin(picture(), picture()), bright), 'colorMatrix', 'something was put into it');
    assert.equal(
      way(
        picture(),
        GRAY.map((v, i) => (i === 19 ? 60 : v))
      ),
      'colorMatrix',
      'an alpha from nothing'
    );
    assert.equal(way(picture({ blendMode: 'add' })), 'colorMatrix');
    assert.equal(way(group(picture({ blendMode: 'erase' }))), 'colorMatrix');
    const masked = picture();
    masked.renderEffect = { shapeMask: show(new egret.Sprite()) };
    assert.equal(way(masked), 'shapeMask colorMatrix');
    setEffect(masked);
    assert.equal(wayOf(masked), 'shapeMask');

    // What comes into it later counts from the next frame on.
    const late = group(picture()),
      inside = picture({ blendMode: 'add' });
    assert.equal(way(late), 'material');
    late.addChild(inside);
    frame();
    assert.equal(wayOf(late), 'colorMatrix');
    inside.blendMode = 'normal';
    frame();
    assert.equal(wayOf(late), 'material');
    // One inside another is coloured twice, whichever came first.
    setEffect(inside, { matrix: tinted(0xff0000) });
    assert.deepEqual([late, inside].map(wayOf), ['colorMatrix', 'material']);
  });
});

test('RK13 a blur that differs to the sides, or reaches far, is made of two filters in the units of the node', async () => {
  await shaded(async ({ frame, picture, show, compile }) => {
    const node = show(picture({ scaleX: 2 }));
    setEffect(node, { blur: 10, blurY: 0 });
    assert.equal(wayOf(node), 'blurRadius');
    assert.equal(node.renderEffect.blurRadius, 5);
    await compile();
    assert.equal(wayOf(node), 'filters 2');
    const told = () => node.filters.map(({ padding, uniforms }) => [padding, ...uniforms.way]);
    assert.deepEqual(told(), [
      [5, 5, 0],
      [0, 0, 0]
    ]);
    node.scaleX = 1;
    frame();
    assert.equal(told()[0][0], 10);
    setEffect(node, { blur: 4 });
    assert.equal(wayOf(node), 'blurRadius');
    setEffect(node, { blur: 20, matrix: GRAY });
    assert.equal(wayOf(node), 'filters 2 colorMatrix');
    setEffect(node);
    assert.equal(wayOf(node), '');
  });
});

test('RK14 a mask that goes gives the shader back, and an effect of the game itself takes the place of it', async () => {
  await shaded(async ({ frame, picture, show, compile }) => {
    await compile();
    const masked = show(picture()),
      own = show(picture()),
      soft = show(picture());
    masked.mask = show(new egret.Sprite());
    setEffect(masked, { matrix: GRAY });
    assert.equal(wayOf(masked), 'shapeMask colorMatrix');
    masked.mask = null;
    frame();
    assert.equal(wayOf(masked), 'material', 'without the mask it takes no effect any more');
    masked.mask = show(new egret.Sprite());
    frame();
    assert.equal(wayOf(masked), 'shapeMask colorMatrix');

    setEffect(own, { matrix: GRAY });
    own.renderEffect = { blurRadius: 3 };
    frame();
    assert.equal(wayOf(own), 'blurRadius', 'not both');
    setEffect(own, { matrix: GRAY });
    assert.equal(wayOf(own), 'material');
    assert.equal(own.renderEffect, undefined);

    setEffect(soft, { blur: 12, blurY: 0 });
    soft.filters = null;
    frame();
    assert.equal(wayOf(soft), '', 'the game took the blur away');
  });
});

// Break caught: in a game of 30 frames a second, which is what Egret 5 begins every project with, a list that is thrown
// went up to a third less far than in the original, as the engine read the speed of the finger half as often.
test('RK15 a list is thrown as far in a game of 30 frames a second as in one of 60', async () => {
  /** How far the list is after each picture of the screen, once a finger moved it by `far` in so many `moves`. */
  async function thrown({ frameRate, withScreen = true, moves = 6, far = 300, early = 0 }) {
    [page.now, page.waits.length] = [0, 0];
    const engine = await egret.createEngine({ host: host().adapter }),
      scope = engine.createScope(),
      errors = [],
      [width, height] = [400, 600],
      pointer = createPointerInput({ engine, scope, width, height }),
      game = {
        ...{ engine, scope, ui: engine.stage.addChild(scope.use(new egret.Sprite())), canvas: { width, height } },
        ...(frameRate && { frameRate }),
        ...{ screen: { x: 0, y: 0, width, height }, safe: { x: 0, y: 0, width, height } },
        browser: {
          ...{ pointer, stage: engine.stage, frame: { width, height }, unitsPerCssPixel: 1 },
          onScreenChange: () => () => {}
        }
      },
      ui = createSkinUi(game, { onError: error => errors.push(error.message) }),
      places = [];
    if (withScreen) moveWithScreen(ui);
    engine.advanceTime(0);
    const area = ui.scroll({ in: ui.screen(), left: 0, right: 0, top: 0, bottom: 0 });
    ui.shape({ in: area, width: 100, height: 20_000 });
    let count = 0,
      calls = 0;
    /** The screen shows its next picture. The game makes a frame for it, or it leaves this one out. */
    const show = () => {
        count++;
        page.now = (count * 1000) / 60;
        if ((count * (frameRate ?? 60)) % 60 === 0) engine.advanceTime(count / 60);
        for (const run of page.waits.splice(0)) run(page.now);
      },
      at = y => ({ globalX: 200, globalY: y, buttons: 1, timestamp: page.now });
    for (let i = 0; i < 4 + early; i++) show();
    const contact = pointer.begin({ pointerId: 1, pointerType: 'touch', ...at(500) });
    show();
    for (let i = 1; i <= moves; i++) {
      pointer.move(contact, at(500 - (far * i) / moves));
      show();
      places.push(area.scrollY);
    }
    pointer.end(contact, at(500 - far));
    for (let i = 0; i < 200; i++) {
      show();
      places.push(area.scrollY);
    }
    // What begins between two frames of the game has the time since then, and no more.
    while (count % 2 === 0) show();
    let passed = 0;
    const from = page.now,
      counted = ui.time.follow(seconds => void (passed += seconds));
    for (let i = 0; i < 5; i++) show();
    counted.stop();
    if (withScreen) assert.ok(Math.abs(passed - (page.now - from) / 1000) < 1e-9, `${passed} seconds`);
    // What a step throws is told once, and the step is over. What is stopped has no more steps.
    ui.time.follow(() => {
      throw new Error('a step');
    });
    ui.time.follow(() => void calls++).stop();
    for (let i = 0; i < 6; i++) show();
    assert.deepEqual([errors, calls], [['a step'], 0]);
    await engine.dispose();
    return places.map(place => Math.round(place * 1000) / 1000);
  }
  for (const finger of [{}, { early: 1 }, { moves: 12, far: 450 }, { moves: 3, far: 60, early: 1 }]) {
    const usual = await thrown(finger);
    assert.ok(usual.at(-1) > usual[0] + 300, 'it goes on by itself');
    assert.deepEqual(await thrown({ ...finger, frameRate: 60 }), usual);
    assert.deepEqual(await thrown({ ...finger, frameRate: 30 }), usual);
  }
  const [slow, usual] = [await thrown({ frameRate: 30, withScreen: false }), await thrown({})].map(one => one.at(-1));
  assert.ok(slow < 0.8 * usual, 'the engine by itself reads another speed');
});

// Break caught: the engine settles once how fine its canvas is. A game that was opened on a phone held sideways stopped as
// the phone was turned, and so did one that was opened on a desk and then given the shape of a phone.
test('RK16 the canvas is made so that every shape its window may take can be drawn with an effect on all of it', () => {
  const tall = { width: 750, height: 1334, fit: 'fixedWidth' },
    wide = { width: 1136, height: 640, fit: 'fixedHeight' },
    phone = { width: 390, height: 844 },
    turned = { width: 844, height: 390 },
    held = (window, screen, ratio) => ({ window, screen, ratio, isHeld: true }),
    desk = (window, ratio) => ({ window, screen: { width: 1512, height: 982 }, ratio, isHeld: false }),
    /** The pixels of the canvas in a window, where the stage is fitted by the engine itself. */
    pixels = (window, stage, ratio) => {
      const { width, height } = planScreen({ box: window, design: stage, fit: stage.fit });
      return width * height * ratio ** 2;
    };
  for (const [name, stage, place, ...later] of [
    ['a phone held sideways', tall, held(turned, phone, 3), phone],
    ['the same where the screen turns with it', tall, held(turned, turned, 3), phone],
    ['a page that is told of no other screen', tall, held(turned, { width: 844, height: 844 }, 3), phone],
    [
      'a tablet whose browser takes its bars away',
      tall,
      held({ width: 1024, height: 1292 }, { width: 1024, height: 1366 }, 2),
      { width: 1024, height: 1366 }
    ],
    [
      'a window on a desk',
      tall,
      desk({ width: 1512, height: 860 }, 2),
      phone,
      { width: 500, height: 860 },
      { width: 360, height: 840 }
    ],
    ['a game that lies, on a phone that stands', wide, held(phone, phone, 3), turned],
    ['a game that lies, on a desk', wide, desk({ width: 1512, height: 860 }, 2), turned]
  ]) {
    const ratio = sharpnessIn(place, stage);
    assert.equal(typeof ratio, 'number', name);
    for (const window of [place.window, ...later]) {
      const all = pixels(window, stage, ratio);
      // Twelve bytes for each pixel, and 64 MiB for a frame.
      assert.ok(all * 12 <= 67108864, `${name}: ${Math.round(all)} pixels at ${window.width}x${window.height}`);
    }
    const least = Math.min(...later.map(window => planScreen({ box: window, design: stage, fit: stage.fit }).scale));
    assert.ok(ratio >= Math.min(2, least * place.ratio), `${name}: no word is blurred for it where the game is played`);
  }
  // Break caught: a game that lies was opened on a desk, somebody pulled its window narrow, and it ended there, as its
  // canvas had more pixels than any may have. One that stands and is fitted by its height did so in a wide window.
  for (const [name, stage, place, later] of [
    [
      'fitted by its width',
      { ...wide, fit: 'fixedWidth' },
      desk({ width: 1728, height: 1000 }, 2),
      { width: 500, height: 1000 }
    ],
    [
      'on a large screen',
      { width: 1920, height: 1080, fit: 'fixedWidth' },
      desk({ width: 2560, height: 1305 }, 1.5),
      { width: 640, height: 1305 }
    ],
    [
      'fitted by its narrower side',
      { ...wide, fit: 'fixedNarrow' },
      desk({ width: 1728, height: 1000 }, 2),
      { width: 500, height: 1000 }
    ],
    [
      'fitted by its height',
      { width: 1080, height: 1920, fit: 'fixedHeight' },
      desk({ width: 500, height: 1000 }, 2),
      { width: 1728, height: 1000 }
    ]
  ]) {
    const ratio = sharpnessIn(place, stage),
      { scale } = planScreen({ box: place.window, design: stage, fit: stage.fit });
    assert.equal(typeof ratio, 'number', name);
    for (const window of [place.window, later])
      assert.ok(pixels(window, stage, ratio) <= 16777216, `${name}: a canvas of that size ends the game`);
    assert.ok(ratio >= (2 / 3) * scale * place.ratio, `${name}: ${ratio} is much less than the screen has`);
  }
  // Where nothing of that is to be feared the engine goes by the screen itself, as it did before.
  for (const [stage, place] of [
    [tall, held(phone, phone, 3)],
    [tall, desk({ width: 750, height: 1334 }, 1)],
    [{ ...tall, fit: 'contain' }, desk({ width: 1512, height: 860 }, 2)],
    [{ ...tall, fit: 'contain' }, desk({ width: 3000, height: 4000 }, 2)],
    [{ ...tall, orientation: 'portrait' }, held(turned, phone, 3)],
    [{ ...tall, orientation: 'portrait' }, desk({ width: 1512, height: 860 }, 1)],
    [{ ...wide, orientation: 'landscape' }, held(turned, phone, 3)]
  ])
    assert.equal(sharpnessIn(place, stage), 'screen', JSON.stringify([stage, place]));
  assert.equal(sharpness(), 'screen', 'an installed game is no page');
  // A mini game has some of what a page has, and asking for the rest would end it before its first picture.
  const page = {
      ...{ innerWidth: 1512, innerHeight: 860, devicePixelRatio: 2, matchMedia: () => ({ matches: false }) },
      ...{ getComputedStyle: () => ({}), screen: { width: 1512, height: 982 } }
    },
    { screen: _, ...mini } = page,
    before = Object.fromEntries(
      Object.keys(page).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
    );
  try {
    for (const [name, value] of Object.entries(mini))
      Object.defineProperty(globalThis, name, { value, configurable: true });
    assert.equal(sharpness(), 'screen');
    Object.defineProperty(globalThis, 'screen', { value: page.screen, configurable: true });
    assert.equal(typeof sharpness(), 'number', 'the window of a page may take another shape');
  } finally {
    for (const [name, known] of Object.entries(before))
      if (known) Object.defineProperty(globalThis, name, known);
      else delete globalThis[name];
  }
});

// Break caught: a phone lost its network for a moment, one sound did not come, and the game stood at 1% for ever.
test('RK18 a file that does not come is asked for again, a little later each time, and one that is not there is told at once', async t => {
  const { readFile } = await import(pathToFileURL(path.join(project, 'files.ts')).href),
    asked = [],
    /** What each address answers, one time after the other: a status, or nothing at all when the line breaks. */
    answers = {
      '/waves.json': [503, undefined, 'half', 200],
      '/rope.txt': [undefined, 429, 408, 502, 200],
      '/gone.json': [404, 200],
      '/down.json': [500, 502, 503, 504, 500, 503, 504, 200],
      '/broken.json': [200, 200],
      '/tunnel.json': [undefined, 200],
      '/closed.json': [undefined, 200],
      '/open.json': [undefined, 200]
    },
    server = http.createServer(({ url }, response) => {
      const status = answers[url][asked.filter(one => one === url).length];
      asked.push(url);
      if (!status) return response.destroy();
      if (status !== 'half') return response.writeHead(status).end(url === '/broken.json' ? '{' : '{"waves":7}');
      response.writeHead(200, { 'content-length': 99 }).write('{"wav', () => response.destroy());
    });
  await new Promise(ready => server.listen(0, '127.0.0.1', ready));
  t.after(() => server.close());
  const at = name => `http://127.0.0.1:${server.address().port}${name}`,
    times = name => asked.filter(one => one === name).length;
  assert.deepEqual(await readFile(at('/waves.json'), 'json'), { waves: 7 });
  assert.equal(await readFile(at('/rope.txt'), 'text'), '{"waves":7}');
  waits.length = 0;
  await assert.rejects(readFile(at('/down.json'), 'json'), /\/down\.json answers 504$/);
  assert.deepEqual([times('/down.json'), waits], [7, [0, 500, 1500, 3000, 5000, 5000]]);
  // Another answer would say the same.
  waits.length = 0;
  await assert.rejects(readFile(at('/gone.json'), 'arrayBuffer'), /\/gone\.json answers 404$/);
  await assert.rejects(readFile(at('/broken.json'), 'json'), SyntaxError);
  assert.deepEqual([times('/gone.json'), times('/broken.json'), waits], [1, 1, []]);

  // As long as the phone itself says that it has no network, nobody is asked.
  let dark = 6;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => dark-- <= 0 });
  t.after(() => delete navigator.onLine);
  assert.deepEqual(await readFile(at('/tunnel.json'), 'json'), { waves: 7 });
  assert.deepEqual([times('/tunnel.json'), waits], [2, [0, ...Array(6).fill(500)]]);

  // Break caught: a file was missing in an installed game, which stood at its loading screen for ever. That there is no
  // network means nothing there but that its package lists no server, and that stays so.
  const { readPicture, loadPatiently } = await import(pathToFileURL(path.join(project, 'files.ts')).href),
    pictures = [],
    game = {
      browser: {
        async loadTexture(url) {
          pictures.push(url);
          throw new TypeError('Failed to fetch');
        }
      }
    },
    /** Whether the package lists a server. */
    isListed = value => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value });
      waits.length = 0;
    };
  Object.defineProperty(globalThis, '__WING_NATIVE__', { configurable: true, value: true });
  t.after(() => delete globalThis.__WING_NATIVE__);
  isListed(false);
  await assert.rejects(readFile('assets/none.json', 'json'), TypeError);
  await assert.rejects(readFile(at('/closed.json'), 'json'), TypeError);
  await assert.rejects(readPicture(game, 'assets/none.png'), TypeError);
  assert.deepEqual([times('/closed.json'), pictures.length, waits], [1, 1, []]);
  // An interface loads its pictures by their names, which may lie anywhere. They are asked for again, and not for ever.
  const lost = {
    load: async () => {
      throw new TypeError('Failed to fetch');
    },
    loadFonts() {}
  };
  loadPatiently({ pictures: lost });
  await assert.rejects(lost.load(['moon']), TypeError);
  assert.deepEqual(waits, [0, 500, 1500, 3000, 5000, 5000]);
  // A server that it does list is asked again, and its own files are all there from the first.
  isListed(true);
  await assert.rejects(readFile('assets/none.json', 'json'), TypeError);
  await assert.rejects(readPicture(game, 'assets/none.png'), TypeError);
  assert.deepEqual([pictures.length, waits], [2, []]);
  assert.deepEqual(await readFile(at('/open.json'), 'json'), { waves: 7 });
  assert.deepEqual([times('/open.json'), waits], [2, [0]]);
});

// Break caught: with its network gone for two seconds a phone did not get one picture, and the game stood at its loading
// screen for ever. The engine had asked for it four times within a few milliseconds.
test('RK19 the pictures and the fonts of an interface are waited for as well, and its bar never goes back', async () => {
  const { loadPatiently, readPicture } = await import(pathToFileURL(path.join(project, 'files.ts')).href),
    engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    type = egret.createAssetType('kit-far-pictures', egret.isTexture),
    [width, height] = [400, 600],
    /** What does not come while the network is gone. */
    lost = new Set(),
    asked = [],
    times = name => asked.filter(one => one === name).length;
  let isGone = false;
  engine.assets.register(type, {
    load: async () =>
      egret.createTexture(egret.createImageData2D({ width: 24, height: 8, pixels: new Uint8Array(24 * 8 * 4) })),
    dispose: texture => texture.dispose()
  });
  const game = {
    ...{ engine, scope, ui: engine.stage.addChild(scope.use(new egret.Sprite())), canvas: { width, height } },
    ...{ screen: { x: 0, y: 0, width, height }, safe: { x: 0, y: 0, width, height } },
    browser: {
      ...{ stage: engine.stage, frame: { width, height }, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
      pointer: createPointerInput({ engine, scope, width, height }),
      async loadTexture(url) {
        asked.push(url);
        // Both come from the engine in these forms.
        const fail = cause => new egret.EgretError('WEB_PNG_READ_FAILED', { cause });
        if (isGone && lost.has(url)) throw fail(new TypeError('Failed to fetch'));
        if (isGone && url === 'busy.png')
          throw fail(new egret.EgretError('BROWSER_GAME_IMAGE_FAILED', { cause: new Error('503 busy.png') }));
        if (url === 'none.png')
          throw fail(new egret.EgretError('BROWSER_GAME_IMAGE_FAILED', { cause: new Error('404 none.png') }));
        return engine.assets.acquire(egret.createAssetRef(type, url));
      }
    }
  };
  /** The network goes, and is there again before the third time that somebody asks. */
  const lose = (...urls) => {
    [isGone, waits.length] = [true, 0];
    for (const url of urls) lost.add(url);
    hears.wait = milliseconds => (isGone &&= milliseconds === 0);
  };
  try {
    const data = `info face="digits" size=8
common lineHeight=8 base=8 scaleW=24 scaleH=8 pages=1
page id=0 file="digits.png"
chars count=1
char id=49 x=0 y=0 width=4 height=8 xoffset=0 yoffset=0 xadvance=5 page=0 chnl=15
`,
      ui = createSkinUi(game, {
        picture: name => (name === 'nowhere' ? undefined : `${name}.png`),
        fonts: { digits: { picture: 'digits', data } }
      }),
      shares = [];
    loadPatiently(ui);
    lose('boat.png', 'digits.png');
    await ui.load(['boat', 'oar', 'sail'], ['digits'], share => shares.push(share));
    assert.deepEqual(shares, [0.2, 0.4, 0.6, 0.8, 1]);
    assert.ok(['boat', 'oar', 'sail'].every(name => ui.pictures.art(name)) && ui.pictures.glyphs('digits'));
    assert.deepEqual(['boat.png', 'digits.png', 'oar.png', 'sail.png'].map(times), [9, 9, 1, 1]);
    // An interface loads by itself what nobody loaded before.
    lose('flag.png');
    const flag = ui.picture({ in: ui.screen(), picture: 'flag' });
    await flag.ready;
    assert.ok(ui.pictures.art('flag'));
    lose('moon.png');
    (await readPicture(game, 'moon.png')).release();
    assert.deepEqual([times('moon.png'), waits], [3, [0, 500]]);
    lose();
    await ui.load('busy');
    assert.deepEqual([Boolean(ui.pictures.art('busy')), waits], [true, [0, 500]]);

    // What has no name, or is not on the server, is told at once. The others come all the same.
    lose();
    await assert.rejects(ui.load(['nowhere', 'gull']), /has no picture called nowhere/);
    await assert.rejects(ui.load(['none', 'crab']), /The picture none could not be loaded/);
    await assert.rejects(readPicture(game, 'none.png'), { code: 'WEB_PNG_READ_FAILED' });
    assert.deepEqual([waits, times('none.png')], [[], 5]);
    assert.ok(ui.pictures.art('gull') && ui.pictures.art('crab'));
    // One that is there and one that is not: only the first is worth waiting for.
    lose('buoy.png');
    await assert.rejects(ui.load(['none', 'buoy']), /The picture none could not be loaded/);
    assert.ok(ui.pictures.art('buoy'));
  } finally {
    hears.wait = () => {};
    await engine.dispose();
  }
});

// Break caught: a battle was won, and its last picture stayed on the screen. The window with the result was there, and its
// blurred ground made every frame larger than the engine draws.
test('RK17 a frame that holds too much goes without its largest effects, and only while it is drawn', async () => {
  await shaded(async ({ game, picture, show, compile }) => {
    await compile();
    let refusedFrames = 0,
      isFull = false;
    const size = { width: 240, height: 80 };
    Object.assign(game.browser, { stage: game.engine.stage, frame: size, getFrameUsage: () => ({ refusedFrames }) });
    watchFrames(game);
    const all = { width: 24, height: 8 },
      part = share => ({ scaleX: size.width / all.width, scaleY: (size.height / all.height) * share }),
      hole = show(new egret.Sprite()),
      things = {
        veil: show(picture(part(1))),
        haze: show(picture(part(1))),
        curtain: show(picture(part(1))),
        lamp: show(picture(part(0.2)))
      },
      of = name => things[name].scaleY / (size.height / all.height);
    setEffect(things.veil, { blur: 4 });
    setEffect(things.haze, { blur: 20 });
    things.curtain.mask = hole;
    setEffect(things.lamp, { halo: { color: 0xffcc66 } });
    const before = Object.values(things).map(wayOf);
    assert.deepEqual(before, ['blurRadius', 'filters 2', 'shapeMask', 'colorMatrix glow']);
    /** One frame of the loop: what was drawn with an effect, or nothing at all where it held too much. */
    const frame = async (...names) => {
      for (const [name, one] of Object.entries(things)) one.visible = names.includes(name);
      hole.visible = true;
      spareFrame();
      const worn = names.filter(name => wayOf(things[name]) !== '');
      let seen;
      if (isFull || worn.some(name => of(name) > 0.5)) refusedFrames++;
      else seen = [...worn, ...(things.curtain.mask === hole || !hole.visible ? [] : ['the hole'])];
      await null;
      assert.deepEqual(Object.values(things).map(wayOf), before, 'The game finds everything as it left it.');
      assert.equal(hole.visible, true);
      return seen;
    };
    assert.deepEqual(await frame('veil', 'lamp'), undefined, 'the first one stands still');
    assert.deepEqual(await frame('veil', 'lamp'), ['lamp']);
    assert.deepEqual(await frame('veil', 'haze', 'lamp'), ['lamp']);
    // Without a large one all is drawn, and nothing is remembered.
    assert.deepEqual(await frame('lamp'), ['lamp']);
    assert.deepEqual(await frame('haze', 'lamp'), undefined);
    assert.deepEqual(await frame('haze', 'lamp'), ['lamp']);
    assert.deepEqual(await frame('lamp'), ['lamp']);
    // A mask goes only when nothing else helps, and is not seen itself then.
    assert.deepEqual(await frame('curtain', 'lamp'), undefined);
    assert.deepEqual(await frame('curtain', 'lamp'), ['lamp']);
    // What holds too much for another reason is left as it is, and drawn as soon as it can be.
    isFull = true;
    for (let i = 0; i < 12; i++) assert.equal(await frame('lamp'), undefined);
    isFull = false;
    for (let i = 0; i < 2; i++) await frame('lamp');
    assert.deepEqual(await frame('lamp'), ['lamp']);

    // A photograph is drawn outside of the loop.
    assert.equal(await frame('veil'), undefined);
    assert.equal(
      sparing(() => wayOf(things.veil)),
      ''
    );
    assert.equal(wayOf(things.veil), 'blurRadius');
    assert.throws(
      () =>
        sparing(() => {
          throw new Error('The canvas is gone.');
        }),
      /canvas is gone/
    );
    assert.deepEqual(Object.values(things).map(wayOf), before);
  });
});

// Break caught: a window with a blurred ground opened over a scene with a glow on much of it, and one frame held too much.
// The scene never had its glow again, though the window was long gone: only a frame without anything of that size gave it
// back.
test('RK20 what the frames go without comes back by itself, though something else of that size is still there', async () => {
  await shaded(async ({ game, picture, show, compile }) => {
    await compile();
    let refusedFrames = 0;
    const size = { width: 240, height: 80 },
      large = () => show(picture({ scaleX: size.width / 24, scaleY: size.height / 8 })),
      [glow, veil, hole, curtain, drape] = Array.from({ length: 5 }, large);
    Object.assign(game.browser, { stage: game.engine.stage, frame: size, getFrameUsage: () => ({ refusedFrames }) });
    setEffect(glow, { halo: { color: 0xffcc66 } });
    setEffect(veil, { blur: 4 });
    for (const one of [curtain, drape]) one.mask = hole;
    /** One frame of the loop, where the engine draws one effect of that size: what has its own, or nothing at all. */
    const frame = async there => {
      for (const one of [glow, veil, curtain, drape]) one.visible = there.includes(one);
      spareFrame();
      const worn = there.filter(one => wayOf(one) !== '');
      if (worn.length > 1) refusedFrames++;
      // All of it is put back by then.
      await null;
      return worn.length > 1 ? undefined : worn;
    };
    /** After how many frames the scene is whole again once nothing else is there. */
    const whole = async () => {
      for (let frames = 1; frames < 5000; frames++) if ((await frame([glow])).includes(glow)) return frames;
      return Number.POSITIVE_INFINITY;
    };
    for (const [there, first] of [
      [[glow, veil], 1],
      // Here the masks have to go as well, which is found out once.
      [[glow, curtain, drape], 2]
    ]) {
      watchFrames(game);
      assert.deepEqual(await frame([glow]), [glow]);
      const still = [];
      for (let i = 0; i < 4200; i++) if (!(await frame(there))) still.push(i);
      // Now and then a frame is tried with all of it, and stands still. None does after it, and there are ever fewer.
      assert.deepEqual(still.slice(0, first), [0, 1].slice(0, first));
      const tried = still.slice(first);
      assert.ok(tried.length >= 4 && tried.length <= 11, `${tried.length} frames of 70 seconds stood still`);
      assert.ok(
        tried.every((at, i) => at - (tried[i - 1] ?? first) >= (i < 3 ? 60 : 480)),
        String(tried)
      );
      assert.ok((await whole()) <= 480, 'after a long time it takes some seconds');
      // It is as at the first time from then on: what is there for a moment is soon forgotten.
      for (let i = 0; i < 30; i++) await frame(there);
      assert.ok((await whole()) <= 60);
      assert.deepEqual(await frame([glow]), [glow]);
    }
  });
});
