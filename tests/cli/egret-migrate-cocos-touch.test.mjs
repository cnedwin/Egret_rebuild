// SPDX-License-Identifier: Apache-2.0
// Fingers, buttons, lists and pages that a game from Cocos Creator 3.8 is given, on a genuine engine, stage and pointer input.
// tests/fixtures/migrate-cocos/touch.json holds what Cocos 3.8.8 did in every frame while the same fingers went the same
// ways, measured in a browser under a controlled clock: once with frames of a sixtieth of a second, and once with uneven ones.
// The page around the game is the test's own: a canvas that nothing is drawn on, which tells of a mouse and its wheel.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, afterEach } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createSkinUi } from '@egret/engine/web/skin';
import { SINGLE_FILE_ENTRIES, STUDIO_ENTRIES, workspaceModules } from '../../tools/pack-single-file.mjs';
import { host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  kit = path.join(root, 'tools/egret-migrate/rewrite/kit-cocos'),
  measured = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/migrate-cocos/touch.json'), 'utf8'));

// A project in small: the files of the kit, and the engine under the name that they know.
const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-touch-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
  },
  load = name => import(pathToFileURL(path.join(project, name)).href),
  sources = fs.readdirSync(kit).map(name => [name, fs.readFileSync(path.join(kit, name), 'utf8')]);
put('package.json', '{ "type": "module" }');
put('node_modules/@egret/2d/package.json', '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }');
put(
  'node_modules/@egret/2d/index.mjs',
  ['@egret/engine', '@egret/engine/shader2d']
    .map(entry => `export * from ${JSON.stringify(import.meta.resolve(entry))};\n`)
    .join('')
);
put(
  'page.mjs',
  `/** What was thrown where nothing catches it. */
export const uncaught = [];
export const setTimeout = run => {
  try {
    run();
  } catch (error) {
    uncaught.push(error.message);
  }
};
/** Who the window tells of a finger that comes down, before the game hears of it. */
export const hearers = new Set();
export const window = {
  addEventListener: (kind, hear, isFirst) => void (kind === 'pointerdown' && isFirst && hearers.add(hear)),
  removeEventListener: (kind, hear, isFirst) => void (kind === 'pointerdown' && isFirst && hearers.delete(hear))
};
`
);
const GIVEN = { 'frame.ts': 'setTimeout', 'touch.ts': 'window' };
for (const [name, text] of sources)
  put(name, name in GIVEN ? `import { ${GIVEN[name]} } from './page.mjs';\n${text}` : text);
const { hearers, uncaught } = await load('page.mjs'),
  { Frame } = await load('frame.ts'),
  { picture } = await load('picture.ts'),
  { face, isOn, letThrough, meetTouches, onTouch, press } = await load('touch.ts'),
  { pages, scroll, scrollBar } = await load('scroll.ts');
afterEach(() => assert.deepEqual(uncaught.splice(0), []));

/** An interface on a stage of 1280 by 720, with fingers and a mouse that go where a case says. */
async function open(t) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new egret.Sprite())),
    type = egret.createAssetType('test-pictures', egret.isTexture),
    pointer = createPointerInput({ engine, scope, width: 1280, height: 720 }),
    window = { x: 0, y: 0, width: 1280, height: 720 },
    canvas = Object.assign(new EventTarget(), window);
  t.after(() => engine.dispose());
  engine.assets.register(type, {
    load: async () =>
      egret.createTexture(egret.createImageData2D({ width: 4, height: 4, pixels: new Uint8Array(4 * 4 * 4) })),
    dispose: texture => texture.dispose()
  });
  const game = {
      ...{ engine, scope, ui: layer, fontFamily: 'Arial', canvas, screen: window, safe: window },
      browser: {
        ...{ pointer, stage: engine.stage, frame: window, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
        toStage: (x, y) => ({ x, y }),
        loadTexture: name => engine.assets.acquire(egret.createAssetRef(type, `files/${name}`))
      }
    },
    ui = createSkinUi(game, { locale: 'zh-CN', onError: error => assert.fail(error.message) }),
    held = new Map(),
    place = (globalX, globalY) => ({ globalX, globalY, buttons: 1, timestamp: performance.now() }),
    tellPage = (kind, clientX, clientY, more) =>
      canvas.dispatchEvent(Object.assign(new Event(kind, { cancelable: true }), { clientX, clientY, ...more })),
    finger = {
      down(x, y, id = 0, pointerType = 'touch') {
        for (const hear of hearers) hear({ clientX: x, clientY: y });
        held.set(id, pointer.begin({ pointerId: id, pointerType, ...place(x, y) }));
      },
      move(x, y, id = 0) {
        if (held.has(id)) pointer.move(held.get(id), place(x, y));
      },
      up(x, y, id = 0) {
        pointer.end(held.get(id), place(x, y));
        held.delete(id);
      },
      cancel(_x, _y, id = 0) {
        pointer.cancel(held.get(id), 'pointercancel');
        held.delete(id);
      }
    },
    mouse = {
      move(x, y) {
        tellPage('pointermove', x, y, { pointerType: 'mouse' });
        finger.move(x, y, 9);
      },
      down: (x, y) => finger.down(x, y, 9, 'mouse'),
      up: (x, y) => finger.up(x, y, 9),
      wheel: (x, y, deltaY) => tellPage('wheel', x, y, { deltaY })
    };
  await ui.pictures.load(['own', 'up', 'down', 'off']);
  return { ui, layer, frame: framesOf(engine), pointer, finger, mouse };
}
/** Frames in which the engine goes on as well, by which an interface moves. */
function framesOf(engine) {
  const frame = new Frame([]),
    step = frame.step.bind(frame);
  let now = 0;
  engine.advanceTime(now);
  frame.step = seconds => {
    engine.advanceTime((now += seconds));
    step(seconds);
  };
  return frame;
}

