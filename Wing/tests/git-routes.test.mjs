// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { createWingServer } from '../server/index.mjs';
import { projectKey } from '../server/workspace-manager.mjs';

const cli = path.join(import.meta.dirname, '../bin/egret-wing.mjs');

async function fixture(t, { template = false, identity = true } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-git-workbench-')));
  const homeDir = path.join(root, 'wing-home');
  const gamesRoot = path.join(root, 'games');
  const id = template ? 'five-lanterns' : 'my-game';
  const dir = path.join(gamesRoot, id);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(
    config,
    '[user]\nuseConfigOnly = true\n' + (identity ? 'name = Local Tester\nemail = local@example.invalid\n' : '')
  );
  const env = {
    GIT_CONFIG_GLOBAL: config,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CEILING_DIRECTORIES: root,
    EGRET_WING_HOME: homeDir,
    HOME: root,
    USERPROFILE: root
  };
  const original = { ...process.env };
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      for (const k of Object.keys(env)) {
        if (original[k] === undefined) delete process.env[k];
        else process.env[k] = original[k];
      }
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  for (const k of [
    'GIT_AUTHOR_NAME',
    'GIT_AUTHOR_EMAIL',
    'GIT_COMMITTER_NAME',
    'GIT_COMMITTER_EMAIL',
    'GIT_CONFIG_COUNT',
    'GIT_CONFIG_PARAMETERS',
    'GIT_DIR',
    'GIT_INDEX_FILE',
    'GIT_WORK_TREE'
  ]) {
    env[k] = undefined;
    delete process.env[k];
  }
  for (const [k, v] of Object.entries(env)) if (v !== undefined) process.env[k] = v;
  fs.mkdirSync(dir, { recursive: true });
  const manifest = path.join(dir, 'wing.project.json');
  fs.writeFileSync(
    manifest,
    JSON.stringify({ id, title: '本地游戏', mode: '2d', revision: 1, width: 450, height: 960 })
  );
  fs.writeFileSync(path.join(dir, 'game.mjs'), 'export const score = 10;\n');
  fs.writeFileSync(path.join(dir, 'tuning.json'), '{"parameters":[]}');
  fs.writeFileSync(path.join(dir, 'slots.json'), '{"slots":[]}');
  const key = projectKey({ id, dir });
  app = await createWingServer({ gamesRoot, homeDir, port: 0, protectTemplates: true });
  const call = async (verb, body, headers = {}, projectId = id) => {
    const result = await fetch(app.url + '/api/projects/' + projectId + '/git/' + verb, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { origin: app.url, 'x-wing-project-key': key, 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: result.status, data: await result.json().catch(() => null) };
  };
  const run = (...args) =>
    spawnSync(process.execPath, [cli, 'git', ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  return { call, app, id, key, dir, git, run, manifest, config, homeDir };
}

test('version routes require the workbench origin, physical key and exact inputs before touching Git', async t => {
  const { call, app, dir, key } = await fixture(t);
  const history = await call('history');
  assert.equal(history.status, 200);
  assert.deepEqual(history.data.versions, []);
  assert.equal(history.data.projectKey, key);
  assert.equal((await call('save', {}, { origin: 'http://localhost:4444' })).status, 403);
  const boot = await (await fetch(app.url + '/api/bootstrap')).json();
  assert.equal((await call('save', {}, { origin: boot.previewOrigin })).status, 403);
  assert.equal((await call('save', {}, { 'x-wing-project-key': '' })).status, 400);
  assert.equal((await call('save', {}, { 'x-wing-project-key': '0'.repeat(64) })).status, 409);
  assert.equal((await call('save', { dir: '../other' })).status, 400);
  assert.equal((await call('save', { message: 'two\nlines' })).status, 400);
  assert.equal((await call('restore', { hash: 'main' })).status, 400);
  assert.equal((await call('play', { hash: 'HEAD' })).status, 400);
  assert.equal((await call('save')).status, 405);
  assert.equal(fs.existsSync(path.join(dir, '.git')), false);
});

test('an interface that does not exist answers 404 in words, not with the page of the workbench', async t => {
  const { app } = await fixture(t);
  for (const method of ['GET', 'POST']) {
    const answer = await fetch(app.url + '/api/no-such-interface', {
      method,
      headers: { origin: app.url, 'Content-Type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined
    });
    assert.equal(answer.status, 404);
    assert.match((await answer.json()).error, /no-such-interface/);
  }
});

test('incomplete configuration does not create an unusable version, and history stays readable', async t => {
  const { call, dir, run, git } = await fixture(t);
  const tuning = path.join(dir, 'tuning.json');
  fs.unlinkSync(tuning);
  const cli = run('save', '--project', '.');
  assert.equal(cli.status, 1);
  assert.equal(JSON.parse(cli.stderr).code, 'GIT_GAME_INVALID');
  assert.ok(!fs.existsSync(path.join(dir, '.git')));
  fs.writeFileSync(tuning, '{"parameters":[]}');
  const stored = await call('save', {});
  assert.equal(stored.status, 200);
  fs.writeFileSync(tuning, '{');
  assert.equal((await call('save', {})).data.code, 'GIT_GAME_INVALID');
  assert.equal(git('rev-list', '--count', 'HEAD'), '1');
  assert.equal((await call('history')).data.versions[0].hash, stored.data.version.hash);
});

test('the CLI and workbench use the same local history and skip unchanged saves', async t => {
  const { run, call, git, id, dir } = await fixture(t);
  const first = await call('save', {});
  assert.equal(first.status, 200, first.data?.error);
  assert.equal(first.data.projectId, id);
  assert.equal(first.data.created, true);
  assert.equal(first.data.version.hash, git('rev-parse', 'HEAD'));
  assert.equal(Object.hasOwn(first.data, 'bundle'), false);
  const current = run('history', '--project', '.');
  assert.equal(current.status, 0, current.stderr);
  assert.deepEqual(JSON.parse(current.stdout).versions[0], first.data.version);
  fs.writeFileSync(path.join(dir, 'game.mjs'), 'export const score = 11;\n');
  const second = run('save', '--project=' + dir, '--message', '得分增至十一');
  assert.equal(second.status, 0, second.stderr);
  const saved = JSON.parse(second.stdout);
  assert.equal(saved.created, true);
  assert.equal(saved.version.summary, '得分增至十一');
  assert.equal((await call('save', {})).data.created, false);
  assert.equal(git('rev-list', '--count', 'HEAD'), '2');
  assert.equal((await call('history')).data.versions[0].hash, saved.version.hash);
  for (const args of [
    ['push', '--project', '.'],
    ['save', '--project', '..'],
    ['save', '--force'],
    ['history', '--project', '.', '--message', 'edit']
  ]) {
    const invalid = run(...args);
    assert.equal(invalid.status, 1, invalid.stderr);
    assert.ok(JSON.parse(invalid.stderr).error);
  }
  assert.equal(git('rev-list', '--count', 'HEAD'), '2');
});

test('a trial closes even after moving the project, and retrying a restore never overwrites the live game', async t => {
  const { call, key, dir, homeDir, git } = await fixture(t);
  const saved = await call('save', {});
  assert.equal(saved.status, 200, saved.data?.error);
  const hash = saved.data.version.hash;
  const current = path.join(dir, 'game.mjs');
  fs.writeFileSync(current, 'export const score = 55;\n');
  const trial = await call('play', { hash });
  assert.equal(trial.status, 200, trial.data?.error);
  assert.equal((await fetch(trial.data.url)).status, 200);
  const historical = await fetch(new URL('/games-live/my-game/game.mjs?rev=' + hash, trial.data.url));
  assert.match(await historical.text(), /score = 10/);
  assert.equal(
    (await call('close', { token: trial.data.token }, { 'x-wing-project-key': '0'.repeat(64) })).data.closed,
    false
  );
  const headers = { 'x-wing-operation': 'restore-version-once' };
  const restored = await call('restore', { hash }, headers);
  assert.equal(restored.status, 200, restored.data?.error);
  assert.equal(restored.data.autoForked, true);
  assert.notEqual(restored.data.projectKey, key);
  assert.equal(restored.data.bundle.project.projectKey, restored.data.projectKey);
  assert.equal((await call('restore', { hash }, headers)).data.projectId, restored.data.projectId);
  const projects = path.join(homeDir, 'projects');
  assert.deepEqual(fs.readdirSync(projects), [restored.data.projectId]);
  assert.match(fs.readFileSync(path.join(projects, restored.data.projectId, 'game.mjs'), 'utf8'), /score = 10/);
  assert.match(fs.readFileSync(current, 'utf8'), /score = 55/);
  assert.equal(git('rev-parse', 'HEAD'), hash);
  fs.renameSync(dir, dir + '-moved');
  assert.equal((await call('close', { token: trial.data.token })).data.closed, true);
  await assert.rejects(fetch(trial.data.url));
});

test('a failed first template save identifies the published copy so retrying can reuse it', async t => {
  const { call, id, dir, config, run, homeDir } = await fixture(t, { template: true, identity: false });
  assert.equal((await call('history')).data.template, true);
  assert.equal(run('save', '--project', '.').status, 1);
  assert.equal(fs.existsSync(path.join(dir, '.git')), false);
  const first = await call('save', {});
  assert.ok(first.status >= 400);
  assert.equal(first.data.autoForked, true, first.data.error);
  assert.notEqual(first.data.projectId, id);
  assert.equal(first.data.bundle.project.projectKey, first.data.projectKey);
  fs.appendFileSync(config, 'name = Local Tester\nemail = local@example.invalid\n');
  const result = await call('save', {}, { 'x-wing-project-key': first.data.projectKey }, first.data.projectId);
  assert.equal(result.status, 200, result.data?.error);
  assert.equal(result.data.created, true);
  assert.equal(fs.existsSync(path.join(dir, '.git')), false);
  assert.deepEqual(fs.readdirSync(path.join(homeDir, 'projects')), [first.data.projectId]);
});
