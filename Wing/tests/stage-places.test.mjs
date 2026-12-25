// SPDX-License-Identifier: Apache-2.0
// Where the objects of a game are in its page: what a playtest presses, and what the editor frames, picks and moves.
// The page has another shape than the design, and the objects lie in boxes within boxes. The engine is the one that
// Wing ships; the window, the canvas and the frames are the test's.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as sdk from '../vendor/egret2d/egret2d.mjs';
import { wingPlay, wingPlay3d } from '../public/runtime/wing-sdk.mjs';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { createWingServer } from '../server/index.mjs';

const host = () => ({ surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} });
/** Where the canvas begins in the page. */
const CORNER = { left: 30, top: 12 };

/** A game of a design of 720 by 1280, or as said, that fits its width, or its height, to a page of a size. */
async function play(t, { design = [720, 1280], page, fit = 'fixedWidth', layout = {}, is3D = false, setup }) {
  const [width, height] = design;
  const before = ['window', '__WING_STANDALONE_EGRET__', 'Egret'].map(name => [name, globalThis[name]]);
  const engine = await sdk.createEngine({ host: host() });
  const scope = engine.createScope();
  t.after(async () => {
    Object.assign(globalThis, Object.fromEntries(before));
    scope.dispose();
    await engine.dispose();
  });
  const watchers = new Set();
  const canvas = {};
  const screen = {};
  const layers = [0, 1].map(() => engine.stage.addChild(scope.use(new sdk.Sprite())));
  const [world, ui] = layers;
  const resize = (wide, high) => {
    const unit = fit === 'fixedWidth' ? wide / width : high / height;
    Object.assign(canvas, { width: wide, height: high });
    Object.assign(screen, { width: wide / unit, height: high / unit });
    Object.assign(screen, { x: (width - screen.width) / 2, y: (height - screen.height) / 2 });
    for (const layer of layers) Object.assign(layer, { x: -screen.x, y: -screen.y });
    for (const told of [...watchers]) told();
  };
  resize(...page);
  canvas.getBoundingClientRect = () => ({
    ...CORNER,
    right: CORNER.left + canvas.width,
    bottom: CORNER.top + canvas.height,
    width: canvas.width,
    height: canvas.height
  });
  let options;
  const game = {
    ...{ engine, scope, canvas, screen, world, ui, safe: screen, fontFamily: 'Test', time: 0 },
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play() {} },
    sprite(draw, layer = world) {
      const sprite = layer.addChild(new sdk.Sprite());
      draw?.(sprite.graphics);
      return sprite;
    },
    text: (words, { layer }) => layer.addChild(new sdk.Sprite()),
    remove: sprite => sprite.dispose(),
    browser: {
      stage: engine.stage,
      frame: { width, height },
      unitsPerCssPixel: 1,
      pointer: sdk.createPointerInput?.({ engine, scope, width, height }),
      onScreenChange(callback) {
        watchers.add(callback);
        return () => watchers.delete(callback);
      },
      async createAtlasLabel() {
        const display = new sdk.Sprite();
        return { display, ready: Promise.resolve(), set() {}, dispose: () => display.dispose() };
      }
    }
  };
  const start = async given => {
    options = given;
    await given.setup(game);
    return game;
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener() {},
    parent: { postMessage() {} },
    __WING_INLINE_BOOT__: { tuning: {}, slots: {}, tables: {}, layout },
    ...(is3D && { __WING_STANDALONE_EGRET__: true, Egret: { play3d: start } })
  };
  globalThis.__WING_STANDALONE_EGRET__ = true;
  globalThis.Egret = { play: start };
  let wing;
  await (is3D ? wingPlay3d : wingPlay)({
    ...{ width, height, fit },
    setup: (game, given) => setup(game, (wing = given))
  });
  const controller = globalThis.window.__wingController;
  return {
    ...{ controller, game, wing, resize },
    /** The end of a frame: what comes later was not there when the screen was first seen. */
    frame: () => options.afterFrame?.({}),
    box: id => controller.getEntityScreenBoxes().find(box => box.id === id),
    overrides: () => controller.getLayout().overrides
  };
}

