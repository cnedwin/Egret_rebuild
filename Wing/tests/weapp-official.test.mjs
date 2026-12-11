// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { encodePng } from '../server/motionforge/lib/png.mjs';
import * as tools from '../server/weapp-devtools.mjs';
import { withWechatOutputs } from '../server/weapp-official.mjs';
import { requestWechatOutput } from '../server/weapp-output.mjs';

const run = tools.runWechatDevTools;
const mac = '/Applications/wechatwebdevtools.app/Contents/MacOS/cli';
const win = 'C:\\Program Files (x86)\\Tencent\\微信web开发者工具\\cli.bat';
const secret = 'not-a-real-token';
const login = '{"login":true}\n√ islogin';
const pixels = new Uint8Array(32 * 32 * 4).fill(255);
const blank = encodePng({ width: 32, height: 32, data: pixels });
for (let i = 0; i < pixels.length; i += 8) pixels.fill(0, i, i + 3);
const png = encodePng({ width: 32, height: 32, data: pixels });
const receipt = {
  size: {
    total: 90,
    packages: [
      { name: 'TOTAL', size: 90 },
      { name: 'main', size: 50 },
      { name: secret, size: 40 }
    ]
  },
  debug: secret
};
let project;
test.before(() => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-official-source-'));
  try {
    const wing = path.join(import.meta.dirname, '..');
    fs.cpSync(path.join(wing, 'tests/fixtures/games/catch-the-moon'), root, { recursive: true });
    project = unzipSync(
      exportWechatMiniGameZip({
        projectDir: root,
        vendorDir: path.join(wing, 'vendor'),
        sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
      })
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function build(t, guest = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing 官方 '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const config = { compileType: 'game', appid: guest ? 'touristappid' : 'wx0123456789abcdef', projectname: 'game' };
  return {
    projectId: 'game',
    outputBaseDir: root,
    launch: false,
    zipBuffer: zipSync({ ...project, 'project.config.json': strToU8(JSON.stringify(config)) }, { level: 0 })
  };
}

async function prepared(t, guest) {
  const result = await tools.buildAndLaunchMiniGameDevTools(build(t, guest));
  assert.equal(result.ok, true);
  return { action: 'preview', buildDir: result.buildDir, workspace: path.dirname(result.buildDir) };
}

// No real installation, login, open, preview or upload. Only Wing's temporary project and receipts use disk.
function simulate(t, respond, platform = 'darwin') {
  const cli = platform === 'win32' ? win : mac;
  t.mock.property(process, 'platform', platform);
  t.mock.property(process, 'env', { ...process.env, SystemRoot: 'C:\\Windows', WECHAT_DEVTOOLS_CLI_TOKEN: secret });
  const stat = fs.lstatSync;
  const real = fs.realpathSync.native;
  t.mock.method(fs, 'lstatSync', (file, ...args) =>
    file === cli ? { isFile: () => true, nlink: 1 } : stat(file, ...args)
  );
  t.mock.method(fs.realpathSync, 'native', (file, ...args) => (file === cli ? cli : real(file, ...args)));
  // Intercept cleanup too. Synthetic process IDs must never reach the operating system.
  t.mock.method(childProcess, 'spawnSync', () => ({ status: 0 }));
  let pid = process.pid;
  return t.mock.method(childProcess, 'spawn', (file, args, settings) => {
    const child = new EventEmitter();
    child.pid = ++pid;
    child.exitCode = null;
    child.signalCode = null;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.unref = t.mock.fn();
    child.kill = t.mock.fn();
    queueMicrotask(() => {
      assert.equal(settings.shell, false);
      assert.equal(args.join('').includes(secret), false);
      const answer = respond(args, child, file, settings);
      if (!answer) return;
      if (answer.out) child.stdout.emit('data', Buffer.from(answer.out));
      if (answer.err) child.stderr.emit('data', Buffer.from(answer.err));
      child.emit('close', answer.status ?? 0);
    });
    return child;
  });
}

const value = (args, flag) => args[args.indexOf(flag) + 1];

test('doctor reads only a definitive JSON login result and never echoes output or secrets', async t => {
  let answer;
  const spawn = simulate(t, args => {
    assert.deepEqual(args, ['islogin']);
    return answer;
  });
  for (const [out, expected] of [
    [login, true],
    ['{"login":false}\n√ islogin', false],
    ['√ islogin', undefined],
    ['{"login":"true"}', undefined],
    [login + '\n{"login":false}', undefined]
  ]) {
    answer = { out, err: secret };
    const r = await run({ action: 'doctor' });
    assert.equal(r.ok, expected === true);
    assert.equal(r.loggedIn, expected);
    assert.equal(JSON.stringify(r).includes(secret), false);
  }
  answer = { out: login, err: '\x1b[31m[error]\x1b[0m IDE service port disabled ' + secret };
  assert.equal((await run({ action: 'doctor' })).code, 'SERVICE_PORT_DISABLED');
  answer = { out: login, status: 1 };
  assert.equal((await run({ action: 'doctor' })).ok, false);
  for (const err of [
    '{"code":10}',
    '✖ islogin',
    'CLI Error: login rejected',
    '操作失败',
    'Command failed',
    '{"error":"Unauthorized"}'
  ]) {
    answer = { out: login, err };
    assert.equal((await run({ action: 'doctor' })).code, 'CLI_ERROR');
  }
  const before = spawn.mock.callCount();
  for (const opts of [
    { action: 'open' },
    { action: 'doctor', customCliPath: process.execPath },
    { action: 'doctor', token: secret }
  ]) {
    assert.equal((await run(opts)).ok, false);
  }
  assert.equal(spawn.mock.callCount(), before);
});

test('exit zero cannot hide a disabled port, bad AppID or other open errors', async t => {
  const options = build(t, true);
  let err;
  simulate(t, () => ({ err: '[error] ' + err + ' ' + secret }));
  for (const [error, hint] of [
    ['IDE service port disabled', /服务端口/],
    ["{code:10, message:'Error: 错误 Error: 不存在此 AppID'}", /AppID/],
    ['unknown', /失败/]
  ]) {
    err = error;
    const result = await tools.buildAndLaunchMiniGameDevTools({ ...options, launch: true });
    assert.equal(result.ok, false);
    assert.equal(result.launched, false);
    assert.match(result.message, hint);
    if (error.includes('AppID')) {
      assert.match(result.message, /正式 AppID/);
      assert.match(result.message, /开发权限/);
      assert.doesNotMatch(result.message, /手动导入/);
    }
    assert.equal(result.message.includes(secret), false);
  }
});

test('preview and upload use fresh private outputs and return only the QR image and sizes', async t => {
  const options = await prepared(t);
  const folders = [];
  simulate(t, (args, _child, bin) => {
    assert.equal(bin, mac);
    if (args[0] === 'islogin') return { out: login };
    assert.equal(value(args, '--project'), options.buildDir);
    const info = value(args, '--info-output');
    const folder = path.dirname(info);
    assert.equal(fs.existsSync(info), false);
    assert.ok(!folder.startsWith(options.workspace));
    folders.push(folder);
    fs.writeFileSync(info, JSON.stringify(receipt));
    if (args[0] === 'preview') {
      assert.equal(value(args, '--qr-format'), 'image');
      const qr = value(args, '--qr-output');
      assert.equal(path.dirname(qr), folder);
      fs.writeFileSync(qr, png);
    } else {
      assert.equal(args[0], 'upload');
      assert.equal(value(args, '--version'), '1.2.3');
      assert.equal(value(args, '--desc'), '版本 1');
      assert.ok(!args.includes('--qr-output'));
    }
    return { out: secret };
  });
  const preview = await run({ action: 'preview', buildDir: options.buildDir });
  assert.equal(preview.qrDataUrl, 'data:image/png;base64,' + Buffer.from(png).toString('base64'));
  const upload = await run({ ...options, action: 'upload', version: '1.2.3', description: '版本 1' });
  assert.equal(upload.qrDataUrl, undefined);
  for (const r of [preview, upload]) {
    assert.equal(r.ok, true);
    assert.deepEqual(r.info, { totalBytes: 90, mainBytes: 50, packageBytes: [40] });
    assert.equal(JSON.stringify(r).includes(secret), false);
  }
  assert.equal(new Set(folders).size, 2);
  for (const folder of folders) assert.equal(fs.existsSync(folder), false);
});

test('reject guest IDs, foreign entries, hard links, redirects and edited inventories before invoking the CLI', async t => {
  const guest = await prepared(t, true);
  const options = await prepared(t);
  const spawn = simulate(t, () => ({ out: login }));
  const refuse = async input => assert.equal((await run(input)).code, 'INVALID_BUILD');
  assert.equal((await run(guest)).code, 'INVALID_APPID');
  await refuse({ ...options, workspace: os.tmpdir() });
  const dir = options.buildDir;
  const duplicate = path.join(options.workspace, 'copy', path.basename(dir));
  fs.cpSync(dir, duplicate, { recursive: true });
  await refuse({ action: 'preview', buildDir: duplicate });
  const extra = path.join(dir, 'project.private.config.json');
  fs.writeFileSync(extra, '{}');
  await refuse(options);
  fs.unlinkSync(extra);
  const junction = path.join(dir, 'redirect');
  fs.symlinkSync(options.workspace, junction, 'junction');
  await refuse(options);
  fs.unlinkSync(junction);
  const game = path.join(dir, 'game.js');
  const link = path.join(options.workspace, 'link.js');
  fs.linkSync(game, link);
  await refuse(options);
  fs.unlinkSync(link);
  const marker = path.join(dir, '.wing-weapp-build.json');
  const original = fs.readFileSync(marker);
  fs.appendFileSync(marker, ' ');
  await refuse(options);
  fs.writeFileSync(marker, original);
  const script = fs.readFileSync(game);
  fs.appendFileSync(game, '// edited');
  await refuse(options);
  const forged = JSON.parse(original);
  forged.files['game.js'] = createHash('sha256').update(fs.readFileSync(game)).digest('hex');
  fs.writeFileSync(marker, JSON.stringify(forged));
  await refuse(options);
  fs.writeFileSync(marker, original);
  fs.writeFileSync(game, script);
  const expired = Date.now() + 11 * 60 * 1000;
  t.mock.method(Date, 'now', () => expired);
  await refuse(options);
  assert.equal(spawn.mock.callCount(), 0);
});

test('a cancelled, ambiguous or failed operation cannot leave private files or report success', async t => {
  const options = await prepared(t);
  let mode;
  const dirs = [];
  const source = path.join(options.workspace, 'existing.json');
  fs.writeFileSync(source, JSON.stringify(receipt));
  simulate(t, (args, child) => {
    if (args[0] === 'islogin') return { out: mode === 'logged out' ? '{"login":false}' : login };
    const info = value(args, '--info-output');
    dirs.push(path.dirname(info));
    if (mode === 'spawn') {
      child.emit('error', new Error(secret));
      return;
    }
    if (mode === 'timeout') {
      t.mock.timers.tick(600000);
      assertReleased(child);
      assert.equal(childProcess.spawnSync.mock.callCount(), 0);
      assert.equal(child.kill.mock.callCount(), 1);
      return { out: login };
    }
    const invalid = {
      bad: { size: { total: -2 } },
      rejected: { ...receipt, code: 10 },
      inconsistent: { size: { total: 30, packages: [{ name: 'main', size: 90 }] } }
    };
    if (mode === 'linked') fs.linkSync(source, info);
    else if (mode !== 'absent') fs.writeFileSync(info, JSON.stringify(invalid[mode] ?? receipt));
    if (args[0] === 'preview')
      fs.writeFileSync(
        value(args, '--qr-output'),
        mode === 'bad image' ? png.slice(0, 35) : mode === 'blank' ? blank : png
      );
    return { err: mode === 'error' ? '[error] ' + secret : secret };
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const expected = {
    'logged out': 'NOT_LOGGED_IN',
    absent: 'INVALID_RECEIPT',
    bad: 'INVALID_RECEIPT',
    rejected: 'INVALID_RECEIPT',
    linked: 'INVALID_RECEIPT',
    inconsistent: 'INVALID_RECEIPT',
    'bad image': 'INVALID_QR',
    blank: 'INVALID_QR',
    error: 'CLI_ERROR',
    spawn: 'SPAWN_FAILED',
    timeout: 'TIMEOUT'
  };
  for (mode of Object.keys(expected)) {
    const result = await run(
      mode === 'bad' ? { ...options, action: 'upload', version: '1', description: 'test' } : options
    );
    assert.equal(result.ok, false, mode);
    assert.equal(result.code, expected[mode], mode);
    assert.equal(JSON.stringify(result).includes(secret), false);
    assert.equal(result.qrDataUrl, undefined);
  }
  assert.equal(dirs.length, Object.keys(expected).length - 1);
  for (const dir of dirs) assert.equal(fs.existsSync(dir), false);
  assert.equal(fs.lstatSync(source).nlink, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(source)), receipt);
});

test('Windows preview accepts a valid receipt after more than 210 seconds without retrying', async t => {
  const options = await prepared(t);
  const spawn = simulate(
    t,
    args => {
      const line = args.at(-1);
      if (line.includes(' islogin')) return { out: login };
      assert.ok(line.includes(' preview '));
      t.mock.timers.tick(211_000);
      fs.writeFileSync(/--info-output "([^"]+)"/.exec(line)[1], JSON.stringify(receipt));
      fs.writeFileSync(/--qr-output "([^"]+)"/.exec(line)[1], png);
      return { out: 'ok' };
    },
    'win32'
  );
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const result = await run(options);
  assert.equal(result.ok, true, result.code);
  assert.equal(result.info.totalBytes, 90);
  assert.equal(result.qrDataUrl, 'data:image/png;base64,' + Buffer.from(png).toString('base64'));
  assert.equal(spawn.mock.callCount(), 2);
  assert.equal(childProcess.spawnSync.mock.callCount(), 0);
});

function assertReleased(child) {
  assert.ok(child.stdout.destroyed && child.stdout.closed, 'stdout is still open');
  assert.ok(child.stderr.destroyed && child.stderr.closed, 'stderr is still open');
  assert.equal(child.unref.mock.callCount(), 1);
}

test('Windows preview timeout and upload overflow release inherited pipes without waiting for close', async t => {
  const options = await prepared(t);
  const spawn = simulate(
    t,
    (args, child) => {
      const line = args.at(-1);
      if (line.includes(' islogin')) return { out: login };
      if (line.includes(' preview ')) {
        t.mock.timers.tick(479_999);
        assert.equal(child.stdout.destroyed, false);
        t.mock.timers.tick(1);
      } else {
        assert.ok(line.includes(' upload '));
        child.stdout.write(Buffer.alloc(128 * 1024));
        assert.equal(child.stdout.destroyed, false);
        child.stderr.write('x');
      }
      // The CLI descendant keeps both pipes open. No exit or close follows.
    },
    'win32'
  );
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [action, code] of [
    ['preview', 'TIMEOUT'],
    ['upload', 'CLI_ERROR']
  ]) {
    const result = await run({ ...options, action, version: '1', description: 'test' });
    assert.equal(result.code, code);
    assert.equal(result.ok, false);
    const child = spawn.mock.calls.at(-1).result;
    assertReleased(child);
    assert.equal(child.kill.mock.callCount(), 0);
    const [exe, args, settings] = childProcess.spawnSync.mock.calls.at(-1).arguments;
    assert.equal(exe, 'C:\\Windows\\System32\\taskkill.exe');
    assert.deepEqual(args, ['/PID', String(child.pid), '/T', '/F']);
    assert.equal(settings.shell, false);
    assert.equal(settings.windowsHide, true);
    assert.equal(settings.stdio, 'ignore');
    assert.ok(settings.timeout > 0 && settings.timeout <= 3000);
    child.emit('close', 0);
    t.mock.timers.tick(500_000);
  }
  assert.equal(childProcess.spawnSync.mock.callCount(), 2);
  assert.equal(spawn.mock.callCount(), 4);
});

test('Windows cancellation falls back to the child handle and never targets a stale or invalid PID', async t => {
  const options = await prepared(t);
  let state;
  const spawn = simulate(
    t,
    (args, child) => {
      if (args.at(-1).includes(' islogin')) return { out: login };
      Object.assign(child, state);
      t.mock.timers.tick(179_999);
      assert.equal(child.stdout.destroyed, false);
      t.mock.timers.tick(1);
    },
    'win32'
  );
  t.mock.timers.enable({ apis: ['setTimeout'] });
  childProcess.spawnSync.mock.mockImplementation(() => ({ status: null, error: new Error(secret) }));
  for (state of [
    {},
    { pid: 0 },
    { pid: -1 },
    { pid: 1.5 },
    { pid: '123' },
    { pid: 0x100000000 },
    { pid: process.pid },
    { killed: true },
    { exitCode: 0 },
    { signalCode: 'SIGTERM' }
  ]) {
    const result = await run({ ...options, action: 'upload', version: '1', description: 'test' });
    assert.equal(result.code, 'TIMEOUT');
    assert.ok(!JSON.stringify(result).includes(secret));
    const child = spawn.mock.calls.at(-1).result;
    assertReleased(child);
    assert.equal(childProcess.spawnSync.mock.callCount(), 1);
    assert.equal(child.kill.mock.callCount(), state.killed || 'exitCode' in state || 'signalCode' in state ? 0 : 1);
  }
});

test('Windows doctor and open cancellation never terminate a process tree', async t => {
  const options = build(t);
  const spawn = simulate(
    t,
    (args, child) => {
      const delay = args.at(-1).includes(' islogin') ? 15_000 : 6000;
      t.mock.timers.tick(delay - 1);
      assert.equal(child.stdout.destroyed, false);
      t.mock.timers.tick(1);
    },
    'win32'
  );
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal((await run({ action: 'doctor' })).code, 'TIMEOUT');
  const result = await tools.buildAndLaunchMiniGameDevTools({ ...options, launch: true });
  assert.equal(result.launched, false);
  assert.match(result.message, /超时/);
  assert.equal(spawn.mock.callCount(), 2);
  for (const { result: child } of spawn.mock.calls) {
    assertReleased(child);
    assert.equal(child.kill.mock.callCount(), 1);
  }
  assert.equal(childProcess.spawnSync.mock.callCount(), 0);
});

test('Windows batch transport quotes each value and refuses option or command injection', async t => {
  const options = { ...(await prepared(t)), action: 'upload', version: '1.2.3', description: '版本 1' };
  const spawn = simulate(
    t,
    (args, _child, exe, settings) => {
      assert.equal(exe, 'C:\\Windows\\System32\\cmd.exe');
      assert.equal(settings.windowsVerbatimArguments, true);
      const line = args.at(-1);
      if (line.includes(' islogin')) return { out: login };
      assert.ok(line.includes('upload --project "' + options.buildDir + '"'));
      assert.ok(line.includes('--version "1.2.3" --desc "版本 1"'));
      fs.writeFileSync(/--info-output "([^"]+)"/.exec(line)[1], JSON.stringify(receipt));
      return { out: 'ok' };
    },
    'win32'
  );
  for (const description of ['', '-x', 'x" & calc', 'x%PATH%', 'x\nbad', 'x^', 'x|bad', '!x!']) {
    assert.equal((await run({ ...options, description })).ok, false);
  }
  assert.equal((await run({ ...options, version: '1 & unsafe' })).ok, false);
  assert.equal(spawn.mock.callCount(), 0);
  assert.equal((await run(options)).ok, true);
});

