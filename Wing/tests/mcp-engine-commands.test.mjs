// SPDX-License-Identifier: Apache-2.0
// The MCP server's build, export and doctor tools call the functions of the engine's `egret` command
// (tools/egret-commands.mjs, in the checkout this Wing sits in) and answer with the same result object the command
// prints with --json, its details left out unless the client asks for them. These cases hold which function each tool
// reaches and with what, how a failed result and a missing checkout reach the client, and that the tool descriptions
// no longer name an engine release. Only the dispatcher is loaded: no Wing server, workspace or AI runs, and no
// delegate of the command is reached.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WING_MCP_TOOLS, createMcpDispatcher, engineCommandsFile } from '../server/mcp-server.mjs';

const SERVER = fileURLToPath(new URL('../server/mcp-server.mjs', import.meta.url));
const CHECKOUT = path.resolve(path.dirname(SERVER), '..', '..');
const call = (mcp, name, args = {}) =>
  mcp.handleRpc({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } });
const answer = reply => JSON.parse(reply.result.content[0].text);

/** A dispatcher whose workspace knows each project by id, under `games`, with the engine command module given. */
function dispatcher(games, loadEngineCommands) {
  return createMcpDispatcher({
    workspace: {
      requireProject: id => {
        const dir = path.join(games, id);
        if (!fs.existsSync(dir)) throw Object.assign(new Error('no project ' + id), { code: 'PROJECT_NOT_FOUND' });
        return { id, dir };
      }
    },
    ensureWritableTarget: () => {
      throw new Error('not written here');
    },
    memory: {},
    orchestrator: {},
    loadEngineCommands
  });
}

// Break caught: a tool missing from the list a client reads, or a description that still names an old engine release.
test('the MCP tools list build, export and doctor, and no description names an engine release', async () => {
  const names = WING_MCP_TOOLS.map(tool => tool.name);
  for (const name of ['wing_build_engine', 'wing_export_project', 'wing_doctor']) assert.ok(names.includes(name), name);
  for (const tool of WING_MCP_TOOLS) assert.doesNotMatch(tool.description, /7\.\d+\.\d+/, tool.name);
  const exporting = WING_MCP_TOOLS.find(tool => tool.name === 'wing_export_project');
  assert.deepEqual(exporting.inputSchema.required, ['projectId', 'target', 'out']);
  assert.deepEqual(exporting.inputSchema.properties.target.enum, [
    'web',
    'wechat',
    'douyin',
    'android',
    'ios',
    'harmonyos'
  ]);
  const listed = await dispatcher(os.tmpdir(), async () => null).handleRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list'
  });
  assert.deepEqual(
    listed.result.tools.map(tool => tool.name),
    names
  );
});

// Break caught: a tool reaching another function than the command's, with other arguments, or a failed result
// reaching the client as a success.
test('build, export and doctor call the functions of the egret command and return its result object', async () => {
  const games = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mcp-engine-'));
  try {
    fs.mkdirSync(path.join(games, 'lantern'));
    const seen = [];
    let ok = true;
    const result = command => ({ schemaVersion: 2, command, ok, exitCode: ok ? 0 : 1, outputs: [], diagnostics: [] });
    const commands = {
      build: async (options, ...rest) => (seen.push(['build', options, rest.length]), result('build')),
      exportProject: async (options, ...rest) => (seen.push(['export', options, rest.length]), result('export')),
      doctor: async (options, ...rest) => (seen.push(['doctor', options, rest.length]), result('doctor'))
    };
    const mcp = dispatcher(games, async () => commands);
    const out = path.join(games, 'exports', 'lantern-wechat');
    const exported = await call(mcp, 'wing_export_project', { projectId: 'lantern', target: 'wechat', out });
    assert.deepEqual(answer(exported), result('export'));
    assert.equal(exported.result.isError, undefined);
    assert.deepEqual(answer(await call(mcp, 'wing_build_engine')), result('build'));
    assert.deepEqual(answer(await call(mcp, 'wing_doctor', { strict: true })), result('doctor'));
    assert.deepEqual(seen, [
      ['export', { target: 'wechat', project: path.join(games, 'lantern'), out }, 0],
      ['build', {}, 0],
      ['doctor', { strict: true, preinstall: false }, 0]
    ]);
    ok = false;
    const failed = await call(mcp, 'wing_build_engine');
    assert.equal(failed.result.isError, true);
    assert.equal(answer(failed).exitCode, 1);
    // An output path the server would resolve against its own folder, or a project it does not know, is refused.
    const relative = await call(mcp, 'wing_export_project', { projectId: 'lantern', target: 'web', out: 'exports' });
    assert.match(relative.error.message, /absolute/);
    const unknown = await call(mcp, 'wing_export_project', { projectId: 'nobody', target: 'web', out });
    assert.equal(unknown.error.data.code, 'PROJECT_NOT_FOUND');
    assert.equal(seen.length, 4, 'neither refusal reached the command');
  } finally {
    fs.rmSync(games, { recursive: true, force: true });
  }
});