/** A box in a layer or in another box, at a place and drawn larger or smaller. */
const box = (parent, x, y, scale = 1) =>
  Object.assign(parent.addChild(new sdk.Sprite()), { x, y, scaleX: scale, scaleY: scale });
/** A card of a size about its own middle, tagged as the editor's. */
function card(wing, parent, id, { x = 0, y = 0, scale = 1, size: [width, height] = [200, 80], ...meta }) {
  const sprite = box(parent, x, y, scale);
  sprite.graphics
    .beginFill(0xffffff)
    .drawRect(-width / 2, -height / 2, width, height)
    .endFill();
  sprite.label = { text: meta.words };
  return wing.tag(sprite, { id, role: 'ui', kind: 'button', ...meta });
}
const near = (actual, expected, message) =>
  expected.forEach((value, i) =>
    assert.ok(Math.abs(actual[i] - value) < 0.01, `${message ?? ''} ${JSON.stringify(actual)}, not ${expected}`)
  );
const frameOf = ({ left, top, width, height }) => [left, top, width, height];

// Break caught: the page taken for the design drawn larger or smaller. In a page of 360 by 780, a button 500 pixels
// down was pressed at 609.
test('a playtest presses a button where the page shows it, whichever side of the design the game fits', async t => {
  const tall = await play(t, {
    page: [360, 780],
    setup: ({ ui }, wing) => {
      card(wing, ui, 'start', { x: 360, y: 860, words: 'Start' });
      card(wing, box(box(ui, 0, 1000), 100, 200, 0.5), 'deep', { x: 400, y: -80, words: 42 });
      card(wing, ui, 'below', { x: 360, y: 1500, words: 'Below the page' });
    }
  });
  const at = ({ words, x, y }) => [words, x - CORNER.left, y - CORNER.top];
  assert.deepEqual(tall.controller.getButtonTargets().map(at), [
    ['Start', 180, 500],
    ['42', 150, 650]
  ]);
  tall.resize(720, 1280);
  assert.deepEqual(tall.controller.getButtonTargets().map(at)[0], ['Start', 360, 860]);
});

// Break caught: a frame of another size than the object, which a scale of its own had made larger twice, or beside it.
test('the editor frames what an object covers, through every box it lies in', async t => {
  const wide = await play(t, {
    ...{ design: [1280, 720], page: [900, 600], fit: 'fixedHeight' },
    setup: ({ ui }, wing) => {
      card(wing, ui, 'middle', { x: 640, y: 360 });
      card(wing, ui, 'large', { x: 640, y: 360, scale: 2 });
      card(wing, box(ui, 100, 60, 0.5), 'deep', { x: 200, y: 120 });
    }
  });
  const unit = 600 / 720;
  // The page shows the design from 100 units in.
  near(frameOf(wide.box('middle')), [(540 - 100) * unit, 320 * unit, 200 * unit, 80 * unit], 'middle');
  near(frameOf(wide.box('large')), [(440 - 100) * unit, 280 * unit, 400 * unit, 160 * unit], 'large');
  near(frameOf(wide.box('deep')), [(150 - 100) * unit, 100 * unit, 100 * unit, 40 * unit], 'deep');
  const { cx, cy } = wide.box('deep');
  near([cx, cy], [(200 - 100) * unit, 120 * unit], 'its middle');
});

