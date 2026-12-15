// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { unzipSync } from 'fflate';
import { createWingServer } from '../server/index.mjs';
import { WorkspaceManager } from '../server/workspace-manager.mjs';

const id = 'five-lanterns';
function project(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-background-'));
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const templatesRoot = path.join(home, 'templates');
  const source = path.join(templatesRoot, id);
  fs.mkdirSync(path.join(source, 'src'), { recursive: true });
  fs.writeFileSync(path.join(source, 'wing.project.json'), JSON.stringify({ id, title: '灯' }));
  fs.writeFileSync(path.join(source, 'src/main.ts'), 'export const a = 1;');
  fs.writeFileSync(path.join(source, 'keeper.png'), Buffer.alloc(512 * 1024, 42));
  return { workspace: new WorkspaceManager({ templatesRoot }), source, home };
}

test('an explicit server home isolates projects, creative memory and provider settings', async t => {
  const { home } = project(t);
  const homeDir = path.join(home, 'isolated');
  const app = await createWingServer({ gamesRoot: path.join(home, 'templates'), homeDir, port: 0 });
  try {
    assert.ok(fs.existsSync(path.join(homeDir, 'workspace.json')));
    assert.equal(app.memory.homeDir, homeDir);
    assert.equal(app.byok.configPath, path.join(homeDir, 'providers.local.json'));
    assert.equal(process.env.EGRET_WING_HOME, home);
  } finally {
    await app.close();
  }
});

test('overlapping asset edits share only the pending copy and its immutable initial backup', async t => {
  const { workspace, source } = project(t);
  for (const dir of ['.wing/film', '.wing/backups', 'node_modules']) {
    fs.mkdirSync(path.join(source, dir), { recursive: true });
    fs.writeFileSync(path.join(source, dir, 'ignored'), 'ignored');
  }
  fs.mkdirSync(path.join(source, 'assets/backups'), { recursive: true });
  fs.writeFileSync(path.join(source, 'assets/backups/save.zip'), 'authored');
  const created = [];
  const read = () => workspace.writableProject(id, (_, fork) => created.push(fork), { share: true });
  const pending = [read(), read(), read()];
  assert.deepEqual(workspace.listCatalog().userProjects, []);
  const [a, b, c] = await Promise.all(pending);
  assert.equal(a.id, b.id);
  assert.equal(a.id, c.id);
  assert.equal(created.length, 1);
  assert.equal(created[0].backupCount, 1);
  const snapshots = path.join(a.dir, '.wing/backups');
  const [name] = fs.readdirSync(snapshots);
  const bytes = fs.readFileSync(path.join(snapshots, name));
  const contents = unzipSync(bytes);
  assert.ok(Buffer.from(contents['keeper.png']).equals(fs.readFileSync(path.join(source, 'keeper.png'))));
  assert.ok(bytes.length >= 512 * 1024, 'PNG entries should use ZIP storage');
  assert.equal(JSON.parse(Buffer.from(contents['BACKUP_META.json'])).projectId, a.id);
  assert.equal(JSON.parse(Buffer.from(contents['wing.project.json'])).forkedFrom, id);
  assert.equal(
    Object.keys(contents).some(entry => entry.endsWith('/ignored')),
    false
  );
  assert.equal(fs.existsSync(path.join(a.dir, '.wing/film')), false);
  assert.equal(Buffer.from(contents['assets/backups/save.zip']).toString(), 'authored');
  assert.equal(fs.readFileSync(path.join(a.dir, 'assets/backups/save.zip'), 'utf8'), 'authored');
  assert.deepEqual(fs.readdirSync(path.join(source, '.wing/backups')), ['ignored']);
  fs.writeFileSync(path.join(a.dir, 'src/main.ts'), 'changed');
  assert.equal(Buffer.from(contents['src/main.ts']).toString(), 'export const a = 1;');
  const later = await read();
  assert.notEqual(a.id, later.id);
  assert.equal(created.length, 2);
  const saved = await workspace.snapshotProject(a.id, 'after');
  assert.equal(fs.readdirSync(snapshots).length, 2);
  const zip = unzipSync(fs.readFileSync(path.join(snapshots, saved.fileName)));
  assert.equal(Buffer.from(zip['src/main.ts']).toString(), 'changed');
  assert.equal(Buffer.from(unzipSync(await workspace.exportBackup(a.id))['src/main.ts']).toString(), 'changed');
});

