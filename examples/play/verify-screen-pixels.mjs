// SPDX-License-Identifier: Apache-2.0
// What the screen shows of a game, pixel by pixel, on WebGL2 and on WebGPU. A stage that fills its element leaves no line
// of the element, nor of what its canvas is cleared to, at an edge: in elements of odd, even and broken sizes, at the
// browser's own pixel ratios, and turned by a quarter on a touch screen. An emulated ratio lays elements out on whole
// pixels of the page and hides such a line. And words of each kind show whatever the pixel ratio of the canvas, those too
// that a label is given by a promise that is settled already.
// Usage: node examples/play/verify-screen-pixels.mjs <absolute Playwright index.mjs> <new absolute output directory>
//   <absolute Chromium or Edge executable>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { createExampleServer } from '../../tools/serve-example.mjs';

const [playwrightFile, output, executablePath] = process.argv.slice(2);
assert.ok(
  [playwrightFile, output, executablePath].every(value => value && path.isAbsolute(value)),
  'Usage: node examples/play/verify-screen-pixels.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute browser executable>'
);
const { chromium } = await import(pathToFileURL(playwrightFile).href);

const BACKENDS = ['webgl2', 'webgpu'],
  /** Pixels of the screen in one of the page: a desktop at 100, 125 and 150 %, a page shown at 67 or 110 %, and phones. */
  RATIOS = [1, 1.25, 1.5, 0.67, 1.1, 2.625, 3.5],
  /** The fits with which the stage takes all of its element. */
  FILLING = [
    { fit: 'expand', width: 360, height: 640 },
    { fit: 'fixedWidth', width: 414, height: 736 },
    { fit: 'fixedWidth', width: 750, height: 1334 },
    { fit: 'fixedHeight', width: 667, height: 375 },
    { fit: 'fixedNarrow', width: 640, height: 1136 },
    { fit: 'fixedWide', width: 640, height: 1136 }
  ],
  /**
   * Elements of the page: a phone's whole one, those of a phone of 1080 by 1920 pixels both ways, windows, and one in the
   * midst of a page, with its place: it is laid out a 64th of a pixel larger than its computed size says.
   */
  SIZES = [
    [390, 844],
    [1080 / 2.625, 1920 / 2.625],
    [1920 / 2.625, 1080 / 2.625],
    [853, 1279],
    [961, 541],
    [1052.297, 621.782, 0.985, 1.719]
  ],
  /** Games that are turned in a window of the other shape, and pixel ratios of touch screens with a window in pixels. */
  TURNED = [
    { fit: 'expand', width: 720, height: 1280, orientation: 'portrait' },
    { fit: 'fixedHeight', width: 1280, height: 720, orientation: 'landscape' }
  ],
  TOUCH = new Map([
    [1.5, [1079, 1601]],
    [2.625, [1080, 1920]],
    [2.75, [1080, 2340]]
  ]),
  /** Pixels of the canvas for a unit: words are pictures of 0.5 to 4 of them. The first is what the others are held to. */
  WORDS = [2, 0.3, 4.6, 7, 'screen'];

const imports = JSON.parse(
  fs
    .readFileSync(new URL('index.html', import.meta.url), 'utf8')
    .match(/<script type="importmap">([\s\S]*?)<\/script>/u)[1]
).imports;
imports['@egret/engine/web/skin'] ??= '/packages/engine/dist/web/skin.js';
const html =
  '<!doctype html><html lang="en"><meta charset="utf-8"><link rel="icon" href="data:,">' +
  '<script type="importmap">' +
  JSON.stringify({ imports }) +
  '</script>' +
  // Blue is the page, green the element of a game and what its canvas is cleared to, and red the stage.
  '<body style="margin:0;background:#00f"></body></html>';