// Break caught: a place in a box taken for a place on the stage. What stood at (0, 290) of its box and was dragged by
// (80, -120) went to (-280, -468).
test('what is dragged goes as far as the hand, in a box, in a scaled box and in a page of any shape', async t => {
  const tall = await play(t, {
    page: [390, 844],
    setup: ({ ui, world }, wing) => {
      card(wing, box(ui, 280, 178), 'boxed', { x: 0, y: 290 });
      card(wing, box(ui, 300, 500, 0.5), 'scaled', { x: 40, y: 60 });
      world.x -= 1000;
      card(wing, world, 'world', { x: 1300, y: 400 });
      const area = box(ui, 0, 0);
      area.content = card(wing, area, 'scrolled', { x: 100, y: 100 });
    }
  });
  const drag = (id, x, y, snap = false) => {
    const { stageX, stageY } = tall.box(id);
    tall.controller.moveEntity(id, stageX + x, stageY + y, snap);
    return tall.overrides()[id];
  };
  const { room, ...boxed } = drag('boxed', 80, -120);
  assert.equal(room, undefined, 'only a part of a skin has a room');
  assert.deepEqual(boxed, { x: 80, y: 170 });
  near(Object.values(drag('scaled', 30, 45)), [100, 150]);
  near(Object.values(drag('world', -50, 10)), [1250, 410]);
  // The grid is of the game's units, not of the page's, which begins 139 units above the design here.
  near(Object.values(drag('boxed', 5, 5, true)), [84, 174]);
  // Its middle stays on the canvas.
  near(Object.values(drag('boxed', 5000, 0, true)), [720 - 12 - 280, 174]);
  // What a scrolling area scrolls stands where the area has come to.
  assert.equal(drag('scrolled', 10, 10), undefined);
});

/** A panel over the whole stage, as a game opens it over a screen: a shade that takes the touches, and a window. */
function openPanel({ ui, screen }, wing) {
  const shade = box(ui, screen.x, screen.y);
  shade.touchEnabled = true;
  shade.hitArea = { x: 0, y: 0, width: screen.width, height: screen.height };
  // A part of a skin has a size of its own, its area, and begins at its corner.
  const part = (id, parent, x, y, width, height) =>
    wing.tag(Object.assign(box(parent, x, y), { area: { width, height } }), { id, role: 'ui', kind: 'sprite' });
  part('Settings-window', shade, 100, 300, 520, 600);
  part('Settings-title', part('Settings-head', shade, 260, 320, 200, 60), 0, 0, 200, 60);
  return shade;
}

// Break caught: a click on an open panel that took a smaller button of the screen under it, and an edit of a panel that
// held on one of the screens that open it.
test('a click means what lies on top, and an edit of a panel holds wherever the panel is opened', async t => {
  const screens = (game, wing, first) => {
    for (const id of ['home', 'battle'])
      wing.scenes.register(id, { setup: ({ ui }) => card(wing, ui, 'go', { x: 360, y: 640, size: [100, 40] }) });
    return wing.scenes.start(first, game);
  };
  const one = await play(t, { page: [360, 780], setup: (game, wing) => screens(game, wing, 'home') });
  one.frame();
  const pick = (x = 180, y = 390) => one.controller.pickEntity(CORNER.left + x, CORNER.top + y)?.id;
  assert.equal(pick(), 'go');
  const shade = openPanel(one.game, one.wing);
  assert.equal(pick(), 'Settings-window');
  // The title fills the box that it lies in.
  assert.equal(pick(180, 175), 'Settings-title');
  const { stageX, stageY } = one.box('Settings-title');
  one.controller.moveEntity('Settings-title', stageX + 40, stageY + 8, false);
  shade.dispose();
  assert.equal(pick(), 'go');
  one.controller.moveEntity('go', one.box('go').stageX, one.box('go').stageY + 100);
  assert.deepEqual(one.overrides(), { 'Settings-title': { x: 40, y: 8 }, 'home:go': { x: 360, y: 740 } });

  const other = await play(t, {
    ...{ page: [360, 780], layout: one.controller.getLayout() },
    setup: (game, wing) => screens(game, wing, 'battle')
  });
  other.frame();
  openPanel(other.game, other.wing);
  assert.deepEqual([other.box('Settings-title').props.x, other.box('Settings-title').props.y], [40, 8]);
  assert.equal(other.box('go').props.y, 640, 'the button of another screen stays');
  // An edit that a screen already has of its own goes on being that one.
  const own = await play(t, {
    ...{ page: [360, 780], layout: { overrides: { 'home:Settings-title': { x: 20, y: 10 } } } },
    setup: (game, wing) => screens(game, wing, 'home')
  });
  own.frame();
  openPanel(own.game, own.wing);
  own.controller.moveEntity('Settings-title', own.box('Settings-title').stageX + 20, own.box('Settings-title').stageY);
  assert.deepEqual(Object.keys(own.overrides()), ['home:Settings-title']);
});