test('a failed copy or a workspace switch never publishes a partial project, and a retry can succeed', async t => {
  const { workspace, source, home } = project(t);
  const root = workspace.getUserWorkspaceRoot();
  fs.writeFileSync(path.join(source, '.wing'), 'occupied');
  assert.throws(() => workspace.ensureWritableTarget(id));
  assert.deepEqual(fs.readdirSync(root), []);
  await assert.rejects(workspace.writableProject(id, undefined, { share: true }));
  assert.deepEqual(fs.readdirSync(root), []);
  fs.unlinkSync(path.join(source, '.wing'));
  const pending = workspace.writableProject(id);
  workspace.setUserWorkspaceRoot(path.join(home, 'other'));
  await assert.rejects(pending, /工作区/);
  assert.deepEqual(fs.readdirSync(root), []);
  assert.equal(workspace.listCatalog().userProjects.length, 0);
  assert.equal((await workspace.writableProject(id)).autoForked, true);
  await assert.rejects(
    workspace.duplicateProject({ sourceId: id, targetParentDir: path.join(source, 'nested') }),
    /原作内部/
  );
});

test('two real generation requests publish one copy with both sounds and a pristine snapshot', async t => {
  const { workspace, source } = project(t);
  const gamesRoot = path.dirname(source);
  fs.cpSync(path.join(import.meta.dirname, '../games', id), source, { recursive: true });
  const original = fs.readFileSync(path.join(source, 'slots.json'));
  const app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  try {
    const settings = app.byok.loadRawConfig();
    app.byok.loadRawConfig = () => ({ ...settings, preferredBrain: 'builtin-synth' });
    const sounds = ['sfx-select', 'sfx-return'];
    const results = await Promise.all(
      sounds.map(async key => {
        const response = await fetch(app.url + '/api/projects/' + id + '/slots/' + key + '/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: 'sound-' + key })
        });
        const result = await response.json();
        assert.equal(response.status, 200, result.error);
        return result;
      })
    );
    assert.equal(results[0].projectId, results[1].projectId);
    assert.equal(workspace.listCatalog().userProjects.length, 1);
    const { dir } = workspace.requireProject(results[0].projectId);
    const { slots } = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json')));
    for (const key of sounds) {
      const slot = slots.find(item => item.id === key);
      assert.equal(slot.prompt, 'sound-' + key);
      assert.ok(slot.url);
    }
    const backup = path.join(dir, '.wing/backups');
    const [snapshot] = fs.readdirSync(backup);
    const entries = unzipSync(fs.readFileSync(path.join(backup, snapshot)));
    assert.deepEqual(Buffer.from(entries['slots.json']), original);
    assert.deepEqual(fs.readFileSync(path.join(source, 'slots.json')), original);
  } finally {
    await app.close();
  }
});

test('a changed manifest invalidates a queued copy before any project is published', async t => {
  const { workspace, source } = project(t);
  const pending = workspace.duplicateProject({ sourceId: id });
  fs.writeFileSync(path.join(source, 'wing.project.json'), JSON.stringify({ id, title: '月' }));
  fs.writeFileSync(path.join(source, 'src/main.ts'), 'export const a = 2;');
  await assert.rejects(pending, /源项目/);
  assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
  const copy = await workspace.duplicateProject({ sourceId: id });
  assert.match(copy.title, /月/);
});

test('changing workspace while a ZIP is being prepared does not rotate old backups', async t => {
  const { workspace, home } = project(t);
  const fork = await workspace.writableProject(id);
  const backups = path.join(fork.dir, '.wing/backups');
  for (let i = 0; i < 9; i++) fs.writeFileSync(path.join(backups, 'old-' + i + '.zip'), 'preserve');
  const before = fs.readdirSync(backups);
  const pending = workspace.snapshotProject(fork.id);
  await Promise.resolve();
  workspace.setUserWorkspaceRoot(path.join(home, 'other'));
  await assert.rejects(pending);
  assert.deepEqual(fs.readdirSync(backups), before);
});
