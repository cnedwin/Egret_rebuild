// SPDX-License-Identifier: Apache-2.0
// A 2D game that asks for the whole window of a WeChat or Douyin mini-game (`wholeWindow`): the stage and the safe part
// its `fit` gives it there, where its picture and the touches go, how it follows the window, and that a game which does
// not ask is shown as it always was. Real packages with the real engine, in Wing's stand-in of a mini-game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const options = { vendorDir: path.join(wing, 'vendor'), sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs') };

/** The window of a phone as its platform tells it, with what covers its edges and the place of the platform's button. */
function phone(width, height, pixelRatio, [top, right, bottom, left], button) {
  const safeArea = { top, left, right: width - right, bottom: height - bottom };
  return { window: { windowWidth: width, windowHeight: height, pixelRatio, safeArea }, button };
}
const upright = phone(390, 844, 3, [47, 0, 34, 0], { top: 51, bottom: 83, left: 293, right: 380 });
const across = phone(844, 390, 3, [0, 47, 21, 47], { top: 6, bottom: 38, left: 700, right: 787 });

/** Runs in the package before anything of Wing does: the phone, and the calls its platform makes into a game. */
function setUp(api, first) {
  api.touch = {};
  for (const [kind, on] of [
    ['start', 'onTouchStart'],
    ['move', 'onTouchMove'],
    ['end', 'onTouchEnd']
  ]) {
    const listen = api[on];
    api[on] = heard => {
      api.touch[kind] = heard;
      listen(heard);
    };
  }
  api.onWindowResize = heard => {
    api.resize = heard;
  };
  api.onDeviceOrientationChange = heard => {
    api.turn = heard;
  };
  api.hold = ({ window, button }) => {
    api.getWindowInfo = api.getSystemInfoSync = () => window;
    api.getMenuButtonBoundingClientRect = api.getMenuButtonLayout = () => button;
  };
  api.hold(first);
}

// What the game of a test measures itself with. The sandbox stops a few frames after a game started, so the game keeps
// its controller to itself until it is done. Its report then carries the measures among the game's warnings.
const measuring = `
import { wingPlay } from '@egret/wing/runtime';
export const page = globalThis as any;
export const host = page.wx ?? page.tt;
const told: string[] = [];
let controller: any;
let drawn: any[] = [];
/** Notes what is drawn on the only canvas a player sees. */
export function watch() {
  const ink = page.document.querySelector('canvas').getContext('2d');
  const draw = ink.drawImage;
  ink.drawImage = (...args: any[]) => {
    drawn = [...args, ink.imageSmoothingEnabled];
    return draw.apply(ink, args);
  };
}
export async function play(options: any, start: (options: any) => Promise<any> = wingPlay): Promise<any> {
  const game = await start({
    pauseButton: false,
    ...options,
    async setup(game: any, wing: any) {
      game.sprite((g: any) => g.beginFill(0xff0000).drawRect(0, 0, 100, 100).endFill());
      await options.setup?.(game, wing);
    }
  });
  controller = page.window.__wingController;
  page.window.__wingController = undefined;
  return game;
}
export const frames = (count: number) =>
  new Promise<void>(done => {
    const step = () => (count-- > 0 ? requestAnimationFrame(step) : done());
    step();
  });
export function tell(value: unknown) {
  const short = (_key: string, held: unknown) => (typeof held === 'number' ? Math.round(held * 1000) / 1000 : held);
  told.push(JSON.stringify(value, short));
}
/** Tells the game's stage and safe part, its place in the window, how it was drawn and where touches at its corners land. */
export async function look(name: string, game: any) {
  await frames(2);
  const { x, y, width, height, left, right, top, bottom } = game.canvas.getBoundingClientRect();
  const touch = (kind: string, clientX: number, clientY: number) => {
    const at = { clientX, clientY, identifier: 0 };
    host.touch[kind]({ touches: kind === 'end' ? [] : [at], changedTouches: [at] });
    return [game.pointer.x, game.pointer.y];
  };
  const corners = [
    touch('start', left, top),
    touch('move', right, top),
    touch('move', left, bottom),
    touch('move', right, bottom)
  ];
  touch('end', right, bottom);
  const { screen, safe } = game;
  tell({
    name,
    stage: [screen.x, screen.y, screen.width, screen.height],
    safe: [safe.x, safe.y, safe.width, safe.height],
    pixels: [game.canvas.width, game.canvas.height],
    box: [x, y, width, height],
    own: drawn[0] === game.canvas,
    drawn: drawn.slice(1),
    corners,
    warnings: controller.runtime.warnings
  });
}
export function done() {
  page.window.__wingController = controller;
  controller.runtime.warnings.push(...told);
}
`;

