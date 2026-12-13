// SPDX-License-Identifier: Apache-2.0
// Local Edge check through built public entries. Pass an absolute Playwright index.mjs
// and a fresh absolute output directory. Touch is a browser context setting.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { canonicalTextBytes } from '../../tools/lib/file-identity.mjs';
import { checkNodeVersion, isAllowedPlaywright } from '../../tools/lib/tool-versions.mjs';
import { createExampleServer } from '../../tools/serve-example.mjs';

const [playwright, output] = process.argv.slice(2);
assert.ok(path.isAbsolute(playwright) && path.isAbsolute(output) && !fs.existsSync(output));
const installed = JSON.parse(fs.readFileSync(path.join(path.dirname(playwright), 'package.json'), 'utf8'));
assert.ok(['playwright-core', 'playwright'].includes(installed.name) && isAllowedPlaywright(installed.version));
const { chromium } = await import(pathToFileURL(playwright).href);
const imports = {};
for (const file of ['play/index.html', 'world3d/overlay.html']) {
  const html = fs.readFileSync(new URL('../../examples/' + file, import.meta.url), 'utf8');
  Object.assign(imports, JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports);
}
const html = '<!doctype html><link rel="icon" href="data:,"><script type="importmap">' +
  JSON.stringify({ imports }) + '</script><body style="margin:0"></body>';
const report = {
  node: checkNodeVersion(), playwright: installed.version, channel: 'msedge', headless: true, updates: [],
  additionalFlags: [], context: { hasTouch: true, viewport: { width: 960, height: 720 } }, cases: [], errors: []
};
fs.mkdirSync(output);

