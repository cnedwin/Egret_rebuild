// SPDX-License-Identifier: Apache-2.0
// The recycle bin keeps one whole copy of a project at every step of a delete and a restore: a process stopped at any
// file call, a bin on another volume, a file another program holds, a copy or a record that cannot be written, an
// entry whose record is missing, a clock set wrong, recovery run twice or by two managers, an operation whose process
// died and whose pid another process has now, two processes recovering one entry, and a copy that keeps failing.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { WorkspaceManager } from '../server/workspace-manager.mjs';

const DAY = 24 * 60 * 60 * 1000;
const managerUrl = pathToFileURL(path.resolve(import.meta.dirname, '..', 'server', 'workspace-manager.mjs')).href;

function tempDir(t, name) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `wing-bin-${name}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

/** Every folder and file under `dir`, each file with the SHA-256 of its bytes. */
function tree(dir) {
  const lines = [];
  const walk = at => {
    const entries = fs.readdirSync(path.join(dir, at), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = at ? `${at}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        lines.push(`${rel}/`);
        walk(rel);
      } else
        lines.push(
          `${rel} ${createHash('sha256')
            .update(fs.readFileSync(path.join(dir, rel)))
            .digest('hex')}`
        );
    }
  };
  walk('');
  return lines.join('\n');
}

function makeProject(root, id, title) {
  const dir = path.join(root, id);
  fs.mkdirSync(path.join(dir, '.wing', 'backups'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets', 'deep'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id, title }));
  fs.writeFileSync(path.join(dir, 'game.mjs'), 'export default 1;\n');
  fs.writeFileSync(path.join(dir, '.wing', 'backups', 'snapshot-1.zip'), Buffer.from([0x50, 0x4b, 3, 4, 0, 1, 2]));
  fs.writeFileSync(
    path.join(dir, 'assets', 'deep', 'sky.png'),
    Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 251))
  );
  return dir;
}

function fixture(t, name = 'case') {
  const home = tempDir(t, `${name}-home`);
  const games = tempDir(t, `${name}-games`);
  const workspace = new WorkspaceManager({ templatesRoot: games, homeDir: home });
  const root = workspace.getUserWorkspaceRoot();
  const dir = makeProject(root, 'tide-game', '潮汐');
  return { home, games, workspace, root, dir, trash: path.join(home, 'trash'), before: tree(dir) };
}

const restart = fx => new WorkspaceManager({ templatesRoot: fx.games, homeDir: fx.home });
const names = dir => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => !name.startsWith('.')) : []);
const places = root => fs.readdirSync(root).filter(name => /^\.wing-(?:trash|restore)-/.test(name));
const inside = (file, dir) => String(file) === dir || String(file).startsWith(dir + path.sep);

/** Where the project is after a restart: in the hub, in the bin, and every whole copy of it on disk. */
function where(fx, manager) {
  const binned = manager.listTrash().filter(entry => entry.id === 'tide-game');
  const listed = manager.listCatalog().userProjects.some(project => project.id === 'tide-game');
  const copies = [];
  if (fs.existsSync(fx.dir)) copies.push(tree(fx.dir));
  for (const name of names(fx.trash)) {
    const project = path.join(fx.trash, name, 'project');
    if (fs.existsSync(project)) copies.push(tree(project));
  }
  const unlisted = names(fx.trash).filter(name => !binned.some(entry => entry.entryId === name));
  return { binned, listed, copies, places: places(fx.root), unlisted };
}

/** Renames between the workspace and the bin fail as they do between two volumes. */
function crossVolume(t, fx) {
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', function (from, to) {
    if (inside(from, fx.trash) !== inside(to, fx.trash)) {
      throw Object.assign(new Error('EXDEV: cross-device link not permitted, rename'), { code: 'EXDEV' });
    }
    return rename.call(this, from, to);
  });
}

// A delete or a restore in a process of its own, killed before its `killAt`-th file call.
const CHILD = `
import fs from 'node:fs';
const [url, home, games, action, entryId, killAt] = process.argv.slice(1);
const { WorkspaceManager } = await import(url);
const workspace = new WorkspaceManager({ templatesRoot: games, homeDir: home });
let calls = 0;
for (const name of ['mkdirSync', 'renameSync', 'writeFileSync', 'fsyncSync', 'rmSync', 'rmdirSync']) {
  const original = fs[name];
  fs[name] = function (...args) {
    if (++calls === Number(killAt)) {
      fs.writeSync(2, 'killed');
      process.kill(process.pid, 'SIGKILL');
    }
    return original.apply(this, args);
  };
}
if (action === 'delete') workspace.deleteUserProject('tide-game');
else workspace.restoreFromTrash(entryId);
process.stdout.write('done');
`;

