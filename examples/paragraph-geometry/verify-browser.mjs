// SPDX-License-Identifier: Apache-2.0
// One finite actual-browser pass; native/font/device/performance claims stay separate.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createExampleServer } from '../../tools/serve-example.mjs';
import { readPlaywright } from '../../tools/lib/tool-versions.mjs';
const [playwrightRoot, output, ...extra] = process.argv.slice(2);
if (!playwrightRoot || !output || extra.length)
  throw Error('Usage: node examples/paragraph-geometry/verify-browser.mjs <playwright-root> <new-output-directory>');
// The matrix names the oldest Playwright admitted; the report records the version that ran.
const playwrightVersion = readPlaywright(playwrightRoot).version;
const { chromium } = await import(pathToFileURL(path.join(playwrightRoot, 'index.mjs'))),
  root = path.resolve(import.meta.dirname, '../..'),
  out = path.resolve(output);
fs.mkdirSync(out);
const sha = b => createHash('sha256').update(b).digest('hex'),
  sources = new Map(),
  reports = [];
const result = {
  schema: 'egret.paragraph-text-geometry-browser/1',
  startedUtc: new Date().toISOString(),
  scope:
    'Actual optional native geometry and shared-rendered managed UI; no independent font/ink, physical-phone, IME or performance qualification.',
  environment: {
    node: process.version,
    playwright: playwrightVersion,
    channel: 'msedge',
    headless: true,
    extraFlags: [],
    physicalDevice: false
  },
  reports
};
let browser, context, server;
const physical = p =>
  p.startsWith('vendor/robust-predicates/')
    ? path.join(root, 'packages/engine/node_modules/robust-predicates', p.slice(25))
    : path.join(root, p);
const call = (page, method, ...args) =>
  page.evaluate(async ({ method, args }) => globalThis.__egretParagraphGeometry[method](...args), { method, args });
const image = page =>
  page.evaluate(async () => {
    const b = globalThis.__egretParagraphGeometry.readback();
    return {
      bytes: b.length,
      sha256: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), v =>
        v.toString(16).padStart(2, '0')
      ).join('')
    };
  });
