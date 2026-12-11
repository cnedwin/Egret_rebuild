// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { buildAndLaunchMiniGameDevTools as build, detectMiniGameDevTools as detect } from '../server/weapp-adapter.mjs';

const wechat = String.raw`C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat`;
const douyin = String.raw`C:\Program Files\bytedanceide\bytedanceide.exe`;

// Exercise the same engine and boot sequence as the launch endpoint. Never export in the source fixture.
let exported, douyinZip;
test.before(() => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-weapp-fixture-'));
  try {
    fs.cpSync(path.join(import.meta.dirname, 'fixtures/games/catch-the-moon'), projectDir, { recursive: true });
    douyinZip = exportWechatMiniGameZip({
      platform: 'douyin',
      projectDir,
      vendorDir: path.join(import.meta.dirname, '../vendor'),
      sdkPath: path.join(import.meta.dirname, '../public/runtime/wing-sdk.mjs')
    });
    exported = unzipSync(
      exportWechatMiniGameZip({
        projectDir,
        vendorDir: path.join(import.meta.dirname, '../vendor'),
        sdkPath: path.join(import.meta.dirname, '../public/runtime/wing-sdk.mjs')
      })
    );
  } finally {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
});

function bundle(extra = {}) {
  const files = { ...exported, 'version.txt': strToU8('1') };
  for (const [name, text] of Object.entries(extra)) files[name] = strToU8(text);
  return zipSync(files, { level: 0 });
}

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing 小游戏 '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return { projectId: 'game', outputBaseDir: root, zipBuffer: bundle(), launch: false };
}

// Keep the real ZIP, JSVM and output filesystem. Only the installation and process are simulated.
function tools(t, respond, installed = [wechat, douyin], platform = 'win32') {
  t.mock.property(process, 'platform', platform);
  t.mock.property(process, 'env', { ...process.env, SystemRoot: 'C:\\Windows', ComSpec: 'evil.cmd' });
  const stat = fs.lstatSync;
  const real = fs.realpathSync.native;
  t.mock.method(fs, 'lstatSync', (file, ...args) => {
    if (installed.includes(file)) return { isFile: () => true, nlink: 1 };
    if (/[\\/](?:cli(?:\.bat)?|bytedanceide(?:\.exe)?|抖音开发者工具(?:\.exe)?|DouyinIDE\.exe)$/i.test(file))
      return undefined;
    return stat(file, ...args);
  });
  t.mock.method(fs.realpathSync, 'native', (file, ...args) => (installed.includes(file) ? file : real(file, ...args)));
  return t.mock.method(childProcess, 'spawn', () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = t.mock.fn();
    respond?.(child);
    return child;
  });
}

test('export only refreshes the same directory, removing stale assets but retaining local settings', async t => {
  const options = workspace(t);
  const spawn = tools(t);
  const zipBuffer = bundle({ 'assets/old.png': 'old', 'stale/dir/old.txt': 'stale' });
  const first = await build({ ...options, zipBuffer });
  assert.equal(first.ok, true);
  assert.equal(first.launched, false);
  assert.match(first.message, /导入/);
  const file = name => path.join(first.buildDir, name);
  assert.equal(fs.readFileSync(file('assets/old.png'), 'utf8'), 'old');
  fs.writeFileSync(file('project.private.config.json'), '{"local":true}');
  fs.writeFileSync(file('assets/my notes.txt'), 'keep');
  fs.writeFileSync(file('project.config.json'), '{"setting":{"es6":false}}');
  const next = await build({ ...options, zipBuffer: bundle({ 'version.txt': '2', 'assets/new.png': 'new' }) });
  assert.equal(next.buildDir, first.buildDir);
  assert.equal(fs.existsSync(file('assets/old.png')), false);
  assert.equal(fs.existsSync(file('stale')), false);
  assert.deepEqual(fs.readFileSync(file('project.config.json')), Buffer.from(exported['project.config.json']));
  assert.equal(fs.readFileSync(file('version.txt'), 'utf8'), '2');
  assert.equal(fs.readFileSync(file('assets/new.png'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(file('project.private.config.json'), 'utf8'), '{"local":true}');
  assert.equal(fs.readFileSync(file('assets/my notes.txt'), 'utf8'), 'keep');
  assert.equal(spawn.mock.callCount(), 0);
});

test('a failed publish restores the previous files and permits a retry, including on first export', async t => {
  const options = workspace(t);
  const next = { ...options, zipBuffer: bundle({ 'version.txt': '2', 'more/asset.png': 'ok' }) };
  const rename = fs.renameSync;
  let fail = true;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (fail && (path.basename(to) === 'game.json' || path.basename(to) === 'game-wechat-build')) {
      fail = false;
      throw new Error('file locked');
    }
    return rename(from, to);
  });
  await assert.rejects(build(options), /file locked/);
  const { buildDir } = await build(options);
  fail = true;
  await assert.rejects(build(next), /file locked/);
  assert.equal(fs.readFileSync(path.join(buildDir, 'version.txt'), 'utf8'), '1');
  assert.equal(fs.existsSync(path.join(buildDir, 'more/asset.png')), false);
  assert.equal((await build(next)).buildDir, buildDir);
  assert.deepEqual(fs.readdirSync(options.outputBaseDir), [path.basename(buildDir)]);
});

