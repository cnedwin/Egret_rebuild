// SPDX-License-Identifier: Apache-2.0
// Compare read-only help with real command admission. An existing output stops every accepted route before export.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { inputFile } from '../../runtime-sdk/project/input-files.mjs';
import { main } from '../../tools/egret.mjs';
import { ENGINE_COMMANDS, EXPORT_TARGETS, engineContext, runEngineCommand } from '../../tools/egret-commands.mjs';
import { createMcpDispatcher } from '../../Wing/server/mcp-server.mjs';

const stop = () => assert.fail('discovery may not load game code, run a delegate or resolve a dependency');
const engine = engineContext({ load: stop, spawnNode: stop, resolvePackage: stop, requireModule: stop });
const help = async (...args) => {
  const reply = await main(['help', '--json', ...args], [], { engine });
  const result = JSON.parse(reply.text);
  assert.equal(result.exitCode, reply.code);
  assert.deepEqual(result.outputs, []);
  return result;
};
function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-discovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), value);
  return dir;
}
const call = (dispatcher, args, name = 'wing_describe_commands') =>
  dispatcher.handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
const read = reply => JSON.parse(reply.result.content[0].text);

// Fail only the checkout import in a child, keeping the real CLI entry, exit status and stdout protocol.
test('broken checkout commands return structured errors for help, api and dev', () => {
  const run = (source, ...args) => {
    const hook = `import { registerHooks } from 'node:module';
      registerHooks({ load(url, context, next) {
        return url.endsWith('/egret-commands.mjs')
          ? { format: 'module', shortCircuit: true, source: ${JSON.stringify(source)} }
          : next(url, context);
      }});`;
    const preload = 'data:text/javascript,' + encodeURIComponent(hook);
    return spawnSync(process.execPath, ['--import', preload, 'tools/egret.mjs', ...args], {
      encoding: 'utf8',
      timeout: 10000
    });
  };
  for (const [source, ...args] of [
    ['export const =', 'help', '--json'],
    ['import "./missing-private-dependency.mjs"', 'help', '--json', '--project', 'Wing/games/five-lanterns'],
    ['export const stale = true', 'api', '--json'],
    ['throw Error("private-path")', 'dev', '--json'],
    ['throw Error("private-path")', 'dev']
  ]) {
    const child = run(source, ...args);
    assert.equal(child.status, 3, child.stderr || String(child.error));
    assert.equal(child.stderr, '');
    const result = JSON.parse(child.stdout);
    assert.equal(result.command, args[0]);
    assert.equal(result.ok, false);
    assert.equal(result.exitCode, 3);
    assert.equal(result.diagnostics[0].code, 'EGRET_CLI_UNAVAILABLE');
    assert.doesNotMatch(child.stdout, /private-path|missing-private-dependency/);
    if (result.command === 'help') {
      assert.deepEqual(result.tools, []);
      assert.match(result.text, /egret\.mjs api /);
    }
    if (result.command === 'dev') assert.equal(child.stdout.trim().split('\n').length, 1);
  }
  assert.equal(run('export const =', 'help').status, 0);
});

test('checkout help retains human usage and describes the same operations and inputs as tools/list', async () => {
  const global = await help();
  assert.equal(global.text, (await main(['help'], [])).text);
  assert.equal(global.schemaVersion, 2);
  assert.equal(global.exports, undefined);
  assert.equal(global.discovery.parameters.project.flag, '--project');
  assert.equal(global.discovery.parameters.target.flag, '--target');
  assert.deepEqual(
    global.globalOptions.map(option => option.flag),
    ['--json', '--detail']
  );
  assert.equal(global.scope, 'checkout-route-only');
  assert.deepEqual(
    global.tools.map(tool => tool.name),
    ENGINE_COMMANDS
  );
  const dispatcher = createMcpDispatcher({});
  const {
    result: { tools }
  } = await dispatcher.handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(read(await call(dispatcher, {})).tools, global.tools);
  assert.deepEqual(
    tools.find(tool => tool.name === global.discovery.mcp.name),
    global.discovery.mcp
  );
  for (const tool of global.tools) {
    assert.ok(tool.operation && tool.description && tool.parameters);
    if (['serve', 'dev', 'api'].includes(tool.name)) assert.equal(tool.mcp, null);
    else
      assert.deepEqual(
        tools.find(item => item.name === tool.mcp.name),
        tool.mcp
      );
  }
  const byName = Object.fromEntries(global.tools.map(tool => [tool.name, tool]));
  assert.equal(byName.api.parameters.project.flag, '--project');
  assert.equal(byName.api.parameters.version.exact, true);
  assert.equal(byName.api.available, true);
  assert.equal(byName.serve.parameters.port.maximum, 65535);
  assert.deepEqual(Object.keys(byName.build.parameters), []);
  assert.equal(byName.doctor.parameters.strict.type, 'boolean');
  const exp = byName.export;
  assert.deepEqual(exp.parameters.target.enum, EXPORT_TARGETS);
  assert.deepEqual(exp.mcp.inputSchema.properties.target.enum, EXPORT_TARGETS);
  assert.equal(exp.parameters.out.required, true);
  assert.equal(exp.parameters.subpackages.repeatable, true);
  assert.equal(exp.parameters.minify.flag, '--no-minify');
  assert.deepEqual(
    exp.routes.android.map(route => route.marker),
    ['project.json']
  );
  assert.deepEqual(
    exp.routes.wechat.map(route => route.projectKind),
    ['wing', 'browser']
  );
});

