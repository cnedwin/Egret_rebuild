// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/verify-display76-readback.mjs <Playwright index.mjs> <esbuild directory> <new report file>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const [playwright, bundler, output] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(path.resolve(playwright)).href);
const esbuild = createRequire(import.meta.url)(path.resolve(bundler));
const source = `
import { createEngineForProfile, SHARED_FRAME_PROFILE_2D, Sprite, EgretError } from '@egret/engine';
import { createRenderTexture2D } from '@egret/engine/display';
import { createSharedWebGL2Host } from '@egret/engine/webgl2';
import { createSharedWebGPUHost } from '@egret/engine/webgpu';

export async function verify(backend) {
  const gl = backend === 'WEBGL2', width = 7, height = 3;
  const charge = ((gl ? width * 4 : 256) + width * 4) * height;
  const options = { canvas: document.createElement('canvas'), enableReadback: true, maxReadbackBytes: charge };
  const host = gl ? createSharedWebGL2Host(options) : createSharedWebGPUHost({ ...options, enableLayers: true });
  console.log('creating engine');
  const engine = await createEngineForProfile({ host }, SHARED_FRAME_PROFILE_2D);
  try {
    const scope = engine.createScope();
    const image = () => createRenderTexture2D(engine, scope);
    const root = scope.use(new Sprite());
    root.graphics.beginFill(0xff0000).drawRect(0, 0, width, 1).endFill();
    root.graphics.beginFill(0x0000ff).drawRect(0, 1, width, height - 1).endFill();
    engine.stage.addChild(root);
    const a = image(), b = image(), big = image();
    console.log('drawing');
    await a.draw(root);
    await b.draw(root);
    await big.draw(root, { scale: 2 });
    const pending = () => {
      const bytes = host.getStatus().pendingReadbackBytes;
      const resources = host.getSharedStatus().resources;
      if (resources.current.pending.readbackCreditBytes !== bytes ||
          resources.highWater.pending.readbackCreditBytes < bytes)
        throw new Error('Readback ledger and diagnostics disagree');
      return bytes;
    };
    const decline = async request => {
      try { await request; }
      catch (error) {
        if (!(error instanceof EgretError)) throw error;
        return { code: error.code, reason: error.details?.reason, requested: error.details?.requestedBytes, limit: error.details?.limitBytes };
      }
      throw new Error('Expected a readback refusal');
    };
    const log = [pending()];
    console.log('target readback');
    const first = a.readPixels();
    log.push(pending());
    const pressure = await decline(b.readPixels());
    const bytes = await first;
    log.push(pending());
    const budget = await decline(big.readPixels());
    log.push(pending());
    const second = await b.readPixels();
    log.push(pending());
    console.log('frame readback');
    const legacy = host.requestReadback();
    host.renderSharedFrame(engine.captureSharedFrame({ width, height }));
    log.push(pending());
    const held = await decline(a.readPixels());
    const frame = await legacy;
    await host.whenIdle();
    log.push(pending());
    console.log('disposal');
    const closed = b.readPixels();
    b.dispose();
    const cancelled = await decline(closed);
    log.push(pending());
    const colors = data => [data.length, ...data.slice(0, 4), ...data.slice(-4)];
    return { backend, charge, log, pressure, held, budget, cancelled, colors: [bytes, second, frame.bytes].map(colors) };
  } finally { await engine.dispose(); }
}
`;
const built = await esbuild.build({
  stdin: { contents: source, sourcefile: 'consumer.mjs', resolveDir: process.cwd() },
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  bundle: true,
  minify: true,
  write: false
});
assert.equal(built.outputFiles.length, 1);
const bytes = Buffer.from(built.outputFiles[0].contents);
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-webgpu'] });
const report = {
  browser: browser.version(),
  bundler: esbuild.version,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  rows: [],
  errors: []
};
try {
  const session = await browser.newBrowserCDPSession();
  report.gpus = (await session.send('SystemInfo.getInfo')).gpu.devices.map(d => d.deviceString);
  await session.detach();
  for (const backend of ['WEBGL2', 'WEBGPU']) {
    const page = await browser.newPage();
    page.on('console', message => console.log(backend, message.text()));
    page.on('pageerror', error => report.errors.push(error.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === 'http://localhost/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
      if (url === 'http://localhost/game.mjs') return route.fulfill({ contentType: 'text/javascript', body: bytes });
      return route.abort();
    });
    try {
      await page.goto('http://localhost/');
      console.log(backend, 'loading consumer');
      const row = await page.evaluate(async name => {
        return Promise.race([
          import('/game.mjs').then(game => game.verify(name)),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for readback')), 30000))
        ]);
      }, backend);
      report.rows.push(row);
      const fee = backend === 'WEBGL2' ? 168 : 852;
      assert.equal(row.charge, fee);
      assert.deepEqual(row.log, [0, fee, 0, 0, 0, fee, 0, 0]);
      assert.deepEqual(row.pressure, {
        code: backend + '_BACKPRESSURE',
        reason: 'pending-readback',
        requested: 2 * fee,
        limit: fee
      });
      assert.deepEqual(row.held, row.pressure);
      assert.deepEqual(row.budget, {
        code: backend + '_FRAME_BUDGET',
        reason: 'readback',
        requested: backend === 'WEBGL2' ? 672 : 1872,
        limit: fee
      });
      assert.ok(['RENDER_TARGET_CANCELLED', 'RENDER_TARGET_STALE'].includes(row.cancelled.code));
      for (const colors of row.colors) assert.deepEqual(colors, [84, 255, 0, 0, 255, 0, 0, 255, 255]);
      console.log(backend, JSON.stringify(row));
    } catch (error) {
      report.errors.push(String(error));
      console.error(backend, error);
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(report.errors, []);
} finally {
  await browser.close();
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