/** Begins a game that paints all of its stage red, in an element of the page. */
const beginRed = async ({ backend, pixelRatio, ...design }) => {
  const { play } = await import('@egret/engine/play'),
    parent = document.createElement('div');
  parent.style.cssText = 'position:absolute;left:0;top:0;width:300px;height:300px;background:#0f0';
  document.body.replaceChildren(parent);
  let red, was;
  const paint = game => {
    const { x, y, width, height } = game.screen,
      now = [x, y, width, height].join();
    if (now === was) return;
    was = now;
    red.graphics.clear();
    red.graphics.beginFill(0xff0000).drawRect(x, y, width, height).endFill();
  };
  const shown = { parent, frames: 0 };
  shown.game = await play({
    ...design,
    parent,
    backend,
    background: 0x00ff00,
    audio: false,
    ...(pixelRatio === undefined ? {} : { pixelRatio }),
    setup(game) {
      red = game.sprite(undefined, game.ui);
      paint(game);
    },
    update: (_seconds, game) => paint(game),
    afterFrame: () => shown.frames++
  });
  globalThis.shown = shown;
};
/** Gives the element a size and a place, and tells the canvas and the stage once they are drawn for it. */
const resize = async ([width, height, left = 0, top = 0]) => {
  const { parent, game } = globalThis.shown,
    turn = () => new Promise(resolve => requestAnimationFrame(resolve));
  for (const [name, value] of Object.entries({ width, height, left, top })) parent.style[name] = value + 'px';
  await turn();
  await turn();
  const from = globalThis.shown.frames;
  for (let tries = 0; tries < 300 && globalThis.shown.frames < from + 2; tries++) await turn();
  await turn();
  const box = game.canvas.getBoundingClientRect(),
    { x, y, width: wide, height: high } = game.screen;
  return {
    canvas: [box.left, box.top, box.width, box.height],
    pixels: [game.canvas.width, game.canvas.height],
    stage: [x, y, wide, high]
  };
};

/** Sets words of each kind on a stage, one under the other, and tells where the page shows each row of them. */
const setWords = async ({ backend, pixelRatio }) => {
  const { play } = await import('@egret/engine/play'),
    { createSkinUi } = await import('@egret/engine/web/skin'),
    parent = document.createElement('div'),
    told = [],
    rows = [];
  parent.style.cssText = 'position:absolute;left:0;top:0;width:960px;height:800px';
  document.body.replaceChildren(parent);
  const game = await play({
    width: 240,
    height: 200,
    fit: 'expand',
    parent,
    backend,
    pixelRatio,
    background: 0xffffff,
    audio: false,
    onError: error => told.push(String(error)),
    onWarning: warning => told.push(warning.code + ': ' + warning.message),
    async setup(game) {
      const { browser } = game,
        ui = createSkinUi(game, {}),
        root = ui.screen(),
        /** The top of the next row of words. */
        row = name => rows.push(name) * 20 - 16,
        style = { fontFamily: 'sans-serif', fontSize: 14, color: 0 },
        put = async (name, make, text) => {
          const { display } = await make({ ...style, text });
          display.x = 10;
          display.y = row(name);
          game.ui.addChild(display);
        },
        skin = (name, more = {}) => ui.label({ in: root, left: 10, top: row(name), size: 14, color: 0, ...more });
      game.text('Words of a game', { x: 10, y: row('game.text'), size: 14, color: 0, layer: game.ui });
      await put('createLabel', browser.createLabel, 'Words of a label');
      await put('createAtlasLabel', browser.createAtlasLabel, 'Words on a page');
      skin('ui.label', { text: 'Words of a skin' });
      // Words that come just after the label was made: of a promise that is settled, and of a few in a row.
      const once = skin('ui.label, one promise later'),
        text = game.text('', { x: 10, y: row('game.text, one promise later'), size: 14, color: 0, layer: game.ui }),
        later = skin('ui.label, six promises later');
      void Promise.resolve().then(() => {
        once.text = 'Words of a promise';
        text.text = 'Words of a promise';
      });
      void (async () => {
        for (let count = 0; count < 6; count++) await null;
        later.text = 'Words of six promises';
      })();
      const loaded = skin('ui.label, after an await');
      await null;
      loaded.text = 'Words after an await';
    }
  });
  globalThis.shown = { game };
  // What is not there after a second does not come.
  await new Promise(resolve => setTimeout(resolve, 1000));
  const { left, top, width, height } = game.canvas.getBoundingClientRect(),
    stage = game.screen,
    across = width / stage.width,
    down = height / stage.height;
  return {
    told,
    pixels: [game.canvas.width, game.canvas.height],
    unit: across,
    rows: rows.map((name, index) => ({
      name,
      left: left - stage.x * across,
      top: top + (index * 20 + 2 - stage.y) * down,
      right: left + (stage.width - stage.x) * across,
      bottom: top + (index * 20 + 22 - stage.y) * down
    }))
  };
};

