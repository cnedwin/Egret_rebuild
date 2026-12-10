// SPDX-License-Identifier: Apache-2.0
// Usage: node tests/world3d/world3d-webgpu-memory-browser.mjs <Playwright index.mjs> [Playwright Chromium executable]
// All page requests are answered locally. Only the devices created for this fixture are destroyed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const root = new URL('../../', import.meta.url);
const example = readFileSync(new URL('examples/world3d/overlay.html', root), 'utf8');
const map = example.match(/<script type="importmap">[\s\S]*?<\/script>/)[0];
const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] });
try {
  const page = await browser.newPage();
  const origin = 'http://127.0.0.1';
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html>' + map + '<canvas width="32" height="32"></canvas>'
      });
    if (!/^\/packages\/(?:[a-z]+\/dist|engine\/node_modules\/robust-predicates)\/[\w./-]+\.js$/.test(url.pathname))
      return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body: readFileSync(new URL(url.pathname.slice(1), root)) });
  });
  await page.goto(origin);
  const result = await page.evaluate(async () => {
    const { Mesh3D, Scene3D, RenderTarget3D, createBoxGeometry3D, createUnlitMaterial3D, createPerspectiveCamera3D } =
      await import('@egret/engine/world3d');
    const { createWebGPURenderer3D } = await import('@egret/engine/webgpu/world3d');
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw Error('No WebGPU adapter');
    const device = await adapter.requestDevice();
    const lost = Promise.withResolvers();
    const renderer = await createWebGPURenderer3D({
      canvas: document.querySelector('canvas'),
      device,
      memoryBudgetBytes: 1,
      shadowAtlasSize: 64,
      onDeviceLost: lost.resolve
    });
    const scene = new Scene3D();
    const camera = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 100 });
    camera.setPosition(0, 0, 4).lookAt(0, 0, 0);
    scene.addChild(camera);
    const geometry = createBoxGeometry3D({});
    const material = createUnlitMaterial3D({ color: [1, 0, 0] });
    scene.addChild(new Mesh3D(geometry, material));
    const target = new RenderTarget3D(32, 32);
    const draw = async () => {
      renderer.device.pushErrorScope('validation');
      renderer.render(scene, camera, target);
      const pending = renderer.readRenderTargetPixels(target);
      const staging = renderer.memory.byCategory.readback.bytes;
      const pixels = await pending;
      const error = await renderer.device.popErrorScope();
      if (error) throw Error(error.message);
      const center = (16 * 32 + 16) * 4;
      return { memory: renderer.memory, staging, pixel: Array.from(pixels.slice(center, center + 4)) };
    };
    const first = await draw();
    scene.addChild(new Mesh3D(geometry, material));
    const reused = await draw();
    device.destroy();
    await Promise.race([
      lost.promise,
      new Promise((_, reject) => setTimeout(() => reject(Error('loss timeout')), 5000))
    ]);
    const afterLoss = renderer.memory;
    await renderer.restoreDevice();
    const restored = await draw();
    target.dispose();
    geometry.dispose();
    material.dispose();
    const released = renderer.memory;
    renderer.dispose();
    return {
      adapter: {
        vendor: adapter.info.vendor,
        architecture: adapter.info.architecture,
        fallback: adapter.info.isFallbackAdapter
      },
      first,
      reused,
      afterLoss,
      restored,
      released,
      closed: renderer.memory
    };
  });
  assert.deepEqual(errors, []);
  const { first, reused, afterLoss, restored, released, closed } = result;
  assert.equal(first.memory.overBudget, true);
  assert.equal(first.memory.byCategory.targets.bytes, 32 * 32 * 8);
  assert.equal(first.staging, 32 * 256);
  assert.equal(first.memory.byCategory.readback.bytes, 0);
  assert.ok(first.pixel[0] > 100 && first.pixel[1] < 5 && first.pixel[2] < 5);
  assert.deepEqual(reused, first);
  assert.equal(afterLoss.usedBytes, 0);
  assert.equal(afterLoss.peakBytes, first.memory.peakBytes);
  assert.deepEqual(restored, first);
  for (const key of ['geometry', 'targets', 'materials']) assert.equal(released.byCategory[key].bytes, 0);
  assert.equal(closed.usedBytes, 0);
  console.log(
    JSON.stringify({ browser: browser.version(), adapter: result.adapter, first, restored: true, closed: closed.usedBytes })
  );
} finally {
  await browser.close();
}
