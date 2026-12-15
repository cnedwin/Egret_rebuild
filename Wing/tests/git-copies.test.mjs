// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createGitCopies } from '../server/project/git-copies.mjs';
import { sendJson, serveStaticFile } from '../server/workbench/http.mjs';
import { WorkspaceManager, projectKey } from '../server/workspace-manager.mjs';

// Real commits are confined to temporary repositories even if this process came from a Git hook.
for (const key of Object.keys(process.env)) if (/^GIT_/i.test(key)) delete process.env[key];
process.env.GIT_CONFIG_GLOBAL = os.devNull;
process.env.GIT_CONFIG_NOSYSTEM = '1';

function fixture(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-git-copies-')));
  const homeDir = path.join(root, 'home');
  const templatesRoot = path.join(root, 'games');
  const id = 'harbour';
  const dir = path.join(templatesRoot, id);
  let copies;
  t.after(async () => {
    try {
      await copies?.dispose();
    } finally {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  const workspace = new WorkspaceManager({ homeDir, templatesRoot });
  copies = createGitCopies({
    workspace,
    previewOptions: {
      publicDir: path.join(import.meta.dirname, '../public'),
      workbenchPort: 0,
      sendJson,
      serveStaticFile
    },
    frameAncestors: () => ['http://localhost:5179']
  });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Wing Test');
  git('config', 'user.email', 'wing@example.invalid');
  const put = (key, value) => fs.writeFileSync(path.join(dir, key), value);
  const manifest = id => put('wing.project.json', JSON.stringify({ id, title: '渡口', revision: 8, mode: '2d' }));
  const commit = message => {
    git('add', '.');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  manifest('elsewhere');
  put('game.mjs', 'export const scene = "first";');
  put('tuning.json', JSON.stringify({ parameters: [{ key: 'score', value: 7 }] }));
  put(
    'slots.json',
    JSON.stringify({ slots: [{ id: 'river', kind: 'sprite2d', url: '/games-live/harbour/assets/river.png' }] })
  );
  put('assets/river.png', Buffer.from([0, 127, 255]));
  const wrong = commit('Earlier occupant');
  manifest(id);
  const first = commit('Opening');
  put('game.mjs', 'export const scene = "second";');
  put('tuning.json', JSON.stringify({ parameters: [{ key: 'score', value: 25 }] }));
  put('assets/river.png', Buffer.from([0, 129, 255]));
  const last = commit('Afternoon');
  put('assets/river.png', Buffer.from([0, 130, 255]));
  put('draft.txt', 'pending');
  const source = workspace.requireProject(id);
  return { copies, workspace, dir, source, first, last, wrong, git };
}

test('a Git trial uses its complete old tree and a separate read-only stage, then releases it', async t => {
  const { copies, workspace, source, first, last, dir } = fixture(t);
  const trial = await copies.play(source, first);
  const second = await copies.play(source, last);
  const origin = new URL(trial.url);
  const read = (file, base = origin) => fetch(new URL('/games-live/harbour/' + file, base));
  assert.notEqual(new URL(second.url).origin, origin.origin);
  await assert.rejects(copies.play(source, last), { code: 'GIT_TRIAL_LIMIT' });
  assert.equal(origin.hostname, '127.0.0.1');
  assert.equal(origin.searchParams.get('project'), source.id);
  assert.equal(origin.searchParams.get('rev'), first);
  const stage = await fetch(origin);
  assert.equal(stage.status, 200);
  assert.match(stage.headers.get('content-security-policy'), /worker-src 'none'/);
  assert.equal(stage.headers.get('permissions-policy'), 'payment=()');
  assert.equal((await fetch(new URL('/stage.html?project=harbour', origin))).status, 404);
  assert.equal((await read('game.mjs?rev=' + last)).status, 404);
  assert.match(await (await read('game.mjs?rev=' + first)).text(), /first/);
  assert.match(await (await read('game.mjs', second.url)).text(), /second/);
  assert.equal((await (await read('boot.json?rev=' + first)).json()).tuning.score, 7);
  assert.deepEqual([...(await (await read('assets/river.png')).bytes())], [0, 127, 255]);
  assert.equal((await fetch(new URL('/api/bootstrap', origin))).status, 404);
  assert.equal((await fetch(origin, { method: 'POST' })).status, 405);
  assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
  assert.equal((await copies.close({ ...source, id: 'other' }, trial.token)).closed, false);
  const owner = { id: source.id, projectKey: projectKey(source) };
  fs.renameSync(dir, dir + '-moved');
  assert.equal((await copies.close(owner, trial.token)).closed, true);
  await assert.rejects(fetch(origin));
  await copies.dispose();
  await assert.rejects(fetch(second.url));
});

test('restoring a Git version publishes only an independent personal copy and leaves HEAD and drafts alone', async t => {
  const { copies, workspace, source, first, last, wrong, dir, git } = fixture(t);
  const prior = git('status', '--porcelain');
  await assert.rejects(copies.play(source, wrong));
  await assert.rejects(copies.restore(source, wrong));
  assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), []);
  const restored = await copies.restore(source, first);
  assert.notEqual(restored.id, source.id);
  assert.equal(restored.forkedFrom, source.id);
  assert.ok(restored.title.includes(first.slice(0, 8)));
  assert.equal(restored.isTemplate, false);
  const copy = workspace.requireProject(restored.id);
  assert.equal(copy.storageSource, 'workspace');
  assert.deepEqual(fs.readdirSync(workspace.getUserWorkspaceRoot()), [copy.id]);
  assert.equal(fs.existsSync(path.join(copy.dir, '.git')), false);
  assert.equal(fs.existsSync(path.join(copy.dir, 'draft.txt')), false);
  assert.match(fs.readFileSync(path.join(copy.dir, 'game.mjs'), 'utf8'), /first/);
  assert.deepEqual([...fs.readFileSync(path.join(copy.dir, 'assets/river.png'))], [0, 127, 255]);
  assert.deepEqual([...fs.readFileSync(path.join(dir, 'assets/river.png'))], [0, 130, 255]);
  assert.equal(git('rev-parse', 'HEAD'), last);
  assert.equal(git('status', '--porcelain'), prior);
  const nested = path.join(dir, 'nested');
  workspace.setUserWorkspaceRoot(nested);
  await assert.rejects(copies.restore(source, first));
  assert.deepEqual(fs.readdirSync(nested), []);
});
