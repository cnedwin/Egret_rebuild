// SPDX-License-Identifier: Apache-2.0
// Finite example-local collector; never builds and never changes product files.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  canonicalTextBytes,
  fingerprintFile,
  logicalPath,
  ownerRelativePath,
  physicalPathKey,
  samePhysicalPath
} from '../../tools/lib/file-identity.mjs';
import { cases, assets, sourceReferences } from './fixture.mjs';
import { localPackage } from '../../tools/lib/local-package.mjs';
import { PLAYWRIGHT_RULE, readPlaywright } from '../../tools/lib/tool-versions.mjs';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  const k = process.argv[i],
    v = process.argv[i + 1];
  if (!['--playwright', '--output'].includes(k) || args.has(k) || !v || v.startsWith('--'))
    throw Error(
      'Use --playwright <installed Playwright ' +
        PLAYWRIGHT_RULE +
        '> --output <new absolute directory outside repository>'
    );
  args.set(k, v);
}
assert.equal(args.size, 2);
function directory(value) {
  physicalPathKey(value);
  const absolute = path.resolve(value),
    s = fs.lstatSync(absolute);
  assert.ok(s.isDirectory() && !s.isSymbolicLink() && samePhysicalPath(absolute, fs.realpathSync(absolute)));
  return absolute;
}
directory(root);
const pw = directory(args.get('--playwright'));
// The matrix names the oldest Playwright admitted; the report records the version that ran.
const playwrightVersion = readPlaywright(pw).version;
physicalPathKey(args.get('--output'));
const output = path.resolve(args.get('--output'));
directory(path.dirname(output));
logicalPath(path.basename(output));
let inside = true;
try {
  ownerRelativePath(root, output);
} catch (e) {
  if (!(e instanceof RangeError)) throw e;
  inside = false;
}
assert.equal(inside, false);
assert.equal(fs.existsSync(output), false);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const html = 'examples/ui-data-panel/index.html',
  main = 'examples/ui-data-panel/main.mjs';
const aliases = {
  '@egret/engine': '/packages/engine/dist/index.js',
  '@egret/engine/ui': '/packages/engine/dist/ui/index.js',
  '@egret/engine/text': '/packages/engine/dist/text.js',
  '@egret/engine/web/text': '/packages/engine/dist/web/text.js',
  '@egret/engine/web/pointer': '/packages/engine/dist/web/pointer.js',
  '@egret/engine/webgpu': '/packages/engine/dist/web/webgpu.js',
  '@egret/engine/webgl2': '/packages/engine/dist/web/webgl2.js',
  '@egret/runtime': '/packages/runtime/dist/index.js',
  '@egret/runtime/ui': '/packages/runtime/dist/ui/index.js',
  '@egret/runtime/text': '/packages/runtime/dist/text/index.js',
  '@egret/runtime/input': '/packages/runtime/dist/input/index.js',
  '@egret/contracts': '/packages/contracts/dist/index.js',
  '@egret/contracts/resources': '/packages/contracts/dist/resources/index.js',
  '#egret-textured-frame-state': '/packages/engine/dist/internal/texturedFrameState.js',
  '#egret-pointer-input': '/packages/engine/dist/input/pointerInput.js',
  'robust-predicates': '/vendor/robust-predicates/index.js'
};
const vendor = localPackage(root, path.join(root, 'node_modules/robust-predicates'), 'robust-predicates', '3.0.3');
assert.ok(
  samePhysicalPath(fs.realpathSync(path.join(root, 'packages/engine/node_modules/robust-predicates')), vendor),
  'checkout dependency aliases must share the authenticated owner'
);
const inputs = new Map(),
  routes = new Map();