// Break caught: a tool answering with the delegate's whole report, which `egret <command> --json` leaves out unless
// --detail asks for it, a detail the client asked for left out, or a failed build's output, held nowhere else, dropped.
test('the engine tools leave details out as the command does, unless the client asks for detail', async () => {
  const games = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mcp-detail-'));
  try {
    fs.mkdirSync(path.join(games, 'lantern'));
    // The command's own function, as the checkout gives it beside build, exportProject and doctor.
    const { compactResult } = await import(pathToFileURL(path.join(CHECKOUT, 'tools', 'egret-commands.mjs')).href);
    const full = command => ({
      schemaVersion: 2,
      command,
      ok: true,
      exitCode: 0,
      outputs: [],
      diagnostics: [],
      details: { stdout: 'built '.repeat(200) }
    });
    const commands = {
      build: async () => full('build'),
      exportProject: async () => full('export'),
      doctor: async () => full('doctor'),
      compactResult
    };
    const mcp = dispatcher(games, async () => commands);
    const out = path.join(games, 'exports');
    for (const [name, args, command] of [
      ['wing_build_engine', {}, 'build'],
      ['wing_doctor', {}, 'doctor'],
      ['wing_export_project', { projectId: 'lantern', target: 'web', out }, 'export']
    ]) {
      const { details, ...rest } = full(command);
      assert.equal(details.stdout.length, 1200);
      assert.deepEqual(answer(await call(mcp, name, args)), {
        ...rest,
        omitted: { fields: ['details'], flag: '--detail' }
      });
      assert.deepEqual(answer(await call(mcp, name, { ...args, detail: true })), full(command), name);
    }
    const failed = {
      ...full('build'),
      ok: false,
      exitCode: 1,
      diagnostics: [{ severity: 'error', code: 'EGRET_CLI_DELEGATE_FAILED', message: 'tools/build.mjs exited with 1.' }]
    };
    commands.build = async () => failed;
    const reply = await call(mcp, 'wing_build_engine');
    assert.equal(reply.result.isError, true);
    assert.deepEqual(answer(reply), failed);
  } finally {
    fs.rmSync(games, { recursive: true, force: true });
  }
});

const checkoutNames = ['wing_describe_commands', 'wing_build_engine', 'wing_export_project', 'wing_doctor'];

async function checkFallback(server, code) {
  const loaded = await import(pathToFileURL(server).href);
  const mcp = loaded.createMcpDispatcher({ workspace: { listCatalog: () => ({ allProjects: [{ id: 'local' }] }) } });
  const listed = await mcp.handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(answer(await call(mcp, 'wing_list_projects')).projects, [{ id: 'local' }]);
  for (const name of checkoutNames) {
    const tool = listed.result.tools.find(item => item.name === name);
    assert.ok(tool, name);
    assert.match(tool.description, code === 'EGRET_CLI_UNAVAILABLE' ? /unavailable/i : /checkout/i);
    const reply = await call(mcp, name, {});
    assert.equal(reply.error?.data?.code, code, name);
  }
}

