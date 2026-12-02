// SPDX-License-Identifier: Apache-2.0
// Exercise actual diagnostics and HTTP access boundaries without engine changes.
import { test } from 'node:test';
import vm from 'node:vm';
import { fingerprintFile } from '../../tools/lib/file-identity.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { localPackage } from '../../tools/lib/local-package.mjs';
import { inspectEnvironment, isCompatibleToolchainVersion, isStrictCiEnvironment } from '../../tools/doctor.mjs';
import { createExampleServer } from '../../tools/serve-example.mjs';

test('doctor accepts compatible Node and pnpm minor/patch locally without pwsh and enforces exact pins in CI', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret doctor flexible '));
  try {
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({
        engines: { node: '26.7.0' },
        packageManager: 'pnpm@11.25.0',
        devDependencies: { typescript: '7.0.2' }
      })
    );
    fs.writeFileSync(path.join(root, '.node-version'), '26.7.0\n');
    fs.writeFileSync(path.join(root, '.nvmrc'), '26.7.0\n');

    // Local development mode: compatible 26.x and 11.x minor/patch versions pass without powershell check.
    for (const [nodeVer, pnpmVer] of [
      ['26.0.0', '11.0.0'],
      ['26.4.2', '11.18.1'],
      ['26.7.0', '11.25.0'],
      ['26.11.3', '11.29.0']
    ]) {
      const localResult = inspectEnvironment(root, {
        preinstall: true,
        env: {},
        runtimeNodeVersion: nodeVer,
        runtimePnpmVersion: pnpmVer
      });
      assert.equal(localResult.ok, true, JSON.stringify(localResult.checks));
      assert.equal(localResult.mode, 'local-compatible');
      assert.equal(
        localResult.checks.some(c => c.name === 'powershell'),
        false
      );
    }

    // Local development mode still rejects wrong major versions.
    assert.equal(
      inspectEnvironment(root, {
        preinstall: true,
        env: {},
        runtimeNodeVersion: '24.12.0',
        runtimePnpmVersion: '11.25.0'
      }).ok,
      false
    );
    assert.equal(
      inspectEnvironment(root, {
        preinstall: true,
        env: {},
        runtimeNodeVersion: '26.7.0',
        runtimePnpmVersion: '10.9.0'
      }).ok,
      false
    );

    // CI / strict mode requires exact 26.7.0 and 11.25.0 pins.
    for (const ciEnv of [{ CI: 'true' }, { GITHUB_ACTIONS: 'true' }]) {
      assert.equal(isStrictCiEnvironment(ciEnv), true);
      assert.equal(
        inspectEnvironment(root, {
          preinstall: true,
          env: ciEnv,
          runtimeNodeVersion: '26.8.0',
          runtimePnpmVersion: '11.25.0'
        }).ok,
        false
      );
      assert.equal(
        inspectEnvironment(root, {
          preinstall: true,
          env: ciEnv,
          runtimeNodeVersion: '26.7.0',
          runtimePnpmVersion: '11.26.0'
        }).ok,
        false
      );
      const exactCi = inspectEnvironment(root, {
        preinstall: true,
        env: ciEnv,
        runtimeNodeVersion: '26.7.0',
        runtimePnpmVersion: '11.25.0'
      });
      assert.equal(exactCi.ok, true);
      assert.equal(exactCi.mode, 'ci-strict');
    }
    assert.equal(isCompatibleToolchainVersion('26.7.0-rc.1', '26.7.0', false), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('doctor rejects contradictory pins and leaves fixture bytes unchanged', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret M0 中文 '));
  try {
    const content = JSON.stringify({
      engines: { node: process.versions.node },
      packageManager: 'pnpm@11.25.0',
      devDependencies: { typescript: '7.0.2' }
    });
    fs.writeFileSync(path.join(root, 'package.json'), content);
    fs.writeFileSync(path.join(root, '.node-version'), '0.0.0\n');
    fs.writeFileSync(path.join(root, '.nvmrc'), process.versions.node + '\n');
    const result = inspectEnvironment(root, { preinstall: true });
    assert.equal(result.ok, false);
    assert.ok(result.checks.some(c => c.name === '.node-version' && !c.ok));
    assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), content);
    assert.equal(result.node.parent, result.node.child);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('example server exposes only allowlisted files and handles missing/bad requests', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret server 中文 '));
  fs.mkdirSync(path.join(root, 'examples/resource-scene'), { recursive: true });
  fs.writeFileSync(path.join(root, 'examples/resource-scene/index.html'), '<h1>example</h1>');
  fs.mkdirSync(path.join(root, 'examples/ui-data-panel'), { recursive: true });
  for (const name of ['index.html', 'main.mjs', 'fixture.mjs', 'verify.mjs'])
    fs.writeFileSync(path.join(root, 'examples/ui-data-panel', name), name);
  fs.writeFileSync(path.join(root, '.env'), 'SECRET');
  const server = createExampleServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  try {
    const landing = await fetch(url + '/?scene=pointers', { redirect: 'manual' });
    assert.equal(landing.status, 302);
    assert.equal(landing.headers.get('location'), '/examples/mobile/index.html?scene=pointers');
    assert.equal(await (await fetch(url + '/examples/resource-scene/index.html')).text(), '<h1>example</h1>');
    for (const name of ['index.html', 'main.mjs', 'fixture.mjs'])
      assert.equal(await (await fetch(url + '/examples/ui-data-panel/' + name)).text(), name);
    assert.equal((await fetch(url + '/examples/ui-data-panel/verify.mjs')).status, 404);
    assert.equal((await fetch(url + '/vendor/robust-predicates/package.json')).status, 404);
    assert.equal((await fetch(url + '/.env')).status, 404);
    assert.equal((await fetch(url + '/package.json')).status, 404);
    assert.equal((await fetch(url + '/examples/resource-scene/missing.mjs')).status, 404);
    assert.equal((await fetch(url + '/%zz')).status, 400);
    assert.equal((await fetch(url + '/', { method: 'POST' })).status, 405);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('doctor rejects an incorrect package manager declaration', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret doctor '));
  try {
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ engines: { node: process.versions.node }, packageManager: 'pnpm@0.0.0' })
    );
    for (const file of ['.node-version', '.nvmrc']) fs.writeFileSync(path.join(root, file), process.versions.node);
    assert.ok(inspectEnvironment(root, { preinstall: true }).checks.some(c => c.name === 'pnpm' && !c.ok));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('example server refuses internal asset aliases and foreign dependency owners', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret alias '));
  const foreign = fs.mkdtempSync(path.join(os.tmpdir(), 'egret foreign '));
  fs.mkdirSync(path.join(root, 'private'), { recursive: true });
  fs.writeFileSync(path.join(root, 'private/secret.png'), 'PRIVATE');
  fs.mkdirSync(path.join(root, 'examples/resource-scene'), { recursive: true });
  fs.symlinkSync(
    path.join(root, 'private'),
    path.join(root, 'examples/resource-scene/assets'),
    process.platform === 'win32' ? 'junction' : 'dir'
  );
  fs.mkdirSync(path.join(root, 'packages/engine/node_modules'), { recursive: true });
  fs.symlinkSync(
    foreign,
    path.join(root, 'packages/engine/node_modules/robust-predicates'),
    process.platform === 'win32' ? 'junction' : 'dir'
  );
  fs.writeFileSync(path.join(foreign, 'index.js'), 'PRIVATE');
  const server = createExampleServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  try {
    assert.equal((await fetch(url + '/examples/resource-scene/assets/secret.png')).status, 404);
    assert.equal((await fetch(url + '/packages/engine/node_modules/robust-predicates/index.js')).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(foreign, { recursive: true, force: true });
  }
});

test('package ownership rejects same-version foreign targets and accepts contained physical installs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret owner '));
  const foreign = fs.mkdtempSync(path.join(os.tmpdir(), 'egret external '));
  const meta = JSON.stringify({ name: 'robust-predicates', version: '3.0.3' });
  try {
    fs.writeFileSync(path.join(foreign, 'package.json'), meta);
    fs.mkdirSync(path.join(root, 'node_modules/.pnpm/local'), { recursive: true });
    const alias = path.join(root, 'node_modules/robust-predicates');
    fs.symlinkSync(foreign, alias, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => localPackage(root, alias, 'robust-predicates', '3.0.3'));
    fs.unlinkSync(alias);
    const owner = path.join(root, 'node_modules/.pnpm/local');
    fs.writeFileSync(path.join(owner, 'package.json'), meta);
    fs.symlinkSync(owner, alias, process.platform === 'win32' ? 'junction' : 'dir');
    assert.equal(localPackage(root, alias, 'robust-predicates', '3.0.3'), fs.realpathSync(owner));
    assert.throws(() => localPackage(root, alias, 'robust-predicates', '0.0.0'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(foreign, { recursive: true, force: true });
  }
});

// Execute the actual standalone diagnostic renderer, without invoking the full
// compiler gate. Only the known checkout prefix may become a portable token.
const typeGateSource = fs.readFileSync(new URL('../../tools/check-types.mjs', import.meta.url), 'utf8');
const diagnosticStart = 'const nsTools = {portableMessage: ';
const diagnosticOffset = typeGateSource.indexOf(diagnosticStart);
assert.ok(diagnosticOffset >= 0);
const diagnosticEnd = typeGateSource.indexOf(', sourceCases:', diagnosticOffset);
assert.ok(diagnosticEnd > diagnosticOffset);
const portableDiagnostic = vm.runInNewContext(
  '(' + typeGateSource.slice(diagnosticOffset + diagnosticStart.length, diagnosticEnd) + ')'
);

test('type diagnostics recognize the compiler-escaped Unicode checkout owner', () => {
  const root = 'C:/work/冷缓存 fresh contributor';
  const escaped =
    'C:/work/' +
    String.fromCharCode(92) +
    'u51B7' +
    String.fromCharCode(92) +
    'u7F13' +
    String.fromCharCode(92) +
    'u5B58 fresh contributor';
  const suffix = '/packages/engine/dist/index';
  assert.equal(
    portableDiagnostic('typeof import("' + escaped + suffix + '")', root, 'win32'),
    'typeof import("<SDK_ROOT>' + suffix + '")'
  );
  assert.equal(
    portableDiagnostic('typeof import("' + root + suffix + '")', root, 'win32'),
    'typeof import("<SDK_ROOT>' + suffix + '")'
  );
  assert.equal(
    portableDiagnostic(
      'typeof import("' + ('/home/' + String.fromCharCode(92) + 'u51B7 cache') + suffix + '")',
      '/home/冷 cache',
      'linux'
    ),
    'typeof import("<SDK_ROOT>' + suffix + '")'
  );
});
test('type diagnostic owner recognition rejects sibling and foreign absolute roots', () => {
  for (const foreign of ['C:/work/sdk-other/packages/x', 'D:/work/sdk/packages/x']) {
    assert.throws(
      () => portableDiagnostic('typeof import("' + foreign + '")', 'C:/work/sdk', 'win32'),
      /unclassified absolute path/
    );
  }
  assert.throws(
    () => portableDiagnostic('typeof import("/home/other/pkg")', '/home/sdk', 'linux'),
    /unclassified absolute path/
  );
});
test('type diagnostic portability preserves message and relative path bytes', () => {
  const suffix = '/packages/CaseSensitive/' + String.fromCharCode(92) + 'u4E2D';
  const message = 'ERROR typeof import("c:/WORK/sdk' + suffix + '") details';
  assert.equal(
    portableDiagnostic(message, 'C:/work/sdk', 'win32'),
    'ERROR typeof import("<SDK_ROOT>' + suffix + '") details'
  );
  assert.equal(portableDiagnostic('plain diagnostic', 'C:/work/sdk', 'win32'), 'plain diagnostic');
  assert.throws(
    () => portableDiagnostic('typeof import("/HOME/sdk/pkg")', '/home/sdk', 'linux'),
    /unclassified absolute path/
  );
});

// Both routes invoke the actual projection function with explicit selection context.
for (const selectedM13 of [false, true])
  test(
    'ticket diagnostic projection authenticates the selected file and exact escaped namespace' +
      (selectedM13 ? ' with explicit M1.3 inputs' : ''),
    () => {
      const fixture = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'egret 中文 namespace ')));
      const selected = 'packages/engine/dist/index.d.ts';
      try {
        fs.mkdirSync(path.join(fixture, path.dirname(selected)), { recursive: true });
        fs.writeFileSync(path.join(fixture, selected), 'export {};\n');
        const pin = fingerprintFile(fixture, selected);
        const source = fs.readFileSync(
          new URL('../../tools/evidence/bitmap-binding-ticket-types.mjs', import.meta.url),
          'utf8'
        );
        const begin = source.indexOf('function projectNamespace(output){');
        const end = source.indexOf('\nif(inventory.schemaVersion', begin);
        assert.ok(begin >= 0 && end > begin);
        const project = vm.runInNewContext('(' + source.slice(begin, end) + ')', {
          // An empty predecessor inventory proves the M1.3 route selects its own pin.
          root: fixture,
          inventory: { inputPins: selectedM13 ? [] : [pin] },
          m13: selectedM13 ? { inputPins: [pin] } : null,
          fingerprintFile,
          equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
          fail: message => {
            throw Error(message);
          }
        });
        const owner = fixture.replaceAll(String.fromCharCode(92), '/');
        const escaped = owner.replace('中文', String.fromCharCode(92) + 'u4E2D' + String.fromCharCode(92) + 'u6587');
        const quoted = '"' + escaped + '/packages/engine/dist/index"';
        assert.equal(project('typeof import(' + quoted + ')'), 'typeof import("<repo>/packages/engine/dist/index")');
        const sibling = '"' + escaped + '-other/packages/engine/dist/index"';
        assert.equal(project(sibling), sibling);
        const suffix = '"' + escaped + '/packages/engine/dist/Other"';
        assert.equal(project(suffix), suffix);
        fs.writeFileSync(path.join(fixture, selected), 'export const changed: number;\n');
        assert.throws(() => project(quoted), /namespace declaration owner differs/);
      } finally {
        fs.rmSync(fixture, { recursive: true, force: true });
      }
    }
  );

