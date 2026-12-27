// SPDX-License-Identifier: Apache-2.0
// The server's TypeScript handling without TypeScript at run time: sucrase removes the types, acorn reads the
// JavaScript left and finds what a module imports. These hold what the bundler, the rollback and the preview read.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import {
  applySurgicalPatches,
  bundleModularTsProject,
  ensureTsToolingFiles,
  transpileModuleForLiveStage,
  transpileModuleTextForLiveStage,
  validateTypeScriptSyntax
} from '../server/ts-modular.mjs';
import { createWingServer } from '../server/index.mjs';
import { packRgbaSpritesToAtlas } from '../server/atlas-baker.mjs';
import { importedSpecifiers, startPreview } from '../server/play-preview.mjs';
import { createDraft } from '../server/retro-sources.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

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

test("supported entries share the engine of the game's mode, types and export bindings", () => {
  const files = mode => ({
    'wing.project.json': JSON.stringify({ id: 'whole', mode }),
    'src/main.ts': [
      mode === '3d'
        ? "import { wingPlay3d } from '@egret/wing/runtime';"
        : "import { wingPlay } from '@egret/wing/runtime';",
      "import { planLinearLayout } from '@egret/engine/layout';",
      "import { createCamera2D as camera } from '@egret/2d';",
      "import * as Engine from '@egret/engine';",
      "import type { PlayGame } from '@egret/2d';",
      "import { rows } from './rows.ts';",
      'const plan = planLinearLayout({ axis: "vertical", items: rows });',
      `await ${mode === '3d' ? 'wingPlay3d' : 'wingPlay'}({ setup(game: PlayGame) { camera; Engine; plan; } });`,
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
    assert.match(live3d, /import \{ createCamera2D as camera \} from '\/vendor\/egret\/egret3d\.mjs';/);
    assert.doesNotMatch(live3d, /egret2d\.mjs/);
    assert.match(live3d, /from '\/runtime\/wing-sdk\.mjs'/);
    assert.match(live2d, /import \{ createCamera2D as camera \} from '\/vendor\/egret\/egret2d\.mjs';/);
    // In an export, the engine is loaded as `Egret`: each name is bound from it once.
    const bundle = bundleModularTsProject(flat);
    assert.match(bundle, /^const \{ planLinearLayout, createCamera2D: camera \} = globalThis\.Egret;$/m);
    assert.match(bundle, /^const Engine = globalThis\.Egret;$/m);
    assert.equal((bundle.match(/planLinearLayout } = globalThis/g) || []).length, 0);
    assert.equal((bundle.match(/globalThis\.Egret/g) || []).length, 2);
    const deepBundle = bundleModularTsProject(deep);
    assert.match(deepBundle, /await wingPlay3d\(/);
    assert.equal(deepBundle.replaceAll('wingPlay3d', 'wingPlay'), bundle);
    // The types follow: `@egret/engine` and its entries read the declarations of the mode's file.
    ensureTsToolingFiles(flat);
    ensureTsToolingFiles(deep);
    const paths = dir => JSON.parse(fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8')).compilerOptions.paths;
    assert.deepEqual(paths(flat)['@egret/engine/*'], ['./types/egret/egret2d.d.ts']);
    assert.deepEqual(paths(deep)['@egret/engine/*'], ['./types/egret/egret3d.d.ts']);
    assert.deepEqual(paths(deep)['@egret/engine'], ['./types/egret/egret3d.d.ts']);
    assert.deepEqual(paths(flat)['@egret/2d'], paths(flat)['@egret/engine']);
    assert.deepEqual(paths(deep)['@egret/2d'], paths(deep)['@egret/3d']);
    const config = path.join(deep, 'tsconfig.json');
    const old = JSON.parse(fs.readFileSync(config, 'utf8'));
    old.compilerOptions.paths['@egret/2d'] = paths(flat)['@egret/2d'];
    fs.writeFileSync(config, JSON.stringify(old));
    ensureTsToolingFiles(deep);
    assert.deepEqual(paths(deep)['@egret/2d'], paths(deep)['@egret/3d']);
    old.compilerOptions.strict = true;
    fs.writeFileSync(config, JSON.stringify(old));
    ensureTsToolingFiles(deep);
    assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')), old);
  } finally {
    fs.rmSync(flat, { recursive: true, force: true });
    fs.rmSync(deep, { recursive: true, force: true });
  }
});

test('a draft respects its 3D bridge and shares one engine across the preview', async t => {
  const main = "import './hud?wingMode=left'; import './hud?wingMode=right'; export function setup() {}";
  const root = project({
    'wing.project.json': JSON.stringify({ id: 'legacy', title: 'Legacy' }),
    'game.mjs':
      "import { wingPlay3d } from '@egret/wing/runtime'; import { setup } from './src/main'; wingPlay3d({setup});",
    'src/main.ts': main,
    'src/hud.ts': "export { Sprite } from '@egret/2d';"
  });
  const drafts = new Map();
  const alias = createDraft(
    drafts,
    { id: 'legacy', dir: root },
    { filePath: 'src/main.ts', content: main + ' // edit' }
  );
  const preview = await startPreview({
    hosts: ['127.0.0.1'],
    workbenchPort: 0,
    originFile: path.join(root, 'origins', 'legacy.json'),
    publicDir: path.resolve(import.meta.dirname, '../public'),
    resolveProject: id => (id === alias ? root : null),
    resolveEdit: id => drafts.get(id)
  });
  t.after(async () => {
    await preview.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const entry = preview.url + '/games-live/' + alias + '/game.mjs';
  const source = async url => {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    return response.text();
  };
  const follow = async url =>
    new URL(
      importedSpecifiers(await source(url)).find(p => p.startsWith('./')),
      url
    );
  const hud = async () => follow(await follow(entry));
  assert.match(await source(await hud()), /egret3d\.mjs/);
  // A new request for the entry must pick up the edit without changing an already loaded module graph.
  const first = await hud();
  const instances = importedSpecifiers(await source(await follow(entry))).map(p => new URL(p, entry));
  assert.deepEqual(
    instances.map(url => url.searchParams.get('wingMode')),
    ['left', 'right']
  );
  assert.notEqual(instances[0].href, instances[1].href);
  fs.writeFileSync(path.join(root, 'game.mjs'), "import './src/main.ts';");
  assert.match(await source(first), /egret3d\.mjs/);
  assert.match(await source(await hud()), /egret2d\.mjs/);
});

test('a directory alias resolves disk, edited and unsaved preview imports under the same project root', async t => {
  const root = project({
    'wing.project.json': JSON.stringify({ id: 'live', title: 'Live' }),
    'game.mjs': "import './src/main';",
    'src/main.ts': "import './hud';",
    'src/hud.ts': "export const name = 'hud';"
  });
  const links = project({});
  const dir = path.join(links, 'workspace');
  let preview;
  t.after(async () => {
    await preview?.close();
    if (fs.existsSync(dir)) fs.unlinkSync(dir);
    fs.rmdirSync(links);
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.symlinkSync(root, dir, 'junction');
  const drafts = new Map();
  const draft = createDraft(
    drafts,
    { id: 'live', dir },
    {
      filePath: 'src/main.ts',
      content: "import './extra';",
      files: [{ filePath: 'src/extra.ts', content: "import './hud';" }]
    }
  );
  preview = await startPreview({
    hosts: ['127.0.0.1'],
    workbenchPort: 0,
    originFile: path.join(root, 'origins', 'live.json'),
    publicDir: path.resolve(import.meta.dirname, '../public'),
    resolveProject: id => (id === draft || id === 'live' ? dir : null),
    resolveEdit: id => drafts.get(id)
  });
  for (const id of ['live', draft]) {
    const base = preview.url + '/games-live/' + id + '/';
    let url = new URL('game.mjs', base);
    const modules = id === draft ? ['main.ts', 'extra.ts', 'hud.ts'] : ['main.ts', 'hud.ts'];
    for (const file of modules) {
      const response = await fetch(url);
      assert.equal(response.status, 200, url.href);
      const [spec] = importedSpecifiers(await response.text());
      url = new URL(spec, url);
      assert.equal(url.pathname, new URL('src/' + file, base).pathname);
    }
    const hud = await fetch(url);
    assert.equal(hud.status, 200);
    assert.match(await hud.text(), /export const name = 'hud'/);
  }
  assert.equal(fs.existsSync(path.join(root, 'src/extra.ts')), false);
});

test('an older game infers its mode from the reachable modules in the requested revision only', () => {
  const hud = "export { Sprite } from '@egret/2d';";
  const entry = "import './start'; import './hud';";
  const start = "import { wingPlay3d as play } from '@egret/wing/runtime'; play({});";
  const files = { 'src/main.ts': entry, 'src/start.ts': start, 'src/hud.ts': hud };
  const root = project(files);
  const file = path.join(root, 'src', 'hud.ts');
  try {
    const revision = snapshot => transpileModuleTextForLiveStage(hud, file, root, snapshot, '1');
    assert.match(revision(files), /egret3d\.mjs/);
    const old = { ...files, 'src/main.ts': "import './hud'; // wingPlay3d" };
    assert.match(revision(old), /egret2d\.mjs/);
    assert.match(revision({ 'src/main.ts': entry, 'src/hud.ts': hud }), /egret2d\.mjs/);
    assert.match(transpileModuleForLiveStage(file, root), /egret3d\.mjs/);
    fs.writeFileSync(path.join(root, 'src/start.ts'), "import './main';");
    assert.match(transpileModuleForLiveStage(file, root), /egret2d\.mjs/);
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

async function documentFixture(t, projectId) {
  const root = project({
    ['games/' + projectId + '/wing.project.json']: JSON.stringify({
      id: projectId,
      title: 'Story',
      revision: 1,
      updatedAt: 'v1'
    }),
    ['games/' + projectId + '/tuning.json']: '{"parameters":[]}',
    ['games/' + projectId + '/game.mjs']: "import './src/main.ts';",
    ['games/' + projectId + '/src/main.ts']: 'export const score = 0;\n'
  });
  const gamesRoot = path.join(root, 'games');
  const homeDir = path.join(root, 'home');
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  app = await createWingServer({ gamesRoot, homeDir, port: 0, protectTemplates: true });
  return { app, dir: path.join(gamesRoot, projectId), projects: path.join(homeDir, 'projects') };
}

test('the title projection loads and renames only project metadata without refreshing TS tooling', async t => {
  const { app, dir } = await documentFixture(t, 'story');
  const url = app.url + '/api/projects/story';
  const headers = { 'x-wing-projection': 'title', 'Content-Type': 'application/json' };
  const get = async () => {
    const response = await fetch(url, { headers });
    assert.equal(response.status, 200);
    return response.json();
  };
  const rename = (title, extra) =>
    fetch(url + '/rename', { method: 'POST', headers: extra, body: JSON.stringify({ title }) });
  const original = await get();
  const { projectKey } = original.project;
  assert.ok(projectKey);
  assert.deepEqual(original, { project: { id: 'story', projectKey, title: 'Story', revision: 1, updatedAt: 'v1' } });
  assert.equal(fs.existsSync(path.join(dir, 'tsconfig.json')), false);
  const stale = await rename('Wrong project', { ...headers, 'x-wing-project-key': '0'.repeat(64) });
  assert.equal(stale.status, 409);
  assert.deepEqual(await get(), original);
  const response = await rename('Second', { ...headers, 'x-wing-project-key': projectKey });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(Object.keys(result), ['project']);
  assert.notEqual(result.project.updatedAt, 'v1');
  assert.deepEqual(result.project, { ...original.project, title: 'Second', updatedAt: result.project.updatedAt });
  assert.deepEqual(await get(), { project: result.project });
  assert.equal(fs.existsSync(path.join(dir, 'tsconfig.json')), false);
  const beforeRead = fs.readdirSync(dir, { recursive: true }).sort();
  assert.equal((await fetch(url)).status, 200);
  assert.deepEqual(fs.readdirSync(dir, { recursive: true }).sort(), beforeRead);
  const legacy = await (await rename('Third', { 'Content-Type': 'application/json' })).json();
  assert.ok(legacy.workspace && legacy.projects.some(p => p.id === 'story' && p.title === 'Third'));
  assert.equal(legacy.bundle.project.title, 'Third');
  assert.equal(legacy.bundle.project.projectKey, projectKey);
  assert.equal(fs.existsSync(path.join(dir, 'tsconfig.json')), true);
});

async function bibleFixture(t, projectId = 'five-lanterns') {
  const { app, dir, projects } = await documentFixture(t, projectId);
  const read = async id => (await fetch(app.url + '/api/projects/' + id)).json();
  const save = async (body, status) => {
    const response = await fetch(app.url + '/api/memory/bible', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const result = await response.json();
    assert.equal(response.status, status, result.error || 'Unexpected bible save status');
    return result;
  };
  const { project: loaded, bible } = await read(projectId);
  const draft = { projectId, projectKey: loaded.projectKey, baseBible: bible, content: '# 第一幕\r\n' };
  return { app, read, save, draft, file: path.join(dir, '.wing', 'bible.md'), projects };
}

test('a bible save must name a project and supply both guards or neither, before any template copy', async t => {
  const { save, draft, projects } = await bibleFixture(t);
  const { projectId, projectKey, baseBible, content } = draft;
  for (const body of [
    { content },
    { projectId, content, projectKey },
    { projectId, content, baseBible },
    { ...draft, projectKey: '' },
    { ...draft, baseBible: null },
    { ...draft, content: null }
  ])
    await save(body, 400);
  await save({ ...draft, projectId: 'missing' }, 404);
  assert.equal((await save({ ...draft, baseBible: 'stale' }, 409)).code, 'BIBLE_CONFLICT');
  assert.equal((await save({ ...draft, projectKey: '0'.repeat(64) }, 409)).code, 'PROJECT_CHANGED');
  assert.deepEqual(fs.readdirSync(projects), []);
});

test('a guarded template bible save identifies the copy without redirecting other editors', async t => {
  const { app, read, save, draft, file, projects } = await bibleFixture(t);
  const socket = new WebSocket(app.url.replace(/^http/, 'ws') + '/ws', { origin: app.url });
  const events = [];
  socket.on('message', raw => events.push(JSON.parse(raw)));
  t.after(() => socket.terminate());
  await once(socket, 'open');
  const result = await save(draft, 200);
  socket.close();
  await once(socket, 'close');
  assert.equal(result.autoForked, true);
  assert.deepEqual(fs.readdirSync(projects), [result.projectId]);
  assert.equal(fs.existsSync(file), false);
  const copy = await read(result.projectId);
  assert.notEqual(result.projectKey, draft.projectKey);
  assert.equal(result.projectKey, copy.project.projectKey);
  assert.equal(result.bundle.project.projectKey, result.projectKey);
  assert.equal(result.bundle.project.id, result.projectId);
  assert.equal(result.bundle.bible, draft.content);
  assert.equal(copy.bible, draft.content);
  assert.equal(result.bible, draft.content);
  assert.ok(events.some(e => e.event === 'project-created' && e.projectId === result.projectId));
  assert.ok(!events.some(e => e.event === 'project-forked'));
});

test('a template receipt can still confirm a saved document when the playable copy cannot load', async t => {
  const { app, draft, projects } = await bibleFixture(t);
  const endpoint = app.url + '/api/memory/bible';
  const headers = {
    'x-wing-projection': 'receipt',
    'x-wing-project-key': draft.projectKey,
    'x-wing-operation': 'save-test',
    'Content-Type': 'application/json'
  };
  const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(draft) });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.copy.id, saved.projectId);
  assert.equal(saved.copy.projectKey, saved.projectKey);
  assert.equal(saved.operation, 'save-test');
  assert.equal(saved.sourceKey, draft.projectKey);
  assert.equal(saved.bible, draft.content);
  assert.deepEqual(fs.readdirSync(projects), [saved.projectId]);
  const tuning = path.join(projects, saved.projectId, 'tuning.json');
  fs.writeFileSync(tuning, '{');
  const broken = await fetch(app.url + '/api/projects/' + saved.projectId);
  assert.ok(!broken.ok);
  const url = endpoint + '?projectId=' + draft.projectId;
  const verify = await fetch(url, { headers });
  assert.equal(verify.status, 200);
  assert.deepEqual(await verify.json(), saved);
  for (const field of ['bundle', 'projects', 'workspace']) assert.ok(!Object.hasOwn(saved, field));
  assert.equal((await fetch(url, { headers: { ...headers, 'x-wing-operation': 'different' } })).status, 404);
});

test('a stale bible draft cannot overwrite an external edit or the same ID in another directory', async t => {
  const { save, draft, file, read, projects } = await bibleFixture(t, 'story');
  const saved = await save(draft, 200);
  const external = '# 第一幕\n';
  fs.writeFileSync(file, external);
  const edit = { ...draft, baseBible: saved.bible, content: '' };
  const conflicting = await save(edit, 409);
  assert.equal(conflicting.code, 'BIBLE_CONFLICT');
  assert.equal(conflicting.currentBible, external);
  assert.equal(conflicting.projectKey, draft.projectKey);
  assert.equal(fs.readFileSync(file, 'utf8'), external);
  assert.equal(saved.projectId, draft.projectId);
  assert.equal(saved.projectKey, draft.projectKey);
  assert.equal(saved.bible, draft.content);
  const other = path.join(projects, draft.projectId);
  fs.cpSync(path.dirname(path.dirname(file)), other, { recursive: true });
  const current = await read(draft.projectId);
  assert.notEqual(current.project.projectKey, draft.projectKey);
  assert.equal((await save({ ...edit, baseBible: external }, 409)).code, 'PROJECT_CHANGED');
  const next = path.join(other, '.wing', 'bible.md');
  assert.equal(fs.readFileSync(next, 'utf8'), external);
  const cleared = await save({ ...edit, projectKey: current.project.projectKey, baseBible: external }, 200);
  assert.equal(cleared.bible, '');
  assert.equal(fs.readFileSync(next, 'utf8'), '');
  assert.equal(fs.readFileSync(file, 'utf8'), external);
});

test('a bible save never follows a redirected project metadata directory', async t => {
  const { save, draft, file, projects } = await bibleFixture(t, 'story');
  const outside = path.join(projects, 'unrelated');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.dirname(file), 'junction');
  await save(draft, 409);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('an incomplete or corrupt historical revision cannot overwrite a live game', async t => {
  const { app, dir, projects } = await documentFixture(t, 'story');
  const file = path.join(dir, 'src/main.ts');
  const original = fs.readFileSync(file);
  const saved = app.memory.saveRevisionSnapshot('story', {
    revision: 1,
    tuning: { parameters: [] },
    code: 'export const a=1;'
  });
  const history = path.join(dir, '.wing/revisions.json');
  const rollback = async body =>
    fetch(app.url + '/api/projects/story/rollback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ revision: 1, ...body })
    });
  for (const snapshot of [
    { ...saved, sourceFiles: {} },
    { ...saved, coverage: 'damaged' },
    { ...saved, coverage: undefined }
  ]) {
    fs.writeFileSync(history, JSON.stringify({ revisions: [snapshot] }));
    assert.equal((await rollback({})).status, 409);
    assert.deepEqual(fs.readFileSync(file), original);
    assert.deepEqual(fs.readdirSync(projects), []);
  }
  const preview = await rollback({ copy: true, preview: true });
  assert.equal(preview.status, 200);
  const scope = await preview.json();
  assert.equal(scope.preview, true);
  assert.equal(scope.requiresCopy, true);
  assert.ok(scope.baseline);
  fs.writeFileSync(file, 'export const newer = true;');
  assert.equal((await rollback({ copy: true, baseline: scope.baseline })).status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), 'export const newer = true;');
  fs.writeFileSync(file, original);
  assert.deepEqual(fs.readdirSync(projects), []);
  const copy = await rollback({ copy: true });
  assert.equal(copy.status, 200);
  const data = await copy.json();
  assert.notEqual(data.bundle.project.id, 'story');
  assert.deepEqual(fs.readFileSync(file), original);
  assert.deepEqual(fs.readFileSync(path.join(data.bundle.project.diskPath, 'src/main.ts')), original);
});

test('modular TypeScript rollback restores src/ losslessly and /api/memory/bible auto-forks read-only templates', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-rollback-bible-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const homeDir = path.join(root, 'home');
  const gamesRoot = path.join(root, 'games');
  fs.mkdirSync(gamesRoot, { recursive: true });
  const tplId = 'five-lanterns';
  fs.cpSync(path.join(import.meta.dirname, '..', 'games', tplId), path.join(gamesRoot, tplId), { recursive: true });
  const tplBiblePath = path.join(gamesRoot, tplId, '.wing', 'bible.md');
  const originalTplBible = fs.existsSync(tplBiblePath) ? fs.readFileSync(tplBiblePath, 'utf8') : null;

  const app = await createWingServer({ gamesRoot, homeDir, port: 0, protectTemplates: true });
  t.after(() => app.close());

  const bibleRes = await fetch(`${app.url}/api/memory/bible`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: tplId, content: '# 独立克隆设定集\n- 核心循环验证\n' })
  });
  assert.equal(bibleRes.status, 200);
  const bibleData = await bibleRes.json();
  assert.equal(bibleData.autoForked, true);
  assert.ok(bibleData.projectId && bibleData.projectId !== tplId);
  assert.equal(fs.existsSync(tplBiblePath) ? fs.readFileSync(tplBiblePath, 'utf8') : null, originalTplBible);

  const forkedId = bibleData.projectId;
  const forkedDir = bibleData.bundle.project.diskPath;
  const helperRel = 'src/custom-helper.ts';
  const v1Main = fs.readFileSync(path.join(forkedDir, 'src', 'main.ts'), 'utf8');

  const saveFileRes = await fetch(`${app.url}/api/projects/${encodeURIComponent(forkedId)}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filePath: helperRel, content: 'export const VERSION_TAG = "v1-modular";\n' })
  });
  assert.equal(saveFileRes.status, 200);
  const rev1 = (await saveFileRes.json()).bundle.project.revision;

  fs.writeFileSync(path.join(forkedDir, helperRel), 'export const VERSION_TAG = "v2-mutated";\n', 'utf8');
  fs.writeFileSync(path.join(forkedDir, 'src', 'water.wgsl'), 'shader');
  fs.writeFileSync(path.join(forkedDir, 'src', 'extra-temp.ts'), 'export const TEMP = 999;\n', 'utf8');
  fs.writeFileSync(path.join(forkedDir, 'src', 'main.ts'), v1Main + '\n// v2 comment\n', 'utf8');

  const rbRes = await fetch(`${app.url}/api/projects/${encodeURIComponent(forkedId)}/rollback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: rev1 })
  });
  assert.equal(rbRes.status, 200);
  assert.equal(fs.existsSync(path.join(forkedDir, 'src', 'main.ts')), true);
  assert.equal(fs.readFileSync(path.join(forkedDir, 'src', 'main.ts'), 'utf8'), v1Main);
  assert.equal(fs.readFileSync(path.join(forkedDir, helperRel), 'utf8'), 'export const VERSION_TAG = "v1-modular";\n');
  assert.equal(fs.readFileSync(path.join(forkedDir, 'src', 'extra-temp.ts'), 'utf8'), 'export const TEMP = 999;\n');
  assert.equal(fs.readFileSync(path.join(forkedDir, 'src', 'water.wgsl'), 'utf8'), 'shader');
  assert.match(fs.readFileSync(path.join(forkedDir, 'game.mjs'), 'utf8'), /import '\.\/src\/main\.ts'/);
});

