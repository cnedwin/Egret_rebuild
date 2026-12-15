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
      if (transport === 'stdio') assert.deepEqual(Buffer.from(initial['game.mjs']), original['game.mjs']);
      else assert.ok(initial['src/main.ts']);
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
