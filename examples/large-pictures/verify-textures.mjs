// SPDX-License-Identifier: Apache-2.0
// Opens the textures page in headless Edge on both backends and checks:
// - prepared pictures, one with smaller copies and one of 4,096 pixels a side, are drawn right by a frame that
//   sends nothing;
// - part of a writable texture is sent alone and drawn in its place, and is there after the context is lost;
// - three new pictures of 4096 by 4096 are drawn within a short wait, during which the last frame stays on the screen;
// - a blur whose size came and went has the pixels of one drawn at that size at once.
//
//   node examples/large-pictures/verify-textures.mjs <absolute Playwright index.mjs> [<folder for screenshots>]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [playwrightPath, shots] = process.argv.slice(2);
if (!playwrightPath)
  throw new Error(
    'Usage: node examples/large-pictures/verify-textures.mjs <Playwright index.mjs> [<folder for screenshots>]'
  );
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

const MiB = 1048576,
  RED = 0xff2020e0,
  GREEN = 0xff20e020,
  BLUE = 0xffe02020,
  GOLD = 0xff20c0e0;
const middle = place => [64 * place + 32, 32];
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-mock-keychain'] });
try {
  for (const backend of ['webgl2', 'webgpu']) {
    const page = await browser.newPage({ viewport: { width: 512, height: 64 } }),
      problems = [];
    page.on('pageerror', error => problems.push(error.message));
    const open = async () => {
      await page.goto(
        `http://127.0.0.1:${server.address().port}/examples/large-pictures/textures.html?backend=${backend}`
      );
      await page
        .waitForFunction(() => globalThis.__texturesReady === true, null, { timeout: 30_000 })
        .catch(error => {
          throw new Error(problems.join('\n') || error.message);
        });
    };
    const call = (name, ...values) => page.evaluate(([key, list]) => __textures[key](...list), [name, values]);
    const shoot = async name => {
      if (!shots) return;
      fs.mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, `${backend}-${name}.png`) });
    };

    await open();
    await call('make', 'red', 2048, 2048, RED);
    await call('make', 'green', 4096, 4096, GREEN);
    await call('make', 'gold', 1024, 1024, GOLD);
    assert.equal(await call('prepare', ['red', 'green']), true);
    assert.equal(await call('prepare', ['gold'], { mipmaps: true }), true);
    for (const [place, name] of ['red', 'green', 'gold'].entries()) await call('show', place, name);
    const prepared = await call('draw', [middle(0), middle(1), middle(2)]);
    assert.deepEqual(prepared, { drawn: true, sent: 0, colors: [RED, GREEN, GOLD] }, 'prepared before the frame');
    assert.equal((await call('status')).backend, backend);
    await call('settle');
    const { textures } = await call('status');
    assert.ok(textures.bytes.drawn > 85 * MiB, 'one with smaller copies, a third more');
    assert.deepEqual([textures.bytes.resident, textures.bytes.uploaded], [textures.bytes.drawn, 0]);

    // A quarter of a writable texture.
    await call('makeWritable', 'board', 256, 256, BLUE);
    await call('show', 3, 'board');
    const corners = [
      [208, 16],
      [240, 48]
    ];
    assert.deepEqual((await call('draw', corners)).colors, [BLUE, BLUE]);
    await call('settle');
    await call('write', 'board', 128, 128, 128, 128, GOLD);
    assert.deepEqual(await call('draw', corners), { drawn: true, sent: 4 * 128 * 128, colors: [BLUE, GOLD] });
    await call('settle');
    if (backend === 'webgl2') {
      await call('lose');
      await page.waitForFunction(() => __textures.status().host === 'active', null, { timeout: 10_000 });
      let again;
      for (let i = 0; i < 100; i++) {
        again = await call('draw', [...corners, middle(1)]);
        await call('settle');
        if (again.drawn) break;
        await page.waitForTimeout(20);
      }
      assert.deepEqual(again.colors, [BLUE, GOLD, GREEN], 'after the context came back');
    }

    // More new pictures than one frame should send.
    await page.waitForTimeout(1200); // The frame after a loss may have waited, and none waits again within a second.
    const before = await page.screenshot();
    await call('clear');
    const many = [0, 1, 2],
      color = i => 0xff202020 + 0x301008 * i;
    // In one go, before much of them is prepared on its own.
    const held = await page.evaluate(async colors => {
      for (const [i, value] of colors.entries()) {
        await __textures.make('many' + i, 4096, 4096, value);
        __textures.show(i, 'many' + i);
      }
      return __textures.draw();
    }, many.map(color));
    assert.equal(held.drawn, false, 'the first beat waits');
    assert.ok((await page.screenshot()).equals(before), 'the last frame is still on the screen');
    const large = await page.evaluate(async points => {
      const started = performance.now();
      let beats = 0,
        most = 0;
      for (;;) {
        const at = performance.now(),
          frame = __textures.draw(points);
        most = Math.max(most, performance.now() - at);
        beats++;
        if (frame.drawn || beats > 600) return { ...frame, beats, most, waited: performance.now() - started };
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
    }, many.map(middle));
    assert.deepEqual(large.colors, many.map(color));
    assert.ok(large.waited < 2000, large.waited + ' ms');
    await call('settle');
    await shoot('many');

    // The blur of a size that came and went, and one drawn at that size at once.
    await call('clear');
    for (let i = 0; i < 40; i++) {
      await call('blur', Math.round(24 + 16 * Math.sin(i / 3)));
      await call('draw');
      await call('settle');
    }
    await call('blur', 30);
    const kept = await call('draw', [], true);
    await call('settle');
    const { warnings, errors, host, textures: last } = await call('status');
    assert.deepEqual([warnings, errors, host], [[], [], 'active']);
    assert.ok(last.bytes.idle <= 32 * MiB);
    await open();
    await call('blur', 30);
    const fresh = await call('draw', [], true);
    assert.ok(new Set(fresh.all).size > 8, 'a blur was drawn');
    assert.deepEqual(kept.all, fresh.all, 'the same pixels');
    assert.deepEqual(problems, []);
    console.log(
      `${backend}: ok, three new pictures in ${large.beats + 1} beats and ${Math.round(large.waited)} ms, ` +
        `the longest beat ${Math.round(large.most)} ms`
    );
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