try {
  server = createExampleServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  result.environment.browser = browser.version();
  for (const backend of ['webgl2', 'webgpu']) {
    const row = { backend, checks: [], images: [] };
    reports.push(row);
    context = await browser.newContext({ viewport: { width: 1100, height: 1000 }, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.hostname, '127.0.0.1');
      const p = decodeURIComponent(url.pathname).slice(1),
        file = physical(p);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        const bytes = fs.readFileSync(file),
          pin = { path: p, bytes: bytes.length, sha256: sha(bytes) },
          prior = sources.get(p);
        if (prior) assert.deepEqual(pin, prior, 'No source drift');
        else sources.set(p, pin);
      }
      await route.continue();
    });
    await page.goto(
      'http://127.0.0.1:' + server.address().port + '/examples/paragraph-geometry/index.html?backend=' + backend
    );
    await page.waitForFunction(() => globalThis.__egretParagraphGeometry !== undefined);
    await page.evaluate(() => globalThis.__egretParagraphGeometry.ready);
    let initial = await call(page, 'inspect');
    assert.ok(initial.paragraph.geometry.clusters.length > 20);
    assert.equal(initial.ui.boxes.find(b => b.id === 'geometry-text').height, initial.paragraph.metrics.height);
    row.checks.push('actual-font-geometry-and-managed-ui');
    const selected = await image(page);
    await call(page, 'query', { start: 0, end: 0, x: 0, y: 0 });
    const noSelection = await image(page);
    assert.notEqual(selected.sha256, noSelection.sha256);
    assert.equal(selected.bytes, 960 * 480 * 4);
    row.images.push({ name: 'selection', ...selected });
    row.checks.push('shared-rendered-selection-changes-pixels');
    await call(page, 'update', { text: 'Cafe\u0301 fi ffi 中文 abc مرحبا 123 xyz', width: 220, textAlign: 'center' });
    let a = await call(page, 'inspect');
    const q = await call(page, 'query', { start: 4, end: 6, affinity: 'upstream', x: 10, y: 10 });
    assert.equal(q.caret.offset, 3);
    assert.ok(q.selection.length);
    await page.locator('#scene').screenshot({ path: path.join(out, backend + '-selection.png') });
    row.checks.push('combining-native-boundary-and-selection');
    await call(page, 'update', { density: 2 });
    let b = await call(page, 'inspect');
    assert.deepEqual(a.paragraph.geometry.clusters, b.paragraph.geometry.clusters);
    assert.deepEqual(a.paragraph.geometry.lines, b.paragraph.geometry.lines);
    row.checks.push('density-preserves-logical-geometry');
    await call(page, 'update', { text: 'abc \u202Bمرحبا 123     \u202C xyz', width: 95, density: 1 });
    a = await call(page, 'inspect');
    const dirs = new Set(a.paragraph.geometry.clusters.map(c => c.direction));
    assert.ok(dirs.has('ltr') && dirs.has('rtl'));
    assert.ok(a.paragraph.geometry.lines.length > 1);
    row.checks.push('wrapped-bidi-visual-clusters');
    await call(page, 'update', { text: 'A\r\nB\n', width: 200 });
    a = await call(page, 'inspect');
    assert.equal(a.paragraph.geometry.lines.at(-1).start, 5);
    const end = await call(page, 'query', { start: 2, end: 3, affinity: 'downstream', x: 1, y: 1 });
    assert.notEqual(end.caret.offset, 2);
    row.checks.push('authored-CRLF-and-final-blank-line');
    await call(page, 'update', { text: 'A\nB', width: 80, maxLines: 1 });
    a = await call(page, 'inspect');
    assert.equal(a.paragraph.metrics.truncated, true);
    const hidden = await call(page, 'query', { start: 1, end: 3, x: 70, y: 1 });
    assert.equal(hidden.selection.length, 0);
    assert.ok(hidden.caret.offset <= 1);
    row.checks.push('synthetic-ellipsis-has-no-source-selection');
    const beforeFailure = await call(page, 'inspect'),
      beforeImage = await image(page);
    let refused = false;
    try {
      await call(page, 'update', { text: 'MMMMMMMM', width: 0.25, maxLines: 1 });
    } catch {
      refused = true;
    }
    assert.equal(refused, true);
    const afterFailure = await call(page, 'inspect');
    assert.deepEqual(afterFailure.paragraph.geometry, beforeFailure.paragraph.geometry);
    assert.deepEqual(await image(page), beforeImage);
    row.checks.push('failed-reflow-retains-painted-geometry');
    await call(page, 'update', { text: 'Recovered paragraph 中文', width: 300, maxLines: undefined });
    await call(page, 'query', { start: 0, end: 9, x: 4, y: 4 });
    await page.locator('#scene').screenshot({ path: path.join(out, backend + '-recovered.png') });
    row.checks.push('same-provider-recovery');
    const closed = await call(page, 'close');
    assert.equal(closed.closed, true);
    assert.equal(closed.cache.geometryBytes, 0);
    assert.equal(closed.cache.imageBytes, 0);
    assert.equal(closed.cache.callerLeases, 0);
    assert.deepEqual(closed.errors, []);
    assert.deepEqual(errors, []);
    row.closed = closed.cache;
    row.status = 'PASS';
    row.checks.push('owned-geometry-images-and-leases-drain');
    await context.close();
    context = undefined;
  }
  for (const pin of sources.values()) assert.equal(sha(fs.readFileSync(physical(pin.path))), pin.sha256);
  result.sources = [...sources.values()].sort((a, b) => a.path.localeCompare(b.path));
  result.status = 'PASS';
} catch (error) {
  result.status = 'FAIL';
  result.failure = { message: error.message, stack: error.stack };
  process.exitCode = 1;
  if (context) {
    try {
      const page = context.pages()[0];
      result.failedState = await call(page, 'inspect');
      result.cleanup = await call(page, 'close');
      await page.screenshot({ path: path.join(out, 'failed.png') });
    } catch {}
  }
} finally {
  await context?.close();
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  result.endedUtc = new Date().toISOString();
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
}
console.log(
  JSON.stringify({
    status: result.status,
    reports: reports.map(r => ({ backend: r.backend, status: r.status, checks: r.checks.length })),
    failure: result.failure
  })
);