/** What is written in a box of a picture of the page: how many dark pixels, and where they begin and end across. */
function ink(picture, ratio, { left, top, right, bottom }) {
  let dark = 0,
    from = Infinity,
    to = 0;
  for (let y = Math.ceil(top * ratio); y < Math.min(picture.height, bottom * ratio); y++)
    for (let x = Math.max(0, Math.ceil(left * ratio)); x < Math.min(picture.width, right * ratio); x++)
      // Words on a canvas of few pixels are grey.
      if (picture.data[(y * picture.width + x) * 4] < 200) {
        dark++;
        from = Math.min(from, x);
        to = Math.max(to, x + 1);
      }
  return { dark, from: from / ratio, to: to / ratio };
}
const colour = (picture, x, y) => [
  ...picture.data.subarray((y * picture.width + x) * 4, (y * picture.width + x) * 4 + 3)
];
/** How many pixels of a picture are green, and the place of the first of them. */
function bare({ data, width }) {
  const found = { count: 0, first: undefined };
  for (let at = 1; at < data.length; at += 4)
    if (data[at] > 8 && found.count++ === 0) found.first = [(at >> 2) % width, Math.floor((at >> 2) / width)];
  return found;
}

fs.mkdirSync(output);
const report = { edges: [], words: [] },
  server = createExampleServer();
/** Opens the page in a browser whose screen has this many pixels in one of the page's. */
async function withPage(origin, ratio, hasTouch, run) {
  const browser = await chromium.launch({
    executablePath,
    args: ['--no-proxy-server', '--force-device-scale-factor=' + ratio, '--window-size=1100,1500']
  });
  try {
    report.browser = browser.version();
    const page = await (await browser.newContext({ viewport: null, hasTouch })).newPage(),
      errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', message => message.type() === 'error' && errors.push(message.text()));
    await page.route(origin + '/pixels', route =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
    );
    await page.goto(origin + '/pixels');
    // It is told in 32 bits: 1.1 is 1.100000023841858.
    assert.equal(await page.evaluate(() => devicePixelRatio), Math.fround(ratio));
    await run(page, errors);
  } finally {
    await browser.close();
  }
}
const end = page =>
  page.evaluate(async () => {
    await globalThis.shown.game.dispose();
  });

const verifyEdges = (page, errors, backend, ratio) => lookAtEdges(page, errors, backend, ratio, FILLING, SIZES);
/** A window has whole pixels of the screen, and mostly parts of one of the page. */
const verifyTurned = (page, errors, backend, ratio) => {
  const [short, long] = TOUCH.get(ratio).map(side => side / ratio);
  return lookAtEdges(page, errors, backend, ratio, TURNED, [
    [short, long],
    [long, short]
  ]);
};
async function lookAtEdges(page, errors, backend, ratio, designs, sizes) {
  const turned = designs === TURNED,
    result = { backend, ratio, turned, looked: 0, open: [], errors, passed: false };
  report.edges.push(result);
  for (const design of designs)
    for (const pixelRatio of [undefined, 'screen']) {
      await page.evaluate(beginRed, { ...design, backend, pixelRatio });
      for (const size of sizes) {
        const [width, height, x = 0, y = 0] = size,
          shape = [design.orientation, design.fit, design.width].filter(Boolean),
          name = [backend, ratio, ...shape, pixelRatio ?? 'usual', ...size.map(side => side.toFixed(1))].join(' '),
          got = await page.evaluate(resize, size),
          clip = { x: 0, y: 0, width: Math.ceil(x + width) + 2, height: Math.ceil(y + height) + 2 },
          bytes = await page.screenshot({ clip }),
          picture = PNG.sync.read(bytes),
          // The first and the last pixels of the screen that the element covers whole.
          [left, top] = [x, y].map(side => Math.ceil(side * ratio - 1e-3)),
          [right, bottom] = [x + width, y + height].map(side => Math.floor(side * ratio + 1e-3) - 1),
          [across, down] = [(left + right) >> 1, (top + bottom) >> 1],
          seen = {
            left: colour(picture, left, down),
            top: colour(picture, across, top),
            right: colour(picture, right, down),
            bottom: colour(picture, across, bottom)
          },
          bared = bare(picture);
        result.looked++;
        const open = Object.entries(seen).filter(([, [red, green, blue]]) => red < 248 || green > 8 || blue > 8);
        if (open.length || bared.count) {
          if (!result.open.length)
            fs.writeFileSync(path.join(output, `open-${name.replace(/[^\w.-]+/gu, '-')}.png`), bytes);
          result.open.push({ name, seen: Object.fromEntries(open), bared, ...got });
        }
        // One picture for each way of drawing and each ratio: the window that shows the line best without the repair.
        if (design.fit === 'expand' && pixelRatio === undefined && width === 853)
          fs.writeFileSync(path.join(output, `edges-${backend}-${ratio}.png`), bytes);
        assert.ok(got.stage.slice(2).every(Number.isSafeInteger), `${name}: a stage of ${got.stage.slice(2)}`);
        // examples/play/verify-orientation.mjs looks at where a turned game is touched.
        if (turned) continue;
        // A mouse is told where the canvas shows it, from corner to corner.
        for (const [atX, atY] of [
          [1, 1],
          [Math.floor(width / 3), Math.floor(height / 2)],
          [Math.ceil(width) - 1, Math.ceil(height) - 1]
        ]) {
          await page.mouse.move(Math.ceil(x) + atX, Math.ceil(y) + atY);
          const at = await page.evaluate(() => {
              const { x, y } = globalThis.shown.game.pointer;
              return [x, y];
            }),
            [boxX, boxY, boxWidth, boxHeight] = got.canvas,
            [fromX, fromY, wide, high] = got.stage,
            due = [
              fromX + ((Math.ceil(x) + atX - boxX) / boxWidth) * wide,
              fromY + ((Math.ceil(y) + atY - boxY) / boxHeight) * high
            ];
          assert.ok(
            at.every((side, index) => Math.abs(side - due[index]) < 0.05),
            `${name}: a mouse at ${[atX, atY]} is told at ${at}, and not at ${due}`
          );
        }
      }
      await end(page);
    }
  assert.deepEqual(result.open, [], 'an edge shows something other than the stage');
  assert.deepEqual(errors, []);
  result.passed = true;
}

