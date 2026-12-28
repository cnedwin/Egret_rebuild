// SPDX-License-Identifier: Apache-2.0
// The clockwork that a game from Cocos Creator 3.8 is given: the order of a frame, timers and tweens, on a genuine engine.
// tests/fixtures/migrate-cocos/time.json holds what Cocos 3.8.8 did in every frame of the same programs, measured in a
// browser under a controlled clock: once with frames of a sixtieth of a second, and once with uneven ones.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, afterEach } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { workspaceModules } from '../../tools/pack-single-file.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  measured = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/migrate-cocos/time.json'), 'utf8'));

// A project in small: the files of the kit, and the engine under the name that they know.
const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-time-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
  },
  load = name => import(pathToFileURL(path.join(project, name)).href),
  kit = Object.fromEntries(
    ['frame.ts', 'timer.ts', 'tween.ts'].map(name => [
      name,
      fs.readFileSync(path.join(root, 'tools/egret-migrate/rewrite/kit-cocos', name), 'utf8')
    ])
  );
put('package.json', '{ "type": "module" }');
put('node_modules/@egret/2d/package.json', '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }');
put('node_modules/@egret/2d/index.mjs', `export * from ${JSON.stringify(import.meta.resolve('@egret/engine'))};\n`);
put(
  'errors.mjs',
  `/** What was thrown where nothing catches it. */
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
for (const [name, text] of Object.entries({
  ...kit,
  'frame.ts': `import { setTimeout } from './errors.mjs';\n${kit['frame.ts']}`
}))
  put(name, text);
const { uncaught } = await load('errors.mjs'),
  { Frame } = await load('frame.ts'),
  { Timers } = await load('timer.ts'),
  { Tweens, tween, easeOf, channels, colorOf } = await load('tween.ts');
afterEach(() => assert.deepEqual(uncaught.splice(0), []));

/** A stage with the clockwork of a game. */
async function open() {
  const engine = await egret.createEngine({ host: host().adapter }),
    timers = new Timers(),
    tweens = new Tweens(),
    layer = engine.createScope().use(new egret.Sprite());
  engine.stage.addChild(layer);
  return { engine, layer, timers, tweens, frame: new Frame([timers, tweens]) };
}
/** What a program did, by the frame. `clock` holds the seconds of each. */
async function play({ things, tweens: moves = {}, timers: rings = {}, acts, steps = 32 }, clock) {
  const { engine, layer, timers, tweens, frame } = await open(),
    log = [],
    shown = [],
    scene = {},
    first = Object.keys(things)[0];
  let now = 0;
  const tell = (...what) => log.push([now, ...what]),
    does = list => {
      for (const [verb, ...given] of list) verbs[verb](...given);
    },
    /** The numbers of a thing, by the names of the program. A colour goes by its parts. */
    inKit = given =>
      Object.fromEntries(
        Object.entries(given).map(([name, value]) => [
          name,
          value?.colour ? channels(colorOf(Object.fromEntries(value.colour.map((part, i) => ['rgb'[i], part])))) : value
        ])
      ),
    numbers = value =>
      typeof value === 'number'
        ? [value]
        : 'r' in value
          ? Object.values(channels(colorOf(value)))
          : Object.values(value).flatMap(numbers);
  for (const [name, { kind, of, ...own }] of Object.entries(things)) {
    const { holder, view } = scene[of] ?? { holder: new egret.Sprite(), view: new egret.Sprite() };
    if (!of) layer.addChild(holder).addChild(view);
    const target = Object.assign(kind === 'plain' ? {} : view, inKit(own));
    scene[name] = {
      kind,
      holder,
      view,
      target,
      part: kind === 'part' ? name : undefined,
      names: Object.keys(own),
      own: timers.of(view)
    };
  }
  const build = ({ on = first, do: list }) => {
      const { target, part } = scene[on],
        it = tween(target, { part }),
        inside = one => (Array.isArray(one) ? build({ on, do: one }) : one?.do ? build(one) : one);
      for (const [verb, ...given] of list) {
        if (verb === 'to' || verb === 'by') {
          const [seconds, goal, { easing, hears } = {}] = given;
          it[verb](seconds, inKit(goal), {
            ...(easing && { easing }),
            ...(hears && {
              onStart: () => tell(`${hears} begins`),
              onUpdate: share => tell(`${hears} goes on`, share),
              onComplete: () => tell(`${hears} ends`)
            })
          });
        } else if (verb === 'call') {
          const [name, ...then] = given;
          it.call(() => {
            tell(name);
            does(then);
          });
        } else it[verb](...given.map(inside));
      }
      return it;
    },
    made = Object.fromEntries(Object.entries(moves).map(([name, one]) => [name, build(one)])),
    calls = Object.fromEntries(
      Object.entries(rings).map(([name, { does: then = [] }]) => [
        name,
        seconds => {
          tell(name, seconds);
          does(then);
        }
      ])
    ),
    ownOf = name => scene[rings[name].on ?? first].own,
    verbs = {
      start: name => made[name].start(tweens),
      stop: name => made[name].stop(),
      stopAll: name => tweens.stop(scene[name].target, scene[name].part),
      pause: name => (made[name].paused = true),
      resume: name => (made[name].paused = false),
      speed: (name, by) => made[name].timeScale(by),
      schedule(name, { every, times, delay, once } = rings[name]) {
        if (once !== undefined) ownOf(name).once(calls[name], once);
        else ownOf(name).every(calls[name], every, { ...(times !== undefined && { times: times + 1 }), delay });
      },
      unschedule: name => ownOf(name).stop(calls[name]),
      unscheduleAll: name => scene[name].own.stopAll(),
      off: name => (scene[name].view.visible = false),
      on: name => (scene[name].view.visible = true),
      offHolder: name => (scene[name].holder.visible = false),
      onHolder: name => (scene[name].holder.visible = true),
      take: name => scene[name].holder.removeChild(scene[name].view),
      put: name => scene[name].holder.addChild(scene[name].view),
      destroy: name => frame.discard(scene[name].view)
    },
    plan = acts ?? Object.keys(moves).map(name => [1, 'touch', 'start', name]),
    act = place => does(plan.filter(([at, where]) => at === now && where === place).map(([, , ...what]) => what));
  // It leads the program: its calls come before those of all others.
  frame.add({ update: () => act('update'), lateUpdate: () => act('late') });
  timers.every(() => act('timer'));
  frame.step(1 / 60);
  while (now < steps) {
    now++;
    act('touch');
    frame.step(clock[now - 1]);
    shown.push(
      Object.values(scene).flatMap(({ target, names }) =>
        names.flatMap(name => (target.isDisposed ? [null] : numbers(target[name])))
      )
    );
  }
  await engine.dispose();
  return { log, shown };
}

/** Where two lists of numbers and names are not the same, up to a millionth. */
const isSame = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-6 : a === b),
  differ = (ours, theirs) => ours.length !== theirs.length || ours.some((one, i) => !isSame(one, theirs[i]));
/** The first step in which a program did something else than the original. */
function compare(name, { log, shown }, told) {
  const at = log.findIndex((line, i) => differ(line, told.log[i] ?? []));
  if (at >= 0 || log.length < told.log.length)
    return `${name}: call ${at} was ${JSON.stringify(log[at])}, not ${JSON.stringify(told.log[at < 0 ? log.length : at])}`;
  let row = 0;
  for (const [i, ours] of shown.entries()) {
    if (told.shown[row + 1]?.[0] === i + 1) row++;
    const theirs = told.shown[row]?.slice(1) ?? [];
    if (differ(ours, theirs))
      return `${name}: step ${i + 1} showed ${JSON.stringify(ours)}, not ${JSON.stringify(theirs)}`;
  }
}

for (const kind of ['tweens', 'timers'])
  for (const clock of ['even', 'uneven'])
    test(`${kind} do in every frame what those of Cocos do, with ${clock} frames`, async () => {
      const wrong = [];
      for (const [name, program] of Object.entries(measured[kind])) {
        const found = compare(name, await play(structuredClone(program), measured.clocks[clock][kind]), program[clock]);
        if (found) wrong.push(found);
      }
      assert.deepEqual(wrong, []);
    });

test('a frame calls everyone in the order of Cocos', async () => {
  const wrong = [];
  for (const [name, { lives, acts, log }] of Object.entries(measured.lives)) {
    const ours = await live(lives, acts);
    const at = log.findIndex((line, i) => line !== ours[i]);
    if (at >= 0 || ours.length > log.length)
      wrong.push(`${name}: ${ours.slice(at - 2, at + 4).join(', ')}; not ${log.slice(at - 2, at + 4).join(', ')}`);
  }
  assert.deepEqual(wrong, []);
});
/** The calls of some that live on the stage, for seven frames. */
async function live(lives, acts) {
  const { engine, layer, timers, tweens, frame } = await open(),
    log = [],
    made = {};
  let now = 0;
  const tell = (who, what) => log.push(`${now} ${who} ${what}`),
    does = (who, place) => {
      for (const [at, one, where, verb, ...given] of acts)
        if (at === now && one === who && where === place) verbs[verb](...given);
    },
    goes = name => {
      tell(name, 'enable');
      made[name].stop = frame.add(made[name].one);
    },
    verbs = {
      make(name) {
        const { order, has = ['start', 'update', 'late'] } = lives[name],
          call = what => () => {
            tell(name, what);
            does(name, what);
          },
          calls = { start: call('start'), update: call('update'), late: call('late') },
          view = layer.addChild(
            new (class extends egret.Sprite {
              dispose() {
                if (!this.isDisposed) tell(name, 'destroy');
                super.dispose();
              }
            })()
          );
        made[name] = {
          view,
          one: {
            order,
            ...(has.includes('start') && { start: calls.start }),
            ...(has.includes('update') && { update: calls.update }),
            ...(has.includes('late') && { lateUpdate: calls.late })
          }
        };
        tell(name, 'load');
        goes(name);
      },
      off(name) {
        const { stop } = made[name];
        if (stop === undefined) return;
        tell(name, 'disable');
        made[name].stop = undefined;
        stop();
      },
      on: goes,
      destroy(name) {
        verbs.off(name);
        frame.discard(made[name].view);
      }
    },
    arrange = { timer: run => timers.once(run), tween: run => tween({}).call(run).start(tweens) };
  frame.step(1 / 60);
  while (now < 7) {
    now++;
    if (now === 1) for (const [name, { later }] of Object.entries(lives)) if (!later) verbs.make(name);
    for (const [at, who, where] of acts)
      if (at - (where === 'timer') === now)
        arrange[where]?.(() => {
          tell(who, where);
          does(who, where);
        });
    for (const who of Object.keys(lives)) does(who, 'touch');
    frame.step(1 / 60);
  }
  const told = [...log];
  await engine.dispose();
  return told;
}

test('the curves have the shapes of Cocos', () => {
  for (const [name, points] of Object.entries(measured.curves))
    assert.ok(
      !differ(
        points.map((_, i) => easeOf(name)(i / 10)),
        points
      ),
      name
    );
  assert.equal(Object.keys(measured.curves).length, 44);
});

test('what has a view rests while that is hidden, and ends with it', async () => {
  const { engine, layer, frame } = await open(),
    view = new egret.Sprite(),
    calls = [],
    one = {
      start: () => calls.push('start'),
      update: () => calls.push('update'),
      lateUpdate: () => calls.push('late')
    },
    sees = (...told) => {
      frame.step(1 / 60);
      assert.deepEqual(calls.splice(0), told);
    };
  // What is added again is still there only once, by what was said last. Its view is not on the stage yet.
  frame.add(one);
  frame.add(one, view);
  sees();
  layer.addChild(view);
  sees('start', 'update', 'late');
  layer.visible = false;
  sees();
  layer.visible = true;
  sees('update', 'late');
  view.dispose();
  sees();
  await engine.dispose();
});

test('what is discarded is hidden at once, and gone when the frame is over', async () => {
  const { engine, layer, frame } = await open(),
    view = layer.addChild(new egret.Sprite()),
    seen = [];
  frame.add({
    update() {
      frame.discard(view);
      seen.push([view.visible, view.isDisposed]);
    }
  });
  frame.step(1 / 60);
  frame.step(1 / 60);
  assert.deepEqual(seen, [
    [false, false],
    [false, true]
  ]);
  await engine.dispose();
});

test('timers and tweens end without a word with a view that is gone', async () => {
  const { engine, layer, timers, tweens, frame } = await open(),
    [view, other] = [new egret.Sprite(), new egret.Sprite()].map(one => layer.addChild(one)),
    color = channels(0),
    calls = [],
    own = timers.of(view);
  tween(color, { owner: view }).to(1, { r: 255 }).start(tweens);
  tween(view, { part: 'UIOpacity' }).to(1, { alpha: 0 }).start(tweens);
  tween(other)
    .call(() => other.dispose())
    .to(1, { x: 100 })
    .call(() => calls.push('tween'))
    .start(tweens);
  own.every(() => {
    calls.push('timer');
    view.dispose();
  });
  own.every(() => calls.push('another timer'));
  for (let i = 0; i < 5; i++) frame.step(0.5);
  assert.deepEqual([calls, color.r, view.alpha], [['timer'], 0, 1]);
  await engine.dispose();
});

test('a timer can be held, and stopped', async () => {
  const { engine, timers, frame } = await open();
  let rings = 0;
  const timer = timers.every(() => rings++, 0.2),
    after = frames => {
      for (let i = 0; i < frames; i++) frame.step(0.1);
      return rings;
    };
  assert.equal(after(5), 2);
  timer.paused = true;
  assert.equal(after(5), 2);
  timer.paused = false;
  assert.equal(after(2), 3);
  timer.stop();
  assert.equal(after(5), 3);
  await engine.dispose();
});

test('a tween that was stopped changes nothing more', async () => {
  const { engine, tweens, frame } = await open(),
    [one, two, three] = [{ x: 0 }, { x: 0 }, { x: 0 }],
    calls = [],
    own = tween(one)
      .call(() => own.stop())
      .set({ x: 5 })
      .to(1, { x: 10 })
      .start(tweens);
  tween(two).to(1, { x: 10 }).start(tweens);
  tween(three)
    .to(1, { x: 10 })
    .call(() => calls.push('three'))
    .start(tweens);
  frame.step(0.5);
  frame.step(0.5);
  assert.deepEqual([one.x, two.x, three.x], [0, 5, 5]);
  tweens.stop(two);
  frame.step(0.2);
  assert.deepEqual([one.x, two.x, three.x], [0, 5, 7]);
  tweens.stopAll();
  frame.step(0.5);
  assert.deepEqual([one.x, two.x, three.x, calls], [0, 5, 7, []]);
  await engine.dispose();
});

test('what takes no time goes on for ever once in every frame, and is the same backwards', async () => {
  const { engine, tweens, frame } = await open(),
    calls = [],
    say = word => tween({}).call(() => calls.push(word));
  for (const one of [say('a').repeatForever(), say('b').repeat(Infinity), say('c').reverseTime()]) one.start(tweens);
  for (let i = 0; i < 3; i++) frame.step(1 / 60);
  assert.equal(calls.join(' '), 'a b c a b a b');
  await engine.dispose();
});

test('an error is told once, and nothing else minds it', async () => {
  const { engine, layer, timers, tweens, frame } = await open(),
    thing = { x: 0 },
    calls = [],
    fails = name => () => {
      calls.push(name);
      throw new Error(`no ${name}`);
    },
    views = [
      new (class extends egret.Sprite {
        dispose() {
          super.dispose();
          fails('dispose')();
        }
      })(),
      new egret.Sprite()
    ];
  for (const view of views) frame.discard(layer.addChild(view));
  frame.add({ start: fails('start'), update: fails('update'), lateUpdate: fails('late') });
  timers.every(fails('timer'));
  tween(Object.defineProperty({}, 'x', { get: () => 0, set: fails('x') }))
    .to(1, { x: 1 })
    .start(tweens);
  tween(thing).call(fails('call')).to(0.1, { x: 1 }).start(tweens);
  frame.step(0.1);
  frame.step(0.1);
  const names = ['start', 'update', 'x', 'call', 'late', 'dispose', 'update', 'timer', 'late'];
  assert.deepEqual(calls, names);
  assert.deepEqual(
    uncaught.splice(0),
    names.map(name => `no ${name}`)
  );
  assert.deepEqual([thing.x, ...views.map(view => view.isDisposed)], [1, true, true]);
  await engine.dispose();
});

test('a strict compiler finds nothing wrong in the kit, nor in a class that uses it', () => {
  for (const [name, text] of Object.entries(kit)) put(`typed/src/kit/${name}`, text);
  put(
    'typed/src/Lamp.ts',
    `import { Sprite } from '@egret/2d';
import { Frame, type Living } from './kit/frame.ts';
import { Timers, type Timer } from './kit/timer.ts';
import { channels, colorOf, tween, Tweens, type Tween } from './kit/tween.ts';

const timers = new Timers(),
  tweens = new Tweens(),
  frame = new Frame([timers, tweens]);

export class Lamp implements Living {
  readonly view = new Sprite();
  readonly at = { x: 0, y: 0 };
  glow = 0;
  readonly #timers = timers.of(this.view);
  #float: Tween<Sprite> | undefined;
  #blinks: Timer | undefined;

  constructor() {
    frame.add(this, this.view);
  }
  start(): void {
    this.#blinks = this.#timers.every(this.#blink, 0.5, { times: 4, delay: 1 });
    this.#timers.once(() => frame.discard(this.view), 3);
    this.#float = tween(this.view)
      .repeatForever(tween(this.view).by(1.2, { y: 4 }, { easing: 'sineInOut' }).by(1.2, { y: -4 }))
      .start(tweens);
    tween(this).to(0.3, { glow: 1 }).start(tweens);
    tween<Lamp>(this).to(0.3, { at: { x: 5 } }, { onUpdate: share => (this.glow = share) }).set({ glow: 2 }).start(tweens);
    tween(this.view, { part: 'UIOpacity' }).to(0.2, { alpha: 0 }).call(() => this.close()).start(tweens);
  }
  update(seconds: number): void {
    this.glow += seconds;
  }
  close(): void {
    this.#blinks?.stop();
    this.#timers.stop(this.#blink);
    this.#float?.stop();
    tweens.stop(this.view, 'UIOpacity');
  }
  paint(look: (color: number) => void): void {
    const color = channels(0xffcc00);
    tween(color, { owner: this.view })
      .to(0.2, channels(0xffffff), { onUpdate: () => look(colorOf(color)) })
      .parallel(tween(this.at).to(0.1, { x: 1 }), tween(this.view).delay(1))
      .union()
      .repeat(2)
      .start(tweens);
    // @ts-expect-error A view has no such number.
    tween(this.view).to(1, { left: 5 });
    // @ts-expect-error There is no such curve.
    tween(this.view).to(1, { x: 5 }, { easing: 'quadOutBack' });
  }
  readonly #blink = (seconds: number): void => {
    this.glow = seconds;
  };
}
`
  );
  put('typed/egret2d.d.ts', "export * from '@egret/engine';\n");
  const compilerOptions = {
    ...{
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      allowImportingTsExtensions: true,
      noEmit: true
    },
    ...{ strict: true, noUncheckedIndexedAccess: true, noUnusedLocals: true, noUnusedParameters: true },
    ...{ erasableSyntaxOnly: true, verbatimModuleSyntax: true, skipLibCheck: true, types: [] },
    paths: {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      '@egret/2d': ['./egret2d.d.ts']
    }
  };
  put('typed/tsconfig.json', JSON.stringify({ compilerOptions, include: ['src/**/*'] }));
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(project, 'typed'), '--pretty', 'false'],
    { encoding: 'utf8' }
  );
  assert.equal(stdout + stderr, '');
});
