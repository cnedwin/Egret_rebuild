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

/**
 * Runs in the package before anything of Wing does: the phone, and the calls its platform makes into a game. Time passes
 * ten times as fast for what waits, as the sandbox gives a game less than a second to start.
 */
function setUp(api, first) {
  const wait = globalThis.setTimeout;
  api.waits = [];
  globalThis.setTimeout = (after, time, ...given) => {
    api.waits.push(time);
    return wait(after, time / 10, ...given);
  };
  api.touch = {};
  api.shown = [];
  const listenShown = api.onShow;
  api.onShow = heard => {
    api.shown.push(heard);
    listenShown?.(heard);
  };
  for (const [kind, on] of [
    ['start', 'onTouchStart'],
    ['move', 'onTouchMove'],
    ['end', 'onTouchEnd'],
    ['cancel', 'onTouchCancel']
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
    // No button at all: the platform has no such call.
    api.getMenuButtonBoundingClientRect = api.getMenuButtonLayout = button === null ? undefined : () => button;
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
let behind: unknown;
/** Notes what is drawn on the only canvas a player sees, and the colour that is behind it. */
export function watch() {
  const ink = page.document.querySelector('canvas').getContext('2d');
  const draw = ink.drawImage;
  ink.drawImage = (...args: any[]) => {
    drawn = [...args, ink.imageSmoothingEnabled];
    behind = ink.fillStyle;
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
/** What the game waits for at the start and after its window changed is over. */
export const settled = () => new Promise<void>(done => setTimeout(done, 400));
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
    whole: drawn.slice(1, 5).every(Number.isInteger),
    behind,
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
  const names = ['done', 'frames', 'host', 'look', 'page', 'play', 'settled', 'tell', 'watch'];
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
function fills(look, { window, free, sharp = true }) {
  const { name, stage, safe, pixels, box, own, drawn, whole, behind, corners, warnings } = look;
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
  assert.equal(whole, true, name + ': ' + drawn);
  // What it leaves is black, as in a page.
  assert.equal(behind, '#000', name);
  // Neither a canvas that a phone cannot make nor one that leaves the engine no room for an effect over all of it.
  assert.ok(Math.max(...pixels) <= 4096 && pixels[0] * pixels[1] < 5.6e6, name + ': ' + pixels);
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
    1,
    name + ': free edges'
  );
}

/** Holds the picture of a stage that fills the window to every pixel of the screen. A few of its own may be beyond. */
function covers({ name, drawn }, { windowWidth, windowHeight, pixelRatio }) {
  const [x, y, width, height] = drawn;
  const right = x + width - Math.round(windowWidth * pixelRatio);
  const bottom = y + height - Math.round(windowHeight * pixelRatio);
  for (const beyond of [-x, -y, right, bottom]) assert.ok(beyond >= 0 && beyond <= 5, name + ': ' + drawn);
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
      if (look.name === 'contain') assert.deepEqual(look.drawn, [0, 226, 1170, 2080, true]);
      else covers(look, upright.window);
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
    if (look.name === 'contain') assert.deepEqual(look.drawn, [226, 0, 2080, 1170, true]);
    else covers(look, across.window);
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
  const small360 = phone(360, 640, 3, [20, 0, 0, 0], { top: 24, bottom: 56, left: 263, right: 350 });
  const wide = phone(1000, 700, 2, [0, 0, 0, 0], { top: 6, bottom: 38, left: 900, right: 990 });
  const strip = { ...upright, window: { ...phone(390, 1400, 3, [47, 0, 34, 0]).window } };
  const looks = await run(t, {
    main: `
      watch();
      const game = await play({ width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true });
      const [small, wide, strip, upright] = ${JSON.stringify([small360, wide, strip, upright])};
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
      change(strip);
      await look('strip', game);
      change(upright);
      // Told twice, it does nothing the second time.
      change(upright);
      await look('back', game);
      tell({ name: 'told', sizes, window: [page.window.innerWidth, page.window.innerHeight, page.window.devicePixelRatio] });
      done();
    `
  });
  const [small, large, long, back, told] = looks;
  assert.deepEqual(small.stage, [0, 0, 720, 1280]);
  // The middle of the design: 720 * 700 / 1000 units of its 1280.
  assert.deepEqual(large.stage, [0, 388, 720, 504]);
  // Its canvas would be 4200 pixels high. The middle of it is as many units as 4096 of them are.
  assert.deepEqual(long.stage, [0, -620, 720, 2520]);
  assert.deepEqual(back.stage, [0, -139, 720, 1558]);
  // The engine keeps the density a game started with, so a window of another size shows the same pixels larger or smaller.
  fills(small, { ...small360, free: [56, 0, 0, 0], sharp: false });
  fills(large, { ...wide, free: [38, 0, 0, 0], sharp: false });
  fills(long, { ...strip, free: [83, 0, 34, 0] });
  fills(back, { ...upright, free: [83, 0, 34, 0] });
  assert.deepEqual(told, { name: 'told', sizes: 4, window: [390, 844, 3] });
});

test('a game waits a little for a phone that is still turning, and is set up for the window it will have', async t => {
  const [look, told] = await run(t, {
    aspect: '16:9',
    main: `
      watch();
      setTimeout(() => host.hold(${JSON.stringify(across)}), 300);
      let stage: any;
      const setup = (game: any) => { stage = [game.screen.width, game.screen.height]; };
      const game = await play({ width: 1280, height: 720, fit: 'fixedHeight', wholeWindow: true, setup });
      await look('across', game);
      tell({ stage, waited: host.waits.includes(100) });
      done();
    `
  });
  assert.deepEqual(told, { stage: [1558, 720], waited: true });
  fills(look, { ...across, free: [38, 47, 21, 47] });
});

test('every fit starts on a phone that has not turned yet, and is as sharp as any once it has', async t => {
  const main = fits => `
    watch();
    const [upright, across] = ${JSON.stringify([upright, across])};
    const turn = (held: any) => {
      host.hold(held);
      // Nothing listens before the first game.
      host.resize?.({ windowWidth: held.window.windowWidth, windowHeight: held.window.windowHeight });
    };
    const before: any[] = [];
    const fits = ${JSON.stringify(fits)};
    for (const fit of fits) {
      turn(upright);
      const game = await play({ width: 1280, height: 720, fit, wholeWindow: true });
      await frames(2);
      const { width, height } = game.canvas.getBoundingClientRect();
      before.push([game.canvas.width, game.canvas.height, width, height]);
      turn(across);
      await look(fit, game);
      if (fit !== fits.at(-1)) await game.dispose();
    }
    tell({ before });
    done();
  `;
  for (const fits of [
    ['contain', 'expand', 'fixedWidth'],
    ['fixedHeight', 'fixedNarrow', 'fixedWide']
  ]) {
    const looks = await run(t, { aspect: '16:9', main: main(fits) });
    const { before } = looks.pop();
    assert.equal(before.length, 3);
    for (const [wide, high, width, height] of before) {
      // A side past the textures of the plainest phone would have ended the game there and then.
      assert.ok(wide <= 4096 && high <= 4096, `${wide} by ${high} pixels`);
      assert.ok(width <= 390 && height <= 844 && (width > 388 || height > 842), `${width} by ${height} of the window`);
    }
    assert.deepEqual(
      looks.map(({ name }) => name),
      fits
    );
    for (const look of looks) fills(look, { ...across, free: [38, 47, 21, 47] });
  }
});

test('a design for each way a phone is held takes the window in turn, whatever the size of the two', async t => {
  // What each window leaves free. The last two do not tell where the button is.
  const lying = { ...across, free: [38, 47, 21, 47] };
  const standing = { ...upright, free: [83, 0, 34, 0] };
  const large = { ...phone(1600, 900, 3, [0, 0, 0, 0]), free: [40, 0, 0, 0] };
  const high = { ...phone(900, 1600, 3, [0, 0, 0, 0]), free: [40, 0, 0, 0] };
  // Drawn as finely as the first design of a game, the second would take more pixels than a phone can make, but for the
  // first game.
  const games = [
    ['expand', [1280, 720], [720, 1280], lying, standing],
    ['expand', [480, 270], [1080, 1920], lying, standing],
    ['fixedNarrow', [480, 270], [1080, 1920], lying, standing],
    ['fixedHeight', [480, 270], [1080, 1920], lying, standing],
    // So much is cut from this tall window that its middle is a wide one, which is for the first design.
    ['fixedWidth', [800, 450], [768, 1024], large, high]
  ];
  const looks = await run(t, {
    aspect: '16:9',
    held: across,
    main: `
      watch();
      const turn = (held: any) => {
        host.hold(held);
        host.resize?.({ windowWidth: held.window.windowWidth, windowHeight: held.window.windowHeight });
      };
      for (const [fit, [width, height], [w, h], first, second] of ${JSON.stringify(games)}) {
        turn(first);
        const portrait = { width: w, height: h };
        const game = await play({ width, height, portrait, fit, wholeWindow: true });
        await look(fit + ' first', game);
        turn(second);
        await look(fit + ' second', game);
        if (fit !== 'fixedWidth') await game.dispose();
      }
      done();
    `
  });
  // The window which such a game did not start in can have bars. 'expand' and 'fixedNarrow' show all of a design in it.
  assert.deepEqual(
    looks.map(({ stage }) => stage.slice(2)),
    [
      [1558, 720],
      [720, 1558],
      [584, 270],
      [1080, 1920],
      [584, 270],
      [1080, 1920],
      [584, 270],
      [638, 1920],
      [800, 450],
      [800, 450]
    ]
  );
  looks.forEach((look, i) => fills(look, { ...games[i >> 1][3 + (i % 2)], sharp: i < 2 }));
});

test('a window that grows too long for the canvas is filled as far as that goes, and again when it can be', async t => {
  // Started on an unfolded phone, which is folded and unfolded. A canvas keeps the pixels a unit it started with.
  const unfolded = phone(780, 700, 3, [30, 0, 20, 0], { top: 34, bottom: 66, left: 683, right: 770 });
  const folded = phone(360, 880, 3, [40, 0, 20, 0], { top: 44, bottom: 76, left: 263, right: 350 });
  const [told, narrow, wide, own] = await run(t, {
    held: unfolded,
    main: `
      watch();
      const [unfolded, folded] = ${JSON.stringify([unfolded, folded])};
      const hold = (held: any) => {
        host.hold(held);
        host.resize({ windowWidth: held.window.windowWidth, windowHeight: held.window.windowHeight });
      };
      const stage = { width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true };
      const game = await play(stage);
      tell({ waits: host.waits.filter((time: number) => time === 100).length });
      hold(folded);
      await look('folded', game);
      hold(unfolded);
      await look('unfolded', game);
      await game.dispose();
      const own = await play({ ...stage, pixelRatio: 1 });
      hold(folded);
      await look('a density of its own', own);
      done();
    `
  });
  // It is nearly as tall as it is wide, so an upright game does not wait for it to turn.
  assert.deepEqual(told, { waits: 0 });
  // The whole of it would take 2340 by 5720 pixels, and a game whose canvas a phone cannot make is over.
  assert.ok(narrow.box[2] === 360 && narrow.box[3] > 360 && narrow.box[3] < 880, String(narrow.box));
  near([narrow.box[1]], [(880 - narrow.box[3]) / 2], 1, 'in the middle of the window');
  fills(narrow, { ...folded, free: [76, 0, 20, 0], sharp: false });
  fills(wide, { ...unfolded, free: [66, 0, 20, 0] });
  // A game that chose its pixels a unit has the whole window.
  assert.deepEqual(
    [own.stage, own.pixels],
    [
      [0, -240, 720, 1760],
      [720, 1760]
    ]
  );
  fills(own, { ...folded, free: [76, 0, 20, 0], sharp: false });
});

test('a window that grows too wide is filled in its middle, and the notch at its sides counts from there', async t => {
  const unfolded = phone(700, 780, 3, [30, 0, 20, 0], { top: 34, bottom: 66, left: 603, right: 690 });
  const strip = phone(1400, 390, 3, [0, 47, 21, 47], { top: 6, bottom: 38, left: 1256, right: 1343 });
  const [square, look] = await run(t, {
    aspect: '16:9',
    held: unfolded,
    main: `
      watch();
      const stage = { width: 1280, height: 720, fit: 'fixedHeight', wholeWindow: true };
      const first = await play(stage);
      await look('unfolded', first);
      await first.dispose();
      const [across, strip] = ${JSON.stringify([across, strip])};
      host.hold(across);
      const game = await play(stage);
      host.hold(strip);
      host.resize({ windowWidth: 1400, windowHeight: 390 });
      await look('strip', game);
      done();
    `
  });
  // The sides of the design are cut off here, so its width of 4160 pixels does not count.
  near(square.pixels, [2100, 2340], 4, 'unfolded');
  fills(square, { ...unfolded, free: [66, 0, 20, 0] });
  // As many units as 4096 pixels are: all of the window would take 4200.
  assert.deepEqual(look.stage, [-620, 0, 2520, 720]);
  fills(look, { ...strip, free: [38, 47, 21, 47] });
});

// Break caught: a black line at one or two edges of the screen, as wide as what whole units leave of the window.
test('a stage that fills the window leaves no line of it black, whatever the window and the design', async t => {
  for (const [width, height, density, ...design] of [
    [390, 844, 3, 414, 736],
    [393, 852, 3, 1334, 750],
    [384, 832, 2.8125, 640, 1136],
    [873, 393, 2.75, 1280, 720],
    [414, 896, 2, 720, 1280]
  ]) {
    const held = phone(width, height, density, [24, 0, 0, 0], {});
    const looks = await run(t, { aspect: width > height ? '16:9' : '9:16', held, main: everyFit(...design) });
    assert.equal(looks.length, 6);
    for (const look of looks) {
      const { name, pixels, drawn } = look;
      if (name !== 'contain') covers(look, held.window);
      // The canvas of a wide design in an upright window can be held to fewer pixels, and is enlarged then.
      if (pixels[0] > 0.99 * drawn[2]) assert.deepEqual(pixels, drawn.slice(2, 4), `${name} in ${width} by ${height}`);
    }
  }
});

test('the picture is drawn pixel for pixel on a screen whose density is no whole number', async t => {
  const held = phone(412, 915, 2.625, [24, 0, 0, 0], { top: 28, bottom: 60, left: 315, right: 402 });
  const looks = await run(t, { held, main: everyFit(750, 1334) });
  assert.equal(looks.length, 6);
  for (const { name, pixels, drawn, whole } of looks) {
    assert.deepEqual([...drawn.slice(2, 4), whole], [...pixels, true], name);
    // In the middle of a screen of 1082 by 2402.
    near([2 * drawn[0] + drawn[2], 2 * drawn[1] + drawn[3]], [1082, 2402], 2, name);
  }
});

test('rounding neither adds a pixel to the picture nor takes a unit from the stage', async t => {
  const common = phone(360, 800, 3, [24, 0, 0, 0], { top: 28, bottom: 60, left: 263, right: 350 });
  // All of it at the density of its screen would leave no room for an effect.
  const tablet = phone(1024, 1366, 2, [24, 0, 20, 0], { top: 28, bottom: 60, left: 927, right: 1014 });
  const [first, second] = await run(t, {
    held: common,
    main: `
      watch();
      const first = await play({ width: 450, height: 800, fit: 'expand', wholeWindow: true });
      await look('common', first);
      await first.dispose();
      host.hold(${JSON.stringify(tablet)});
      const second = await play({ width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true });
      await look('tablet', second);
      done();
    `
  });
  fills(first, { ...common, free: [60, 0, 0, 0] });
  assert.deepEqual(first.drawn.slice(0, 4), [0, 0, 1080, 2400]);
  fills(second, { ...tablet, free: [60, 0, 20, 0], sharp: false });
  assert.deepEqual(second.stage, [0, 160, 720, 960]);
  // A few pixels fewer than the screen has, and none of it is left bare.
  covers(second, tablet.window);
  near(second.pixels, [2048, 2732], 4, 'tablet');
});

test('the last window told counts until the platform answers, and one that changed in the background is noticed', async t => {
  const shorter = phone(360, 800, 3, [24, 0, 0, 0], { top: 28, bottom: 60, left: 263, right: 350 });
  const [told, answered, shown] = await run(t, {
    main: `
      watch();
      const [first, shorter] = ${JSON.stringify([upright, shorter])};
      const game = await play({ width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true });
      // The event has the new size while the platform still answers with the window before it.
      host.resize({ windowWidth: 360, windowHeight: 800 });
      host.turn({ value: 'portrait' });
      await look('told', game);
      // The answer comes after what was told last, so it is looked for once more a little later.
      host.turn({ value: 'portrait' });
      host.hold(shorter);
      await settled();
      await look('answered', game);
      host.hold(first);
      for (const heard of host.shown) heard({});
      await look('shown again', game);
      done();
    `
  });
  // Until then the edges are as far covered as they were.
  fills(told, { ...shorter, free: [83, 0, 34, 0], sharp: false });
  fills(answered, { ...shorter, free: [60, 0, 0, 0], sharp: false });
  fills(shown, { ...upright, free: [83, 0, 34, 0] });
});

test('the safe part keeps clear of the button and the notch whatever a platform leaves out or tells its own way', async t => {
  const { window, button } = upright;
  const sized = { windowWidth: 390, windowHeight: 844, pixelRatio: 3, statusBarHeight: 47 };
  const zeros = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
  // A button that is not told is taken to end 40 below the status bar.
  const answers = [
    ['no call for the button', { window, button: null }, [87, 0, 34, 0]],
    ['no button', { window }, [87, 0, 34, 0]],
    ['a button of zeros', { window, button: zeros }, [87, 0, 34, 0]],
    ['counted from the safe top', { window, button: { ...button, top: 4, bottom: 36 } }, [83, 0, 34, 0]],
    ['no safe area', { window: sized, button }, [83, 0, 0, 0]],
    ['an empty safe area', { window: { ...sized, safeArea: {} } }, [87, 0, 0, 0]],
    ['the upright safe area', { ...across, window: { ...across.window, safeArea: window.safeArea } }, [38, 47, 0, 47]],
    ['no button across', { window: phone(844, 390, 3, [0, 59, 21, 59]).window }, [40, 59, 21, 59]]
  ];
  for (const platform of ['wechat', 'douyin']) {
    const looks = await run(t, {
      platform,
      held: answers[0][1],
      main: `
        watch();
        const game = await play({ width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true });
        const [[first], ...others] = ${JSON.stringify(answers)};
        await look(first, game);
        for (const [name, held] of others) {
          host.hold(held);
          host.turn({});
          await look(name, game);
        }
        done();
      `
    });
    assert.equal(looks.length, answers.length);
    looks.forEach((look, i) => fills(look, { ...answers[i][1], free: answers[i][2], sharp: false }));
  }
});

test('a phone turned the other way round has its notch on the other side', async t => {
  const [before, round, told] = await run(t, {
    aspect: '16:9',
    held: across,
    main: `
      watch();
      const game = await play({ width: 1280, height: 720, fit: 'fixedHeight', wholeWindow: true });
      await look('across', game);
      await settled();
      // A canvas is cleared by any size it is given, its own as well.
      const seen = page.document.querySelector('canvas');
      let cleared = 0;
      for (const side of ['width', 'height']) {
        const size = seen[side];
        Object.defineProperty(seen, side, { configurable: true, get: () => size, set: () => cleared++ });
      }
      // The window keeps its size, so nothing but the turn is told.
      const { window, button } = ${JSON.stringify(across)};
      host.hold({ button, window: { ...window, safeArea: { ...window.safeArea, left: 0 } } });
      host.turn({ value: 'landscapeReverse' });
      await look('round', game);
      tell({ cleared });
      done();
    `
  });
  fills(before, { ...across, free: [38, 47, 21, 47] });
  fills(round, { ...across, free: [38, 47, 21, 0] });
  assert.deepEqual(told, { cleared: 0 });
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

test('two fingers hold a stick and a button that stand below the design, and each lets go of its own', async t => {
  const states = await run(t, {
    main: `
      const game = await play({
        width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true,
        setup(game: any) {
          game.touchStick({ x: 120, y: 1330, radius: 60, always: true });
          game.touchButton('A', { x: 600, y: 1330, key: 'space', always: true });
        }
      });
      const finger = (identifier: number, x: number, y: number) => {
        const box = game.canvas.getBoundingClientRect();
        const { screen } = game;
        const clientX = box.left + ((x - screen.x) * box.width) / screen.width;
        const clientY = box.top + ((y - screen.y) * box.height) / screen.height;
        return { identifier, clientX, clientY };
      };
      const state = async () => {
        await frames(2);
        tell({ stick: game.keys.axis().x, button: game.keys.down('space') });
      };
      const [left, right, moved] = [finger(4, 120, 1330), finger(9, 600, 1330), finger(4, 180, 1330)];
      host.touch.start({ touches: [left], changedTouches: [left] });
      host.touch.start({ touches: [left, right], changedTouches: [right] });
      host.touch.move({ touches: [moved, right], changedTouches: [moved] });
      await state();
      host.touch.end({ touches: [right], changedTouches: [moved] });
      await state();
      host.touch.cancel({ touches: [], changedTouches: [right] });
      await state();
      done();
    `
  });
  assert.deepEqual(states, [
    { stick: 1, button: true },
    { stick: 0, button: true },
    { stick: 0, button: false }
  ]);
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

test('controls saved at the top stand in one row under a low status bar, and inside of a button beside the stage', async t => {
  const anchors = ['top-left-safe', 'top-center-safe', 'top-right-capsule-safe'];
  const control = anchor => ({ id: anchor, kind: 'hp-bar', anchor, width: 100, height: 38, x: 300, y: 300 });
  const layout = { overrides: {}, props: [], uiWidgets: anchors.map(control) };
  const main = (width, height) => `
    const game = await play({ width: ${width}, height: ${height}, fit: 'fixedWidth', wholeWindow: true });
    await frames(2);
    const at = Array.from({ length: game.ui.numChildren }, (_, i) => game.ui.getChildAt(i)).map(({ x, y }) => [x, y]);
    const { x, y, width, height } = game.safe;
    tell({ at, safe: [x, y, width, height] });
    done();
  `;
  // The button ends 60 down, which is 25 units above the design: 100 of the stage's 1000 units are above it.
  const held = phone(360, 800, 3, [24, 0, 0, 0], { top: 28, bottom: 60, left: 263, right: 350 });
  const [low] = await run(t, { held, layout, main: main(450, 800) });
  assert.deepEqual(low.safe, [0, -25, 450, 925]);
  const heights = low.at.map(([, y]) => y - 19 + 25);
  assert.deepEqual(heights, [14, 66, 14]);
  // Douyin's own simulator again, whose button leaves more room beside it than below.
  const window = { windowWidth: 852, windowHeight: 393, pixelRatio: 3 };
  const beside = {
    window: { ...window, safeArea: { left: 16, top: 59, right: 377, bottom: 818 } },
    button: { left: 765, bottom: 101 }
  };
  const game = { platform: 'douyin', aspect: '16:9', held: beside, layout, main: main(1280, 720) };
  const [{ at, safe }] = await run(t, game);
  for (const [x, y] of at) {
    assert.ok(x - 50 >= safe[0] && x + 50 <= safe[0] + safe[2], `${x} in ${safe}`);
    assert.ok(y - 19 >= safe[1], `${y} in ${safe}`);
  }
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
    assert.equal(look.behind, '#101820');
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

test('what a platform tells its own way is made good for the whole window alone', async t => {
  // Without the option the canvas stands where it did: 390 wide, in the middle of what these answers leave.
  const main = (width, height) => `
    watch();
    const game = await play({ width: ${width}, height: ${height}, fit: 'fixedWidth' });
    await look('design', game);
    tell({ insets: page.__WING_SAFE_INSETS__ });
    done();
  `;
  const { window, button } = upright;
  const counted = { window, button: { ...button, top: 4, bottom: 36 } };
  const [above, first] = await run(t, { held: counted, main: main(720, 1280) });
  near(above.box, [0, 47 + (763 - (390 * 16) / 9) / 2, 390, (390 * 16) / 9], 0.01, 'below the notch');
  assert.deepEqual(first.insets, { top: 47, left: 0, right: 0, bottom: 34 });
  const turned = { ...across, window: { ...across.window, safeArea: window.safeArea } };
  const [, second] = await run(t, { aspect: '16:9', held: turned, main: main(1280, 720) });
  assert.deepEqual(second.insets, { top: 47, left: 0, right: 454, bottom: 0 });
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

/** A page whose engine does nothing but note the options it is started with. */
async function stubbed(t) {
  const names = ['window', '__WING_STANDALONE_EGRET__', '__WING_WEAPP_WHOLE_WINDOW__', 'Egret'];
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
  return { page, played, wingPlay, wingPlay3d };
}

test('a page starts the engine with the same options whether a game asks or not', async t => {
  const { page, played, wingPlay, wingPlay3d } = await stubbed(t);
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

test('what a mini-game chooses itself comes before what the package works out', async t => {
  const { page, played, wingPlay } = await stubbed(t);
  const given = { parent: 'the window', insets: 'around the button', pixelRatio: 1.5 };
  globalThis.__WING_WEAPP_WHOLE_WINDOW__ = async () => given;
  const stage = { width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true, setup() {} };
  const start = async (options, whole) => {
    await wingPlay({ ...stage, ...options });
    assert.equal(page.__wingController.runtime.wholeWindow, whole);
    const { canvas, parent, insets, pixelRatio } = played.pop();
    return { canvas, parent, insets, pixelRatio };
  };
  assert.deepEqual(await start({}, true), { canvas: undefined, ...given });
  const own = { insets: { top: 9 }, pixelRatio: 1 };
  assert.deepEqual(await start(own, true), { canvas: undefined, ...given, ...own });
  // A game that brings its canvas or the element for it is not placed by the package.
  for (const brought of [{ canvas: 'its own' }, { parent: 'its own' }]) {
    const nothing = { canvas: undefined, parent: undefined, insets: undefined, pixelRatio: undefined };
    assert.deepEqual(await start(brought, false), { ...nothing, ...brought });
  }
});
