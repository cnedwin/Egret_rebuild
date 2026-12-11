// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { wechatArchive } from '../server/weapp-delivery.mjs';
import { inspectWechatExport } from '../server/weapp-inspection.mjs';
import { requestWechatOutput } from '../server/weapp-output.mjs';
import { connectWechatPlatform } from '../server/weapp-platform.mjs';
import { createMcpDispatcher } from '../server/mcp-server.mjs';

const root = path.resolve(import.meta.dirname, '..');
const appid = 'wx' + '0'.repeat(16);
const json = value => strToU8(JSON.stringify(value));
const scan = files => inspectWechatExport(zipSync(files, { level: 0 }), { delivery: true });

test('file planning distinguishes shared and independent packages, disallowed files and ID format', () => {
  const files = {
    'project.config.json': json({ compileType: 'game', appid }),
    'game.js': strToU8('// local fixture'),
    'game.json': json({ subpackages: [{ root: 'ordinary' }, { root: 'isolated', independent: true }] }),
    'ordinary/game.js': strToU8(''),
    'isolated/game.js': strToU8(''),
    'ordinary/test.bin': new Uint8Array(4 * 1048576 + 1),
    'isolated/test.bin': new Uint8Array(4 * 1048576 + 1)
  };
  const result = scan(files);
  assert.deepEqual(
    result.findings.map(x => [x.code, x.detail]),
    [['INDEPENDENT_SIZE', 'isolated/']]
  );
  assert.equal(result.canRequestPreview, true);
  assert.equal(JSON.stringify(result).includes(appid), false);
  const changed = scan({
    ...files,
    'ordinary/picture.webp': strToU8('unsupported'),
    'project.config.json': json({ compileType: 'game', appid: 'touristappid' })
  });
  assert.deepEqual(
    changed.findings
      .filter(x => x.severity === 'block')
      .map(x => x.code)
      .sort(),
    ['APP_ID', 'UPLOAD_TYPE']
  );
  assert.equal(changed.canRequestPreview, false);
});

test('upload binds the game, bytes, version, description and destination without sending a dry run', async () => {
  const projectId = 'catch-the-moon';
  const files = unzipSync(
    await wechatArchive({
      projectDir: path.join(root, 'tests/fixtures/games', projectId),
      sdkPath: path.join(root, 'public/runtime/wing-sdk.mjs'),
      vendorDir: path.join(root, 'vendor')
    })
  );
  const project = JSON.parse(strFromU8(files['project.config.json']));
  files['project.config.json'] = json({ ...project, appid });
  const input = {
    action: 'upload',
    projectId,
    version: '1.2.3',
    description: 'Local build',
    bytes: zipSync(files, { level: 0 })
  };
  const calls = [];
  const send = async request => {
    calls.push(request);
    assert.ok(fs.existsSync(path.join(request.buildDir, 'game.js')));
    assert.ok(!fs.existsSync(path.join(request.buildDir, 'project.private.config.json')));
    return { ok: true, code: 'OK' };
  };
  const dry = await requestWechatOutput(input, send);
  assert.equal(dry.dryRun, true, JSON.stringify(dry));
  assert.equal(calls.length, 0);
  const confirmed = { ...input, confirm: dry.approval };
  const other = json({ ...project, appid: 'wx' + '1'.repeat(16) });
  for (const patch of [
    { projectId: 'other' },
    { version: '1.2.4' },
    { description: 'Different' },
    { bytes: zipSync({ ...files, 'project.config.json': other }) },
    { bytes: zipSync({ ...files, 'game.js': strToU8('// changed') }) }
  ]) {
    assert.equal((await requestWechatOutput({ ...confirmed, ...patch }, send)).code, 'EXPORT_CHANGED');
  }
  await assert.rejects(requestWechatOutput({ ...input, description: '%ENV%' }, send));
  assert.equal(calls.length, 0);
  const sent = await requestWechatOutput(
    { ...confirmed, bytes: zipSync(files, { mtime: new Date(2020, 1, 1) }) },
    send
  );
  assert.equal(sent.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, 'upload');
  assert.equal(fs.existsSync(calls[0].workspace), false);
});