/** Whether numbers, or lists of them, are the same but for a thousandth. */
const isNear = (a, b) =>
  Array.isArray(b)
    ? a.length === b.length && b.every((one, i) => isNear(a[i], one))
    : typeof b === 'number'
      ? Math.abs(a - b) <= 0.001
      : a === b;
function assertNear(got, want, what) {
  if (!isNear(got, want)) assert.deepEqual(got, want, what);
}
/**
 * Does what each program of a kind says, and compares what is seen and heard in every frame. `make` makes the things of a
 * program, and says where its fingers are counted from, what else it can do, and what is to be seen. `change` says where it
 * is to be otherwise than in the original.
 */
function playAll(kind, steps, make, change = want => want) {
  for (const [name, program] of Object.entries(measured[kind]))
    test(`${kind}: ${name}`, async t => {
      for (const clock of 'heard' in program ? ['even'] : ['even', 'uneven']) {
        const { seconds, milliseconds } = measured.clocks[clock],
          { finger, frame, ...stage } = await open(t),
          want = change(program[clock] ?? program, name),
          heard = [],
          opened = [];
        let step = 0;
        const {
          origin: [left, top] = [0, 0],
          place = (x, y) => [x + left, y + top],
          verbs,
          look
        } = make({
          ...{ ...program, ...stage, frame, tell: (...what) => heard.push([step, ...what]) }
        });
        t.mock.timers.enable({ apis: ['Date'], now: 0 });
        // The second that it has been there before a finger comes.
        for (const passed of measured.clocks.even.seconds.slice(0, 60)) {
          frame.step(passed);
          opened.push(look?.());
        }
        if (program.opened) assertNear(opened.slice(0, program.opened.length), program.opened, `${clock}, at first`);
        if (look) assertNear(opened.at(-1), program.first, `${clock}, before anything happens`);
        heard.length = 0;
        t.mock.timers.setTime(100);
        for (step = 1; step <= (program.steps ?? steps); step++) {
          for (const [, what, ...given] of program.acts.filter(([at]) => at === step)) {
            const [x, y, id] = given;
            if (what in finger) finger[what](...place(x, y), id);
            else verbs[what](...given);
          }
          t.mock.timers.setTime(milliseconds[step - 1]);
          frame.step(seconds[step - 1]);
          if (want.shown?.[step - 1] !== undefined) assertNear(look(), want.shown[step - 1], `${clock}, frame ${step}`);
        }
        t.mock.timers.reset();
        assertNear(heard, want.heard, `${clock}, what is heard`);
      }
    });
}

/** How large something is seen. */
const scaleOf = part => (part.localToGlobal(100, 0).x - part.localToGlobal(0, 0).x) / 100;
playAll(
  'buttons',
  24,
  ({ look, own = {}, inner, enabled, ui, layer, frame, mouse, tell }) => {
    const around = ui.box({ in: layer, x: 300, y: 200, width: 400, height: 300 }),
      button = ui.button({
        ...{ in: around, centerX: 0, centerY: 0, width: 200, height: 100, scale: own.scale, enabled },
        ...{ skin: face(own.picture ?? 'own', { tint: own.color }), onTap: () => tell('click') }
      }),
      part =
        inner &&
        picture(ui, {
          ...{ in: button, centerX: 0, centerY: 0, width: 100, height: 50, picture: 'own' },
          ...{ scale: inner.scale, tint: inner.color }
        }),
      shown = part ?? button;
    onTouch(around, Object.fromEntries(['start', 'end', 'cancel'].map(what => [what, () => tell(`around ${what}`)])));
    if (Object.keys(look).length) press(frame, button, { ...look, target: part });
    return {
      origin: [400, 300],
      verbs: {
        enable: () => (button.enabled = true),
        disable: () => (button.enabled = false),
        hide: () => (button.visible = false),
        show: () => (button.visible = true),
        size: to => (shown.scaleX = shown.scaleY = to),
        mouse: (what, x, y) => mouse[what](x + 400, y + 300)
      },
      look() {
        const { tint = 0xffffff, picture } = part ?? button.parts.icon;
        return look.scale ? scaleOf(shown) : look.pictures ? picture : tint;
      }
    };
  },
  ({ shown, heard }, name) => ({
    // One that is hidden has lost its finger, and comes up. In the original it is still down when it is seen again.
    shown: name === 'pictures, hidden meanwhile' ? shown.map((one, i) => (i >= 3 ? 'up' : one)) : shown,
    heard
  })
);

