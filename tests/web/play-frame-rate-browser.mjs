// SPDX-License-Identifier: Apache-2.0
// `frameRate` of Play in a real browser, whose frames are its own. A square goes round once a second: without a limit,
// at 60, at 30, and at 30 until the limit is taken off as it runs. Three seconds of each are counted, and the time a
// round takes is measured on the browser's clock. An interface of createSkinUi is followed at 30 while the game goes on
// and while it is paused; taps are timed at 10 frames a second; and the world of play3dAttached is counted at 30.
//
//   node tests/web/play-frame-rate-browser.mjs <absolute Playwright index.mjs> <new absolute output directory>
//     <absolute browser executable> [software|hardware]
//
// `hardware` opens a window, which gets the frames of its display and is drawn by the graphics card.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createExampleServer } from '../../tools/serve-example.mjs';

const [library, output, executablePath, renderer = 'software'] = process.argv.slice(2);
if (
  ![library, output, executablePath].every(file => file && path.isAbsolute(file)) ||
  !['software', 'hardware'].includes(renderer)
)
  throw Error(
    'Usage: node tests/web/play-frame-rate-browser.mjs <Playwright index.mjs> <new output directory> <browser executable> [software|hardware]'
  );
await mkdir(output, { recursive: false });
const { chromium } = await import(pathToFileURL(library).href);

// The page of the Play examples, with the two entries more that this check uses.
const example = await readFile(new URL('../../examples/play/index.html', import.meta.url), 'utf8');
const { imports } = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/u.exec(example)[1]);
imports['@egret/engine/web/skin'] = '/packages/engine/dist/web/skin.js';
imports['@egret/engine/world3d'] = '/packages/engine/dist/rendering/world3d/index.js';
const server = createExampleServer(),
  serve = server.listeners('request')[0];