for (const [files, expected] of [
  [[], []],
  [['wing.project.json'], ['web', 'wechat', 'douyin']],
  [['project.json'], ['android', 'ios', 'harmonyos']],
  [['index.html'], ['wechat']],
  [
    ['project.json', 'index.html'],
    ['wechat', 'android', 'ios', 'harmonyos']
  ],
  [['wing.project.json', 'index.html', 'project.json'], [...EXPORT_TARGETS]]
])
  test('discovery and export agree for ' + (files.join(' + ') || 'an unknown folder'), async t => {
    const dir = folder(t, Object.fromEntries(files.map(name => [name, '{}'])));
    const report = await help('--project', dir);
    assert.deepEqual(report.exports.allowed, expected);
    assert.equal(report.tools, undefined, 'a project query should not repeat the whole catalog');
    assert.equal(report.text, undefined);
    assert.equal(report.scope, 'checkout-route-only');
    assert.equal(report.exitCode, expected.length ? 0 : 3);
    for (const target of EXPORT_TARGETS) {
      const route = report.exports.routes[target];
      const { result } = await runEngineCommand('export', [target, dir, '--out', dir], engine);
      assert.equal(route.available, expected.includes(target));
      if (route.available) {
        assert.equal(result.exitCode, 2);
        assert.match(result.diagnostics[0].message, /must not exist/);
        if (target === 'wechat')
          assert.equal(route.projectKind, files.includes('wing.project.json') ? 'wing' : 'browser');
      } else {
        assert.equal(result.exitCode, 3);
        assert.equal(route.code, 'EGRET_CLI_UNAVAILABLE');
        assert.deepEqual(result.diagnostics[0].requiredMarkers, route.requiredMarkers);
        assert.equal(result.diagnostics[0].next, route.next);
        assert.ok(route.next);
      }
    }
    assert.deepEqual(fs.readdirSync(dir).sort(), files.slice().sort());
  });

test('Wing clients can refuse each native target without an output or a writable workspace', async () => {
  const dir = path.resolve('Wing/games/five-lanterns');
  const dispatcher = createMcpDispatcher({
    workspace: {
      requireProject: id => {
        assert.equal(id, 'five-lanterns');
        return { dir };
      }
    },
    ensureWritableTarget: stop
  });
  for (const target of ['android', 'ios', 'harmonyos']) {
    const args = { projectId: 'five-lanterns', target };
    const reply = await call(dispatcher, args);
    assert.equal(reply.result.isError, true);
    const cli = await help('--project', dir, '--target', target);
    assert.equal(cli.exitCode, 3);
    assert.deepEqual(read(reply).exports, cli.exports);
    assert.deepEqual(Object.keys(cli.exports.routes), [target]);
    const route = cli.exports.routes[target];
    assert.equal(route.detectedKind, 'wing');
    assert.deepEqual(route.requiredMarkers, ['project.json']);
    assert.equal(route.next, 'use-portable-rsdk-project');
    const exported = read(await call(dispatcher, { ...args, out: dir }, 'wing_export_project'));
    assert.deepEqual(exported.diagnostics, cli.diagnostics);
  }
  const okReply = await call(dispatcher, { projectId: 'five-lanterns', target: 'wechat' });
  assert.equal(okReply.result.isError, undefined);
  assert.deepEqual(read(okReply), await help('--project', dir, '--target', 'wechat'));
  for (const target of ['constructor', '__proto__', {}, null]) {
    const bad = await call(dispatcher, { projectId: 'five-lanterns', target });
    assert.equal(bad.result.isError, true);
    assert.equal(read(bad).exitCode, 2);
  }
  const noCheckout = createMcpDispatcher({ loadEngineCommands: async () => null });
  assert.equal((await call(noCheckout, {})).error.data.code, 'EGRET_CLI_CHECKOUT_REQUIRED');
  for (const args of [
    { target: 'android' },
    { projectId: '' },
    { folder: dir },
    { projectId: 'five-lanterns', out: dir }
  ]) {
    assert.equal((await call(dispatcher, args)).error.data.code, 'EGRET_CLI_USAGE');
  }
});