test('applySurgicalPatches preserves dollar replacement macros and matches fuzzy blocks containing blank lines', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-ts-patch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src', 'shop.ts'),
    [
      'export function formatPrice(cost: number) {',
      '  const prefix = "PRICE";',
      '',
      '  const text = `${prefix}:${cost}`;',
      '  return text;',
      '}',
      ''
    ].join('\n'),
    'utf8'
  );
  const res1 = applySurgicalPatches(dir, [
    {
      file: 'src/shop.ts',
      search: '  const text = `${prefix}:${cost}`;',
      replace: '  const text = `$${cost} ($& literal)`;'
    }
  ]);
  assert.equal(res1.ok, true, res1.error);
  assert.ok(fs.readFileSync(path.join(dir, 'src', 'shop.ts'), 'utf8').includes('`$${cost} ($& literal)`'));

  const res2 = applySurgicalPatches(dir, [
    {
      file: 'src/shop.ts',
      search: ['    const prefix = "PRICE";', '', '    const text = `$${cost} ($& literal)`;'].join('\n'),
      replace: '  const prefix = "GOLD";\n  const text = `$$${cost}`;'
    }
  ]);
  assert.equal(res2.ok, true, res2.error);
  const after2 = fs.readFileSync(path.join(dir, 'src', 'shop.ts'), 'utf8');
  assert.ok(after2.includes('const prefix = "GOLD";') && after2.includes('`$$${cost}`'));
});

