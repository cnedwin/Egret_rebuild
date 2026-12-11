// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { writeZip } from '../server/motionforge/lib/zip.mjs';

// Isolate the adapter boundary for this module instance only. The ZIP and directory writer are real.
const subject = new URL('../server/weapp-devtools.mjs?douyin-unit', import.meta.url);
const adapter =
  'data:text/javascript,' +
  encodeURIComponent(
    'export function verifyWeappBundleInJsvmSandbox(bytes, options) { return { ok: true, options }; }'
  );
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === subject.href && specifier === './weapp-adapter.mjs')
      return { url: adapter, shortCircuit: true };
    return next(specifier, context);
  }
});
const tools = await import(subject.href).finally(() => hook.deregister());

const legacy = 'C:\\Program Files\\bytedanceide\\bytedanceide.exe';
const desktop = 'C:\\fixture\\Local\\Programs\\抖音开发者工具\\抖音开发者工具.exe';
const official = 'C:\\fixture\\Local\\Programs\\@bytedminiprogram-ide\\抖音开发者工具.exe';
const mac = '/Applications/抖音开发者工具.app/Contents/MacOS/抖音开发者工具';

function simulate(t, file, { platform = 'win32', links = 1, realFile = file, verify, open } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-douyin-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.property(process, 'platform', platform);
  t.mock.property(process, 'env', {
    EGRET_WING_HOME: root,
    LOCALAPPDATA: 'C:\\fixture\\Local',
    ...(verify ? { SystemRoot: 'C:\\Windows' } : {}),
    PATH: root
  });
  const stat = fs.lstatSync;
  const real = fs.realpathSync.native;
  t.mock.method(fs, 'lstatSync', (name, ...args) => {
    if (file && name === file) return { isFile: () => true, nlink: links };
    if (/\.(exe|bat|cmd)$/i.test(name) || name.includes('.app/Contents/MacOS/')) return undefined;
    return stat(name, ...args);
  });
  t.mock.method(fs.realpathSync, 'native', (name, ...args) => (name === file ? realFile : real(name, ...args)));
  for (const api of ['spawn', 'spawnSync', 'exec', 'execFile', 'execSync', 'execFileSync']) {
    const mock = api === 'spawnSync' ? verify : api === 'spawn' ? open : null;
    if (mock) {
      t.mock.method(childProcess, api, mock);
      continue;
    }
    const launch = t.mock.method(childProcess, api, () => {
      throw new Error('Unexpected process');
    });
    t.after(() => assert.equal(launch.mock.callCount(), 0, api));
  }
  return root;
}

for (const [platform, file] of [
  ['win32', official],
  ['win32', desktop],
  ['win32', legacy],
  ['darwin', mac]
]) {
  const label = file === legacy ? 'legacy Windows' : file === official ? 'Windows 4.5.7' : platform;
  test('Douyin doctor reports a desktop installation offline on ' + label, async t => {
    simulate(t, file, { platform });
    const result = await tools.runDouyinDoctor();
    assert.deepEqual(Object.keys(result).sort(), ['code', 'message', 'ok']);
    assert.equal(result.ok, true);
    assert.equal(result.code, 'MANUAL_IMPORT');
    assert.match(result.message, /手动导入/);
    assert.doesNotMatch(result.message, /fixture|[\\/]|已登录/);
    const { douyin } = tools.detectMiniGameDevTools();
    assert.equal(douyin.installed, true);
    assert.equal(douyin.cliPath, null);
  });
}

for (const [reason, file, options] of [
  ['missing installation', null, {}],
  ['hard link', legacy, { links: 2 }],
  ['redirected executable', legacy, { realFile: 'C:\\Games\\bytedanceide.exe' }],
  ['unsupported platform', legacy, { platform: 'linux' }]
]) {
  test('Douyin doctor refuses ' + reason + ' without starting a process', async t => {
    simulate(t, file, options);
    const result = await tools.runDouyinDoctor();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'CLI_NOT_FOUND');
    assert.match(result.message, /手动导入/);
    assert.doesNotMatch(JSON.stringify(result), /fixture|Games|[\\/]/);
  });
}

test('Douyin discovery rejects arbitrary paths, project roots and unreadable workspace policy', async t => {
  const home = simulate(t, legacy);
  const blocked = path.win32.dirname(legacy);
  assert.equal(tools.detectMiniGameDevTools({}, blocked).douyin.installed, false);
  for (const douyin of ['douyinide', 'C:\\Games\\douyinide.cmd', legacy + ' & other', process.execPath]) {
    assert.equal(tools.detectMiniGameDevTools({ douyin }).douyin.installed, false);
  }
  const config = path.join(home, 'workspace.json');
  fs.writeFileSync(config, JSON.stringify({ externalProjects: [{ path: blocked }] }));
  assert.equal((await tools.runDouyinDoctor()).ok, false);
  fs.writeFileSync(config, '{');
  assert.equal((await tools.runDouyinDoctor()).ok, false);
});

function build(outputBaseDir, overrides = {}) {
  return tools.buildAndLaunchMiniGameDevTools({
    projectId: 'demo',
    platform: 'douyin',
    outputBaseDir,
    zipBuffer: writeZip([
      { name: 'game.js', data: 'tt.createCanvas();' },
      { name: 'game.json', data: '{}' },
      { name: 'project.config.json', data: '{"projectname":"demo"}' }
    ]),
    ...overrides
  });
}

