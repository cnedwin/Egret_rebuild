// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { unzipSync } from 'fflate';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import WebSocket from 'ws';
import { MemoryEngine } from '../server/memory-engine.mjs';
import { startPreview } from '../server/play-preview.mjs';
import { restoreHistory } from '../server/project/history.mjs';
import { WorkspaceManager } from '../server/workspace-manager.mjs';
import { createMcpDispatcher } from '../server/mcp-server.mjs';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

function seedProject(dir, id) {
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id, title: id, revision: 1 }));
  fs.writeFileSync(path.join(dir, 'game.mjs'), 'export const original = true;');
  fs.writeFileSync(path.join(dir, 'tuning.json'), JSON.stringify({ parameters: [{ key: 'speed', value: 2 }] }));
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({ slots: [{ id: 'hero', url: '/games-live/' + id + '/assets/sprite.png' }] })
  );
  fs.writeFileSync(path.join(dir, 'assets', 'sprite.png'), Buffer.from([17, 23, 197]));
}

function tree(dir) {
  return Object.fromEntries(
    fs.readdirSync(dir, { withFileTypes: true }).map(entry => {
      const file = path.join(dir, entry.name);
      return [entry.name, entry.isDirectory() ? tree(file) : fs.readFileSync(file)];
    })
  );
}

// An isolated copy of the stdio entry uses its normal installation-relative games directory.
function stdioClient(root) {
  const bin = path.join(root, 'bin', 'egret-wing-mcp.mjs');
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.copyFileSync(path.join(ROOT_DIR, 'bin', 'egret-wing-mcp.mjs'), bin);
  fs.cpSync(path.join(ROOT_DIR, 'server'), path.join(root, 'server'), { recursive: true });
  fs.symlinkSync(fs.realpathSync(path.join(ROOT_DIR, 'node_modules')), path.join(root, 'node_modules'), 'junction');
  return rpc => {
    const child = spawnSync(process.execPath, [bin], {
      input: JSON.stringify(rpc) + '\n',
      encoding: 'utf8',
      timeout: 10000
    });
    assert.equal(child.status, 0, child.stderr || String(child.error));
    return JSON.parse(child.stdout);
  };
}

function workspaceFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-marker-'));
  const prev = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(root, 'home');
  t.after(() => {
    if (prev === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = prev;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const workspace = new WorkspaceManager({ templatesRoot: path.join(root, 'templates') });
  return { root, workspace };
}

test('workspace refuses project directory links before MCP reads, export or template writes', async t => {
  const { root, workspace } = workspaceFixture(t);
  const id = 'five-lanterns';
  const template = path.join(workspace.templatesRoot, id);
  seedProject(template, id);
  const before = tree(template);
  assert.equal(workspace.requireProject(id).isTemplate, true);
  const alias = path.join(workspace.getUserWorkspaceRoot(), id);
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(template, alias, linkType);
  const dispatcher = createMcpDispatcher({ workspace });
  const out = path.join(root, 'never');
  const rejected = { code: 'WING_INVALID_PROJECT_MARKER' };
  assert.throws(() => workspace.ensureWritableTarget(id), rejected);
  assert.throws(() => workspace.resolveProjectDir(id), rejected);
  assert.deepEqual(workspace.listCatalog().userProjects, []);
  for (const name of ['wing_describe_commands', 'wing_export_project']) {
    const args = { projectId: id, target: 'web', ...(name === 'wing_export_project' ? { out } : {}) };
    const reply = await dispatcher.handleRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args }
    });
    assert.equal(reply.error?.data?.code, rejected.code);
  }
  assert.equal(fs.existsSync(out), false);
  assert.deepEqual(tree(template), before);
  fs.unlinkSync(alias);
  fs.symlinkSync(path.join(root, 'missing'), alias, linkType);
  assert.throws(() => workspace.requireProject(id), rejected, 'a dangling link must not select the template');
  const outside = path.join(root, 'outside');
  seedProject(outside, 'mounted');
  fs.symlinkSync(outside, path.join(workspace.templatesRoot, 'mounted'), linkType);
  assert.throws(() => workspace.requireProject('mounted'), rejected);
  workspace.saveConfig({ ...workspace.getConfig(), externalProjects: [{ id: 'mounted', path: outside }] });
  assert.equal(workspace.requireProject('mounted').storageSource, 'external');
});