test('a delete or a restore stopped at any file call leaves one whole copy, in the hub or in the bin', t => {
  for (const action of ['delete', 'restore']) {
    for (let killAt = 1; ; killAt++) {
      assert.ok(killAt < 300, `the ${action} ends`);
      const fx = fixture(t, `${action}-${killAt}`);
      const entryId = action === 'restore' ? fx.workspace.deleteUserProject('tide-game').trashed.entryId : '';
      const child = spawnSync(
        process.execPath,
        ['--input-type=module', '-e', CHILD, managerUrl, fx.home, fx.games, action, entryId, String(killAt)],
        { encoding: 'utf8' }
      );
      const finished = child.stdout === 'done';
      // The child says so before it kills itself. A POSIX system reports the signal; Windows ends a process that
      // kills itself with exit code 1 and no signal.
      if (!finished) {
        assert.ok(child.stderr.endsWith('killed'), child.stderr);
        if (process.platform === 'win32') assert.equal(child.status, 1, child.stderr);
        else assert.equal(child.signal, 'SIGKILL', child.stderr);
      }
      const manager = restart(fx);
      manager.recoverTrash();
      const state = where(fx, manager);
      const at = `${action} stopped before call ${killAt}`;
      assert.equal(state.copies.length, 1, `${at}: one copy`);
      assert.equal(state.copies[0], fx.before, `${at}: the copy is whole`);
      assert.equal(state.listed, state.binned.length === 0, `${at}: in the hub or in the bin`);
      assert.ok(state.binned.length <= 1, at);
      assert.deepEqual(state.places, [], at);
      assert.deepEqual(state.unlisted, [], at);
      if (state.binned.length) {
        assert.equal(state.binned[0].state, 'trashed', at);
        manager.restoreFromTrash(state.binned[0].entryId);
        assert.equal(tree(fx.dir), fx.before, `${at}: it comes back whole`);
      }
      if (finished) break;
    }
  }
});

test('a bin on another volume gets a verified copy made in a worker, and the call returns before it', async t => {
  const fx = fixture(t);
  crossVolume(t, fx);
  const started = fx.workspace.deleteUserProject('tide-game');
  assert.equal(started.trashed.state, 'moving');
  assert.ok(started.transfer);
  // The call returned before the copy: the hub no longer lists the project, and the bin shows it on its way.
  assert.deepEqual(
    started.catalog.userProjects.map(project => project.id),
    []
  );
  assert.deepEqual(
    fx.workspace.listTrash().map(entry => [entry.id, entry.state]),
    [['tide-game', 'moving']]
  );
  assert.throws(() => fx.workspace.purgeTrash(started.trashed.entryId), /还在移动/);
  const { trashed } = await started.transfer;
  assert.equal(trashed.state, 'trashed');
  assert.equal(tree(path.join(fx.trash, trashed.entryId, 'project')), fx.before);
  assert.equal(fs.existsSync(fx.dir), false);
  assert.deepEqual(places(fx.root), []);
  assert.deepEqual(names(path.join(fx.trash, trashed.entryId)).sort(), ['project', 'trash.json', 'trash.json.bak']);

  const back = fx.workspace.restoreFromTrash(trashed.entryId);
  assert.equal(back.restored.state, 'restoring');
  const { restored, catalog } = await back.transfer;
  assert.equal(restored.id, 'tide-game');
  assert.ok(catalog.userProjects.some(project => project.id === 'tide-game'));
  assert.equal(tree(fx.dir), fx.before);
  assert.deepEqual(fx.workspace.listTrash(), []);
  assert.deepEqual(places(fx.root), []);
});