test('Douyin verifies the target and offers the generated directory without invoking the desktop binary', async t => {
  const root = simulate(t, legacy);
  const result = await build(root, { launch: true });
  assert.deepEqual(result.sandboxReport.options, { platform: 'douyin' });
  assert.equal(result.ok, true);
  assert.equal(result.launched, false);
  assert.equal(result.code, 'MANUAL_IMPORT');
  assert.match(result.message, /手动导入/);
  assert.ok(result.message.includes(result.buildDir));
  assert.equal(result.cliPath, undefined);
  assert.equal(fs.readFileSync(path.join(result.buildDir, 'game.js'), 'utf8'), 'tt.createCanvas();');
});

test('Douyin supports build-only delivery and refuses an untrusted explicit launcher without falling back', async t => {
  const root = simulate(t, legacy);
  const local = await build(root, { launch: false });
  assert.equal(local.ok, true);
  assert.equal(local.launched, false);
  const refused = await build(root, { launch: true, customCliPath: path.join(root, 'douyinide.cmd') });
  assert.equal(refused.ok, false);
  assert.equal(refused.launched, false);
  assert.equal(refused.buildDir, local.buildDir);
  assert.match(refused.message, /手动导入/);
});

test('Douyin keeps a local build usable without an IDE and preserves conflicting user files on refresh', async t => {
  const root = simulate(t, null);
  const result = await build(root);
  assert.equal(result.ok, true);
  assert.equal(result.launched, false);
  assert.equal(result.code, 'MANUAL_IMPORT');
  assert.match(result.message, /手动导入/);
  const other = path.join(result.buildDir, 'app.json');
  fs.writeFileSync(other, '{}');
  const conflict = await build(root);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.launched, false);
  assert.equal(conflict.code, 'PROJECT_TYPE_CONFLICT');
  assert.match(conflict.message, /app\.json/);
  assert.equal(fs.readFileSync(other, 'utf8'), '{}');
});

// Public signer from the official Windows 4.5.7 distribution. Never probe the host's IDE or certificate store.
const signer = '3DD247E28F08F7E7EC03E81840E277CF110F805267632F89D773B076FF6122D5';

test('Douyin opens only on explicit request and reports dispatch, never a confirmed import', async t => {
  const child = new EventEmitter();
  child.unref = t.mock.fn();
  const root = simulate(t, desktop, {
    verify: () => ({ status: 0, stdout: signer + '\r\n' }),
    open: () => {
      queueMicrotask(() => {
        child.emit('spawn');
        child.emit('close', 0);
      });
      return child;
    }
  });
  assert.equal((await build(root)).code, 'MANUAL_IMPORT');
  assert.equal((await build(root, { launch: 'true' })).launched, false);
  assert.equal(childProcess.spawnSync.mock.callCount(), 0);
  const doctor = await tools.runDouyinDoctor();
  assert.deepEqual(Object.keys(doctor).sort(), ['code', 'message', 'ok']);
  assert.equal(doctor.code, 'OPEN_AVAILABLE');
  assert.equal(doctor.ok, true);
  assert.doesNotMatch(doctor.message, /fixture|[\\/]|已登录/);
  assert.equal(childProcess.spawn.mock.callCount(), 0);
  const result = await build(root, { launch: true, projectId: '演示 游戏' });
  assert.equal(childProcess.spawnSync.mock.callCount(), 2);
  for (const {
    arguments: [exe, args, options]
  } of childProcess.spawnSync.mock.calls) {
    assert.equal(exe, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.ok(args.includes('-NoProfile') && args.includes('-NonInteractive'));
    assert.match(args.at(-1), /Get-AuthenticodeSignature -LiteralPath/);
    assert.ok(!args.at(-1).includes(desktop));
    assert.equal(options.env.WING_DOUYIN_IMAGE, desktop);
    assert.equal(options.shell, false);
    assert.equal(options.windowsHide, true);
    assert.ok(options.timeout > 0 && options.timeout <= 5000);
  }
  assert.equal(childProcess.spawn.mock.callCount(), 1);
  const [exe, args, options] = childProcess.spawn.mock.calls[0].arguments;
  assert.equal(exe, desktop);
  assert.deepEqual(args, [
    'bytedanceide:?' + encodeURIComponent('path=' + result.buildDir + '&project-type=microgame')
  ]);
  assert.equal(options.cwd, path.win32.dirname(desktop));
  assert.equal(options.shell, false);
  assert.equal(options.stdio, 'ignore');
  assert.equal(options.env.PATH, 'C:\\Windows\\System32');
  assert.equal(child.unref.mock.callCount(), 1);
  assert.equal(result.launched, true);
  assert.equal(result.importConfirmed, false);
  assert.equal(result.code, 'OPEN_REQUESTED');
  assert.match(result.message, /已发起/);
  assert.doesNotMatch(result.message, /已导入|导入成功/);
});

test('Douyin keeps manual import for failed verification, ambiguous URI paths or failed dispatch', async t => {
  let closeOnly = false;
  let receipt = { status: 0, stdout: '0'.repeat(64) };
  const root = simulate(t, desktop, {
    verify: () => receipt,
    open: () => {
      const child = new EventEmitter();
      queueMicrotask(() => (closeOnly ? child.emit('close', 0) : child.emit('error', new Error(desktop))));
      return child;
    }
  });
  const manual = async (projectId = 'demo') => {
    const result = await build(root, { launch: true, projectId });
    assert.equal(result.code, 'MANUAL_IMPORT');
    assert.equal(result.launched, false);
    assert.match(result.message, /手动导入/);
    assert.ok(!result.message.includes(desktop));
  };
  assert.equal((await tools.runDouyinDoctor()).code, 'MANUAL_IMPORT');
  await manual();
  receipt = { status: 1, stdout: signer };
  await manual();
  receipt = { status: 0, stdout: signer };
  await manual('demo&mode=lite');
  assert.equal(childProcess.spawn.mock.callCount(), 0);
  await manual();
  closeOnly = true;
  await manual();
  assert.equal(childProcess.spawn.mock.callCount(), 2);
});
