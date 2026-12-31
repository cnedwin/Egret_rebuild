// SPDX-License-Identifier: Apache-2.0
// A transparent Play UI over a separate, caller-owned canvas. Observe both
// surfaces without cancelling events, forwarding them or invoking controls.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createExampleServer } from '../../tools/serve-example.mjs';

const [library, backend = 'webgl2', executablePath] = process.argv.slice(2);
if (!library || !path.isAbsolute(library) || !['webgl2', 'webgpu'].includes(backend) ||
    (executablePath !== undefined && !path.isAbsolute(executablePath)))
  throw Error('Usage: node tests/web/play-pass-through-browser.mjs <absolute Playwright index.mjs> [webgl2|webgpu] [absolute browser executable]');
const { chromium } = await import(pathToFileURL(library).href);
const example = await readFile(new URL('../../examples/play/index.html', import.meta.url), 'utf8');
const { imports } = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/u.exec(example)[1]);
imports['@egret/engine/web/skin'] = '/packages/engine/dist/web/skin.js';

const server = createExampleServer(), serve = server.listeners('request')[0];
server.removeListener('request', serve);
server.on('request', (request, response) => {
  if (request.url !== '/play-pass-through') return void serve(request, response);
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<link rel="icon" href="data:,"><style>body{margin:0;overflow:hidden}#scene{position:fixed;inset:0;width:100%;height:100%}</style>' +
    '<script type="importmap">' + JSON.stringify({ imports }) + '</script><canvas id="scene"></canvas>');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');

const hardware = process.env.EGRET_BROWSER_HARDWARE === '1';
const report = { backend, hardware, steps: [], errors: [], pass: false };
let browser;
try {
  browser = await chromium.launch({
    executablePath,
    args: [
      '--ignore-gpu-blocklist', '--enable-unsafe-webgpu',
      ...(hardware ? ['--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ]
  });
  report.browser = browser.version();
  const context = await browser.newContext({
    viewport: { width: 800, height: 480 }, hasTouch: true, deviceScaleFactor: 2
  });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('response', response => {
    if (response.status() >= 400) report.errors.push(response.status() + ' ' + response.url());
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/play-pass-through');
  await page.evaluate(async backend => {
    const { play } = await import('@egret/engine/play');
    const { createSkinUi } = await import('@egret/engine/web/skin');
    const scene = document.querySelector('#scene');
    scene.getContext('2d').fillRect(0, 0, scene.width, scene.height);
    const source = [], received = [], faults = [];
    let game, taps = 0, frames = 0;
    const onError = error => faults.push(String(error));
    const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
    // Registered before Play, to distinguish real input from the forwarded DOM copy.
    for (const type of types) window.addEventListener(type, event => {
      if (type === 'pointermove' && !event.buttons) return;
      if (event.isTrusted) source.push([event.pointerType, type, event.clientX, event.clientY]);
    }, true);
    const observe = (canvas, name) => {
      for (const type of types) canvas.addEventListener(type, event => {
        if (type === 'pointermove' && !event.buttons) return;
        received.push([name, type, event.isTrusted, event.clientX, event.clientY]);
      }, true);
    };
    observe(scene, 'scene');
    scene.addEventListener('click', e => received.push(['scene', 'click', e.isTrusted, e.clientX, e.clientY]));
    window.fixture = {
      async open(pass) {
        game = await play({
          width: 800, height: 480, fit: 'expand', transparent: true, backend, audio: false,
          ...(pass ? { passThroughTo: scene } : {}),
          setup(g) {
            observe(g.canvas, 'ui');
            const ui = createSkinUi(g, { onError });
            ui.button({ in: ui.screen(), width: 260, height: 72, centerX: 0, centerY: 0,
              text: 'Continue', onTap: () => taps++ });
          },
          onError,
          onFrameTiming(sample) { if (sample.outcome === 'submitted') frames++; }
        });
        return game.browser.backend;
      },
      async close() {
        const old = game.canvas;
        await game.dispose();
        game = undefined;
        return !old.isConnected && scene.isConnected && document.querySelectorAll('canvas').length === 1;
      },
      get frames() { return frames; },
      get ready() {
        if (faults.length) throw Error(faults.join('\n'));
        const rect = game.canvas.getBoundingClientRect(), screen = game.browser.screen;
        return Math.abs(rect.width - innerWidth) < 1 && Math.abs(rect.height - innerHeight) < 1 &&
          (screen.width > screen.height) === (innerWidth > innerHeight);
      },
      read() {
        const result = { source: source.splice(0), received: received.splice(0), taps, frames, faults };
        taps = 0;
        return result;
      }
    };
  }, backend);

  // Read back only after the skin has had a chance to deliver its tap.
  const settle = async () => {
    const before = await page.evaluate(() => window.fixture.frames);
    await page.waitForFunction(n => window.fixture.ready && window.fixture.frames >= n + 2, before, { timeout: 10000 });
  };
  const open = async pass => {
    assert.equal(await page.evaluate(pass => window.fixture.open(pass), pass), backend);
    await settle();
  };
  const close = async () => assert.ok(await page.evaluate(() => window.fixture.close()), 'only the scene remains');
  const check = async (name, perform, owner, flags = {}) => {
    const { touch, cancel, tap, click, bare = false, cross } = flags;
    await perform();
    if (!bare) await settle();
    const row = await page.evaluate(() => window.fixture.read());
    report.steps.push({ name, ...row });
    assert.deepEqual(row.faults, [], name);
    // The browser may coalesce moves. Every delivered move must stay with
    // the original target, including the one over the opposite surface.
    const moves = row.source.filter(([, type]) => type === 'pointermove');
    if (cross) assert.ok(moves.some(([, , x, y]) => x === cross[0] && y === cross[1]), name + ': crossed while held');
    const sequence = ['pointerdown', ...moves.map(() => 'pointermove'), cancel ? 'pointercancel' : 'pointerup'];
    assert.deepEqual(row.source.map(([kind, type]) => [kind, type]), sequence.map(type => [touch ? 'touch' : 'mouse', type]), name);
    const events = row.source.map(([, type, x, y]) => [owner, type, owner === 'ui' || bare, x, y]);
    if (click) events.push(['scene', 'click', bare, ...row.source.at(-1).slice(2)]);
    assert.deepEqual(row.received, events, name + ': exactly one owner and no extra scene click');
    assert.equal(row.taps, tap ? 1 : 0, name + ': button taps');
  };
  const blank = [80, 80], button = [400, 240];
  const mouse = point => () => page.mouse.click(...point);
  const finger = point => () => page.touchscreen.tap(...point);
  const drag = (from, to) => async () => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 4 });
    await page.mouse.up();
  };
  await open(true);
  await check('button', mouse(button), 'ui', { tap: true });
  await check('blank', mouse(blank), 'scene', { click: true });
  await check('button to scene', drag(button, blank), 'ui', { cross: blank });
  await check('scene to button', drag(blank, button), 'scene', { cross: button });

  const cdp = await context.newCDPSession(page);
  const cancelAt = ([x, y]) => async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 7, x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  };
  try {
    await check('cancel scene', cancelAt(blank), 'scene', { touch: true, cancel: true });
    await check('cancel button', cancelAt(button), 'ui', { touch: true, cancel: true });
  } finally {
    await cdp.detach();
  }
  await check('touch scene after cancellation', finger(blank), 'scene', { touch: true, click: true });
  await check('touch button after cancellation', finger(button), 'ui', { touch: true, tap: true });

  await page.setViewportSize({ width: 500, height: 760 });
  await settle();
  const portrait = [250, 380];
  await check('resized button', mouse(portrait), 'ui', { tap: true });
  await check('resized blank', mouse(blank), 'scene', { click: true });
  await close();
  await check('scene without Play', mouse(blank), 'scene', { click: true, bare: true });
  await open(false);
  await check('default blocks empty space', mouse(blank), 'ui');
  await check('default button', mouse(portrait), 'ui', { tap: true });
  await close();
  await open(true);
  await check('reopened blank', mouse(blank), 'scene', { click: true });
  await check('reopened button', mouse(portrait), 'ui', { tap: true });
  await close();
  // A caller can supply both canvases. Passing from A to B must never bounce back into A.
  await page.evaluate(async backend => {
    const {play} = await import('@egret/engine/play');
    const surfaces = [0, 1].map(() => {
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
      document.body.append(canvas);
      return canvas;
    });
    const received = [], games = [];
    for (const [index, canvas] of surfaces.entries()) {
      games.push(await play({width:500,height:760,backend,canvas,transparent:true,
        audio:false,passThroughTo:surfaces[1-index]}));
      for (const type of ['pointerdown','pointerup','click'])
        canvas.addEventListener(type, () => received.push([index,type]));
    }
    window.finishCycle = async () => {
      for (const game of games) await game.dispose();
      for (const surface of surfaces) surface.remove();
      return received;
    };
  },backend);
  await page.mouse.click(100,100);
  const onceOnly = await page.evaluate(() => window.finishCycle());
  assert.deepEqual(onceOnly, [[0,'pointerdown'],[0,'pointerup'],[0,'click']], 'one hop per source event');
  report.steps.push({name:'two canvases pointing at one another',received:onceOnly});
  await context.close();
  assert.deepEqual(report.errors, []);
  report.pass = true;
} finally {
  try {
    await browser?.close();
  } finally {
    server.close();
    console.log(JSON.stringify(report, null, 2));
  }
}