let total = 0;
function retain(file) {
  logicalPath(file);
  if (inputs.has(file)) return inputs.get(file);
  assert.ok(inputs.size < 2048);
  const vend = file.startsWith('vendor/robust-predicates/'),
    owner = vend ? vendor : root,
    local = vend ? file.slice(25) : file;
  const pin = fingerprintFile(owner, local),
    bytes = fs.readFileSync(path.join(owner, local));
  assert.ok(pin.bytes <= 4194304 && total + pin.bytes <= 134217728);
  assert.equal(bytes.length, pin.bytes);
  assert.equal(sha(bytes), pin.sha256);
  const row = { ...pin, path: file, owner: vend ? 'robust-predicates' : 'repository', ownerPath: local, body: bytes };
  inputs.set(file, row);
  total += bytes.length;
  return row;
}
// Exact lexical reader copied from the established multi-pointer collector.
function literalImports(file, source) {
  const tokens = [];
  let at = 0;
  while (at < source.length) {
    const char = source[at];
    if (/\s/.test(char)) {
      at++;
      continue;
    }
    if (source.slice(at, at + 2) === '//') {
      const end = source.indexOf('\n', at + 2);
      at = end < 0 ? source.length : end;
      continue;
    }
    if (source.slice(at, at + 2) === '/*') {
      const end = source.indexOf('*/', at + 2);
      if (end < 0) throw Error('Unterminated comment');
      at = end + 2;
      continue;
    }
    if (char === '"' || char === "'") {
      const quote = char,
        start = ++at;
      while (at < source.length && source[at] !== quote) {
        if (source[at] === '\\') at++;
        at++;
      }
      if (at >= source.length) throw Error('Unterminated string');
      tokens.push({ kind: 'string', value: source.slice(start, at++) });
      continue;
    }
    if (char === '`') {
      const start = ++at;
      while (at < source.length && source[at] !== '`') {
        if (source[at] === '\\') at++;
        at++;
      }
      if (at >= source.length || /\bimport\b/.test(source.slice(start, at)))
        throw Error('Unsupported template import syntax');
      at++;
      tokens.push({ kind: 'template', value: '' });
      continue;
    }
    if (char === '/' && ['(', '=', ':', ',', 'return', '[', '!', '?', '|', '&'].includes(tokens.at(-1)?.value)) {
      at++;
      let bracket = false,
        finished = false;
      while (at < source.length) {
        const next = source[at++];
        if (next === '\\') {
          at++;
          continue;
        }
        if (next === '[') bracket = true;
        if (next === ']') bracket = false;
        if (next === '/' && !bracket) {
          finished = true;
          break;
        }
      }
      if (!finished) throw Error('Unterminated regex');
      while (/[A-Za-z]/.test(source[at] ?? '')) at++;
      tokens.push({ kind: 'regex', value: '' });
      continue;
    }
    if (/[A-Za-z_$]/.test(char)) {
      const start = at++;
      while (/[A-Za-z0-9_$]/.test(source[at] ?? '')) at++;
      tokens.push({ kind: 'word', value: source.slice(start, at) });
      continue;
    }
    tokens.push({ kind: 'punctuation', value: char });
    at++;
  }
  const result = [];
  function literal(t) {
    if (t?.kind !== 'string' || !t.value || /[\\\s%?:\0]/.test(t.value))
      throw Error('Only simple literal imports admitted: ' + file);
    result.push(t.value);
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind !== 'word') continue;
    if (t.value === 'import') {
      const n = tokens[i + 1];
      if (n?.value === '.') continue;
      if (n?.value === '(') {
        literal(tokens[i + 2]);
        if (tokens[i + 3]?.value !== ')') throw Error('Nonliteral/options dynamic import');
      } else if (n?.kind === 'string') literal(n);
      else {
        let end = i + 1;
        while (end < tokens.length && !['from', ';'].includes(tokens[end].value)) end++;
        if (tokens[end]?.value !== 'from') throw Error('Unresolved static import');
        literal(tokens[end + 1]);
      }
    } else if (t.value === 'export' && ['{', '*'].includes(tokens[i + 1]?.value)) {
      let end = i + 1;
      while (end < tokens.length && !['from', ';'].includes(tokens[end].value)) end++;
      if (tokens[end]?.value === 'from') literal(tokens[end + 1]);
    }
  }
  return result;
}
function visit(file) {
  logicalPath(file);
  if (routes.has(file)) return;
  assert.ok(routes.size < 512);
  assert.ok(
    file === main ||
      file.startsWith('vendor/robust-predicates/') ||
      /^packages\/(engine|runtime|contracts)\/dist\/[\w/.-]+\.js$/.test(file)
  );
  const row = retain(file);
  routes.set(file, row);
  for (const name of literalImports(file, row.body.toString('utf8'))) {
    const next = name.startsWith('.')
      ? path.posix.normalize(path.posix.join(path.posix.dirname(file), name))
      : aliases[name]?.slice(1);
    assert.ok(next, 'Unmapped import ' + name + ' in ' + file);
    if (file.startsWith('vendor/')) assert.ok(next.startsWith('vendor/robust-predicates/'));
    visit(next);
  }
}
const maps = [
  ...retain(html)
    .body.toString('utf8')
    .matchAll(/<script type="importmap">([^<]+)<\/script>/g)
];
assert.equal(maps.length, 1);
assert.deepEqual(JSON.parse(maps[0][1]), { imports: aliases });
routes.set(html, retain(html));
visit(main);
for (const [file, bytes, hash] of assets) {
  const row = retain(file);
  assert.equal(row.bytes, bytes);
  assert.equal(row.sha256, hash);
  routes.set(file, row);
}
for (const f of [
  ...sourceReferences,
  'examples/ui-data-panel/fixture.mjs',
  'examples/ui-data-panel/verify.mjs',
  'examples/ui-data-panel/README.md',
  'examples/ui-data-panel/README.zh-CN.md',
  'examples/ui-data-panel/PROVENANCE.md',
  'examples/ui-data-panel/PROVENANCE.zh-CN.md',
  'tests/ui/ui-data-panel-example.test.mjs',
  'tools/lib/file-identity.mjs',
  'tools/lib/local-package.mjs',
  'tools/verify-multi-pointer.mjs',
  'tools/build.mjs',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.base.json',
  'vendor/robust-predicates/package.json',
  'vendor/robust-predicates/LICENSE'
])
  retain(f);