server.removeListener('request', serve);
server.on('request', (request, response) => {
  if (request.url !== '/play-frame-rate') return void serve(request, response);
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(
    '<!doctype html><meta charset="utf-8"><title>Frame rate</title><link rel="icon" href="data:,">' +
      `<style>body{margin:0}</style><script type="importmap">${JSON.stringify({ imports })}</script><body></body>`
  );
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');

let browser;
const report = { pass: false, checks: [], errors: [] };
const check = (name, condition, detail) => {
  report.checks.push({ name, pass: Boolean(condition), ...(detail === undefined ? {} : { detail }) });
  assert.ok(condition, name + (detail === undefined ? '' : ': ' + JSON.stringify(detail)));
};
const near = (value, wanted, share) => Math.abs(value - wanted) <= wanted * share;
try {
  browser = await chromium.launch({
    executablePath,
    headless: renderer === 'software',
    args: [
      '--use-mock-keychain',
      '--ignore-gpu-blocklist',
      ...(renderer === 'software' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])
    ]
  });
  report.browser = browser.version();
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', error => report.errors.push(String(error)));
  await page.goto('http://127.0.0.1:' + server.address().port + '/play-frame-rate');
  report.device = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2'),
      named = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(named?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  });
  await page.evaluate(async () => {
    const { play } = await import('@egret/engine/play');
    const wait = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000)),
      round = value => Math.round(value * 1000) / 1000;
    // Every frame the browser gives the page.
    let callbacks = 0;
    const count = () => {
      callbacks++;
      requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
    /** A game whose square goes round once a second, and what is counted of it. */
    const circle = async (options = {}, setup) => {
      const faults = [],
        steps = [];
      let rounds = 0,
        samples = 0,
        box;
      const game = await play({
        ...{ width: 640, height: 360, backend: 'webgl2', audio: false, ...options },
        onError: error => faults.push(String(error?.code ?? error)),
        onFrameTiming: () => samples++,
        async setup(g) {
          box = g.rect(420, 180, 24, 24, 0xffcc33);
          await setup?.(g);
        },
        update(seconds) {
          rounds += seconds;
          box.x = 320 + 100 * Math.cos(rounds * 2 * Math.PI);
          box.y = 180 + 100 * Math.sin(rounds * 2 * Math.PI);
          steps.push({ at: document.timeline.currentTime, rounds });
        }
      });
      return {
        ...{ game, faults, steps },
        /** Three seconds of it. */
        async measure() {
          await wait(0.3);
          const from = { step: steps.length, callbacks, samples, at: performance.now() };
          await wait(3);
          const mine = steps.slice(from.step),
            gaps = mine.slice(1).map(({ at }, i) => at - mine[i].at),
            [first, last] = [mine[0], mine.at(-1)];
          return {
            frameRate: game.frameRate ?? null,
            displayFramesASecond: round((callbacks - from.callbacks) / ((performance.now() - from.at) / 1000)),
            frames: samples - from.samples,
            framesASecond: round((1000 * gaps.length) / (last.at - first.at)),
            gapMs: [Math.min(...gaps), Math.max(...gaps)].map(round),
            // The seconds of the clock that a round of the square takes, which should be one.
            secondsARound: round((last.at - first.at) / 1000 / (last.rounds - first.rounds))
          };
        }
      };
    };
    window.check = { circle, wait, round, frames: () => callbacks };
  });

  report.cases = await page.evaluate(async () => {
    const { circle } = window.check,
      cases = {};
    for (const [name, frameRate] of [
      ['unlimited', undefined],
      ['at60', 60],
      ['at30', 30]
    ]) {
      const { game, faults, measure } = await circle({ frameRate });
      cases[name] = { ...(await measure()), faults };
      if (frameRate === 30) {
        game.frameRate = undefined;
        cases.liftedFrom30 = { ...(await measure()), faults };
        // And as a settings panel would set it again.
        game.frameRate = 30;
        await game.restart();
        cases.restartedAt30 = { ...(await measure()), faults };
      }
      await game.dispose();
    }
    return cases;
  });
  for (const [name, { faults, displayFramesASecond: display, framesASecond, secondsARound, frameRate }] of Object.entries(
    report.cases
  )) {
    check(name + ': no faults', faults.length === 0, faults);
    if (frameRate === null) check(name + ': every frame of the display is one', near(framesASecond, display, 0.03));
    else {
      check(name + ': no more than asked for', framesASecond <= frameRate + 0.5, framesASecond);
      check(name + ': as many as asked for', framesASecond >= Math.min(frameRate, display) * 0.97, framesASecond);
    }
    check(name + ': a round takes a second', near(secondsARound, 1, 0.015), secondsARound);
  }

  report.interface = await page.evaluate(async () => {
    const { circle, wait, round } = window.check,
      { createSkinUi } = await import('@egret/engine/web/skin'),
      { game, faults } = await circle({ frameRate: 30 }),
      { time } = createSkinUi(game),
      result = { faults };
    let seconds = 0,
      at = 0;
    const move = time.follow(step => {
      seconds += step;
      at = document.timeline.currentTime;
    });
    for (const name of ['played', 'paused']) {
      if (name === 'paused') game.pause();
      await wait(0.3);
      const from = { seconds, at };
      await wait(2);
      // How much of the clock's time the interface has: all of it.
      result[name] = round((1000 * (seconds - from.seconds)) / (at - from.at));
    }
    move.stop();
    await game.dispose();
    return result;
  });
  for (const name of ['played', 'paused'])
    check(`an interface at 30 keeps its pace, ${name}`, near(report.interface[name], 1, 0.03), report.interface[name]);
  check('interface: no faults', report.interface.faults.length === 0, report.interface.faults);

  // Taps at 10 frames a second: each is given to the game as the browser gives it to the page.
  await page.evaluate(async () => {
    const { circle } = window.check,
      ups = [],
      taps = [],
      { game, steps, faults } = await circle({ frameRate: 10 }, g =>
        g.onTap(g.rect(320, 180, 640, 360, 0x203040), () => taps.push(performance.now()))
      );
    window.addEventListener('pointerup', () => ups.push(performance.now()), true);
    window.taps = async () => {
      const at = steps.map(step => step.at);
      await game.dispose();
      return {
        faults,
        taps: taps.length,
        longestMs: window.check.round(Math.max(...taps.map((tap, i) => tap - ups[i]))),
        frameGapMs: window.check.round((at.at(-1) - at[0]) / (at.length - 1))
      };
    };
  });
  for (let i = 0; i < 12; i++) {
    await page.mouse.move(100 + 30 * i, 60);
    await page.mouse.down();
    await page.mouse.up();
    await new Promise(resolve => setTimeout(resolve, 137));
  }
  report.taps = await page.evaluate(() => window.taps());
  check(
    'a tap is handled as it comes, with frames 100 ms apart',
    report.taps.taps === 12 && report.taps.longestMs < 20 && near(report.taps.frameGapMs, 100, 0.05),
    report.taps
  );
  check('taps: no faults', report.taps.faults.length === 0, report.taps.faults);

  report.attached = await page.evaluate(async () => {
    const { wait, round } = window.check,
      gl = await import('@egret/engine/webgl2/world3d'),
      flat = await import('@egret/engine/world3d'),
      canvas = document.body.appendChild(document.createElement('canvas'));
    canvas.style.cssText = 'position:absolute;inset:0;width:320px;height:180px';
    const renderer = await gl.createWebGL2Renderer3D({ canvas, antialias: false, shadows: false }),
      scene = new flat.Scene3D(),
      camera = flat.createPerspectiveCamera3D({ fov: 45, aspect: 16 / 9 });
    renderer.setSize(320, 180, 1);
    scene.addChild(new flat.Mesh3D(flat.createBoxGeometry3D(), flat.createStandardMaterial3D({ color: 0x36c49b })));
    scene.addChild(flat.createHemisphereLight3D({ color: 0xffffff, groundColor: 0x445566, intensity: 1 }));
    camera.setPosition(0, 1, 4);
    camera.lookAt(0, 0, 0);
    const steps = [];
    let played = 0;
    const { game } = await gl.play3dAttached({
      ...{ width: 320, height: 180, backend: 'webgl2', audio: false, frameRate: 30 },
      world: () => ({ renderer, scene, camera, autoResize: false }),
      update(seconds) {
        played += seconds;
        steps.push({ at: document.timeline.currentTime, played, drawn: renderer.info.frame });
      }
    });
    await wait(0.3);
    const from = steps.length;
    await wait(2);
    // From step to step: the first one here is long, as it holds the time the shaders of the world took.
    const mine = steps.slice(from),
      [first, last] = [mine[0], mine.at(-1)],
      seconds = (last.at - first.at) / 1000,
      result = {
        updatesASecond: round((mine.length - 1) / seconds),
        worldsASecond: round((last.drawn - first.drawn) / seconds),
        secondsPlayedASecond: round((last.played - first.played) / seconds)
      };
    await game.dispose();
    renderer.dispose();
    return result;
  });
  check(
    'the world of play3dAttached is drawn with the game, 30 times a second',
    report.attached.worldsASecond === report.attached.updatesASecond &&
      near(report.attached.worldsASecond, Math.min(30, report.cases.unlimited.displayFramesASecond), 0.05) &&
      near(report.attached.secondsPlayedASecond, 1, 0.03),
    report.attached
  );
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