playAll('fingers', 10, ({ things, ui, layer, frame, pointer, tell }) => {
  const own = {},
    parts = {},
    verbs = {
      gone: name => frame.discard(own[name]),
      hide: name => (own[name].visible = false),
      show: name => (own[name].visible = true),
      off: name => (own[name].enabled = false),
      on: name => (own[name].enabled = true)
    };
  for (const [name, { in: holder, at, everywhere, ...more }] of Object.entries(things)) {
    if (everywhere) {
      // Whether a finger is anybody's is settled as it comes down.
      const free = new Map();
      pointer.observe(({ kind, target, contact: { session, globalX: x, globalY: y } }) => {
        if (kind === 'begin' && target === undefined) free.set(session, { x, y });
        const was = free.get(session);
        if (was === undefined) return;
        tell(name, kind === 'begin' ? 'start' : kind, x, y, x - was.x, y - was.y);
        free.set(session, { x, y });
      });
      continue;
    }
    const { hears, button, off, hidden, clicked, pulls, blocks, room, hides, ends } = more,
      [x, y, width, height] = at,
      place = { in: parts[holder] ?? layer, x, y, width, height };
    if (button)
      parts[name] = own[name] = ui.button({
        ...{ ...place, enabled: !off, skin: face() },
        onTap() {
          tell(name, 'click');
          verbs[clicked]?.(name);
        }
      });
    else if (room) {
      own[name] = scroll(ui, frame, { ...place, horizontal: false, inertia: false });
      own[name].enabled = !off;
      parts[name] = own[name].content;
      ui.box({ in: parts[name], width, height: height + 600 });
    } else {
      const part = (parts[name] = own[name] = ui.box({ ...place, solid: blocks })),
        hear =
          what =>
          ({ x, y, dx, dy, fromX }) => {
            tell(name, what, x, y, dx, dy);
            if (hides === what) part.visible = false;
            if (ends === what) part.dispose();
            if (pulls && what === 'move' && x - fromX > 20) verbs.off(pulls);
          };
      if (hears) onTouch(part, Object.fromEntries(['start', 'move', 'end', 'cancel'].map(what => [what, hear(what)])));
    }
    if (hidden) own[name].visible = false;
  }
  return { verbs };
});

/** Tells what an area calls, under the names of the original: of frames in a row in which it scrolls, the first. */
function hear(area, tell) {
  let last;
  const say = name => {
    if (name !== 'scrolling' || last !== name) tell(name);
    last = name;
  };
  Object.assign(area, {
    onStart: () => say('scroll-began'),
    onScroll: () => say('scrolling'),
    onEnd: () => say('scroll-ended'),
    onEdge: edge => say(`scroll-to-${edge}`),
    onBounce: edge => say(`bounce-${edge}`),
    onRelease: () => say('touch-up')
  });
}
for (const kind of ['scrolls', 'bars'])
  playAll(kind, 100, ({ room, content, look, scale, turned, bar, row, stops, ui, layer, frame, mouse, tell }) => {
    const [width, height] = room,
      [middleX, middleY] = [100 + width / 2, 100 + height / 2],
      area = scroll(ui, frame, {
        ...{ in: layer, x: middleX, y: middleY, width, height, anchor: [width / 2, height / 2] },
        ...{ scale, rotation: turned, ...look }
      }),
      inside = ui.box({ in: area.content, width: content[0], height: content[1] });
    let strip, handle, line;
    hear(area, name => {
      tell(name);
      if (stops && name === 'touch-up') area.enabled = false;
    });
    if (row) {
      const [x, y, width, height] = row;
      line = ui.box({ in: area.content, x, y, width, height });
      onTouch(line, {});
    }
    if (bar) {
      const { vertical = true, hideSeconds, picture: isPicture, alpha } = bar,
        [x, y, wide, high] = vertical ? [288, 10, 12, 380] : [10, 388, 280, 12],
        place = { in: area, x, y, width: wide, height: high };
      strip = isPicture ? picture(ui, { ...place, alpha, picture: 'own' }) : ui.box(place);
      handle = picture(ui, {
        ...{ in: strip, ...(vertical ? { x: 2, y: 0, width: 8, height: 30 } : { x: 0, y: 2, width: 30, height: 8 }) },
        ...{ alpha, picture: 'own' }
      });
      scrollBar(area, handle, { vertical, hideSeconds });
    }
    return {
      place(x, y) {
        const { x: globalX, y: globalY } = area.localToGlobal(x, y);
        return [globalX, globalY];
      },
      verbs: {
        to: (place, seconds, eases) => area.scrollTo(place, seconds, eases),
        start: seconds => area.scrollTo({ y: 0 }, seconds),
        end: seconds => area.scrollTo({ y: area.maxY }, seconds),
        stop: () => area.stop(),
        grow: (width, height) => inside.set({ width, height }),
        room: (width, height) => area.set({ width, height }),
        hide: () => (area.visible = false),
        show: () => (area.visible = true),
        off: () => (area.enabled = false),
        on: () => (area.enabled = true),
        put: (x, y) => ([area.scrollX, area.scrollY] = [-x, -y]),
        gone: () => frame.discard(line),
        wheel: deltaY => mouse.wheel(middleX, middleY, deltaY)
      },
      look() {
        const [x, y] = [0 - area.scrollX, 0 - area.scrollY];
        if (!bar) return [x, y];
        const { width, height } = handle.area,
          back = bar.picture ? strip.alpha : 1;
        return [
          ...[y, handle.x, handle.y, width, height],
          ...[bar.picture ? back * 255 : null, handle.alpha * 255, handle.alpha * back]
        ];
      }
    };
  });

