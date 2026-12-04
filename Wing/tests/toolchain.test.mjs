// SPDX-License-Identifier: Apache-2.0
// The server's TypeScript handling without TypeScript at run time: esbuild transpiles a module, acorn finds what it
// imports. These hold what the bundler and the preview read from the output.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bundleModularTsProject, transpileModuleForLiveStage, validateTypeScriptSyntax } from '../server/ts-modular.mjs';
import { importedSpecifiers } from '../server/play-preview.mjs';

test('a transpiled module keeps each export where it is declared and drops what is only a type', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-toolchain-'));
  try {
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'kinds.ts'), 'export interface Shape { w: number }\nexport enum Kind { Ship, Rock = 4 }\nexport const SIZE: number = 3;\n');
    fs.writeFileSync(path.join(root, 'src', 'main.ts'), [
      "import { Kind, SIZE, Shape } from './kinds';",
      "import type { Shape as Again } from './kinds';",
      'export const score: number = SIZE;',
      'const box: Shape & Again = { w: 1 };',
      'export class Ship { constructor(private kind: Kind = Kind.Ship) {} }',
      'console.log(box.w);',
      ''
    ].join('\n'));
    const live = transpileModuleForLiveStage(path.join(root, 'src', 'main.ts'), root);
    assert.match(live, /^export const score = SIZE;$/m);
    assert.match(live, /^export class Ship \{$/m);
    assert.doesNotMatch(live, /\bShape\b|\bAgain\b|^export \{/m);
    assert.match(live, /import \{ Kind, SIZE \} from "\.\/kinds\.ts\?t=\d+";/);

    const bundle = bundleModularTsProject(root);
    assert.match(bundle, /^var Kind = /m);
    assert.match(bundle, /^const SIZE = 3;$/m);
    assert.match(bundle, /^const score = SIZE;$/m);
    assert.doesNotMatch(bundle, /^\s*export\b|from "\.\/kinds"/m);
    assert.ok(bundle.indexOf('// --- Module: src/kinds.ts ---') < bundle.indexOf('// --- Module: src/main.ts ---'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('syntax is checked without TypeScript, and an error says what was unexpected', () => {
  assert.deepEqual(validateTypeScriptSyntax('good.ts', 'interface A { x: number }\nexport const a: A = { x: 1 };\n'), { ok: true, errors: [] });
  const bad = validateTypeScriptSyntax('bad.ts', 'const a: = 3;\n');
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 1);
  assert.match(bad.errors[0], /Unexpected/);
});

test('the preview finds every literal import of a module, and none in one that does not parse', () => {
  const code = [
    "import a from './a.mjs';",
    "import './side.mjs';",
    "export { b } from './b.mjs';",
    "export * from './c.mjs';",
    "const d = await import('./d.mjs');",
    'const e = await import(`./e.mjs`);',
    "const f = require('./f.cjs');",
    'const g = await import(somewhere);',
    "const text = 'import \"./not-an-import.mjs\"';",
    ''
  ].join('\n');
  assert.deepEqual(importedSpecifiers(code), ['./a.mjs', './side.mjs', './b.mjs', './c.mjs', './d.mjs', './e.mjs', './f.cjs']);
  assert.deepEqual(importedSpecifiers("import a from './a.mjs';\nconst = ;\n"), []);
});
