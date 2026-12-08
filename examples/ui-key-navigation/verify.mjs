// SPDX-License-Identifier: Apache-2.0
// Bounded original navigation fixture; freezes served bytes before default Edge starts.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { fingerprintFile, ownerRelativePath, logicalPath, samePhysicalPath } from '../../tools/lib/file-identity.mjs';
import { localPackage } from '../../tools/lib/local-package.mjs';
import { readPlaywright } from '../../tools/lib/tool-versions.mjs';
const root = path.resolve(import.meta.dirname, '../..'),
  [pw, output, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0);
assert.ok(path.isAbsolute(pw) && path.isAbsolute(output));
// The matrix names the oldest Playwright admitted; the report records the version that ran.
const playwrightVersion = readPlaywright(pw).version;
let inside = true;
try {
  ownerRelativePath(root, output);
} catch (error) {
  if (!(error instanceof RangeError)) throw error;
  inside = false;
}
assert.equal(inside, false);
assert.equal(fs.existsSync(output), false);
const vendor = localPackage(root, path.join(root, 'node_modules/robust-predicates'), 'robust-predicates', '3.0.3');
assert.ok(samePhysicalPath(fs.realpathSync(path.join(root, 'packages/engine/node_modules/robust-predicates')), vendor));
const aliases = {
    '@egret/engine': '/packages/engine/dist/index.js',
    '@egret/engine/ui': '/packages/engine/dist/ui/index.js',
    '@egret/engine/web/keyboard': '/packages/engine/dist/web/keyboard.js',
    '@egret/engine/webgpu': '/packages/engine/dist/web/webgpu.js',
    '@egret/engine/webgl2': '/packages/engine/dist/web/webgl2.js',
    '@egret/runtime': '/packages/runtime/dist/index.js',
    '@egret/runtime/ui': '/packages/runtime/dist/ui/index.js',
    '@egret/runtime/input': '/packages/runtime/dist/input/index.js',
    '@egret/contracts': '/packages/contracts/dist/index.js',
    '@egret/contracts/resources': '/packages/contracts/dist/resources/index.js',
    '#egret-textured-frame-state': '/packages/engine/dist/internal/texturedFrameState.js',
    '#egret-keyboard-input': '/packages/engine/dist/input/keyboardInput.js',
    'robust-predicates': '/vendor/robust-predicates/index.js'
  },
  main = 'examples/ui-key-navigation/main.mjs',
  html = 'examples/ui-key-navigation/index.html',
  inputs = new Map(),
  routes = new Set();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function retain(file) {
  logicalPath(file);
  if (inputs.has(file)) return inputs.get(file);
  assert.ok(inputs.size < 2048);
  const external = file.startsWith('vendor/robust-predicates/'),
    owner = external ? vendor : root,
    local = external ? file.slice(25) : file,
    pin = fingerprintFile(owner, local),
    bytes = fs.readFileSync(path.join(owner, local));
  assert.equal(sha(bytes), pin.sha256);
  const row = { ...pin, path: file, bytesBody: bytes };
  inputs.set(file, row);
  return row;
}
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
  if (routes.has(file)) return;
  logicalPath(file);
  assert.ok(routes.size < 512);
  assert.ok(
    file === main ||
      file.startsWith('vendor/robust-predicates/') ||
      /^packages\/(engine|runtime|contracts)\/dist\/[\w/.-]+\.js$/.test(file)
  );
  const row = retain(file);
  routes.add(file);
  for (const name of literalImports(file, row.bytesBody.toString('utf8'))) {
    const next = name.startsWith('.')
      ? path.posix.normalize(path.posix.join(path.posix.dirname(file), name))
      : aliases[name]?.slice(1);
    assert.ok(next, 'Unmapped import ' + name);
    visit(next);
  }
}
assert.deepEqual(
  JSON.parse(
    retain(html)
      .bytesBody.toString()
      .match(/<script type="importmap">([^<]+)<\/script>/)[1]
  ),
  { imports: aliases }
);
routes.add(html);
visit(main);
for (const file of [...routes])
  if (file.startsWith('packages/')) {
    retain(file.slice(0, -3) + '.d.ts');
    const [_, pkg, , ...tail] = file.split('/'),
      relative = tail.join('/').replace(/\.js$/, '.ts');
    const candidates = ['packages/' + pkg + '/src/' + relative, 'packages/' + pkg + '/' + relative];
    const source = candidates.find(candidate => fs.existsSync(path.join(root, candidate)));
    assert.ok(source, 'Source identity ' + file);
    retain(source);
  }
for (const file of [
  'examples/ui-key-navigation/verify.mjs',
  'examples/ui-key-navigation/README.md',
  'examples/ui-key-navigation/README.zh-CN.md',
  'tools/lib/file-identity.mjs',
  'tools/lib/local-package.mjs',
  'packages/engine/src/ui/types.ts',
  'packages/engine/package.json',
  'packages/runtime/package.json',
  'packages/contracts/package.json',
  'package.json',
  'pnpm-lock.yaml',
  'vendor/robust-predicates/package.json'
])
  retain(file);
for (const [name, route] of Object.entries(aliases))
  if (name.startsWith('@egret/')) {
    const [pkg, ...parts] = name.slice(7).split('/'),
      manifest = JSON.parse(retain('packages/' + pkg + '/package.json').bytesBody);
    assert.equal(
      manifest.exports[parts.length ? './' + parts.join('/') : '.'].import,
      './' + route.slice(('/packages/' + pkg + '/').length)
    );
  }
