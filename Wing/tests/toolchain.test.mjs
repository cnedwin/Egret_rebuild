// SPDX-License-Identifier: Apache-2.0
// The server's TypeScript handling without TypeScript at run time: sucrase removes the types, acorn reads the
// JavaScript left and finds what a module imports. These hold what the bundler, the rollback and the preview read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  bundleModularTsProject,
  transpileModuleForLiveStage,
  validateTypeScriptSyntax
} from '../server/ts-modular.mjs';
import { importedSpecifiers } from '../server/play-preview.mjs';

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-toolchain-'));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

test('a transpiled module keeps its comments and each export where it is declared, and drops what is only a type', () => {
  const root = project({
    'src/kinds.ts': [
      '// SPDX-License-Identifier: Apache-2.0',
      '/** What a body is. */',
      'export interface Shape { w: number }',
      'export enum Kind { Ship, Rock = 4 }',
      'export const SIZE: number = 3; // in tiles',
      ''
    ].join('\n'),
    'src/main.ts': [
      "import { Kind, SIZE, Shape } from './kinds';",
      "import type { Shape as Again } from './kinds';",
      'export const score: number = SIZE;',
      'const box: Shape & Again = { w: 1 };',
      'export class Ship { constructor(private kind: Kind = Kind.Ship) {} }',
      'console.log(box.w);',
      ''
    ].join('\n')
  });
  try {
    const live = transpileModuleForLiveStage(path.join(root, 'src', 'main.ts'), root);
    assert.match(live, /^export const score = SIZE;$/m);
    assert.match(live, /^export class Ship \{ constructor\(\s*kind = Kind\.Ship\)/m);
    assert.doesNotMatch(live, /\bShape\b|\bAgain\b|^export \{/m);
    assert.match(live, /import \{ Kind, SIZE,\s*\} from '\.\/kinds\.ts\?t=\d+';/);

    const bundle = bundleModularTsProject(root);
    assert.match(bundle, /^\/\/ SPDX-License-Identifier: Apache-2\.0$/m);
    assert.match(bundle, /^\/\*\* What a body is\. \*\/$/m);
    assert.match(bundle, /^const SIZE = 3; \/\/ in tiles$/m);
    assert.match(bundle, /^var Kind; \(function \(Kind\)/m);
    assert.match(bundle, /^const score = SIZE;$/m);
    assert.doesNotMatch(bundle, /^\s*export\b|from '\.\/kinds'/m);
    assert.ok(bundle.indexOf('// --- Module: src/kinds.ts ---') < bundle.indexOf('// --- Module: src/main.ts ---'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a module broken outside Wing reaches the stage and the bundle as its SyntaxError', () => {
  const root = project({
    'src/main.ts': "import { x } from './broken';\nconsole.log(x);\n",
    'src/broken.ts': 'export const x: = 1;\n'
  });
  try {
    const live = transpileModuleForLiveStage(path.join(root, 'src', 'broken.ts'), root);
    assert.equal(live, 'throw new SyntaxError("src/broken.ts: Unexpected token (1:17)");\n');
    assert.match(
      bundleModularTsProject(root),
      /^throw new SyntaxError\("src\/broken\.ts: Unexpected token \(1:17\)"\);$/m
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('syntax is checked without TypeScript, strictly, and an error says what was unexpected and where', () => {
  assert.deepEqual(validateTypeScriptSyntax('good.ts', 'interface A { x: number }\nexport const a: A = { x: 1 };\n'), {
    ok: true,
    errors: []
  });
  assert.deepEqual(validateTypeScriptSyntax('bad.ts', 'const a: = 3;\n'), {
    ok: false,
    errors: ['Unexpected token (1:10)']
  });
  // sucrase lets this through; acorn does not.
  assert.equal(validateTypeScriptSyntax('anonymous.ts', 'class { }\n').ok, false);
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
    'const text = \'import "./not-an-import.mjs"\';',
    ''
  ].join('\n');
  assert.deepEqual(importedSpecifiers(code), [
    './a.mjs',
    './side.mjs',
    './b.mjs',
    './c.mjs',
    './d.mjs',
    './e.mjs',
    './f.cjs'
  ]);
  assert.deepEqual(importedSpecifiers("import a from './a.mjs';\nconst = ;\n"), []);
});