// Break caught: the place of a text on the canvas in what tells it from another, so that an edit made in one shape of
// page was lost in every other.
test('an edit of a text without a name holds in a page of another shape', async t => {
  const layout = {
    overrides: { wing_ui_1: { signature: JSON.stringify(['text', 'Lives', 40, 60, 140, 260]), x: 90, text: 'Hearts' } }
  };
  for (const page of [
    [720, 1280],
    [390, 844],
    [600, 800]
  ]) {
    let lives;
    await play(t, {
      ...{ page, layout },
      setup({ ui }, wing) {
        lives = Object.assign(box(box(ui, 100, 200), 40, 60), { text: 'Lives', size: 24, color: 0 });
        wing.tag(lives, { role: 'ui', kind: 'text' });
      }
    });
    assert.deepEqual([lives.x, lives.text], [90, 'Hearts'], page.join('×'));
  }
});

// Break caught: a prop put down as if the camera had not moved, and one at the left or the top edge put in the middle.
test('a prop is put where the page was clicked, in the world that the camera has moved', async t => {
  const { controller, game } = await play(t, { page: [390, 844], setup: ({ world }) => void (world.x -= 800) });
  const { prop } = controller.addLevelProp('coin', 360, 139 + 640);
  assert.deepEqual([prop.x, prop.y], [1160, 640]);
  const edge = await play(t, {
    ...{ page: [720, 1280], layout: { props: [{ id: 'edge', kind: 'coin', x: 0, y: 0 }] } },
    setup() {}
  });
  assert.deepEqual([edge.box('edge').props.x, edge.box('edge').props.y], [0, 0]);
  assert.equal(game.world.numChildren, 1);
});

// Break caught: a widget docked to an edge of the design, which the page may not show, one put below the design that went
// back into it when the game was opened again, and a click on a widget that meant something small under it.
test('a widget docks to an edge of the page, and one put beside the design stays there', async t => {
  const button = { kind: 'scale9-btn', width: 140, height: 44, text: 'Bag' };
  const places = game => ['docked', 'free'].map(id => [game.box(id).props.x, game.box(id).props.y]);
  const tall = await play(t, {
    page: [390, 844],
    setup({ ui }, wing) {
      card(wing, ui, 'under', { x: 630, y: 1379, size: [40, 20] });
      card(wing, ui, 'beside', { x: 550, y: 1379, size: [16, 16] });
    },
    layout: {
      uiWidgets: [
        { ...button, id: 'docked', anchor: 'bottom-right-safe' },
        { ...button, id: 'free', anchor: 'free', x: 360, y: 900 }
      ]
    }
  });
  const { stageX, stageY } = tall.box('free');
  tall.controller.moveEntity('free', stageX, stageY + 480, false);
  // The page shows the design from 139 units above it to 139 below.
  const there = [
    [720 - 20 - 70, 1419 - 18 - 22],
    [360, 1380]
  ];
  assert.deepEqual(places(tall), there);
  const pick = id => tall.controller.pickEntity(CORNER.left + tall.box(id).cx, CORNER.top + tall.box(id).cy)?.id;
  assert.deepEqual(['under', 'beside'].map(pick), ['docked', 'beside']);
  assert.deepEqual(places(await play(t, { page: [390, 844], layout: tall.controller.getLayout(), setup() {} })), there);
  tall.resize(720, 1280);
  assert.deepEqual(places(tall), [
    [630, 1280 - 18 - 22],
    [360, 1280 - 22 - 6]
  ]);
  tall.resize(390, 844);
  assert.deepEqual(places(tall), there);
  const narrow = await play(t, {
    ...{ design: [1280, 720], page: [900, 600], fit: 'fixedHeight', setup() {} },
    layout: { uiWidgets: [{ ...button, id: 'docked', anchor: 'bottom-left-safe' }] }
  });
  // The page shows the design from 100 units in.
  assert.deepEqual([narrow.box('docked').props.x, narrow.box('docked').props.y], [100 + 20 + 70, 720 - 18 - 22]);
});

