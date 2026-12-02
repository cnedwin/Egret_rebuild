// SPDX-License-Identifier: Apache-2.0
// Exercises native loss on the full editable scene without replacing its Engine or advancing its clock.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { createExampleServer } from '../../tools/serve-example.mjs';
import { author } from './author.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const [playwrightPath, output] = process.argv.slice(2);
if (!playwrightPath || !output || process.argv.length !== 4) {
  throw Error(
    'Usage: node examples/animation-outfits/verify-recovery.mjs <playwright index.mjs> <new output directory>'
  );
}
const out = path.resolve(output);
await mkdir(out);
author(path.join(root, 'work/animation-outfits'));
const { chromium } = await import(pathToFileURL(path.resolve(playwrightPath)).href);
const server = createExampleServer(root);
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const report = { profile: 'animation-outfits-recovery/1', browser: null, backends: [] };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function bounded(label, operation) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(label + ' timed out')), 20000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: false });
  report.browser = browser.version();
  const cdp = await browser.newBrowserCDPSession();
  try {
    const { gpu } = await cdp.send('SystemInfo.getInfo');
    report.browserGpus = gpu.devices.map(({ vendorId, deviceId, deviceString }) => ({
      vendorId,
      deviceId,
      deviceString
    }));
  } finally {
    await cdp.detach();
  }
  for (const backend of ['webgpu', 'webgl2']) {
    const context = await browser.newContext({ viewport: { width: 1000, height: 950 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const row = { backend, passed: false, pageErrors: [] };
    report.backends.push(row);
    page.on('pageerror', error => row.pageErrors.push(error.message));
    page.setDefaultTimeout(18000);
    const evaluate = (fn, arg) => bounded(backend + ': page operation', page.evaluate(fn, arg));
    try {
      // Install the already-qualified native observer before the ordinary app starts.
      await page.route('**/examples/animation-outfits/index.html?*', async route => {
        const response = await route.fetch();
        const body = await response.text();
        const script = '<script type="module" src="./main.mjs"></script>';
        assert.ok(body.includes(script));
        await route.fulfill({ response, body: body.replace(script, '') });
      });
      await page.goto(origin + '/examples/animation-outfits/index.html?backend=' + backend);
      await evaluate(async backend => {
        window.native = (await import('../spine-reset/recovery-native.mjs')).install(backend);
        window.scene = await import('./main.mjs');
        await window.scene.ready;
        await window.scene.edit(1, { outfit: 'both', rate: 2, paused: true });
        await window.scene.replacePair('alternate');
        await window.scene.step(0.1);
      }, backend);
      if (backend === 'webgl2')
        row.renderer = await evaluate(() => {
          const gl = document.querySelector('canvas').getContext('webgl2');
          const debug = gl.getExtension('WEBGL_debug_renderer_info');
          return { description: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) };
        });
      const before = await evaluate(() => window.scene.inspect());
      assert.deepEqual(before.scene.counts, { spine: 20, sequences: 200 });
      assert.equal(before.scene.pairVersion, 'alternate');
      assert.ok(before.scene.events.length > 0);
      row.before = { seconds: before.seconds, counts: before.scene.counts, events: before.scene.events.length };
      const rgba = Buffer.from((await evaluate(() => window.scene.pixels())).bytes);
      assert.equal(rgba.length, 640 * 400 * 4, 'Native readback size');
      const canvas = page.locator('canvas');
      const png = PNG.sync.read(await canvas.screenshot({ scale: 'css' }));
      row.before.canvas = [png.width, png.height];
      row.before.rgbaSha256 = hash(rgba);
      row.before.canvasSha256 = hash(png.data);
      const generation = before.session?.generation ?? 1;
      row.loss = await evaluate(generation => window.native.lose(generation), generation);
      await evaluate(() => window.native.restore());
      // This wait only observes state. A readback here would redraw and mask the bug.
      await page.waitForFunction(generation => {
        const snapshot = window.scene.inspect();
        return snapshot.session?.generation === generation + 1 && snapshot.restoredGeneration === generation + 1;
      }, generation);
      const after = await evaluate(() => window.scene.inspect());
      row.after = {
        session: after.session,
        restoredGeneration: after.restoredGeneration,
        events: after.scene.events.length
      };
      row.native = await evaluate(() => window.native.snapshot());
      const restored = PNG.sync.read(await canvas.screenshot({ scale: 'css' }));
      assert.deepEqual([restored.width, restored.height], row.before.canvas);
      row.after.canvasSha256 = hash(restored.data);
      assert.equal(
        row.after.canvasSha256,
        row.before.canvasSha256,
        'Repaint must be visible before requesting a new frame'
      );
      const restoredRgba = Buffer.from((await evaluate(() => window.scene.pixels())).bytes);
      row.after.rgbaSha256 = hash(restoredRgba);
      assert.equal(row.after.rgbaSha256, row.before.rgbaSha256, 'Recovered native readback must match');
      assert.equal(after.openingId, before.openingId);
      assert.equal(after.seconds, before.seconds);
      assert.deepEqual(after.scene, before.scene);
      assert.deepEqual(after.loader, before.loader);
      const advanced = await evaluate(() => window.scene.step(0.1));
      assert.equal(advanced.seconds, before.seconds + 0.1);
      // Close while a second generation is lost. WebGL2 is deliberately not restored.
      row.lossBeforeClose = await evaluate(generation => window.native.lose(generation + 1), generation);
      const sessionBeforeClose = await evaluate(() => window.scene.inspect().session);
      if (backend === 'webgl2') assert.equal(sessionBeforeClose.state, 'lost');
      const closed = await evaluate(() => window.scene.close());
      assert.equal(closed.session.state, 'closed');
      assert.deepEqual(closed.cleanup.counts, { spine: 0, sequences: 0 });
      assert.equal(closed.cleanup.loader.liveInstances, 0);
      assert.equal(closed.cleanup.loader.liveSetups, 0);
      assert.deepEqual(closed.cleanup.failures, []);
      for (const transport of [closed.transport, closed.sequenceTransport]) {
        for (const provider of [transport.source, transport.provider]) {
          assert.ok(Object.values(provider.current).every(value => value === 0));
        }
      }
      row.cleanup = {
        sessionBeforeClose,
        closedSession: closed.session,
        counts: closed.cleanup.counts,
        instances: closed.cleanup.loader.liveInstances,
        setups: closed.cleanup.loader.liveSetups,
        transportDrained: true,
        failures: closed.cleanup.failures
      };
      row.nativeClosed = await evaluate(() => window.native.close());
      if (backend === 'webgpu') {
        const gpu = row.nativeClosed;
        assert.equal(gpu.restored, true);
        assert.equal(gpu.untracked, false);
        assert.equal(gpu.overflow, false);
        assert.equal(gpu.pendingRequests, 0);
        assert.equal(gpu.pendingLost, 0);
        assert.deepEqual(gpu.failures, []);
        assert.ok(gpu.issuedRequests === 2 || gpu.issuedRequests === 3);
        assert.deepEqual(
          gpu.devices.filter(d => d.destroyedForLoss && d.lostAt !== null).map(d => d.id),
          [1, 2]
        );
      } else {
        assert.deepEqual(
          row.nativeClosed.events.map(({ type, trusted }) => ({ type, trusted })),
          [
            { type: 'webglcontextlost', trusted: true },
            { type: 'webglcontextrestored', trusted: true },
            { type: 'webglcontextlost', trusted: true }
          ]
        );
      }
      assert.deepEqual(row.pageErrors, []);
      row.passed = true;
      console.log(backend + ' recovery PASS');
    } catch (error) {
      row.failure = { name: error.name, code: error.code ?? null, message: error.message.slice(0, 600) };
      console.log(backend + ' recovery FAIL: ' + row.failure.message);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile(path.join(out, 'recovery.json'), JSON.stringify(report, null, 2) + '\n');
}
if (report.backends.length !== 2 || report.backends.some(row => !row.passed)) process.exitCode = 1;
