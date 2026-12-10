// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/world3d/verify-incremental-uploads.mjs --playwright <installed module>
// A fresh Edge process, a local scene and two real WebGPU devices. All page requests are fulfilled from this tree.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [flag, modulePath] = process.argv.slice(2);
if (flag !== '--playwright' || !modulePath) throw new TypeError('Expected --playwright <installed module>');
const require = createRequire(import.meta.url);
const { chromium } = require(path.resolve(modulePath));
const root = fileURLToPath(new URL('../..', import.meta.url));
const html = fs.readFileSync(new URL('./page.html', import.meta.url), 'utf8');
const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
map.imports['@egret/engine/world3d'] = '/packages/engine/dist/rendering/world3d/index.js';
map.imports['@egret/engine/webgpu/world3d'] = '/packages/engine/dist/web/world3d/webgpu.js';
const origin = 'http://127.0.0.1';
const browser = await chromium.launch({ channel: 'msedge', headless: false });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><script type="importmap">' + JSON.stringify(map) + '</script><canvas></canvas>'
      });
    const name = url.pathname.slice(1);
    if (
      /^packages\/(engine|contracts|runtime)\/dist\/[\w/-]+\.js$/.test(name) ||
      /^packages\/engine\/node_modules\/robust-predicates\/(index|esm\/(orient2d|orient3d|incircle|insphere|util))\.js$/.test(
        name
      )
    )
      return route.fulfill({ path: path.join(root, name), contentType: 'text/javascript' });
    return route.abort();
  });
  await page.goto(origin);
  const result = await page.evaluate(async () => {
    const W = await import('@egret/engine/world3d');
    const { createWebGPURenderer3D } = await import('@egret/engine/webgpu/world3d');
    const errors = [],
      samples = {};
    const lost = Promise.withResolvers();
    const renderer = await createWebGPURenderer3D({
      canvas: document.querySelector('canvas'),
      shadows: false,
      antialias: false,
      onDeviceLost: lost.resolve
    });
    const watch = device => device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    const first = renderer.device;
    watch(first);
    const target = new W.RenderTarget3D(128, 64);
    const scene = new W.Scene3D();
    scene.background = [0, 0, 0];
    const camera = W.createOrthographicCamera3D({ height: 2, aspect: 2, near: 0.1, far: 10 });
    camera.setPosition(0, 0, 3).lookAt(0, 0, 0);
    const light = W.createDirectionalLight3D({ intensity: 2 });
    light.setPosition(0, 0, 3).lookAt(0, 0, 0);
    scene.addChild(light);
    const surface = W.createPlaneGeometry3D({ width: 0.75, height: 0.75 });
    const colors = new W.Attribute3D(new Float32Array(surface.vertexCount * 4).fill(1), 4);
    surface.setAttribute('color', colors);
    const lit = W.createStandardMaterial3D({ vertexColors: true, toneMapped: false, roughness: 1 });
    const plane = new W.Mesh3D(surface, lit);
    plane.setPosition(-1.5, 0, 0);
    scene.addChild(plane);
    const plain = W.createUnlitMaterial3D({ toneMapped: false });
    const instances = new W.InstancedMesh3D(surface, plain, 2, 4);
    instances.setTransformAt(0, [-0.5, 0, 0]);
    instances.setTransformAt(1, [0.5, 0, 0]);
    instances.setColorAt(0, 1, 0, 0);
    instances.setColorAt(1, 0, 1, 0);
    scene.addChild(instances);
    const draw = async label => {
      if (!renderer.render(scene, camera, target)) throw new Error('No draw at ' + label);
      const pixels = await renderer.readRenderTargetPixels(target);
      samples[label] = [16, 48, 80, 112].map(x => {
        const start = (32 * 128 + x) * 4;
        return [...pixels.slice(start, start + 3)];
      });
      return pixels;
    };
    try {
      await draw('initial');
      const normal = surface.getAttribute('normal');
      const original = normal.data.slice();
      for (let i = 0; i < normal.count; i++) normal.data.set([1, 0, 0], i * 3);
      normal.touch();
      await draw('normal');
      normal.data.set(original);
      normal.touch();
      for (let i = 0; i < colors.count; i++) colors.data.set([0, 0, 1, 1], i * 4);
      colors.touch();
      await draw('blue');
      instances.setTransformAt(1, [1.5, 0, 0]);
      await draw('moved');
      instances.setColorAt(1, 0, 0, 1);
      const reference = await draw('recolored');
      first.destroy();
      await Promise.race([
        lost.promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Device loss timeout')), 10000))
      ]);
      const suspended = renderer.isDeviceLost && !renderer.render(scene, camera, target);
      await renderer.restoreDevice();
      watch(renderer.device);
      const restored = await draw('restored');
      instances.setColorAt(0, 0, 1, 0);
      instances.setTransformAt(1, [0.5, 0, 0]);
      await draw('resumed');
      const dark = new Float32Array(original.length);
      for (let i = 0; i < normal.count; i++) dark[i * 3] = 1;
      surface.setAttribute('normal', new W.Attribute3D(dark, 3));
      await draw('replaced');
      surface.setAttribute('normal', new W.Attribute3D(original, 3));
      await draw('sameVersion');
      return {
        adapter: renderer.device.adapterInfo.vendor,
        errors,
        samples,
        suspended,
        fresh: renderer.device !== first && !renderer.isDeviceLost,
        identical: reference.length === restored.length && reference.every((v, i) => v === restored[i])
      };
    } finally {
      target.dispose();
      surface.dispose();
      plain.dispose();
      lit.dispose();
      renderer.dispose();
    }
  });
  console.log(
    JSON.stringify({
      node: process.version,
      edge: browser.version(),
      playwright: require(path.resolve(modulePath, 'package.json')).version,
      ...result
    })
  );
  assert.deepEqual([...errors, ...result.errors], []);
  assert.ok(result.fresh && result.suspended && result.identical);
  const { initial, normal, blue, moved, recolored, resumed } = result.samples;
  const red = [255, 0, 0],
    green = [0, 255, 0],
    black = [0, 0, 0],
    pureBlue = [0, 0, 255];
  assert.ok(initial[0].every((value, i) => value > normal[0][i] + 50));
  assert.ok(blue[0][2] > blue[0][0] + 50 && blue[0][2] > blue[0][1] + 50);
  for (const frame of [initial, normal, blue]) assert.deepEqual(frame.slice(1), [red, green, black]);
  assert.deepEqual(moved, [blue[0], red, black, green]);
  assert.deepEqual(recolored, [blue[0], red, black, pureBlue]);
  assert.deepEqual(resumed, [blue[0], green, pureBlue, black]);
  assert.deepEqual(result.samples.replaced, [normal[0], green, pureBlue, black]);
  assert.deepEqual(result.samples.sameVersion, resumed);
} finally {
  await browser.close();
}
