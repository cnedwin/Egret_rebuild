// SPDX-License-Identifier: Apache-2.0
// Finite example-local native collector; never builds or overwrites earlier evidence.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  canonicalTextBytes,
  fingerprintFile,
  logicalPath,
  ownerRelativePath,
  physicalPathKey,
  samePhysicalPath
} from '../../tools/lib/file-identity.mjs';
import { localPackage } from '../../tools/lib/local-package.mjs';
import { PLAYWRIGHT_RULE, checkNodeVersion, checkPlaywrightPackages } from '../../tools/lib/tool-versions.mjs';
import { schedule, expectedEvent, colors, fixedPixels, decimalLiterals } from './fixture.mjs';
import { authorSequenceExample } from './author.mjs';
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
checkNodeVersion();
assert.deepEqual(process.execArgv, []);
for (const [k, v] of Object.entries(process.env))
  if (/^(NODE_OPTIONS|NODE_PATH|NODE_TEST_CONTEXT|NODE_TEST_WORKER_ID)$/i.test(k))
    assert.ok(!v, 'Node injection refused.');
function directory(value) {
  physicalPathKey(value);
  const absolute = path.resolve(value),
    s = fs.lstatSync(absolute);
  assert.ok(s.isDirectory() && !s.isSymbolicLink() && samePhysicalPath(absolute, fs.realpathSync(absolute)));
  return absolute;
}
directory(root);
const pw = directory(args.get('--playwright')),
  core = directory(
    path.dirname(createRequire(pathToFileURL(path.join(pw, 'index.mjs'))).resolve('playwright-core/package.json'))
  );
const toolkit = [];
// The matrix names the oldest Playwright admitted; the report records the version that ran.
const playwrightVersion = checkPlaywrightPackages(
  ...[pw, core].map(owner => JSON.parse(fs.readFileSync(path.join(owner, 'package.json'))))
);
for (const [owner, name] of [
  [pw, 'playwright'],
  [core, 'playwright-core']
]) {
  toolkit.push({ name, owner, files: ['package.json', 'index.mjs'].map(f => fingerprintFile(owner, f)) });
}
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
const sha = b => crypto.createHash('sha256').update(b).digest('hex'),
  html = 'examples/sequence-controls/index.html',
  main = 'examples/sequence-controls/main.mjs';