test('the delete and restore routes answer once a copy to another volume is whole', async t => {
  const fx = fixture(t);
  const { createWingServer } = await import('../server/index.mjs');
  const app = await createWingServer({ gamesRoot: fx.games, homeDir: fx.home, port: 0, protectTemplates: true });
  t.after(() => app.close());
  crossVolume(t, fx);
  const post = async route =>
    (
      await fetch(app.url + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    ).json();
  const deleted = await post('/api/projects/tide-game/delete');
  assert.equal(deleted.trashed.state, 'trashed');
  assert.deepEqual(
    deleted.projects.filter(project => project.id === 'tide-game'),
    []
  );
  const bin = await (await fetch(app.url + '/api/trash')).json();
  assert.deepEqual(
    bin.items.map(entry => [entry.id, entry.state]),
    [['tide-game', 'trashed']]
  );
  const restored = await post(`/api/trash/${encodeURIComponent(bin.items[0].entryId)}/restore`);
  assert.equal(restored.restored.id, 'tide-game');
  assert.ok(restored.projects.some(project => project.id === 'tide-game'));
  assert.equal(tree(fx.dir), fx.before);
});

test('a copy to the bin that fails puts the project back where it was', {
  skip: (process.platform === 'win32' || process.getuid?.() === 0) && 'an unreadable file needs POSIX permissions'
}, async t => {
  const fx = fixture(t);
  crossVolume(t, fx);
  const unreadable = path.join(fx.dir, 'assets', 'deep', 'sky.png');
  fs.chmodSync(unreadable, 0o000);
  t.after(() => {
    try {
      fs.chmodSync(unreadable, 0o644);
    } catch {}
  });
  const started = fx.workspace.deleteUserProject('tide-game');
  await assert.rejects(started.transfer, { code: 'PROJECT_DELETE_FAILED' });
  fs.chmodSync(unreadable, 0o644);
  assert.equal(tree(fx.dir), fx.before);
  assert.ok(fx.workspace.listCatalog().userProjects.some(project => project.id === 'tide-game'));
  assert.deepEqual(fx.workspace.listTrash(), []);
  assert.deepEqual(names(fx.trash), []);
  assert.deepEqual(places(fx.root), []);
});

test('a delete that meets a file in use is refused, and nothing changes', t => {
  const fx = fixture(t);
  const state = () => [
    tree(fx.root),
    names(fx.trash),
    fx.workspace.listCatalog().userProjects.map(project => project.id)
  ];
  const before = state();
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', function (from, to) {
    if (from === fx.dir) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    return rename.call(this, from, to);
  });
  assert.throws(() => fx.workspace.deleteUserProject('tide-game'), { code: 'PROJECT_IN_USE' });
  t.mock.restoreAll();
  assert.deepEqual(state(), before);
});

test('a record that cannot be written refuses the delete before anything moves, or is finished by recovery', t => {
  const fx = fixture(t);
  const write = fs.writeFileSync;
  const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  let allowed = 0;
  t.mock.method(fs, 'writeFileSync', function (file, ...rest) {
    if (inside(file, fx.trash) && allowed-- <= 0) throw full;
    return write.call(this, file, ...rest);
  });
  assert.throws(() => fx.workspace.deleteUserProject('tide-game'), { code: 'ENOSPC' });
  assert.equal(tree(fx.dir), fx.before);
  assert.deepEqual(names(fx.trash), []);
  assert.deepEqual(places(fx.root), []);

  // The first record is written, the one that closes the entry is not: the project is in the bin, on its way.
  allowed = 1;
  const { trashed } = fx.workspace.deleteUserProject('tide-game');
  t.mock.restoreAll();
  assert.equal(trashed.state, 'moving');
  assert.equal(fs.existsSync(fx.dir), false);
  const manager = restart(fx);
  manager.recoverTrash();
  assert.deepEqual(
    manager.listTrash().map(entry => [entry.entryId, entry.state]),
    [[trashed.entryId, 'trashed']]
  );
  assert.equal(tree(path.join(fx.trash, trashed.entryId, 'project')), fx.before);
});

test('entries whose record is missing or cut short are listed again and restore', t => {
  const fx = fixture(t);
  const reef = makeProject(fx.root, 'reef-game', '珊瑚');
  const reefBefore = tree(reef);
  const tide = fx.workspace.deleteUserProject('tide-game').trashed;
  const coral = fx.workspace.deleteUserProject('reef-game').trashed;
  // One record is gone, the other is cut short; neither has an earlier version to fall back on.
  for (const name of ['trash.json', 'trash.json.bak']) fs.rmSync(path.join(fx.trash, tide.entryId, name));
  const cut = path.join(fx.trash, coral.entryId, 'trash.json');
  fs.writeFileSync(cut, fs.readFileSync(cut).subarray(0, 30));
  fs.rmSync(cut + '.bak');

  const manager = restart(fx);
  const listed = manager.listTrash();
  assert.deepEqual(
    listed.map(entry => [entry.entryId, entry.id, entry.state, entry.recovered]).sort(),
    [
      [coral.entryId, 'reef-game', 'trashed', true],
      [tide.entryId, 'tide-game', 'trashed', true]
    ].sort()
  );
  assert.equal(listed.find(entry => entry.id === 'tide-game').title, '潮汐');
  assert.equal(listed.find(entry => entry.id === 'tide-game').deletedAt, tide.deletedAt);
  manager.restoreFromTrash(tide.entryId);
  manager.restoreFromTrash(coral.entryId);
  assert.equal(tree(fx.dir), fx.before);
  assert.equal(tree(reef), reefBefore);
  assert.deepEqual(manager.listTrash(), []);
});

