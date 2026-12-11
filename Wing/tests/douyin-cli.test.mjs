// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createMcpDispatcher } from '../server/mcp-server.mjs';

const cli = fileURLToPath(new URL('../bin/wing-douyin.mjs', import.meta.url));
const exec = promisify(execFile);
const run = (...args) => exec(process.execPath, [cli, ...args], { timeout: 15000, windowsHide: true });

// Exercise the real CLI against a loopback recorder. Even --open reaches only this stub.
async function wing(t) {
  const requests = [];
  const replies = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    requests.push([req.method, req.url, raw ? JSON.parse(raw) : undefined]);
    const { data, status = 200, headers } = replies.shift() ?? { status: 500 };
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(JSON.stringify(data));
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = String(server.address().port);
  return { requests, replies, port, call: (...args) => run(...args, '--port=' + port) };
}

test('Douyin CLI lists projects, diagnoses, checks by default and requests the IDE only for --open', async t => {
  const { requests, replies, port, call } = await wing(t);
  const game = { id: '小灯 1', title: 'Light' };
  const doctor = { ok: true, installed: true };
  const report = { ok: true, drawCalls: 5 };
  const inspection = { mainBytes: 80 };
  const platform = { hints: [] };
  const build = { ok: true, sandboxReport: report, inspection, platform, buildDir: 'light-douyin-build' };
  replies.push(
    { data: { projects: [{ ...game, revision: 2 }] } },
    { data: doctor },
    { data: { ok: true, report, inspection, platform } },
    { data: { ...build, launched: false } },
    { data: { ...build, launched: true, message: 'opened' } }
  );
  assert.deepEqual(JSON.parse((await call('--list')).stdout), { projects: [game] });
  assert.deepEqual(JSON.parse((await run('--port', port, '--doctor')).stdout), doctor);
  const checked = { project: game.id, ok: true, report, inspection, platform };
  assert.deepEqual(JSON.parse((await call(game.id)).stdout), checked);
  assert.deepEqual(JSON.parse((await call(game.id, '--build')).stdout), {
    ...checked,
    buildDir: build.buildDir,
    launched: false
  });
  assert.deepEqual(JSON.parse((await call(game.id, '--open')).stdout), {
    ...checked,
    buildDir: build.buildDir,
    launched: true,
    message: 'opened'
  });
  const project = '/api/projects/' + encodeURIComponent(game.id);
  assert.deepEqual(requests, [
    ['GET', '/api/bootstrap', undefined],
    ['POST', '/api/devtools/douyin/doctor', {}],
    ['POST', project + '/douyin/verify-weapp', { platform: 'douyin' }],
    ['POST', project + '/douyin/launch-devtools', { platform: 'douyin', launch: false }],
    ['POST', project + '/douyin/launch-devtools', { platform: 'douyin', launch: true }]
  ]);
});

test('Douyin CLI rejects ambiguous or remote actions before sending any request', async t => {
  const { call, requests } = await wing(t);
  assert.match((await run('--help')).stdout, /wing-douyin\.mjs/);
  for (const args of [
    [],
    ['--list', '--open'],
    ['--doctor', 'demo'],
    ['demo', '--build', '--open'],
    ['demo', '--upload'],
    ['demo', '--preview'],
    ['demo', '--publish'],
    ['demo', '--port=4777'],
    ['../demo'],
    ['..'],
    ['a?b'],
    ['a\\b'],
    ['  ']
  ])
    await assert.rejects(call(...args), { code: 2 });
  for (const port of ['0', '65536', 'abc', '']) {
    await assert.rejects(run('demo', '--port=' + port), { code: 2 });
  }
  assert.deepEqual(requests, []);
});