test('live WebGL2 stage multi-instance slot2d hot-swap, nested parent moveEntity, and progress resetSave', async t => {
  const edgeExe = [
    process.env.WING_TEST_BROWSER_EXE,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].find(p => p && fs.existsSync(p));
  if (!edgeExe) {
    t.skip('No Edge/Chromium executable available');
    return;
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-live-sdk-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const homeDir = path.join(root, 'home');
  const gamesRoot = path.join(root, 'games');
  const projDir = path.join(gamesRoot, 'multi-slot-check');
  fs.mkdirSync(path.join(projDir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(projDir, 'wing.project.json'),
    JSON.stringify({ id: 'multi-slot-check', title: 'Multi Slot Check', mode: '2d', width: 800, height: 600 })
  );
  fs.writeFileSync(path.join(projDir, 'tuning.json'), JSON.stringify({ parameters: [] }));
  fs.writeFileSync(
    path.join(projDir, 'slots.json'),
    JSON.stringify({ slots: [{ id: 'reef', label: '礁石', kind: 'sprite2d' }] })
  );
  fs.writeFileSync(path.join(projDir, 'game.mjs'), "import './src/main.ts';\n", 'utf8');
  fs.writeFileSync(
    path.join(projDir, 'src', 'main.ts'),
    `import { wingPlay } from '@egret/wing/runtime';
await wingPlay({
  width: 800,
  height: 600,
  async setup(game, wing) {
    const board = game.sprite(() => {});
    board.x = 200;
    board.y = 150;
    board.scaleX = 2;
    board.scaleY = 2;
    const a = wing.slot2d('reef', { id: 'reef_1', x: 10, y: 20, width: 40, height: 40, layer: board });
    const b = wing.slot2d('reef', { id: 'reef_2', x: 60, y: 20, width: 40, height: 40, layer: board });
    const c = wing.slot2d('reef', { id: 'reef_3', x: 110, y: 20, width: 40, height: 40, layer: board });
    globalThis.__testReefs = [a, b, c];
  }
});\n`
  );
  const app = await createWingServer({ gamesRoot, homeDir, port: 0, protectTemplates: false });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({
    executablePath: edgeExe,
    headless: true,
    args: ['--enable-webgl', '--ignore-gpu-blocklist']
  });
  t.after(async () => {
    await browser.close();
    await app.close();
  });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const previewUrl = (await (await fetch(`${app.url}/api/bootstrap`)).json()).previewOrigin;
  await page.goto(`${previewUrl}/stage.html?project=multi-slot-check`);
  await page.waitForFunction(
    () => Boolean(window.__stageBootError || (window.__wingController && window.__testReefs?.length === 3)),
    { timeout: 10000 }
  );
  assert.equal(await page.evaluate(() => window.__stageBootError || null), null);
  const pngDataUrl =
    'data:image/png;base64,' +
    packRgbaSpritesToAtlas([
      { key: 'dot', width: 4, height: 4, rgba: new Uint8Array(64).fill(255) }
    ]).pngBuffer.toString('base64');
  const check = await page.evaluate(async url => {
    const ctrl = window.__wingController;
    await ctrl.setSlot('reef', url);
    const reefs = window.__testReefs;
    const boxBefore = ctrl.getEntityScreenBoxes().find(b => b.id === 'reef_1');
    ctrl.moveEntity('reef_1', 300, 250, false);
    localStorage.setItem('wing-progress:multi-slot-check:extra', '{"coins":99}');
    return {
      childCounts: reefs.map(r => r.numChildren),
      boxBeforeCx: Math.round(boxBefore.cx),
      boxBeforeCy: Math.round(boxBefore.cy),
      localAfter: { x: reefs[0].x, y: reefs[0].y }
    };
  }, pngDataUrl);
  assert.deepEqual(check.childCounts, [2, 2, 2]);
  assert.equal(check.boxBeforeCx, 220);
  assert.equal(check.boxBeforeCy, 190);
  assert.deepEqual(check.localAfter, { x: 50, y: 50 });
  const navPromise = page.waitForNavigation({ waitUntil: 'load' }).catch(() => null);
  await page.evaluate(() => window.__wingController.resetSave());
  await navPromise;
  await page.waitForFunction(() => Boolean(window.__wingController));
  assert.equal(await page.evaluate(() => localStorage.getItem('wing-progress:multi-slot-check:extra')), null);
});

test('portrait 450x800 UI prefabs avoid narrow-screen overlap and shield game pointer clicks from bleeding through', async t => {
  const edgeCandidates = [
    process.env.WING_TEST_BROWSER_EXE,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  const edgeExe = edgeCandidates.find(p => fs.existsSync(p));
  if (!edgeExe) {
    t.skip('No local Chromium/Edge binary available for headless stage test');
    return;
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-portrait-ui-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const homeDir = path.join(root, 'home');
  const gamesRoot = path.join(root, 'games');
  const projDir = path.join(gamesRoot, 'portrait-ui-check');
  fs.mkdirSync(path.join(projDir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(projDir, 'wing.project.json'),
    JSON.stringify({
      id: 'portrait-ui-check',
      title: 'Portrait UI Check',
      mode: '2d',
      aspect: '9:16',
      width: 450,
      height: 800
    })
  );
  fs.writeFileSync(path.join(projDir, 'tuning.json'), JSON.stringify({ parameters: [] }));
  fs.writeFileSync(path.join(projDir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(path.join(projDir, 'game.mjs'), "import './src/main.ts';\n", 'utf8');
  fs.writeFileSync(
    path.join(projDir, 'src', 'main.ts'),
    `import { wingPlay } from '@egret/wing/runtime';
await wingPlay({
  width: 450,
  height: 800,
  setup(game) {
    globalThis.__wrappedPointer = game.pointer;
  }
});\n`
  );

  const app = await createWingServer({ gamesRoot, homeDir, port: 0, protectTemplates: false });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({
    executablePath: edgeExe,
    headless: true,
    args: ['--enable-webgl', '--ignore-gpu-blocklist']
  });
  t.after(async () => {
    await browser.close();
    await app.close();
  });

  const page = await browser.newPage({ viewport: { width: 450, height: 800 } });
  const previewUrl = (await (await fetch(`${app.url}/api/bootstrap`)).json()).previewOrigin;
  await page.goto(`${previewUrl}/stage.html?project=portrait-ui-check`);
  await page.waitForFunction(
    () => Boolean(window.__stageBootError || (window.__wingController && window.__wrappedPointer)),
    { timeout: 10000 }
  );
  assert.equal(await page.evaluate(() => window.__stageBootError || null), null);

  const report = await page.evaluate(() => {
    const ctrl = window.__wingController;
    const c1 = ctrl.addUiWidget('currency-bar').widget;
    const c2 = ctrl.addUiWidget('scale9-btn').widget;
    const c3 = ctrl.addUiWidget('hp-bar').widget;
    const modal = ctrl.addUiWidget('popup-panel').widget;
    const boxes = ctrl.getEntityScreenBoxes().filter(b => [c1.id, c2.id, c3.id].includes(b.id));
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      if (a.cx - a.w / 2 < 0 || a.cx + a.w / 2 > 450) overlaps.push(`out-of-bounds:${a.id}`);
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        const hitX = Math.abs(a.cx - b.cx) < (a.w + b.w) * 0.5 - 1;
        const hitY = Math.abs(a.cy - b.cy) < (a.h + b.h) * 0.5 - 1;
        if (hitX && hitY) overlaps.push(`${a.id}<->${b.id}`);
      }
    }
    const consumedWhileModalOpen = ctrl.runtime.isPointerConsumedByUi({ x: 30, y: 700 });
    return { boxesCount: boxes.length, overlaps, modalWidth: modal.width, consumedWhileModalOpen };
  });

  assert.equal(report.boxesCount, 3);
  assert.deepEqual(report.overlaps, []);
  assert.ok(report.modalWidth <= 422);
  assert.equal(report.consumedWhileModalOpen, true);
});