function pack(t, { platform = 'wechat', aspect = '9:16', held = upright, mode = '2d', main, layout }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-whole-window-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'src'));
  const project = { id: 'test-window', title: 'Window', mode, aspect };
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify(project));
  if (layout) fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(layout));
  fs.writeFileSync(path.join(dir, 'src', 'measuring.ts'), measuring);
  const names = ['done', 'frames', 'host', 'look', 'page', 'play', 'tell', 'watch'];
  const used = names.filter(name => new RegExp('\\b' + name + '\\b').test(main));
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), `import { ${used.join(', ')} } from './measuring.ts';\n${main}`);
  const files = unzipSync(exportWechatMiniGameZip({ ...options, projectDir: dir, platform }));
  const api = platform === 'douyin' ? 'tt' : 'wx';
  const start = `(${setUp.toString()})(${api}, ${JSON.stringify(held)});\n`;
  files['game.js'] = strToU8(start + strFromU8(files['game.js']));
  return files;
}

/** Packs a game, runs it on a phone and returns what it told. */
async function run(t, game) {
  const report = await verify(zipSync(pack(t, game), { level: 0 }), game.platform);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.ok(report.drawnFrames >= 3);
  assert.deepEqual(
    report.warnings.filter(text => !text.startsWith('{')),
    []
  );
  return report.warnings.map(text => JSON.parse(text));
}

function near(actual, expected, within, what) {
  assert.equal(actual.length, expected.length, what);
  actual.forEach((value, i) =>
    assert.ok(Math.abs(value - expected[i]) <= within, `${what}: ${JSON.stringify(actual)}, not ${expected}`)
  );
}

/** Holds one look at a game to its window. `free` is how far in from the top, right, bottom and left the safe part is. */
function fills({ name, stage, safe, pixels, box, own, drawn, corners, warnings }, { window, free, sharp = true }) {
  const { windowWidth, windowHeight, pixelRatio } = window;
  const [x, y, width, height] = box;
  const [left, top] = stage;
  assert.deepEqual(warnings, [], name);
  // The picture is the game's own canvas, at the place touches are read from, in whole pixels of the screen.
  assert.equal(own, true, name);
  near(
    drawn.slice(0, 4),
    [x, y, width, height].map(value => value * pixelRatio),
    0.01,
    name + ': drawn'
  );
  assert.ok(drawn.slice(0, 4).every(Number.isInteger), name + ': ' + drawn);
  // As many pixels as it covers, so that none is made up.
  if (sharp) assert.deepEqual(pixels, drawn.slice(2, 4), name + ': pixels');
  // Touches at its corners are at the corners of the stage.
  const [right, bottom] = [left + stage[2], top + stage[3]];
  const reached = corners.flat();
  near(reached, [left, top, right, top, left, bottom, right, bottom], 0.01, name + ': corners');
  // The safe part, in the window: as far from its edges as asked, or at the edge of a stage that ends before that.
  const [across, down] = [width / stage[2], height / stage[3]];
  const edges = [
    y + (safe[1] - top) * down,
    windowWidth - x - (safe[0] + safe[2] - left) * across,
    windowHeight - y - (safe[1] + safe[3] - top) * down,
    x + (safe[0] - left) * across
  ];
  const bars = [y, windowWidth - x - width, windowHeight - y - height, x];
  near(
    edges,
    free.map((least, i) => Math.max(least, bars[i])),
    0.6,
    name + ': free edges'
  );
}