playAll('pages', 100, ({ room, count, look, gap, wide, ui, layer, frame, tell }) => {
  const [width, height] = room,
    area = pages(ui, frame, { in: layer, x: 100, y: 100, width, height, free: wide !== undefined, ...look });
  if (gap) {
    // As a skin that was made from a scene has them: in one box, which leaves room beside the first and the last.
    const beside = (width - (wide ?? width)) / 2,
      row = ui.box({ in: area.content, height, layout: 'row', gap, padding: [0, beside, 0, beside] });
    for (let i = 0; i < count; i++) ui.box({ in: row, width: wide ?? width, height });
  } else
    for (let i = 0; i < count; i++)
      ui.box({ in: area.content, width, height, ...(look.vertical ? { y: i * height } : { x: i * width }) });
  hear(area, name => name !== 'scrolling' && !name.startsWith('scroll-to') && tell(name, area.page));
  area.onTurn = page => tell('page-turning', page);
  return {
    origin: [100, 100],
    verbs: { to: (page, seconds) => area.turnTo(page, seconds) },
    look: () => [0 - area.scrollX, 0 - area.scrollY, area.page]
  };
});

// The engine has toggles, groups and sliders of its own, which a skin from Cocos uses as they are. Here is where those differ.
const CONTROLS = {
  // Nobody is told of what code sets.
  'a toggle': ({ shown, heard }) => ({
    shown,
    heard: heard.filter(([step, , what]) => what === 'toggle' && step < 5).map(([step, i, , on]) => [step, i, on])
  }),
  'a toggle that is off': ({ shown }) => ({ shown, heard: [] }),
  'a toggle under two fingers': ({ shown, heard }) => ({
    shown,
    heard: heard.filter(([, , what]) => what === 'toggle').map(([step, i, , on]) => [step, i, on])
  }),
  // Only the one that a finger turns on tells of it, and code can turn that off again.
  'some, of which one is on': ({ shown }) => ({
    shown: [...shown.slice(0, 7), ...Array(2).fill([false, false, false])],
    heard: [
      [1, 0, true],
      [5, 2, true]
    ]
  }),
  // A finger that came down beside the thumb brings it there, and does not move it any more.
  'a slider': ({ shown, heard }) => ({
    shown: shown.map(share => (share === 0.15 ? 0.2 : share)),
    heard: heard.filter(([step, what]) => what === 'slide' && step !== 7).map(([step, , share]) => [step, share])
  }),
  // In the original the next finger beside the thumb does nothing.
  'a slider, let go beside it': ({ shown }) => ({
    shown: shown.map((share, i) => (i < 3 ? share : 0.2)),
    heard: [
      [2, 1],
      [4, 0.2]
    ]
  })
};
measured.controls = Object.fromEntries(Object.keys(CONTROLS).map(name => [name, measured.controls[name]]));
playAll(
  'controls',
  18,
  ({ toggles, off, group, slider, ui, layer, tell }) => {
    const around = ui.box({ in: layer, x: 100, y: 100, width: 400, height: 300 }),
      stage = { origin: [100, 100] };
    if (slider !== undefined) {
      const made = ui.slider({
        ...{ in: around, width: 200, height: 20, max: 1, value: slider, seconds: 0, onChange: tell },
        skin: (ui, root) => ({
          track: ui.box({ in: root, left: -10, right: -10, height: '100%' }),
          thumb: picture(ui, { in: root, centerY: 0, width: 20, height: 40, picture: 'own' })
        })
      });
      return { ...stage, verbs: { set: (_, to) => (made.value = to) }, look: () => made.value };
    }
    const all = toggles.map((on, i) => {
      const look = {
        ...{ in: around, x: i * 120, width: 100, height: 100, skin: face(), enabled: i !== off, on },
        onChange: on => tell(i, on)
      };
      return group === undefined ? ui.toggle(look) : ui.radio({ ...look, group: 'some', value: i });
    });
    return { ...stage, verbs: { set: (i, on) => (all[i].isOn = on) }, look: () => all.map(({ isOn }) => isOn) };
  },
  (want, name) => CONTROLS[name](want)
);

