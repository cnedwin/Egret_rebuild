// SPDX-License-Identifier: Apache-2.0
// Opens the page in headless Edge and compares each of its cases, point by point, with colors worked out by hand:
// tints, values of one object, alpha, extra pictures, positions, filters with padding, two filters in order, an Egret 5
// CustomFilter, time, corners that move, blend modes, copies of what is drawn, turned pieces of an atlas, nine slices,
// words, meshes, a mistake in one shader, and a source replaced while the page runs.
//
//   node examples/custom-shaders/verify.mjs <absolute Playwright index.mjs> [webgl2|webgpu|both] [<screenshot folder>]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [playwrightPath, wanted = 'both', shots] = process.argv.slice(2);
if (!playwrightPath || !['webgl2', 'webgpu', 'both'].includes(wanted))
  throw new Error(
    'Usage: node examples/custom-shaders/verify.mjs <Playwright index.mjs> [webgl2|webgpu|both] [<screenshot folder>]'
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

const browser = await chromium.launch({ channel: 'msedge', args: ['--use-mock-keychain'] });
let failed = 0;
try {
  // Each backend as games use it; WebGL2 also with pages the texture unit filters, and both mixing colors as light.
  const runs = (wanted === 'both' ? ['webgl2', 'webgpu'] : [wanted]).flatMap(backend => [
    [backend, ''],
    ...(backend === 'webgl2' ? [[backend, '&sampling=hardware']] : []),
    [backend, '&space=linear']
  ]);
  for (const [backend, more] of runs) {
    const run = backend + more.replace('&', ' ');
    const page = await browser.newPage({ viewport: { width: 256, height: 1024 } }),
      problems = [];
    page.on('pageerror', error => problems.push(error.message));
    await page.goto(
      `http://127.0.0.1:${server.address().port}/examples/custom-shaders/index.html?backend=${backend}${more}`
    );
    await page
      .waitForFunction(() => globalThis.__shadersReady === true, null, { timeout: 30_000 })
      .catch(error => {
        throw new Error(problems.join('\n') || error.message);
      });
    await page.waitForTimeout(300);
    const drawn = () =>
      page.evaluate(async () => {
        __shaders.stop();
        await __shaders.settle();
        const cases = __shaders.draw();
        await __shaders.settle();
        return cases;
      });
    const tell = (step, cases) => {
      for (const { name, drawn, wrong } of cases) {
        if (drawn && wrong.length === 0) continue;
        failed++;
        const [first] = wrong;
        console.log(
          `${run} ${step}: "${name}" is wrong at ${wrong.length} of 64 points` +
            (first ? `; at ${first.x},${first.y} it is ${first.seen} and should be ${first.due}` : '')
        );
      }
    };
    const prepared = await page.evaluate(() => __shaders.prepare());
    if (prepared.code !== null) {
      failed++;
      console.log(`${run}: the Host compiles no custom shaders (${prepared.code})`);
    }
    for (const { name, state, messages } of prepared.reports)
      if (state !== 'ready') {
        failed++;
        console.log(`${run}: "${name}" was refused: ${messages.map(one => one.text).join(' ')}`);
      }
    const cases = await drawn();
    tell('first', cases);
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, `custom-shaders-${run.replace(/\W/g, '-')}.png`) });
    }
    // A source with a mistake changes nothing and says where the mistake is; a right one is shown.
    const wrong = await page.evaluate(() => __shaders.replaceWrong());
    assert.deepEqual([wrong.state, wrong.messages[0].line, wrong.messages[0].code], ['failed', 1, 'UNKNOWN_NAME']);
    const right = await page.evaluate(() => __shaders.replace([0, 0.5, 1]));
    assert.equal(right.state, 'ready', JSON.stringify(right.messages));
    tell('replaced', await drawn());
    // The values of a character take one vector, and a window holds 1,023 of them: one batch.
    const calls = await page.evaluate(() => __shaders.letters());
    console.log(`${run}: 1,000 characters with a value each took ${calls} draw calls`);
    assert.ok(calls === 1, `${calls} draw calls`);
    const kept = await page.evaluate(() => __shaders.resources());
    // Two draws in a row share the copy of what is behind them, so it is made fewer times than it is read.
    assert.ok(
      kept.programs > 0 && kept.compiling === 0 && kept.refused <= 1 && kept.screenCopies > 0,
      JSON.stringify(kept)
    );
    if (backend === 'webgl2') {
      // A shader that drew for two seconds is not to blame for the loss. Newer ones would be tried one after another.
      await page.waitForTimeout(2100);
      await page.evaluate(() => __shaders.lose());
      await page.evaluate(() => __shaders.prepare());
      tell('after its context was lost', await drawn());
    }
    const status = await page.evaluate(() => __shaders.status());
    assert.deepEqual([status.backend, status.size, status.errors, problems], [backend, [256, 1024], [], []]);
    // The case with a mistake is told once, however many frames there were.
    const told = status.warnings.filter(one => one.startsWith('SHADER2D_COMPILE_FAILED') && one.includes('missing'));
    if (told.length !== 1 || status.warnings.length !== 1) {
      failed++;
      console.log(`${run}: ${status.warnings.join('\n')}`);
    }
    console.log(
      `${run}: ${prepared.reports.length} sources read, ${cases.filter(one => one.wrong.length === 0).length} of ${cases.length} cases are right`
    );
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed > 0) {
  console.log(`FAILED: ${failed}`);
  process.exitCode = 1;
} else console.log('custom shaders: PASS');