test('Spine diagnostic tuples recognize only the exact compiler-escaped checkout owner', () => {
  const source = fs.readFileSync(new URL('../../tools/verify-spine-f2-source.mjs', import.meta.url), 'utf8');
  const begin = source.indexOf('function diagnostics(output, sourceFile = negativeFile) {');
  const end = source.indexOf('\nconst expected = expectations();', begin);
  assert.ok(begin >= 0 && end > begin);
  const owner = 'C:/work/冷 cache';
  const selected = 'knowledge-base/experiments/spine-f2/type-tests/negative.ts';
  const parse = vm.runInNewContext('(' + source.slice(begin, end) + ')', {
    root: owner,
    slashRoot: owner,
    path: path.win32,
    negativeFile: selected,
    assert
  });
  const escaped = 'C:/work/' + String.fromCharCode(92) + 'u51B7 cache';
  const message = 'Namespace "' + escaped + '/packages/Case/index" has no export.';
  const rows = parse(selected + '(2,3): error TS2694: ' + message + '\n');
  assert.equal(rows[0].message, 'Namespace "<repo>/packages/Case/index" has no export.');
  assert.equal(rows[0].file, selected);
  for (const foreign of [escaped + '-other', 'D:/other']) {
    const original = 'Namespace "' + foreign + '/packages/Case/index" has no export.';
    assert.equal(parse(selected + '(2,3): error TS2694: ' + original + '\n')[0].message, original);
  }
});