const everyFit = (width, height) => `
watch();
for (const fit of ['contain', 'expand', 'fixedWidth', 'fixedHeight', 'fixedNarrow', 'fixedWide']) {
  const game = await play({ width: ${width}, height: ${height}, fit, wholeWindow: true });
  await look(fit, game);
  if (fit !== 'fixedWide') await game.dispose();
}
done();
`;

test('every fit takes the whole of a long upright phone, and the safe part begins below the button', async t => {
  for (const platform of ['wechat', 'douyin']) {
    const looks = await run(t, { platform, main: everyFit(720, 1280) });
    // The same stage as in a page of 390 by 844: 720 * 844 / 390 is 1558.2, and 1280 * 390 / 844 is 591.5.
    assert.deepEqual(
      looks.map(({ name, stage }) => [name, ...stage.slice(2)]),
      [
        ['contain', 720, 1280],
        ['expand', 720, 1558],
        ['fixedWidth', 720, 1558],
        ['fixedHeight', 591, 1280],
        ['fixedNarrow', 720, 1558],
        ['fixedWide', 591, 1280]
      ]
    );
    for (const look of looks) {
      fills(look, { ...upright, free: [83, 0, 34, 0] });
      const whole = look.name === 'contain' ? [0, 226, 1170, 2080] : [0, 0, 1170, 2532];
      assert.deepEqual(look.drawn, [...whole, true], look.name);
    }
  }
});

test('a phone held across keeps clear below the button, or beside it where that leaves more', async t => {
  const stages = [
    ['contain', 1280, 720],
    ['expand', 1558, 720],
    ['fixedWidth', 1280, 591],
    ['fixedHeight', 1558, 720],
    ['fixedNarrow', 1558, 720],
    ['fixedWide', 1280, 591]
  ];
  const below = await run(t, { aspect: '16:9', held: across, main: everyFit(1280, 720) });
  assert.deepEqual(
    below.map(({ name, stage }) => [name, ...stage.slice(2)]),
    stages
  );
  for (const look of below) {
    fills(look, { ...across, free: [38, 47, 21, 47] });
    const whole = look.name === 'contain' ? [226, 0, 2080, 1170] : [0, 0, 2532, 1170];
    assert.deepEqual(look.drawn, [...whole, true], look.name);
  }
  // Douyin's own simulator has its button 101 down, and tells the safe area of the phone held upright.
  const window = { windowWidth: 852, windowHeight: 393, pixelRatio: 3 };
  const held = {
    window: { ...window, safeArea: { left: 16, top: 59, right: 377, bottom: 818 } },
    button: { left: 765, bottom: 101 }
  };
  const beside = await run(t, { platform: 'douyin', aspect: '16:9', held, main: everyFit(1280, 720) });
  assert.equal(beside.length, 6);
  for (const look of beside) fills(look, { window, free: [16, 87, 16, 87] });
});

test('the stage, the safe part, the picture and the touches follow a window that changes', async t => {
  const wide = phone(1000, 700, 2, [0, 0, 0, 0], { top: 6, bottom: 38, left: 900, right: 990 });
  const looks = await run(t, {
    main: `
      watch();
      const game = await play({ width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true });
      const [small, wide, upright] = ${JSON.stringify([phone(360, 640, 3, [20, 0, 0, 0], { top: 24, bottom: 56, left: 263, right: 350 }), wide, upright])};
      let sizes = 0;
      page.window.addEventListener('resize', () => sizes++);
      const change = (held: any) => {
        host.hold(held);
        host.resize({ windowWidth: held.window.windowWidth, windowHeight: held.window.windowHeight });
      };
      change(small);
      await look('small', game);
      change(wide);
      await look('wide', game);
      change(upright);
      // Told twice, it does nothing the second time.
      change(upright);
      await look('back', game);
      tell({ name: 'told', sizes, window: [page.window.innerWidth, page.window.innerHeight, page.window.devicePixelRatio] });
      done();
    `
  });
  const [small, large, back, told] = looks;
  assert.deepEqual(small.stage, [0, 0, 720, 1280]);
  // The middle of the design: 720 * 700 / 1000 units of its 1280.
  assert.deepEqual(large.stage, [0, 388, 720, 504]);
  assert.deepEqual(back.stage, [0, -139, 720, 1558]);
  // The engine keeps the density a game started with, so a window of another size shows the same pixels larger or smaller.
  const small360 = phone(360, 640, 3, [20, 0, 0, 0], {});
  fills(small, { ...small360, free: [56, 0, 0, 0], sharp: false });
  fills(large, { ...wide, free: [38, 0, 0, 0], sharp: false });
  fills(back, { ...upright, free: [83, 0, 34, 0] });
  assert.deepEqual(told, { name: 'told', sizes: 3, window: [390, 844, 3] });
});