test('a clock set a year ahead empties nothing at once; an expired entry goes a day after it is first seen', t => {
  const fx = fixture(t);
  const { trashed } = fx.workspace.deleteUserProject('tide-game');
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: now + 365 * DAY });
  assert.equal(fx.workspace.listTrash().length, 1);
  fx.workspace.expireTrash();
  assert.ok(fx.workspace.listTrash()[0].expiredSeenAt);
  t.mock.timers.setTime(now + 365 * DAY + 23 * 60 * 60 * 1000);
  fx.workspace.expireTrash();
  assert.equal(fx.workspace.listTrash().length, 1);
  // The clock is put right within the day: the mark goes, and the entry waits its thirty days.
  t.mock.timers.setTime(now + 60 * 60 * 1000);
  fx.workspace.expireTrash();
  assert.equal(fx.workspace.listTrash()[0].expiredSeenAt, undefined);
  t.mock.timers.setTime(now + 31 * DAY);
  fx.workspace.expireTrash();
  assert.equal(fx.workspace.listTrash().length, 1);
  t.mock.timers.setTime(now + 32 * DAY);
  fx.workspace.expireTrash();
  assert.deepEqual(fx.workspace.listTrash(), []);
  assert.deepEqual(names(fx.trash), []);
  assert.ok(trashed.entryId);
});

test('recovery run twice, or by two managers, gives what one run gives', t => {
  const fx = fixture(t);
  // A delete stopped after its project was detached: the record says it is on its way.
  const { pid: gone } = spawnSync(process.execPath, ['-e', '']);
  const place = path.join(fx.root, '.wing-trash-0a1b2c3d');
  fs.mkdirSync(place);
  const identity = fs.statSync(fx.dir, { bigint: true });
  fs.renameSync(fx.dir, path.join(place, 'project'));
  const entryId = '2026-12-01T08-00-00-000Z--tide-game';
  fs.mkdirSync(path.join(fx.trash, entryId), { recursive: true });
  fs.writeFileSync(
    path.join(fx.trash, entryId, 'trash.json'),
    JSON.stringify({
      schema: 2,
      entryId,
      id: 'tide-game',
      title: '潮汐',
      deletedAt: '2026-12-01T08:00:00.000Z',
      external: false,
      path: fx.dir,
      state: 'moving',
      detached: path.join(place, 'project'),
      identity: `${identity.dev}:${identity.ino}`,
      owner: { pid: gone }
    })
  );
  // And a detach place no record names, left long enough ago that no process is still filling it.
  const stray = path.join(fx.root, '.wing-trash-4e5f6a7b');
  makeProject(stray, 'project', 'unused');
  fs.writeFileSync(
    path.join(stray, 'project', 'wing.project.json'),
    JSON.stringify({ id: 'reef-game', title: '珊瑚' })
  );
  const old = new Date(Date.now() - 10 * 60 * 1000);
  fs.utimesSync(stray, old, old);

  const listing = () =>
    tree(fx.home)
      .split('\n')
      .filter(line => !/\.purging-|\.wing-discard-|\.trash\.json\./.test(line))
      .join('\n');
  const first = restart(fx);
  first.recoverTrash();
  const once = listing();
  first.recoverTrash();
  assert.equal(listing(), once);
  const second = restart(fx);
  second.recoverTrash();
  first.recoverTrash();
  assert.equal(listing(), once);
  assert.deepEqual(
    second
      .listTrash()
      .map(entry => [entry.id, entry.state])
      .sort(),
    [
      ['reef-game', 'trashed'],
      ['tide-game', 'trashed']
    ]
  );
  assert.equal(tree(path.join(fx.trash, entryId, 'project')), fx.before);
  assert.deepEqual(places(fx.root), []);
});

