// SPDX-License-Identifier: Apache-2.0
// Opens the page in headless Edge on both backends and checks what a player sees:
// - four pictures of 2048 by 2048 and one of a pixel are drawn right, are uploaded once, and the loop goes on;
// - on a device that is made to refuse large textures the pictures are drawn at half their size, and on one that
//   refuses those too they are left out, while the rest of the frame is drawn and the game goes on.
// The refusal is told by the page's own WebGL2 and WebGPU methods, wrapped here before the page loads. It stands for a
// device without memory; none is made to run out.
//
//   node examples/large-pictures/verify.mjs <absolute Playwright index.mjs> [<folder for screenshots>]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [playwrightPath, shots] = process.argv.slice(2);
if (!playwrightPath)
  throw new Error('Usage: node examples/large-pictures/verify.mjs <Playwright index.mjs> [<folder for screenshots>]');
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const server = http.createServer((request, response) => {
  const file = path.resolve(root, decodeURIComponent(new URL(request.url, 'http://x').pathname).slice(1));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  response.end(fs.readFileSync(file));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

/** Refuses textures wider than `globalThis.__widest`, as a device without memory for them does. */
function refuseWide() {
  globalThis.__widest = Infinity;
  globalThis.__refused = 0;
  const { texStorage2D, getError } = WebGL2RenderingContext.prototype;
  let pending = 0;
  WebGL2RenderingContext.prototype.texStorage2D = function (target, levels, format, width, height) {
    if (width > globalThis.__widest) {
      pending = 1285;
      globalThis.__refused++;
    } else texStorage2D.call(this, target, levels, format, width, height);
  };
  WebGL2RenderingContext.prototype.getError = function () {
    const code = pending;
    pending = 0;
    return code || getError.call(this);
  };
  if (globalThis.GPUDevice === undefined) return;
  const { createTexture, pushErrorScope, popErrorScope } = GPUDevice.prototype;
  const scopes = [];
  GPUDevice.prototype.pushErrorScope = function (filter) {
    scopes.push({ filter, refused: false });
    pushErrorScope.call(this, filter);
  };
  GPUDevice.prototype.popErrorScope = function () {
    const { refused } = scopes.pop(),
      answer = popErrorScope.call(this);
    return refused ? answer.then(() => new GPUOutOfMemoryError('refused by the check')) : answer;
  };
  GPUDevice.prototype.createTexture = function (descriptor) {
    if (descriptor.size.width > globalThis.__widest) {
      const scope = scopes.findLast(value => value.filter === 'out-of-memory');
      if (scope) scope.refused = true;
      globalThis.__refused++;
    }
    return createTexture.call(this, descriptor);
  };
}

const BLACK = [0xff000000, 0xff000000, 0xff000000, 0xff000000];
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-mock-keychain'] });
try {
  for (const backend of ['webgl2', 'webgpu']) {
    const page = await browser.newPage({ viewport: { width: 384, height: 64 } }),
      problems = [];
    page.on('pageerror', error => problems.push(error.message));
    await page.addInitScript(refuseWide);
    const open = async widest => {
      await page.addInitScript(value => (globalThis.__widest = value), widest);
      await page.goto(
        `http://127.0.0.1:${server.address().port}/examples/large-pictures/index.html?backend=${backend}`
      );
      await page
        .waitForFunction(() => globalThis.__picturesReady === true, null, { timeout: 30_000 })
        .catch(error => {
          throw new Error(problems.join('\n') || error.message);
        });
    };
    /** Draws until the frame is what it stays at, at most `frames` times, and tells the last. */
    const drawn = frames =>
      page.evaluate(async count => {
        let last;
        // A frame with more than 64 MiB of new pictures waits a few beats, and is not one of them.
        for (let i = 0, waits = 0; i < count; last.drawn || waits++ > 200 ? i++ : 0) {
          last = __pictures.draw();
          await __pictures.settle();
          if (!last.drawn) await new Promise(resolve => requestAnimationFrame(resolve));
        }
        return { ...last, expected: __pictures.expected, refused: __refused, ...__pictures.status() };
      }, frames);
    const shoot = async name => {
      if (!shots) return;
      fs.mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, `${backend}-${name}.png`) });
    };

    await open(Number.MAX_SAFE_INTEGER);
    const first = await drawn(1),
      bytes = 4 * (4 * 2048 * 2048) + 4;
    assert.equal(first.backend, backend);
    assert.deepEqual(first.quarters, first.expected, 'every quarter of every picture');
    assert.equal(first.pageWriteBytes, bytes);
    const second = await drawn(3);
    assert.deepEqual(second.quarters, second.expected);
    assert.equal(second.pageWriteBytes, bytes, 'the second frame uploads nothing');
    assert.deepEqual([second.usage.refusedFrames, second.usage.pages, second.refused], [0, 5, 0]);
    await page.evaluate(() => __pictures.start());
    await page.waitForTimeout(500);
    const running = await page.evaluate(() => __pictures.status());
    assert.deepEqual([running.loop, running.host, running.pageWriteBytes], ['running', 'active', bytes]);
    await shoot('whole');

    // No room for 2048: half the size, a quarter of the bytes, the same colors in every quarter.
    await open(1024);
    const half = await drawn(6);
    assert.ok(half.refused > 0);
    assert.deepEqual(half.quarters, half.expected);
    assert.equal(half.images.allocatedLogicalBytes, 4 * (4 * 1024 * 1024) + 4);
    assert.deepEqual([half.host, half.firstFailure, half.usage.refusedFrames], ['active', null, 0]);
    await page.evaluate(() => __pictures.start());
    await page.waitForTimeout(200);
    await shoot('half');

    // No room for 1024 either: the large pictures are left out and the dot is drawn.
    await open(512);
    const none = await drawn(12);
    assert.deepEqual(none.quarters, [BLACK, BLACK, BLACK, BLACK, none.expected[4]]);
    await page.evaluate(() => __pictures.start());
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => __pictures.status());
    assert.deepEqual([after.loop, after.host, after.firstFailure, after.errors], ['running', 'active', null, []]);
    await shoot('left-out');
    assert.deepEqual(problems, []);
    console.log(backend + ': ok, refused ' + half.refused + ' and ' + none.refused + ' textures');
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