test('a game made for a phone held across is as sharp when it starts before the phone has turned', async t => {
  const looks = await run(t, {
    aspect: '16:9',
    main: `
      watch();
      const game = await play({ width: 1280, height: 720, fit: 'fixedHeight', wholeWindow: true });
      await look('upright', game);
      const { window, button } = ${JSON.stringify(across)};
      // The event has the new size while the platform still answers with the window before it.
      host.resize({ windowWidth: window.windowWidth, windowHeight: window.windowHeight });
      await look('turning', game);
      host.hold({ window, button });
      await new Promise(done => setTimeout(done, 350));
      await look('across', game);
      done();
    `
  });
  const [before, turning, turned] = looks;
  assert.deepEqual(before.stage.slice(2), [332, 720]);
  fills(before, { ...upright, free: [83, 0, 34, 0], sharp: false });
  assert.deepEqual(turning.stage.slice(2), [1558, 720]);
  fills(turning, { ...across, free: [83, 0, 34, 0] });
  fills(turned, { ...across, free: [38, 47, 21, 47] });
});

test('a phone turned the other way round has its notch on the other side', async t => {
  const [before, round] = await run(t, {
    aspect: '16:9',
    held: across,
    main: `
      watch();
      const game = await play({ width: 1280, height: 720, fit: 'fixedHeight', wholeWindow: true });
      await look('across', game);
      // The window keeps its size, so nothing but the turn is told.
      const { window, button } = ${JSON.stringify(across)};
      host.hold({ button, window: { ...window, safeArea: { ...window.safeArea, left: 0 } } });
      host.turn({ value: 'landscapeReverse' });
      await new Promise(done => setTimeout(done, 350));
      await look('round', game);
      done();
    `
  });
  fills(before, { ...across, free: [38, 47, 21, 47] });
  fills(round, { ...across, free: [38, 47, 21, 0] });
});

test('a window that nothing covers is filled as well, and art drawn at whole steps stays in hard edges', async t => {
  const plain = phone(400, 800, 2, [0, 0, 0, 0], { top: 0, bottom: 0, left: 400, right: 400 });
  const [picture, pixels] = await run(t, {
    held: plain,
    main: `
      watch();
      const picture = await play({ width: 360, height: 640, fit: 'expand', wholeWindow: true });
      await look('picture', picture);
      await picture.dispose();
      const pixels = await play({ width: 90, height: 160, wholeScale: true, wholeWindow: true });
      await look('pixels', pixels);
      done();
    `
  });
  assert.deepEqual(picture.stage, [0, -40, 360, 720]);
  fills(picture, { ...plain, free: [0, 0, 0, 0] });
  // Four window pixels a unit, and one pixel a unit in the game's own canvas.
  fills(pixels, { ...plain, free: [0, 0, 0, 0], sharp: false });
  assert.deepEqual(pixels.pixels, [90, 160]);
  assert.deepEqual(pixels.box, [20, 80, 360, 640]);
  assert.deepEqual([picture.drawn.at(-1), pixels.drawn.at(-1)], [true, false]);
});