// The real workspace checks identity before handing a folder to the command. Non-files must fail before JSON I/O.
test('workspace rejects non-file Wing manifests before discovery and export, preserving ID checks', async t => {
  const { root, workspace } = workspaceFixture(t);
  const projectId = 'sample';
  const dir = path.join(workspace.getUserWorkspaceRoot(), projectId);
  seedProject(dir, projectId);
  const marker = path.join(dir, 'wing.project.json');
  fs.writeFileSync(path.join(dir, 'PROJECT.JSON'), '{}');
  seedProject(path.join(workspace.templatesRoot, projectId), projectId);
  const out = path.join(root, 'never');
  const dispatcher = createMcpDispatcher({ workspace });
  const invoke = name =>
    dispatcher.handleRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { projectId, target: 'android', ...(name === 'wing_export_project' ? { out } : {}) } }
    });
  const names = ['wing_describe_commands', 'wing_export_project'];
  for (const name of names) {
    const reply = await invoke(name);
    assert.equal(JSON.parse(reply.result.content[0].text).diagnostics[0].next, 'use-portable-rsdk-project');
  }
  fs.writeFileSync(marker, '{"id":"someone-else"}');
  for (const name of names) assert.match((await invoke(name)).error.message, /sample/);
  const refuse = async () => {
    assert.throws(() => workspace.requireProject(projectId), { code: 'WING_INVALID_PROJECT_MARKER' });
    for (const name of names) assert.equal((await invoke(name)).error?.data?.code, 'WING_INVALID_PROJECT_MARKER', name);
  };
  fs.unlinkSync(marker);
  fs.mkdirSync(marker);
  await refuse();
  fs.rmdirSync(marker);
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  const target = path.join(outside, 'external.json');
  fs.writeFileSync(target, JSON.stringify({ id: projectId }));
  try {
    fs.symlinkSync(target, marker, 'file');
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    fs.symlinkSync(outside, marker, 'junction');
  }
  await refuse();
  // A broken personal marker cannot authorize the template with the same ID.
  fs.renameSync(outside, path.join(root, 'moved'));
  assert.equal(fs.existsSync(marker), false);
  await refuse();
  assert.equal(fs.existsSync(out), false);
});

