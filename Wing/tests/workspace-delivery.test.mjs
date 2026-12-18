// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { EventEmitter, once } from 'node:events';
import { WebSocket } from 'ws';
import { unzipSync } from 'fflate';
import { createWingServer } from '../server/index.mjs';
import { WorkspaceManager, runFileJob } from '../server/workspace-manager.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

const id = 'five-lanterns';
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-delivery-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const homeDir = path.join(root, 'home');
  const templatesRoot = path.join(root, 'games');
  const dir = path.join(templatesRoot, id);
  fs.mkdirSync(path.join(dir, 'assets/backups'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id, title: 'Moon' }));
  fs.writeFileSync(path.join(dir, 'assets/backups/archive.zip'), 'personal');
  const make = () => new WorkspaceManager({ homeDir, templatesRoot });
  return { homeDir, dir, templatesRoot, make };
}

async function running(t) {
  const { homeDir, templatesRoot } = fixture(t);
  const restarted = Promise.withResolvers();
  const app = await createWingServer({
    gamesRoot: templatesRoot,
    homeDir,
    port: 0,
    onRestart: () => restarted.resolve()
  });
  t.after(() => app.close());
  app.desktop.rollbackHotUpdate = () => ({ ok: true });
  const restart = async () =>
    (
      await fetch(app.url + '/api/desktop/rollback-update', {
        method: 'POST',
        body: JSON.stringify({ restart: true, forceRestart: true })
      })
    ).json();
  return { app, restart, restarted: restarted.promise };
}

test('OTA cannot force a switch during a running, paused or stopping build', async t => {
  const { app, restart } = await running(t);
  const job = app.jobs.start({ projectId: id });
  for (const state of ['running', 'paused', 'stopping']) {
    job.state = state;
    assert.equal((await restart()).restartDeferred, true, state);
  }
  app.jobs.finish(job, { state: 'stopped' });
  assert.equal((await restart()).restarting, true);
});

test('OTA verifies every connected editor and seals the final scheduling gap', { timeout: 6000 }, async t => {
  const { app, restart, restarted } = await running(t);
  let dirty = true;
  for (const first of [true, false]) {
    const socket = new WebSocket(app.url.replace(/^http/, 'ws') + '/ws', { origin: app.url });
    socket.on('message', bytes => {
      const message = JSON.parse(bytes);
      if (message.event === 'shutdown-check') socket.send(JSON.stringify({ ...message, ready: first || !dirty }));
    });
    await once(socket, 'open');
  }
  assert.equal((await restart()).restartDeferred, true);
  const ok = app.jobs.start({ projectId: id });
  app.jobs.finish(ok, { state: 'done' });
  dirty = false;
  assert.equal((await restart()).restarting, true);
  assert.throws(() => app.jobs.start({ projectId: id }), { code: 'WING_DRAINING' });
  const status = await fetch(app.url + '/api/workspace/opened', { method: 'POST', body: '{}' });
  assert.equal(status.status, 503);
  await restarted;
});

test('retrying a template operation after restart follows one independent copy per editor', async t => {
  const { make } = fixture(t);
  const workspace = make();
  const create = (manager, session, operation) =>
    manager.writableProject(id, null, { share: true, session, operation, modular: false });
  const [a, b, another] = await Promise.all([
    create(workspace, 'window-a', 'change-a'),
    create(workspace, 'window-a', 'change-b'),
    create(workspace, 'window-b', 'change-c')
  ]);
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, another.id);
  assert.equal((await create(make(), 'window-a', 'change-b')).id, a.id);
  const files = unzipSync(await workspace.exportBackup(a.id));
  assert.equal(Buffer.from(files['assets/backups/archive.zip']).toString(), 'personal');
  const backups = path.join(a.dir, '.wing/backups');
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(backups, 'aaa-' + i + '.zip'), 'untouched');
  const manual = await workspace.snapshotProject(a.id, 'manual', { manual: true });
  for (let i = 0; i < 12; i++) await workspace.snapshotProject(a.id);
  assert.equal(fs.readFileSync(path.join(backups, 'aaa-0.zip'), 'utf8'), 'untouched');
  assert.ok(fs.existsSync(path.join(backups, manual.fileName)));
  assert.equal(fs.readdirSync(backups).filter(name => name.startsWith('snapshot-')).length, 11);
});

test('one editor abandoning a shared copy does not cancel the other subscriber', async t => {
  const workspace = fixture(t).make();
  const controller = new AbortController();
  const one = workspace.writableProject(id, null, { share: true, signal: controller.signal });
  const two = workspace.writableProject(id, null, { share: true });
  controller.abort();
  await assert.rejects(one, { name: 'AbortError' });
  const copy = await two;
  assert.deepEqual(
    workspace.listCatalog().userProjects.map(item => item.id),
    [copy.id]
  );
});