fs.mkdirSync(output);
const snapshot = path.join(output, 'snapshot');
fs.mkdirSync(snapshot);
for (const row of inputs.values()) {
  const destination = path.join(snapshot, row.path);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, row.bytesBody, { flag: 'wx' });
}
const report = {
  schema: 'egret.ui-key-navigation-browser/1',
  status: 'RUNNING',
  environment: {
    node: process.version,
    platform: process.platform,
    playwright: playwrightVersion,
    channel: 'msedge',
    headless: true,
    extraFlags: [],
    physicalDevice: false
  },
  sourceFreeze: { beforeBrowserLaunch: true, files: [...inputs.values()].map(({ bytesBody, ...pin }) => pin) },
  toolEnvironment: [fingerprintFile(pw, 'package.json'), fingerprintFile(pw, 'index.mjs')],
  backends: [],
  cleanup: { browser: false, server: false },
  artifacts: []
};
fs.writeFileSync(path.join(output, 'source-freeze.json'), JSON.stringify(report, null, 2) + '\n');
let browser, server, context;
const { chromium } = await import(pathToFileURL(path.join(pw, 'index.mjs')));
try {
  server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1'),
        file = decodeURIComponent(url.pathname).slice(1);
      if (!routes.has(file) || req.method !== 'GET') {
        res.writeHead(404);
        res.end();
        return;
      }
      const bytes = fs.readFileSync(path.join(snapshot, file));
      assert.equal(sha(bytes), inputs.get(file).sha256);
      res.writeHead(200, {
        'Content-Type': file.endsWith('.html') ? 'text/html' : 'text/javascript',
        'Cache-Control': 'no-store'
      });
      res.end(bytes);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  report.environment.browser = browser.version();
  for (const backend of ['webgpu', 'webgl2']) {
    const row = { backend, checks: [] };
    report.backends.push(row);
    context = await browser.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.setDefaultTimeout(30000);
    const call = (method, ...args) =>
      page.evaluate(async ({ method, args }) => (await import('./main.mjs'))[method](...args), { method, args });
    await page.goto('http://127.0.0.1:' + server.address().port + '/' + html + '?backend=' + backend);
    await page.evaluate(async () => await (await import('./main.mjs')).ready);
    await page.locator('#scene').focus();
    let state = await call('navigate', 'k40000', 'center');
    let target = state.ui.rows.find(r => r.key === 'k40000');
    assert.equal(target.box.y, 20);
    assert.equal(target.box.height, 80);
    assert.equal(target.visible, true);
    assert.equal(state.focus.key, 'k40000');
    assert.equal(state.focus.focusVisible, true);
    assert.ok(state.ui.counters.activeBindings <= 16);
    assert.equal(state.ui.counters.recordCount, 50000);
    row.checks.push('50000-key-measured-center-and-explicit-focus');
    const pixels = Buffer.from(await call('readback'));
    assert.equal(pixels.length, 320 * 200 * 4);
    for (const [x, y, color] of [
      [25, 41, [255, 255, 255, 255]],
      [25, 50, [204, 68, 34, 255]],
      [25, 25, [34, 102, 170, 255]],
      [5, 5, [23, 32, 51, 255]]
    ])
      assert.deepEqual([...pixels.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 4)], color);
    fs.writeFileSync(path.join(output, backend + '.rgba'), pixels);
    await page.locator('#scene').screenshot({ path: path.join(output, backend + '.png') });
    report.artifacts.push(fingerprintFile(output, backend + '.rgba'), fingerprintFile(output, backend + '.png'));
    row.checks.push('literal-pixels-and-focus-outline');
    await page.keyboard.down('Space');
    state = await call('inspect');
    assert.deepEqual(state.keyboard.pressedKeys, ['Space']);
    const prior = state.ui.committedRevision;
    state = await call('navigate', 'k300', 'start');
    assert.ok(
      state.events.some(
        e => e.key === 'k40000' && e.kind === 'cancel' && e.reason === 'removed' && e.revision === prior && e.attached
      )
    );
    assert.deepEqual(state.keyboard.pressedKeys, []);
    assert.equal(state.focus.key, 'k300');
    await page.keyboard.up('Space');
    state = await call('inspect');
    assert.equal(state.events.filter(e => e.key === 'k300' && e.kind === 'keyUp').length, 0);
    row.checks.push('native-held-key-cancellation-before-reveal-commit');
    await page.keyboard.press('Enter');
    state = await call('inspect');
    assert.ok(state.events.some(e => e.key === 'k300' && e.kind === 'keyDown'));
    assert.ok(state.events.some(e => e.key === 'k300' && e.kind === 'keyUp'));
    row.checks.push('native-key-delivery-to-new-visible-target');
    row.closed = await call('close');
    assert.equal(row.closed.keyboard.targetCount, 0);
    assert.deepEqual(row.closed.keyboard.pressedKeys, []);
    assert.deepEqual(row.closed.errors, []);
    assert.deepEqual(errors, []);
    row.checks.push('owned-registration-and-held-state-cleanup');
    row.status = 'PASS';
    await context.close();
    context = undefined;
  }
  for (const pin of inputs.values()) assert.equal(sha(fs.readFileSync(path.join(snapshot, pin.path))), pin.sha256);
  report.snapshotIntegrity = true;
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.failure = { message: error.message, stack: error.stack };
  process.exitCode = 1;
} finally {
  await context?.close();
  await browser?.close();
  report.cleanup.browser = true;
  if (server) await new Promise(resolve => server.close(resolve));
  report.cleanup.server = true;
  fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ status: report.status, backends: report.backends, failure: report.failure }));
