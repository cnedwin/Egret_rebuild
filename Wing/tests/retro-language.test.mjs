// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { queryLanguage, closeLanguage } from '../server/retro-language.mjs';
const dir = fileURLToPath(new URL('../games/five-lanterns', import.meta.url));
const engineDir = fileURLToPath(new URL('../vendor/', import.meta.url));
const input = { key: 'sample-project', dir, engineDir };
const main = "import { add } from './bonus.ts';\nconst score: number = '限时';\nconst result = add(1, 2);\n";
const files = [
  { path: 'src/main.ts', content: main },
  { path: 'src/bonus.ts', content: 'export function add(left: number, right: number) { return left + right; }' }
];
const ask = (op, extras = {}) =>
  queryLanguage({ ...input, body: { op, files, filePath: 'src/main.ts', line: 2, character: 16, ...extras } });
test('TypeScript service checks unsaved modules, resolves symbols and proposes edits without changing disk', {
  timeout: 30000
}, async t => {
  t.after(closeLanguage);
  const a = await ask('diagnostics');
  assert.ok(
    a.issues.some(d => d.code === 2322 && d.line === 1),
    JSON.stringify(a)
  );
  assert.deepEqual(
    (await ask('diagnostics', { files: [{ path: 'src/main.ts', content: main.replace("'限时'", '5') }, files[1]] }))
      .issues,
    []
  );
  const def = await ask('definition');
  assert.equal(def.locations[0]?.path, 'src/bonus.ts');
  assert.ok((await ask('references')).locations.length >= 3);
  assert.match((await ask('signatureHelp', { character: 21 })).info, /right: number/);
  assert.match((await ask('hover')).info, /add/);
  const proposed = await ask('rename', { name: 'tally', filePath: 'src/bonus.ts', line: 0, character: 17 });
  assert.deepEqual([...new Set(proposed.edits.map(x => x.path))].sort(), ['src/bonus.ts', 'src/main.ts']);
  const move = await ask('move', { filePath: 'src/bonus.ts', to: 'src/prize.ts' });
  assert.ok(
    move.edits.some(e => e.path === 'src/main.ts' && e.text.includes('prize')),
    JSON.stringify(move)
  );
  await assert.rejects(ask('move', { to: '../x.ts' }));
  const wing = await ask('diagnostics', {
    line: 0,
    character: 0,
    files: [
      {
        path: 'src/main.ts',
        content:
          "import type { WingContext } from '@egret/wing/runtime';\ndeclare const wing:WingContext; wing.onUiEvent('reward', e => console.log(e.widgetId));"
      }
    ]
  });
  assert.deepEqual(wing.issues, []);
});
test('language service refuses non-source paths, unrelated commands and invalid positions', async () => {
  for (const overrides of [
    { files: [{ path: 'src/../../unknown.ts', content: '' }] },
    { op: 'unknown' },
    { line: -1 },
    { character: 99999 },
    { files: [] }
  ])
    await assert.rejects(ask('definition', overrides));
});

function localProject(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-lang-guard-'));
  t.after(async () => {
    try {
      await closeLanguage();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
    }
  });
  function write(name, content) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  }
  write('wing.project.json', '{"mode":"2d"}');
  for (const file of files) write(file.path, file.content);
  function edit(op, extras = {}) {
    return queryLanguage({
      ...input,
      dir,
      body: {
        op,
        files,
        filePath: 'src/bonus.ts',
        line: 0,
        character: 17,
        ...(op === 'move' ? { to: 'src/prize.ts' } : { name: 'tally' }),
        ...extras
      }
    });
  }
  return { write, edit };
}

test('a project refactor refuses the entire edit when a read-only test would change', { timeout: 30000 }, async t => {
  const { write, edit } = localProject(t);
  const reference = "import { add } from './bonus.ts';\nadd(2, 3);\n";
  for (const [file, code] of [
    ['src/score.test.ts', reference],
    ['src/tests/level.ts', reference.replace('./bonus.ts', '../bonus.ts')],
    ['src/__tests__/bonus.ts', reference.replace('./bonus.ts', '../bonus.ts')]
  ]) {
    const target = write(file, code);
    for (const op of ['rename', 'move']) {
      await assert.rejects(
        edit(op),
        err => err.code === 'LANGUAGE_READ_ONLY' && err.filePath === file && err.message.includes(file)
      );
      assert.equal(fs.readFileSync(target, 'utf8'), code);
    }
    write(file, 'export const tally = 2;');
  }
  assert.ok((await edit('rename')).edits.some(e => e.path === 'src/main.ts'));
  assert.ok((await edit('move')).edits.some(e => e.path === 'src/main.ts'));
});