for (const transport of ['HTTP', 'stdio']) {
  test(`MCP ${transport} uses workspace targets for reads, forked writes and registered projects`, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mcp-workspace-'));
    const previousHome = process.env.EGRET_WING_HOME;
    const home = path.join(root, 'home');
    process.env.EGRET_WING_HOME = home;
    let app;
    let socket;
    try {
      const games = path.join(root, 'games');
      // A small project under an official template's id, which the workbench protects as that template.
      const templateId = 'five-lanterns';
      const template = path.join(games, templateId);
      seedProject(template, templateId);
      const original = tree(template);
      const personal = path.join(home, 'projects');
      const external = path.join(root, 'mounted-folder');
      seedProject(external, 'mounted-game');
      fs.mkdirSync(home);
      fs.writeFileSync(
        path.join(home, 'workspace.json'),
        JSON.stringify({
          userWorkspaceRoot: personal,
          externalProjects: [{ id: 'mounted-game', path: external }]
        })
      );

      let request;
      const events = [];
      if (transport === 'HTTP') {
        app = await createWingServer({ gamesRoot: games, protectTemplates: true, port: 0 });
        socket = new WebSocket(app.url.replace('http:', 'ws:') + '/ws');
        socket.on('message', bytes => events.push(JSON.parse(bytes)));
        await once(socket, 'open');
        request = async rpc => {
          const response = await fetch(app.url + '/mcp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(rpc)
          });
          assert.equal(response.status, 200);
          return response.json();
        };
      } else {
        request = stdioClient(root);
      }
      async function call(name, args = {}) {
        const reply = await request({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
        assert.ok(!reply.error, reply.error?.message);
        return JSON.parse(reply.result.content[0].text);
      }

      const written = await call('wing_write_game', { projectId: templateId, gameMjs: 'export const edited = 1;' });
      assert.equal(written.autoForked, true);
      assert.notEqual(written.projectId, templateId);
      assert.deepEqual(tree(template), original);
      const fork = path.join(personal, written.projectId);
      const backups = path.join(fork, '.wing/backups');
      const [first] = fs.readdirSync(backups).sort();
      const initial = unzipSync(fs.readFileSync(path.join(backups, first)));
      // A legacy JS edit must not silently become a bridge write when the server has TS tooling.
      assert.deepEqual(Buffer.from(initial['game.mjs']), original['game.mjs']);
      assert.equal(initial['src/main.ts'], undefined);
      assert.equal(fs.existsSync(path.join(fork, 'src/main.ts')), false);
      assert.deepEqual(fs.readFileSync(path.join(fork, 'assets', 'sprite.png')), original.assets['sprite.png']);
      assert.equal(
        (await call('wing_get_project', { projectId: written.projectId })).gameMjs,
        'export const edited = 1;'
      );
      const [slot] = JSON.parse(fs.readFileSync(path.join(fork, 'slots.json'))).slots;
      assert.equal(slot.id, 'hero');
      assert.ok(slot.url.endsWith('/assets/sprite.png'));
      const revisions = JSON.parse(fs.readFileSync(path.join(fork, '.wing', 'revisions.json'))).revisions;
      assert.equal(revisions.at(-1).revision, written.revision);
      assert.equal(revisions.at(-1).code, 'export const edited = 1;');

      // Some standalone clients carry a partial vendor tree, without engine declarations.
      if (transport === 'stdio') fs.mkdirSync(path.join(root, 'vendor'), { recursive: true });
      const patch = await call('wing_patch_tuning', { projectId: templateId, values: { speed: 4 } });
      assert.equal(patch.autoForked, true);
      assert.notEqual(patch.projectId, written.projectId);
      assert.equal(patch.tuning.parameters[0].value, 4);
      for (const [id, dir] of [
        [written.projectId, fork],
        ['mounted-game', external]
      ]) {
        const tuned = await call('wing_patch_tuning', { projectId: id, values: { speed: 5 } });
        assert.equal(tuned.projectId, id);
        assert.equal(tuned.autoForked, false);
        const code = await call('wing_write_game', { projectId: id, gameMjs: 'export const edited = 2;' });
        assert.equal(code.projectId, id);
        assert.equal(code.autoForked, false);
        const read = await call('wing_get_project', { projectId: id });
        assert.equal(read.tuning.parameters[0].value, 5);
        assert.equal(fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8'), read.gameMjs);
        assert.equal(read.gameMjs, 'export const edited = 2;');
      }

      fs.writeFileSync(path.join(fork, '.wing', 'pins.json'), JSON.stringify({ pins: [{ key: 'speed', value: 5 }] }));
      const pinned = await call('wing_patch_tuning', { projectId: written.projectId, values: { speed: 9 } });
      assert.deepEqual(pinned.protectedKeys, ['speed']);
      assert.equal(pinned.tuning.parameters[0].value, 5);

      const captured = await call('wing_capture_spark', { projectId: templateId, text: 'A spark for the copy' });
      assert.equal(captured.autoForked, true);
      assert.equal(captured.spark.projectId, captured.projectId);
      assert.ok(fs.existsSync(path.join(personal, captured.projectId, '.wing', 'sparks.json')));
      const { projects } = await call('wing_list_projects');
      for (const id of [templateId, written.projectId, patch.projectId, 'mounted-game']) {
        assert.ok(projects.some(project => project.id === id));
      }
      await call('wing_get_project', { projectId: templateId });
      assert.deepEqual(tree(template), original);
      if (socket) {
        // A ping after the RPCs bounds delivery of earlier messages on this socket.
        const flushed = once(socket, 'pong');
        socket.ping();
        await flushed;
        assert.deepEqual(
          events.filter(e => e.event === 'project-forked').map(e => e.forked.id),
          [written.projectId, patch.projectId, captured.projectId]
        );
        assert.deepEqual(
          events
            .filter(e => e.event === 'project-updated')
            .slice(0, 2)
            .map(e => [e.reason, e.projectId]),
          [
            ['code-updated', written.projectId],
            ['tuning-updated', patch.projectId]
          ]
        );
      }
    } finally {
      socket?.terminate();
      await app?.close();
      if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = previousHome;
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

for (const transport of ['HTTP', 'stdio']) {
  test(`MCP ${transport} edits the TypeScript used by the stage, history and all three exports`, async t => {
    const { root, workspace } = workspaceFixture(t);
    const projectId = 'five-lanterns';
    const dir = path.join(root, 'games', projectId);
    const source = "import { points } from './score.ts';\nconsole.log(points);";
    const bridge = "import './src/main.ts';\n";
    seedProject(dir, projectId);
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src/main.ts'), source);
    fs.writeFileSync(path.join(dir, 'src/score.ts'), 'export const points = 3;');
    fs.writeFileSync(path.join(dir, 'src/score.test.ts'), 'export const example = 0;');
    fs.writeFileSync(path.join(dir, 'game.mjs'), bridge);
    fs.writeFileSync(
      path.join(dir, 'tuning.json'),
      JSON.stringify({
        parameters: [
          { key: 'speed', value: 2, min: 1, max: 4, step: 0.5 },
          { key: 'ratio', value: 13 / 7, min: 1, max: 3, step: 0.01 }
        ]
      })
    );
    const original = tree(dir);
    const app =
      transport === 'HTTP' &&
      (await createWingServer({ gamesRoot: path.join(root, 'games'), protectTemplates: true, port: 0 }));
    if (app) t.after(() => app.close());
    const send = app
      ? async rpc =>
          (
            await fetch(app.url + '/mcp', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(rpc)
            })
          ).json()
      : stdioClient(root);
    const invoke = async (name, args = {}) => {
      const reply = await send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: { projectId, ...args } }
      });
      if (reply.error) return { error: reply.error.data?.code ?? reply.error.message };
      return JSON.parse(reply.result.content[0].text);
    };
    const read = await invoke('wing_get_project');
    assert.equal(read.entry, 'src/main.ts');
    assert.deepEqual(read.editableFiles, ['src/main.ts', 'src/score.ts']);
    assert.deepEqual(read.sourceFiles, { 'src/main.ts': source });
    assert.equal(read.gameMjs, undefined);
    const score = await invoke('wing_get_project', { paths: ['src/score.ts', 'src/score.ts'] });
    assert.deepEqual(score.sourceFiles, { 'src/score.ts': 'export const points = 3;' });
    assert.equal(score.baseVersion, read.baseVersion);
    const write = (args = {}) => invoke('wing_write_game', { baseVersion: read.baseVersion, ...args });
    assert.equal((await write({ gameMjs: bridge + 'console.log(4);' })).error, 'MODULE_ENTRY_REQUIRED');
    assert.equal((await write({ sourceFiles: { 'src/main.ts': 'const x: = ;' } })).error, 'MODULE_SYNTAX');
    assert.equal((await write({ sourceFiles: { 'src/main.ts': "import './missing.ts';" } })).error, 'MODULE_IMPORT');
    for (const file of [
      'src/score.test.ts',
      'src/Score.ts',
      'src\\score.ts',
      'C:\\src\\score.ts',
      'src/nul.ts',
      'game.mjs',
      'src/../game.mjs',
      '/src/main.ts',
      'src/unknown.ts'
    ]) {
      assert.equal((await invoke('wing_get_project', { paths: [file] })).error, 'MODULE_PATH_INVALID');
      assert.equal((await write({ sourceFiles: { [file]: 'console.log(0);' } })).error, 'MODULE_PATH_INVALID');
    }
    assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
    const marker = 'EGRET_MCP_SOURCE_CHANGED';
    const edits = {
      'src/main.ts': source + "\nconsole.log('" + marker + "');",
      'src/score.ts': 'export const points = 17;'
    };
    assert.equal((await invoke('wing_write_game', { sourceFiles: edits })).error, 'PROJECT_CONFLICT');
    assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
    for (const broken of [null, "// import './src/main.ts';\nexport const original = true;"]) {
      const pathToBridge = path.join(dir, 'game.mjs');
      if (broken === null) fs.unlinkSync(pathToBridge);
      else fs.writeFileSync(pathToBridge, broken);
      const damaged = tree(dir);
      const { baseVersion, sourceFiles } = await invoke('wing_get_project');
      assert.equal(sourceFiles['src/main.ts'], source);
      assert.equal((await write({ sourceFiles: edits, baseVersion })).error, 'MODULE_BRIDGE_INVALID');
      assert.deepEqual(tree(dir), damaged);
      assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
      fs.writeFileSync(pathToBridge, bridge);
    }
    const widened = await write({
      sourceFiles: edits,
      tuning: { parameters: [{ key: 'speed', value: 999, min: 1, max: 999 }] }
    });
    assert.equal(widened.error, 'TUNING_INVALID');
    const same = await write({ sourceFiles: read.sourceFiles });
    assert.equal(same.unchanged, true);
    const originalRatio = await invoke('wing_patch_tuning', {
      baseVersion: read.baseVersion,
      values: { ratio: 13 / 7 }
    });
    assert.equal(originalRatio.unchanged, true);
    for (const values of [{ spped: 3 }, { speed: 4.5 }, { speed: 1.1 }]) {
      const refused = await invoke('wing_patch_tuning', { baseVersion: read.baseVersion, values });
      assert.equal(refused.error, 'TUNING_INVALID');
    }
    assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
    const written = await write({ sourceFiles: edits });
    assert.equal(written.ok, true, JSON.stringify(written));
    assert.equal(written.autoForked, true);
    assert.equal(written.revision, 2);
    assert.equal(written.entry, 'src/main.ts');
    assert.equal(written.agentChange.direction, 'undo');
    assert.deepEqual(tree(dir), original);
    const fork = path.join(workspace.getUserWorkspaceRoot(), written.projectId);
    const file = name => path.join(fork, name);
    const contents = name => fs.readFileSync(file(name), 'utf8');
    assert.equal(contents('game.mjs'), bridge);
    const current = await invoke('wing_get_project', { projectId: written.projectId, paths: Object.keys(edits) });
    assert.deepEqual(current.sourceFiles, edits);
    assert.notEqual(current.baseVersion, read.baseVersion);
    const snap = JSON.parse(contents('.wing/revisions.json')).revisions.at(-1);
    assert.equal(snap.sourceFiles['src/main.ts'], edits['src/main.ts']);
    assert.equal(snap.sourceFiles['src/score.ts'], edits['src/score.ts']);
    assert.ok(snap.code.includes(marker));
    const options = {
      projectDir: fork,
      vendorDir: path.join(ROOT_DIR, 'vendor'),
      sdkPath: path.join(ROOT_DIR, 'public/runtime/wing-sdk.mjs')
    };
    const { exportPlayableHtml, exportWechatMiniGameZip, exportProjectSourceZip } = await import(
      '../server/exporter.mjs'
    );
    assert.ok((await exportPlayableHtml(options)).includes(marker));
    assert.ok(
      Object.entries(unzipSync(exportWechatMiniGameZip(options))).some(
        ([name, bytes]) => name.endsWith('.js') && Buffer.from(bytes).includes(marker)
      )
    );
    const zip = unzipSync(await exportProjectSourceZip(options));
    assert.match(Buffer.from(zip['game.mjs']).toString(), /import ['"]\.\/src\/main\.ts['"]/);
    assert.match(Buffer.from(zip['index.html']).toString(), /src="\.\/wing-web\.mjs"/);
    assert.ok(Buffer.from(zip['wing-web.mjs']).includes(marker));
    assert.equal(Buffer.from(zip['src/main.ts']).toString(), edits['src/main.ts']);
    const { applyAgentChange } = await import('../server/project/agent-undo.mjs');
    const redo = applyAgentChange(fork, written.agentChange);
    assert.equal(contents('src/main.ts'), source);
    assert.equal(contents('src/score.ts'), score.sourceFiles['src/score.ts']);
    applyAgentChange(fork, redo);
    assert.equal(contents('src/main.ts'), edits['src/main.ts']);
    const second = await invoke('wing_get_project', { projectId: written.projectId });
    fs.writeFileSync(file('src/score.ts'), 'export const points = 22;');
    const retry = {
      projectId: written.projectId,
      baseVersion: second.baseVersion,
      sourceFiles: { 'src/main.ts': source }
    };
    assert.equal((await write(retry)).error, 'PROJECT_CONFLICT');
    assert.equal(contents('src/main.ts'), edits['src/main.ts']);
    const latest = await invoke('wing_get_project', { projectId: written.projectId });
    const changed = await write({ ...retry, baseVersion: latest.baseVersion });
    assert.equal(changed.ok, true);
    assert.equal(changed.autoForked, false);
    assert.equal(changed.revision, 3);
    assert.equal(contents('src/main.ts'), source);
    assert.equal(contents('src/score.ts'), 'export const points = 22;');
    assert.equal((await write({ ...retry, baseVersion: latest.baseVersion })).error, 'PROJECT_CONFLICT');
    const last = await invoke('wing_get_project', { projectId: written.projectId });
    const patch = { projectId: written.projectId, values: { speed: 2.5 } };
    assert.equal((await invoke('wing_patch_tuning', patch)).error, 'PROJECT_CONFLICT');
    const tuned = await invoke('wing_patch_tuning', { ...patch, baseVersion: last.baseVersion });
    assert.equal(tuned.tuning.parameters[0].value, 2.5);
    assert.equal(tuned.agentChange.direction, 'undo');
    applyAgentChange(fork, tuned.agentChange);
    assert.equal(JSON.parse(contents('tuning.json')).parameters[0].value, 2);
    assert.deepEqual(tree(dir), original);
  });
}

function modularFixture(t, template = false) {
  const { root, workspace } = workspaceFixture(t);
  const projectId = 'five-lanterns';
  const dir = path.join(template ? workspace.templatesRoot : workspace.getUserWorkspaceRoot(), projectId);
  seedProject(dir, projectId);
  fs.mkdirSync(path.join(dir, 'src'));
  const put = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  put('game.mjs', "import './src/main.ts';");
  put('src/main.ts', 'console.log(1);');
  const memory = new MemoryEngine(workspace.templatesRoot, id => workspace.resolveProjectDir(id));
  const dispatcher = createMcpDispatcher({
    workspace,
    memory,
    ensureWritableTarget: (id, options) => workspace.writableProject(id, undefined, options)
  });
  const invoke = async (name, args) => {
    const { result, error } = await dispatcher.handleRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { projectId, ...args } }
    });
    return error ? { error: error.data?.code ?? error.message } : JSON.parse(result.content[0].text);
  };
  const read = paths => invoke('wing_get_project', { paths });
  const write = (baseVersion, content, tuning) =>
    invoke('wing_write_game', { baseVersion, sourceFiles: { 'src/main.ts': content }, tuning });
  return { root, workspace, memory, dir, projectId, put, read, write };
}