// Break caught: the tools answering for a checkout that is not there, or importing a file that only looks like the
// command's from beside a copy of Wing.
test('without the checkout Wing sits in, the tools say so with EGRET_CLI_CHECKOUT_REQUIRED', async () => {
  assert.equal(engineCommandsFile(), path.join(CHECKOUT, 'tools', 'egret-commands.mjs'));
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mcp-copy-'));
  try {
    // A packaged Wing holds server/ directly in its own folder (scripts/build-desktop.mjs); beside it here are a file
    // named like the command and another Wing in the layout of a checkout.
    fs.mkdirSync(path.join(elsewhere, 'tools'));
    fs.writeFileSync(path.join(elsewhere, 'tools', 'egret-commands.mjs'), 'throw new Error("never imported");\n');
    for (const dir of [path.join(elsewhere, 'app', 'server'), path.join(elsewhere, 'Wing', 'server')]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(SERVER, path.join(dir, 'mcp-server.mjs'));
    }
    assert.equal(engineCommandsFile(path.join(elsewhere, 'app', 'server', 'mcp-server.mjs')), undefined);
    const detached = dispatcher(elsewhere, async () => null);
    for (const name of checkoutNames)
      assert.equal((await call(detached, name)).error.data.code, 'EGRET_CLI_CHECKOUT_REQUIRED', name);
    await checkFallback(path.join(elsewhere, 'app', 'server', 'mcp-server.mjs'), 'EGRET_CLI_CHECKOUT_REQUIRED');
  } finally {
    fs.rmSync(elsewhere, { recursive: true, force: true });
  }
});

// Import the actual dispatcher in a partial checkout. A broken optional component cannot take down local tools.
for (const broken of ['missing dependency', 'syntax error', 'incomplete exports']) {
  test('MCP initializes without the checkout command component: ' + broken, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mcp-broken-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const server = path.join(dir, 'Wing', 'server', 'mcp-server.mjs');
    const commands = path.join(dir, 'tools', 'egret-commands.mjs');
    fs.mkdirSync(path.dirname(server), { recursive: true });
    fs.mkdirSync(path.dirname(commands));
    fs.copyFileSync(SERVER, server);
    if (broken === 'missing dependency') fs.copyFileSync(path.join(CHECKOUT, 'tools', 'egret-commands.mjs'), commands);
    else
      fs.writeFileSync(
        commands,
        broken === 'syntax error' ? 'export const = ;' : 'export const WING_COMMAND_TOOLS = {};'
      );
    await checkFallback(server, 'EGRET_CLI_UNAVAILABLE');
  });
}

// Break caught: on Windows, and on a Mac's default disk, Wing started through its folder spelled in other letter case
// (node c:\src\egret\wing\bin\egret-wing-mcp.mjs) telling the client that it runs from no checkout.
test('the checkout is found when the path to Wing is spelled in other letter case', t => {
  const spelled = path.join(CHECKOUT, 'wING', 'SERVER', 'mcp-server.mjs');
  if (!fs.existsSync(spelled)) return t.skip('this file system tells letter case apart');
  const found = engineCommandsFile(spelled);
  assert.notEqual(found, undefined);
  const file = path.join(CHECKOUT, 'tools', 'egret-commands.mjs');
  assert.equal(fs.realpathSync.native(found), fs.realpathSync.native(file));
});

// Break caught: the server's export disagreeing with the command's, which it must not re-implement.
test('in this checkout the export tool gives the command own refusals for a Wing project', async () => {
  const games = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mcp-real-'));
  try {
    fs.mkdirSync(path.join(games, 'lantern'));
    fs.writeFileSync(path.join(games, 'lantern', 'wing.project.json'), JSON.stringify({ id: 'lantern' }));
    const mcp = dispatcher(games, undefined);
    const out = path.join(games, 'never');
    const native = await call(mcp, 'wing_export_project', { projectId: 'lantern', target: 'android', out });
    assert.equal(native.result.isError, true);
    const result = answer(native);
    assert.equal(result.command, 'export');
    assert.equal(result.exitCode, 3);
    assert.equal(result.diagnostics[0].code, 'EGRET_CLI_UNAVAILABLE');
    assert.match(result.diagnostics[0].message, /android export takes a portable native \(RSDK\) project/);
    const steam = answer(await call(mcp, 'wing_export_project', { projectId: 'lantern', target: 'steam', out }));
    assert.equal(steam.exitCode, 2);
    assert.equal(fs.existsSync(out), false);
  } finally {
    fs.rmSync(games, { recursive: true, force: true });
  }
});