test('a part is touched only while somebody hears of it', async t => {
  const { ui, layer, finger } = await open(t),
    heard = [],
    place = { in: layer, width: 100, height: 100 };
  ui.button({ ...place, skin: face(), onTap: () => heard.push('what is under it') });
  const above = ui.box(place),
    stops = ['one', 'another'].map(name => onTouch(above, { end: () => heard.push(name) })),
    tap = () => {
      finger.down(50, 50);
      finger.up(50, 50);
      return heard.splice(0);
    };
  assert.deepEqual(tap(), ['one', 'another']);
  stops[0]();
  stops[0]();
  assert.deepEqual(tap(), ['another']);
  stops[1]();
  assert.deepEqual(tap(), ['what is under it']);
  // One that is touched for another reason stays so.
  const wall = ui.box({ ...place, solid: true });
  onTouch(wall, { end: () => heard.push('the wall') })();
  assert.deepEqual(tap(), []);
});

test('a toggle with a skin of its own meets fingers as a button does', async t => {
  const { ui, layer, finger } = await open(t),
    heard = [],
    skin = (ui, root) => {
      const mark = picture(ui, { in: root, width: 100, height: 100, picture: 'own' });
      meetTouches(root);
      return { show: (_, isOn = false) => void (mark.visible = isOn) };
    };
  onTouch(ui.box({ in: layer, width: 300, height: 100 }), { start: () => heard.push('what is under it') });
  const toggle = ui.toggle({ in: layer, width: 100, height: 100, skin, onChange: on => heard.push(on) }),
    radios = [1, 2].map(value =>
      ui.radio({
        ...{ in: layer, x: 50 + value * 50, width: 50, height: 100, skin, group: 'some', value },
        onChange: () => heard.push(value)
      })
    ),
    over = ui.box({ in: layer, width: 300, height: 100, solid: true, visible: false }),
    does = act => {
      act();
      return heard.splice(0);
    },
    tap = x => {
      finger.down(x, 50);
      finger.up(x, 50);
    };
  assert.deepEqual(
    does(() => [50, 50, 120, 170, 120].forEach(tap)),
    [true, false, 1, 2, 1]
  );
  // Both fingers are one, of which the first that is lifted taps, whatever lies over it by then.
  assert.deepEqual(
    does(() => {
      finger.down(20, 50, 0);
      finger.down(70, 50, 1);
      over.visible = true;
      finger.up(70, 50, 1);
      finger.up(20, 50, 0);
      over.visible = false;
    }),
    [true]
  );
  for (const one of [toggle, ...radios]) {
    one.enabled = false;
    one.enabled = false;
  }
  assert.deepEqual(
    does(() => [50, 120, 170].forEach(tap)),
    []
  );
  toggle.enabled = true;
  assert.deepEqual(
    does(() => tap(50)),
    [false]
  );
});

test('a button taps once, whoever has it do so', async t => {
  const { ui, layer, finger, frame } = await open(t),
    heard = [],
    place = { in: layer, width: 100, height: 100, skin: face('own', { tint: 0x336699, alpha: 0.5 }) },
    button = ui.button({ ...place, onTap: () => heard.push('tapped') }),
    held = ui.button({
      ...{ ...place, x: 100, holdSeconds: 0.05, onHold: () => heard.push('held'), onTap: () => heard.push('lifted') }
    }),
    does = act => {
      act();
      return heard.splice(0);
    };
  assert.deepEqual([button.parts.icon.tint, button.parts.icon.alpha], [0x336699, 0.5]);
  assert.deepEqual(
    does(() => button.tap()),
    ['tapped']
  );
  // Another skin finds it as it was.
  button.skin = face('up');
  button.skin = face('down');
  assert.deepEqual(
    does(() => {
      finger.down(50, 50);
      finger.up(50, 50);
    }),
    ['tapped']
  );
  // One that is held for long is not tapped as well, as without this skin.
  assert.deepEqual(
    does(() => {
      finger.down(150, 50);
      for (let i = 0; i < 6; i++) frame.step(1 / 60);
      finger.up(150, 50);
      finger.down(150, 50);
      finger.up(150, 50);
    }),
    ['held', 'lifted']
  );
  assert.equal(held.isDisposed, false);
});