test('MCP versions and historical preview follow reachable read-only modules across src', async t => {
  const { root, workspace, memory, dir, projectId, put, read, write } = modularFixture(t);
  const main = "import { points } from '../score'; console.log(points);";
  const score = "import { value } from './src/score.cjs'; export const points: number = value;";
  put('src/main.ts', main);
  put('score.ts', score);
  put('src/score.cjs', 'export const value = 2;');
  const first = await read();
  assert.deepEqual(first.editableFiles, ['src/main.ts']);
  put('unused.ts', 'export const unused = 10;');
  put('src/unused.cjs', 'export const unused = 11;');
  assert.equal((await read()).baseVersion, first.baseVersion);
  put('score.ts', score + '\n');
  const second = await read();
  assert.notEqual(second.baseVersion, first.baseVersion);
  assert.equal((await write(first.baseVersion, main + ' console.log(2);')).error, 'PROJECT_CONFLICT');
  put('src/score.cjs', 'export const value = 49;');
  const third = await read();
  assert.notEqual(third.baseVersion, second.baseVersion);
  assert.equal((await write(second.baseVersion, main + ' console.log(2);')).error, 'PROJECT_CONFLICT');
  for (const name of ['score.ts', 'src/score.cjs']) assert.equal((await read([name])).error, 'MODULE_PATH_INVALID');
  const saved = await write(third.baseVersion, main + ' console.log(2);');
  assert.equal(saved.revision, 2, JSON.stringify(saved));
  const snap = memory.getRevisions(projectId).at(-1);
  assert.deepEqual(Object.keys(snap.sourceFiles).sort(), ['score.ts', 'src/main.ts', 'src/score.cjs']);
  assert.match(snap.code, /const value = 49/);
  assert.match(snap.code, /const points\s*= value/);
  const { exportProjectSourceZip } = await import('../server/exporter.mjs');
  const archive = unzipSync(
    await exportProjectSourceZip({
      projectDir: dir,
      vendorDir: path.join(ROOT_DIR, 'vendor'),
      sdkPath: path.join(ROOT_DIR, 'public/runtime/wing-sdk.mjs')
    })
  );
  for (const name of ['score.ts', 'src/score.cjs'])
    assert.equal(Buffer.from(archive[name]).toString(), snap.sourceFiles[name]);
  assert.equal(archive['unused.ts'], undefined);
  assert.equal(archive['src/unused.cjs'], undefined);
  const restore = () => restoreHistory(workspace, memory, projectId, undefined, { revision: 2, preview: true });
  const scope = await restore();
  for (const name of ['score.ts', 'src/score.cjs']) assert.ok(!scope.restored.includes(name));
  put('src/score.cjs', 'export const value = 71;');
  await assert.rejects(restore(), { code: 'REVISION_INVALID' });
  assert.equal((await write((await read()).baseVersion, main + ' console.log(3);')).revision, 3);
  const preview = await startPreview({
    hosts: ['127.0.0.1'],
    originFile: path.join(root, 'origins', 'test.json'),
    workbenchPort: 0,
    publicDir: path.join(ROOT_DIR, 'public'),
    resolveProject: id => workspace.resolveProjectDir(id),
    withHistory: true
  });
  t.after(() => preview.close());
  const load = async name => {
    const res = await fetch(preview.url + '/games-live/' + projectId + '/' + name);
    assert.equal(res.status, 200, name);
    return res.text();
  };
  assert.match(await load('src/main.ts?rev=2'), /\.\.\/score\.ts\?rev=2/);
  assert.match(await load('score.ts?rev=2'), /\.\/src\/score\.cjs\?rev=2/);
  assert.match(await load('src/score.cjs?rev=2'), /value = 49/);
  assert.match(await load('src/score.cjs'), /value = 71/);
});

