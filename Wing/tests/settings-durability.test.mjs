// SPDX-License-Identifier: Apache-2.0
// Settings and records Wing cannot read are kept, not replaced by defaults: the workspace list across a restart and
// inside a read-modify-write, the provider settings before a save, the pins of a game, and a project whose manifest
// does not parse, which the hub lists as damaged instead of hiding. Two processes changing the workspace list at once
// keep every change.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { filesKeptAside, onStorageProblem } from '../server/durable-file.mjs';
import { MemoryEngine } from '../server/memory-engine.mjs';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';
import { WorkspaceManager } from '../server/workspace-manager.mjs';

const managerFile = path.resolve(import.meta.dirname, '..', 'server', 'workspace-manager.mjs');

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-settings-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function problems(t) {
  const told = [];
  t.after(onStorageProblem(problem => told.push(problem)));
  return told;
}

/** A home whose `workspace.json` names a workspace on its own drive and a project opened from elsewhere. */
function customWorkspace(t) {
  const home = tempDir(t, 'home');
  const games = tempDir(t, 'games');
  const custom = path.join(tempDir(t, 'drive'), 'MyGames');
  const outside = tempDir(t, 'outside');
  fs.writeFileSync(path.join(outside, 'wing.project.json'), JSON.stringify({ id: 'far-game', title: '远方' }));
  const workspace = new WorkspaceManager({ templatesRoot: games, homeDir: home });
  workspace.setUserWorkspaceRoot(custom);
  workspace.openExternalFolder({ folderPath: outside });
  const configFile = path.join(home, 'workspace.json');
  return { home, games, custom, outside, workspace, configFile, saved: fs.readFileSync(configFile) };
}

test('a cut-short workspace.json is kept aside at the next start, never replaced by defaults unseen', t => {
  const told = problems(t);
  const { home, games, custom, configFile, saved } = customWorkspace(t);
  const cut = saved.subarray(0, 40);
  // No earlier generation to fall back on: the defaults are used, the cut bytes are kept and the caller is told.
  fs.rmSync(configFile + '.bak', { force: true });
  fs.writeFileSync(configFile, cut);
  const restarted = new WorkspaceManager({ templatesRoot: games, homeDir: home });
  const [aside] = filesKeptAside(home);
  assert.ok(aside, 'the unreadable bytes are kept');
  assert.equal(aside.name, 'workspace.json');
  assert.deepEqual(fs.readFileSync(aside.file), cut);
  assert.equal(told.at(-1).code, 'MOVED_ASIDE');
  assert.equal(told.at(-1).movedTo, aside.file);
  assert.equal(restarted.getConfig().userWorkspaceRoot, path.join(home, 'projects'));
  assert.ok(custom);
});

test('a cut-short workspace.json comes back from its previous generation at the next start', t => {
  const told = problems(t);
  const { home, games, custom, workspace, configFile, saved } = customWorkspace(t);
  workspace.noteOpened('far-game');
  const before = fs.readFileSync(configFile);
  fs.writeFileSync(configFile, before.subarray(0, 60));
  const restarted = new WorkspaceManager({ templatesRoot: games, homeDir: home });
  // The generation before the last write: the custom workspace and the project opened from elsewhere.
  assert.deepEqual(fs.readFileSync(configFile), saved);
  assert.equal(restarted.getConfig().userWorkspaceRoot, custom);
  assert.deepEqual(
    restarted.listCatalog().userProjects.map(project => project.id),
    ['far-game']
  );
  assert.equal(told.at(-1).code, 'RESTORED_FROM_PREVIOUS');
  assert.deepEqual(fs.readFileSync(told.at(-1).movedTo), before.subarray(0, 60));
});

test('one failed read inside a read-modify-write is an error and changes nothing', t => {
  const { workspace, configFile, custom } = customWorkspace(t);
  const before = fs.readFileSync(configFile);
  const original = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', function (file, ...rest) {
    if (file === configFile) throw Object.assign(new Error('held by another program'), { code: 'EBUSY' });
    return original.call(this, file, ...rest);
  });
  assert.throws(() => workspace.noteOpened('far-game'), { code: 'EBUSY' });
  assert.throws(() => workspace.getUserWorkspaceRoot(), { code: 'EBUSY' });
  t.mock.restoreAll();
  assert.deepEqual(fs.readFileSync(configFile), before);
  assert.equal(workspace.getUserWorkspaceRoot(), custom);
});