async function verifyPlayPriority3D(backend) {
  const { play3d } = await import('@egret/engine/webgl2/world3d');
  const { Scene3D, Object3D, Lod3D, Mesh3D, RenderTarget3D, PlanarReflection3D, Texture3D,
    createPerspectiveCamera3D, createOrthographicCamera3D, createStandardMaterial3D, createUnlitMaterial3D,
    createBoxGeometry3D, createPlaneGeometry3D, createAmbientLight3D } = await import('@egret/engine/world3d');
  const game = await play3d({ width: 960, height: 720, backend, audio: false });
  const owned = [];
  const keep = resource => (owned.push(resource), resource);
  try {
    // Explicit draws through this app's renderer remove timing variance from the pixel comparison.
    game.app.stop();
    const { renderer } = game.app;
    const result = { backend: game.app.backend, quality: game.app.quality, coarse: matchMedia('(pointer: coarse)').matches };
    const camera = createPerspectiveCamera3D().setPosition(0, 0, 7);
    const cube = keep(createBoxGeometry3D());
    const fine = keep(createUnlitMaterial3D({ color: 0x00ff00 }));
    const coarse = keep(createUnlitMaterial3D({ color: 0xff0000 }));
    const model = new Lod3D().addLevel(new Mesh3D(cube, fine)).addLevel(new Mesh3D(cube, coarse), 10);
    const group = new Object3D();
    group.addChild(model);
    const actor = game.add(group);
    const target = keep(new RenderTarget3D(192, 192));
    const draw = async () => {
      if (!renderer.render(game.scene, camera, target)) throw Error('Scene refused');
      const pixels = await renderer.readRenderTargetPixels(target);
      const center = (96 * 192 + 96) * 4;
      return [model.currentLevel, ...pixels.slice(center, center + 3)];
    };
    result.levels = [await draw()];
    game.follow(actor);
    result.levels.push(await draw());
    game.follow();
    result.levels.push(await draw());
    game.onTap(actor, () => {});
    result.levels.push(await draw());
    game.remove(actor);
    game.add(group);
    result.levels.push(await draw());
    model.setScale(3);
    result.levels.push(await draw());

    const mirror = keep(new PlanarReflection3D({ width: 128, height: 128 }));
    const scene = new Scene3D();
    const surface = keep(createStandardMaterial3D());
    surface.reflectionMap = mirror.texture;
    const ground = scene.addChild(new Mesh3D(cube, surface)).setScale(1, 0.01, 1);
    const shape = keep(createBoxGeometry3D());
    const reflected = scene.addChild(new Mesh3D(shape, fine)).setPosition(0, 0.75, 0);
    camera.setPosition(0, 3, 6).lookAt(0, 0, 0);
    const snap = async () => {
      const { reflections } = renderer.measureFrame(() => {
        if (!mirror.render(renderer, scene, camera, [0, 1, 0, 0], [ground])) throw Error('Reflection refused');
      });
      const pixels = await renderer.readRenderTargetPixels(mirror.target);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels));
      return { ...reflections, hash: Array.from(digest, n => n.toString(16).padStart(2, '0')).join('') };
    };
    result.mirrors = [await snap(), await snap()];
    // Only a vertex stream changes. Its original bounds still contain the narrower box.
    const position = shape.getAttribute('position');
    const shapeVersion = shape.version;
    for (let i = 0; i < position.data.length; i += 3) position.data[i] *= 0.5;
    position.touch();
    result.animation = [await snap(), await snap()];
    for (let i = 0; i < position.data.length; i += 3) position.data[i] *= 2;
    position.touch();
    if (shape.version !== shapeVersion) throw Error('Unexpected geometry revision');
    result.animation.push(await snap());
    reflected.setPosition(1, 0.75, 0);
    result.mirrors.push(await snap());
    scene.overrideMaterial = coarse;
    result.mirrors.push(await snap());
    scene.overrideMaterial = undefined;
    ground.setScale(10, 0.01, 10);
    result.mirrors.push(await snap(), await snap());

    // Hold output size and UV frequency constant. The authored mip chain averages each
    // black/white pair, so a raised sampling floor removes contrast in the measured strip.
    const data = new Uint8Array(512 * 512 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i + 1] = data[i + 2] = i & 4 ? 255 : 0;
      data[i + 3] = 255;
    }
    const map = keep(new Texture3D({ width: 512, height: 512, data }));
    map.repeat.fill(0.125);
    const material = keep(createStandardMaterial3D({ map }));
    const stripes = new Scene3D();
    stripes.addChild(createAmbientLight3D({ intensity: 2 }));
    const plane = stripes.addChild(new Mesh3D(keep(createPlaneGeometry3D()), material));
    const eye = createOrthographicCamera3D({ height: 1 }).setPosition(0, 0, 2);
    const contrast = async scale => {
      plane.setScale(scale);
      if (!renderer.render(stripes, eye, target)) throw Error('Texture refused');
      const pixels = await renderer.readRenderTargetPixels(target);
      const row = Array.from({ length: 32 }, (_, i) => pixels[(96 * 192 + 80 + i) * 4]);
      return Math.max(...row) - Math.min(...row);
    };
    result.auto = [await contrast(1), await contrast(0.3)];
    material.toneMapped = false;
    material.touch();
    result.overlay = await contrast(0.3);
    material.toneMapped = true;
    material.touch();
    game.app.setQuality('low');
    result.fixed = [await contrast(1), await contrast(0.3)];
    return result;
  } finally {
    try { await game.dispose(); } finally { for (const resource of owned.reverse()) resource.dispose(); }
  }
}