// Preserve the complete finite TypeScript input/declaration closure, including erased types.
function sourceTree(folder) {
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const f = folder + '/' + entry.name;
    assert.equal(entry.isSymbolicLink(), false);
    if (entry.isDirectory()) sourceTree(f);
    else if (/\.ts$/.test(f)) retain(f);
  }
}
for (const pkg of ['engine', 'runtime', 'contracts']) {
  const base = 'packages/' + pkg;
  assert.ok(samePhysicalPath(fs.realpathSync(path.join(root, 'node_modules/@egret', pkg)), path.join(root, base)));
  retain(base + '/package.json');
  for (const f of fs.readdirSync(path.join(root, base)).filter(x => /^tsconfig.*\.json$/.test(x)))
    retain(base + '/' + f);
  sourceTree(base + '/src');
  if (pkg === 'engine') {
    sourceTree(base + '/web');
    sourceTree(base + '/rendering');
  }
}
for (const file of routes.keys()) if (/^packages\//.test(file)) retain(file.slice(0, -3) + '.d.ts');
for (const [specifier, route] of Object.entries(aliases)) {
  if (!specifier.startsWith('@egret/')) continue;
  const parts = specifier.slice(7).split('/'),
    pkg = parts.shift(),
    entry = parts.length ? './' + parts.join('/') : '.';
  const manifest = JSON.parse(retain('packages/' + pkg + '/package.json').body);
  assert.equal(manifest.exports[entry].import, './' + route.slice(('/packages/' + pkg + '/').length));
}
fs.mkdirSync(output);
const snapshot = path.join(output, 'snapshot');
fs.mkdirSync(snapshot);
const rows = [...inputs.values()].map(({ body, ...pin }) => pin);
for (const row of inputs.values()) {
  const dest = path.join(snapshot, row.path);
  assert.equal(ownerRelativePath(snapshot, dest), row.path);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, row.body, { flag: 'wx' });
}
const report = {
  format: 'egret.ui-data-panel-browser/1',
  status: 'RUNNING',
  startedAt: new Date().toISOString(),
  sourceFreeze: { beforeBrowserLaunch: true, files: rows, bytes: total },
  toolDependencies: [fingerprintFile(pw, 'package.json'), fingerprintFile(pw, 'index.mjs')],
  environment: {
    node: process.version,
    os: os.type(),
    release: os.release(),
    platform: process.platform,
    playwright: playwrightVersion,
    channel: 'msedge',
    headless: true,
    extraFlags: [],
    viewport: { width: 960, height: 640 },
    deviceScaleFactor: 1,
    physicalDevice: false
  },
  backends: [],
  errors: [],
  cleanup: { contexts: false, browser: false, server: false },
  snapshotIntegrity: false
};
fs.writeFileSync(
  path.join(output, 'source-freeze.json'),
  canonicalTextBytes(
    JSON.stringify(
      { sourceFreeze: report.sourceFreeze, toolDependencies: report.toolDependencies, fixtures: cases },
      null,
      2
    )
  ),
  { flag: 'wx' }
);
const contexts = [],
  served = new Set(),
  artifacts = [];
