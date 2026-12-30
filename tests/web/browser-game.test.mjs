// SPDX-License-Identifier: Apache-2.0
// The one-call game entry refuses what is not a game before it touches a page, and its stats panel shows what it is
// told. The game itself needs a canvas and a Host: examples/starter/verify.mjs runs it in a browser.
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';
import { createShader2D, createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { createBrowserGame, createBrowserStatsPanel } from '@egret/engine/web/game';
import { createBrowserTextureProvider } from '@egret/engine/web/image';
import { controlledFixture, runProvider } from '../resources/browser-png-fixture.mjs';
import { host } from '../helpers/engine.mjs';
import { glPorts, until } from '../fixtures/gl-shared-rendering.mjs';
import { withPorts } from '../fixtures/gpu-shared-rendering.mjs';
import { laidOutPage } from '../helpers/laid-out-page.mjs';

const coded = code => error => error?.code === code;
/** As much of a page as the panel uses: a body that takes children, and elements with a style, attributes and text. */
function page() {
  const body = {
    children: [],
    appendChild(child) {
      this.children.push(child);
      child.parent = this;
    }
  };
  const document = {
    body,
    createElement: name => ({
      name,
      style: {},
      attributes: {},
      textContent: '',
      setAttribute(key, value) {
        this.attributes[key] = value;
      },
      remove() {
        this.parent.children.splice(this.parent.children.indexOf(this), 1);
      }
    })
  };
  const canvas = {
    ownerDocument: document,
    getBoundingClientRect: () => ({ left: 30, top: 40, width: 480, height: 270 })
  };
  return { document, body, canvas };
}

test('BG01 what is not a game is refused before a Host is made', async () => {
  const { canvas } = page(),
    good = { canvas, width: 480, height: 270 };
  for (const bad of [
    undefined,
    null,
    'game',
    {},
    { ...good, canvas: undefined },
    { ...good, canvas: {} },
    { ...good, staticLayers: 'true' },
    { ...good, measureSharedFrames: 'true' },
    { ...good, width: 0 },
    { ...good, width: 1.5 },
    { ...good, height: -1 },
    { ...good, height: '270' },
    { ...good, backend: 'canvas' },
    { ...good, pixelRatio: 0 },
    { ...good, pixelRatio: Infinity },
    { ...good, clearColor: 0x1000000 },
    { ...good, clearColor: 1.5 },
    { ...good, clearAlpha: 2 },
    { ...good, update: 1 },
    { ...good, onError: 'no' },
    { ...good, onWarning: 'no' },
    { ...good, pointer: 1 },
    { ...good, keyboard: 'yes' },
    { ...good, hover: 'yes' },
    { ...good, stats: 1 },
    { ...good, autoStart: 0 },
    { ...good, fit: 'fill' },
    { ...good, fit: 'noScale' },
    { ...good, fit: 'contain', orientation: 'square' },
    { ...good, fit: 'contain', orientation: null },
    { ...good, orientation: true },
    { ...good, fit: 'fixedWidth', wholeScale: 'yes' },
    { ...good, fit: 'stretch', wholeScale: true },
    { ...good, wholeScale: true },
    { ...good, fit: 'contain', wholeScale: true, pixelRatio: 2 },
    { ...good, fitTo: 'body' },
    { ...good, fit: 'expand', portrait: { width: 0, height: 10 } },
    { ...good, fit: 'expand', portrait: { width: 10.5, height: 10 } },
    { ...good, insets: { top: -1, right: 0, bottom: 0, left: 0 } },
    { ...good, insets: { top: 0, right: 0, bottom: 0 } },
    { ...good, webgl2PageBatching: 'bogus' },
    { ...good, webgl2Sampling: 'bogus' },
    { ...good, webgl2Sampling: null },
    { ...good, frameRate: 5 },
    { ...good, frameRate: '30' },
    { ...good, frameRate: null }
  ])
    await assert.rejects(createBrowserGame(bad), coded('BROWSER_GAME_OPTIONS_INVALID'));
  // The message says what the code means.
  await assert.rejects(
    createBrowserGame({}),
    /^EgretError: BROWSER_GAME_OPTIONS_INVALID: The options given to the browser game are not valid/
  );
});

test('BG02 the panel lies over its canvas and shows what a frame holds and how busy the Host is', async () => {
  const { body, canvas } = page(),
    panel = createBrowserStatsPanel({ canvas, label: 'webgl2', intervalMs: 500 });
  assert.equal(body.children.length, 1);
  assert.equal(body.children[0], panel.element);
  assert.match(panel.element.attributes.style, /position:fixed/);
  assert.match(panel.element.attributes.style, /pointer-events:none/);
  // A real frame: two rectangles of one sprite and a circle, which is a mesh of ten triangles on one page.
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope();
  try {
    engine.stage
      .addChild(scope.use(new egret.Sprite()))
      .graphics.beginFill(1)
      .drawRect(0, 0, 4, 4)
      .drawRect(8, 0, 4, 4)
      .endFill();
    engine.stage.addChild(scope.use(new egret.Sprite())).graphics.beginFill(2).drawCircle(20, 20, 6).endFill();
    const frame = engine.captureSharedFrame({ width: 64, height: 64 });
    // The first sample shows at once; with one sample there is no time between frames yet.
    panel.sample({ now: 1000, frame, pendingFrames: 1, frames: 7, skipped: 2 });
    assert.equal(
      panel.element.textContent,
      'webgl2\nfps 0.0  longest 0.0 ms\ncommands 3  draws -  triangles 14\ngeometries 1  pages 1\npending 1  drawn 7  skipped 2'
    );
    assert.deepEqual([panel.element.style.left, panel.element.style.top], ['30px', '40px']);
    // Sixty frames a second for half a second, one of them late: the text changes when the interval has passed.
    for (let i = 1; i <= 29; i++)
      panel.sample({ now: 1000 + (i * 1000) / 60, pendingFrames: 0, frames: 7 + i, skipped: 2 });
    assert.match(panel.element.textContent, /^webgl2\nfps 0\.0/);
    // The Host's draw calls, when the game gives them: here two, a batch and the resolve to the canvas.
    panel.sample({ now: 1000 + (29 * 1000) / 60 + 40, frames: 37, skipped: 3, drawCalls: 2 });
    assert.deepEqual(panel.snapshot(), {
      fps: Math.round((10000 * 30) / ((29 * 1000) / 60 + 40)) / 10,
      longestFrameMs: 40,
      commands: 3,
      triangles: 14,
      geometries: 1,
      pages: 1,
      pendingFrames: 0,
      frames: 37,
      skipped: 3,
      drawCalls: 2
    });
    assert.match(
      panel.element.textContent,
      /^webgl2\nfps 57\.\d  longest 40\.0 ms\ncommands 3  draws 2  triangles 14\ngeometries 1  pages 1\npending 0  drawn 37  skipped 3$/
    );
    assert.ok(Object.isFrozen(panel.snapshot()));
  } finally {
    scope.dispose();
    await engine.dispose();
  }
  // What was not told shows a dash, and a panel without a label has no first line.
  const bare = createBrowserStatsPanel({ canvas });
  bare.sample({ now: 5 });
  assert.equal(
    bare.element.textContent,
    'fps 0.0  longest 0.0 ms\ncommands -  draws -  triangles -\ngeometries -  pages -\npending -  drawn -  skipped -'
  );
  // Disposed, it leaves the page and takes no more samples.
  bare.dispose();
  bare.dispose();
  bare.sample({ now: 9000 });
  assert.equal(body.children.length, 1);
  panel.dispose();
  assert.equal(body.children.length, 0);
});

test('BG03 what is not a panel or a sample is refused', () => {
  const { canvas } = page();
  for (const bad of [
    undefined,
    null,
    {},
    { canvas: {} },
    { canvas: { ...canvas, ownerDocument: {} } },
    { canvas, label: 5 },
    { canvas, intervalMs: 50 },
    { canvas, intervalMs: NaN }
  ])
    assert.throws(() => createBrowserStatsPanel(bad), coded('BROWSER_STATS_OPTIONS_INVALID'));
  const panel = createBrowserStatsPanel({ canvas });
  assert.throws(() => panel.sample(null), coded('BROWSER_STATS_OPTIONS_INVALID'));
  assert.throws(() => panel.sample({ now: NaN }), coded('BROWSER_STATS_OPTIONS_INVALID'));
  panel.dispose();
});

test('BG04 a strict consumer compiles against the entry with the calls a game makes, and misuses are refused', async () => {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/game.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

// Break caught: tell no one of an error the Engine can only report, such as the listener that ended pointer input.
test('BG05 an error the Engine reports is told as a failure of the loop is, and a warning is not', async () => {
  const { gameDiagnostics } = await import('../../packages/engine/dist/web/game/BrowserGame.js');
  const told = [],
    cause = new egret.EgretError('POINTER_INPUT_CALLBACK_FAILED');
  const handler = gameDiagnostics(error => told.push(error));
  handler({ code: 'POINTER_INPUT_HOST_FAILED', phase: 'engine', severity: 'error', cause });
  handler({ code: 'SOMETHING_SLOW', phase: 'engine', severity: 'warning', cause: new Error('slow') });
  handler({ code: 'ENGINE_CLOSE_FAILED', phase: 'engine', severity: 'error' });
  assert.equal(told.length, 2);
  assert.equal(told[0], cause);
  assert.ok(told[1] instanceof egret.EgretError && told[1].code === 'ENGINE_CLOSE_FAILED');
  // Without onError it goes to the page: reportError where there is one, else a promise that nothing handles.
  const page = [],
    before = globalThis.reportError;
  globalThis.reportError = error => page.push(error);
  try {
    gameDiagnostics(undefined)({ code: 'POINTER_INPUT_HOST_FAILED', phase: 'engine', severity: 'error', cause });
    gameDiagnostics(undefined)({ code: 'SOMETHING_SLOW', phase: 'engine', severity: 'warning' });
  } finally {
    globalThis.reportError = before;
  }
  assert.deepEqual(page, [cause]);
});

test('padHitArea contains a CSS square after parent scaling, reflection, rotation and canvas stretching', async t => {
  // The BrowserGame captures its PNG ports at startup. This geometry check never decodes an image.
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const { canvas } = glPorts();
  let css = { width: 200, height: 100 };
  canvas.getBoundingClientRect = () => css;
  const game = await createBrowserGame({
    canvas,
    width: 200,
    height: 100,
    backend: 'webgl2',
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  try {
    assert.equal(game.staticLayers, undefined, 'ordinary WebGL2 games do not opt into the cache');
    const parent = game.stage.addChild(game.scope.use(new egret.Sprite()));
    const icon = parent.addChild(game.scope.use(new egret.Sprite()));
    icon.graphics.beginFill(1).drawRect(0, 0, 8, 8).endFill();
    icon.touchEnabled = true;
    parent.x = 73;
    parent.y = 40;
    const area = () => game.padHitArea(icon, 44);
    assert.deepEqual(area(), { x: -18, y: -18, width: 44, height: 44 });
    parent.scaleX = parent.scaleY = 0.5;
    assert.deepEqual(area(), { x: -40, y: -40, width: 88, height: 88 });
    css = { width: 300, height: 85 };
    parent.scaleX = -0.6;
    parent.scaleY = 1.2;
    parent.rotation = -37;
    icon.rotation = 18;
    icon.skewX = 12;
    icon.anchorOffsetX = 2;
    const hit = area();
    const center = icon.localToGlobal(4, 4);
    for (const x of [-21, 21])
      for (const y of [-21, 21]) {
        assert.equal(game.stage.hitTest(center.x + (x * 200) / css.width, center.y + (y * 100) / css.height), icon);
      }
    assert.ok(hit.width >= 8 && hit.height >= 8);
    parent.scaleX = 0;
    assert.ok(Object.values(area()).every(Number.isFinite));
    assert.deepEqual(game.padHitArea(icon, 0), { x: 0, y: 0, width: 8, height: 8 });
  } finally {
    await game.dispose();
  }
});

test('opt-in static GPU background remains cached while normal stage geometry changes', async t => {
  // Existing BrowserGame test-owned page/GL ports. This establishes commands,
  // upload bytes and lifetime, not physical GPU pixels or timing.
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const ports = glPorts(),
    { canvas } = ports;
  canvas.getBoundingClientRect = () => ({ width: 128, height: 64 });
  const game = await createBrowserGame({
    canvas,
    width: 128,
    height: 64,
    pixelRatio: 1,
    backend: 'webgl2',
    autoStart: false,
    pointer: false,
    keyboard: false,
    staticLayers: true
  });
  try {
    const cache = game.staticLayers;
    assert.ok(cache);
    const background = game.stage.addChild(game.scope.use(new egret.Sprite()));
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 16; x++)
        background.graphics
          .beginFill((x + y) % 2 ? 0x995530 : 0x704620)
          .drawRect(x * 8, y * 16, 8, 16)
          .endFill();
    const source = game.engine.captureSharedFrame({
      width: 128,
      height: 64,
      clearColor: 0,
      clearAlpha: 0,
      outputAlpha: 'premultiplied'
    });
    assert.equal(source.commands.length, 64);
    const layer = cache.createLayer();
    const bakeStart = ports.events.length;
    await layer.update(source);
    const bake = ports.events.slice(bakeStart);
    const texture = bake.find(e => e[0] === 'framebufferTexture2D' && e[2] === ports.gl.COLOR_ATTACHMENT0 && e[4])?.[4];
    assert.ok(texture);
    assert.equal(layer.state, 'ready');
    assert.equal(cache.getStatus().residentBytes, 128 * 64 * 4);
    const actor = game.stage.addChild(game.scope.use(new egret.Sprite()));
    actor.graphics.beginFill(0xffcc88).drawRect(0, 0, 8, 8).endFill();
    actor.x = 16;
    const submitted = async () => {
      const start = ports.events.length,
        frame = game.drawFrame(game.frame);
      assert.ok(frame);
      await game.host.whenIdle();
      const events = ports.events.slice(start);
      const uploaded = events.filter(e => e[0] === 'bufferSubData').reduce((sum, e) => sum + e[3].byteLength, 0);
      return { frame, events, uploaded };
    };
    const direct = await submitted();
    assert.equal(direct.frame.commands.length, 65);
    game.stage.removeChild(background);
    const placement = { layer, x: 0, y: 0, width: 128, height: 64 };
    cache.setPlacements([placement]);
    placement.x = 999; // A set copies the caller's coordinates.
    const first = await submitted();
    actor.x = 32;
    cache.setPlacements([{ ...placement, x: -8 }]);
    const moved = await submitted();
    for (const cached of [first, moved]) {
      assert.equal(cached.frame.commands.length, 1);
      assert.ok(cached.uploaded < direct.uploaded, 'static geometry is not uploaded again');
      assert.ok(cached.events.some(e => e[0] === 'bindTexture' && e[2] === texture));
      assert.ok(!cached.events.some(e => e[0] === 'readPixels' || e[0] === 'texSubImage2D'));
    }
    t.diagnostic(
      `Ordinary frame commands 65 -> 1; bufferSubData bytes ${direct.uploaded} -> ${first.uploaded} / ${moved.uploaded}`
    );
    assert.throws(() => cache.setPlacements([{ ...placement, x: NaN }]), coded('BROWSER_GAME_OPTIONS_INVALID'));
    assert.throws(
      () => cache.setPlacements([{ ...placement, layer: { ...layer } }]),
      coded('BROWSER_GAME_OPTIONS_INVALID')
    );
    const stillPlaced = await submitted();
    assert.ok(
      stillPlaced.events.some(e => e[0] === 'bindTexture' && e[2] === texture),
      'refusal keeps the last valid placement'
    );
    cache.setPlacements([]);
    assert.equal((await submitted()).frame.commands.length, 1);
    layer.dispose();
    assert.equal(cache.getStatus().residentBytes, 0);
    const owned = cache.createLayer();
    await owned.update(source);
    await game.dispose();
    assert.equal(owned.state, 'disposed');
  } finally {
    await game.dispose();
  }
});

// Original 2 x 1 PNGs. What a game does with a file is under test here: the decoders are the test's own, and
// examples/play/verify-png-kinds.mjs shows real pictures in a browser. The caBX payload carries no credential assertion.
function pngPart(type, data = Buffer.alloc(0)) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length);
  chunk.write(type, 4, 4, 'ascii');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const pngHeader = (color, { width = 2, height = 1, depth = 8, interlace = 0 } = {}) => {
  const data = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, depth, color, 0, 0, interlace]);
  data.writeUInt32BE(width);
  data.writeUInt32BE(height, 4);
  return pngPart('IHDR', data);
};
const pngData = color =>
  pngPart('IDAT', deflateSync(Buffer.from(color === 2 ? [0, 255, 0, 0, 0, 255, 0] : [0, 255, 0, 0, 255, 0, 0, 0, 0])));
const manifest = pngPart('caBX', Buffer.from('sample'));
const srgb = pngPart('sRGB', Buffer.of(0));
const palette = [pngPart('PLTE', Buffer.from([255, 0, 0, 0, 255, 0])), pngPart('tRNS', Buffer.of(255, 9))];
const pngEnd = pngPart('IEND');
const picture = (color, ...before) =>
  Buffer.concat([pngSignature, pngHeader(color), ...before, pngData(color), pngEnd]);
const pictureOf = (color, header, ...before) =>
  Buffer.concat([pngSignature, pngHeader(color, header), ...before, pngData(color), pngEnd]);

test('the strict provider still refuses a PNG with a caBX chunk before decode', async () => {
  await runProvider(createBrowserTextureProvider, async (_provider, fixture) => {
    fixture.bytes = picture(6, srgb);
    await fixture.load();
    for (const other of [picture(6, srgb, manifest), picture(3, ...palette)]) {
      fixture.bytes = other;
      await assert.rejects(fixture.load(), coded('WEB_PNG_PROFILE_UNSUPPORTED'));
    }
    assert.equal(fixture.decodeCalls.length, 1);
  });
});

/**
 * A game whose pictures come from a loopback server, on a page with two decoders of the test's own: `strict` is asked
 * by the strict PNG provider, and `browser` records what is left to the browser and gives `browser.decode()`.
 */
async function pictureGame(t) {
  const strict = controlledFixture();
  const doc = page().document;
  const createElement = doc.createElement;
  const elements = [];
  doc.createElement = name => {
    elements.push(name);
    return name === 'canvas' ? strict.makeCanvas() : createElement(name);
  };
  const browser = {
    calls: [],
    bitmaps: [],
    drawn: [],
    pixels: new Uint8ClampedArray([9, 8, 7, 255, 6, 5, 4, 3]),
    async decode() {
      const bitmap = { width: 2, height: 1, closed: 0, close: () => bitmap.closed++ };
      browser.bitmaps.push(bitmap);
      return bitmap;
    }
  };
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap: strict.ports.decode.bind(strict.ports) },
    ImageBitmap: class {
      close() {
        this.closed++;
      }
    },
    createImageBitmap(...args) {
      browser.calls.push(args);
      return browser.decode();
    },
    OffscreenCanvas: class {
      constructor(width, height) {
        Object.assign(this, { width, height });
      }
      getContext() {
        return {
          drawImage: (...args) => browser.drawn.push(args),
          getImageData: () => ({ data: browser.pixels })
        };
      }
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const { createServer } = await import('node:http');
  let payload,
    sequence = 0;
  const server = createServer((_request, response) => response.end(payload));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { canvas } = glPorts();
  canvas.getBoundingClientRect = () => ({ width: 128, height: 64 });
  const game = await createBrowserGame({
    canvas,
    width: 128,
    height: 64,
    backend: 'webgl2',
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  t.after(async () => {
    await game.dispose();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  return {
    game,
    strict,
    browser,
    elements,
    /** Serves the bytes at an address of their own. */
    at(bytes) {
      payload = bytes;
      return 'http://127.0.0.1:' + server.address().port + '/pixels.bin?' + ++sequence;
    },
    /** The bytes are refused with this code, before either decoder is asked unless `decoded` says otherwise. */
    async refused(bytes, code, decoded = 0) {
      const asked = strict.decodeCalls.length + browser.calls.length;
      let cause;
      await assert.rejects(game.loadTexture(this.at(bytes)), error => {
        assert.equal(error.code, 'ASSET_LOAD_FAILED');
        cause = error.cause;
        assert.equal(cause?.code, code);
        return true;
      });
      assert.equal(strict.decodeCalls.length + browser.calls.length, asked + decoded);
      return cause;
    }
  };
}

test('a game reads 8-bit RGB and RGBA strictly and leaves every other intact PNG to the browser, as it is', async t => {
  const { game, strict, browser, at } = await pictureGame(t);
  const load = async bytes => {
    const url = at(bytes);
    const [first, second] = await Promise.all([game.loadTexture(url), game.loadTexture(url)]);
    assert.equal(first.value, second.value);
    return first.value;
  };
  for (const bytes of [picture(6), picture(2, srgb), picture(6, srgb, pngPart('gAMA', Buffer.of(0, 0, 177, 143)))]) {
    const asked = strict.decodeCalls.length;
    await load(bytes);
    assert.equal(strict.decodeCalls.length, asked + 1);
    assert.deepEqual(Buffer.from(await strict.decodeCalls.at(-1).blob.arrayBuffer()), bytes);
    assert.equal(strict.bitmaps.at(-1).closed, 1);
    assert.deepEqual(strict.canvases.at(-1).resets, ['width', 'height']);
  }
  assert.equal(browser.calls.length, 0);

  const read = strict.decodeCalls.length,
    late = Buffer.concat([pngSignature, pngHeader(6), pngData(6), manifest, pngEnd]),
    empty = Array(1020).fill(pngPart('IDAT')),
    // 8 MiB with its caBX chunk.
    room = Buffer.alloc(8 * 1024 * 1024 - picture(6).length - 12);
  for (const bytes of [
    ...[1, 2, 4, 8].map(depth => pictureOf(3, { depth }, ...palette)),
    pictureOf(3, { interlace: 1 }, ...palette),
    ...[1, 2, 4, 8, 16].map(depth => pictureOf(0, { depth })),
    ...[2, 4, 6].map(color => pictureOf(color, { depth: 16 })),
    pictureOf(4, {}),
    pictureOf(6, { interlace: 1 }),
    picture(2, pngPart('tRNS', Buffer.alloc(6))),
    picture(6, pngPart('iCCP', Buffer.from('p'))),
    picture(6, pngPart('gAMA', Buffer.of(0, 0, 177, 143))),
    picture(6, srgb, pngPart('gAMA', Buffer.of(0, 1, 134, 160))),
    picture(6, pngPart('sRGB', Buffer.of(4))),
    picture(6, pngPart('tEXt', Buffer.from('a')), pngPart('iTXt', Buffer.from('b')), pngPart('pHYs', Buffer.alloc(9))),
    picture(6, pngPart('acTL', Buffer.alloc(8))),
    picture(2, manifest, srgb),
    picture(6, srgb, manifest, manifest),
    picture(6, pngPart('caBX')),
    late,
    picture(6, manifest, ...empty),
    picture(6, pngPart('caBX', room))
  ]) {
    const asked = browser.calls.length;
    const texture = await load(bytes);
    assert.equal(browser.calls.length, asked + 1);
    const call = browser.calls.at(-1);
    assert.equal(
      call.length,
      1,
      'no option of decoding: the browser turns an embedded profile into sRGB, as it does for an <img>'
    );
    assert.ok(Buffer.from(await call[0].arrayBuffer()).equals(bytes));
    assert.deepEqual(browser.drawn.at(-1), [browser.bitmaps.at(-1), 0, 0, 2, 1]);
    assert.deepEqual([...egret.copyImageData2DPixels(texture.imageData)], [...browser.pixels]);
    assert.equal(browser.bitmaps.at(-1).closed, 1);
  }
  assert.equal(strict.decodeCalls.length, read);
});

test('a game refuses a damaged PNG of any kind, and one too large by its header, before a decoder sees it', async t => {
  const pictures = await pictureGame(t);
  const bad = 'WEB_PNG_STRUCTURE_INVALID';
  const flipped = chunk => {
    const copy = Buffer.from(chunk);
    copy[copy.length - 1] ^= 1;
    return copy;
  };
  for (const chunks of [
    [pngHeader(6), manifest, srgb, pngData(6), pngEnd],
    [pngHeader(3), ...palette, pngPart('tEXt', Buffer.from('a')), pngData(3), pngEnd]
  ]) {
    const whole = Buffer.concat([pngSignature, ...chunks]);
    for (const target of chunks)
      await pictures.refused(Buffer.concat([pngSignature, ...chunks.map(c => (c === target ? flipped(c) : c))]), bad);
    for (const target of [chunks[0], chunks.at(-2), chunks.at(-1)])
      await pictures.refused(Buffer.concat([pngSignature, ...chunks.filter(c => c !== target)]), bad);
    for (const end of [-1, -13, 40]) await pictures.refused(whole.subarray(0, end), bad);
    await pictures.refused(Buffer.concat([whole, Buffer.of(0)]), bad);
    const signature = Buffer.from(whole);
    signature[7] ^= 1;
    await pictures.refused(signature, bad);
  }
  await pictures.refused(picture(6, srgb, manifest, srgb), bad);
  await pictures.refused(picture(6, pngPart('IDAT'), manifest), bad);

  const limit = 'WEB_PNG_INPUT_LIMIT';
  await pictures.refused(pictureOf(3, { width: 4097 }, ...palette), limit);
  await pictures.refused(pictureOf(3, { width: 4097, height: 2048 }, ...palette), limit);
  await pictures.refused(pictureOf(3, { width: 0x7fffffff, height: 0x7fffffff, depth: 1 }, ...palette), limit);
  await pictures.refused(picture(6, manifest, ...Array(1021).fill(pngPart('IDAT'))), limit);
  await pictures.refused(picture(6, pngPart('caBX', Buffer.alloc(8 * 1024 * 1024 - picture(6).length - 11))), limit);
});

test('a PNG the browser cannot decode is refused, and one that comes after its game has ended is let go', async t => {
  const pictures = await pictureGame(t);
  const { game, browser, elements } = pictures,
    decode = browser.decode,
    broken = new Error('no zlib stream');
  browser.decode = async () => {
    throw broken;
  };
  const cause = await pictures.refused(picture(3, ...palette), 'WEB_PNG_DECODE_FAILED', 1);
  assert.equal(cause.cause, broken);
  assert.ok(!elements.includes('img'), 'an <img> would show the picture blank, or half of it');

  let open;
  browser.decode = () => new Promise(resolve => (open = resolve));
  const pending = game.loadTexture(pictures.at(picture(3, ...palette)));
  const outcome = pending.then(
    () => assert.fail('the game has ended'),
    error => error
  );
  await until(() => open !== undefined);
  const disposed = game.dispose();
  open(await decode());
  await disposed;
  assert.ok(await outcome);
  assert.equal(browser.bitmaps.at(-1).closed, 1);
});

test('game image jobs wait in a bounded FIFO and canceled waiting work does not reach the transport', async t => {
  // Test-owned page/GL ports as in the geometry case above. A genuine loopback HTTP server holds
  // replies, testing admission and scope cancellation rather than claiming native image decoding.
  const { createServer } = await import('node:http');
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const received = [],
    server = createServer((request, response) => received.push({ url: request.url, response }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const { canvas } = glPorts();
  canvas.getBoundingClientRect = () => ({ width: 128, height: 64 });
  const game = await createBrowserGame({
    canvas,
    width: 128,
    height: 64,
    backend: 'webgl2',
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  const observed = path =>
    game.loadTexture(url + path).then(
      value => ({ value }),
      error => ({ error })
    );
  const until = async predicate => {
    const deadline = Date.now() + 8000;
    while (!predicate()) {
      if (Date.now() > deadline) assert.fail('image job transport did not settle');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const refuse = item => {
    item.response.writeHead(404);
    item.response.end();
  };
  try {
    const first = Array.from({ length: 6 }, (_, i) => observed('/first-' + i));
    await until(() => received.length === 4);
    assert.equal(received.length, 4);
    refuse(received[0]);
    await until(() => received.length === 5);
    assert.equal(received[4].url, '/first-4');
    refuse(received[1]);
    await until(() => received.length === 6);
    assert.equal(received[5].url, '/first-5');
    for (const item of received.slice(2)) refuse(item);
    for (const outcome of await Promise.all(first)) {
      assert.equal(outcome.error?.cause?.code, 'WEB_PNG_READ_FAILED');
    }
    received.length = 0;
    const work = Array.from({ length: 260 }, (_, i) => observed('/held-' + i));
    await until(() => received.length === 4);
    const overflow = await observed('/overflow');
    assert.equal(overflow.error?.cause?.code, 'WEB_PNG_JOB_LIMIT');
    // Closing the owner abandons the queued requests without creating any more fetches;
    // the active abortable HTTP requests still settle through the underlying operation.
    const disposed = game.dispose();
    const canceled = await Promise.all(work);
    assert.equal(canceled.length, 260);
    for (const outcome of canceled) {
      assert.ok(outcome.error, 'closing cancels every admitted acquisition');
      assert.notEqual(outcome.error?.cause?.code, 'WEB_PNG_JOB_LIMIT', 'all 256 waiting slots were admitted');
    }
    await disposed;
    assert.equal(received.length, 4);
  } finally {
    await game.dispose();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('BrowserGame afterFrame follows submission and retained display turns exactly once', async t => {
  const doc = page().document,
    calls = [],
    samples = [];
  let requested;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    },
    requestAnimationFrame: callback => {
      assert.equal(requested, undefined);
      requested = callback;
      return 1;
    },
    cancelAnimationFrame: () => {
      requested = undefined;
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const { canvas } = glPorts();
  canvas.getBoundingClientRect = () => ({ width: 128, height: 64 });
  const options = {
    canvas,
    width: 128,
    height: 64,
    pixelRatio: 1,
    backend: 'webgl2',
    pointer: false,
    keyboard: false,
    autoStart: false
  };
  await assert.rejects(createBrowserGame({ ...options, afterFrame: 1 }), coded('BROWSER_GAME_OPTIONS_INVALID'));
  const game = await createBrowserGame({
    ...options,
    renderMode: 'on-demand',
    measureSharedFrames: true,
    update: () => calls.push('update'),
    beforeRender: () => calls.push('before'),
    afterFrame() {
      assert.equal(requested, undefined);
      calls.push('after');
    },
    onFrameTiming: s => samples.push(s)
  });
  try {
    game.stage.addChild(game.scope.use(new egret.Sprite())).graphics.beginFill(1).drawRect(0, 0, 8, 8).endFill();
    game.loop.start();
    for (const time of [0, 16, 32]) {
      const callback = requested;
      assert.equal(typeof callback, 'function');
      requested = undefined;
      callback(time);
    }
    assert.equal(samples.length, 3);
    assert.equal(samples[0].outcome, 'submitted');
    assert.ok(samples.some(s => s.outcome === 'retained'));
    const preparation = samples[0].preparation;
    assert.equal(preparation, game.getFrameUsage().preparation);
    assert.equal(preparation, game.host.observeSharedPreparation?.()());
    assert.ok(Object.isFrozen(preparation));
    assert.equal(preparation.cacheMissAbsent, 1);
    assert.equal(preparation.rebuiltVertices, 6);
    assert.equal(preparation.batches, 1);
    assert.ok(samples.filter(s => s.outcome !== 'submitted').every(s => !('preparation' in s)));
    const { createFrameTrace3D } = await import('@egret/engine/webgl2/world3d');
    const trace = createFrameTrace3D();
    for (const sample of samples) trace.record({ frameMs: sample.renderMs, ...sample.preparation });
    const { frames } = trace.report();
    for (const [key, count] of Object.entries(preparation)) assert.equal(frames[0][key], count);
    assert.equal('cacheHits' in frames[1], false);
    assert.ok(samples.every(s => Number.isFinite(s.afterFrameMs) && s.afterFrameMs >= 0));
    assert.equal(calls.filter(x => x === 'after').length, 3);
    assert.deepEqual(calls.slice(0, 3), ['update', 'before', 'after']);
  } finally {
    await game.dispose();
  }
});
test('BrowserGame only retains the WebGL2 drawing buffer on demand in WebKit', async t => {
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    },
    navigator: { userAgent: '' }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  for (const [userAgent, renderMode, preserveDrawingBuffer] of [
    ['Mozilla/5.0 AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 'on-demand', true],
    ['Mozilla/5.0 AppleWebKit/605.1.15 CriOS/147.0 Mobile Safari/604.1', 'on-demand', true],
    ['Mozilla/5.0 AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 'continuous', false],
    ['Mozilla/5.0 AppleWebKit/537.36 Chrome/147.0 Safari/537.36', 'on-demand', false],
    ['Mozilla/5.0 Gecko/20100101 Firefox/147.0', 'on-demand', false]
  ]) {
    globals.navigator.userAgent = userAgent;
    const ports = glPorts({ attributes: { preserveDrawingBuffer } });
    ports.canvas.getBoundingClientRect = () => ({ width: 128, height: 64 });
    const game = await createBrowserGame({
      canvas: ports.canvas,
      width: 128,
      height: 64,
      pixelRatio: 1,
      backend: 'webgl2',
      pointer: false,
      keyboard: false,
      autoStart: false,
      renderMode
    });
    try {
      assert.equal(ports.events.find(row => row[0] === 'getContext')[2].preserveDrawingBuffer, preserveDrawingBuffer);
    } finally {
      await game.dispose();
    }
    assert.equal(ports.live().length, 0);
  }
});

test('native static Graphics authenticates detached scope ownership without changing the live Stage', async t => {
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const { canvas } = glPorts();
  canvas.getBoundingClientRect = () => ({ width: 64, height: 48 });
  const game = await createBrowserGame({
    canvas,
    width: 64,
    height: 48,
    backend: 'webgl2',
    pixelRatio: 1,
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  const other = await egret.createEngine({ host: host().adapter }),
    elsewhere = other.createScope(),
    scope = game.engine.createScope();
  try {
    const live = game.stage.addChild(scope.use(new egret.Sprite()));
    live.graphics.beginFill(0xff0000).drawRect(0, 0, 10, 10).endFill();
    const root = scope.use(new egret.Sprite());
    root.x = 3;
    root.graphics.beginFill(0x008800).drawRect(0, 0, 8, 8).endFill();
    const curve = root.addChild(scope.use(new egret.Sprite()));
    curve.graphics.beginFill(0xffffff).drawCircle(6, 6, 3).endFill();
    const options = { width: 32, height: 24 };
    const cached = await game.textureFromStaticGraphics(root, options);
    const pixels = egret.copyImageData2DPixels(cached.value.imageData);
    const at = (x, y) => [...pixels.subarray(4 * (y * 32 + x), 4 * (y * 32 + x) + 4)];
    assert.deepEqual(at(0, 0), [0, 0, 0, 0], 'live Stage red is not captured');
    assert.deepEqual(at(4, 2), [0, 136, 0, 255], 'detached root transform is included');
    assert.deepEqual(at(9, 6), [255, 255, 255, 255], 'nested geometry is captured');
    assert.equal(root.parent, undefined);
    assert.deepEqual(
      game.engine.captureSharedFrame(options).commands.map(c => c.fillColor),
      [0xff0000]
    );
    root.x = 12;
    assert.deepEqual(egret.copyImageData2DPixels(cached.value.imageData), pixels, 'texture is an independent snapshot');
    for (const invalid of [live, game.stage, {}, undefined])
      await assert.rejects(game.textureFromStaticGraphics(invalid, options), coded('FRAME_STAGE_INVALID'));
    await assert.rejects(
      game.textureFromStaticGraphics(elsewhere.use(new egret.Sprite()), options),
      coded('ENGINE_MISMATCH')
    );
    await assert.rejects(game.textureFromStaticGraphics(new egret.Sprite(), options), coded('ENGINE_MISMATCH'));
    curve.dispose();
    root.dispose();
    await assert.rejects(game.textureFromStaticGraphics(root, options));
    cached.release();
  } finally {
    scope.dispose();
    elsewhere.dispose();
    await game.dispose();
    await other.dispose();
  }
});

test('native static solid Graphics bake returns owned texture pixels and composes as an ordinary clipped bitmap', async t => {
  // The same public BrowserGame and test-owned GL ports as the existing adapter tests.
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const ports = glPorts(),
    { canvas } = ports;
  canvas.getBoundingClientRect = () => ({ width: 64, height: 48 });
  const game = await createBrowserGame({
    canvas,
    width: 64,
    height: 48,
    backend: 'webgl2',
    pixelRatio: 1,
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  const authored = game.engine.createScope();
  try {
    const root = authored.use(new egret.Sprite());
    root.graphics.beginFill(0xff0000, 0.5).drawRect(0, 0, 18, 18).endFill();
    const child = root.addChild(authored.use(new egret.Sprite()));
    child.x = 8;
    child.y = 6;
    child.clipRect = { x: 0, y: 0, width: 8, height: 8 };
    child.graphics.beginFill(0x0000ff).moveTo(0, 0).lineTo(12, 0).lineTo(0, 12).lineTo(0, 0).endFill();
    const lease = await game.textureFromStaticGraphics(root, { width: 32, height: 24, density: 2 });
    const image = lease.value.imageData;
    assert.deepEqual([image.width, image.height], [64, 48]);
    const pixels = egret.copyImageData2DPixels(image);
    const at = (x, y) => [...pixels.subarray(4 * (y * 64 + x), 4 * (y * 64 + x) + 4)];
    assert.deepEqual(at(4, 4), [255, 0, 0, 128]);
    assert.deepEqual(at(19, 15), [0, 0, 255, 255]);
    assert.deepEqual(at(34, 13), [255, 0, 0, 128], 'child clip prevents blue paint');
    assert.deepEqual(at(60, 40), [0, 0, 0, 0]);
    assert.equal(root.parent, undefined);
    const panel = game.stage.addChild(game.scope.use(new egret.Sprite()));
    panel.x = 4;
    panel.y = 8;
    panel.clipRect = { x: 0, y: 0, width: 20, height: 15 };
    const bitmap = panel.addChild(game.scope.use(new egret.Bitmap(lease)));
    bitmap.scaleX = bitmap.scaleY = 0.5;
    const frame = game.engine.captureSharedFrame(game.frame);
    const draws = frame.commands.filter(command => command.kind !== 'barrier');
    assert.equal(draws.length, 1);
    assert.equal(draws[0].kind, 'image');
    assert.ok(draws[0].clips.length > 0);
    assert.ok(game.drawFrame(game.frame));
    await game.host.whenIdle();
    root.graphics.clear();
    assert.deepEqual(egret.copyImageData2DPixels(lease.value.imageData), pixels);
    authored.dispose();
    assert.deepEqual(
      egret.copyImageData2DPixels(lease.value.imageData),
      pixels,
      'texture owns snapshot, not source tree'
    );
    panel.dispose();
    lease.release();
    assert.throws(() => lease.value, coded('ASSET_LEASE_RELEASED'));
  } finally {
    if (authored.state === 'open') authored.dispose();
    await game.dispose();
  }
});

test('native static Graphics bake refuses unsupported blend/effects/textures and bounded excessive work before return', async t => {
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const { canvas } = glPorts();
  canvas.getBoundingClientRect = () => ({ width: 64, height: 48 });
  const game = await createBrowserGame({
    canvas,
    width: 64,
    height: 48,
    backend: 'webgl2',
    pixelRatio: 1,
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  try {
    const root = game.scope.use(new egret.Sprite());
    root.graphics.beginFill(0xffffff).drawRect(0, 0, 64, 48).endFill();
    const opts = { width: 64, height: 48, density: 1 };
    await assert.rejects(
      game.textureFromStaticGraphics(root, { ...opts, density: 0 }),
      coded('STATIC_GRAPHICS_OPTIONS_INVALID')
    );
    await assert.rejects(
      game.textureFromStaticGraphics(root, { width: 4096, height: 4096 }),
      coded('STATIC_GRAPHICS_BUDGET')
    );
    await assert.rejects(
      game.textureFromStaticGraphics(root, { width: Number.MIN_VALUE, height: 1, density: 0.25 }),
      coded('STATIC_GRAPHICS_BUDGET')
    );
    root.blendMode = 'multiply';
    await assert.rejects(game.textureFromStaticGraphics(root, opts), coded('STATIC_GRAPHICS_UNSUPPORTED'));
    root.blendMode = 'normal';
    root.renderEffect = { blurRadius: 3 };
    await assert.rejects(game.textureFromStaticGraphics(root, opts), coded('STATIC_GRAPHICS_UNSUPPORTED'));
    root.renderEffect = undefined;
    const img = await game.textureFromPixels(1, 1, new Uint8Array([255, 255, 255, 255]));
    root.addChild(game.scope.use(new egret.Bitmap(img)));
    await assert.rejects(game.textureFromStaticGraphics(root, opts), coded('STATIC_GRAPHICS_UNSUPPORTED'));
    root.dispose();
    img.release();
    const good = game.scope.use(new egret.Sprite());
    good.graphics.beginFill(0x117799).drawRect(0, 0, 64, 48).endFill();
    const valid = await game.textureFromStaticGraphics(good, opts);
    assert.deepEqual([...egret.copyImageData2DPixels(valid.value.imageData).slice(0, 4)], [17, 119, 153, 255]);
    valid.release();
  } finally {
    await game.dispose();
  }
});

test('native static Graphics bake admits one request, cancels without a lease, and accepts a fresh different-density rebuild', async t => {
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const { canvas } = glPorts({ workingEncoding: 9729 });
  canvas.getBoundingClientRect = () => ({ width: 64, height: 48 });
  const game = await createBrowserGame({
    canvas,
    width: 64,
    height: 48,
    backend: 'webgl2',
    pixelRatio: 1,
    blendSpace: 'srgb',
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  try {
    const root = game.scope.use(new egret.Sprite());
    root.graphics.beginFill(0xffffff, 0.5).drawRect(0, 0, 400, 400).endFill();
    root.graphics.beginFill(0xff0000, 0.5).drawRect(0, 0, 400, 400).endFill();
    const abort = new AbortController();
    const pending = game.textureFromStaticGraphics(root, { width: 400, height: 400, density: 2, signal: abort.signal });
    await assert.rejects(
      game.textureFromStaticGraphics(root, { width: 400, height: 400 }),
      coded('STATIC_GRAPHICS_PENDING')
    );
    abort.abort();
    await assert.rejects(pending, coded('STATIC_GRAPHICS_CANCELED'));
    const old = await game.textureFromStaticGraphics(root, { width: 16, height: 12, density: 1 });
    // Source-over in the selected sRGB code space: 0.5 red over 0.5 white.
    const rgba = [...egret.copyImageData2DPixels(old.value.imageData).slice(0, 4)];
    assert.deepEqual(rgba, [255, 85, 85, 191]);
    root.graphics.clear().beginFill(0x0033ff).drawRect(0, 0, 12, 10).endFill();
    const replacement = await game.textureFromStaticGraphics(root, { width: 16, height: 12, density: 1.5 });
    assert.deepEqual([replacement.value.imageData.width, replacement.value.imageData.height], [24, 18]);
    assert.deepEqual([...egret.copyImageData2DPixels(replacement.value.imageData).slice(0, 4)], [0, 51, 255, 255]);
    assert.deepEqual([...egret.copyImageData2DPixels(old.value.imageData).slice(0, 4)], rgba);
    old.release();
    replacement.release();
    const closing = game.textureFromStaticGraphics(root, { width: 400, height: 400, density: 2 });
    const revoked = assert.rejects(closing, coded('STATIC_GRAPHICS_CANCELED'));
    await game.dispose();
    await revoked;
  } finally {
    await game.dispose();
  }
});

test('createBrowserGame forwards webgl2Sampling hardware policy to the WebGL2 Host', async t => {
  const doc = page().document;
  const globals = {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const f = glPorts();
  f.canvas.getBoundingClientRect = () => ({ width: 64, height: 48 });
  const game = await createBrowserGame({
    canvas: f.canvas,
    width: 64,
    height: 48,
    backend: 'webgl2',
    webgl2Sampling: 'hardware',
    pixelRatio: 1,
    autoStart: false,
    pointer: false,
    keyboard: false
  });
  try {
    const programs = f.events.filter(row => row[0] === 'linkProgram').map(row => row[1]);
    const sampled = programs.map(p => p.shaders[1].source).filter(src => /pageOfRegion/.test(src));
    assert.equal(sampled.length, 2);
    for (const src of sampled) assert.match(src, /textureLod\(/);
  } finally {
    await game.dispose();
  }
});

// The start of a game on the backend it can draw with, a lost context or device, and a holder with no size. The
// stand-ins are the test's own objects under the global names the cases above give them; examples/starter/verify.mjs
// and a real browser give the native behaviour.

/** Puts test-owned stand-ins under global names for one test, and puts back what was there after it. */
function stand(t, globals) {
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    );
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
}
/** What a game reads of the page as it starts, as the cases above give it. */
function gamePage() {
  const doc = page().document;
  return {
    document: doc,
    window: { document: doc, createImageBitmap() {} },
    ImageBitmap: class {
      close() {}
    }
  };
}
const quietGame = { width: 128, height: 64, pixelRatio: 1, autoStart: false, pointer: false, keyboard: false };
/** How often the canvas was asked for a context of a kind. */
const asked = (events, kind) => events.filter(row => row[0] === 'getContext' && row[1] === kind).length;
/** A WebGL2 canvas of the GL ports that the page has laid out. */
function glCanvas() {
  const ports = glPorts();
  ports.canvas.getBoundingClientRect = () => ({ width: 128, height: 64 });
  return ports;
}

test('BG06 with backend auto, a navigator.gpu that throws when read gives a WebGL2 game and a warning', async t => {
  const failure = new Error('navigator.gpu is not readable here');
  stand(t, {
    ...gamePage(),
    navigator: {
      userAgent: '',
      get gpu() {
        throw failure;
      }
    }
  });
  const ports = glCanvas(),
    warnings = [];
  const game = await createBrowserGame({ ...quietGame, canvas: ports.canvas, onWarning: w => warnings.push(w) });
  try {
    assert.equal(game.backend, 'webgl2');
    assert.equal(asked(ports.events, 'webgpu'), 0);
    assert.deepEqual(
      warnings.map(w => [w.code, w.cause]),
      [['BACKEND_FALLBACK', failure]]
    );
    assert.match(warnings[0].message, /WebGPU could not be used here, so the game draws with WebGL2: reading/);
  } finally {
    await game.dispose();
  }
});

test('BG07 with backend auto, an adapter that never comes is waited for three seconds, then WebGL2 draws', {
  timeout: 20000
}, async t => {
  stand(t, { ...gamePage(), navigator: { userAgent: '', gpu: { requestAdapter: () => new Promise(() => {}) } } });
  const ports = glCanvas(),
    warnings = [],
    started = performance.now();
  const game = await createBrowserGame({ ...quietGame, canvas: ports.canvas, onWarning: w => warnings.push(w) });
  const waited = performance.now() - started;
  try {
    assert.equal(game.backend, 'webgl2');
    assert.ok(waited >= 2900 && waited < 10000, 'waited ' + waited + ' ms');
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].code, 'BACKEND_FALLBACK');
    assert.equal('cause' in warnings[0], false);
    assert.match(warnings[0].message, /no adapter and device within 3000 ms/);
    assert.equal(game.getStartupTiming().backendSelectMs >= 2900, true);
  } finally {
    await game.dispose();
  }
});

test('BG08 with backend auto, a device the browser refuses gives WebGL2 before the canvas is asked for WebGPU', async t => {
  const refusal = new Error('device refused');
  let adapters = 0;
  stand(t, {
    ...gamePage(),
    navigator: {
      userAgent: '',
      gpu: {
        getPreferredCanvasFormat: () => 'bgra8unorm',
        requestAdapter() {
          adapters++;
          return Promise.resolve({ requestDevice: () => Promise.reject(refusal) });
        }
      }
    }
  });
  const ports = glCanvas(),
    warnings = [];
  const game = await createBrowserGame({ ...quietGame, canvas: ports.canvas, onWarning: w => warnings.push(w) });
  try {
    assert.equal(game.backend, 'webgl2');
    assert.equal(adapters, 1, 'the Host never asked for an adapter of its own');
    assert.deepEqual([asked(ports.events, 'webgpu'), asked(ports.events, 'webgl2')], [0, 1]);
    assert.deepEqual(
      warnings.map(w => [w.code, w.cause]),
      [['BACKEND_FALLBACK', refusal]]
    );
  } finally {
    await game.dispose();
  }
});

// An adapter can give out a device whose reported limits cannot run a shared frame.
// The probe must release it before the page gives its one canvas to either backend.
for (const [key, problem] of [
  ['maxTextureDimension2D', 'missing'],
  ['maxBufferSize', 'missing'],
  ['maxVertexBuffers', 'missing'],
  ['maxVertexAttributes', 'missing'],
  ['maxVertexBufferArrayStride', 'missing'],
  ['maxColorAttachments', 'missing'],
  ['maxColorAttachmentBytesPerSample', 'missing'],
  ['maxBindGroups', 'missing'],
  ['maxBindingsPerBindGroup', 'missing'],
  ['maxSampledTexturesPerShaderStage', 'missing'],
  ['maxSamplersPerShaderStage', 'missing'],
  ['maxUniformBuffersPerShaderStage', 'missing'],
  ['maxUniformBufferBindingSize', 'missing'],
  ['maxBindGroupsPlusVertexBuffers', 'missing'],
  ['maxInterStageShaderVariables', 'missing'],
  ['maxBufferSize', 'zero'],
  ['maxColorAttachments', 'fractional'],
  ['maxTextureDimension2D', 'unsafe'],
  ['maxUniformBufferBindingSize', 'too small'],
  ['maxColorAttachmentBytesPerSample', 'throwing getter']
]) {
  test('BG08b auto falls back before binding the canvas for ' + key + ' (' + problem + ')', async t => {
    const limits = await withPorts(async f => ({ ...f.limits }));
    if (problem === 'missing') delete limits[key];
    else if (problem === 'too small') limits[key]--;
    else if (problem === 'zero') limits[key] = 0;
    else if (problem === 'fractional') limits[key] += 0.5;
    else if (problem === 'unsafe') limits[key] = Number.MAX_SAFE_INTEGER + 1;
    else
      Object.defineProperty(limits, key, {
        get() {
          throw new Error('unreadable device property');
        }
      });

    const ports = glCanvas(),
      warnings = [],
      errors = [],
      released = [];
    let adapters = 0;
    class GPUDevice {
      get limits() {
        return limits;
      }
      get lost() {
        return new Promise(() => {});
      }
      destroy() {
        released.push([this === device, asked(ports.events, 'webgpu'), asked(ports.events, 'webgl2')]);
      }
    }
    const device = new GPUDevice();
    stand(t, {
      ...gamePage(),
      GPUDevice,
      navigator: {
        userAgent: '',
        gpu: {
          getPreferredCanvasFormat: () => 'bgra8unorm',
          async requestAdapter() {
            adapters++;
            return { requestDevice: async () => device };
          }
        }
      }
    });
    const game = await createBrowserGame({
      ...quietGame,
      canvas: ports.canvas,
      onWarning: warning => warnings.push(warning),
      onError: error => errors.push(error)
    });
    try {
      assert.equal(game.backend, 'webgl2');
      assert.equal(adapters, 1);
      assert.deepEqual([asked(ports.events, 'webgpu'), asked(ports.events, 'webgl2')], [0, 1]);
      assert.deepEqual(
        warnings.map(w => w.code),
        ['BACKEND_FALLBACK']
      );
      assert.ok(
        [warnings[0].message, warnings[0].cause?.message].some(message => message?.includes(key)),
        key
      );
      game.stage.addChild(game.scope.use(new egret.Sprite())).graphics.beginFill(1).drawRect(0, 0, 8, 8).endFill();
      assert.ok(game.drawFrame(game.frame));
    } finally {
      await game.dispose();
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(released, [[true, 0, 0]]);
  });
}

test('BG08c play reaches setup once with an incomplete device and retains the original canvas', async t => {
  const { play } = await import('@egret/engine/play');
  const limits = await withPorts(async f => ({ ...f.limits }));
  delete limits.maxBindGroupsPlusVertexBuffers;
  const ports = glPorts({ workingEncoding: 0x2601 });
  const page = laidOutPage({ ports, width: 390, height: 844, empty: true });
  let released = 0,
    setups = 0;
  const warnings = [];
  stand(t, {
    ...page.globals,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    navigator: {
      userAgent: '',
      gpu: {
        requestAdapter: async () => ({
          requestDevice: async () => ({
            limits,
            destroy() {
              released++;
            }
          })
        })
      }
    }
  });
  const game = await play({
    width: 720,
    height: 1280,
    audio: false,
    parent: page.holder,
    onWarning: warning => warnings.push(warning),
    setup() {
      setups++;
    }
  });
  try {
    assert.equal(game.browser.backend, 'webgl2');
    assert.equal(setups, 1);
    assert.equal(released, 1);
    assert.deepEqual([asked(ports.events, 'webgpu'), asked(ports.events, 'webgl2')], [0, 1]);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].code, 'BACKEND_FALLBACK');
    assert.match(warnings[0].cause.message, /maxBindGroupsPlusVertexBuffers/);
  } finally {
    await game.dispose();
  }
});

test('BG09 with backend auto, a WebGPU Host that fails before it takes the canvas leaves it to WebGL2', async t => {
  const limits = await withPorts(async f => ({ ...f.limits }));
  let destroyed = 0;
  stand(t, {
    ...gamePage(),
    navigator: {
      userAgent: '',
      gpu: {
        // A format the shared Host does not draw to: it refuses before it asks the canvas for a context.
        getPreferredCanvasFormat: () => 'rgba16float',
        requestAdapter: () =>
          Promise.resolve({
            requestDevice: () =>
              Promise.resolve({
                limits,
                destroy() {
                  destroyed++;
                }
              })
          })
      }
    }
  });
  const ports = glCanvas(),
    warnings = [],
    errors = [];
  const game = await createBrowserGame({
    ...quietGame,
    canvas: ports.canvas,
    onWarning: w => warnings.push(w),
    onError: error => errors.push(error)
  });
  try {
    assert.equal(game.backend, 'webgl2');
    assert.deepEqual(errors, [], 'the WebGPU Host that fell back is not told as an error');
    assert.equal(destroyed, 1, 'the device that showed WebGPU works is destroyed again');
    assert.deepEqual([asked(ports.events, 'webgpu'), asked(ports.events, 'webgl2')], [0, 1]);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].code, 'BACKEND_FALLBACK');
    assert.equal(warnings[0].cause.code, 'ENGINE_START_FAILED');
    assert.equal(warnings[0].cause.cause.code, 'WEBGPU_FORMAT_UNSUPPORTED');
    // The game draws on the canvas it was given.
    game.stage.addChild(game.scope.use(new egret.Sprite())).graphics.beginFill(1).drawRect(0, 0, 8, 8).endFill();
    assert.ok(game.drawFrame(game.frame));
  } finally {
    await game.dispose();
  }
});

test('BG10 an explicit backend webgpu still fails loudly, with nothing tried in its place', async t => {
  const failure = new Error('navigator.gpu is not readable here');
  stand(t, {
    ...gamePage(),
    navigator: {
      userAgent: '',
      get gpu() {
        throw failure;
      }
    }
  });
  const ports = glCanvas(),
    warnings = [];
  await assert.rejects(
    createBrowserGame({ ...quietGame, canvas: ports.canvas, backend: 'webgpu', onWarning: w => warnings.push(w) }),
    error => error.code === 'ENGINE_START_FAILED' && error.cause?.code === 'WEBGPU_UNAVAILABLE'
  );
  assert.deepEqual(warnings, []);
  assert.equal(asked(ports.events, 'webgl2'), 0);
});

/** The value of a promise whose work waits on the GPU ports, which are settled until it is. */
async function pumped(f, promise) {
  let state = 'pending',
    value,
    error;
  promise.then(
    result => {
      state = 'done';
      value = result;
    },
    cause => {
      state = 'failed';
      error = cause;
    }
  );
  for (let round = 0; round < 400 && state === 'pending'; round++) {
    await f.pump();
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  if (state === 'failed') throw error;
  assert.equal(state, 'done', 'settled while the GPU ports were settled');
  return value;
}

test('BG11 with backend auto, a WebGPU that works draws the game, and the device that showed it is destroyed', async t => {
  // The existing GPU-port fixture puts its navigator in place and back. Its device is a structural stand-in, so the
  // Host is made without recovery here: recovery needs the page's own GPUDevice interface.
  await withPorts(async f => {
    stand(t, gamePage());
    const gpu = globalThis.navigator.gpu,
      adapters = [];
    let looked = 0,
      ended = 0;
    gpu.requestAdapter = function () {
      assert.equal(this, gpu);
      const first = adapters.length === 0;
      const adapter = {
        requestDevice: () =>
          Promise.resolve(
            first
              ? {
                  limits: f.limits,
                  destroy() {
                    looked++;
                  }
                }
              : f.device
          )
      };
      adapters.push(adapter);
      return Promise.resolve(adapter);
    };
    // The Host owns the device it makes and destroys it when it closes.
    f.device.destroy = function () {
      assert.equal(this, f.device);
      ended++;
    };
    f.canvas.getBoundingClientRect = () => ({ width: 8, height: 8 });
    const warnings = [];
    const game = await pumped(
      f,
      createBrowserGame({
        ...quietGame,
        width: 8,
        height: 8,
        canvas: f.canvas,
        measureSharedFrames: true,
        onWarning: w => warnings.push(w)
      })
    );
    try {
      assert.equal(game.backend, 'webgpu');
      assert.equal(adapters.length, 2, "one adapter to look with, and the Host's own");
      assert.equal(looked, 1);
      assert.deepEqual(warnings, []);
      assert.equal(game.host.getSessionStatus().state, 'ready');
      assert.equal('preparation' in game.getFrameUsage(), false);
      const panel = game.stage.addChild(game.scope.use(new egret.Sprite()));
      panel.graphics.beginFill(0xffbb22).drawRect(0, 0, 2, 2).drawRect(4, 4, 2, 2).endFill();
      assert.ok(game.drawFrame(game.frame));
      await pumped(f, game.host.whenIdle());
      const cold = game.getFrameUsage().preparation;
      assert.equal(cold.cacheMissAbsent, 2);
      assert.equal(cold.batches, 1);
      assert.equal(cold.rebuiltVertices, 12);
      assert.ok(game.drawFrame(game.frame));
      const warm = game.getFrameUsage().preparation;
      assert.notEqual(cold, warm);
      assert.equal(warm, game.host.observeSharedPreparation?.()());
      assert.equal(cold.cacheHits, 0);
      assert.equal(warm.cacheHits, 2);
      assert.equal(warm.reusedBatches, 1);
      assert.equal(warm.rebuiltVertices, 0);
    } finally {
      await pumped(f, game.dispose());
    }
    assert.equal(ended, 1);
  });
});

// Break caught: show that WebGPU works with a device made without the compression features the Host's own device asks
// for, so a device the Host cannot make is found only once the canvas holds a WebGPU context, or ask for a feature
// the adapter does not offer.
test('BG11b the device that shows WebGPU works asks for the compression features the Host asks its own for', async t => {
  await withPorts(async f => {
    stand(t, gamePage());
    const gpu = globalThis.navigator.gpu,
      descriptors = [];
    let looked = 0,
      ended = 0;
    gpu.requestAdapter = () =>
      Promise.resolve({
        features: new Set(['texture-compression-etc2', 'timestamp-query', 'texture-compression-astc']),
        requestDevice(...args) {
          const first = descriptors.length === 0;
          descriptors.push(args);
          return Promise.resolve(
            first
              ? {
                  limits: f.limits,
                  destroy() {
                    looked++;
                  }
                }
              : f.device
          );
        }
      });
    f.device.features = new Set(['texture-compression-astc', 'texture-compression-etc2']);
    f.device.destroy = () => {
      ended++;
    };
    f.canvas.getBoundingClientRect = () => ({ width: 8, height: 8 });
    const game = await pumped(f, createBrowserGame({ ...quietGame, width: 8, height: 8, canvas: f.canvas }));
    try {
      assert.equal(game.backend, 'webgpu');
      const wanted = [{ requiredFeatures: ['texture-compression-astc', 'texture-compression-etc2'] }];
      assert.deepEqual(descriptors, [wanted, wanted], "the probe's device and the Host's own ask for the same");
      assert.equal(looked, 1);
      assert.deepEqual(game.host.compressedPageFormats, ['astc-4x4', 'etc2-rgba8']);
    } finally {
      await pumped(f, game.dispose());
    }
    assert.equal(ended, 1);
  });
});

/** A game on the GL ports whose loop the test steps, and what it is told. */
async function steppedGame(t, ports, measured = false, extra = {}) {
  let requested;
  stand(t, {
    ...gamePage(),
    requestAnimationFrame: callback => {
      assert.equal(requested, undefined);
      requested = callback;
      return 1;
    },
    cancelAnimationFrame: () => {
      requested = undefined;
    }
  });
  const errors = [],
    samples = [],
    outcomes = [];
  const game = await createBrowserGame({
    ...quietGame,
    ...(measured ? { measureSharedFrames: true } : {}),
    onError: error => errors.push(error),
    ...extra,
    canvas: ports.canvas,
    backend: 'webgl2',
    onFrameTiming: sample => {
      samples.push(sample);
      outcomes.push(sample.outcome);
    }
  });
  game.stage.addChild(game.scope.use(new egret.Sprite())).graphics.beginFill(1).drawRect(0, 0, 8, 8).endFill();
  const step = time => {
    const callback = requested;
    assert.equal(typeof callback, 'function');
    requested = undefined;
    callback(time);
  };
  return { game, errors, outcomes, step, samples };
}

test('BG12 a game goes on through a lost WebGL2 context and draws again once the Host restores it', async t => {
  const ports = glCanvas(),
    { game, errors, outcomes, step } = await steppedGame(t, ports);
  try {
    game.loop.start();
    step(0);
    await game.host.whenIdle();
    ports.lose();
    step(16);
    step(32);
    assert.deepEqual(errors, []);
    assert.equal(game.loop.state, 'running');
    assert.equal(game.host.getSessionStatus().state, 'lost');
    ports.restore();
    await until(() => game.host.getSessionStatus().state === 'ready', 'the Host restores the context');
    step(48);
    assert.deepEqual(outcomes, ['submitted', 'retained', 'retained', 'submitted']);
    assert.equal('preparation' in game.getFrameUsage(), false);
    assert.equal(game.host.getSessionStatus().generation, 2);
    assert.deepEqual(errors, []);
  } finally {
    await game.dispose();
  }
});

test('BG13 a context lost while a frame is drawn refuses that frame and tells no error', async t => {
  const ports = glCanvas(),
    { game, errors, outcomes, step, samples } = await steppedGame(t, ports, true);
  try {
    let armed = true;
    ports.onCall = name => {
      if (armed && (name === 'drawElements' || name === 'drawArrays')) {
        armed = false;
        ports.lose();
      }
    };
    game.loop.start();
    step(0);
    assert.equal(armed, false, 'the context was lost during the draw');
    step(16);
    assert.deepEqual(errors, []);
    assert.equal(game.loop.state, 'running');
    ports.restore();
    await until(() => game.host.getSessionStatus().state === 'ready', 'the Host restores the context');
    step(32);
    assert.deepEqual(outcomes, ['refused', 'retained', 'submitted']);
    assert.ok(samples.slice(0, 2).every(sample => !('preparation' in sample)));
    const restored = samples[2].preparation;
    assert.equal(restored, game.getFrameUsage().preparation);
    assert.equal(restored.cacheHits + restored.cacheMisses, 1);
    assert.equal(restored.batches, 1);
    assert.deepEqual(errors, []);
  } finally {
    await game.dispose();
  }
});

test('BG14 with fit cover or stretch, a holder of no size leaves the canvas as it was until it has a size', async t => {
  const look = gamePage(),
    observers = [];
  // The canvas's own window watches its holder; here that window is the test's.
  look.document.defaultView = {
    ResizeObserver: class {
      constructor(callback) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    }
  };
  stand(t, look);
  for (const [fit, wide, high] of [
    ['cover', '960px', '540px'],
    ['stretch', '960px', '270px']
  ]) {
    const ports = glCanvas(),
      { canvas } = ports,
      holder = {
        clientWidth: 0,
        clientHeight: 0,
        getBoundingClientRect: () => ({ width: holder.clientWidth, height: holder.clientHeight })
      };
    canvas.ownerDocument = look.document;
    canvas.style = { width: '480px', height: '270px' };
    const game = await createBrowserGame({
      ...quietGame,
      width: 480,
      height: 270,
      canvas,
      backend: 'webgl2',
      fit,
      fitTo: holder
    });
    try {
      assert.deepEqual(canvas.style, { width: '480px', height: '270px' }, fit + ': a hidden holder sizes nothing');
      const watch = observers.at(-1),
        placed = () => [canvas.style.width, canvas.style.height, canvas.style.marginLeft, canvas.style.marginTop];
      holder.clientWidth = 960;
      holder.clientHeight = fit === 'cover' ? 540 : 270;
      watch();
      const shown = placed();
      assert.deepEqual(shown, [wide, high, '0px', '0px'], fit);
      for (const [across, down] of [
        [0, 0],
        [960, 0],
        [Infinity, 540],
        [NaN, 540]
      ]) {
        holder.clientWidth = across;
        holder.clientHeight = down;
        watch();
        assert.deepEqual(placed(), shown, fit + ' at ' + across + ' x ' + down);
      }
    } finally {
      await game.dispose();
    }
  }
});

test('BG15 World3D asked for WebGPU goes on to WebGL2 when navigator.gpu throws, a device is refused or never comes', {
  timeout: 20000
}, async t => {
  const { createWorld3DApp } = await import('@egret/engine/webgl2/world3d');
  const adapter = requestDevice => () => Promise.resolve({ features: new Set(), requestDevice });
  for (const [name, navigator] of [
    [
      'a throwing navigator.gpu',
      {
        get gpu() {
          throw new Error('navigator.gpu is not readable here');
        }
      }
    ],
    ['a refused device', { gpu: { requestAdapter: adapter(() => Promise.reject(new Error('device refused'))) } }],
    ['a device that never comes', { gpu: { requestAdapter: adapter(() => new Promise(() => {})) } }]
  ]) {
    stand(t, { navigator });
    const kinds = [],
      canvas = {
        getContext(kind) {
          kinds.push(kind);
          return null;
        }
      };
    // Node has no WebGL2, so the app ends at the WebGL2 renderer, which shows it went on to WebGL2.
    await assert.rejects(
      createWorld3DApp(canvas, { backend: 'webgpu', quality: 'low', dynamicResolution: false }),
      error => error.code === 'WORLD3D_CONTEXT_UNAVAILABLE' && error.detail === 'webgl2',
      name
    );
    assert.deepEqual(kinds, ['webgl2'], name + ': the canvas is asked for WebGL2 only');
  }
});

/**
 * A WebGL2 game with hover input. The canvas of the GL ports is also the canvas of the page, 100 by 100 CSS pixels at
 * its corner; the game draws only when a case calls `drawFrame`, as a loop of the game's own does. Pointer events
 * reach the listeners on the canvas the way the GL ports' loss and restoration do.
 */
async function hoverGame(t, extra = {}) {
  const ports = glPorts();
  const doc = Object.assign(page().document, { nodeType: 9, visibilityState: 'visible' });
  const body = { nodeType: 1, parentNode: doc };
  const added = [];
  const add = ports.canvas.addEventListener;
  const canvas = Object.assign(ports.canvas, {
    nodeType: 1,
    parentNode: body,
    ownerDocument: doc,
    isConnected: true,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    addEventListener(type, listener, options) {
      added.push({ type, listener });
      return add.call(this, type, listener, options);
    }
  });
  const quiet = { addEventListener() {}, removeEventListener() {} };
  // The computed style of an ordinary element: no transform, border or padding.
  const style = name =>
    /^(?:padding|border)-/.test(name) ? '0px' : name === 'zoom' ? 'normal' : name === 'object-fit' ? 'fill' : 'none';
  Object.assign(doc, quiet);
  stand(t, {
    ...gamePage(),
    document: doc,
    window: {
      ...quiet,
      document: doc,
      createImageBitmap() {},
      getComputedStyle: () => ({ getPropertyValue: style })
    }
  });
  const game = await createBrowserGame({
    ...quietGame,
    width: 100,
    height: 100,
    canvas,
    backend: 'webgl2',
    hover: true,
    ...extra
  });
  t.after(() => game.dispose());
  const node = game.scope.use(new egret.DisplayObjectContainer());
  node.hitArea = { x: 0, y: 0, width: 40, height: 40 };
  node.touchEnabled = true;
  game.stage.addChild(node);
  const kinds = [];
  game.hover.observe(notice => kinds.push(notice.kind + (notice.reason ? '/' + notice.reason : '')));
  let time = 0;
  const move = () => {
    const event = { type: 'pointermove', pointerId: 1, pointerType: 'mouse', buttons: 0, clientX: 20, clientY: 20 };
    event.timeStamp = ++time;
    for (const row of [...added]) if (row.type === 'pointermove') row.listener.call(canvas, event);
  };
  return { game, ports, move, kinds };
}

test('BG16 the first frame a game draws on a restored WebGL2 context resumes the input the loss held', async t => {
  const { game, ports, move, kinds } = await hoverGame(t);
  assert.notEqual(game.drawFrame(game.frame), undefined);
  move();
  assert.deepEqual(kinds, ['enter']);
  ports.lose();
  // The game's adapter holds itself for the Host: what was hovered leaves, events are dropped, the input stays active.
  assert.deepEqual(kinds, ['enter', 'leave/viewport']);
  assert.equal(game.hover.state, 'active');
  assert.equal(game.drawFrame(game.frame), undefined, 'nothing is drawn while the Host restores its context');
  ports.restore();
  await until(() => game.host.getSessionStatus().state === 'ready', 'the Host restores the context');
  move();
  assert.deepEqual(kinds, ['enter', 'leave/viewport'], 'a restored context is not yet a frame drawn on it');
  assert.notEqual(game.drawFrame(game.frame), undefined);
  move();
  assert.deepEqual(kinds, ['enter', 'leave/viewport', 'enter']);
});

test('BG17 what the application suspended stays suspended through a restored context', async t => {
  const { game, ports, move, kinds } = await hoverGame(t);
  assert.notEqual(game.drawFrame(game.frame), undefined);
  game.hover.setInteractive(false);
  ports.lose();
  ports.restore();
  await until(() => game.host.getSessionStatus().state === 'ready', 'the Host restores the context');
  assert.notEqual(game.drawFrame(game.frame), undefined);
  assert.equal(game.hover.state, 'suspended');
  move();
  assert.deepEqual(kinds, []);
  // The application's own resume ends its suspension and the Host's, as it always has.
  game.hover.setInteractive(true);
  move();
  assert.deepEqual(kinds, ['enter']);
});

test('BG18 a placed layer lost with its context is dropped, and the game draws on and places it again once baked', async t => {
  const ports = glCanvas(),
    { game, errors, outcomes, step } = await steppedGame(t, ports, false, { staticLayers: true });
  try {
    const cache = game.staticLayers;
    const background = game.scope.use(new egret.Sprite());
    background.graphics.beginFill(0x995530).drawRect(0, 0, 64, 64).endFill();
    // The application keeps the recipe of its layer, as the guide asks: a capture of the background alone.
    const recipe = () => {
      game.stage.addChild(background);
      try {
        return game.engine.captureSharedFrame({
          width: 128,
          height: 64,
          clearColor: 0,
          clearAlpha: 0,
          outputAlpha: 'premultiplied'
        });
      } finally {
        game.stage.removeChild(background);
      }
    };
    const layer = cache.createLayer();
    await layer.update(recipe());
    const place = () => cache.setPlacements([{ layer, x: 0, y: 0, width: 128, height: 64 }]);
    place();
    game.loop.start();
    step(0);
    await game.host.whenIdle();
    ports.lose();
    step(16);
    assert.equal(layer.state, 'stale');
    const placed = cache.revision;
    ports.restore();
    await until(() => game.host.getSessionStatus().state === 'ready', 'the Host restores the context');
    step(32);
    assert.equal(game.loop.state, 'running');
    assert.deepEqual(errors, []);
    assert.deepEqual(outcomes, ['submitted', 'retained', 'submitted']);
    assert.ok(cache.revision > placed, 'dropping the placement changes the revision, which wakes an on-demand game');
    assert.equal(cache.getStatus().readyLayers, 0);
    await cache.whenReady();
    await layer.update(recipe());
    place();
    step(48);
    assert.equal(layer.state, 'ready');
    assert.deepEqual(outcomes.slice(-1), ['submitted']);
    assert.deepEqual(errors, []);
    assert.equal(game.loop.state, 'running');
  } finally {
    await game.dispose();
  }
});

test('BG19 a game tells its listeners of a lost context and of the first frame drawn on the restored one', async t => {
  const ports = glCanvas(),
    { game, errors, step } = await steppedGame(t, ports);
  try {
    const changes = [],
      failure = new Error('a listener that throws');
    const stop = game.onContextChange(change => changes.push(change));
    game.onContextChange(() => {
      throw failure;
    });
    assert.throws(() => game.onContextChange(undefined), coded('BROWSER_GAME_OPTIONS_INVALID'));
    game.loop.start();
    step(0);
    await game.host.whenIdle();
    assert.deepEqual(changes, []);
    ports.lose();
    step(16);
    step(32);
    assert.deepEqual(changes, ['lost'], 'told once, when the game first finds the context gone');
    ports.restore();
    await until(() => game.host.getSessionStatus().state === 'ready', 'the Host restores the context');
    assert.deepEqual(changes, ['lost'], 'a restored context is not yet a frame drawn on it');
    step(48);
    step(64);
    assert.deepEqual(changes, ['lost', 'restored']);
    // The listener that threw is told as an error the game can only report, and nothing else stops.
    assert.deepEqual(errors, [failure, failure]);
    assert.equal(game.loop.state, 'running');
    stop();
    ports.lose();
    step(80);
    assert.deepEqual(changes, ['lost', 'restored']);
  } finally {
    await game.dispose();
  }
});

// The browser pointer input reads the page's WebIDL getters, which only its own test file stands in for; a real
// page checks that the game gives it the budget too.
test('BG20 inputMaxNodes is the hit-test budget of the hover input a game makes', async t => {
  for (const inputMaxNodes of [0, 65537, 1.5, '8', null])
    await assert.rejects(hoverGame(t, { inputMaxNodes }), coded('BROWSER_GAME_OPTIONS_INVALID'), String(inputMaxNodes));
  const reports = [];
  const before = globalThis.reportError;
  globalThis.reportError = error => reports.push(error);
  t.after(() => {
    globalThis.reportError = before;
  });
  // The stage and its one child are two nodes: a budget of one cannot reach the child, the game's own default can.
  for (const [extra, reached] of [
    [{}, true],
    [{ inputMaxNodes: 2 }, true],
    [{ inputMaxNodes: 1 }, false]
  ]) {
    const { game, move, kinds } = await hoverGame(t, extra);
    assert.notEqual(game.drawFrame(game.frame), undefined);
    reports.length = 0;
    move();
    assert.deepEqual(kinds, reached ? ['enter'] : [], JSON.stringify(extra));
    assert.equal(game.hover.state, 'active');
    // What the budget refused is reported, and the input goes on.
    const limit = error => error?.code === 'HIT_TEST_TREE_LIMIT' || (error?.cause !== undefined && limit(error.cause));
    assert.equal(reports.length > 0, !reached, String(reports));
    assert.ok(reports.every(limit), String(reports));
    game.dispose();
  }
});

// Break caught: each painted texture takes an asset ID of its own, so the Engine keeps a record for every texture a
// game ever painted.
test('BG21 a texture painted in code takes the asset ID of one that has ended, a generation further on', async t => {
  stand(t, gamePage());
  const game = await createBrowserGame({ ...quietGame, canvas: glCanvas().canvas, backend: 'webgl2' });
  try {
    const pixel = new Uint8Array([255, 255, 255, 255]),
      paint = () => game.textureFromPixels(1, 1, pixel);
    const first = await paint(),
      held = await paint();
    first.release();
    const third = await paint();
    third.release();
    const fourth = await paint();
    // Two IDs serve four textures: an ID is taken again only once its texture has ended, never while it is held.
    assert.deepEqual(
      [first, held, third, fourth].map(lease => lease.resourceGeneration),
      [1, 1, 2, 3]
    );
    assert.equal(held.value.isDisposed, false);
    fourth.release();
    held.release();
  } finally {
    await game.dispose();
  }
});

// Break caught: when onError threw too, its error went on into the frame, the loop failed, and the listeners after the
// one that threw were not told.
test('BG22 a listener that throws while onError throws too is told to the page, and the others and the game go on', async t => {
  const ports = glCanvas(),
    told = [],
    page = [],
    failure = new Error('a listener that throws'),
    again = new Error('onError that throws');
  const { game, step } = await steppedGame(t, ports, false, {
    onError(error) {
      told.push(error);
      throw again;
    }
  });
  stand(t, { reportError: error => page.push(error) });
  try {
    const changes = [];
    game.onContextChange(() => {
      throw failure;
    });
    game.onContextChange(change => changes.push(change));
    game.loop.start();
    step(0);
    await game.host.whenIdle();
    ports.lose();
    step(16);
    assert.deepEqual(changes, ['lost']);
    assert.equal(game.loop.state, 'running');
    ports.restore();
    await until(() => game.host.getSessionStatus().state === 'ready', 'the Host restores the context');
    step(32);
    step(48);
    assert.deepEqual(changes, ['lost', 'restored']);
    assert.equal(game.loop.state, 'running');
    // onError is told of each, and the page of each with what onError threw.
    assert.deepEqual(told, [failure, failure]);
    assert.deepEqual(page, [failure, again, failure, again]);
  } finally {
    await game.dispose();
  }
});

// Break caught: the option stops at the game, a frame drawn on demand is taken on a callback that is left out, or a
// setting the loop refuses is refused with the loop's code.
test('a game takes frameRate, drawn on demand too, and lets it be read and set while it runs', async t => {
  const steps = [];
  const { game, errors, outcomes, step } = await steppedGame(t, glCanvas(), false, {
    renderMode: 'on-demand',
    frameRate: 30,
    update: seconds => steps.push(+seconds.toFixed(3))
  });
  try {
    assert.deepEqual([game.frameRate, game.loop.frameRate], [30, 30]);
    const box = game.stage.getChildAt(0);
    let now = 0;
    /** Some callbacks of a display of 60 Hz: what each step was given, and what became of its frame. */
    const after = count => {
      steps.length = outcomes.length = 0;
      for (let i = 0; i < count; i++) step((now += 1000 / 60));
      return [[...steps], [...outcomes]];
    };
    game.loop.start();
    assert.deepEqual(after(3), [
      [0, 0.033],
      ['submitted', 'retained']
    ]);
    // What changes is drawn when the next frame is due, not before.
    box.x = 5;
    assert.deepEqual(after(1), [[], []]);
    assert.deepEqual(after(3), [
      [0.033, 0.033],
      ['submitted', 'retained']
    ]);
    game.frameRate = undefined;
    assert.deepEqual(after(3)[0], [0.017, 0.017, 0.017]);
    game.frameRate = 20;
    assert.deepEqual([game.loop.frameRate, after(6)[0]], [20, [0.05, 0.05]]);
    for (const bad of [9, 1001, NaN, '30', null])
      assert.throws(
        () => (game.frameRate = bad),
        error => coded('BROWSER_GAME_OPTIONS_INVALID')(error) && error.message.includes('from 10 to 1000'),
        String(bad)
      );
    assert.equal(game.frameRate, 20);
    assert.deepEqual(errors, []);
  } finally {
    await game.dispose();
  }
});

// Break caught: the refusal was no budget to the loop, which stopped for good.
test('BG23b a frame of more than 1,024 uses of custom shaders is not drawn, which is told, and the game goes on', async t => {
  const warnings = [];
  const { game, errors, outcomes, step } = await steppedGame(t, glCanvas(), false, {
    onWarning: warning => warnings.push(warning)
  });
  try {
    const shader = createShader2D({
      name: 'art',
      textures: { art: {} },
      fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(art, uv); }'
    });
    await shader.ready;
    const nodes = Array.from({ length: 1025 }, (_, i) => {
      const node = game.stage.addChild(game.scope.use(new egret.Sprite())),
        art = egret.createImageData2D({ width: 1, height: 1, pixels: new Uint8Array([i & 255, i >> 8, 0, 255]) });
      node.graphics
        .beginFill(0xffffff)
        .drawRect(i % 32, i >> 5, 1, 1)
        .endFill();
      node.material = createShaderMaterial2D(game.scope, { shader, textures: { art } });
      return node;
    });
    game.loop.start();
    step(0);
    nodes[0].visible = false;
    step(16);
    assert.deepEqual(outcomes, ['refused', 'submitted']);
    assert.deepEqual(
      warnings.map(one => one.code),
      ['FRAME_SHADER_BUDGET']
    );
    assert.match(warnings[0].message, /more custom shaders than a frame may \(1,024 combinations/);
    assert.deepEqual([game.loop.state, errors], ['running', []]);
  } finally {
    await game.dispose();
  }
});

test('a game is told once that its shaders need more copies of the screen than a frame has', async t => {
  const warnings = [];
  const { game, errors, outcomes, step } = await steppedGame(t, glCanvas(), false, {
    onWarning: warning => warnings.push(warning)
  });
  try {
    const shader = createShader2D({
        name: 'behind',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(screen, screenUv); }'
      }),
      material = createShaderMaterial2D(game.scope, { shader });
    for (let i = 0; i < 34; i++) {
      const node = game.stage.addChild(game.scope.use(new egret.Sprite()));
      node.graphics.beginFill(0xffffff).drawRect(0, 0, 4, 4).endFill();
      if (i % 2 === 1) node.material = material;
    }
    await prepareShaders2D(game, [material]);
    game.loop.start();
    for (let i = 0; i < 3; i++) {
      step(16 * i);
      await game.host.whenIdle();
    }
    await new Promise(resolve => setTimeout(resolve));
    assert.deepEqual([...new Set(outcomes)], ['submitted']);
    assert.deepEqual(
      warnings.map(one => one.code),
      ['FRAME_SHADER_BUDGET']
    );
    assert.match(warnings[0].message, /one right after another/);
    assert.deepEqual(errors, []);
  } finally {
    await game.dispose();
  }
});

// Break caught: the frame was refused by the Host instead, with an error that stopped the loop for good.
test('BG23  a frame of more than 32 effects is not drawn, which is told once, and the game goes on once it has 32', async t => {
  const warnings = [];
  const { game, errors, outcomes, step } = await steppedGame(t, glCanvas(), false, {
    effects: true,
    onWarning: warning => warnings.push(warning)
  });
  try {
    const icons = Array.from({ length: 33 }, (_, i) => {
      const icon = game.stage.addChild(game.scope.use(new egret.Sprite()));
      icon.graphics
        .beginFill(0xffffff)
        .drawRect(2 * i, 8, 1, 1)
        .endFill();
      icon.renderEffect = { outline: { color: i, width: 1 } };
      return icon;
    });
    game.loop.start();
    step(0);
    step(16);
    assert.deepEqual(outcomes, ['refused', 'refused']);
    assert.equal(game.getFrameUsage().refusedFrames, 2);
    assert.deepEqual(
      warnings.map(w => [w.code, w.cause.code, w.usage.refusedFrames]),
      [['FRAME_EFFECT_BUDGET', 'FRAME_EFFECT_BUDGET', 1]]
    );
    assert.match(
      warnings[0].message,
      /^A frame held more effects than a frame may \(32 nodes with a filter, .*, and was not drawn/
    );
    icons[32].visible = false;
    step(32);
    assert.deepEqual(outcomes, ['refused', 'refused', 'submitted']);
    // Over the limit again, it is told again.
    icons[32].visible = true;
    step(48);
    icons[32].renderEffect = undefined;
    step(64);
    assert.deepEqual(outcomes.slice(3), ['refused', 'submitted']);
    assert.equal(warnings.length, 2);
    assert.equal(game.loop.state, 'running');
    assert.deepEqual(errors, []);
  } finally {
    await game.dispose();
  }
});

/** Adds sprites of 2,400 triangles each: 400 dots of 6. */
function dots(game, parent, sprites) {
  for (let i = 0; i < sprites; i++) {
    const { graphics } = parent.addChild(game.scope.use(new egret.Sprite()));
    graphics.beginFill(0xffffff);
    for (let dot = 0; dot < 400; dot++) graphics.drawCircle(2 + (dot % 20) / 10, 2 + Math.floor(dot / 20) / 10, 1);
    graphics.endFill();
  }
}
/** Adds six of them inside twelve clips. Each triangle is compared 6 times, and 24 more for each clip and the canvas. */
function clippedDots(game) {
  const pages = game.stage.addChild(game.scope.use(new egret.DisplayObjectContainer()));
  let inner = pages;
  for (let i = 0; i < 12; i++) {
    inner.clipRect = { x: 0, y: 0, width: 8 - i / 8, height: 8 };
    inner = inner.addChild(game.scope.use(new egret.DisplayObjectContainer()));
  }
  dots(game, inner, 6);
  return pages;
}
/** Steps a game with too much on its stage, then without it, and checks that only the first frames were not drawn. */
function refusedThenDrawn({ game, errors, outcomes, step }, warnings, tooMuch) {
  game.loop.start();
  step(0);
  step(16);
  game.stage.removeChild(tooMuch);
  step(32);
  assert.deepEqual(outcomes, ['refused', 'refused', 'submitted']);
  assert.equal(game.getFrameUsage().refusedFrames, 2);
  assert.deepEqual(
    warnings.map(w => [w.code, w.usage.refusedFrames]),
    [['FRAME_BUDGET_EXCEEDED', 1]]
  );
  assert.match(warnings[0].message, /^A frame held more shapes than a frame may, .*, and was not drawn/);
  assert.equal(game.loop.state, 'running');
  assert.deepEqual(errors, []);
  return warnings[0].cause;
}

// Break caught: the error of the capture went on to the loop, which stopped for good.
test('BG24 a frame of more triangles than a frame may hold is not drawn, and the game goes on', async t => {
  const warnings = [],
    stepped = await steppedGame(t, glCanvas(), false, { onWarning: warning => warnings.push(warning) }),
    { game } = stepped;
  try {
    const field = game.stage.addChild(game.scope.use(new egret.DisplayObjectContainer()));
    dots(game, field, 28);
    const cause = refusedThenDrawn(stepped, warnings, field);
    assert.equal(cause.code, 'FRAME_BUDGET_EXCEEDED');
  } finally {
    await game.dispose();
  }
});

// Break caught: what the Host refuses comes back inside FRAME_RENDER_FAILED, which stopped the loop and told onError.
test('BG25 a frame whose shapes lie in too many clips is not drawn, and the game goes on', async t => {
  const warnings = [],
    stepped = await steppedGame(t, glCanvas(), false, { onWarning: warning => warnings.push(warning) }),
    { game } = stepped;
  try {
    const cause = refusedThenDrawn(stepped, warnings, clippedDots(game));
    assert.deepEqual([cause.code, cause.cause.code], ['FRAME_RENDER_FAILED', 'WEBGL2_GEOMETRY_RANGE']);
  } finally {
    await game.dispose();
  }
  // WebGPU has another code for it.
  await withPorts(async f => {
    warnings.length = 0;
    stand(t, gamePage());
    let looked = false;
    globalThis.navigator.gpu.requestAdapter = () =>
      Promise.resolve({
        requestDevice() {
          const device = looked ? f.device : { limits: f.limits, destroy() {} };
          looked = true;
          return Promise.resolve(device);
        }
      });
    f.device.destroy = () => {};
    f.canvas.getBoundingClientRect = () => ({ width: 8, height: 8 });
    const errors = [];
    const game = await pumped(
      f,
      createBrowserGame({
        ...{ ...quietGame, width: 8, height: 8, canvas: f.canvas },
        onWarning: warning => warnings.push(warning),
        onError: error => errors.push(error)
      })
    );
    try {
      assert.equal(game.backend, 'webgpu');
      const pages = clippedDots(game);
      assert.equal(game.drawFrame(game.frame), undefined);
      game.stage.removeChild(pages);
      assert.ok(game.drawFrame(game.frame));
      await pumped(f, game.host.whenIdle());
      assert.deepEqual(
        warnings.map(({ code, cause }) => [code, cause.cause.code]),
        [['FRAME_BUDGET_EXCEEDED', 'WEBGPU_FRAME_BUDGET']]
      );
      assert.deepEqual(errors, []);
    } finally {
      await pumped(f, game.dispose());
    }
  });
});

test('BG26 effects over too large an area leave a frame out, and a canvas too large by itself still stops the game', async t => {
  const large = side => {
    const ports = glCanvas();
    ports.canvas.getBoundingClientRect = () => ({ width: side, height: side });
    return ports;
  };
  const warnings = [],
    onWarning = warning => warnings.push(warning);
  await t.test('two levels of effects over a canvas of 16 MiB', async t => {
    const stepped = await steppedGame(t, large(2048), false, {
        ...{ width: 2048, height: 2048 },
        effects: true,
        onWarning
      }),
      { game } = stepped;
    try {
      const outer = game.stage.addChild(game.scope.use(new egret.DisplayObjectContainer())),
        inner = outer.addChild(game.scope.use(new egret.Sprite()));
      inner.graphics.beginFill(0xffffff).drawRect(0, 0, 2048, 2048).endFill();
      outer.renderEffect = inner.renderEffect = { blur: 2 };
      const { cause } = refusedThenDrawn(stepped, warnings, outer);
      assert.deepEqual([cause.code, cause.details.reason, cause.details.depth], ['WEBGL2_FRAME_BUDGET', 'color', 2]);
    } finally {
      await game.dispose();
    }
  });
  await t.test('a canvas of 100 MiB', async t => {
    warnings.length = 0;
    const { game, errors, step } = await steppedGame(t, large(5120), false, {
      ...{ width: 5120, height: 5120 },
      onWarning
    });
    try {
      game.loop.start();
      step(0);
      assert.deepEqual([game.loop.state, warnings.length], ['failed', 0]);
      assert.ok(errors.length > 0 && errors.every(error => /WEBGL2_BACKING_LIMIT/.test(error.message)));
    } finally {
      await game.dispose();
    }
  });
});

// Break caught: `play` keeping the size of a CSS pixel that the window had when the game started.
/** Four images of 2048 by 2048 and one of one pixel, one pixel of each drawn. */
async function bigImages(game) {
  for (let i = 0; i < 5; i++) {
    const side = i < 4 ? 2048 : 1,
      pixels = new Uint8Array(4 * side * side).fill(255);
    pixels[0] = i;
    const node = game.scope.use(new egret.Bitmap(await game.textureFromPixels(side, side, pixels)));
    node.sourceRect = { x: 0, y: 0, width: 1, height: 1 };
    node.x = i;
    game.stage.addChild(node);
  }
}
const FOUR_AND_ONE = 4 * 4 * 2048 * 2048 + 4;

// Break caught: every picture a game had loaded was converted and sent by the frame that first drew it.
test('BG35 a texture is on the device before it is drawn: on request, and in idle time once it is loaded', async t => {
  const ports = glCanvas();
  let uploaded = 0;
  ports.gl.texSubImage2D = (...args) => (uploaded += args[8]?.byteLength ?? 0);
  const { game, step } = await steppedGame(t, ports, false, {});
  try {
    const pixels = new Uint8Array(4 * 512 * 512).fill(255),
      lease = await game.textureFromPixels(512, 512, pixels);
    assert.equal(await game.prepareTextures([lease, lease.value]), true);
    assert.equal(uploaded, pixels.byteLength);
    const second = await game.textureFromPixels(512, 512, pixels.fill(1));
    for (let i = 0; i < 500 && uploaded < 2 * pixels.byteLength; i++) await new Promise(done => setTimeout(done, 2));
    assert.equal(uploaded, 2 * pixels.byteLength, 'nobody asked for it');
    for (const value of [lease, second]) game.stage.addChild(game.scope.use(new egret.Bitmap(value)));
    game.loop.start();
    step(0);
    assert.equal(uploaded, 2 * pixels.byteLength);
    // Pixels written to a texture of the game are sent alone.
    const board = await game.createWritableTexture(256, 256);
    game.stage.addChild(game.scope.use(new egret.Bitmap(board)));
    await game.host.whenIdle();
    step(16);
    await game.host.whenIdle();
    uploaded = 0;
    board.value.write({ x: 8, y: 8, width: 4, height: 2 }, new Uint8ClampedArray(32).fill(255));
    step(32);
    assert.equal(uploaded, 32);
    await assert.rejects(game.createWritableTexture(0, 1), coded('BROWSER_GAME_OPTIONS_INVALID'));
    for (const bad of [undefined, [undefined], [{}], [game.stage]])
      await assert.rejects(game.prepareTextures(bad), coded('BROWSER_GAME_OPTIONS_INVALID'));
  } finally {
    await game.dispose();
  }
});

// Break caught: 64 MiB and one pixel of images was more than a frame could name, and nothing was drawn.
test('BG30 a game draws from four images of 2048 and one more, uploads them once, and goes on', async t => {
  const ports = glCanvas(),
    warnings = [];
  let uploaded = 0;
  ports.gl.texSubImage2D = (...args) => (uploaded += args[8]?.byteLength ?? 0);
  const { game, errors, outcomes, step } = await steppedGame(t, ports, false, {
    onWarning: warning => warnings.push(warning.code)
  });
  try {
    await bigImages(game);
    game.loop.start();
    // More than 64 MiB of new pictures is sent over a few beats, and nothing is sent twice.
    let beats = 0;
    for (; uploaded < FOUR_AND_ONE; beats++) {
      assert.ok(beats < 100);
      step(16 * beats);
    }
    assert.ok(beats > 1);
    assert.equal(uploaded, FOUR_AND_ONE);
    for (let i = beats; i < beats + 4; i++) step(16 * i);
    assert.equal(uploaded, FOUR_AND_ONE, 'the second frame uploads nothing');
    assert.equal(game.loop.state, 'running');
    const usage = game.getFrameUsage();
    assert.deepEqual([usage.refusedFrames, usage.pages, usage.imageBytes], [0, 5, FOUR_AND_ONE]);
    assert.ok(outcomes.includes('submitted') && !outcomes.slice(beats).includes('refused'), String(outcomes));
    assert.deepEqual([errors, warnings], [[], []]);
  } finally {
    await game.dispose();
  }
  await withPorts(async f => {
    stand(t, gamePage());
    let looked = false;
    globalThis.navigator.gpu.requestAdapter = () =>
      Promise.resolve({
        requestDevice() {
          const device = looked ? f.device : { limits: f.limits, destroy() {} };
          looked = true;
          return Promise.resolve(device);
        }
      });
    f.device.destroy = () => {};
    f.canvas.getBoundingClientRect = () => ({ width: 8, height: 8 });
    uploaded = 0;
    f.queue.writeTexture = (_to, data) => (uploaded += data.byteLength);
    const gpu = await pumped(
      f,
      createBrowserGame({
        ...{ ...quietGame, width: 8, height: 8, canvas: f.canvas },
        onWarning: warning => warnings.push(warning.code),
        onError: error => errors.push(error)
      })
    );
    try {
      assert.equal(gpu.backend, 'webgpu');
      await pumped(f, bigImages(gpu));
      let waited = 0;
      for (; gpu.drawFrame(gpu.frame) === undefined; waited++) {
        assert.ok(waited < 100);
        await pumped(f, new Promise(done => setTimeout(done, 1)));
      }
      assert.ok(waited > 0);
      assert.equal(uploaded, FOUR_AND_ONE);
      assert.ok(gpu.drawFrame(gpu.frame));
      await pumped(f, gpu.host.whenIdle());
      assert.equal(uploaded, FOUR_AND_ONE);
      assert.equal(gpu.getFrameUsage().refusedFrames, 0);
      assert.deepEqual([errors, warnings], [[], []]);
    } finally {
      await pumped(f, gpu.dispose());
    }
  });
});

// Break caught: one frame the device had no memory for ended the Host and with it the game.
test('BG31 a frame there was no memory for is drawn on a later beat, on demand too', async t => {
  const ports = glCanvas(),
    { game, errors, outcomes, step } = await steppedGame(t, ports, false, { renderMode: 'on-demand' });
  try {
    game.loop.start();
    let refuse = true;
    ports.onCall = name => {
      if (name !== 'drawArrays' || !refuse) return;
      refuse = false;
      ports.errors.push(1285);
    };
    step(0);
    assert.equal(refuse, false);
    await game.host.whenIdle().catch(() => {});
    step(16);
    await game.host.whenIdle();
    step(32);
    assert.deepEqual(outcomes, ['refused', 'submitted', 'retained']);
    assert.equal(game.loop.state, 'running');
    assert.deepEqual([errors, game.host.getStatus().firstFailure], [[], null]);
  } finally {
    ports.onCall = undefined;
    await game.dispose();
  }
});

// Break caught: a game whose pictures the device had no room for went on with holes in them and told nobody.
test('BG45 a device without room for a picture is told as one warning, with where the memory is', async t => {
  const ports = glCanvas(),
    warnings = [],
    { texStorage2D } = ports.gl;
  // There is never room for the picture, whole or at half its size; for all else there is.
  ports.gl.texStorage2D = (...args) => {
    texStorage2D(...args);
    if ([150, 300].includes(args[3])) ports.errors.push(1285);
  };
  const { game, errors, step } = await steppedGame(t, ports, false, { onWarning: warning => warnings.push(warning) });
  try {
    const node = game.scope.use(
      new egret.Bitmap(await game.textureFromPixels(300, 200, new Uint8Array(4 * 300 * 200).fill(255)))
    );
    game.stage.addChild(node);
    game.loop.start();
    for (let i = 0; i < 4; i++) {
      step(16 * i);
      await game.host.whenIdle();
    }
    assert.deepEqual(
      warnings.map(({ code }) => code),
      ['TEXTURE_MEMORY_SHORT']
    );
    assert.match(warnings[0].message, /0 are drawn at half their size and 1 are left out/);
    const status = game.host.getTextureStatus();
    assert.ok(status.allocationFailures > 0);
    assert.equal(status.missing, 1);
    assert.equal(status.bytes.resident, 0);
    assert.equal(status.bytes.sources, 4 * 300 * 200);
    assert.deepEqual(errors, []);
  } finally {
    await game.dispose();
  }
});

test('BG27 play tells how many units a CSS pixel is in the window as it is now', async t => {
  const { play } = await import('@egret/engine/play');
  const page = laidOutPage({ ports: glPorts({ workingEncoding: 0x2601 }), width: 390, height: 844, empty: true });
  stand(t, { ...page.globals, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} });
  const game = await play({
    width: 720,
    height: 1280,
    backend: 'webgl2',
    audio: false,
    parent: page.holder,
    setup() {}
  });
  try {
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [360, 640]
    ]) {
      page.resize(width, height);
      const unit = game.browser.unitsPerCssPixel;
      assert.ok(Math.abs(unit - Math.max(720 / width, 1280 / height)) < 1e-6, `${width} x ${height}: ${unit}`);
    }
  } finally {
    game.dispose();
  }
});

// A game made for one orientation in an element of the other: turned a quarter on a phone, upright in a box beside a
// mouse. The page lays out the styles the engine writes, so where a point of the stage is on it follows from the CSS
// and not from what the engine says. examples/play/verify-orientation.mjs shows the same in a browser.

const FITS = ['contain', 'expand', 'fixedWidth', 'fixedHeight', 'fixedNarrow', 'fixedWide', 'cover', 'stretch'];
/** For each orientation its design, a phone held the other way, and how the game is turned there. */
const MADE_FOR = [
  {
    orientation: 'landscape',
    design: { width: 1280, height: 720 },
    phone: { width: 390, height: 844 },
    turn: '0, 1, -1, 0'
  },
  {
    orientation: 'portrait',
    design: { width: 720, height: 1280 },
    phone: { width: 844, height: 390 },
    turn: '0, -1, 1, 0'
  }
];
/** The corners of a stage and its middle, and a point that is on no axis of it, as parts of its sides. */
const POINTS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
  [0.5, 0.5],
  [0.25, 0.7]
];
const near = (actual, expected, message, within = 1e-6) => {
  assert.equal(actual.length, expected.length, message);
  assert.ok(
    actual.every((value, index) => Math.abs(value - expected[index]) <= within),
    message + ': ' + actual.join(', ') + ' against ' + expected.join(', ')
  );
};
const sides = box => [box.left, box.top, box.left + box.width, box.top + box.height];
/** A game on a page laid out for it, whose objects are under the global names while `use` runs. */
async function onPage(look, options, use) {
  const page = laidOutPage({ ports: glPorts(), ...look }),
    names = Object.keys(page.globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(page.globals))
    Object.defineProperty(globalThis, name, { configurable: true, value });
  try {
    const game = await createBrowserGame({
      ...quietGame,
      canvas: page.canvas,
      fitTo: page.holder,
      backend: 'webgl2',
      ...options
    });
    try {
      return await use({ game, page });
    } finally {
      await game.dispose();
    }
  } finally {
    for (const [name, descriptor] of names)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
  }
}
/** What a game shows and what it draws on: its plan, its frame, the canvas's size on the page and its pixels. */
function shown({ game, page: { canvas } }) {
  assert.ok(game.drawFrame(game.frame));
  return {
    screen: game.screen,
    frame: game.frame,
    size: [canvas.style.width, canvas.style.height],
    pixels: [canvas.width, canvas.height]
  };
}
/** The engine's way from the page to the stage is the way back of the page's own CSS, at every corner. */
function mapsBack({ game, page }, message) {
  const { width, height } = game.frame;
  for (const [across, down] of POINTS) {
    const at = page.pointOf(game.frame, across * width, down * height),
      back = game.toStage(at.x, at.y);
    near([back.x, back.y], [across * width, down * height], message + ' at ' + across + ', ' + down);
  }
}

test('BG28 a game on a phone held the other way is turned to fill it, planned for the phone turned, with every fit', async () => {
  for (const { orientation, design, phone, turn } of MADE_FOR)
    for (const fit of FITS) {
      const name = orientation + ' with fit ' + fit,
        turned = { width: phone.height, height: phone.width };
      // What the same game is without the option, on the phone held its way.
      const [expected, size, unit] = await onPage(turned, { ...design, fit }, it => [
        shown(it),
        it.page.boxOf(it.page.canvas),
        it.game.unitsPerCssPixel
      ]);
      // The page shrinks a canvas wider than its element, as `max-width: 100%` does.
      await onPage({ ...phone, shrinks: true }, { ...design, fit, orientation }, it => {
        const { game, page } = it,
          box = page.boxOf(page.canvas);
        assert.deepEqual(shown(it), expected, name);
        assert.ok(
          page.canvas.style.transform.startsWith('matrix(' + turn + ', '),
          name + ': ' + page.canvas.style.transform
        );
        // It lies as it did in the middle of the phone, on its side: neither shrunk nor moved.
        near([box.width, box.height], [size.height, size.width], name);
        near([box.left + box.width / 2, box.top + box.height / 2], [phone.width / 2, phone.height / 2], name);
        // Clockwise the top of a landscape game is on the phone's right, and that of a portrait game on its left.
        const { width, height } = game.frame,
          top = page.pointOf(game.frame, width / 2, 0),
          bottom = page.pointOf(game.frame, width / 2, height);
        assert.ok(orientation === 'landscape' ? top.x > bottom.x : top.x < bottom.x, name);
        near([top.y], [bottom.y], name);
        mapsBack(it, name);
        // A finger's size is the same number of units whichever way the phone is held.
        const icon = game.stage.addChild(game.scope.use(new egret.Sprite()));
        icon.graphics.beginFill(1).drawRect(0, 0, 8, 8).endFill();
        icon.touchEnabled = true;
        const across = game.frame.width / box.height,
          down = game.frame.height / box.width,
          area = game.padHitArea(icon, 44);
        near([area.width, area.height], [Math.max(8, 44 * across), Math.max(8, 44 * down)], name);
        near([game.unitsPerCssPixel], [unit], name);
      });
    }
  // Without a fit the page sizes the canvas, and the engine leaves it as it is.
  await onPage({ width: 390, height: 844 }, { width: 1280, height: 720, orientation: 'landscape' }, it => {
    assert.deepEqual(it.page.written, []);
    mapsBack(it, 'no fit');
  });
});

test('BG29 beside a mouse such a game stays upright, in the largest box of its shape in the middle of the element', async () => {
  const cases = [
    { orientation: 'landscape', design: { width: 1280, height: 720 }, window: [600, 900], box: [600, 337.5] },
    { orientation: 'portrait', design: { width: 720, height: 1280 }, window: [1440, 900], box: [506.25, 900] },
    // The shape is that of the design the game has in its orientation.
    {
      orientation: 'portrait',
      design: { width: 1280, height: 720, portrait: { width: 720, height: 1280 } },
      window: [1440, 900],
      box: [506.25, 900],
      fits: ['contain', 'expand', 'fixedWidth']
    },
    // A design wide for its orientation is held by the sides of the element.
    { orientation: 'portrait', design: { width: 1280, height: 720 }, window: [1000, 900], box: [1000, 900] },
    { orientation: 'landscape', design: { width: 720, height: 1280 }, window: [900, 1000], box: [900, 1000] }
  ];
  // It is in the middle of an element that centres what it holds too, and not that much further to the right, of one
  // that the margin above it moves, which stays where it is, and of one whose lines begin at the right.
  const places = [{}, { centred: true }, { joined: true }, { written: 'right' }, { written: 'down' }];
  for (const { orientation, design, window, box, fits = FITS } of cases)
    for (const fit of fits) {
      const [width, height] = box,
        inX = (window[0] - width) / 2,
        inY = (window[1] - height) / 2;
      // Without the option, in an element of that box. A portrait design applies there as in the window.
      const [expected, lies] = await onPage({ width, height, hand: 'mouse' }, { ...design, fit }, it => [
        shown(it),
        it.page.boxOf(it.page.canvas)
      ]);
      for (const place of fit === 'contain' ? places : places.slice(0, 1))
        await onPage(
          { width: window[0], height: window[1], hand: 'mouse', ...place },
          { ...design, fit, orientation },
          it => {
            const { page } = it,
              planned = fit !== 'cover' && fit !== 'stretch',
              is = shown(it),
              name = [orientation, fit, window, JSON.stringify(place)].join(' ');
            assert.deepEqual(
              is,
              planned
                ? {
                    ...expected,
                    screen: { ...expected.screen, left: inX + expected.screen.left, top: inY + expected.screen.top }
                  }
                : expected,
              name
            );
            assert.equal(page.canvas.style.transform, '', name);
            near(
              sides(page.boxOf(page.canvas)),
              [lies.left + inX, lies.top + inY, lies.left + inX + lies.width, lies.top + inY + lies.height],
              name
            );
            near(sides(page.boxOf(page.holder)), [0, 0, ...window], name);
            mapsBack(it, name);
          }
        );
    }
  // In a window of its own shape it is laid out as always again.
  for (const [written, moved] of [
    ['left', ['', '', '', '', '']],
    ['right', ['relative', '-466.875px', '0px', 'auto', 'auto']]
  ])
    await onPage(
      { width: 1440, height: 900, hand: 'mouse', written },
      { width: 720, height: 1280, fit: 'contain', orientation: 'portrait' },
      ({ page }) => {
        const { style } = page.canvas,
          sizes = () => [style.minWidth, style.maxWidth, style.minHeight, style.maxHeight, style.transition],
          place = () => [style.position, style.left, style.top, style.right, style.bottom];
        assert.deepEqual(sizes(), ['506.25px', '506.25px', '900px', '900px', 'none']);
        assert.deepEqual(place(), moved);
        page.resize(600, 900);
        assert.deepEqual([sizes(), place()], [Array(5).fill(''), Array(5).fill('')]);
      }
    );
});

test('BG30 in an element of its own orientation, and with orientation any, a game is as it is without the option', async () => {
  const log = it => ({
    ...shown(it),
    unit: it.game.unitsPerCssPixel,
    box: it.page.boxOf(it.page.canvas),
    written: it.page.written
  });
  for (const { orientation, design, phone } of MADE_FOR)
    for (const fit of ['none', ...FITS])
      for (const hand of ['finger', 'mouse']) {
        const name = [orientation, fit, hand].join(' ');
        // The phone held the game's way, and a square element, which is of both orientations.
        for (const look of [
          { width: phone.height, height: phone.width, hand },
          { width: 500, height: 500, hand }
        ]) {
          const before = await onPage(look, { ...design, fit }, log);
          assert.deepEqual(await onPage(look, { ...design, fit, orientation }, log), before, name);
        }
        // With `any` the engine asks the page for nothing else either, whichever way the phone is held.
        const turning = it => {
          const { page } = it,
            told = [];
          it.game.onScreenChange(screen => told.push(screen));
          const first = log(it);
          page.resize(phone.height, phone.width);
          page.resize(phone.width, phone.height);
          return { first, last: log(it), asked: page.asked, told };
        };
        assert.deepEqual(
          await onPage({ ...phone, hand }, { ...design, fit, orientation: 'any' }, turning),
          await onPage({ ...phone, hand }, { ...design, fit }, turning),
          name
        );
      }
});

test('BG31 what covers the edges of the window is out of the safe part of a turned stage, and of one in its box', async () => {
  // A phone's notch, its home bar and two rounded corners, each of another size.
  const covered = { top: 47, right: 5, bottom: 34, left: 11 },
    element = { left: 20, top: 30, width: 350, height: 780 };
  const free = ({ width, height }) => [covered.left, covered.top, width - covered.right, height - covered.bottom],
    inner = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  /** The safe part as the page has it, which is what the window leaves free of the canvas and its element. */
  const holds = (it, look, message, open = free(look)) => {
    const { game, page } = it,
      { x, y, width, height } = game.screen.safe,
      a = page.pointOf(game.frame, x, y),
      b = page.pointOf(game.frame, x + width, y + height);
    near(
      [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)],
      inner(open, sides(page.boxOf(page.canvas))),
      message,
      1e-3
    );
  };
  for (const { orientation, design, phone } of MADE_FOR)
    for (const fit of FITS.slice(0, 6))
      for (const hand of ['finger', 'mouse']) {
        const name = [orientation, fit, hand].join(' '),
          look = { ...phone, hand },
          options = { ...design, fit, orientation };
        await onPage({ ...look, insets: covered }, options, it => holds(it, look, name + ', the page says'));
        await onPage(look, { ...options, insets: covered }, it => holds(it, look, name + ', the game says'));
        // A tool stands in for the phone, whatever the page says.
        const before = Object.getOwnPropertyDescriptor(globalThis, '__egretAgent');
        Object.defineProperty(globalThis, '__egretAgent', { configurable: true, value: { insets: covered } });
        try {
          await onPage({ ...look, insets: { ...covered, top: 0 } }, options, it =>
            holds(it, look, name + ', a tool says')
          );
        } finally {
          if (before) Object.defineProperty(globalThis, '__egretAgent', before);
          else delete globalThis.__egretAgent;
        }
      }
  // The insets are the window's: an element in from its edges is covered by less of them, and on the right by none.
  const look = { width: 390, height: 844 },
    { orientation, design } = MADE_FOR[0];
  for (const fit of ['contain', 'expand'])
    await onPage({ ...look, element, insets: covered }, { ...design, fit, orientation }, it =>
      holds(it, look, 'an element in the window, ' + fit)
    );
  // Turned clockwise the stage's left is the window's top, and what covers it there is all the notch.
  await onPage({ ...look, insets: covered }, { ...design, fit: 'expand', orientation }, ({ game }) => {
    const { safe, scale, width, height } = game.screen;
    // A stage of whole units leaves up to half a unit on each side of the window.
    near([safe.x, safe.y], [47 / scale, 5 / scale], 'landscape', 0.5);
    near([width - safe.x - safe.width, height - safe.y - safe.height], [34 / scale, 11 / scale], 'landscape', 0.5);
  });
  await onPage(
    { width: 844, height: 390, insets: covered },
    { ...MADE_FOR[1].design, fit: 'expand', orientation: 'portrait' },
    ({ game }) => {
      const { safe, scale, width, height } = game.screen;
      near([safe.x, safe.y], [34 / scale, 11 / scale], 'portrait', 0.5);
      near([width - safe.x - safe.width, height - safe.y - safe.height], [47 / scale, 5 / scale], 'portrait', 0.5);
    }
  );
});

test('BG32 a game tells of every turn of the phone, there and back, once the canvas lies as it says', async () => {
  for (const { orientation, design, phone } of MADE_FOR)
    for (const fit of FITS)
      await onPage(phone, { ...design, fit, orientation }, it => {
        const { game, page } = it,
          name = orientation + ' ' + fit,
          told = [];
        const first = game.screen;
        game.onScreenChange(screen => {
          assert.equal(screen, game.screen);
          mapsBack(it, name);
          told.push([page.canvas.style.transform === '' ? 'upright' : 'turned', screen]);
        });
        for (let twice = 0; twice < 2; twice++) {
          page.resize(phone.height, phone.width);
          page.resize(phone.width, phone.height);
        }
        // The game is as large either way: only the canvas is turned.
        assert.deepEqual(
          told,
          ['upright', 'turned', 'upright', 'turned'].map(way => [way, first]),
          name
        );
        assert.equal(first.orientation, orientation, name);
        // The same size again is no news.
        page.resize(phone.width, phone.height);
        assert.equal(told.length, 4, name);
      });
  // A phone's bars give the turned stage another size.
  await onPage(
    { width: 390, height: 844 },
    { width: 1280, height: 720, fit: 'expand', orientation: 'landscape' },
    ({ game, page }) => {
      const told = [];
      game.onScreenChange(({ width, height }) => told.push([width, height]));
      page.resize(390, 700);
      page.resize(390, 844);
      assert.deepEqual(told, [
        [1292, 720],
        [1558, 720]
      ]);
      assert.deepEqual([game.frame.width, game.frame.height], [1558, 720]);
    }
  );
});

test('BG33 while text is typed a game stays turned, or not turned, as it was', async () => {
  const upright = ({ canvas }) => canvas.style.transform === '';
  const portrait = { width: 720, height: 1280, fit: 'contain', orientation: 'portrait' },
    landscape = { width: 1280, height: 720, fit: 'contain', orientation: 'landscape' };
  // The keyboard leaves an upright phone a wide window: a portrait game stays upright in it.
  await onPage({ width: 390, height: 844 }, portrait, ({ game, page }) => {
    const field = page.focus('input', { type: 'text' });
    page.resize(390, 380);
    assert.ok(upright(page));
    near([game.screen.scale], [380 / 1280], 'planned for what the keyboard leaves');
    for (let i = 0; i < 3; i++) assert.equal(page.pass(), 1, 'a field that is typed in is looked at again');
    assert.ok(upright(page));
    // The field goes first and the keyboard after it.
    field.remove();
    page.pass();
    assert.ok(upright(page), 'the window has not its height again');
    assert.equal(page.pass(), 0, 'nothing is waited for once nothing is typed');
    page.resize(390, 600);
    assert.ok(upright(page));
    page.resize(390, 844);
    page.resize(844, 390);
    assert.ok(!upright(page), 'the phone was turned');
  });
  // A landscape game that is turned stays turned, where the same window would have it upright.
  await onPage({ width: 390, height: 844 }, landscape, ({ page }) => {
    assert.ok(!upright(page));
    page.focus('textarea');
    page.resize(390, 380);
    assert.ok(!upright(page));
    page.document.activeElement = page.document.body;
    page.pass();
    assert.ok(!upright(page));
    page.resize(390, 844);
    assert.ok(!upright(page));
  });
  // The phone itself turned with a field open: the game follows once the field is gone, though no event tells of it.
  await onPage({ width: 390, height: 844 }, portrait, ({ page }) => {
    const field = page.focus('div', { isContentEditable: true });
    page.resize(844, 390);
    assert.ok(upright(page));
    page.pass();
    assert.ok(upright(page));
    field.remove();
    page.pass();
    assert.ok(!upright(page));
  });
  // A field in a component's own tree is one too. One that is pressed or picked from opens no keyboard.
  for (const [tag, fields, typed] of [
    ['x-form', { shadowRoot: { activeElement: { tagName: 'INPUT', type: 'search' } } }, true],
    ['input', { type: 'number' }, true],
    ['input', { type: 'checkbox' }, false],
    ['input', { type: 'button' }, false],
    ['button', {}, false],
    ['a', {}, false]
  ])
    await onPage({ width: 390, height: 844 }, portrait, ({ page }) => {
      page.focus(tag, fields);
      page.resize(844, 390);
      assert.equal(upright(page), typed, tag + ' ' + JSON.stringify(fields));
    });
  // A game that ends waits for nothing.
  let left;
  await onPage({ width: 390, height: 844 }, portrait, ({ page }) => {
    left = page;
    page.focus('input', { type: 'text' });
    page.resize(844, 390);
  });
  assert.equal(left.pass(), 0);
});

test('BG34 a page that turns nothing has the game as it is, and the main pointer says who holds the device', async () => {
  const landscape = { width: 1280, height: 720, orientation: 'landscape' },
    phone = { width: 390, height: 844 };
  /** What the game wrote to its canvas, and what it left in the page. */
  const log = it => ({
    ...shown(it),
    written: it.page.written.filter(([tag]) => tag === 'CANVAS'),
    left: it.page.document.body.children.length
  });
  for (const fit of FITS) {
    const { orientation: _made, ...plain } = landscape;
    // A mini-game's stand-in for a page computes no transform. Its host turns the screen.
    const before = await onPage(phone, { ...plain, fit }, log);
    for (const hand of ['finger', 'mouse'])
      assert.deepEqual(
        await onPage({ ...phone, hand, turns: false }, { ...landscape, fit }, log),
        before,
        fit + ' ' + hand
      );
  }
  // Nor does one without a body, or without computed styles, get a failure for it.
  for (const lacks of [
    ({ document }) => (document.body = null),
    ({ window }) => (window.getComputedStyle = undefined),
    ({ window }) => (window.getComputedStyle = () => null)
  ])
    await onPage({ width: 844, height: 390 }, { ...landscape, fit: 'cover' }, ({ page }) => {
      lacks(page);
      page.resize(390, 844);
      assert.equal(page.canvas.style.transform, '');
      page.document.body = page.holder.parentNode.parentNode;
    });
  // Without media queries, or with a stub that answers none, whether the device takes a touch says whether it is held.
  for (const media of [false, () => undefined])
    for (const [hand, turned] of [
      ['finger', true],
      ['mouse', false]
    ])
      await onPage({ ...phone, hand, media }, { ...landscape, fit: 'contain' }, ({ page }) => {
        assert.equal(page.canvas.style.transform !== '', turned, hand);
        assert.equal(page.canvas.style.height, turned ? '390px' : 390 * 0.5625 + 'px', hand);
      });
  // A tablet that gets a mouse, and gives it back.
  await onPage(phone, { ...landscape, fit: 'contain' }, ({ page }) => {
    assert.notEqual(page.canvas.style.transform, '');
    page.take('mouse');
    assert.equal(page.canvas.style.transform, '');
    page.take('finger');
    assert.notEqual(page.canvas.style.transform, '');
  });
});

test('BG35 a finger, a mouse and a pen are where they are on a turned stage, and a finger as wide as it is high', async () => {
  for (const { orientation, design, phone } of MADE_FOR) {
    const told = [];
    await onPage(
      phone,
      { ...design, fit: 'contain', orientation, pointer: true, hover: true, onError: error => told.push(error) },
      ({ game, page }) => {
        const { width, height } = game.frame,
          hovered = [];
        // A target in each corner of the stage and one in its middle, 40 units wide.
        const targets = POINTS.slice(0, 5).map(([across, down], index) => {
          const node = game.stage.addChild(game.scope.use(new egret.Sprite()));
          node.graphics.beginFill(1).drawRect(0, 0, 40, 40).endFill();
          node.hitArea = { x: 0, y: 0, width: 40, height: 40 };
          node.touchEnabled = true;
          node.x = across * (width - 40);
          node.y = down * (height - 40);
          const { begin, tap } = game.pointer.events;
          node.on(begin, ({ payload }) => told.push(['down', index, payload.globalX, payload.globalY]));
          node.on(tap, () => told.push(['tap', index]));
          return node;
        });
        game.hover.observe(({ kind, target }) => hovered.push([kind, targets.indexOf(target)]));
        targets.forEach((node, index) => {
          const x = node.x + 10,
            y = node.y + 25,
            at = page.pointOf(game.frame, x, y);
          page.pointer('pointerdown', at.x, at.y, { width: 9, height: 13 });
          const [contact] = game.pointer.contacts;
          near([contact.globalX, contact.globalY, contact.width, contact.height], [x, y, 13, 9], orientation);
          // Dragged ten units along the stage and five down it.
          const next = page.pointOf(game.frame, x + 10, y + 5);
          page.pointer('pointermove', next.x, next.y, { width: 9, height: 13 });
          near([game.pointer.contacts[0].globalX, game.pointer.contacts[0].globalY], [x + 10, y + 5], orientation);
          page.pointer('pointermove', at.x, at.y);
          page.pointer('pointerup', at.x, at.y);
          assert.equal(game.pointer.contacts.length, 0);
          const [begun, tap, ...more] = told.splice(0);
          assert.deepEqual([begun.slice(0, 2), tap, more], [['down', index], ['tap', index], []]);
          near(begun.slice(2), [x, y], orientation);
          for (const [pointerId, pointerType] of [
            [7, 'mouse'],
            [8, 'pen']
          ])
            page.pointer('pointermove', at.x, at.y, { pointerId, pointerType, buttons: 0 });
        });
        assert.deepEqual(
          hovered.filter(([kind]) => kind === 'enter').map(([, index]) => index),
          [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]
        );
        // The canvas's own first pixel is on the stage, whose far sides are not.
        const box = page.boxOf(page.canvas);
        page.pointer('pointerdown', box.left, box.top);
        assert.equal(told.length, 1, orientation);
        assert.equal(told[0][1], orientation === 'landscape' ? 2 : 1, 'the corner of the stage that is there');
        page.pointer('pointerup', box.left, box.top);
        told.length = 0;
        // Turned back it is pressed as any canvas is, and turned once more as before.
        for (const [wide, high] of [
          [phone.height, phone.width],
          [phone.width, phone.height]
        ]) {
          page.resize(wide, high);
          const at = page.pointOf(game.frame, targets[3].x + 1, targets[3].y + 1);
          page.pointer('pointerdown', at.x, at.y);
          page.pointer('pointerup', at.x, at.y);
          assert.deepEqual(
            told.splice(0).map(row => row.slice(0, 2)),
            [
              ['down', 3],
              ['tap', 3]
            ]
          );
        }
      }
    );
    assert.deepEqual(told, []);
  }
});

test("BG36 a turn that is not the engine's own is refused as before, and says why", async () => {
  const words =
    'the canvas has a CSS transform that rotates, skews or mirrors it; only moving and positive scaling are supported';
  const design = { width: 1280, height: 720, fit: 'contain', orientation: 'landscape' };
  /** What a press and a movement of the mouse are told once the page has this style. */
  const refused = async (look, change, options = design) => {
    const told = [];
    await onPage(
      look,
      { ...options, pointer: true, hover: true, onError: error => told.push(error) },
      ({ game, page }) => {
        const at = page.pointOf(game.frame, 640, 360);
        change(page);
        page.pointer('pointerdown', at.x, at.y);
        assert.equal(game.pointer.contacts.length, 0);
        page.pointer('pointermove', at.x, at.y, { pointerId: 7, pointerType: 'mouse', buttons: 0 });
      }
    );
    assert.deepEqual(told.map(error => error.code).sort(), [
      'HOVER_INPUT_SURFACE_INVALID',
      'POINTER_INPUT_SURFACE_INVALID'
    ]);
    return told.find(error => error.code === 'POINTER_INPUT_SURFACE_INVALID').cause.message;
  };
  const phone = { width: 390, height: 844 },
    turned = 'matrix(0, 1, -1, 0, 0, 0)';
  // The page turns a canvas the engine has upright, with the option and without it.
  const own = page => (page.canvas.style.transform = turned);
  assert.equal(await refused({ width: 844, height: 390 }, own), words);
  assert.equal(await refused(phone, own, { ...design, orientation: 'any' }), words);
  // It turns one the engine has turned the other way, further, or to another size.
  for (const other of ['matrix(0, -1, 1, 0, 0, 0)', 'matrix(-1, 0, 0, -1, 0, 0)', 'matrix(0, 2, -2, 0, 0, 0)', 'none'])
    assert.equal(await refused(phone, page => (page.canvas.style.transform = other)), words, other);
  // Or an element around it.
  assert.equal(
    await refused(phone, page => (page.holder.style.transform = turned)),
    words.replace('the canvas', 'an element around the canvas')
  );
});

test('BG37 the older mouse input and a touch stick read a turned canvas too', async () => {
  const { createMouseInput } = await import('@egret/engine/web/input'),
    { createInputActions } = await import('@egret/engine/kit'),
    { createTouchStick } = await import('@egret/engine/web/kit');
  for (const { orientation, design, phone } of MADE_FOR)
    await onPage(phone, { ...design, fit: 'contain', orientation }, ({ game, page }) => {
      const { width, height } = game.frame,
        mouse = createMouseInput({ engine: game.engine, scope: game.scope, width, height }),
        tapped = [];
      POINTS.slice(0, 5).forEach(([across, down], index) => {
        const node = game.stage.addChild(game.scope.use(new egret.Sprite()));
        node.hitArea = { x: 0, y: 0, width: 40, height: 40 };
        node.touchEnabled = true;
        node.x = across * (width - 40);
        node.y = down * (height - 40);
        node.on(mouse.events.activate, () => tapped.push(index));
        const at = page.pointOf(game.frame, node.x + 10, node.y + 25);
        page.pointer('pointerdown', at.x, at.y, { pointerType: 'mouse' });
        page.pointer('pointerup', at.x, at.y, { pointerType: 'mouse' });
      });
      assert.deepEqual(tapped, [0, 1, 2, 3, 4], orientation);
      mouse.dispose();
      // A stick in the left half of the stage, pushed to the right and then down as the game is seen.
      const actions = createInputActions({
          move: { kind: 'vector', up: [], down: [], left: [], right: [], sticks: ['Touch:stick'] }
        }),
        stick = createTouchStick(page.canvas, actions, { radius: 20 });
      const pushed = (x, y, ...to) => {
        const at = page.pointOf(game.frame, x, y),
          next = page.pointOf(game.frame, x + to[0], y + to[1]);
        page.pointer('pointerdown', at.x, at.y);
        page.pointer('pointermove', next.x, next.y);
        const { x: right, y: down } = actions.vector('move');
        page.pointer('pointerup', next.x, next.y);
        return [right, down];
      };
      near(pushed(width * 0.2, height * 0.8, 200, 0), [1, 0], orientation);
      near(pushed(width * 0.2, height * 0.8, 0, 200), [0, 1], orientation);
      near(pushed(width * 0.7, height * 0.2, 200, 0), [0, 0], orientation + ', outside its half');
      stick.dispose();
      // Any other turn is refused here as before.
      page.canvas.style.transform = 'matrix(0, 2, -2, 0, 0, 0)';
      assert.throws(
        () => createMouseInput({ engine: game.engine, scope: game.scope, width, height }),
        coded('MOUSE_INPUT_SURFACE_INVALID')
      );
    });
});

test('BG38 the text field, the semantic tree and the stats panel lie over a turned canvas, turned with it', async () => {
  const { createBrowserTextInput } = await import('@egret/engine/web/text-input'),
    { createUiSemantics } = await import('@egret/engine/ui/semantics'),
    { createBrowserSemantics } = await import('@egret/engine/web/semantics');
  const place = { x: 90, y: 40, width: 300, height: 50 };
  /** Runs with a game that has a field open and a control in its tree, and with `lies`, which holds them to its canvas. */
  const overlaid = (look, options, name, use) =>
    onPage(look, options, ({ game, page }) => {
      const { width, height } = game.frame;
      const input = createBrowserTextInput({ canvas: page.canvas, logicalWidth: width, logicalHeight: height }),
        semantics = createUiSemantics();
      // What an application does with another size of its stage.
      game.onScreenChange(screen => {
        input.resize(screen.width, screen.height);
        tree.sync(screen);
      });
      semantics.add({ id: 'go', role: 'button', describe: () => ({ name: 'Go', bounds: place }) });
      semantics.publish();
      const tree = createBrowserSemantics({ semantics, canvas: page.canvas, width, height });
      input.open({ ...place, value: 'abc' });
      const field = page.document.activeElement;
      /** Each lies on what the CSS of the canvas makes of the same rectangle of the stage. */
      const lies = (way, message) => {
        const stage = game.frame,
          rect = ({ x, y, width: wide, height: high }) => {
            const a = page.pointOf(stage, x, y),
              b = page.pointOf(stage, x + wide, y + high);
            return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
          };
        near(sides(page.boxOf(field)), rect(place), name + ', the field ' + message, 1e-6);
        near(sides(page.boxOf(tree.container)), sides(page.boxOf(page.canvas)), name + ', the tree ' + message);
        near(sides(page.boxOf(tree.elementOf('go'))), rect(place), name + ', a control ' + message);
        // Its lines run along the stage, not only its box: the same quarter turn, whatever its size.
        const signs = node =>
          (/^matrix\((.*)\)$/.exec(node.style.transform)?.[1] ?? '1, 0, 0, 1, 0, 0')
            .split(', ')
            .slice(0, 4)
            .map(value => Math.sign(Number(value)) + 0)
            .join(', ');
        assert.deepEqual([signs(field), signs(tree.container)], [way, way], name + ' ' + message);
      };
      use({ game, page, lies });
      tree.dispose();
      semantics.dispose();
      input.dispose();
    });
  // The page may show the element that holds the game at half its size: what is fixed in it is then laid out in it.
  for (const { orientation, design, phone, turn } of MADE_FOR)
    for (const scale of [1, 0.5]) {
      const name = orientation + ' at ' + scale,
        options = { ...design, fit: 'expand', orientation, stats: true };
      await overlaid({ ...phone, scale }, options, name, ({ game, page, lies }) => {
        lies(turn, 'at first');
        // With the field open the game stays turned: the window is as wide as it was high, and so is the stage.
        page.resize(phone.height, phone.width);
        assert.ok(Math.abs(game.frame.width / game.frame.height - phone.width / phone.height) < 1e-2, name);
        lies(turn, 'while text is typed');
        page.document.activeElement = page.document.body;
        page.pass();
        lies('1, 0, 0, 1', 'turned back');
        page.resize(phone.width, phone.height);
        lies(turn, 'turned again');
        // The panel is moved at a frame: its corner is the stage's.
        if (scale === 1) {
          const { element } = game.stats,
            corner = page.pointOf(game.frame, 0, 0);
          game.stats.sample({ now: 1000 });
          assert.deepEqual(
            [element.style.transform, element.style.transformOrigin],
            [`matrix(${turn}, 0, 0)`, '0 0'],
            name
          );
          near(
            [Number.parseFloat(element.style.left), Number.parseFloat(element.style.top)],
            [corner.x, corner.y],
            name
          );
          page.resize(phone.height, phone.width);
          game.stats.sample({ now: 2000 });
          assert.equal(element.style.transform, 'none', name);
        }
      });
    }
  // Beside a mouse the window may only move the game, whose canvas keeps its size and tells no observer of it.
  await overlaid(
    { width: 1440, height: 900, hand: 'mouse' },
    { ...MADE_FOR[1].design, fit: 'contain', orientation: 'portrait' },
    'beside a mouse',
    ({ page, lies }) => {
      const { width, height } = page.canvas.style;
      lies('1, 0, 0, 1', 'at first');
      for (const wide of [600, 1100, 1440]) {
        page.resize(wide, 900);
        assert.deepEqual([page.canvas.style.width, page.canvas.style.height], [width, height]);
        lies('1, 0, 0, 1', 'in a window ' + wide + ' wide');
      }
    }
  );
});

test('BG39 a turned canvas lies in the middle of its element wherever the page puts it, and the page has it back', async () => {
  const design = { width: 1688, height: 780, orientation: 'landscape' },
    phone = { width: 390, height: 844 };
  for (const look of [
    { element: { left: 20, top: 30, width: 350, height: 780 } },
    { element: { left: 20, top: 30, width: 340, height: 770 }, border: 5 },
    { centred: true },
    { centred: true, border: 5, element: { left: 20, top: 30, width: 340, height: 770 }, scale: 0.5 },
    { scale: 1.5, element: { left: 0, top: 0, width: 260, height: 560 } },
    // One in a page that is written down and to the left, and one that the page's own rules would stretch.
    { written: 'down', element: { left: 20, top: 30, width: 350, height: 780 } },
    { forces: true }
  ])
    for (const fit of ['contain', 'expand', 'cover', 'stretch'])
      await onPage({ ...phone, ...look }, { ...design, fit }, it => {
        const { page } = it,
          around = page.boxOf(page.holder),
          box = page.boxOf(page.canvas),
          name = fit + ' in ' + JSON.stringify(look);
        near(
          [box.left + box.width / 2, box.top + box.height / 2],
          [around.left + around.width / 2, around.top + around.height / 2],
          name,
          0.02
        );
        mapsBack(it, name);
      });
  // What the page itself gave the canvas is what it has again once the game has ended.
  const ports = glPorts(),
    page = laidOutPage({ ports, ...phone }),
    { canvas } = page;
  const its = {
    transform: 'none',
    transformOrigin: '0 0',
    transition: 'all 1s',
    minWidth: '10px',
    minHeight: '20px',
    maxWidth: '2000px',
    maxHeight: '3000px',
    marginRight: '3px',
    marginBottom: '4px'
  };
  Object.assign(canvas.style, its);
  const own = () => Object.fromEntries(Object.keys(its).map(name => [name, canvas.style[name]]));
  const names = Object.keys(page.globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(page.globals))
    Object.defineProperty(globalThis, name, { configurable: true, value });
  try {
    const options = { ...quietGame, ...design, fit: 'contain', fitTo: page.holder, canvas, backend: 'webgl2' };
    // A game after another on the same canvas begins with one that lies upright, and its input takes it.
    for (let i = 0; i < 2; i++) {
      const game = await createBrowserGame({ ...options, pointer: true });
      assert.deepEqual(own(), {
        transform: 'matrix(0, 1, -1, 0, 227, 227)',
        transformOrigin: '50% 50%',
        transition: 'none',
        minWidth: '844px',
        minHeight: '390px',
        maxWidth: '844px',
        maxHeight: '390px',
        marginRight: '0px',
        marginBottom: '0px'
      });
      page.resize(844, 390);
      assert.deepEqual(own(), its, 'upright it is laid out as the page has it');
      page.resize(390, 844);
      await game.dispose();
      assert.deepEqual(own(), its);
      page.resize(400, 800);
      assert.deepEqual(own(), its, 'a game that has ended places nothing');
      page.resize(390, 844);
    }
    // One that does not start gives it back too.
    await assert.rejects(createBrowserGame({ ...options, autoStart: true }), error => error instanceof Error);
    assert.deepEqual(own(), its);
  } finally {
    for (const [name, descriptor] of names)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
  }
});

// Break caught: a canvas that is laid out as wide as the phone is high and holds its element open to that, or one that
// was upright before the phone was turned and does: the element is then square, and the game upright and out of view.
test('BG41 a phone turned there and back finds the game in all of an element that grows with what it holds', async () => {
  for (const { orientation, design, phone, turn } of MADE_FOR)
    for (const fit of FITS.filter(fit => fit !== 'cover'))
      for (const look of [{}, { centred: true }, { written: 'right' }]) {
        const name = [orientation, fit, JSON.stringify(look)].join(' '),
          ports = glPorts();
        // The page's canvas is large before a game is on it.
        ports.canvas.width = ports.canvas.height = 2000;
        await onPage({ ...phone, ...look, ports, grows: true }, { ...design, fit, orientation }, it => {
          const { game, page } = it,
            told = [];
          game.onScreenChange(screen => told.push(screen));
          const lies = ({ width, height }, turned) => {
            assert.deepEqual([page.holder.clientWidth, page.holder.clientHeight], [width, height], name);
            assert.equal(page.canvas.style.transform.startsWith('matrix(' + turn), turned, name);
            const around = page.boxOf(page.holder),
              box = page.boxOf(page.canvas);
            // Upright it lies as it does without the option: moved by an element that centres it, or at the right.
            if (turned || Object.keys(look).length === 0)
              near(
                [box.left + box.width / 2, box.top + box.height / 2],
                [around.left + around.width / 2, around.top + around.height / 2],
                name,
                1e-3
              );
            mapsBack(it, name);
            const { width: wide, height: high } = page.canvas.style;
            return { screen: game.screen, frame: game.frame, size: [wide, high] };
          };
          // The game is as large either way, and only the canvas is turned.
          const first = lies(phone, true);
          for (let twice = 0; twice < 2; twice++) {
            page.resize(phone.height, phone.width);
            assert.deepEqual(lies({ width: phone.height, height: phone.width }, false), first, name);
            page.resize(phone.width, phone.height);
            assert.deepEqual(lies(phone, true), first, name);
          }
          assert.equal(told.length, 4, name);
          // Turned while text was typed, it follows once the field is gone. The canvas that held the element open until
          // then takes nothing from the safe part of the stage.
          const field = page.focus('input', { type: 'text' });
          page.resize(phone.height, phone.width);
          assert.ok(page.canvas.style.transform.startsWith('matrix(' + turn), name);
          field.remove();
          page.pass();
          assert.deepEqual(lies({ width: phone.height, height: phone.width }, false), first, name);
        });
      }
  // Of a window that is made less wide only, or less high, the element shows nothing: the canvas holds it open.
  for (const { orientation, design } of MADE_FOR)
    for (const fit of ['contain', 'expand', 'stretch'])
      for (const hand of ['mouse', 'finger'])
        for (const written of ['left', 'right'])
          await onPage(
            { width: 1440, height: 900, grows: true, hand, written },
            { ...design, fit, orientation },
            it => {
              const { page } = it;
              for (const [wide, high] of [
                [600, 900],
                [1440, 900],
                [1440, 500],
                [600, 500],
                [1440, 900]
              ]) {
                const name = [orientation, fit, hand, written, wide, high].join(' ');
                page.resize(wide, high);
                near(sides(page.boxOf(page.holder)), [0, 0, wide, high], name);
                mapsBack(it, name);
              }
            }
          );
  // An element as high as what it holds, with a line of text above the canvas, has no height of its own that a game
  // could be fitted to. In a window that is lower the game comes to the size it has without the option, and to rest.
  for (const { orientation, design, phone } of MADE_FOR)
    for (const hand of ['finger', 'mouse'])
      for (const high of [150, 2000]) {
        const rests = made => {
          const ports = glPorts(),
            element = { left: 0, top: 0, width: phone.width, height: 0 };
          Object.assign(ports.canvas, { width: 300, height: high });
          return onPage(
            { ...phone, ports, hand, element, beside: 40 },
            { ...design, fit: 'contain', orientation: made },
            ({ page }) => {
              page.resize(phone.width, phone.height);
              const { width, height } = page.boxOf(page.canvas);
              return [page.holder.clientHeight, width, height];
            }
          );
        };
        near(await rests(orientation), await rests('any'), [orientation, hand, high].join(' '), 0.1);
      }
  // An element that has no size but its canvas's keeps that one.
  const ports = glPorts();
  Object.assign(ports.canvas, { width: 960, height: 540 });
  await onPage(
    { ...MADE_FOR[0].phone, ports, element: { left: 0, top: 0, width: 0, height: 0 }, grows: true },
    { ...MADE_FOR[0].design, fit: 'contain', orientation: 'landscape' },
    ({ page }) => assert.deepEqual([page.holder.clientWidth, page.holder.clientHeight], [960, 540])
  );
  // The canvas is taken out for a moment to see what size the element is without it, and not where the page is scrolled
  // down, which would lose its place.
  const { design, phone } = MADE_FOR[0],
    side = { width: phone.height, height: phone.width };
  for (const scrollY of [0, 10])
    await onPage({ ...side, grows: true }, { ...design, fit: 'contain', orientation: 'landscape' }, ({ page }) => {
      page.window.scrollY = scrollY;
      page.written.length = 0;
      page.resize(phone.width, phone.height);
      const out = page.written.some(([, name, value]) => name === 'position' && value === 'absolute');
      assert.equal(out, scrollY === 0);
    });
});

// Break caught: a turned canvas half a pixel of the screen off, whose enlarged art has squares of three sizes, and one
// laid out between two pixels, which a browser paints a pixel beside its rectangle: a line of the page is seen there.
test('BG42 a turned canvas lies in the middle of its element to a pixel of the screen, and begins on one', async () => {
  for (const { orientation, design, phone } of MADE_FOR)
    for (const [width, height] of [
      [391, 845],
      [393, 852],
      [412, 915]
    ])
      for (const ratio of [1, 1.5, 2, 2.625, 3])
        for (const options of [
          { ...design, fit: 'expand' },
          { width: design.width / 8, height: design.height / 8, fit: 'contain', wholeScale: true },
          { ...design, fit: 'stretch' }
        ])
          for (const look of [{}, { centred: true, border: 5, scale: 0.5 }, { written: 'right', grows: true }]) {
            const window = phone.width < phone.height ? { width, height } : { width: height, height: width };
            await onPage({ ...window, ...look, ratio }, { ...options, orientation }, it => {
              const { page } = it,
                name = [orientation, width, ratio, options.fit, JSON.stringify(look)].join(' '),
                around = page.boxOf(page.holder),
                box = page.boxOf(page.canvas),
                corner = [box.left * ratio, box.top * ratio];
              near(corner, corner.map(Math.round), name, 0.011 * ratio);
              near(
                [(box.left + box.width / 2) * ratio, (box.top + box.height / 2) * ratio],
                [(around.left + around.width / 2) * ratio, (around.top + around.height / 2) * ratio],
                name,
                0.5 + 0.011 * ratio
              );
              mapsBack(it, name);
              page.canvas.style.transform = 'none';
              const { left, top } = page.boxOf(page.canvas),
                pixels = (Number.isInteger(ratio) ? 1 : ratio) / (look.scale ?? 1),
                from = [left * pixels, top * pixels];
              near(from, from.map(Math.round), name + ', as it is laid out', 0.011 * pixels);
            });
          }
});

test('BG43 the way a page moves its canvas and eases it does not move a turned one, nor show it out of the window', async () => {
  for (const { orientation, design, phone, turn } of MADE_FOR)
    for (const fit of ['contain', 'expand', 'stretch'])
      for (const look of [
        { begins: [0.5, 0.5] },
        { begins: [0.5, 0.5], centred: true },
        { eased: true, centred: true },
        { eased: true }
      ]) {
        const name = [orientation, fit, JSON.stringify(look)].join(' ');
        await onPage(
          { ...phone, ...look },
          { ...design, fit, orientation, pointer: true, onError: assert.ifError },
          it => {
            const { game, page } = it;
            const turned = () => {
              const box = page.boxOf(page.canvas);
              const seen = page.window.getComputedStyle(page.canvas).transform;
              assert.ok(seen.startsWith('matrix(' + turn), name + ': ' + seen);
              near([box.left + box.width / 2, box.top + box.height / 2], [phone.width / 2, phone.height / 2], name);
              // Never, while its place was sought, did it reach out of the window.
              assert.ok(
                page.reached.right <= phone.width + 1e-6 && page.reached.bottom <= phone.height + 1e-6,
                name + ' ' + JSON.stringify(page.reached)
              );
              const { width, height } = game.frame,
                at = page.pointOf(game.frame, width / 4, height / 4);
              page.pointer('pointerdown', at.x, at.y);
              near([game.pointer.contacts[0].globalX, game.pointer.contacts[0].globalY], [width / 4, height / 4], name);
              page.pointer('pointerup', at.x, at.y);
            };
            turned();
            page.resize(phone.height, phone.width);
            assert.equal(page.window.getComputedStyle(page.canvas).transform, 'none', name + ', upright at once');
            if (look.eased && !look.centred) {
              // What lies over the canvas is placed now, and hears of no transition's end.
              const box = page.boxOf(page.canvas);
              near([box.left + box.width / 2, box.top + box.height / 2], [phone.height / 2, phone.width / 2], name);
            }
            page.reached.right = page.reached.bottom = 0;
            page.resize(phone.width, phone.height);
            turned();
          }
        );
      }
  // An element shown as nothing yet is not measured: the canvas is in its place once the element is shown.
  for (const { orientation, design, phone } of MADE_FOR)
    await onPage({ ...phone, centred: true, scale: 0 }, { ...design, fit: 'contain', orientation }, ({ page }) => {
      page.holder.parentNode.style.transform = '';
      const box = page.boxOf(page.canvas);
      near([box.left + box.width / 2, box.top + box.height / 2], [phone.width / 2, phone.height / 2], orientation);
    });
});

// Break caught: a game whose phone was turned behind a menu of the page came back out of its place, and its input and
// semantic tree took its turn for one that the page had made.
test('BG44 a canvas that the page hides, or takes out, while the window turns is in its place once it is back', async () => {
  const { createUiSemantics } = await import('@egret/engine/ui/semantics'),
    { createBrowserSemantics } = await import('@egret/engine/web/semantics');
  const ways = {
    hidden: [canvas => (canvas.style.display = 'none'), canvas => (canvas.style.display = 'block')],
    'taken out': [canvas => canvas.remove(), (canvas, holder) => holder.appendChild(canvas)]
  };
  const places = [
    {},
    { centred: true },
    { joined: true },
    { grows: true },
    { written: 'right' },
    { written: 'down' },
    { border: 5, scale: 0.5 }
  ];
  for (const { orientation, design, phone, turn } of MADE_FOR)
    for (const hand of ['finger', 'mouse'])
      for (const [way, [hide, show]] of Object.entries(ways))
        for (const place of places) {
          const name = [orientation, hand, way, JSON.stringify(place)].join(' '),
            errors = [],
            onError = error => errors.push(error);
          await onPage(
            { width: phone.height, height: phone.width, hand, ...place },
            { ...design, fit: 'expand', orientation, pointer: true, hover: true, onError },
            it => {
              const { game, page } = it,
                semantics = createUiSemantics(),
                { width, height } = game.frame,
                tree = createBrowserSemantics({ semantics, canvas: page.canvas, width, height, onError });
              if (way === 'hidden') game.onScreenChange(screen => tree.sync(screen));
              hide(page.canvas);
              page.resize(phone.width, phone.height);
              page.window.dispatchEvent(new Event('orientationchange'));
              show(page.canvas, page.holder);
              page.pass();
              const [around, box] = [page.holder, page.canvas].map(node => page.boxOf(node));
              near(
                [box.left + box.width / 2, box.top + box.height / 2],
                [around.left + around.width / 2, around.top + around.height / 2],
                name
              );
              assert.equal(
                page.window.getComputedStyle(page.canvas).transform.startsWith('matrix(' + turn),
                hand === 'finger',
                name
              );
              mapsBack(it, name);
              const { frame } = game,
                at = page.pointOf(frame, frame.width / 4, frame.height / 4);
              page.pointer('pointerdown', at.x, at.y);
              const [contact] = game.pointer.contacts;
              near([contact.globalX, contact.globalY], [frame.width / 4, frame.height / 4], name);
              page.pointer('pointerup', at.x, at.y);
              assert.deepEqual([errors, tree.state], [[], 'active'], name);
              tree.dispose();
              semantics.dispose();
            }
          );
        }
});

test('BG40 play gives a turned game its pointer, its touch controls, and what it tells a tool, as they are seen', async t => {
  const { play } = await import('@egret/engine/play');
  for (const { orientation, design, phone, turn } of MADE_FOR)
    await t.test(orientation, async t => {
      const page = laidOutPage({ ports: glPorts({ workingEncoding: 0x2601 }), ...phone, empty: true }),
        frames = [],
        errors = [],
        turned = [],
        told = {};
      stand(t, {
        ...page.globals,
        requestAnimationFrame: callback => frames.push(callback),
        cancelAnimationFrame: () => (frames.length = 0),
        __egretAgent: { controls: (controls, screen) => Object.assign(told, { controls, screen }) }
      });
      let icon,
        now = 0,
        moved = [0, 0];
      const game = await play({
        ...design,
        fit: 'expand',
        orientation,
        backend: 'webgl2',
        audio: false,
        parent: page.holder,
        onError: error => errors.push(error),
        setup(g) {
          icon = g.rect(200, 300, 90, 40, 0xff0000);
          g.onTap(icon, () => told.tapped++, { name: 'Go' });
          g.touchButton('A', { x: 500, y: 500, key: 'space', radius: 40, always: true });
          g.touchStick({ x: 200, y: 600, radius: 52, always: true });
          g.touchStick({ radius: 100, floating: { area: { x: 560, y: 40, width: 150, height: 150 }, deadZonePx: 8 } });
        },
        arrange: g => turned.push([g.orientation, g.browser.unitsPerCssPixel]),
        update: (_seconds, g) => (moved = [moved[0] + g.pointer.dx, moved[1] + g.pointer.dy])
      });
      const step = () => {
        for (const callback of frames.splice(0)) callback((now += 300));
        assert.deepEqual(errors, []);
      };
      const stage = () => game.browser.frame,
        at = ({ x, y }) => page.pointOf(stage(), x, y);
      /** The rectangle on the page of one of the stage. */
      const seen = ({ x, y, width, height }) => {
        const a = at({ x, y }),
          b = at({ x: x + width, y: y + height });
        return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
      };
      const box = ({ x, y, width, height }) => [x, y, x + width, y + height];
      /** Everything play works out from where the canvas is, in the window as it is now. */
      const holds = (way, message) => {
        const name = orientation + ', ' + message,
          { width, height } = page.boxOf(page.canvas),
          own = way ? { width: height, height: width } : { width, height };
        assert.equal(page.canvas.style.transform.startsWith('matrix(' + turn), way, name);
        assert.equal(game.orientation, orientation, name);
        const unit = Math.max(stage().width / own.width, stage().height / own.height);
        near([game.browser.unitsPerCssPixel], [unit], name);
        // A tool is told a few times a second where the control and the safe part are on the page.
        delete told.controls;
        for (let i = 0; i < 8 && told.controls === undefined; i++) step();
        const go = told.controls.find(control => control.name === 'Go');
        near(box(go), seen({ ...icon.localToGlobal(-45, -20), width: 90, height: 40 }), name, 1e-3);
        near(box(told.screen.safe), seen(game.browser.screen.safe), name);
        // The mouse is where it is seen, and moves the way it is seen to move.
        const design = { x: 300, y: 210 },
          from = at(game.toStage(design.x - 20, design.y - 8)),
          to = at(game.toStage(design.x, design.y)),
          mouse = { pointerId: 9, pointerType: 'mouse', buttons: 0 };
        page.pointer('pointermove', from.x, from.y, mouse);
        step();
        moved = [0, 0];
        page.pointer('pointermove', to.x, to.y, { ...mouse, movementX: to.x - from.x, movementY: to.y - from.y });
        step();
        near([game.pointer.x, game.pointer.y], [design.x, design.y], name);
        // Each side of the stage has its own size of a unit: whole units take all of the window.
        near(moved, [(20 * own.width) / stage().width, (8 * own.height) / stage().height], name);
        // A finger on the button holds its key, one on the stick pushes it, and one on the icon taps it.
        const press = (x, y, ...to) => {
          const point = at(game.toStage(x, y));
          page.pointer('pointerdown', point.x, point.y);
          if (to.length > 0) {
            const next = at(game.toStage(x + to[0], y + to[1]));
            page.pointer('pointermove', next.x, next.y);
          }
          step();
          const { x: across, y: down } = game.keys.axis(),
            is = [game.keys.down('space'), across, down];
          const last = at(game.toStage(x + (to[0] ?? 0), y + (to[1] ?? 0)));
          page.pointer('pointerup', last.x, last.y);
          step();
          return is;
        };
        assert.deepEqual(press(500, 500), [true, 0, 0], name);
        near(press(200, 600, 300, 0).slice(1), [1, 0], name + ', the stick to the right');
        near(press(200, 600, 0, 300).slice(1), [0, 1], name + ', the stick down');
        // A stick that starts under the finger moves once the finger has gone 8 CSS pixels, whichever way.
        const [across, down] = [(8 * stage().width) / own.width, (8 * stage().height) / own.height];
        near(press(600, 100, 60, 0).slice(1), [(60 - across) / 100, 0], name + ', a floating stick to the right');
        near(press(600, 100, 0, 60).slice(1), [0, (60 - down) / 100], name + ', a floating stick down');
        told.tapped = 0;
        press(240, 315);
        assert.equal(told.tapped, 1, name);
      };
      try {
        step();
        holds(true, 'at first');
        page.resize(phone.height, phone.width);
        holds(false, 'the phone turned');
        page.resize(phone.width + 40, phone.height);
        holds(true, 'turned back, in another window');
        // Both turns were told, each with the size a unit has then.
        assert.deepEqual(new Set(turned.map(([is]) => is)), new Set([orientation]));
        near([turned.at(-1)[1]], [game.browser.unitsPerCssPixel], orientation);
      } finally {
        game.dispose();
      }
    });
});

test('UI density on a World3D overlay uses its displayed rectangle and the actual planned stage', async t => {
  const { createWorld3DOverlay } = await import('@egret/engine/webgl2/world3d');
  for (const [options, pixels] of [
    [{}, [960, 540]],
    [{ pixelRatio: 1 }, [480, 270]],
    [{ height: 480, fit: 'contain' }, [960, 960]],
    [{ width: 240, fit: 'cover' }, [960, 1080]],
    [{ width: 240, fit: 'stretch' }, [960, 1080]],
    [{ fit: 'expand' }, [960, 540]],
    [{ fit: 'expand', uiScale: { max: 1 } }, [960, 540]]
  ]) {
    await t.test(JSON.stringify(options), async t => {
      const page = laidOutPage({ ports: glPorts(), width: 960, height: 540, empty: true });
      Object.defineProperty(page.globals.Document.prototype, 'activeElement', {
        get: () => page.document.activeElement
      });
      const keys = class extends Event {};
      for (const key of ['key', 'code', 'repeat', 'isComposing', 'altKey', 'ctrlKey', 'metaKey', 'shiftKey'])
        Object.defineProperty(keys.prototype, key, { get: () => false });
      stand(t, {
        ...page.globals,
        KeyboardEvent: keys,
        devicePixelRatio: 1,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame() {}
      });
      const scene = {
        ownerDocument: page.document,
        parentElement: page.holder,
        getBoundingClientRect: () => page.holder.getBoundingClientRect()
      };
      const overlay = await createWorld3DOverlay(scene, { width: 480, height: 270, ...options });
      try {
        const { game, canvas } = overlay;
        assert.ok(game.drawFrame(game.frame));
        assert.deepEqual([canvas.width, canvas.height], pixels, JSON.stringify(options));
      } finally {
        await overlay.dispose();
      }
    });
  }
});

for (const mode of ['on-demand', 'continuous']) {
  test('World3D WebGL2 ' + mode + ' overlay preserves dirty input while the previous frame is pending', async t => {
    const { createWorld3DOverlay } = await import('@egret/engine/webgl2/world3d');
    const ports = glPorts(),
      samples = [],
      errors = [];
    const page = laidOutPage({ ports, width: 128, height: 64, empty: true });
    let requested,
      updates = 0;
    // The overlay enables keyboard input as well. Supply its read-only DOM ports.
    Object.defineProperty(page.globals.Document.prototype, 'activeElement', { get: () => page.document.activeElement });
    const keys = class extends Event {};
    for (const key of ['key', 'code', 'repeat', 'isComposing', 'altKey', 'ctrlKey', 'metaKey', 'shiftKey'])
      Object.defineProperty(keys.prototype, key, { get: () => false });
    stand(t, {
      ...page.globals,
      KeyboardEvent: keys,
      requestAnimationFrame: callback => {
        assert.equal(requested, undefined);
        requested = callback;
        return 1;
      },
      cancelAnimationFrame: () => {
        requested = undefined;
      }
    });
    const step = ms => {
      const callback = requested;
      requested = undefined;
      callback(ms);
    };
    const overlay = await createWorld3DOverlay(
      {
        ownerDocument: page.document,
        parentElement: page.holder,
        getBoundingClientRect: () => page.holder.getBoundingClientRect()
      },
      {
        width: 128,
        height: 64,
        backend: 'webgl2',
        pixelRatio: 1,
        renderMode: mode,
        update: () => {
          updates++;
        },
        onError: e => errors.push(e),
        onFrameTiming: s => samples.push(s)
      }
    );
    const game = overlay.game;
    const checks = () => ports.events.filter(e => e[0] === 'checkFramebufferStatus').length;
    try {
      const face = game.scope.use(new egret.Sprite());
      face.graphics.beginFill(1).drawRect(0, 0, 8, 8).endFill();
      game.stage.addChild(face);
      const before = checks();
      ports.autoSignal = false;
      step(0);
      step(16);
      face.alpha = 0.68;
      game.invalidate();
      step(33);
      assert.deepEqual(errors, []);
      assert.equal(updates, 3);
      if (mode === 'on-demand') {
        assert.deepEqual(
          samples.map(s => s.outcome),
          ['submitted', 'retained', 'backpressure']
        );
        assert.equal(samples[2].pendingFrames, 1);
        assert.equal(checks() - before, 1);
        ports.signalAll();
        await game.host.whenIdle();
        step(50);
        step(66);
        assert.deepEqual(
          samples.slice(3).map(s => s.outcome),
          ['submitted', 'retained']
        );
        assert.equal(updates, 5);
        assert.equal(checks() - before, 1);
        assert.deepEqual(errors, []);
      } else {
        assert.deepEqual(
          samples.map(s => s.outcome),
          ['submitted', 'submitted', 'backpressure']
        );
        assert.equal(checks() - before, 2);
      }
    } finally {
      ports.autoSignal = true;
      ports.signalAll();
      await overlay.dispose();
    }
    assert.equal(page.canvas.parentNode, null);
    assert.equal(requested, undefined);
    assert.equal(ports.live().length, 0);
  });
}

test('Browser games use two WebGL2 submissions unless the caller sets a lower limit', async t => {
  for (const webgl2MaxPendingFrames of [0, 3, 1.5, '1', null]) {
    await t.test('refuses ' + JSON.stringify(webgl2MaxPendingFrames), async child => {
      await assert.rejects(hoverGame(child, { webgl2MaxPendingFrames }), coded('BROWSER_GAME_OPTIONS_INVALID'));
    });
  }
  for (const limit of [undefined, 2, 1]) {
    await t.test('pending limit ' + (limit ?? 'default'), async child => {
      const ports = glCanvas();
      const { game, errors, outcomes, step } = await steppedGame(child, ports, false, {
        renderMode: 'on-demand',
        ...(limit === undefined ? {} : { webgl2MaxPendingFrames: limit })
      });
      try {
        ports.autoSignal = false;
        game.loop.start();
        step(0);
        game.invalidate();
        step(16);
        assert.deepEqual(outcomes, ['submitted', limit === 1 ? 'backpressure' : 'submitted']);
        assert.deepEqual(errors, []);
      } finally {
        ports.autoSignal = true;
        ports.signalAll();
        await game.dispose();
      }
    });
  }
});