test('MCP checks dependencies introduced by the edit before making a copy and at commit', async t => {
  const { root, workspace, dir, put, read, write } = modularFixture(t, true);
  const outside = path.join(root, 'other.ts');
  fs.writeFileSync(outside, 'export const points = 7;');
  fs.linkSync(outside, path.join(dir, 'score.ts'));
  const main = "import { points } from '../score.ts'; console.log(points);";
  const { baseVersion } = await read();
  assert.match((await write(baseVersion, main)).error, /score\.ts/);
  assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
  fs.unlinkSync(path.join(dir, 'score.ts'));
  put('score.ts', 'export const points = 8;');
  const copy = workspace.writableProject.bind(workspace);
  let fork;
  workspace.writableProject = async (...args) => {
    const target = await copy(...args);
    fork = target.dir;
    fs.writeFileSync(path.join(fork, 'score.ts'), 'export const points = 9;');
    return target;
  };
  assert.equal((await write(baseVersion, main)).error, 'PROJECT_CONFLICT');
  assert.equal(fs.readFileSync(path.join(fork, 'src/main.ts'), 'utf8'), 'console.log(1);');
  assert.equal(fs.readFileSync(path.join(fork, 'score.ts'), 'utf8'), 'export const points = 9;');
});

test('MCP refuses conditional or deferred bridges before copying a template', async t => {
  const { workspace, dir, put, read, write } = modularFixture(t, true);
  for (const bridge of [
    "if (false) import('./src/main.ts'); console.log(7);",
    "function start() { return require('./src/main.ts'); }",
    "import('./src/main.ts');",
    "import './src/main.ts' with { type: 'json' };"
  ]) {
    put('game.mjs', bridge);
    const before = tree(dir);
    assert.equal((await write((await read()).baseVersion, 'console.log(4);')).error, 'MODULE_BRIDGE_INVALID');
    assert.deepEqual(tree(dir), before);
    assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
  }
});