test('the server and the MCP process opening projects at once keep both on the list', t => {
  const { home, games, workspace, configFile } = customWorkspace(t);
  const second = new WorkspaceManager({ templatesRoot: games, homeDir: home });
  const other = tempDir(t, 'other');
  fs.writeFileSync(path.join(other, 'wing.project.json'), JSON.stringify({ id: 'near-game', title: '近处' }));
  // The other process writes after this one read the file, as this one is about to replace it.
  const original = fs.lstatSync;
  let interleaved = false;
  t.mock.method(fs, 'lstatSync', function (file, ...rest) {
    if (file === configFile && !interleaved) {
      interleaved = true;
      t.mock.restoreAll();
      second.openExternalFolder({ folderPath: other });
    }
    return original.call(this, file, ...rest);
  });
  workspace.noteOpened('far-game');
  const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.ok(interleaved);
  assert.deepEqual(cfg.externalProjects.map(project => project.id).sort(), ['far-game', 'near-game']);
  assert.equal(cfg.recentProjectIds[0], 'far-game');
});

test('two processes opening many projects at once keep every one of them on the list', async t => {
  const home = tempDir(t, 'shared-home');
  const games = tempDir(t, 'shared-games');
  const outside = tempDir(t, 'shared-outside');
  new WorkspaceManager({ templatesRoot: games, homeDir: home });
  const ids = [];
  for (const tag of ['server', 'mcp']) {
    for (let i = 0; i < 30; i++) {
      const dir = path.join(outside, `${tag}-${i}`);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: `${tag}-game-${i}`, title: tag }));
      ids.push(`${tag}-game-${i}`);
    }
  }
  // As the server and the MCP process do, each with a manager of its own on one home, starting together.
  const source = `
const { WorkspaceManager } = await import(${JSON.stringify(pathToFileURL(managerFile).href)});
const path = await import('node:path');
const [home, games, outside, tag] = process.argv.slice(1);
const workspace = new WorkspaceManager({ templatesRoot: games, homeDir: home });
process.stdout.write('ready\\n');
await new Promise(resolve => process.stdin.once('data', resolve));
for (let i = 0; i < 30; i++) workspace.openExternalFolder({ folderPath: path.join(outside, tag + '-' + i) });
process.exit(0);
`;
  const runs = ['server', 'mcp'].map(tag => {
    const proc = spawn(process.execPath, ['--input-type=module', '-e', source, home, games, outside, tag]);
    t.after(() => proc.kill('SIGKILL'));
    let out = '';
    let err = '';
    proc.stderr.on('data', data => (err += data));
    const ready = new Promise(resolve =>
      proc.stdout.on('data', data => {
        out += data;
        if (out.includes('ready\n')) resolve();
      })
    );
    const done = new Promise(resolve => proc.on('exit', code => resolve({ code, err })));
    return { proc, ready, done };
  });
  await Promise.all(runs.map(run => run.ready));
  for (const run of runs) run.proc.stdin.end('go\n');
  for (const { code, err } of await Promise.all(runs.map(run => run.done))) assert.equal(code, 0, err);
  const cfg = JSON.parse(fs.readFileSync(path.join(home, 'workspace.json'), 'utf8'));
  assert.deepEqual(cfg.externalProjects.map(project => project.id).sort(), ids.sort());
});

test('an absent workspace.json is written with the defaults', t => {
  const home = tempDir(t, 'fresh');
  const workspace = new WorkspaceManager({ templatesRoot: tempDir(t, 'games'), homeDir: home });
  const cfg = JSON.parse(fs.readFileSync(path.join(home, 'workspace.json'), 'utf8'));
  assert.equal(cfg.userWorkspaceRoot, path.join(home, 'projects'));
  assert.deepEqual(filesKeptAside(home), []);
  assert.equal(workspace.getUserWorkspaceRoot(), path.join(home, 'projects'));
});