// Break caught: a part that takes no touches was said to be everywhere, so that a guide let every finger through.
test('a place is on a part or beside it, whether that takes touches or not', async t => {
  const { ui, layer, finger } = await open(t),
    place = { in: layer, x: 100, y: 100, width: 80, height: 40 },
    on = part =>
      [
        [100, 100],
        [180, 140],
        [140, 120],
        [99, 120],
        [140, 141],
        [600, 400]
      ].map(([x, y]) => isOn(part, x, y)),
    parts = {
      box: ui.box(place),
      picture: ui.picture({ ...place, picture: 'own' }),
      drawn: picture(ui, { ...place, picture: 'own' }),
      button: ui.button({ ...place, skin: face() }),
      solid: ui.box({ ...place, solid: true })
    };
  for (const [name, part] of Object.entries(parts))
    assert.deepEqual(on(part), [true, true, true, false, false, false], name);
  // It goes by what is seen of it: turned, scaled, of another size, and not beyond what cuts it off.
  parts.box.place({ width: 40, scale: 2 });
  assert.deepEqual([isOn(parts.box, 179, 179), isOn(parts.box, 181, 179)], [true, false]);
  parts.box.place({ scale: 1, rotation: 90 });
  assert.deepEqual([isOn(parts.box, 61, 139), isOn(parts.box, 101, 139)], [true, false]);
  const list = ui.box({ in: layer, x: 300, width: 50, height: 50, clip: true }),
    row = ui.box({ in: list, y: 30, width: 50, height: 50 });
  assert.deepEqual([isOn(row, 310, 40), isOn(row, 310, 60)], [true, false]);
  const heard = [],
    guide = ui.box({ in: layer, x: 500, width: 200, height: 200 });
  onTouch(guide, { start: ({ x }) => heard.push(x) });
  letThrough(guide, ({ globalX, globalY }) => isOn(hint, globalX, globalY));
  const hint = ui.box({ in: layer, x: 520, y: 20, width: 30, height: 30 });
  for (const [i, x] of [530, 640].entries()) {
    finger.down(x, 30, i);
    finger.up(x, 30, i);
  }
  assert.deepEqual(heard, [140]);
});

test('a guide lets fingers through where its hole is', async t => {
  const { ui, layer, finger, frame } = await open(t),
    heard = [],
    asked = [],
    tap = (x, id) => {
      finger.down(x, 50, id);
      finger.up(x, 50, id);
      return heard.splice(0);
    };
  ui.button({ in: layer, width: 200, height: 100, skin: face(), onTap: () => heard.push('button') });
  const guide = ui.box({ in: layer, x: 10, width: 500, height: 500 });
  ui.button({ in: guide, x: 90, width: 20, height: 100, skin: face(), onTap: () => heard.push('skip') });
  onTouch(guide, { start: () => heard.push('guide'), end: () => heard.push('end') });
  assert.deepEqual(tap(80), ['guide', 'end']);
  const stop = letThrough(guide, ({ x, y, globalX, globalY }) => {
    asked.push([x, y, globalX, globalY]);
    return Math.hypot(x - 90, y - 50) < 40;
  });
  // The hole is counted from the guide, and what lies in that keeps its own touches.
  assert.deepEqual([tap(80), tap(20), tap(105)], [['button'], ['guide', 'end'], ['skip']]);
  assert.deepEqual(asked, [
    [70, 50, 80, 50],
    [10, 50, 20, 50],
    [95, 50, 105, 50]
  ]);
  // A finger in the hole does not open the guide for another beside it, nor for a mouse.
  finger.down(80, 50);
  assert.deepEqual([guide.touchEnabled, tap(20, 1)], [true, ['guide', 'end']]);
  finger.up(80, 50);
  assert.deepEqual(heard.splice(0), ['button']);
  stop();
  assert.deepEqual(tap(80), ['guide', 'end']);
  // It ends with the guide.
  letThrough(guide, () => true);
  assert.deepEqual([tap(20), hearers.size], [['button'], 1]);
  frame.discard(guide);
  frame.step(0.1);
  assert.deepEqual([tap(20), hearers.size], [['button'], 0]);
});

test('words take the colours of a button', async t => {
  const { ui, layer, finger, frame } = await open(t),
    button = ui.button({ in: layer, width: 100, height: 100, skin: face() }),
    words = Object.assign(ui.box({ in: button }), { color: 0x336699 });
  press(frame, button, { colors: { up: 0xffffff, down: 0x000000 }, target: words });
  assert.equal(words.color, 0xffffff);
  finger.down(50, 50);
  frame.step(0.05);
  assert.equal(words.color, 0x808080);
  frame.step(0.05);
  assert.equal(words.color, 0);
});

