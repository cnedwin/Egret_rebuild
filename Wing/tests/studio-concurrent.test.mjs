// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { agentChange, agentInputProof, applyAgentChange, commitAgentEdit } from '../server/project/agent-undo.mjs';
import { readProject, commitProjectSync } from '../server/project/commit.mjs';
import { prepareStudioEdit, applyStudioEdit } from '../server/game-studio.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
const wingHome = isolateWingHome();

async function edit(t, files = {}) {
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
  for (const [name, value] of Object.entries(files)) put(target, name, JSON.stringify(value, null, 2));
  const ids = { projectId: 'story', previewId: 'studio-test' };
  const slots = files['slots.json']?.slots;
  await prepareStudioEdit({ ...ids, source: target, dir, slots, request: 'Edit the story' });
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

test('a slider, a slot, a table and a store page the creator changed meanwhile are joined with the agent’s', async t => {
  const { put, target, dir, read } = await edit(t, {
    'tuning.json': { parameters: [{ key: 'speed', label: '速度', value: 3, min: 1, max: 9 }] },
    'release.json': { version: '1.0.0', summary: { zh: '拾贝' } },
    'slots.json': { slots: [{ id: 'hero', kind: 'sprite2d', label: '主角', url: '/games-live/story/assets/a.svg' }] },
    'tables.json': {
      shells: {
        label: '贝壳',
        rows: [
          { id: 'conch', price: 5 },
          { id: 'pearl', price: 9 }
        ]
      }
    }
  });
  const json = value => JSON.stringify(value, null, 2);
  // The creator, on the game.
  put(target, 'tuning.json', json({ parameters: [{ key: 'speed', label: '速度', value: 8, min: 1, max: 9 }] }));
  put(target, 'assets/hero-upload-1.png', 'my own picture');
  put(
    target,
    'slots.json',
    json({
      slots: [{ id: 'hero', kind: 'sprite2d', label: '主角', url: '/games-live/story/assets/hero-upload-1.png' }]
    })
  );
  put(
    target,
    'tables.json',
    json({
      shells: {
        label: '贝壳',
        rows: [
          { id: 'conch', price: 7 },
          { id: 'pearl', price: 9 }
        ]
      }
    })
  );
  put(target, 'release.json', json({ version: '1.0.0', summary: { zh: '捡贝壳' }, tagline: '捡贝壳' }));
  // The agent, on its copy.
  put(dir, 'src/main.ts', 'the tide');
  put(dir, 'release.json', json({ version: '1.0.0', summary: { zh: '赶潮' }, description: '潮水会赶人' }));
  put(
    dir,
    'tuning.json',
    json({
      parameters: [
        { key: 'speed', label: '速度', value: 4, min: 1, max: 9 },
        { key: 'tide', value: 2 }
      ]
    })
  );
  put(
    dir,
    'tables.json',
    json({
      shells: {
        label: '贝壳',
        rows: [
          { id: 'conch', price: 5 },
          { id: 'pearl', price: 12 },
          { id: 'coral', price: 1 }
        ]
      }
    })
  );
  const applied = applyStudioEdit({
    projectId: 'story',
    previewId: 'studio-test',
    target,
    dir,
    finalizeSlots: slots => [...slots, { id: 'tide', kind: 'sprite2d', url: '' }]
  });
  assert.equal(read('src/main.ts'), 'the tide');
  assert.deepEqual(
    JSON.parse(read('tables.json')).shells.rows.map(row => [row.id, row.price]),
    [
      ['conch', 7],
      ['pearl', 12],
      ['coral', 1]
    ]
  );
  assert.deepEqual(
    JSON.parse(read('slots.json')).slots.map(slot => [slot.id, slot.url]),
    [
      ['hero', '/games-live/story/assets/hero-upload-1.png'],
      ['tide', '']
    ]
  );
  assert.equal(read('assets/hero-upload-1.png'), 'my own picture');
  const page = JSON.parse(read('release.json'));
  assert.deepEqual([page.summary.zh, page.tagline, page.description], ['捡贝壳', '捡贝壳', '潮水会赶人']);
  // Of all that, the speed and the summary alone were changed by both, and are the creator's.
  assert.equal(JSON.parse(read('tuning.json')).parameters.find(entry => entry.key === 'speed').value, 8);
  assert.equal(JSON.parse(read('tuning.json')).parameters.find(entry => entry.key === 'tide').value, 2);
  assert.deepEqual(applied.yours, ['速度', '商店页的简介']);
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

test('the way back is offered only while it leads back: not after a file was changed since, and again when it is as it was', async t => {
  const { put, target, dir, apply } = await edit(t);
  put(dir, 'src/main.ts', 'the tide');
  apply();
  assert.equal(agentChange(target)?.direction, 'undo');
  const record = path.join(target, 'src/main.ts');
  put(target, 'src/main.ts', 'the tide, by hand');
  assert.equal(agentChange(target), null);
  fs.writeFileSync(record, 'the tide');
  assert.equal(agentChange(target)?.direction, 'undo');
  // What the inverse would write is told as well: the journal and the history lie in `.wing`, which the proof passes.
  put(target, 'levels/new.json', '{}');
  assert.equal(agentChange(target), null);
  fs.rmSync(path.join(target, 'levels'), { recursive: true });
  const back = applyAgentChange(target, agentChange(target));
  assert.equal(back.direction, 'redo');
  put(target, 'src/main.ts', 'something else');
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

// The history of a game holds its source for each of its versions: a large game had no way back after a few edits.
test('an edit of a game with a long history is undone and done again', async t => {
  const { target, read } = await edit(t);
  const source = Array.from({ length: 20_000 }, (_, line) => `const line${line} = ${(line * 7919) % 104_729};`).join(
    '\n'
  );
  const versions = Array.from({ length: 20 }, (_, revision) => ({ revision, code: `${source}\n// r${revision}` }));
  const [before, after] = [versions.slice(0, 19), versions.slice(1)].map(revisions => JSON.stringify({ revisions }));
  assert.ok(before.length + after.length > 16 * 1024 * 1024);
  fs.mkdirSync(path.join(target, '.wing'), { recursive: true });
  fs.writeFileSync(path.join(target, '.wing/revisions.json'), before);
  commitAgentEdit(target, {
    kind: 'iterate',
    changes: {
      'src/main.ts': { before: 'initial', after: 'the tide' },
      'src/empty.ts': { before: null, after: '' },
      '.wing/revisions.json': { before, after }
    }
  });
  const reverse = applyAgentChange(target, agentChange(target));
  assert.deepEqual([read('src/main.ts'), read('.wing/revisions.json') === before], ['initial', true]);
  assert.ok(!fs.existsSync(path.join(target, 'src/empty.ts')));
  assert.equal(applyAgentChange(target, reverse).direction, 'undo');
  assert.deepEqual([read('src/main.ts'), read('.wing/revisions.json') === after], ['the tide', true]);
  assert.equal(read('src/empty.ts'), '');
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

// Wing 1.6 told the game an edit was made of by its design folder too, and kept the bytes of its files in Base64.
// Without either, no edit made before an update could be undone after it.
test('an edit an earlier Wing recorded is undone and done again', async t => {
  const { put, target, dir, apply, read } = await edit(t);
  put(target, 'design/reference-1.png', 'a picture the creator gave');
  put(dir, 'src/main.ts', 'stage one');
  const whole = () => agentInputProof(target, { whole: true });
  const original = whole();
  apply({});
  const saved = agentChange(target);
  assert.notEqual(whole(), agentInputProof(target));
  // The record as that Wing wrote it.
  const folder = path.join(wingHome, 'commits-v1');
  const files = fs.readdirSync(folder).filter(name => name.endsWith('.sqlite'));
  let written = 0;
  for (const name of files) {
    const db = new DatabaseSync(path.join(folder, name));
    const table = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='agent_change'").get();
    const row = table && db.prepare('SELECT * FROM agent_change WHERE id=?').get(saved.operationId);
    if (row) {
      const kept = text => (text === null ? null : Buffer.from(text).toString('base64'));
      const data = JSON.stringify([['src/main.ts', [kept('initial'), kept('stage one')]]]);
      const digest = createHash('sha256')
        .update(JSON.stringify([row.id, original, whole(), data]))
        .digest('hex');
      db.prepare('UPDATE agent_change SET original=?, edited=?, digest=?, data=?').run(original, whole(), digest, data);
      written++;
    }
    db.close();
  }
  assert.equal(written, 1);
  const reverse = applyAgentChange(target, saved);
  assert.equal(reverse.direction, 'redo');
  assert.equal(read('src/main.ts'), 'initial');
  assert.equal(applyAgentChange(target, reverse).direction, 'undo');
  assert.equal(read('src/main.ts'), 'stage one');
});

test('an undo is no longer offered after an affected private history file changes', async t => {
  const { target, put } = await edit(t);
  commitAgentEdit(target, {
    kind: 'iterate',
    changes: { '.wing/revisions.json': { before: null, after: '[]' } }
  });
  assert.equal(agentChange(target)?.direction, 'undo');
  put(target, '.wing/revisions.json', '[1]');
  assert.equal(agentChange(target), null);
  put(target, '.wing/revisions.json', '[]');
  assert.equal(agentChange(target)?.direction, 'undo');
});