test('revalidate after login, before handing an existing build to DevTools', async t => {
  const options = await prepared(t);
  const spawn = simulate(t, () => {
    fs.appendFileSync(path.join(options.buildDir, 'game.js'), '// changed during login');
    return { out: login };
  });
  assert.equal((await run(options)).ok, false);
  assert.equal(spawn.mock.callCount(), 1);
});

test('negative status overrides a zero exit and a plausible size receipt', async t => {
  const upload = { ...(await prepared(t)), action: 'upload', version: '1.2.3', description: 'test' };
  let reply;
  simulate(t, args => {
    if (args[0] === 'islogin') return { out: login };
    fs.writeFileSync(value(args, '--info-output'), JSON.stringify({ ...receipt, ...reply.info }));
    return reply;
  });
  for (reply of [
    { out: '{"ok":false}' },
    { err: 'progress\n{"ok": false}' },
    { info: { ok: false, success: true } },
    { info: { ok: true, success: false } }
  ]) {
    const result = await run(upload);
    assert.equal(result.ok, false);
    assert.equal(result.code, reply.info ? 'INVALID_RECEIPT' : 'CLI_ERROR');
    assert.equal(result.info, undefined);
    assert.equal(JSON.stringify(result).includes(secret), false);
  }
});

test('cleanup warnings preserve confirmed uploads and original failures across both directories', async t => {
  const { projectId, zipBuffer: bytes } = build(t);
  const request = { action: 'upload', projectId, bytes, version: '1.2.3', description: 'test' };
  const plan = await requestWechatOutput(request, assert.fail);
  assert.equal(plan.dryRun, true);
  const remove = fs.rmSync;
  const pending = new Set();
  t.after(() => {
    for (const dir of pending) remove(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  t.mock.method(fs, 'rmSync', (dir, options) => {
    if (!/^wing-wechat-(cli|delivery)-/.test(path.basename(dir))) return remove(dir, options);
    pending.add(dir);
    throw Object.assign(new Error(secret), { code: 'EBUSY' });
  });
  for (const ok of [true, false]) {
    const send = t.mock.fn(() =>
      withWechatOutputs('upload', async (_qr, info) => {
        fs.writeFileSync(info, JSON.stringify({ ...receipt, ok }));
        return { ok: true };
      })
    );
    const result = await requestWechatOutput({ ...request, confirm: plan.approval }, send);
    assert.equal(send.mock.callCount(), 1);
    assert.equal(result.ok, ok);
    assert.equal(result.code, ok ? 'OK' : 'INVALID_RECEIPT');
    assert.deepEqual(result.info, ok ? { totalBytes: 90, mainBytes: 50, packageBytes: [40] } : undefined);
    assert.equal(result.dryRun, false);
    assert.deepEqual(
      result.warnings.map(w => w.code),
      ['CLI_CLEANUP_FAILED', 'DELIVERY_CLEANUP_FAILED']
    );
    assert.equal(JSON.stringify(result).includes(secret), false);
  }

  const preview = await withWechatOutputs('preview', async (qr, info) => {
    fs.writeFileSync(qr, png);
    fs.writeFileSync(info, JSON.stringify(receipt));
    return { ok: true };
  });
  assert.equal(preview.ok, true);
  assert.equal(preview.qrDataUrl, 'data:image/png;base64,' + Buffer.from(png).toString('base64'));
  assert.deepEqual(
    preview.warnings.map(w => w.code),
    ['CLI_CLEANUP_FAILED']
  );

  const original = new Error('Invocation failed');
  await assert.rejects(
    withWechatOutputs('upload', async () => {
      throw original;
    }),
    error => error === original
  );
});

test('preview uses the canonical workspace when the temporary directory is an alias', async t => {
  const { projectId, zipBuffer: bytes, outputBaseDir } = build(t);
  const alias = path.join(outputBaseDir, 'alias');
  const actual = path.join(outputBaseDir, 'actual');
  fs.mkdirSync(actual);
  fs.symlinkSync(actual, alias, 'junction');
  t.mock.method(os, 'tmpdir', () => alias);
  const result = await requestWechatOutput({ action: 'preview', projectId, bytes }, async ({ workspace, buildDir }) => {
    assert.equal(workspace, path.dirname(buildDir));
    assert.equal(workspace, fs.realpathSync.native(workspace));
    return { ok: true };
  });
  assert.equal(result.ok, true);
  assert.deepEqual(fs.readdirSync(actual), []);
});

test('a JPEG preview from DevTools is validated and returned as a clean PNG', {
  skip: !process.env.WING_TEST_BROWSER_EXE
}, async () => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  let image;
  try {
    const page = await browser.newPage({ viewport: { width: 64, height: 64 }, offline: true });
    await page.setContent('<div style="height:32px;background:black"></div>');
    image = await page.screenshot({ type: 'jpeg' });
  } finally {
    await browser.close();
  }
  const verify = bytes =>
    withWechatOutputs('preview', async (qr, info) => {
      fs.writeFileSync(qr, bytes);
      fs.writeFileSync(info, JSON.stringify({ size: { total: 123 } }));
      return { ok: true };
    });
  const out = await verify(image);
  assert.equal(out.code, 'OK');
  assert.match(out.qrDataUrl, /^data:image\/png;base64,iVBOR/);
  const huge = Buffer.from(image);
  const frame = huge.indexOf(Buffer.from([255, 192]));
  assert.ok(frame > 0);
  huge.writeUInt16BE(4096, frame + 5);
  huge.writeUInt16BE(4096, frame + 7);
  for (const invalid of [huge, image.subarray(0, image.length - 2), Buffer.concat([image, image])]) {
    assert.equal((await verify(invalid)).code, 'INVALID_QR');
  }
});