test('local files cannot be claimed by a new ZIP or removed through a tampered inventory', async t => {
  const options = workspace(t);
  const { buildDir } = await build(options);
  const local = path.join(buildDir, 'mine.txt');
  fs.writeFileSync(local, 'mine');
  await assert.rejects(build({ ...options, zipBuffer: bundle({ 'mine.txt': 'bad' }) }));
  assert.equal(fs.readFileSync(local, 'utf8'), 'mine');
  const marker = path.join(buildDir, '.wing-weapp-build.json');
  const record = JSON.parse(fs.readFileSync(marker, 'utf8'));
  record.files['../other.txt'] = 'invented';
  fs.writeFileSync(marker, JSON.stringify(record));
  await assert.rejects(build(options));
  assert.equal(fs.readFileSync(local, 'utf8'), 'mine');
});

test('failed JSVM preflight neither launches nor publishes over the last working build', async t => {
  const options = workspace(t);
  const spawn = tools(t);
  const { buildDir } = await build(options);
  const game = path.join(buildDir, 'game.js');
  const before = fs.readFileSync(game);
  const result = await build({ ...options, launch: true, zipBuffer: bundle({ 'game.js': 'throw Error("bad boot")' }) });
  assert.equal(result.sandboxReport.ok, false);
  assert.equal(result.ok, false);
  assert.equal(result.launched, false);
  assert.ok(!result.buildDir);
  assert.match(result.message, /预检.*失败|未通过/);
  assert.deepEqual(fs.readFileSync(game), before);
  assert.equal(spawn.mock.callCount(), 0);
});

test('refuse unsafe project names, platforms, ZIP aliases, devices and escapes before extraction', async t => {
  const options = workspace(t);
  for (const projectId of ['..', '../bad', 'x\\bad', 'C:bad', '.', '']) {
    await assert.rejects(build({ ...options, projectId }));
  }
  await assert.rejects(build({ ...options, platform: '../../other' }));
  for (const entry of [
    '../bad',
    '..\\bad',
    '/bad',
    'C:/bad',
    'a//b',
    'a/./b',
    'a./x',
    'b:ads',
    'NUL.png',
    'GAME.js',
    'project.private.config.json',
    '.wing-weapp-build.json'
  ]) {
    await assert.rejects(build({ ...options, zipBuffer: bundle({ [entry]: 'bad' }) }), entry);
  }
  assert.deepEqual(fs.readdirSync(options.outputBaseDir), []);
});

test('an unrelated directory, a junction and a linked subdirectory are never overwritten', async t => {
  const options = workspace(t);
  const dir = path.join(options.outputBaseDir, 'game-wechat-build');
  const other = path.join(options.outputBaseDir, 'other');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'game.js'), 'mine');
  await assert.rejects(build(options));
  fs.renameSync(dir, other);
  fs.symlinkSync(other, dir, 'junction');
  await assert.rejects(build(options));
  fs.unlinkSync(dir);
  await build(options);
  fs.symlinkSync(other, path.join(dir, 'assets'), 'junction');
  await assert.rejects(build({ ...options, zipBuffer: bundle({ 'assets/game.js': 'overwrite' }) }));
  assert.equal(fs.readFileSync(path.join(other, 'game.js'), 'utf8'), 'mine');
  assert.deepEqual(fs.readdirSync(other), ['game.js']);
});