test('Douyin CLI fails on a failed check, a closed IDE, HTTP errors and redirects', async t => {
  const { replies, requests, call } = await wing(t);
  replies.push(
    { data: { ok: false, report: { ok: false } } },
    { data: { ok: true, launched: false, message: 'not installed' } },
    { status: 404, data: { error: 'no such game' } },
    { status: 307, headers: { Location: '/never-follow' } }
  );
  await assert.rejects(call('demo'), error => error.code === 1 && JSON.parse(error.stdout).report.ok === false);
  await assert.rejects(call('demo', '--open'), error => error.code === 1 && JSON.parse(error.stdout).ok === false);
  await assert.rejects(call('absent'), error => error.code === 1 && JSON.parse(error.stderr).error === 'no such game');
  await assert.rejects(call('--doctor'), { code: 1 });
  assert.equal(requests.length, 4);
});

const tool = 'wing_prepare_douyin';
const invoke = (mcp, args) =>
  mcp.handleRpc({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: tool, arguments: args }
  });

test('Douyin MCP advertises only a local check and an explicit build, preserving workspace binding', async () => {
  const calls = [];
  const workspace = {
    prepareDouyinProject(id, options) {
      assert.equal(this, workspace);
      calls.push([id, options]);
      return { ok: !options.build, projectId: id };
    }
  };
  const mcp = createMcpDispatcher({ workspace });
  const listed = await mcp.handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const tools = listed.result.tools.filter(entry => entry.name === tool);
  assert.equal(tools.length, 1);
  assert.match(tools[0].description, /^Checks .*Douyin.*抖音/);
  assert.deepEqual(tools[0].inputSchema, {
    type: 'object',
    properties: { projectId: { type: 'string' }, build: { type: 'boolean' } },
    required: ['projectId'],
    additionalProperties: false
  });
  const checked = await invoke(mcp, { projectId: 'light' });
  assert.equal(checked.result.isError, undefined);
  assert.deepEqual(JSON.parse(checked.result.content[0].text), { ok: true, projectId: 'light' });
  const built = await invoke(mcp, { projectId: 'light', build: true });
  assert.equal(built.result.isError, true);
  assert.deepEqual(calls, [
    ['light', { build: false, launch: false }],
    ['light', { build: true, launch: false }]
  ]);
});

test('Douyin MCP refuses unsupported options and never dispatches to WeChat', async () => {
  const calls = [];
  const mcp = createMcpDispatcher({
    prepareWechatProject: () => calls.push('wechat'),
    prepareDouyinProject: (...args) => {
      calls.push(args);
      return { ok: true };
    }
  });
  for (const args of [
    {},
    { projectId: ' ' },
    { projectId: 1 },
    { projectId: 'light', build: 'true' },
    ...['launch', 'open', 'preview', 'upload', 'publish', 'platform'].map(key => ({ projectId: 'light', [key]: true }))
  ])
    assert.ok((await invoke(mcp, args)).error);
  assert.deepEqual(calls, []);
  assert.ok((await invoke(mcp, { projectId: 'light', build: false })).result);
  assert.deepEqual(calls, [['light', { build: false, launch: false }]]);
  const unmounted = await invoke(createMcpDispatcher({ workspace: {} }), { projectId: 'light' });
  assert.match(unmounted.error.message, /Douyin/);
});

test('external stdio clients can build a local Douyin game without opening an IDE', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-stdio-dy-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
  const id = 'catch-the-moon';
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/games', id), path.join(home, 'projects', id), { recursive: true });
  const rpc = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'wing_prepare_douyin', arguments: { projectId: id, build: true } }
  };
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, '../bin/egret-wing-mcp.mjs')], {
    env: { ...process.env, EGRET_WING_HOME: home },
    input: JSON.stringify(rpc) + '\n',
    encoding: 'utf8',
    windowsHide: true,
    timeout: 90000
  });
  assert.equal(r.status, 0, r.stderr);
  const reply = JSON.parse(r.stdout);
  assert.equal(reply.error, undefined, JSON.stringify(reply.error));
  const result = JSON.parse(reply.result.content[0].text);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.launched, false);
  assert.equal(result.inspection.platform, 'douyin');
  assert.equal(path.basename(result.buildDir), id + '-douyin-build');
  assert.ok(fs.existsSync(path.join(result.buildDir, 'game.js')));
});