test('an area can give less past its ends, and leave a button its touch', async t => {
  const { ui, layer, finger, frame } = await open(t),
    heard = [],
    [area, other] = [{ give: 0.05, takes: false }, {}].map((look, i) =>
      scroll(ui, frame, { in: layer, x: i * 200, width: 200, height: 200, horizontal: false, ...look })
    );
  for (const [i, { content }] of [area, other].entries())
    ui.button({ in: content, width: 200, height: 600, skin: face(), onTap: () => heard.push(i) });
  frame.step(0.01);
  for (const [i, x] of [100, 300].entries()) finger.down(x, 50, i);
  for (const y of [60, 100, 160]) {
    for (const [i, x] of [100, 300].entries()) finger.move(x, y, i);
    frame.step(0.01);
  }
  // It goes with the finger until it is past its end.
  assert.deepEqual([area.scrollY, other.scrollY], [-10 - 100 * 0.05, -10 - 100 * 0.5]);
  for (const [i, x] of [100, 300].entries()) finger.up(x, 160, i);
  assert.deepEqual(heard, [0]);
});

test('a finger that an area has taken does not tap', async t => {
  const { ui, layer, finger, frame, pointer } = await open(t),
    heard = [],
    area = scroll(ui, frame, { in: layer, width: 200, height: 200, horizontal: false }),
    item = ui.box({ in: area.content, width: 200, height: 600, solid: true });
  item.on(pointer.events.tap, () => heard.push('tap'));
  frame.step(0.01);
  // Both are lifted near where they came down. The second one was further away meanwhile.
  for (const way of [5, 30]) {
    finger.down(50, 50);
    finger.move(50, 50 + way);
    finger.up(50, 52);
  }
  assert.deepEqual(heard, ['tap']);
});

test('a slider in an area loses a finger to it', async t => {
  const { ui, layer, finger, frame } = await open(t),
    area = scroll(ui, frame, { in: layer, width: 200, height: 200, horizontal: false }),
    slider = ui.slider({ in: area.content, y: 50, width: 200, height: 20, max: 1, seconds: 0 });
  ui.box({ in: area.content, width: 200, height: 600 });
  frame.step(0.01);
  finger.down(slider.parts.thumb.localToGlobal(5, 10).x, 60);
  finger.move(40, 62);
  const value = slider.value;
  finger.move(120, 40);
  frame.step(0.01);
  finger.move(160, 30);
  frame.step(0.01);
  finger.up(160, 30);
  assert.deepEqual([slider.value, area.scrollY], [value, 30]);
});