let browser, server;
// A timed-out observation is incomplete; closing its realm is not native drain proof.
async function bounded(promise, label, milliseconds = 30000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('COLLECTOR_DEADLINE: ' + label)), milliseconds);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function save(name, bytes) {
  assert.ok(artifacts.length < 120 && bytes.length < 8388608);
  const destination = path.join(output, name);
  fs.writeFileSync(destination, bytes, { flag: 'wx' });
  const pin = fingerprintFile(output, name);
  assert.equal(pin.sha256, sha(bytes));
  artifacts.push(pin);
  return pin;
}
try {
  const { chromium } = await import(pathToFileURL(path.join(pw, 'index.mjs')).href);
  server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1'),
        file = decodeURIComponent(url.pathname).slice(1);
      if (
        !['GET', 'HEAD'].includes(req.method) ||
        !routes.has(file) ||
        (url.search && (file !== html || !['?backend=webgpu', '?backend=webgl2'].includes(url.search)))
      ) {
        res.writeHead(404);
        res.end();
        return;
      }
      const pin = routes.get(file),
        bytes = fs.readFileSync(path.join(snapshot, file));
      assert.equal(sha(bytes), pin.sha256);
      served.add(file);
      const type = file.endsWith('.html')
        ? 'text/html; charset=utf-8'
        : file.endsWith('.png')
          ? 'image/png'
          : file.endsWith('.ttf')
            ? 'font/ttf'
            : 'text/javascript; charset=utf-8';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (e) {
      report.errors.push(String(e));
      res.writeHead(500);
      res.end();
    }
  });
  await new Promise((yes, no) => {
    server.once('error', no);
    server.listen(0, '127.0.0.1', yes);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  report.environment.browser = browser.version();
  for (const backend of ['webgpu', 'webgl2']) {
    const row = { backend, status: 'RUNNING', checks: [], cleanup: false };
    report.backends.push(row);
    const context = await browser.newContext({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1 });
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const evaluate = (fn, arg, milliseconds = 30000) =>
      bounded(page.evaluate(fn, arg), 'page evaluation', milliseconds);
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    try {
      await page.goto('http://127.0.0.1:' + server.address().port + '/' + html + '?backend=' + backend);
      await evaluate(async () => await (await import('./main.mjs')).ready);
      row.environment = await evaluate(() => ({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        dpr: devicePixelRatio,
        fontFaces: [...document.fonts].map(f => ({
          family: f.family,
          status: f.status,
          weight: f.weight,
          style: f.style
        }))
      }));
      const inspect = () => evaluate(async () => (await import('./main.mjs')).inspect());
      async function capture(name, expected = cases[name]) {
        const raw = await evaluate(async () => (await import('./main.mjs')).readback());
        assert.equal(raw.width, 960);
        assert.equal(raw.height, 640);
        const pixels = Buffer.from(raw.base64, 'base64');
        assert.equal(pixels.length, 2457600);
        const pin = save(backend + '-' + name + '.rgba', pixels);
        for (const [x, y, color] of expected.pixels) {
          assert.deepEqual(
            [...pixels.subarray((y * 960 + x) * 4, (y * 960 + x) * 4 + 4)],
            color,
            name + ' pixel ' + x + ',' + y
          );
        }
        await page.locator('#scene').screenshot({ path: path.join(output, backend + '-' + name + '.png') });
        artifacts.push(fingerprintFile(output, backend + '-' + name + '.png'));
        const state = await inspect();
        assert.deepEqual(state.rootB.origin, { x: 700, y: 12 });
        assert.deepEqual(state.rootB.viewport, { width: 200, height: 148 });
        assert.deepEqual(
          state.rootB.boxes.map(b => [b.id, b.x, b.y, b.width, b.height]),
          [
            ['side-panel', 0, 0, 200, 148],
            ['toolbar', 0, 0, 200, 20],
            ['toolbar-left', 0, 0, 96, 20],
            ['toolbar-right', 96, 0, 104, 20],
            ['side', 0, 20, 200, 128]
          ],
          'independent fixed B column/toolbar/list boxes'
        );
        if (expected.anchor) {
          assert.deepEqual(state.rootA.anchor, { key: expected.anchor[0], offset: expected.anchor[1] });
          assert.equal(state.rootA.scrollOffset, expected.scroll);
          assert.equal(state.rootA.density, expected.density);
          assert.deepEqual(state.rootA.origin, { x: expected.origin[0], y: expected.origin[1] });
          assert.deepEqual(state.rootA.viewport, { width: expected.viewport[0], height: expected.viewport[1] });
        }
        row.checks.push({ name, pixels: expected.pixels, raw: pin, snapshot: state });
        return pixels;
      }
      async function hitSequence(name) {
        const rect = await page.locator('#scene').boundingBox();
        assert.ok(rect && rect.width === 960 && rect.height === 640);
        const observed = [];
        for (const [x, y, key] of cases[name].hits) {
          const before = (await inspect()).events.length;
          await page.mouse.move(rect.x + x, rect.y + y);
          await page.mouse.down();
          await page.mouse.up();
          const events = (await inspect()).events.slice(before);
          const begins = events.filter(e => e.kind === 'begin'),
            ends = events.filter(e => e.kind === 'end');
          assert.equal(begins.length, key === null ? 0 : 1, name + ' hit ' + x + ',' + y);
          assert.equal(ends.length, key === null ? 0 : 1);
          if (key !== null) {
            assert.equal(begins[0].key, key);
            assert.equal(ends[0].key, key);
            assert.equal(begins[0].pointerType, 'mouse');
            assert.equal(ends[0].bindingGeneration, begins[0].bindingGeneration);
          }
          observed.push({ point: [x, y], expected: key, events });
        }
        row.checks.push({ name: name + '-actual-mouse', sequence: observed });
      }
      const initial = await capture('initial');
      await hitSequence('initial');
      const initialState = await inspect();
      let oldComplete;
      for (const name of ['scroll', 'resize', 'move', 'recycle', 'return']) {
        await evaluate(async name => await (await import('./main.mjs')).action(name), name);
        const pixels = await capture(name);
        if (name === 'return') oldComplete = pixels;
        await hitSequence(name);
      }
      const before = await inspect(),
        oldGeneration = before.rootA.rows.find(r => r.key === 'row-02').bindingGeneration;
      row.checks.push({
        name: 'recycled-row-has-fresh-generation',
        initial: initialState.rootA.rows.find(r => r.key === 'row-02').bindingGeneration,
        current: oldGeneration
      });
      assert.notEqual(initialState.rootA.rows.find(r => r.key === 'row-02').bindingGeneration, oldGeneration);
      await evaluate(async () => (await import('./main.mjs')).beginReplacement());
      await page.waitForFunction(async () => (await import('./main.mjs')).inspect().gateEntered);
      await evaluate(async () => await (await import('./main.mjs')).pendingFrame());
      const pendingPixels = await capture('pending');
      assert.deepEqual(pendingPixels, oldComplete, 'all pending pixels preserve old complete presentation');
      await hitSequence('pending');
      const pending = await inspect();
      assert.equal(pending.rootA.committedRevision, before.rootA.committedRevision);
      assert.deepEqual(pending.rootA.rows, before.rootA.rows);
      assert.equal(pending.rootA.scrollExtent, before.rootA.scrollExtent);
      await evaluate(async () => await (await import('./main.mjs')).finishReplacement());
      await capture('complete');
      await hitSequence('complete');
      const complete = await inspect();
      assert.equal(complete.rootA.rows.find(r => r.key === 'row-02').box.height, 80);
      assert.equal(complete.rootA.scrollExtent, before.rootA.scrollExtent + 16);
      assert.notEqual(complete.rootA.rows.find(r => r.key === 'row-02').bindingGeneration, oldGeneration);
      await evaluate(async () => await (await import('./main.mjs')).action('replay'));
      const replay = await capture('replay', { ...cases.initial, anchor: undefined });
      assert.deepEqual(replay, initial, 'retained original complete frame');
      // Independent literal theme pixels: the unchanged side panel remains a second live domain.
      const themeCall = kind => evaluate(async kind => await (await import('./main.mjs')).themeAction(kind), kind);
      const themeCapture = async (name, color, badgeY, skin) =>
        capture(name, {
          pixels: [
            [200, 72, color],
            [47, 72, [23, 32, 51, 255]],
            [648, 72, [23, 32, 51, 255]],
            [800, 40, [112, 80, 160, 255]],
            [720, 20, [68, 96, 128, 255]],
            ...(badgeY === undefined ? [] : [[58, badgeY, skin]])
          ]
        });
      await themeCall('dark');
      await themeCapture('theme-dark', [32, 48, 80, 255], 122, [255, 0, 0, 255]);
      const dark = await inspect();
      await themeCall('light');
      await themeCapture('theme-light', [192, 208, 224, 255], 122, [0, 255, 0, 255]);
      const light = await inspect();
      assert.equal(
        light.rootA.counters.layoutPasses,
        dark.rootA.counters.layoutPasses,
        'paint-only does not run layout'
      );
      assert.equal(light.rootA.counters.measurementCalls, 0);
      assert.deepEqual(light.rootA.boxes, dark.rootA.boxes);
      assert.deepEqual(
        light.rootA.rows.map(r => r.box),
        dark.rootA.rows.map(r => r.box)
      );
      await themeCall('large');
      const largePixels = await themeCapture('theme-large', [32, 48, 80, 255], 162, [255, 0, 0, 255]);
      const large = await inspect();
      assert.deepEqual(large.rootA.anchor, { key: 'row-02', offset: 28 });
      assert.equal(large.rootA.rows.find(r => r.key === 'row-02').box.height, 120);
      assert.ok(large.rootA.counters.layoutPasses > light.rootA.counters.layoutPasses);
      await themeCall('pending');
      const themePending = await themeCapture('theme-pending', [32, 48, 80, 255], 162, [255, 0, 0, 255]);
      assert.deepEqual(themePending, largePixels);
      assert.equal((await inspect()).rootA.theme.id, 'large');
      await themeCall('cancel');
      await themeCapture('theme-cancel', [32, 48, 80, 255], 162, [255, 0, 0, 255]);
      assert.equal((await inspect()).rootA.theme.id, 'large');
      await themeCall('pending');
      await themeCall('finish');
      await themeCapture('theme-finished', [80, 48, 32, 255], 162, [0, 255, 0, 255]);
      assert.equal((await inspect()).rootA.theme.id, 'delayed');
      await themeCall('large');
      await themeCall('failure');
      await themeCall('finish');
      const failedPixels = await themeCapture('theme-failed', [32, 48, 80, 255], 162, [255, 0, 0, 255]);
      assert.deepEqual(failedPixels, largePixels);
      assert.equal((await inspect()).rootA.theme.id, 'large');
      await themeCall('large');
      await themeCall('pending');
      await themeCall('supersede');
      await themeCapture('theme-superseded', [192, 208, 224, 255], 122, [0, 255, 0, 255]);
      assert.equal((await inspect()).rootA.theme.id, 'light');
      await evaluate(async () => await (await import('./main.mjs')).action('dispose-a'));
      await capture('dispose-a');
      await hitSequence('dispose-a');
      const closed = await evaluate(async () => await (await import('./main.mjs')).close());
      assert.equal(closed.state, 'closed');
      assert.equal(closed.inputState, 'closed');
      assert.equal(closed.scopeState, 'closed');
      assert.equal(closed.checks.pendingReadbacks, 0);
      assert.equal(closed.checks.fontRemoved, true);
      assert.equal(closed.checks.bitmapClosed, true);
      assert.equal(closed.checks.textureDisposals, 1);
      assert.equal(closed.textCacheStatus.closed, true);
      for (const key of ['pendingJobs', 'pendingWaiters', 'activeCallerLeases', 'occupiedSlots'])
        assert.equal(closed.textCacheStatus[key], 0, 'closed text owner ' + key);
      assert.equal(closed.errors.length, 1);
      assert.equal(closed.errors[0].code, 'UI_PREPARE_FAILED');
      assert.deepEqual(closed.diagnostics, []);
      assert.equal(closed.rootA.rows.length, 0);
      assert.equal(closed.rootB.rows.length, 0);
      const bindingId = v => JSON.stringify([v.ownerId, v.key, v.bindingGeneration, v.contentVersion]);
      const entered = closed.binds.map(bindingId),
        retired = closed.unbinds.map(bindingId);
      for (const ownerId of ['panel-a', 'panel-b'])
        assert.ok(
          closed.binds.some(v => v.ownerId === ownerId),
          'entered binding for ' + ownerId
        );
      assert.equal(entered.length, new Set(entered).size, 'unique binding entries');
      assert.equal(retired.length, new Set(retired).size, 'unique terminal callbacks');
      assert.deepEqual(retired.sort(), entered.sort(), 'every entered binding has exactly one terminal callback');
      assert.deepEqual(pageErrors, []);
      row.checks.push({ name: 'cleanup', snapshot: closed });
      row.cleanup = true;
      row.status = 'PASS';
    } catch (error) {
      row.status = 'FAIL';
      row.failure = { message: String(error?.message ?? error), stack: error?.stack };
      try {
        row.failureCleanup = await evaluate(async () => await (await import('./main.mjs')).close(), undefined, 10000);
      } catch (cleanupError) {
        row.cleanupFailure = String(cleanupError);
      }
      if (
        /(?:WEBGPU|WEBGL).*UNAVAILABLE|ADAPTER_UNAVAILABLE|CONTEXT_UNAVAILABLE|navigator.gpu/i.test(row.failure.message)
      )
        row.status = 'OPEN';
    }
    await bounded(context.close(), 'context close', 10000);
  }
  report.status = report.backends.every(v => v.status === 'PASS')
    ? 'PASS'
    : report.backends.some(v => v.status === 'FAIL')
      ? 'FAIL'
      : 'OPEN';
} catch (error) {
  report.status = 'FAIL';
  report.failure = { message: String(error?.message ?? error), stack: error?.stack };
} finally {
  const cleanupErrors = [];
  for (const context of contexts)
    try {
      await bounded(context.close(), 'context close', 10000);
    } catch (e) {
      cleanupErrors.push(String(e));
    }
  report.cleanup.contexts = cleanupErrors.length === 0;
  try {
    await bounded(browser?.close(), 'browser close', 10000);
    report.cleanup.browser = true;
  } catch (e) {
    cleanupErrors.push(String(e));
  }
  try {
    if (server?.listening) await new Promise((yes, no) => server.close(e => (e ? no(e) : yes())));
    report.cleanup.server = true;
  } catch (e) {
    cleanupErrors.push(String(e));
  }
  report.errors.push(...cleanupErrors);
  try {
    for (const pin of rows) {
      const now = fingerprintFile(snapshot, pin.path);
      assert.equal(now.bytes, pin.bytes);
      assert.equal(now.sha256, pin.sha256);
    }
    for (const pin of artifacts) assert.deepEqual(fingerprintFile(output, pin.path), pin);
    report.snapshotIntegrity = true;
  } catch (e) {
    report.errors.push(String(e));
  }
  if (report.errors.length || !Object.values(report.cleanup).every(Boolean) || !report.snapshotIntegrity)
    report.status = 'FAIL';
  report.artifacts = artifacts;
  report.served = [...served].sort();
  report.endedAt = new Date().toISOString();
  fs.writeFileSync(path.join(output, 'result.json'), canonicalTextBytes(JSON.stringify(report, null, 2)), {
    flag: 'wx'
  });
  if (report.status !== 'PASS') process.exitCode = 1;
  console.log(
    JSON.stringify({
      output,
      status: report.status,
      backends: report.backends.map(r => ({ backend: r.backend, status: r.status, failure: r.failure })),
      cleanup: report.cleanup,
      snapshotIntegrity: report.snapshotIntegrity
    })
  );
}