test('sequence example serves bounded generated artifacts without exposing other work', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret sequence example '));
  const prefix = 'work/sequence-controls/run-Ab12Cd',
    hash = 'a'.repeat(64);
  const allowed = [
    'examples/sequence-controls/index.html',
    'examples/sequence-controls/main.mjs',
    'examples/sequence-controls/selection.mjs',
    'examples/sequence-controls/fixture.mjs',
    prefix + '/browser-config.json',
    prefix + '/candidate.json',
    prefix + '/build/generations/' + hash + '/manifest.json',
    prefix + '/build/blobs/sha256/' + hash
  ];
  const refused = [
    'examples/sequence-controls/author.mjs',
    'examples/sequence-controls/verify.mjs',
    prefix + '/private.json',
    prefix + '/source.png',
    'work/other/candidate.json',
    'work/sequence-controls/run-Ab12Cd-more/candidate.json',
    prefix + '/build/generations/' + hash + '/private.json',
    prefix + '/build/blobs/sha256/not-a-hash'
  ];
  for (const file of [...allowed, ...refused]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), file);
  }
  const server = createExampleServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const file of allowed) {
      const response = await fetch(url + '/' + file);
      assert.equal(response.status, 200, file);
      assert.equal(await response.text(), file);
    }
    for (const file of refused) assert.equal((await fetch(url + '/' + file)).status, 404, file);
    assert.equal((await fetch(url + '/' + prefix + '/candidate.json', { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(url + '/' + prefix + '/candidate.json', { method: 'POST' })).status, 405);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('mobile example serves a finite public module set and preserves the fixed entry', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret mobile server '));
  const files = ['index.html', 'style.css', 'main.mjs', 'viewport.mjs', 'resources.mjs', 'pointers.mjs', 'panels.mjs'];
  fs.mkdirSync(path.join(root, 'examples/mobile'), { recursive: true });
  for (const file of [...files, 'verify.mjs', 'private.json'])
    fs.writeFileSync(path.join(root, 'examples/mobile', file), file);
  const server = createExampleServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const file of files) {
      const response = await fetch(url + '/examples/mobile/' + file);
      assert.equal(response.status, 200, file);
      assert.equal(await response.text(), file);
    }
    const css = await fetch(url + '/examples/mobile/style.css', { method: 'HEAD' });
    assert.equal(css.status, 200);
    assert.ok(css.headers.get('content-type').startsWith('text/css'));
    assert.equal(await css.text(), '');
    for (const file of ['verify.mjs', 'private.json', '../mobile-more/main.mjs'])
      assert.equal((await fetch(url + '/examples/mobile/' + file)).status, 404, file);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
