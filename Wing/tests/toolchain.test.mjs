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
  ensureTsToolingFiles,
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

test('the bundle holds every module however its imports are laid out', () => {
  // An agent wrote several imports to a line, as `import {a} from './a.ts';import {b} from './b.ts'`, and a reading
  // line by line left most of a 21-module mahjong game, and the picture slots its modules show, out of the bundle.
  const root = project({
    'src/main.ts': [
      "import {wingPlay} from '@egret/wing/runtime';import {drawRoom} from './view.ts';",
      "import {state} from './state.ts';export * from './all.ts';",
      'await wingPlay({ width: 960, height: 540, setup(game, wing) { drawRoom(game, wing); state.ready = true; } });',
      ''
    ].join('\n'),
    'src/view.ts': [
      "import type {PlayGame} from '@egret/2d';import {portrait} from './portraits.ts';",
      "export function drawRoom(g: PlayGame, w: any){w.slot2d('room',{x:480,y:270});portrait(w,'portrait-ade');}",
      ''
    ].join('\n'),
    'src/portraits.ts': 'export const portrait=(w: any,id: string)=>w.slot2d(id);export {portrait as face};\n',
    'src/state.ts': 'export const state = { ready: false };\n',
    'src/all.ts': "export const tableName = 'portrait-mei';\n"
  });
  try {
    const bundle = bundleModularTsProject(root);
    for (const module of ['view.ts', 'portraits.ts', 'state.ts', 'all.ts', 'main.ts']) {
      assert.match(bundle, new RegExp(`^// --- Module: src/${module.replace('.', '\\.')} ---$`, 'm'), module);
    }
    assert.ok(bundle.indexOf('src/portraits.ts') < bundle.indexOf('src/view.ts'));
    assert.match(bundle, /w\.slot2d\('room'/);
    assert.match(bundle, /^const portrait=\(w,id\)=>w\.slot2d\(id\);$/m);
    assert.match(bundle, /^function drawRoom\(g, w\)\{/m);
    // One import is left, of the runtime, and no export.
    assert.equal(bundle.match(/\bimport\s*[{*\w]/g).length, 1);
    assert.doesNotMatch(bundle, /\bexport\b/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the whole engine is a game's: any entry is served from the one engine of its mode, typed, and bound in exports", () => {
  const files = mode => ({
    'wing.project.json': JSON.stringify({ id: 'whole', mode }),
    'src/main.ts': [
      "import { wingPlay } from '@egret/wing/runtime';",
      "import { planLinearLayout } from '@egret/engine/layout';",
      "import { createCamera2D as camera } from '@egret/2d';",
      "import * as Engine from '@egret/engine';",
      "import type { PlayGame } from '@egret/2d';",
      "import { rows } from './rows.ts';",
      'const plan = planLinearLayout({ axis: "vertical", items: rows });',
      'await wingPlay({ setup(game: PlayGame) { camera; Engine; plan; } });',
      ''
    ].join('\n'),
    'src/rows.ts':
      "import { planLinearLayout } from '@egret/engine/layout';\nexport const rows = [{ width: 1, height: 2 }];\nplanLinearLayout;\n"
  });
  const flat = project(files('2d'));
  const deep = project(files('3d'));
  try {
    // On the stage, an entry comes from the file the game's mode loads: one engine, whatever name a module uses.
    const live2d = transpileModuleForLiveStage(path.join(flat, 'src', 'main.ts'), flat);
    assert.match(live2d, /import \{ planLinearLayout \} from '\/vendor\/egret\/egret2d\.mjs';/);
    assert.match(live2d, /import \* as Engine from '\/vendor\/egret\/egret2d\.mjs';/);
    const live3d = transpileModuleForLiveStage(path.join(deep, 'src', 'main.ts'), deep);
    assert.match(live3d, /import \{ planLinearLayout \} from '\/vendor\/egret\/egret3d\.mjs';/);
    // In an export, the engine is loaded as `Egret`: each name is bound from it once.
    const bundle = bundleModularTsProject(flat);
    assert.match(bundle, /^const \{ planLinearLayout, createCamera2D: camera \} = globalThis\.Egret;$/m);
    assert.match(bundle, /^const Engine = globalThis\.Egret;$/m);
    assert.equal((bundle.match(/planLinearLayout } = globalThis/g) || []).length, 0);
    assert.equal((bundle.match(/globalThis\.Egret/g) || []).length, 2);
    // The types follow: `@egret/engine` and its entries read the declarations of the mode's file.
    ensureTsToolingFiles(flat);
    ensureTsToolingFiles(deep);
    const paths = dir => JSON.parse(fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8')).compilerOptions.paths;
    assert.deepEqual(paths(flat)['@egret/engine/*'], ['./types/egret/egret2d.d.ts']);
    assert.deepEqual(paths(deep)['@egret/engine/*'], ['./types/egret/egret3d.d.ts']);
    assert.deepEqual(paths(deep)['@egret/engine'], ['./types/egret/egret3d.d.ts']);
  } finally {
    fs.rmSync(flat, { recursive: true, force: true });
    fs.rmSync(deep, { recursive: true, force: true });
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