/** A delete stopped after its project was detached: the entry's record says it is on its way, as `fields` add. */
function stoppedDelete(fx, fields = {}) {
  const place = path.join(fx.root, '.wing-trash-0a1b2c3d');
  fs.mkdirSync(place);
  const identity = fs.statSync(fx.dir, { bigint: true });
  fs.renameSync(fx.dir, path.join(place, 'project'));
  const entryId = '2026-12-01T08-00-00-000Z--tide-game';
  const entryDir = path.join(fx.trash, entryId);
  fs.mkdirSync(entryDir, { recursive: true });
  fs.writeFileSync(
    path.join(entryDir, 'trash.json'),
    JSON.stringify({
      schema: 2,
      entryId,
      id: 'tide-game',
      title: '潮汐',
      deletedAt: '2026-12-01T08:00:00.000Z',
      external: false,
      path: fx.dir,
      state: 'moving',
      detached: path.join(place, 'project'),
      identity: `${identity.dev}:${identity.ino}`,
      ...fields
    })
  );
  const record = () => JSON.parse(fs.readFileSync(path.join(entryDir, 'trash.json'), 'utf8'));
  return { place, entryId, entryDir, record };
}

/** Waits until `done()` holds, for at most `ms` milliseconds of a clock that a test's mocked `Date` leaves alone. */
async function until(done, ms, what) {
  const end = performance.now() + ms;
  while (!done()) {
    assert.ok(performance.now() < end, `waited ${ms} ms for ${what}`);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

test('an entry whose operation died is recovered, whatever process has its pid now', async t => {
  const fx = fixture(t);
  // The record of an earlier version names the process by its pid, which a live process holds now.
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  t.after(() => other.kill('SIGKILL'));
  assert.ok(Number.isInteger(other.pid));
  const { entryId } = stoppedDelete(fx, { owner: { pid: other.pid } });
  const manager = restart(fx);
  const listed = manager.listTrash();
  assert.deepEqual(
    listed.map(entry => [entry.entryId, entry.state]),
    [[entryId, 'trashed']]
  );
  assert.equal(listed[0].owner, undefined);
  assert.equal(tree(path.join(fx.trash, entryId, 'project')), fx.before);
  assert.deepEqual(places(fx.root), []);
  manager.restoreFromTrash(entryId);
  assert.equal(tree(fx.dir), fx.before);
  assert.deepEqual(manager.listTrash(), []);
});

// Recovery in a process of its own, with the bin on another volume: it copies the stopped delete's project.
const RECOVERY = `
import fs from 'node:fs';
import path from 'node:path';
const [url, home, games, trash] = process.argv.slice(1);
const inside = (file, dir) => String(file) === dir || String(file).startsWith(dir + path.sep);
const rename = fs.renameSync;
fs.renameSync = function (from, to) {
  if (inside(from, trash) !== inside(to, trash)) throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
  return rename.call(this, from, to);
};
const { WorkspaceManager } = await import(url);
new WorkspaceManager({ templatesRoot: games, homeDir: home }).recoverTrash();
`;

test('an entry another live process is copying is left to it by every other operation, and its copy completes', {
  skip: process.platform === 'win32' && 'stopping a process needs POSIX signals'
}, async t => {
  const fx = fixture(t);
  for (let i = 0; i < 3000; i++) {
    fs.writeFileSync(path.join(fx.dir, 'assets', `tile-${i}.bin`), Buffer.alloc(4096, i % 251));
  }
  const before = tree(fx.dir);
  const { place, entryId, entryDir, record } = stoppedDelete(fx);
  const copying = spawn(process.execPath, [
    '--input-type=module',
    '-e',
    RECOVERY,
    managerUrl,
    fx.home,
    fx.games,
    fx.trash
  ]);
  t.after(() => copying.kill('SIGKILL'));
  let err = '';
  copying.stderr.on('data', data => (err += data));
  const exited = new Promise(resolve => copying.on('exit', (code, signal) => resolve({ code, signal })));
  // Its copy has begun: the process stops there, holding the entry.
  const partial = () => fs.readdirSync(entryDir).find(name => name.startsWith('project.partial'));
  await until(partial, 30000, 'the copy to begin');
  process.kill(copying.pid, 'SIGSTOP');
  t.after(() => {
    try {
      process.kill(copying.pid, 'SIGCONT');
    } catch {}
  });
  const entry = () =>
    fs
      .readdirSync(entryDir)
      .sort()
      .map(name => `${name} ${fs.statSync(path.join(entryDir, name)).ino}`);
  const held = { entry: entry(), record: record() };
  // Another manager on the same bin, on the same other volume, recovers, lists, restores and purges.
  crossVolume(t, fx);
  const other = restart(fx);
  other.recoverTrash();
  assert.deepEqual(
    other.listTrash().map(item => [item.entryId, item.state]),
    [[entryId, 'moving']]
  );
  assert.throws(() => other.restoreFromTrash(entryId), /还在移动/);
  assert.throws(() => other.purgeTrash(entryId), /还在移动/);
  // Long enough for a copy those calls might have started in a worker of this process to touch the entry.
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.deepEqual({ entry: entry(), record: record() }, held);
  assert.ok(fs.existsSync(path.join(place, 'project')));
  t.mock.restoreAll();

  process.kill(copying.pid, 'SIGCONT');
  assert.deepEqual(await exited, { code: 0, signal: null }, err);
  assert.equal(record().state, 'trashed');
  assert.equal(tree(path.join(entryDir, 'project')), before);
  assert.deepEqual(names(entryDir).sort(), ['project', 'trash.json', 'trash.json.bak']);
  assert.deepEqual(places(fx.root), []);
  assert.deepEqual(
    restart(fx)
      .listTrash()
      .map(item => [item.entryId, item.state]),
    [[entryId, 'trashed']]
  );
});

test('a copy into the bin that keeps failing is tried again later and later, not at every recovery', {
  skip: (process.platform === 'win32' || process.getuid?.() === 0) && 'an unreadable file needs POSIX permissions'
}, async t => {
  const fx = fixture(t);
  crossVolume(t, fx);
  const { place, entryId, entryDir, record } = stoppedDelete(fx);
  // What copies of an earlier version and an attempt that stopped left in the entry.
  for (const name of ['project.partial', 'project.partial-0badc0de']) {
    fs.mkdirSync(path.join(entryDir, name, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(entryDir, name, 'assets', 'half.png'), 'half');
  }
  const unreadable = path.join(place, 'project', 'assets', 'deep', 'sky.png');
  fs.chmodSync(unreadable, 0o000);
  t.after(() => {
    try {
      fs.chmodSync(unreadable, 0o644);
    } catch {}
  });
  const manager = restart(fx);
  manager.recoverTrash();
  await until(() => record().copyFailures === 1, 30000, 'the first copy to fail');
  const first = record();
  assert.equal(first.state, 'moving');
  assert.match(first.copyError, /EACCES|permission/i);
  const wait = Date.parse(first.retryAt) - Date.now();
  assert.ok(wait > 50 * 1000 && wait <= 60 * 1000, `tried again in ${wait} ms`);

  // Recovery runs again at once, and at every listing: until that time it starts no copy.
  manager.recoverTrash();
  assert.deepEqual(
    manager.listTrash().map(entry => [entry.entryId, entry.state, entry.copyFailures]),
    [[entryId, 'moving', 1]]
  );
  await until(() => names(entryDir).sort().join() === 'trash.json,trash.json.bak', 30000, 'the partial copies to go');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(record(), first);
  assert.deepEqual(names(entryDir).sort(), ['trash.json', 'trash.json.bak']);

  // Once that time has passed it tries again, and then waits twice as long.
  const now = Date.parse(first.retryAt) + 1000;
  t.mock.timers.enable({ apis: ['Date'], now });
  manager.recoverTrash();
  await until(() => record().copyFailures === 2, 30000, 'the second copy to fail');
  assert.equal(Date.parse(record().retryAt) - now, 2 * 60 * 1000);

  // The file can be read again: the next try after that time completes the delete.
  fs.chmodSync(unreadable, 0o644);
  t.mock.timers.setTime(Date.parse(record().retryAt) + 1000);
  manager.recoverTrash();
  await until(() => record().state === 'trashed', 30000, 'the copy to complete');
  const done = record();
  for (const field of ['copyFailures', 'copyError', 'retryAt']) assert.equal(done[field], undefined, field);
  assert.equal(tree(path.join(entryDir, 'project')), fx.before);
  assert.deepEqual(names(entryDir).sort(), ['project', 'trash.json', 'trash.json.bak']);
  assert.deepEqual(places(fx.root), []);
});