test('a very small and a very large design keep a density that the engine draws words at', async t => {
  const held = phone(400, 800, 2, [0, 0, 0, 0], { top: 0, bottom: 0, left: 400, right: 400 });
  const looks = await run(t, {
    held,
    main: `
      watch();
      for (const width of [180, 1800]) {
        const game = await play({
          width, height: width * 2, fit: 'expand', wholeWindow: true,
          setup: (game: any) => game.text('Wing', { size: width / 10 })
        });
        await look('from ' + width, game);
        if (width < 1800) await game.dispose();
      }
      done();
    `
  });
  // The picture covers 800 pixels: more than four a unit of 180, and fewer than half a one of 1800.
  assert.deepEqual(
    looks.map(({ pixels }) => pixels),
    [
      [720, 1440],
      [900, 1800]
    ]
  );
  for (const look of looks) fills(look, { ...held, free: [0, 0, 0, 0], sharp: false });
});

test("Wing's pause button and the controls saved at an edge keep clear of the platform's button", async t => {
  const control = (id, anchor) => ({ id, kind: 'hp-bar', anchor, width: 100, height: 38, x: 300, y: 300 });
  const layout = {
    overrides: {},
    props: [],
    uiWidgets: [
      control('high', 'top-right-capsule-safe'),
      control('low', 'bottom-center-safe'),
      control('free', 'free')
    ]
  };
  const shorter = phone(390, 700, 3, [47, 0, 0, 0], upright.button);
  const main = wholeWindow => `
    const game = await play({ width: 720, height: 1280, fit: 'fixedWidth', ${wholeWindow} pauseButton: true });
    const places = async (name: string) => {
      await frames(2);
      const at = Array.from({ length: game.ui.numChildren }, (_, i) => game.ui.getChildAt(i)).map(({ x, y }) => [x, y]);
      tell({ name, at });
    };
    await places('long');
    host.hold(${JSON.stringify(shorter)});
    host.resize?.({ windowWidth: 390, windowHeight: 700 });
    await places('shorter');
    done();
  `;
  // A window pixel is 720 / 390 units here. The safe part begins 83 of them down, and the design 139 units down.
  const whole = await run(t, { layout, main: main('wholeWindow: true,') });
  const top = (83 * 720) / 390 - 139;
  const low = (810 * 720) / 390 - 139;
  const [high, bottom, free, pause] = [0, 1, 2, 3];
  const [long, short] = whole.map(({ at }) => at);
  near(long[high], [720 - 116 - 50, top + 16 + 19], 1, 'the control at the top');
  near(long[bottom], [360, low - 18 - 19], 1, 'the control at the bottom');
  near(long[pause], [720 - 12 - 24, top + 12 + 24], 1, 'the pause button');
  // 720 * 700 / 390 is 1292.3: six units more than the design above and below it.
  const higher = (83 * 720) / 390 - 6;
  near(short[high], [554, higher + 16 + 19], 1, 'the control at the top of a shorter window');
  near(short[bottom], [360, 1286 - 18 - 19], 1, 'the control at the bottom of a shorter window');
  near(short[pause], [684, higher + 12 + 24], 1, 'the pause button of a shorter window');
  assert.deepEqual(
    [long[free], short[free]],
    [
      [300, 300],
      [300, 300]
    ]
  );
  // Without the option they stay in the design, whose canvas is below the button.
  const [before, after] = await run(t, { layout, main: main('') });
  assert.deepEqual(before.at, [
    [554, 82],
    [360, 1209],
    [300, 300],
    [684, 36]
  ]);
  assert.deepEqual(after.at, before.at);
});