// Break caught: a phone turned in a 3D game, whose widgets stayed where they had been on the screen before.
test('a docked widget of a 3D game follows the edge of the page as the page changes its shape', async t => {
  const game = await play(t, {
    ...{ design: [960, 540], page: [960, 540], fit: 'fixedHeight', is3D: true, setup() {} },
    layout: {
      uiWidgets: [
        { kind: 'scale9-btn', width: 140, height: 44, text: 'Bag', id: 'docked', anchor: 'bottom-right-safe' }
      ]
    }
  });
  const place = () => [game.box('docked').props.x, game.box('docked').props.y];
  assert.deepEqual(place(), [960 - 20 - 70, 540 - 18 - 22]);
  game.resize(1200, 540);
  assert.deepEqual(place(), [1080 - 20 - 70, 540 - 18 - 22], 'the page shows 120 units more at each side');
});

const noSkins = !sdk.createSkinUi && 'The engine that Wing ships has no interfaces that wear skins yet';

// Break caught: a part put into a row again whenever its row changed, and one held to the bottom of the screen that left
// it in a page of another shape.
test('a part of a skin stays where it was put, by the side that its skin holds it to', { skip: noSkins }, async t => {
  const parts = {};
  const open = (page, layout) =>
    play(t, {
      ...{ page, layout },
      setup(game, wing) {
        const ui = sdk.createSkinUi(game, {
          ...{ locale: 'en', onError: assert.ifError },
          measureText: text => ({ width: text.length * 20 })
        });
        const root = ui.screen();
        const row = ui.box({ in: root, left: 20, top: 100, layout: 'row', gap: 10 });
        const shape = (name, place) => (parts[name] = ui.shape({ width: 100, height: 40, ...place }));
        for (const name of ['one', 'two', 'three']) shape(name, { in: row });
        shape('start', { in: root, centerX: 0, bottom: 170, width: 320, height: 104 });
        parts.title = ui.label({ in: root, centerX: 0, top: 30, size: 40, text: 'Menu' });
        for (const [id, part] of Object.entries(parts)) wing.tag(part, { id, role: 'ui', kind: 'sprite' });
      }
    });
  const places = (...names) => names.map(name => [parts[name].x, parts[name].y]);
  const one = await open([720, 1280]);
  const drag = (name, x, y) => {
    const { stageX, stageY } = one.box(name);
    one.controller.moveEntity(name, stageX + x, stageY + y, false);
  };
  drag('two', 25, 60);
  drag('start', -50, -80);
  drag('title', 30, 0);
  const placed = () => places('one', 'two', 'three');
  assert.deepEqual(placed(), [
    [0, 0],
    [135, 60],
    [220, 0]
  ]);
  parts.one.set({ width: 160 });
  assert.deepEqual(placed(), [
    [0, 0],
    [135, 60],
    [280, 0]
  ]);
  // The skin has the start button in the middle, 170 units above the bottom: how far it is from both now.
  const start = () => {
    const { x, y, parent } = parts.start;
    return [x - parent.area.width / 2, parent.area.height - y];
  };
  assert.deepEqual(start(), [-210, 354]);
  one.resize(600, 800);
  assert.deepEqual(start(), [-210, 354]);
  // Other words grow to both sides, as the skin has them in the middle.
  assert.equal(parts.title.x + parts.title.area.width / 2, 390);
  parts.title.text = 'The menu';
  assert.equal(parts.title.x + parts.title.area.width / 2, 390);
  one.controller.scaleEntity('title', 1.5);
  assert.equal(parts.title.x + (parts.title.area.width * 1.5) / 2, 390);

  const saved = one.controller.getLayout();
  await open([360, 800], saved);
  assert.deepEqual(places('two'), [[135, 60]]);
  assert.equal(parts.title.x + (parts.title.area.width * 1.5) / 2, 390);
  assert.deepEqual(start(), [-210, 354]);
  // The game moves a part of its own, which is its own again.
  parts.start.x = 40;
  parts.start.place({ bottom: 20 });
  assert.deepEqual(places('start'), [[40, 1600 - 20 - 104]]);
});