// What a game writes with them.
for (const [name, text] of sources) put(`game/src/kit/${name}`, text);
put(
  'game/src/levels.ts',
  `import type { SkinBox, SkinButton, SkinToggle, SkinUi } from '@egret/2d';
import type { Frame } from './kit/frame.ts';
import type { Timers } from './kit/timer.ts';
import { picture } from './kit/picture.ts';
import { pages, scroll, scrollBar, type Edge, type Pages, type Scroll } from './kit/scroll.ts';
import { face, isOn, letThrough, meetTouches, onTouch, press, type Press } from './kit/touch.ts';

/** A button that takes a tap only every two seconds. */
export function start(ui: SkinUi, frame: Frame, timers: Timers, root: SkinBox, look: Press, begin: () => void): SkinButton {
  const button = ui.button({
    ...{ in: root, width: 200, height: 80, skin: face('start', { slice: [20, 20, 20, 20], tint: 0xffeecc, alpha: 0.9 }) },
    onTap() {
      button.enabled = false;
      timers.of(button).once(() => (button.enabled = true), 2);
      begin();
    }
  });
  press(frame, button, look);
  return button;
}

/** Levels that go up from the bottom, of which only those near the window are there. */
export function levels(ui: SkinUi, frame: Frame, timers: Timers, root: SkinBox, heights: readonly number[]): Scroll {
  const list = scroll(ui, frame, {
      ...{ in: root, width: '100%', height: '100%', horizontal: false, brake: 0.75, bounceSeconds: 0.23, give: 0.05 },
      ...{ takes: false, onEdge: (edge: Edge) => void (last = edge) }
    }),
    all = ui.box({ in: list.content, width: '100%', height: heights.reduce((sum, one) => sum + one, 0) }),
    there = new Map<number, SkinBox>(),
    fill = (): void => {
      let bottom = 0;
      for (const [i, height] of heights.entries()) {
        const middle = all.area.height - bottom - height / 2 - list.scrollY - list.area.height / 2,
          isNear = Math.abs(middle) < list.area.height * 1.5 + height / 2;
        if (!isNear) there.get(i)?.dispose();
        if (!isNear) there.delete(i);
        else if (!there.has(i)) there.set(i, ui.box({ in: all, bottom, height, width: '100%' }));
        bottom += height;
      }
    },
    bar = ui.box({ in: list, right: 4, top: 10, bottom: 10, width: 8 });
  let last: Edge | undefined;
  scrollBar(list, ui.box({ in: bar, width: 8, height: 30 }), { vertical: true, hideSeconds: 1 });
  timers.of(list).every(fill, 0.2);
  list.onEnd = () => void (last === 'top' && (list.enabled = false));
  list.scrollY = list.maxY;
  list.scrollTo({ y: list.maxY * (1 - 0.3) }, 0.1);
  return list;
}

export function album(ui: SkinUi, frame: Frame, root: SkinBox, turned: (page: number) => void): Pages {
  const look = { in: root, width: 600, height: 400, threshold: 0.3, brake: 0.5, free: true },
    book = pages(ui, frame, { ...look, onTurn: turned }),
    stop = onTouch(root, {
      start: ({ x, y, fromX, event }) => turned(x + y + fromX + event.payload.globalX),
      move: ({ dx, dy }) => turned(dx + dy),
      cancel: () => stop()
    });
  book.turnTo(book.page + 1);
  book.seconds = 0.5;
  // @ts-expect-error Pages have one way alone, which \`vertical\` says.
  pages(ui, frame, { in: root, horizontal: true });
  // @ts-expect-error It is told by numbers how large it grows.
  press(frame, ui.button({ in: root, skin: face() }), { scale: '1.2' });
  return book;
}

/** A toggle with a mark, and a guide over all that shakes until the toggle is pressed. */
export function sound(ui: SkinUi, root: SkinBox, shake: () => void): SkinToggle {
  const toggle = ui.toggle({
      ...{ in: root, width: 80, height: 80, on: true },
      skin(ui, root) {
        const mark = picture(ui, { in: root, picture: 'mark' });
        meetTouches(root);
        return { show: (_state, isOn = false) => void (mark.visible = isOn) };
      }
    }),
    guide = ui.box({ in: root, width: '100%', height: '100%' });
  onTouch(guide, { start: shake });
  letThrough(guide, ({ globalX, globalY }) => isOn(toggle, globalX, globalY));
  return toggle;
}
`
);

test('a button that waits, and levels that are there while they are near', async t => {
  const { levels, start } = await load('game/src/levels.ts'),
    { Timers } = await load('timer.ts'),
    { ui, layer, finger } = await open(t),
    timers = new Timers(),
    frame = new Frame([timers]),
    root = ui.box({ in: layer, width: 400, height: 600 }),
    heard = [],
    pass = seconds => {
      for (let i = 0; i < seconds * 10; i++) frame.step(0.1);
    },
    tap = () => {
      finger.down(50, 50);
      finger.up(50, 50);
      pass(0.5);
    };
  const button = start(ui, frame, timers, root, { scale: 1.2 }, () => heard.push('begin'));
  tap();
  tap();
  assert.deepEqual(heard, ['begin']);
  pass(1.5);
  tap();
  assert.deepEqual(heard, ['begin', 'begin']);
  button.dispose();

  const list = levels(ui, frame, timers, root, Array(50).fill(300)),
    all = list.content.getChildAt(0);
  assert.deepEqual([list.maxY, list.scrollY], [14400, 14400]);
  pass(1);
  assert.ok(Math.abs(list.scrollY - 10080) < 0.5, `${list.scrollY}`);
  // Counted from the lowest: those of one and a half windows above and below its middle.
  const there = Array.from({ length: all.numChildren }, (_, i) => (all.area.height - all.getChildAt(i).y) / 300 - 1);
  assert.deepEqual(
    there.sort((a, b) => a - b),
    [12, 13, 14, 15, 16, 17, 18]
  );
});

test('a strict compiler has nothing to say about them, nor about what a game writes with them', () => {
  put(
    'game/egret2d.d.ts',
    [...SINGLE_FILE_ENTRIES, ...STUDIO_ENTRIES].map(entry => `export * from '${entry}';\n`).join('')
  );
  const compilerOptions = {
    ...{ target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler' },
    ...{ allowImportingTsExtensions: true, noEmit: true, strict: true, exactOptionalPropertyTypes: true },
    ...{ noUncheckedIndexedAccess: true, noUnusedLocals: true, noUnusedParameters: true, noImplicitOverride: true },
    ...{ erasableSyntaxOnly: true, verbatimModuleSyntax: true, skipLibCheck: true, types: [] },
    paths: {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      '@egret/2d': ['./egret2d.d.ts']
    }
  };
  put('game/tsconfig.json', JSON.stringify({ compilerOptions, files: ['src/levels.ts'] }));
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(project, 'game'), '--pretty', 'false'],
    { encoding: 'utf8' }
  );
  assert.equal(stdout + stderr, '');
});
