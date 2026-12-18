// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const wing = path.resolve(import.meta.dirname, '..');
const dependencies = { fflate: '0.8.3', ws: '8.23.1' };
const link = (from, to) => fs.symlinkSync(from, to, process.platform === 'win32' ? 'junction' : 'dir');
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
};

function snapshot(dir) {
  return fs
    .readdirSync(dir)
    .sort()
    .map(name => {
      const file = path.join(dir, name);
      const stat = fs.lstatSync(file);
      return [
        name,
        stat.isSymbolicLink() ? fs.readlinkSync(file) : stat.isDirectory() ? snapshot(file) : fs.readFileSync(file)
      ];
    });
}

// Use a fresh process for each boot. The real launcher must find the slot even
// when npm installed Wing's dependencies alongside @egret rather than inside it.
function installation(
  t,
  { mixed = false, outside = false, ws = {}, fflate = {}, pins = dependencies, basePins = dependencies } = {}
) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing registry ')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const modules = path.join(root, 'consumer', 'node_modules');
  const base = path.join(modules, '@egret', 'wing');
  const home = path.join(root, 'home');
  const slot = path.join(home, 'ota', 'slots', '1.1.0');
  const projects = path.join(home, 'projects');
  const local = path.join(slot, 'server', 'node_modules');
  const state = path.join(home, 'ota-state.json');
  const launcher = path.join(base, 'bin', 'egret-wing.mjs');
  const nested = path.join(base, 'node_modules');
  const installed = { name: '@egret/wing', type: 'module' };
  write(path.join(base, 'package.json'), { ...installed, version: '1.0.9', dependencies: basePins });
  write(path.join(slot, 'package.json'), { ...installed, version: '1.1.0', dependencies: pins });
  write(path.join(projects, 'my-game', 'src', 'main.ts'), 'const unsaved = 42;\n');
  write(state, { activeVersion: '1.1.0', activeSlotDir: slot, status: 'verified' });
  for (const dir of [base, slot]) {
    write(path.join(dir, 'dist', 'index.html'), '<!doctype html>');
    write(path.join(dir, 'server', 'engine-versions.mjs'), 'export const engineSourcesFromEnvironment = () => [];');
  }
  fs.mkdirSync(path.dirname(launcher));
  fs.copyFileSync(path.join(wing, 'bin', 'egret-wing.mjs'), launcher);
  // The launcher loads the base's desktop runtime, which writes its state through the durable-file helper.
  for (const file of ['desktop-runtime.mjs', 'durable-file.mjs']) {
    fs.copyFileSync(path.join(wing, 'server', file), path.join(base, 'server', file));
  }
  write(path.join(base, 'server', 'build-jobs.mjs'), 'export function failCurrentBuild() {}');
  write(path.join(base, 'server', 'index.mjs'), 'export const createWingServer = () => ({ url: "fixture:base" });');
  const entry = path.join(slot, 'server', 'index.mjs');
  fs.copyFileSync(path.join(wing, 'npm', 'registry-entry.mjs'), entry);
  const imports = "import ws from 'ws'; import zip from 'fflate';";
  write(
    path.join(slot, 'server', 'worker.mjs'),
    imports +
      `
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage(ws + '+' + zip);
  `
  );
  write(
    path.join(slot, 'server', 'wing-server.mjs'),
    imports +
      `
    import { once } from 'node:events';
    import { Worker } from 'node:worker_threads';
    import path from 'node:path';
    export const ROOT_DIR = path.dirname(import.meta.dirname);
    export const uploadExtension = () => '.png';
    export async function createWingServer() {
      const worker = new Worker(new URL('./worker.mjs', import.meta.url));
      const [message] = await once(worker, 'message');
      return { url: 'fixture:slot/' + ws + '+' + zip + '/' + message };
    }
  `
  );
  write(
    path.join(slot, 'server', 'engine-versions.mjs'),
    `
    import assert from 'node:assert/strict';
    import path from 'node:path';
    import { ROOT_DIR, uploadExtension } from './index.mjs';
    assert.equal(ROOT_DIR, path.dirname(import.meta.dirname));
    assert.equal(uploadExtension(), '.png');
    export const engineSourcesFromEnvironment = () => [];
  `
  );
  const zip = path.join(mixed ? nested : modules, 'fflate');
  const socket = path.join(outside ? path.join(root, 'node_modules') : modules, 'ws');
  for (const [dir, name, overrides] of [
    [zip, 'fflate', fflate],
    [socket, 'ws', ws]
  ]) {
    write(path.join(dir, 'package.json'), {
      name,
      version: dependencies[name],
      type: 'module',
      exports: './index.mjs',
      ...overrides
    });
    write(
      path.join(dir, 'index.mjs'),
      name === 'ws'
        ? "export default 'ws';"
        : "export const zipSync = null, unzipSync = null, strToU8 = null, strFromU8 = null; export default 'zip';"
    );
  }
  if (mixed) link(nested, path.join(slot, 'node_modules'));
  const original = snapshot(modules);
  const untouched = snapshot(projects);
  function boot(accepted) {
    const result = spawnSync(process.execPath, [launcher, '--no-open'], {
      cwd: projects,
      env: {
        ...process.env,
        NODE_OPTIONS: '',
        NODE_PATH: '',
        EGRET_WING_HOME: home,
        EGRET_WING_BASE_DIR: base,
        EGRET_WING_FORCE_BASE: '0'
      },
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, accepted ? /fixture:slot\/ws\+zip\/ws\+zip/ : /fixture:base/, result.stderr);
    const status = JSON.parse(fs.readFileSync(state, 'utf8'));
    assert.equal(status.activeVersion, accepted ? '1.1.0' : null);
    assert.deepEqual(snapshot(modules), original, 'the npm installation must stay unchanged');
    assert.deepEqual(snapshot(projects), untouched, 'the updater must not write into projects');
    return status.lastAutoRollback?.reason;
  }
  return { boot, slot, projects, local, socket, zip };
}