const GAME = `import { wingPlay } from '/runtime/wing-sdk.mjs';
await wingPlay({
  width: 720,
  height: 1280,
  fit: 'fixedWidth',
  background: 0x101830,
  setup(game, wing) {
    const panel = Object.assign(game.sprite(undefined, game.ui), { x: 100, y: 300, scaleX: 0.5, scaleY: 0.5 });
    const start = game.sprite(g => g.beginFill(0xff8800).drawRect(-160, -50, 320, 100).endFill(), panel);
    wing.tag(Object.assign(start, { x: 400, y: 600 }), { id: 'start', role: 'ui', kind: 'button' });
  }
});
`;
const noBrowser = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';

// Break caught: the frame of the stage page beside the object it is for, and the object left behind by the mouse.
test('the stage page frames an object where it is, and the mouse takes it along', { skip: noBrowser }, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-places-'));
  const dir = path.join(home, 'games', 'places');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'places', title: 'Places', mode: '2d', aspect: '9:16', width: 720, height: 1280 })
  );
  fs.writeFileSync(path.join(dir, 'game.mjs'), GAME);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  const app = await createWingServer({ gamesRoot: path.dirname(dir), homeDir: home, port: 0 });
  t.after(async () => {
    await app.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { previewOrigin } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${previewOrigin}/stage.html?project=places`);
  await page.waitForFunction(() => window.__wingController?.getEntityScreenBoxes().length);
  const edit = async on => {
    const message = { target: 'egret-wing-stage', type: 'set-paused', paused: on, inspect: on };
    await page.evaluate(message => window.postMessage(message, '*'), message);
    await page.locator(on ? '#inspect-layer.active' : '#inspect-layer:not(.active)').waitFor({ state: 'attached' });
  };
  /** Where the page shows the button, from its colour alone. The page is dark at first, and dimmed while it is edited. */
  const seen = async (tries = 50) => {
    const { rgba, width, height } = decodePngToRgba(await page.screenshot());
    const [xs, ys] = [[], []];
    for (let at = 0; at < width * height; at++) {
      const [red, green, blue] = rgba.subarray(at * 4, at * 4 + 3);
      if (red < 240 || Math.abs(green - 0x88) > 12 || blue > 20) continue;
      xs.push(at % width);
      ys.push(Math.floor(at / width));
    }
    if (!xs.length && tries) return page.waitForTimeout(100).then(() => seen(tries - 1));
    const edge = (pick, list) => list.reduce((a, b) => pick(a, b), list[0]);
    const [left, top] = [edge(Math.min, xs), edge(Math.min, ys)];
    return [left, top, edge(Math.max, xs) + 1 - left, edge(Math.max, ys) + 1 - top];
  };
  const close = (actual, expected, what) =>
    assert.ok(
      expected.every((value, i) => Math.abs(actual[i] - value) <= 1),
      `${what}: ${actual}, not ${expected}`
    );
  // The cover of the start fades out over the button, and a picture taken through it shows a part of the button alone.
  await page.locator('#egret-boot-splash').waitFor({ state: 'detached' });
  const before = await seen();
  // 300 and 600 units in, less half of 160 by 50, where a unit is 390 / 720 and 139 of them lie above the design.
  close(before, [119, 387, 87, 27], 'the button');
  const [x, y] = [before[0] + before[2] / 2, before[1] + before[3] / 2];
  await edit(true);
  await page.mouse.move(x, y);
  const frame = await page.locator('.reticle').first().boundingBox();
  close([frame.x, frame.y, frame.width, frame.height], before, 'the frame');
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(x + 70, y - 120, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await edit(false);
  close(await seen(), [before[0] + 70, before[1] - 120, before[2], before[3]], 'the button after the drag');
  // Kept in the units of its box, which is drawn half as large.
  const { start } = await page.evaluate(() => window.__wingController.getLayout().overrides);
  const unit = 390 / 720 / 2;
  close([start.x * unit, start.y * unit], [400 * unit + 70, 600 * unit - 120], 'what is kept');
});