// The flat game drives its own loop. Its update time belongs to the same budget as
// World3D, even when no gameplay code runs in the renderer's update callback.
async function verifyPlayUpdate3D(backend) {
  const { play3d } = await import('@egret/engine/webgl2/world3d');
  const samples = [];
  let start, updates = 0, shortest = Infinity;
  const observe = game => {
    const { resolutionScale, quality } = game.app;
    const previous = samples.at(-1);
    if (previous?.resolutionScale !== resolutionScale || previous.quality !== quality)
      samples.push({ elapsed: performance.now() - start, resolutionScale, quality });
  };
  const game = await play3d({
    width: 960, height: 720, backend, audio: false,
    setup(game) { game.box(1, 1, 1, 0x0088ff); },
    update(_seconds, game) {
      if (start === undefined) return;
      const before = performance.now();
      while (performance.now() - before < 38) {}
      shortest = Math.min(shortest, performance.now() - before);
      updates++;
      observe(game);
    }
  });
  try {
    start = performance.now();
    observe(game);
    await new Promise(resolve => setTimeout(resolve, 7100));
    observe(game);
    return {
      backend: game.app.backend, coarse: matchMedia('(pointer: coarse)').matches, samples,
      elapsed: performance.now() - start, updates, shortest, rendered: game.app.renderer.info.frame
    };
  } finally { await game.dispose(); }
}

const server = createExampleServer();
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ channel: report.channel, headless: report.headless });
  report.browser = browser.version();
  for (const backend of ['webgl2', 'webgpu']) {
    const page = await browser.newPage(report.context);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') report.errors.push(msg.text()); });
    try {
      await page.route('**/priority.html', route => route.fulfill({ contentType: 'text/html', body: html }));
      await page.goto(origin + '/priority.html');
      const result = await page.evaluate(verifyPlayPriority3D, backend);
      report.cases.push(result);
      assert.equal(result.backend, backend);
      assert.equal(result.coarse, true);
      assert.equal(result.quality, 'low');
      assert.deepEqual(result.levels.map(row => row[0]), [1, 0, 1, 0, 1, 0]);
      for (const [level, red, green] of result.levels) assert.ok(level ? red > green + 100 : green > red + 100);
      assert.deepEqual(result.mirrors.map(m => m.rendered), [1, 0, 1, 1, 1, 1]);
      assert.deepEqual(result.mirrors.map(m => m.reused), [0, 1, 0, 0, 0, 0]);
      const hashes = result.mirrors.map(m => m.hash);
      assert.equal(hashes[0], hashes[1]);
      assert.deepEqual(result.animation.map(m => m.rendered), [1, 0, 1]);
      assert.notEqual(result.animation[0].hash, hashes[1]);
      assert.equal(result.animation[0].hash, result.animation[1].hash);
      assert.equal(result.animation[2].hash, hashes[1]);
      assert.notEqual(hashes[1], hashes[2]);
      assert.notEqual(hashes[2], hashes[3]);
      assert.equal(hashes[2], hashes[4]);
      assert.equal(result.auto[0], result.fixed[0]);
      assert.ok(result.auto[0] > 50 && result.auto[1] < 5 && result.fixed[1] > 50 && result.overlay > 50);
    } catch (error) {
      report.errors.push(backend + ' ' + error.message);
    } finally {
      await page.close();
    }
  }
  for (const backend of ['webgl2', 'webgpu']) {
    const page = await browser.newPage({ ...report.context, hasTouch: false });
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') report.errors.push(msg.text()); });
    try {
      await page.route('**/priority.html', route => route.fulfill({ contentType: 'text/html', body: html }));
      await page.goto(origin + '/priority.html');
      const result = await page.evaluate(verifyPlayUpdate3D, backend);
      report.updates.push(result);
      assert.equal(result.backend, backend);
      assert.equal(result.coarse, false);
      assert.ok(result.updates >= 70 && result.rendered >= 70 && result.shortest >= 38 && result.elapsed >= 7000);
      assert.deepEqual(result.samples.map(row => [row.quality, row.resolutionScale]), [['high', 1]]);
    } catch (error) {
      report.errors.push(backend + ' update ' + error.message);
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(report.errors, []);
} finally {
  try { await browser?.close(); } finally {
    server.close();
    report.closed = !browser?.isConnected();
    fs.writeFileSync(path.join(output, 'report.json'), canonicalTextBytes(JSON.stringify(report, null, 2)));
  }
}
console.log('World3D visual priority checks passed on both backends.');