async function verifyWords(page, errors, backend, ratio) {
  let model;
  for (const pixelRatio of WORDS) {
    const before = errors.length,
      result = { backend, pixelRatio, ink: {}, passed: false };
    report.words.push(result);
    let set;
    try {
      set = await page.evaluate(setWords, { backend, pixelRatio });
    } catch (cause) {
      result.failure = String(cause);
      throw cause;
    }
    const bytes = await page.screenshot({
        path: path.join(output, `words-${backend}-${pixelRatio}.png`),
        clip: { x: 0, y: 0, width: 960, height: 800 }
      }),
      picture = PNG.sync.read(bytes);
    Object.assign(result, { pixels: set.pixels, told: set.told, errors: errors.slice(before) });
    for (const row of set.rows) result.ink[row.name] = ink(picture, ratio, row);
    model ??= result.ink;
    for (const [name, { dark, from, to }] of Object.entries(result.ink)) {
      const label = `${backend} at ${pixelRatio}, ${name}`;
      assert.ok(dark > 0, label + ': no words');
      // As long as with two pixels for a unit, to a pixel of a canvas that has less than one.
      const near = set.unit * Math.max(1, typeof pixelRatio === 'number' ? 1.5 / pixelRatio : 0);
      assert.ok(
        Math.abs(from - model[name].from) <= near && Math.abs(to - model[name].to) <= near,
        `${label}: from ${from} to ${to}, and ${model[name].from} to ${model[name].to} at ${WORDS[0]}`
      );
    }
    assert.deepEqual([result.told, result.errors], [[], []]);
    await end(page);
    result.passed = true;
  }
}

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port,
    failures = [],
    run = async (part, ratio, hasTouch = false) => {
      for (const backend of BACKENDS)
        await withPage(origin, ratio, hasTouch, (page, errors) => part(page, errors, backend, ratio)).catch(cause =>
          failures.push(`${part.name} ${backend} ${ratio}: ${cause instanceof Error ? cause.message : cause}`)
        );
    };
  await run(verifyWords, 2);
  for (const ratio of RATIOS) await run(verifyEdges, ratio);
  for (const ratio of TOUCH.keys()) await run(verifyTurned, ratio, true);
  report.failures = failures;
  report.passed = !failures.length;
  if (failures.length) process.exitCode = 1;
} finally {
  server.close();
  server.closeAllConnections();
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
for (const { backend, pixelRatio, passed } of report.words) console.log('words', backend, pixelRatio, passed);
for (const { backend, ratio, turned, looked, open, passed } of report.edges)
  console.log(turned ? 'turned' : 'edges', backend, ratio, 'looked at', looked, 'open', open.length, passed);
for (const failure of report.failures ?? []) console.error(failure);