const aliases = {
  '@egret/engine': '/packages/engine/dist/index.js',
  '@egret/engine/animation': '/packages/engine/dist/animation/index.js',
  '@egret/engine/resources': '/packages/engine/dist/resources.js',
  '@egret/engine/web/resources': '/packages/engine/dist/web/resources.js',
  '@egret/engine/webgpu': '/packages/engine/dist/web/webgpu.js',
  '@egret/engine/webgl2': '/packages/engine/dist/web/webgl2.js',
  '@egret/runtime': '/packages/runtime/dist/index.js',
  '@egret/runtime/text': '/packages/runtime/dist/text/index.js',
  '@egret/contracts': '/packages/contracts/dist/index.js',
  '@egret/contracts/resources': '/packages/contracts/dist/resources/index.js',
  '#egret-textured-frame-state': '/packages/engine/dist/internal/texturedFrameState.js',
  '#egret-manifest-resources': '/packages/engine/dist/assets/manifestResourceState.js',
  'robust-predicates': '/vendor/robust-predicates/index.js'
};
const vendor = localPackage(root, path.join(root, 'node_modules/robust-predicates'), 'robust-predicates', '3.0.3');
assert.ok(samePhysicalPath(fs.realpathSync(path.join(root, 'packages/engine/node_modules/robust-predicates')), vendor));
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
    body = fs.readFileSync(path.join(owner, local));
  assert.ok(pin.bytes <= 4194304 && total + pin.bytes <= 134217728);
  assert.equal(body.length, pin.bytes);
  assert.equal(sha(body), pin.sha256);
  const row = { ...pin, path: file, owner: vend ? 'robust-predicates' : 'repository', ownerPath: local, body };
  inputs.set(file, row);
  total += body.length;
  return row;
}
function literalImports(file, source) {
  try {
    return literalImportsLexical(file, source);
  } catch (e) {
    throw Error(file + ': ' + String(e.message), { cause: e });
  }
}
function literalImportsLexical(file, source) {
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
    if (
      char === '/' &&
      ['(', '=', ':', ',', 'return', '[', '!', '?', '|', '&'].includes(tokens.at(-1)?.value) &&
      !(tokens.at(-1)?.value === '!' && (tokens.at(-2)?.kind === 'word' || [']', ')'].includes(tokens.at(-2)?.value)))
    ) {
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
    if (
      t?.kind !== 'string' ||
      !t.value ||
      /[\\\s%?\0]/.test(t.value) ||
      (t.value.includes(':') && !/^node:[a-z_/]+$/.test(t.value))
    )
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

function sourceResolve(file, name) {
  if (name.startsWith('.') || aliases[name]) return resolve(file, name);
  if (name.startsWith('@egret/')) {
    const parts = name.slice(7).split('/'),
      pkg = parts.shift();
    assert.ok(['engine', 'runtime', 'contracts', 'project'].includes(pkg));
    const base = 'packages/' + pkg,
      p = JSON.parse(retain(base + '/package.json').body),
      key = parts.length ? './' + parts.join('/') : '.',
      value = p.exports[key]?.import;
    assert.ok(value, 'Unknown source export ' + name);
    return path.posix.normalize(base + '/' + value);
  }
  if (name.startsWith('#')) {
    const p = JSON.parse(retain('packages/engine/package.json').body),
      v = p.imports[name]?.import;
    assert.ok(v);
    return path.posix.normalize('packages/engine/' + v);
  }
  throw Error('Unmapped source import ' + name + ' in ' + file);
}
function resolve(file, name) {
  if (name.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(file), name));
  if (aliases[name]) return aliases[name].slice(1);
  throw Error('Unmapped import ' + name + ' in ' + file);
}
function browser(file) {
  logicalPath(file);
  if (routes.has(file)) return;
  assert.ok(routes.size < 512);
  assert.ok(
    /^examples\/sequence-controls\/(main|selection|fixture)\.mjs$/.test(file) ||
      file.startsWith('vendor/robust-predicates/') ||
      /^packages\/(engine|runtime|contracts)\/dist\/[\w/.-]+\.js$/.test(file)
  );
  const row = retain(file);
  routes.set(file, row);
  for (const name of literalImports(file, row.body.toString('utf8'))) browser(resolve(file, name));
  if (file.startsWith('packages/')) {
    retain(file.slice(0, -3) + '.d.ts');
    source(
      file
        .replace('/dist/web/', '/web/')
        .replace('/dist/rendering/', '/rendering/')
        .replace('/dist/', '/src/')
        .replace(/\.js$/, '.ts')
    );
  }
}
const sources = new Set();
function source(file) {
  if (sources.has(file)) return;
  sources.add(file);
  const row = retain(file);
  const declaration = file
    .replace('/src/', '/dist/')
    .replace('/web/', '/dist/web/')
    .replace('/rendering/', '/dist/rendering/')
    .replace(/\.ts$/, '.d.ts');
  if (fs.existsSync(path.join(root, declaration))) retain(declaration);
  for (const name of literalImports(file, row.body.toString('utf8'))) {
    if (['robust-predicates', 'jsonc-parser'].includes(name)) continue;
    let next = sourceResolve(file, name);
    if (next.includes('/dist/'))
      next = next.replace('/dist/web/', '/web/').replace('/dist/rendering/', '/rendering/').replace('/dist/', '/src/');
    if (next.endsWith('.js')) next = next.slice(0, -3) + '.ts';
    if (/^packages\/(engine|runtime|contracts|project)\//.test(next)) source(next);
  }
}
const tooling = new Set(),
  toolModules = new Set(),
  externalOwners = new Map([['robust-predicates', vendor]]);
const requireTool = createRequire(new URL('../../tools/build-content.mjs', import.meta.url));
function external(name, file) {
  const owner = externalOwners.get(name);
  assert.ok(owner);
  const key = 'tool-dependencies/' + name + '/' + file;
  if (inputs.has(key)) return;
  const p = fingerprintFile(owner, file),
    body = fs.readFileSync(path.join(owner, file));
  assert.ok(p.bytes <= 4194304 && total + p.bytes <= 134217728);
  inputs.set(key, { ...p, path: key, owner: name, ownerPath: file, body });
  total += p.bytes;
}
function commonJs(name, file) {
  const key = name + '/' + file;
  if (toolModules.has(key)) return;
  toolModules.add(key);
  external(name, file);
  const declaration = file.replace(/\.js$/, '.d.ts');
  if (fs.existsSync(path.join(externalOwners.get(name), declaration))) external(name, declaration);
  const text = inputs.get('tool-dependencies/' + key).body.toString('utf8');
  for (const match of text.matchAll(/require\(['"]([^'"]+)['"]\)/g)) {
    if (!match[1].startsWith('.')) continue;
    let next = path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1]));
    if (!path.posix.extname(next)) next += '.js';
    commonJs(name, next);
  }
}
for (const [name, version] of [
  ['pngjs', '7.0.0'],
  ['jsonc-parser', '3.3.1']
]) {
  const owner = directory(path.dirname(requireTool.resolve(name + '/package.json'))),
    p = JSON.parse(fs.readFileSync(path.join(owner, 'package.json')));
  assert.equal(p.name, name);
  assert.equal(p.version, version);
  externalOwners.set(name, owner);
  for (const f of [
    'package.json',
    ...(fs.existsSync(path.join(owner, 'LICENSE'))
      ? ['LICENSE']
      : fs.existsSync(path.join(owner, 'LICENSE.md'))
        ? ['LICENSE.md']
        : [])
  ])
    external(name, f);
  commonJs(name, path.posix.normalize(p.main));
}
function authorModule(file) {
  if (toolModules.has(file)) return;
  toolModules.add(file);
  const row = retain(file);
  for (const name of literalImports(file, row.body.toString('utf8'))) {
    if (name.startsWith('node:') || name === 'jsonc-parser') continue;
    const next = name.startsWith('.')
      ? path.posix.normalize(path.posix.join(path.posix.dirname(file), name))
      : sourceResolve(file, name);
    assert.ok(next.startsWith('packages/'));
    authorModule(next);
  }
  retain(file.slice(0, -3) + '.d.ts');
  source(file.replace('/dist/', '/src/').replace(/\.js$/, '.ts'));
}
authorModule('packages/project/dist/index.js');
authorModule('packages/project/dist/atlas/index.js');
authorModule('packages/project/dist/resources/index.js');
function authorTool(file) {
  if (tooling.has(file)) return;
  tooling.add(file);
  const row = retain(file);
  for (const name of literalImports(file, row.body.toString('utf8')))
    if (name.startsWith('.')) {
      const next = path.posix.normalize(path.posix.join(path.posix.dirname(file), name));
      assert.ok(next.startsWith('tools/'));
      authorTool(next);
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
browser(main);
authorTool('tools/build-content.mjs');
for (const file of [
  'author.mjs',
  'verify.mjs',
  'fixture.test.mjs',
  'README.md',
  'README.zh-CN.md',
  'PROVENANCE.md',
  'PROVENANCE.zh-CN.md',
  'sources/page.png',
  'sources/atlas.json',
  'sources/decimal-atlas.json',
  'sources/recipe.json',
  'sources/generate-png.mjs'
])
  retain('examples/sequence-controls/' + file);
for (const file of [
  'tools/build.mjs',
  'tools/lib/file-identity.mjs',
  'tools/lib/local-package.mjs',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.base.json',
  'vendor/robust-predicates/package.json',
  'vendor/robust-predicates/LICENSE'
])
  retain(file);
for (const pkg of ['engine', 'runtime', 'contracts', 'project']) {
  const base = 'packages/' + pkg;
  assert.ok(samePhysicalPath(fs.realpathSync(path.join(root, 'node_modules/@egret', pkg)), path.join(root, base)));
  retain(base + '/package.json');
  for (const f of fs.readdirSync(path.join(root, base)).filter(x => /^tsconfig.*\.json$/.test(x)))
    retain(base + '/' + f);
}
for (const [specifier, route] of Object.entries(aliases)) {
  if (!specifier.startsWith('@egret/')) continue;
  const parts = specifier.slice(7).split('/'),
    pkg = parts.shift(),
    entry = parts.length ? './' + parts.join('/') : '.';
  const manifest = JSON.parse(retain('packages/' + pkg + '/package.json').body);
  assert.equal(manifest.exports[entry].import, './' + route.slice(('/packages/' + pkg + '/').length));
}
fs.mkdirSync(output);
const snapshot = path.join(output, 'snapshot'),
  work = path.join(output, 'generation');
fs.mkdirSync(snapshot);
fs.mkdirSync(work);
const report = {
  format: 'egret.sequence-controls-browser/1',
  status: 'RUNNING',
  startedAt: new Date().toISOString(),
  sourceFreeze: { beforeBrowserLaunch: true, files: [], bytes: total },
  toolkit,
  environment: {
    node: process.version,
    nodeExecutable: process.execPath,
    os: os.type(),
    release: os.release(),
    platform: process.platform,
    playwright: playwrightVersion,
    channel: 'msedge',
    headless: true,
    extraFlags: [],
    viewport: { width: 900, height: 700 },
    deviceScaleFactor: 1,
    physicalDevice: false
  },
  backends: [],
  errors: [],
  cleanup: { contexts: false, browser: false, server: false },
  snapshotIntegrity: false,
  sourceIntegrity: false
};
const contexts = [],
  served = new Set(),
  artifacts = [],
  generatedPins = [];
let browserInstance, server;
function save(name, bytes) {
  assert.ok(artifacts.length < 96 && bytes.length < 8388608);
  fs.writeFileSync(path.join(output, name), bytes, { flag: 'wx' });
  const pin = fingerprintFile(output, name);
  assert.equal(pin.sha256, sha(bytes));
  artifacts.push(pin);
  return pin;
}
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
function assertState(raw, expected) {
  const s = raw.status;
  assert.deepEqual(
    [
      s.elapsedSeconds,
      s.positionSeconds,
      s.playIndex,
      s.lastSample.frameIndex,
      s.state,
      s.rate,
      s.totalPlays,
      s.committedEventCount
    ],
    expected
  );
  assert.equal(s.pendingCommands, 0);
  assert.equal(s.lastIssue, undefined);
  assert.equal(s.lastSample.positionSeconds, expected[1]);
  assert.equal(s.lastSample.atEnd, expected[4] === 'completed');
  assert.equal(s.lastSample.stopped, false);
  assert.deepEqual(
    [s.lastSample.region.x, s.lastSample.region.y, s.lastSample.region.width, s.lastSample.region.height],
    [expected[3], 0, 1, 1]
  );
  assert.equal(raw.bitmapDisposed, false);
}
function assertClosed(closed) {
  assert.equal(closed.state, 'closed');
  assert.equal(closed.clock.state, 'closed');
  assert.deepEqual(closed.errors, []);
  for (const raw of Object.values(closed.instances)) {
    assert.equal(raw.scope, 'closed');
    assert.equal(raw.bitmapDisposed, true);
    assert.equal(raw.status.isDisposed, true);
    assert.equal(raw.status.pendingCommands, 0);
  }
  assert.deepEqual(closed.cleanupProof, {
    acquired: 256,
    refusal: 'CLOCK_CALLBACK_LIMIT',
    probeSubscriptionsDisposed: true,
    leasesReleased: [true, true, true, true, true]
  });
  assert.deepEqual(closed.retirement, {
    dataScope: 'closed',
    displayScope: 'closed',
    sheet: true,
    textures: [true],
    sourceClosed: true,
    providerClosed: true
  });
  for (const s of [closed.source, closed.provider]) {
    assert.equal(s.saturated, false);
    assert.ok(Object.values(s.current).every(v => v === 0));
  }
}
try {
  const generated = await authorSequenceExample(work),
    config = generated.config;
  assert.equal(generated.status, 'adopted');
  const g = generated.runRoot;
  const manifest = JSON.parse(fs.readFileSync(path.join(g, config.manifestPath)));
  assert.deepEqual(manifest.entries.map(e => e.id).sort(), [
    'e_atlas',
    'e_decimal_atlas',
    'e_decimal_sequence',
    'e_page',
    'e_sequence'
  ]);
  const generatedFiles = new Set([
    'browser-config.json',
    'candidate.json',
    'receipt.json',
    'project.json',
    'recipe.json',
    'sources/page.png',
    'sources/atlas.json',
    'sources/decimal-atlas.json',
    config.manifestPath,
    ...manifest.entries.map(e => e.artifact.path)
  ]);
  for (const file of generatedFiles) {
    const pin = fingerprintFile(g, file),
      body = fs.readFileSync(path.join(g, file));
    generatedPins.push({ owner: g, ...pin });
    const dest = path.join(snapshot, 'content', file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, body, { flag: 'wx' });
    routes.set('content/' + file, { ...pin, path: 'content/' + file, body });
  }
  for (const e of manifest.entries) {
    const pin = fingerprintFile(g, e.artifact.path);
    assert.equal(pin.bytes, e.artifact.byteLength);
    assert.equal(pin.sha256, e.artifact.sha256);
  }
  const rows = [...inputs.values()].map(({ body, ...pin }) => pin);
  report.sourceFreeze.files = rows;
  report.sourceFreeze.bytes = total;
  report.generation = { config, files: generatedPins.map(({ owner, ...p }) => p) };
  for (const row of inputs.values()) {
    const dest = path.join(snapshot, row.path);
    assert.equal(ownerRelativePath(snapshot, dest), row.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, row.body, { flag: 'wx' });
  }
  fs.writeFileSync(
    path.join(output, 'source-freeze.json'),
    canonicalTextBytes(
      JSON.stringify(
        {
          sourceFreeze: report.sourceFreeze,
          toolkit,
          generation: report.generation,
          literalOracle: schedule,
          decimalLiterals
        },
        null,
        2
      )
    ),
    { flag: 'wx' }
  );
  server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1'),
        file = decodeURIComponent(url.pathname).slice(1);
      if (
        !['GET', 'HEAD'].includes(req.method) ||
        !routes.has(file) ||
        (url.search &&
          (file !== html ||
            ![
              '?backend=webgpu&config=/content/browser-config.json',
              '?backend=webgl2&config=/content/browser-config.json'
            ].includes(url.search)))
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
          : file.endsWith('.json')
            ? 'application/json; charset=utf-8'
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
  const { chromium } = await import(pathToFileURL(path.join(pw, 'index.mjs')).href);
  browserInstance = await chromium.launch({ channel: 'msedge', headless: true });
  report.environment.browser = browserInstance.version();
  for (const backend of ['webgpu', 'webgl2']) {
    const row = { backend, status: 'RUNNING', checks: [], cleanup: false };
    report.backends.push(row);
    const context = await browserInstance.newContext({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const evaluate = (fn, arg, milliseconds = 30000) =>
        bounded(page.evaluate(fn, arg), 'page evaluation', milliseconds),
      pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    try {
      await page.goto(
        'http://127.0.0.1:' +
          server.address().port +
          '/' +
          html +
          '?backend=' +
          backend +
          '&config=/content/browser-config.json'
      );
      await evaluate(async () => await (await import('./main.mjs')).ready);
      row.environment = await evaluate(() => ({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        dpr: devicePixelRatio
      }));
      const inspect = () => evaluate(async () => (await import('./main.mjs')).inspect());
      async function capture(name, points) {
        const raw = await evaluate(async () => (await import('./main.mjs')).readback());
        assert.equal(raw.width, 240);
        assert.equal(raw.height, 100);
        const pixels = Buffer.from(raw.base64, 'base64');
        assert.equal(pixels.length, 96000);
        const pin = save(backend + '-' + name + '.rgba', pixels);
        for (const [x, y, rgba] of points)
          assert.deepEqual(
            [...pixels.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 4)],
            rgba,
            name + ' pixel ' + x + ',' + y
          );
        await page.locator('#scene').screenshot({ path: path.join(output, backend + '-' + name + '.png') });
        artifacts.push(fingerprintFile(output, backend + '-' + name + '.png'));
        return { pixels, pin };
      }
      const expectedEvents = [];
      let initial;
      for (const c of schedule) {
        if (c.action) await evaluate(async kind => await (await import('./main.mjs')).action(kind), c.action);
        else if (c.clock > 0)
          await evaluate(async ({ clock, name }) => await (await import('./main.mjs')).advance(clock, name), c);
        const shot = await capture(c.name, [
          ...fixedPixels,
          [28, 40, colors[c.A[3]]],
          [124, 40, colors[c.B[3]]],
          [71, 50, colors[c.A[3]]],
          [72, 50, [23, 32, 51, 255]],
          [167, 50, colors[c.B[3]]],
          [168, 50, [23, 32, 51, 255]]
        ]);
        if (c.name === 'initial') initial = shot.pixels;
        const s = await inspect();
        expectedEvents.push(...c.events.map(expectedEvent));
        assertState(s.instances.A, c.A);
        assertState(s.instances.B, c.B);
        assert.deepEqual(s.events, expectedEvents);
        assert.deepEqual(s.diagnostics, []);
        assert.deepEqual(s.errors, []);
        assert.equal(s.clock.elapsedSeconds, c.clock);
        row.checks.push({ name: c.name, raw: shot.pin, snapshot: s });
      }
      const before = await inspect();
      await evaluate(async () => await (await import('./main.mjs')).action('replay'));
      const replay = await capture('retained-replay', [...fixedPixels, [28, 40, colors[0]], [124, 40, colors[0]]]);
      assert.deepEqual(replay.pixels, initial);
      const afterReplay = await inspect();
      for (const key of ['clock', 'events', 'instances'])
        assert.deepEqual(afterReplay[key], before[key], 'capture/replay changes no ' + key);
      row.checks.push({ name: 'retained-replay', raw: replay.pin, snapshot: afterReplay });
      const isolated = await evaluate(async () => await (await import('./main.mjs')).isolation());
      assert.equal(isolated.first.instances.C.status.elapsedSeconds, 0.5);
      assert.equal(isolated.first.instances.D.status.elapsedSeconds, 0.5);
      assert.equal(isolated.second.instances.C.status.state, 'faulted');
      assert.equal(isolated.second.instances.C.status.lastIssue.code, 'ANIMATION_BINDING_INVALID');
      assert.equal(isolated.third.instances.D.status.elapsedSeconds, 1);
      assert.equal(isolated.third.instances.D.status.lastSample.frameIndex, 0);
      assert.deepEqual(
        isolated.third.diagnostics.map(d => d.code),
        ['ANIMATION_CALLBACK_FAILED', 'ANIMATION_BINDING_INVALID']
      );
      assert.deepEqual(
        isolated.third.events.filter(e => e.owner === 'C').map(e => [e.id, e.playIndex]),
        [
          ['zero', 0],
          ['half', 0],
          ['halfAgain', 0]
        ]
      );
      assert.deepEqual(
        isolated.third.events.filter(e => e.owner === 'D').map(e => [e.id, e.playIndex]),
        [
          ['zero', 0],
          ['half', 0],
          ['halfAgain', 0],
          ['end', 0],
          ['zero', 1]
        ]
      );
      const isoShot = await capture('isolation', [
        ...fixedPixels.filter(([x]) => ![36, 132].includes(x)),
        [28, 40, [23, 32, 51, 255]],
        [124, 40, colors[0]]
      ]);
      row.checks.push({ name: 'fault-and-listener-isolation', raw: isoShot.pin, records: isolated });
      const decimals = await evaluate(async () => await (await import('./main.mjs')).decimalControls());
      for (let i = 0; i < decimalLiterals.length; i++) {
        const [time, play, position, frame] = decimalLiterals[i],
          r = decimals.rows[i];
        assert.equal(r.time, time);
        const s = r.snapshot.instances.E.status;
        assert.deepEqual(
          [s.elapsedSeconds, s.playIndex, s.positionSeconds, s.lastSample.frameIndex],
          [time, play, position, frame]
        );
        const bytes = Buffer.from(r.raw.base64, 'base64');
        assert.equal(bytes.length, 96000);
        for (const [x, y, rgba] of [
          [28, 40, colors[frame]],
          [72, 40, [23, 32, 51, 255]]
        ])
          assert.deepEqual([...bytes.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 4)], rgba);
        r.rawArtifact = save(backend + '-decimal-literal-' + i + '.rgba', bytes);
        delete r.raw;
      }
      assert.deepEqual(
        [
          decimals.clock.instances.E.status.elapsedSeconds,
          decimals.clock.instances.E.status.playIndex,
          decimals.clock.instances.E.status.positionSeconds,
          decimals.clock.instances.E.status.lastSample.frameIndex
        ],
        [1, 5, 0, 0]
      );
      assert.deepEqual(
        decimals.clock.events
          .filter(e => e.owner === 'E')
          .slice(-4)
          .map(e => [e.id, e.playIndex, e.timelineSeconds]),
        [
          ['end', 3, 0.8],
          ['zero', 4, 0.8],
          ['end', 4, 1],
          ['zero', 5, 1]
        ]
      );
      const clockPixels = Buffer.from(decimals.clockRaw.base64, 'base64');
      assert.deepEqual([...clockPixels.subarray((40 * 240 + 28) * 4, (40 * 240 + 28) * 4 + 4)], colors[0]);
      decimals.clockArtifact = save(backend + '-decimal-clock-boundary.rgba', clockPixels);
      delete decimals.clockRaw;
      assert.deepEqual(
        decimals.replay.events
          .filter(e => e.owner === 'E')
          .slice(-4)
          .map(e => [e.id, e.playIndex, e.timelineSeconds]),
        [
          ['end', 3, 0.8],
          ['zero', 4, 0.8],
          ['end', 4, 1],
          ['zero', 5, 1]
        ]
      );
      const decimalShot = await capture('decimal-replay', [
        [28, 40, colors[0]],
        [72, 40, [23, 32, 51, 255]]
      ]);
      row.checks.push({ name: 'decimal-boundary-literals', raw: decimalShot.pin, records: decimals });
      const closed = await evaluate(async () => await (await import('./main.mjs')).close());
      assertClosed(closed);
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
  for (const c of contexts)
    try {
      await bounded(c.close(), 'context close', 10000);
    } catch (e) {
      cleanupErrors.push(String(e));
    }
  report.cleanup.contexts = cleanupErrors.length === 0;
  try {
    await bounded(browserInstance?.close(), 'browser close', 10000);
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
    for (const pin of report.sourceFreeze.files) {
      const now = fingerprintFile(snapshot, pin.path);
      assert.equal(now.bytes, pin.bytes);
      assert.equal(now.sha256, pin.sha256);
      const owner = pin.owner === 'repository' ? root : externalOwners.get(pin.owner);
      assert.ok(owner);
      assert.deepEqual(fingerprintFile(owner, pin.ownerPath), {
        path: pin.ownerPath,
        bytes: pin.bytes,
        sha256: pin.sha256
      });
    }
    for (const pin of generatedPins) {
      const now = fingerprintFile(snapshot, 'content/' + pin.path);
      assert.equal(now.bytes, pin.bytes);
      assert.equal(now.sha256, pin.sha256);
    }
    for (const pin of artifacts) assert.deepEqual(fingerprintFile(output, pin.path), pin);
    for (const tool of toolkit)
      for (const pin of tool.files) assert.deepEqual(fingerprintFile(tool.owner, pin.path), pin);
    report.snapshotIntegrity = report.sourceFreeze.files.length > 0;
    report.sourceIntegrity = true;
  } catch (e) {
    report.errors.push(String(e));
  }
  if (
    report.errors.length ||
    !Object.values(report.cleanup).every(Boolean) ||
    !report.snapshotIntegrity ||
    !report.sourceIntegrity
  )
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
      snapshotIntegrity: report.snapshotIntegrity,
      sourceIntegrity: report.sourceIntegrity
    })
  );
}