test('loading the server directly from the old slot layout reproduces the missing ws failure', t => {
  const { boot, slot } = installation(t, { mixed: true });
  const server = path.join(slot, 'server');
  fs.copyFileSync(path.join(server, 'wing-server.mjs'), path.join(server, 'index.mjs'));
  assert.match(boot(false), /Cannot find package 'ws'/);
});

for (const mixed of [false, true]) {
  test(
    'OTA loads hoisted packages in the server and its Worker across boots' +
      (mixed ? ' with a shared node_modules' : ''),
    t => {
      const { boot, slot, local, socket, zip } = installation(t, { mixed });
      for (let attempt = 0; attempt < 2; attempt++) {
        boot(true);
        assert.deepEqual(fs.readdirSync(local).sort(), mixed ? ['ws'] : ['fflate', 'ws']);
        assert.equal(fs.realpathSync.native(path.join(local, 'ws')), socket);
        if (mixed) assert.equal(fs.realpathSync.native(path.join(slot, 'node_modules', 'fflate')), zip);
        else assert.equal(fs.realpathSync.native(path.join(local, 'fflate')), zip);
      }
    }
  );
}

for (const [reason, options] of [
  ['package outside the installation', { outside: true }],
  ['wrong installed package name', { ws: { name: 'other' } }],
  ['wrong installed version', { ws: { version: '8.23.0' } }],
  ['different slot pin', { pins: { ...dependencies, ws: '8.24.0' } }],
  ['wrong version in shared slot/node_modules', { mixed: true, fflate: { version: '0.8.2' } }],
  ['missing base declaration', { basePins: { fflate: dependencies.fflate } }],
  ['range instead of a pin', { pins: { ...dependencies, ws: '^8.23.1' }, basePins: { ...dependencies, ws: '^8.23.1' } }]
]) {
  test('OTA refuses to link an incompatible dependency: ' + reason, t => {
    const { boot, local } = installation(t, options);
    boot(false);
    assert.equal(fs.existsSync(path.join(local, 'ws')), false);
  });
}

test('OTA refuses a slot dependency directory redirected to an unrelated installation', t => {
  const { boot, slot, socket } = installation(t);
  const other = path.join(slot, 'other');
  fs.cpSync(socket, path.join(other, 'ws'), { recursive: true });
  link(other, path.join(slot, 'node_modules'));
  boot(false);
});

test('OTA refuses a server dependency directory redirected into an existing project', t => {
  const { boot, projects, local } = installation(t);
  link(projects, local);
  boot(false);
  assert.equal(fs.realpathSync.native(local), projects);
});

test('OTA refuses a pre-existing package link to an unrelated copy with matching metadata', t => {
  const { boot, slot, local, socket } = installation(t);
  const other = path.join(slot, 'other');
  fs.cpSync(socket, other, { recursive: true });
  fs.mkdirSync(local);
  link(other, path.join(local, 'ws'));
  boot(false);
  assert.equal(fs.realpathSync.native(path.join(local, 'ws')), other);
});