test('bad inputs, invalid markers and missing delegates never become positive answers', async t => {
  const dir = folder(t, { 'index.html': '<html>' });
  for (const bad of ['__proto__', 'constructor', 'toString', 'steam'])
    assert.equal((await help('--project', dir, '--target', bad)).exitCode, 2);
  for (const args of [
    ['--project'],
    ['--project', dir, '--project', dir],
    ['--project', path.join(dir, 'absent')],
    ['--project', path.join(dir, 'index.html')],
    ['--out', dir]
  ])
    assert.equal((await help(...args)).exitCode, 2);
  const marker = path.join(dir, 'wing.project.json');
  fs.mkdirSync(marker);
  for (const bad of [null, '{', '[]', 'null', 'true']) {
    if (bad !== null) {
      fs.rmSync(marker, { recursive: true });
      fs.writeFileSync(marker, bad);
    }
    const report = await help('--project', dir, '--target', 'wechat');
    assert.equal(report.exitCode, 3);
    assert.equal(report.exports.routes.wechat.reason, 'invalid-marker');
    const { result } = await runEngineCommand('export', ['wechat', dir, '--out', dir], engine);
    assert.deepEqual(result.diagnostics, report.diagnostics);
  }
  fs.mkdirSync(path.join(dir, 'project.json'));
  assert.equal((await help('--project', dir, '--target', 'android')).exports.routes.android.reason, 'invalid-marker');
  const root = folder(t);
  const response = await main(['help', '--json', '--project', dir, '--target', 'wechat'], [], {
    engine: { ...engine, root }
  });
  assert.equal(JSON.parse(response.text).exports.routes.wechat.reason, 'invalid-marker');
  fs.rmSync(marker);
  const bare = JSON.parse(
    (await main(['help', '--json', '--project', dir, '--target', 'wechat'], [], { engine: { ...engine, root } })).text
  );
  assert.equal(bare.exports.routes.wechat.reason, 'missing-delegate');
  assert.equal(bare.exitCode, 3);
});

test('native discovery and execution require the exact RSDK manifest spelling on every filesystem', async t => {
  const dir = folder(t, { 'PROJECT.JSON': '{}', 'wing.project.json': '{"id":"game"}' });
  await assert.rejects(inputFile(dir, 'project.json'), /Missing project file/);
  for (const target of ['android', 'ios', 'harmonyos']) {
    const report = await help('--project', dir, '--target', target);
    const { result } = await runEngineCommand('export', [target, dir, '--out', dir], engine);
    assert.equal(report.exitCode, 3, target);
    assert.equal(result.exitCode, 3, target);
    assert.deepEqual(report.exports.allowed, []);
    assert.deepEqual(report.exports.routes[target].requiredMarkers, ['project.json']);
    assert.deepEqual(result.diagnostics, report.diagnostics);
  }
  fs.renameSync(path.join(dir, 'PROJECT.JSON'), path.join(dir, 'temp.json'));
  fs.renameSync(path.join(dir, 'temp.json'), path.join(dir, 'project.json'));
  await inputFile(dir, 'project.json');
  assert.deepEqual((await help('--project', dir)).exports.allowed, EXPORT_TARGETS);
});

test('a second request rechecks the marker and rejects a link even when its destination exists', async t => {
  const dir = folder(t, { 'project.json': '{}' });
  const target = 'android';
  const args = ['--project', dir, '--target', target];
  assert.deepEqual((await help(...args)).exports.allowed, [target]);
  const file = path.join(dir, 'project.json');
  const destination = folder(t, { 'outside.json': '{}' });
  fs.unlinkSync(file);
  if (process.platform === 'win32') fs.symlinkSync(destination, file, 'junction');
  else fs.symlinkSync(path.join(destination, 'outside.json'), file);
  const { result } = await runEngineCommand('export', [target, dir, '--out', dir], engine);
  assert.equal(result.diagnostics[0].reason, 'invalid-marker');
  assert.equal((await help(...args)).exports.routes.android.reason, 'invalid-marker');
});

test('an incomplete checkout distinguishes missing delegates from an unbuilt example server', async t => {
  const root = folder(t);
  fs.mkdirSync(path.join(root, 'tools'));
  fs.writeFileSync(path.join(root, 'tools', 'serve-example.mjs'), 'throw Error("never imported")');
  const { text } = await main(['help', '--json'], [], { engine: { ...engine, root } });
  const tools = JSON.parse(text).tools;
  const serve = tools.find(tool => tool.name === 'serve');
  assert.equal(serve.available, false);
  assert.equal(serve.next, 'build-engine');
  assert.equal(serve.code, 'EGRET_CLI_PREREQUISITE_MISSING');
  for (const tool of tools.filter(tool => ['doctor', 'build'].includes(tool.name))) {
    assert.equal(tool.code, 'EGRET_CLI_UNAVAILABLE');
    assert.equal(tool.next, 'restore-checkout');
    const { result } = await runEngineCommand(tool.name, [], { ...engine, root });
    assert.equal(result.diagnostics[0].code, tool.code);
  }
});

test('every bundled Wing game has only the three Wing routes', async () => {
  const games = fs.readdirSync('Wing/games', { withFileTypes: true }).filter(entry => entry.isDirectory());
  assert.ok(games.length > 0);
  for (const game of games) {
    const report = await help('--project', path.join('Wing/games', game.name));
    assert.deepEqual(report.exports.allowed, ['web', 'wechat', 'douyin'], game.name);
  }
});
