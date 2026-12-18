// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { agentChange, applyAgentChange, commitAgentEdit } from '../server/project/agent-undo.mjs';
import { readProject, commitProjectSync } from '../server/project/commit.mjs';
import { prepareStudioEdit, applyStudioEdit } from '../server/game-studio.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

async function edit(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-studio-concurrent-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
  const target = path.join(home, 'source'),
    dir = path.join(home, 'candidate');
  const put = (root, file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  put(target, 'src/main.ts', 'initial');
  put(target, 'assets/a.txt', 'old');
  put(target, 'wing.project.json', '{"id":"story"}');
  const ids = { projectId: 'story', previewId: 'studio-test' };
  await prepareStudioEdit({ ...ids, source: target, dir, request: 'Edit the story' });
  return {
    put,
    target,
    dir,
    read: name => fs.readFileSync(path.join(target, name), 'utf8'),
    apply: agentIntent => applyStudioEdit({ ...ids, target, dir, agentIntent })
  };
}

test('studio takes only agent changes without deleting later files or reverting concurrent edits', async t => {
  const { put, target, dir, apply, read } = await edit(t);
  put(target, 'src/new.ts', 'my new level');
  put(target, 'src/main.ts', 'my edit');
  put(dir, 'src/other.ts', 'candidate');
  apply();
  assert.equal(read('src/other.ts'), 'candidate');
  assert.equal(read('src/new.ts'), 'my new level');
  assert.equal(read('src/main.ts'), 'my edit');
});

test('a simultaneous addition or a changed deletion blocks every change, including assets', async t => {
  const { put, target, dir, apply, read } = await edit(t);
  put(target, 'src/new.ts', 'mine');
  put(dir, 'src/new.ts', 'theirs');
  put(dir, 'src/main.ts', 'new');
  assert.throws(apply, { status: 409 });
  assert.equal(read('src/new.ts'), 'mine');
  assert.equal(read('src/main.ts'), 'initial');
  fs.unlinkSync(path.join(dir, 'src/new.ts'));
  fs.unlinkSync(path.join(dir, 'assets/a.txt'));
  put(target, 'assets/a.txt', 'changed');
  assert.throws(apply, { status: 409 });
  assert.equal(read('assets/a.txt'), 'changed');
  assert.equal(read('src/main.ts'), 'initial');
});

test('a nested link replacing a copied directory is never interpreted as a deletion', async t => {
  const { target, dir, apply, read } = await edit(t);
  const src = path.join(dir, 'src');
  fs.renameSync(src, path.join(path.dirname(dir), 'stash'));
  fs.mkdirSync(src);
  fs.symlinkSync(path.join(dir, 'assets'), path.join(src, 'linked'), 'junction');
  assert.throws(apply, { status: 409 });
  assert.equal(read('src/main.ts'), 'initial');
});

test('studio and its consecutive iteration undo and redo as a single guarded change', async t => {
  const { put, target, dir, apply, read } = await edit(t);
  assert.equal(agentChange(target), null);
  const agentIntent = {};
  put(dir, 'src/main.ts', 'stage one');
  put(dir, 'src/battle.ts', 'boss');
  fs.unlinkSync(path.join(dir, 'assets/a.txt'));
  apply(agentIntent);
  const partial = agentChange(target);
  commitAgentEdit(target, {
    kind: 'iterate',
    agentIntent,
    changes: {
      'src/main.ts': { before: 'stage one', after: 'stage two' },
      'wing.project.json': { before: '{"id":"story"}', after: '{"revision":2}' }
    }
  });
  const current = readProject(target, () => agentChange(target));
  assert.equal(current.operationId, partial.operationId);
  assert.equal(current.direction, 'undo');
  assert.deepEqual(current.files, ['assets/a.txt', 'src/battle.ts', 'src/main.ts', 'wing.project.json']);
  assert.throws(() => applyAgentChange(target, partial), { status: 409 });
  const reverse = applyAgentChange(target, current);
  assert.equal(reverse.direction, 'redo');
  assert.equal(read('src/main.ts'), 'initial');
  assert.equal(read('assets/a.txt'), 'old');
  assert.equal(read('wing.project.json'), '{"id":"story"}');
  assert.ok(!fs.existsSync(path.join(target, 'src/battle.ts')));
  assert.throws(() => applyAgentChange(target, current), { status: 409 });
  assert.equal(applyAgentChange(target, reverse).direction, 'undo');
  assert.equal(read('src/main.ts'), 'stage two');
  assert.equal(read('src/battle.ts'), 'boss');
  assert.ok(!fs.existsSync(path.join(target, 'assets/a.txt')));
});

test('a new level, a new reference or a later direct edit blocks the entire inverse', async t => {
  const { put, target, dir, apply, read } = await edit(t);
  put(dir, 'src/main.ts', 'proposed');
  put(dir, 'src/added.ts', 'added');
  apply();
  const saved = agentChange(target);
  put(target, 'levels/level.json', '{"logic":"src/added.ts"}');
  assert.throws(() => applyAgentChange(target, saved), { status: 409 });
  fs.unlinkSync(path.join(target, 'levels/level.json'));
  put(target, 'assets/a.txt', 'src/added.ts');
  assert.throws(() => applyAgentChange(target, saved), { status: 409 });
  put(target, 'assets/a.txt', 'old');
  put(target, '.wing/pins.json', '{"pins":[{"key":"speed","value":2}]}');
  assert.throws(() => applyAgentChange(target, saved), { status: 409 });
  fs.unlinkSync(path.join(target, '.wing/pins.json'));
  put(target, 'src/main.ts', 'external');
  assert.throws(() => applyAgentChange(target, saved), { status: 409 });
  assert.equal(read('src/main.ts'), 'external');
  assert.equal(read('src/added.ts'), 'added');
});

test('independent iterations never merge and a later save invalidates the action', async t => {
  const { target, read } = await edit(t);
  const save = (before, after) =>
    commitAgentEdit(target, { kind: 'iterate', changes: { 'src/main.ts': { before, after } } });
  save('initial', 'one');
  const first = agentChange(target);
  save('one', 'two');
  const second = agentChange(target);
  assert.notEqual(first.operationId, second.operationId);
  assert.throws(() => applyAgentChange(target, first), { status: 409 });
  applyAgentChange(target, second);
  assert.equal(read('src/main.ts'), 'one');
  commitProjectSync(target, { changes: { 'assets/a.txt': { before: 'old', after: 'mine' } } });
  assert.equal(agentChange(target), null);
});

test('oversized batches never retain a partial inverse', async t => {
  const { target } = await edit(t);
  commitAgentEdit(target, { kind: 'iterate', changes: { 'src/main.ts': { before: 'initial', after: 'one' } } });
  const changes = Object.fromEntries(
    Array.from({ length: 257 }, (_, i) => ['src/add' + i + '.ts', { before: null, after: 'a' }])
  );
  commitAgentEdit(target, { kind: 'iterate', changes });
  assert.equal(agentChange(target), null);
});

test('a process exit during the inverse leaves both the cursor and the full original change available', async t => {
  const { put, target, dir, apply, read } = await edit(t);
  put(dir, 'src/main.ts', 'new');
  put(dir, 'assets/a.txt', 'changed');
  apply();
  const saved = agentChange(target);
  const module = new URL('../server/project/agent-undo.mjs', import.meta.url).href;
  const command = [
    "import fs from 'node:fs';import path from 'node:path';",
    'import {applyAgentChange} from ' + JSON.stringify(module) + ';',
    'const rename=fs.renameSync; const root=fs.realpathSync.native(process.argv[1]);',
    'fs.renameSync=(from,to)=>{rename(from,to);if(to.startsWith(root+path.sep))process.exit(83)};',
    'applyAgentChange(root,JSON.parse(process.argv[2]));'
  ].join('\n');
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', command, target, JSON.stringify(saved)], {
    timeout: 10000
  });
  assert.equal(child.status, 83, String(child.stderr));
  assert.deepEqual(agentChange(target), saved);
  assert.equal(read('src/main.ts'), 'new');
  assert.equal(read('assets/a.txt'), 'changed');
  const redo = applyAgentChange(target, saved);
  assert.equal(redo.direction, 'redo');
  assert.equal(read('src/main.ts'), 'initial');
  assert.equal(read('assets/a.txt'), 'old');
});

test('a new level written during generation cannot lose the new asset it already references', async t => {
  const { put, target, dir, apply, read } = await edit(t);
  put(target, 'src/later.ts', 'export const hero="assets/hero.svg";');
  put(dir, 'assets/hero.svg', 'image');
  const agentIntent = {};
  apply(agentIntent);
  commitAgentEdit(target, {
    kind: 'iterate',
    agentIntent,
    changes: { 'wing.project.json': { before: '{"id":"story"}', after: '{"revision":2}' } }
  });
  assert.equal(agentChange(target), null);
  assert.equal(read('assets/hero.svg'), 'image');
  assert.equal(read('src/later.ts'), 'export const hero="assets/hero.svg";');
});
