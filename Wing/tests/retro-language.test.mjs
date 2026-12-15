// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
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