test('external consumers outside the active document list block partial renames and moves', {
  timeout: 30000
}, async t => {
  const { write, edit } = localProject(t);
  const path = 'src/new.ts';
  const content = "import { add } from './bonus.ts'; add(2, 4);";
  write(path, content);
  const refreshed = [...files, { path, content }];
  for (const op of ['rename', 'move']) {
    assert.ok((await edit(op, { files: refreshed })).edits.some(e => e.path === path));
    await assert.rejects(edit(op), err => err.code === 'LANGUAGE_READ_ONLY' && err.filePath === path);
    assert.ok((await edit(op, { files: refreshed })).edits.some(e => e.path === path));
  }
  write(path, 'export const other = true;');
  assert.ok((await edit('rename')).edits.some(e => e.path === 'src/main.ts'));
  const testFile = 'tests/rules.test.ts';
  write(testFile, content.replace('./bonus.ts', '../src/bonus.ts'));
  for (const op of ['rename', 'move'])
    await assert.rejects(edit(op), err => err.code === 'LANGUAGE_READ_ONLY' && err.filePath === testFile);
});

test('an oversized module missing from the editor cannot be silently skipped during refactoring', async t => {
  const { write, edit } = localProject(t);
  const file = 'src/consumer.ts';
  write(file, Buffer.alloc(4 * 1024 * 1024 + 1, 32));
  for (const op of ['rename', 'move'])
    await assert.rejects(edit(op), err => err.status === 413 && err.message.includes(file));
});

test('a pending module move replaces its original path in subsequent refactors', { timeout: 30000 }, async t => {
  const { write, edit } = localProject(t);
  const basePath = 'src/old.ts';
  const draft = { path: 'src/new.ts', basePath, content: "import { add } from './bonus.ts'; add(2, 4);" };
  write(basePath, draft.content);
  for (const op of ['rename', 'move']) {
    const result = await edit(op, { files: [...files, draft] });
    assert.ok(result.edits.some(e => e.path === draft.path));
    assert.ok(!result.edits.some(e => e.path === basePath));
  }
  await assert.rejects(edit('rename', { files: [...files, { ...draft, basePath: 'src/main.ts' }] }));
  await assert.rejects(edit('rename', { files: [...files, { ...draft, basePath: '../other.ts' }] }));
  write(draft.path, 'export const mine = true;');
  await assert.rejects(edit('rename', { files: [...files, draft] }));
});

test('read-only test discovery is private to refactors and shares the project analysis limits', {
  timeout: 30000
}, async t => {
  const { write, edit } = localProject(t);
  const caller = "import { add } from '../bonus.ts'; add(1, 2);";
  for (const file of [
    'src/private/real.test.ts',
    'src/other/hidden.spec.ts',
    'src/.cache/test.spec.ts',
    'src/vendor/external.test.ts'
  ])
    write(file, caller);
  write('src/other/wing.project.json', '{"id":"other"}');
  assert.ok((await edit('rename')).edits.length);
  const file = 'src/run.spec.ts';
  write(file, Buffer.alloc(4 * 1024 * 1024 + 1, 32));
  assert.ok((await edit('references')).locations.every(row => row.path !== file));
  assert.ok((await edit('definition')).locations.every(row => row.path !== file));
  await assert.rejects(edit('rename'), err => err.status === 413 && err.message.includes(file));
  write(file, "import { add } from './bonus.ts'; add(3, 4);");
  await assert.rejects(edit('rename', { files: [...files, { path: file, content: '' }] }));
  await assert.rejects(edit('move', { to: 'src/tests/answer.ts' }));
  const tooMany = [...files, ...Array.from({ length: 1198 }, (_, i) => ({ path: 'src/c' + i + '.ts', content: '' }))];
  await assert.rejects(edit('move', { files: tooMany }), err => err.status === 413 && err.message.includes(file));
  const chunk = ' '.repeat(4 * 1024 * 1024);
  const used = files.reduce((bytes, f) => bytes + Buffer.byteLength(f.content), 0);
  const full = [
    ...files,
    ...Array.from({ length: 4 }, (_, i) => ({
      path: 'src/blob' + i + '.ts',
      content: i === 0 ? chunk.slice(used) : chunk
    }))
  ];
  await assert.rejects(edit('rename', { files: full }), err => err.status === 413 && err.message.includes(file));
  write(file, Buffer.from([0xf0, 0x28]));
  await assert.rejects(edit('move'), err => err.code === 'LANGUAGE_STALE' && err.message.includes(file));
});

test('a new text revision invalidates both errors and clean results after idle', { timeout: 30000 }, async t => {
  t.after(closeLanguage);
  for (const invalid of [false, true, false, true]) {
    const next = invalid ? main : main.replace("'限时'", '5');
    const result = await ask('diagnostics', { files: [{ ...files[0], content: next }, files[1]] });
    assert.equal(
      result.issues.some(d => d.code === 2322),
      invalid
    );
    if (!invalid) await new Promise(resolve => setTimeout(resolve, 1300));
  }
});