test('a same-size asset edit cannot publish a mixed archive', async t => {
  const { dir } = fixture(t);
  const baseline = await runFileJob({ op: 'measure', dir });
  fs.writeFileSync(path.join(dir, 'assets/backups/archive.zip'), 'modified');
  await assert.rejects(runFileJob({ op: 'export', dir, baseline }), { code: 'INPUT_CHANGED' });
});

test('a build holds verified private inputs through its last read, then removes them on failure', async t => {
  const { withFrozenProject } = await import('../server/workspace/freeze.mjs');
  const { dir } = fixture(t);
  let stage;
  await assert.rejects(
    withFrozenProject({ projectDir: dir }, async ({ projectDir }, evidence) => {
      stage = projectDir;
      assert.notEqual(stage, dir);
      assert.match(evidence.sourceSha256, /^[a-f0-9]{64}$/);
      assert.ok(Number.isSafeInteger(evidence.sourceSequence));
      const rel = 'assets/backups/archive.zip';
      fs.writeFileSync(path.join(dir, rel), 'modified');
      assert.equal(fs.readFileSync(path.join(stage, rel), 'utf8'), 'personal');
      throw new Error('simulated build failure');
    }),
    /simulated build failure/
  );
  assert.equal(fs.existsSync(stage), false);
});

test('a disconnected or older editor cannot authorize a restart', async t => {
  const { app, restart } = await running(t);
  const socket = new WebSocket(app.url.replace(/^http/, 'ws') + '/ws', { origin: app.url });
  socket.on('message', bytes => {
    if (JSON.parse(bytes).event === 'shutdown-check') socket.close();
  });
  await once(socket, 'open');
  assert.equal((await restart()).restartDeferred, true);
});

test('a retry after external publication repairs the catalog without creating another folder', async t => {
  const { homeDir, make } = fixture(t);
  const targetParentDir = path.join(homeDir, 'external');
  const manager = make();
  const request = { sourceId: id, session: 'copy-window', operation: 'copy-operation', targetParentDir };
  manager.saveConfig = () => {
    throw new Error('catalog unavailable');
  };
  await assert.rejects(manager.duplicateProject(request), /catalog unavailable/);
  const before = fs.readdirSync(targetParentDir);
  assert.equal(before.length, 1);
  const copy = await make().duplicateProject(request);
  assert.equal(copy.id, before[0]);
  assert.equal(make().requireProject(copy.id).dir, copy.diskPath);
  assert.deepEqual(fs.readdirSync(targetParentDir), before);
});

test('an interrupted download retains its slot only through the last network write', async t => {
  const { finishDownload } = await import('../server/workspace/freeze.mjs');
  const workspace = fixture(t).make();
  const socket = new EventEmitter();
  const started = Promise.withResolvers();
  socket.writeHead = status => assert.equal(status, 200);
  socket.end = bytes => started.resolve(bytes);
  const delivery = workspace.exportBackup(id, { consume: bytes => finishDownload(socket, bytes, 'test.zip') });
  assert.ok(unzipSync(await started.promise)['assets/backups/archive.zip']);
  assert.equal(workspace.busy, true);
  socket.emit('close');
  await delivery;
  assert.equal(workspace.busy, false);
  assert.equal(socket.listenerCount('finish'), 0);
});

test('a lost template sound response resolves the committed copy after restarting the server', async t => {
  const { dir, homeDir, templatesRoot: gamesRoot } = fixture(t);
  fs.cpSync(path.join(import.meta.dirname, '../games', id), dir, { recursive: true });
  const options = { homeDir, gamesRoot, port: 0, protectTemplates: true };
  let app = await createWingServer(options);
  t.after(() => app.close());
  const settings = app.byok.loadRawConfig();
  app.byok.loadRawConfig = () => ({ ...settings, preferredBrain: 'builtin-synth' });
  const operation = 'retry-after-close';
  const request = session =>
    fetch(app.url + '/api/projects/' + id + '/slots/sfx-select/generate', {
      method: 'POST',
      headers: { 'x-wing-operation': operation, 'x-wing-session': session },
      body: '{}'
    });
  const result = await (await request('first-window')).json();
  assert.equal(result.autoForked, true, result.error);
  await app.close();
  app = await createWingServer(options);
  app.byok.generateSlotAsset = () => assert.fail('must not call provider again');
  const response = await fetch(app.url + '/api/projects/' + id + '/operations/' + operation);
  assert.equal(response.status, 200);
  const receipt = await response.json();
  assert.equal(receipt.result.projectId, result.projectId);
  assert.equal(receipt.result.autoForked, true);
  const retry = await (await request('reopened-window')).json();
  assert.equal(retry.replayed, true, retry.error);
  assert.equal(retry.url, result.url);
});