test('MCP checks changed limits even for the same value and keeps untouched historical ratios', async t => {
  const { workspace, dir, put, read, write } = modularFixture(t, true);
  const speed = { key: 'speed', min: 1, max: 4, step: 0.5, value: 2 };
  const ratio = { key: 'ratio', min: 1, max: 4, step: 0.1, value: 13 / 7 };
  put('tuning.json', JSON.stringify({ parameters: [speed, ratio] }));
  const { baseVersion } = await read();
  const change = patch => write(baseVersion, 'console.log(1);', { parameters: [{ ...speed, ...patch }, ratio] });
  for (const patch of [{ min: 3 }, { max: 1 }, { step: 0.75 }, { step: 0 }, { min: 'invalid' }])
    assert.equal((await change(patch)).error, 'TUNING_INVALID');
  assert.equal((await change({})).unchanged, true);
  assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
  fs.mkdirSync(path.join(dir, '.wing'), { recursive: true });
  put('.wing/pins.json', JSON.stringify({ pins: [{ key: 'speed', value: 2 }] }));
  const pinned = await write((await read()).baseVersion, 'console.log(1);', {
    parameters: [{ ...speed, value: 3, min: 3 }, ratio]
  });
  assert.equal(pinned.error, 'TUNING_INVALID');
  assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
  fs.unlinkSync(path.join(dir, '.wing/pins.json'));
  assert.equal((await change({ max: 5 })).ok, true);
});