test('a cut-short provider file is kept aside before any save writes the settings again', t => {
  const told = problems(t);
  const home = tempDir(t, 'byok');
  const hub = new MultimodalByokHub(home);
  hub.saveConfig({ preferredCli: 'codex', providers: { deepseek: { apiKey: 'sk-test-not-a-real-key' } } });
  const file = path.join(home, 'providers.local.json');
  const cut = fs.readFileSync(file).subarray(0, 300);
  fs.writeFileSync(file, cut);
  hub.saveConfig({ studioReviewRounds: 1 });
  const [aside] = filesKeptAside(home);
  assert.ok(aside, 'the cut file is kept');
  assert.deepEqual(fs.readFileSync(aside.file), cut);
  assert.equal(told.at(-1).code, 'MOVED_ASIDE');
  assert.equal(told.at(-1).file, file);
  // No copy of the keys is kept beside the file.
  assert.equal(fs.existsSync(file + '.bak'), false);
});

test("a game's pins survive an unreadable pins file", t => {
  const told = problems(t);
  const home = tempDir(t, 'memory');
  const games = tempDir(t, 'memory-games');
  const dir = path.join(games, 'pin-game');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'pin-game' }));
  const memory = new MemoryEngine(games, null, home);
  memory.setPin('pin-game', { key: 'speed', value: 3 });
  memory.setPin('pin-game', { key: 'gravity', value: 9 });
  const file = path.join(dir, '.wing', 'pins.json');
  fs.writeFileSync(file, fs.readFileSync(file).subarray(0, 20));
  const pins = memory.setPin('pin-game', { key: 'jump', value: 5 });
  assert.deepEqual(
    pins.map(pin => pin.key),
    ['speed', 'jump']
  );
  assert.equal(told.at(-1).code, 'RESTORED_FROM_PREVIOUS');
  assert.equal(filesKeptAside(path.dirname(file)).length, 1);
});

test('a project whose manifest does not parse is listed as damaged, not hidden', t => {
  const home = tempDir(t, 'damaged');
  const workspace = new WorkspaceManager({ templatesRoot: tempDir(t, 'games'), homeDir: home });
  const dir = path.join(workspace.getUserWorkspaceRoot(), 'tide-game');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'wing.project.json'), '{"id": "tide-ga');
  const catalog = workspace.listCatalog();
  assert.deepEqual(catalog.userProjects, []);
  assert.equal(catalog.damagedProjects.length, 1);
  assert.equal(catalog.damagedProjects[0].id, 'tide-game');
  assert.equal(catalog.damagedProjects[0].diskPath, path.resolve(dir));
  assert.equal(catalog.damagedProjects[0].damaged, true);
  assert.match(catalog.damagedProjects[0].problem, /JSON/);
  // The manifest is the creator's: listing it never moves or rewrites it.
  assert.equal(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'), '{"id": "tide-ga');
});

test('the hub is told what Wing kept aside, again after a restart, and which projects are damaged', async t => {
  const { createWingServer } = await import('../server/index.mjs');
  const home = tempDir(t, 'server-home');
  const gamesRoot = tempDir(t, 'server-games');
  fs.writeFileSync(path.join(home, 'workspace.json'), '{"schemaVersion": 1, "userWorkspa');
  const project = path.join(home, 'projects', 'tide-game');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, 'wing.project.json'), '{"id"');
  const start = async () => {
    const app = await createWingServer({ gamesRoot, homeDir: home, port: 0, protectTemplates: true });
    t.after(() => app.close());
    const get = async route => (await fetch(app.url + route)).json();
    return { app, get };
  };

  const first = await start();
  const workspace = await first.get('/api/workspace');
  assert.deepEqual(
    workspace.damagedProjects.map(item => item.id),
    ['tide-game']
  );
  assert.deepEqual(
    workspace.storageProblems.map(problem => [problem.code, problem.file]),
    [['MOVED_ASIDE', path.join(home, 'workspace.json')]]
  );
  assert.equal((await first.get('/api/bootstrap')).storageProblems.length, 1);
  await first.app.close();

  // A notice nobody saw is made again from the bytes kept aside in Wing's home.
  const second = await start();
  const again = await second.get('/api/workspace');
  assert.deepEqual(
    again.storageProblems.map(problem => [problem.code, problem.file]),
    [['KEPT_ASIDE', path.join(home, 'workspace.json')]]
  );
  assert.equal(again.storageProblems[0].movedTo, workspace.storageProblems[0].movedTo);
});
