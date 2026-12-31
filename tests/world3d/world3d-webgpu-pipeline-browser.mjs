// SPDX-License-Identifier: Apache-2.0
// Run with an absolute Playwright index.mjs. Only this synthetic loopback page and built SDK modules are served.
// No native interception: the recording-device tests establish pipeline identity; here we verify pixels and loss.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const map = JSON.parse(
  fs
    .readFileSync(path.join(root, 'examples/play/index.html'), 'utf8')
    .match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]
);
map.imports['@egret/engine/world3d'] = '/packages/engine/dist/rendering/world3d/index.js';
map.imports['@egret/engine/webgpu/world3d'] = '/packages/engine/dist/web/world3d/webgpu.js';
const origin = 'http://127.0.0.1:8793';
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--enable-gpu', '--use-angle=d3d11']
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin !== origin) return route.abort();
    if (u.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<!doctype html><link rel="icon" href="data:,"><script type="importmap">' +
          JSON.stringify(map) +
          '</script><canvas width="192" height="128"></canvas>'
      });
    if (
      !/^\/packages\/(engine|contracts|runtime)\/(dist|node_modules\/robust-predicates)\/[\w./-]+\.js$/.test(u.pathname)
    )
      return route.abort();
    return route.fulfill({ path: path.join(root, u.pathname), contentType: 'text/javascript' });
  });
  await page.goto(origin);
  const deviceInfo = await page.evaluate(async () => {
    const { createWebGPURenderer3D } = await import('@egret/engine/webgpu/world3d');
    const {
      Scene3D,
      Mesh3D,
      InstancedMesh3D,
      RenderTarget3D,
      Texture3D,
      createBoxGeometry3D,
      createStandardMaterial3D,
      createDirectionalLight3D,
      createPerspectiveCamera3D
    } = await import('@egret/engine/world3d');
    const canvas = document.querySelector('canvas');
    const scene = new Scene3D(),
      camera = createPerspectiveCamera3D({ fov: 50, aspect: 1.5, near: 0.1, far: 30 });
    scene.background = [0, 0, 0];
    camera.setPosition(0, 0, 5).lookAt(0, 0, 0);
    const geometry = createBoxGeometry3D({}),
      solid = createStandardMaterial3D({ color: [1, 0.04, 0.02] }),
      glass = createStandardMaterial3D({ color: [0, 1, 0], opacity: 0.55 });
    const albedo = new Texture3D(
      { width: 8, height: 8, data: new Uint8Array(8 * 8 * 4).fill(255) },
      { colorSpace: 'srgb', mipmaps: true }
    );
    solid.map = albedo;
    const box = new Mesh3D(geometry, solid),
      crowd = new InstancedMesh3D(geometry, solid, 2, 4);
    crowd.setTransformAt(0, [-1.6, 0, 0]);
    crowd.setTransformAt(1, [1.6, 0, 0]);
    crowd.setColorAt(0, 1, 1, 1, 1);
    crowd.setColorAt(1, 1, 1, 1, 1);
    scene.addChild(box);
    scene.addChild(crowd);
    scene.addChild(new Mesh3D(geometry, glass).setPosition(0, 1.15, 0));
    scene.addChild(createDirectionalLight3D({ castShadow: true, intensity: 3 }).setPosition(2, 3, 5).lookAt(0, 0, 0));
    const target = new RenderTarget3D(192, 128);
    const failures = [];
    async function acquire() {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw Error('No WebGPU adapter');
      const device = await adapter.requestDevice();
      device.addEventListener('uncapturederror', e => failures.push(e.error.message));
      return device;
    }
    let device = await acquire();
    const renderer = await createWebGPURenderer3D({ canvas, device, shadowAtlasSize: 512 });
    let reference;
    const prepare = async (geometryWarmup = true) => {
      const frame = renderer.info.frame;
      for (const output of [undefined, target])
        if (!(await renderer.preparePipelines(scene, camera, output))) throw Error('No async pipelines');
      if (geometryWarmup) {
        await renderer.prepareSceneGeometry(scene, camera, { maxPerSlice: 1 });
      }
      if (renderer.info.frame !== frame) throw Error('Warmup drew a frame');
      window.result = new Promise((resolve, reject) => {
        canvas.addEventListener(
          'pointerdown',
          async e => {
            try {
              if (!e.isTrusted) throw Error('Expected browser input');
              box.setPosition(0.1, 0, 0);
              if (!renderer.render(scene, camera)) throw Error('First draw failed');
              const { drawCalls, shadowMaps } = renderer.info;
              if (!renderer.render(scene, camera, target)) throw Error('Offscreen draw failed');
              const pixels = await renderer.readRenderTargetPixels(target);
              if (!reference) reference = pixels.slice();
              else if (reference.length !== pixels.length || !reference.every((channel, i) => pixels[i] === channel))
                throw Error('Prepared and restored pixels differ from the unprepared geometry');
              const red = x => pixels[(64 * 192 + x) * 4];
              const green = pixels[(32 * 192 + 96) * 4 + 1];
              resolve({
                drawCalls,
                shadowMaps,
                red: [red(52), red(96), red(140)],
                green,
                corner: pixels[0],
                failures: [...failures]
              });
            } catch (e) {
              reject(e);
            }
          },
          { once: true }
        );
      });
    };
    window.rebuild = async () => {
      device.destroy();
      await device.lost;
      if (!renderer.isDeviceLost || renderer.render(scene, camera)) throw Error('Lost device still rendered');
      device = await acquire();
      await renderer.restoreDevice(device);
      await prepare();
    };
    window.release = () => {
      renderer.dispose();
      target.dispose();
      geometry.dispose();
      albedo.dispose();
      solid.dispose();
      glass.dispose();
      device.destroy();
    };
    await prepare(false);
    const info = device.adapterInfo;
    return {
      vendor: info?.vendor,
      architecture: info?.architecture,
      fallback: info?.isFallbackAdapter,
      userAgent: navigator.userAgent
    };
  });
  console.log(deviceInfo);
  const frames = [];
  for (const phase of ['initial', 'restored']) {
    if (phase === 'restored') await page.evaluate(() => window.rebuild());
    await page.locator('canvas').click();
    const sample = await page.evaluate(() => window.result);
    console.log(phase, sample);
    assert.ok(sample.drawCalls >= 3 && sample.shadowMaps > 0);
    assert.ok(sample.red.every(x => x > 60) && sample.green > 30 && sample.corner === 0);
    assert.deepEqual(sample.failures, []);
    frames.push(sample);
  }
  assert.deepEqual(frames[1], frames[0]);
  await page.evaluate(() => window.release());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