test('untrusted CLI selection never falls back to a different tool or runs a workspace script', async t => {
  const options = workspace(t);
  const spawn = tools(t);
  const script = path.join(options.outputBaseDir, 'cli.bat');
  fs.writeFileSync(script, 'do not run');
  for (const customCliPath of [script, process.execPath, 'cli.bat', douyin, wechat + ' & echo bad']) {
    assert.deepEqual(detect({ wechat: customCliPath }).wechat, { installed: false, cliPath: null });
  }
  const result = await build({ ...options, launch: true, customCliPath: script });
  assert.equal(result.ok, false);
  assert.equal(result.launched, false);
  assert.match(result.message, /手动导入/);
  assert.ok(fs.existsSync(path.join(result.buildDir, 'game.js')));
  assert.equal(spawn.mock.callCount(), 0);
});

test('even an installation-shaped path inside the workspace is ineligible for launch', async t => {
  const options = workspace(t);
  const root = fs.realpathSync.native(options.outputBaseDir);
  const fake = path.win32.join(root, 'Programs', '微信web开发者工具', 'cli.bat');
  const spawn = tools(t, null, [fake]);
  process.env.LOCALAPPDATA = root;
  if (path.sep === '\\') assert.equal(detect({ wechat: fake }).wechat.installed, true);
  const result = await build({ ...options, launch: true, customCliPath: fake });
  assert.equal(result.launched, false);
  assert.equal(result.detected.wechat.installed, false);
  assert.equal(spawn.mock.callCount(), 0);
});

test('an official filename redirected outside its installation is not trusted', t => {
  const spawn = tools(t);
  const real = fs.realpathSync.native;
  t.mock.method(fs.realpathSync, 'native', file => (file === wechat ? 'C:\\Games\\cli.bat' : real(file)));
  assert.equal(detect({ wechat }).wechat.installed, false);
  assert.equal(spawn.mock.callCount(), 0);
});

test('macOS opens the project through the application CLI without a shell', async t => {
  const options = workspace(t);
  const cli = '/Applications/wechatwebdevtools.app/Contents/MacOS/cli';
  const spawn = tools(t, child => queueMicrotask(() => child.emit('close', 0)), [cli], 'darwin');
  const result = await build({ ...options, launch: true });
  assert.equal(result.launched, true);
  const [bin, args, settings] = spawn.mock.calls[0].arguments;
  assert.equal(bin, cli);
  assert.deepEqual(args, ['open', '--project', result.buildDir]);
  assert.equal(settings.cwd, path.posix.dirname(cli));
  assert.ok(!settings.shell);
});

test('without an installed tool, a verified build remains available for manual import', async t => {
  const options = workspace(t);
  const spawn = tools(t, null, []);
  const result = await build({ ...options, launch: true });
  assert.equal(result.ok, true);
  assert.equal(result.launched, false);
  assert.match(result.message, /手动导入/);
  assert.equal(result.detected.wechat.installed, false);
  assert.equal(spawn.mock.callCount(), 0);
});