test('a game that does not ask is shown below the button as before and never listens to its window', async t => {
  for (const platform of ['wechat', 'douyin']) {
    const [look, told] = await run(t, {
      platform,
      main: `
        watch();
        const game = await play({ width: 720, height: 1280, fit: 'fixedWidth' });
        await look('design', game);
        tell({ listens: [host.resize, host.turn].map(heard => typeof heard) });
        done();
      `
    });
    assert.deepEqual(told.listens, ['undefined', 'undefined']);
    assert.deepEqual(look.stage, [0, 0, 720, 1280]);
    assert.deepEqual(look.pixels, [1440, 2560]);
    // 390 wide at the shape of the design, in the middle of what is left between 83 and 810.
    near(look.box, [0, 83 + (727 - (390 * 16) / 9) / 2, 390, (390 * 16) / 9], 0.01, platform);
    near(
      look.drawn.slice(0, 4),
      look.box.map(value => value * 3),
      0.01,
      platform
    );
    near(look.corners.flat(), [0, 0, 720, 0, 0, 1280, 720, 1280], 0.01, platform);
  }
});

test('the sandbox refuses a game that fills the whole window when its picture does not reach the screen', async t => {
  const files = pack(t, {
    main: "await play({ width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true });\ndone();\n"
  });
  const shown = await verify(zipSync(files, { level: 0 }));
  assert.equal(shown.ok, true, JSON.stringify(shown.errors));
  const disconnect =
    'GameGlobal.__WING_WECHAT_HOST__.__WING_WEAPP_MAIN_CANVAS__.getContext("2d").drawImage = () => {};\n';
  files['wing-bundle.js'] = strToU8(disconnect + strFromU8(files['wing-bundle.js']));
  const hidden = await verify(zipSync(files, { level: 0 }));
  assert.equal(hidden.ok, false);
  assert.ok(hidden.frameCount > 0 && hidden.drawnFrames === 0);
});

test('a 3D game takes the option from a shared stage and is shown where it was, below the button', async t => {
  const main = option => `
    import { wingPlay3d } from '@egret/wing/runtime';
    watch();
    const game = await play({ width: 960, height: 540, ${option} }, wingPlay3d);
    await look('world', game);
    tell({ listens: typeof host.resize });
    done();
  `;
  const game = { mode: '3d', aspect: '16:9', held: across };
  const plain = await run(t, { ...game, main: main('') });
  const asked = await run(t, { ...game, main: main('wholeWindow: true,') });
  assert.deepEqual(asked, plain);
  const [{ box }, told] = asked;
  near(box, [47 + (750 - (331 * 16) / 9) / 2, 38, (331 * 16) / 9, 331], 0.01, 'below the button');
  assert.deepEqual(told, { listens: 'undefined' });
});

test('a page starts the engine with the same options whether a game asks or not', async t => {
  const names = ['window', '__WING_STANDALONE_EGRET__', 'Egret'];
  const before = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  t.after(() =>
    names.forEach((name, i) =>
      before[i] ? Object.defineProperty(globalThis, name, before[i]) : Reflect.deleteProperty(globalThis, name)
    )
  );
  const played = [];
  const start = async options => {
    played.push(options);
    await options.setup({ keys: {}, pointer: {}, sfx: { play() {} }, time: 0 });
    return {};
  };
  const Egret = { play: start, play3d: start };
  const page = { location: { search: '' }, addEventListener() {}, postMessage() {}, Egret };
  page.parent = page;
  page.__WING_STANDALONE_EGRET__ = true;
  page.__WING_INLINE_BOOT__ = { tuning: {}, slots: {}, tables: {}, layout: {} };
  Object.assign(globalThis, { window: page, __WING_STANDALONE_EGRET__: true, Egret });
  const { wingPlay, wingPlay3d } = await import('../public/runtime/wing-sdk.mjs');
  const stage = { width: 720, height: 1280, fit: 'fixedWidth', setup() {} };
  for (const startGame of [wingPlay, wingPlay3d]) {
    played.length = 0;
    await startGame(stage);
    await startGame({ ...stage, wholeWindow: true });
    const [plain, asked] = played.map(options => Object.keys(options).sort());
    assert.ok(plain.includes('fit') && !plain.includes('wholeWindow'));
    assert.deepEqual(asked, plain);
    assert.equal(page.__wingController.runtime.wholeWindow, false);
  }
});