test('only project checks and local builds are available from MCP', async () => {
  const calls = [];
  const server = createMcpDispatcher({
    prepareWechatProject: async (...args) => {
      calls.push(args);
      return { ok: true };
    }
  });
  const call = args =>
    server.handleRpc({
      id: 1,
      method: 'tools/call',
      params: { name: 'wing_prepare_wechat', arguments: { projectId: 'light', ...args } }
    });
  assert.ok((await call({ upload: true })).error);
  assert.ok((await call({ launch: true })).error);
  assert.ok((await call({ build: true })).result);
  assert.deepEqual(calls, [['light', { build: true, launch: false }]]);
  for (const args of [
    ['--list', '--preview'],
    ['game', '--open', '--upload'],
    ['game', '--upload'],
    ['game', '--preview', '--confirm=bad']
  ]) {
    const proc = spawnSync(process.execPath, [path.join(root, 'bin/wing-wechat.mjs'), ...args]);
    assert.equal(proc.status, 2);
  }
});

test('background cancels active input and only resumes its own pause', () => {
  let hide, show, share, vibration;
  const wx = {
    onHide: fn => {
      hide = fn;
    },
    onShow: fn => {
      show = fn;
    },
    onShareAppMessage: fn => {
      share = fn;
    },
    vibrateShort: opts => {
      vibration = opts.type;
    }
  };
  class Pointer extends Event {
    constructor(type, init) {
      super(type);
      Object.assign(this, { pointerId: init.pointerId });
    }
  }
  const view = new EventTarget(),
    doc = new EventTarget(),
    canvas = new EventTarget();
  const host = {
    window: view,
    document: doc,
    navigator: {},
    Event,
    PointerEvent: Pointer,
    __WING_WEAPP_MAIN_CANVAS__: canvas
  };
  const pauses = [],
    cancelled = [];
  const runtime = { pausedByStudio: false };
  view.__wingController = {
    runtime,
    setPaused: v => {
      runtime.pausedByStudio = v;
      pauses.push(v);
    }
  };
  connectWechatPlatform(wx, host, 'Light');
  canvas.addEventListener('pointercancel', e => cancelled.push(e.pointerId));
  canvas.dispatchEvent(new Pointer('pointerdown', { pointerId: 4 }));
  hide();
  hide();
  assert.equal(doc.visibilityState, 'hidden');
  show();
  show();
  assert.deepEqual(cancelled, [4]);
  assert.deepEqual(pauses, [true, false]);
  runtime.pausedByStudio = true;
  hide();
  show();
  assert.deepEqual(pauses, [true, false]);
  runtime.pausedByStudio = false;
  delete view.__wingController;
  hide();
  view.__wingController = {
    runtime,
    setPaused: v => {
      runtime.pausedByStudio = v;
      pauses.push(v);
    }
  };
  host.__WING_WECHAT_READY__();
  show();
  assert.deepEqual(pauses, [true, false, true, false]);
  assert.equal(share().title, 'Light');
  host.navigator.vibrate(50);
  assert.equal(vibration, 'medium');
});

test('stdio MCP prepares the same local build without a running workbench', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-stdio-wx-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const projectId = 'stdio-light';
  fs.cpSync(path.join(root, 'tests/fixtures/games/catch-the-moon'), path.join(home, 'projects', projectId), {
    recursive: true
  });
  const meta = path.join(home, 'projects', projectId, 'wing.project.json');
  fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(fs.readFileSync(meta)), id: projectId }));
  const child = spawnSync(process.execPath, [path.join(root, 'bin/egret-wing-mcp.mjs')], {
    encoding: 'utf8',
    timeout: 85000,
    env: { ...process.env, EGRET_WING_HOME: home },
    input:
      JSON.stringify({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'wing_prepare_wechat', arguments: { projectId, build: true } }
      }) + '\n'
  });
  assert.equal(child.status, 0, child.stderr || String(child.error));
  const response = JSON.parse(child.stdout);
  assert.equal(response.error, undefined, child.stdout);
  const report = JSON.parse(response.result.content[0].text);
  assert.equal(report.ok, true, child.stdout);
  assert.equal(report.launched, false);
  assert.ok(fs.existsSync(path.join(report.buildDir, 'game.js')));
});