test('default launch quotes Windows paths with spaces and keeps Douyin on direct argv', async t => {
  const options = workspace(t);
  delete options.launch;
  const spawn = tools(t, child => queueMicrotask(() => child.emit('close', 0)));
  assert.deepEqual(detect().wechat, { installed: true, cliPath: wechat });
  const wx = await build({ ...options, customCliPath: wechat });
  assert.equal(wx.ok, true);
  assert.equal(wx.launched, true);
  const [cmd, args, settings] = spawn.mock.calls[0].arguments;
  assert.equal(cmd, 'C:\\Windows\\System32\\cmd.exe');
  assert.deepEqual(args, ['/d', '/v:off', '/s', '/c', `""${wechat}" open --project "${wx.buildDir}""`]);
  assert.equal(settings.windowsVerbatimArguments, true);
  assert.equal(settings.cwd, path.win32.dirname(wechat));
  assert.ok(!settings.shell);
  const wrongHost = await build({ ...options, platform: 'douyin' });
  assert.equal(wrongHost.ok, false);
  assert.equal(wrongHost.buildDir, null);
  assert.equal(spawn.mock.calls.length, 1);
  t.mock.method(childProcess, 'spawnSync', () => ({
    status: 0,
    stdout: '3DD247E28F08F7E7EC03E81840E277CF110F805267632F89D773B076FF6122D5'
  }));
  spawn.mock.mockImplementationOnce(() => {
    const child = new EventEmitter();
    child.unref = () => {};
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  const dy = await build({ ...options, platform: 'douyin', zipBuffer: douyinZip, launch: true });
  assert.equal(dy.launched, true);
  assert.notEqual(wx.buildDir, dy.buildDir);
  const [exe, argv, direct] = spawn.mock.calls[1].arguments;
  assert.equal(exe, douyin);
  assert.deepEqual(argv, ['bytedanceide:?' + encodeURIComponent('path=' + dy.buildDir + '&project-type=microgame')]);
  assert.equal(dy.importConfirmed, false);
  assert.equal(direct.cwd, path.win32.dirname(douyin));
  assert.ok(!direct.shell);
});

test('shell metacharacters in the workspace path permit manual import only', async t => {
  const options = workspace(t);
  const spawn = tools(t);
  const outputBaseDir = path.join(options.outputBaseDir, 'unsafe & %TEMP%');
  fs.mkdirSync(outputBaseDir);
  const result = await build({ ...options, outputBaseDir, launch: true });
  assert.equal(result.launched, false);
  assert.match(result.message, /手动导入/);
  assert.equal(spawn.mock.callCount(), 0);
});

test('spawn errors and nonzero exits report failure, with a WeChat service port hint', async t => {
  const options = { ...workspace(t), launch: true };
  const spawn = tools(t, child =>
    queueMicrotask(() => {
      child.stderr.emit('data', Buffer.from('service port disabled'));
      child.emit('close', 1);
    })
  );
  const refused = await build(options);
  assert.equal(refused.ok, false);
  assert.equal(refused.launched, false);
  assert.match(refused.message, /服务端口/);
  assert.match(refused.message, /手动导入/);
  spawn.mock.mockImplementation(() => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('error', new Error('not found')));
    return child;
  });
  const missing = await build(options);
  assert.equal(missing.ok, false);
  assert.equal(missing.launched, false);
  assert.match(missing.message, /手动导入/);
  spawn.mock.mockImplementation(() => {
    throw new Error('spawn failed');
  });
  const failed = await build(options);
  assert.equal(failed.ok, false);
  assert.equal(failed.launched, false);
  assert.match(failed.message, /手动导入/);
});

test('a timeout cannot turn into a confirmed launch, even on a late zero exit', async t => {
  const options = workspace(t);
  const spawn = tools(t, child => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    queueMicrotask(() => {
      t.mock.timers.tick(60_000);
      child.emit('close', 0);
    });
  });
  const result = await build({ ...options, launch: true });
  assert.equal(result.ok, false);
  assert.equal(result.launched, false);
  assert.match(result.message, /超时/);
  assert.match(result.message, /手动导入/);
  assert.equal(spawn.mock.calls[0].result.kill.mock.callCount(), 1);
});

test('temporary delivery folders never replace the original workspace exclusion', t => {
  const root = path.resolve(os.tmpdir(), 'wing-exclusion-' + process.pid);
  const tmp = fs.mkdtempSync(root + '-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const prior = process.env.EGRET_WING_HOME;
  t.after(() => {
    if (prior === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = prior;
  });
  process.env.EGRET_WING_HOME = tmp;
  const spawn = tools(t, null, [wechat]);
  const external = path.win32.dirname(wechat);
  fs.writeFileSync(
    path.join(tmp, 'workspace.json'),
    JSON.stringify({ userWorkspaceRoot: tmp, externalProjects: [{ path: external }] })
  );
  assert.equal(detect({ wechat }, path.join(tmp, 'delivery')).wechat.installed, false);
  assert.equal(spawn.mock.callCount(), 0);
});
