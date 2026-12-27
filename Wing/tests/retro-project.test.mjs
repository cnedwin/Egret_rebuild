// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createWingServer } from '../server/index.mjs';

const entry = 'src/main.ts';
const start = 'export const test: number = 1;\n';
const label = 'export const label = "first";\n';
const draft = { filePath: entry, baseContent: start, content: 'export const test: number = 2;\n' };

async function fixture(t, id = 'alpha', initialEntry = start) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-project-'));
  const previous = process.env.EGRET_WING_HOME;
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (previous === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = previous;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, id);
  for (const project of [id, 'other']) {
    const root = path.join(gamesRoot, project);
    fs.mkdirSync(path.join(root, 'src/ui'), { recursive: true });
    for (const [name, source] of Object.entries({
      'wing.project.json': JSON.stringify({ id: project, mode: '2d', title: project, revision: 1 }),
      'game.mjs': "import './src/main.ts';",
      'tuning.json': '{"parameters":[]}',
      [entry]: project === id ? initialEntry : start,
      'src/ui/index.ts': label
    }))
      fs.writeFileSync(path.join(root, name), source);
  }
  app = await createWingServer({ gamesRoot, protectTemplates: true, port: 0, getLanHosts: () => ['127.0.0.1'] });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const url = app.url + '/api/projects/';
  const current = await (await fetch(url + id)).json();
  const request = async (route, body, status = 200, project = id, key = current.project.projectKey) => {
    const response = await fetch(url + project + route, {
      method: body === null ? 'DELETE' : body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'x-wing-project-key': key ?? 'missing' },
      body: body ? JSON.stringify(body) : undefined
    });
    const result = await response.json();
    assert.equal(response.status, status, route + ': ' + (result.error ?? response.status));
    return result;
  };
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  const stage = (project, file) => fetch(previewOrigin + '/games-live/' + project + '/' + file);
  return { id, home, dir, app, url, read, request, current, stage, previewOrigin };
}

test('an editor opened before a workspace switch cannot read or save another project with identical files', async t => {
  const { id, dir, home, app, url, request, current, stage } = await fixture(t);
  const { previewProjectId } = await request('/ts-preview', draft);
  const userWorkspaceRoot = path.join(home, 'new-root');
  const twin = path.join(userWorkspaceRoot, id);
  fs.cpSync(dir, twin, { recursive: true });
  assert.ok(
    (
      await fetch(app.url + '/api/workspace/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userWorkspaceRoot })
      })
    ).ok
  );
  const second = await (await fetch(url + id)).json();
  assert.ok(current.project.projectKey && second.project.projectKey !== current.project.projectKey);
  assert.equal((await stage(previewProjectId, entry)).status, 404);
  const layout = { baseLayout: current.layout, layout: { uiWidgets: [{ id: 'label', kind: 'label' }] } };
  for (const [route, data] of [
    ['', undefined],
    ['/files', undefined],
    ['/files', draft],
    ['/ts-files', { edits: [draft] }],
    ['/ts-members', undefined],
    ['/ts-preview', draft],
    ['/ts-language', {}],
    ['/layout', layout],
    ['/retro-rig?slotId=hero', undefined],
    ['/retro-rig', { create: true }],
    ['/fork', {}]
  ])
    assert.equal((await request(route, data, 409)).code, 'PROJECT_CHANGED');
  assert.equal(fs.readFileSync(path.join(twin, entry), 'utf8'), start);
  assert.ok(!fs.existsSync(path.join(twin, 'layout.json')));
  const saved = await request('/files', draft, 200, id, second.project.projectKey);
  assert.equal(saved.bundle.project.projectKey, second.project.projectKey);
});

test('the keyed stage cannot bypass optimistic layout writes, and an independent draft stays active', async t => {
  const { id, request, current, stage, url } = await fixture(t);
  const layout = { uiWidgets: [{ id: 'label', kind: 'label', text: 'new' }] };
  await request('/layout', { layout, baseLayout: current.layout });
  await request('/layout', { layout: current.layout, baseLayout: current.layout }, 409);
  await request('/layout', { layout: current.layout }, 400);
  assert.equal((await request('')).layout.uiWidgets[0].text, 'new');
  const first = await request('/ts-preview', { ...draft, editorId: 'first' });
  const other = (await (await fetch(url + 'other')).json()).project;
  for (let i = 0; i < 12; i++)
    await request('/ts-preview', { ...draft, editorId: 'second' }, 200, other.id, other.projectKey);
  const route = '/ts-preview/' + first.previewProjectId;
  await request(route, null, 404, other.id, other.projectKey);
  assert.equal((await stage(first.previewProjectId, 'src/ui/index.ts')).status, 200);
  await request(route, null);
  assert.equal((await stage(first.previewProjectId, entry)).status, 404);
  assert.equal((await stage(id, entry)).status, 200);
});

test('directory and literal dynamic imports resolve in the draft, live game, snapshot and exports', async t => {
  const { id, dir, url, request, stage, read, previewOrigin } = await fixture(t);
  const content = [
    "import {label} from './ui';",
    "const lazy=await import('./ui/index?lang=en');",
    'const words="import \'./ui\'";',
    "document.documentElement.dataset.result = [label,lazy.label,words].join('|');",
    "export function play(game,wing,id){ wing.slot2d('hero-'+id); game.music.play('calm'); }"
  ].join('\n');
  const edit = { ...draft, content };
  const { previewProjectId } = await request('/ts-preview', edit);
  const raw = await (await stage(previewProjectId, entry)).text();
  assert.match(raw, /\.\/ui\/index\.ts\?lang=en/);
  assert.ok(raw.includes(`"import './ui'"`));
  const boot = await (await stage(previewProjectId, 'boot.json')).json();
  assert.equal(boot.seed, 'wing-' + id);
  assert.deepEqual(boot.kinds, ['hero']);
  assert.equal(boot.gameMusic, true);
  assert.equal(read(entry), start);
  const saved = await request('/files', edit);
  assert.equal(read(entry), content);
  const live = await (await stage(id, 'boot.json')).json();
  for (const key of ['seed', 'gameMusic', 'kinds']) assert.deepEqual(boot[key], live[key]);
  const rev = saved.bundle.project.revision;
  assert.equal((await stage(id, entry + '?rev=' + rev)).status, 200);
  for (const target of ['source.zip', 'playable.html']) {
    const response = await fetch(url + id + '/export/' + target);
    assert.ok(response.ok, target);
    if (target === 'source.zip') {
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
      assert.equal(strFromU8(files[entry]), content);
    }
  }
  if (process.env.WING_TEST_BROWSER_EXE) {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    try {
      const page = await browser.newPage();
      for (const project of [id, previewProjectId, id + '&rev=' + rev]) {
        await page.goto(previewOrigin + '/stage.html?project=' + project);
        await page.waitForFunction(() => document.documentElement.dataset.result || window.__stageBootError);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.result), "first|first|import './ui'");
      }
    } finally {
      await browser.close();
    }
  }
  fs.writeFileSync(path.join(dir, 'src/ui.ts'), label);
  assert.match(await (await stage(id, entry)).text(), /\.\/ui\.ts\?t=/);
});

test('unresolvable module changes do not alter the template or make a copy', async t => {
  const { request, home, read } = await fixture(t, 'five-lanterns');
  for (const content of ["import './missing';", "await import('./missing');"]) {
    for (const route of ['/ts-preview', '/files'])
      assert.equal((await request(route, { ...draft, content }, 400)).code, 'MODULE_IMPORT');
  }
  assert.equal(read(entry), start);
  assert.deepEqual(fs.readdirSync(path.join(home, 'projects')), []);
});

test('multi-file drafts include new modules and rename a file with its import in one revision', async t => {
  const { id, dir, request, read, stage } = await fixture(t);
  const next = 'src/widgets/label.ts';
  const created = { filePath: 'src/gain.ts', content: 'export const n=9;' };
  const edit = {
    ...draft,
    content: "import {label} from './widgets/label'; import {n} from './gain'; console.log(label,n);"
  };
  const before = 'src/ui/index.ts';
  const edited = { filePath: before, content: label.replace('first', 'second'), baseContent: label };
  const { previewProjectId } = await request('/ts-preview', {
    ...edit,
    files: [{ filePath: next, content: edited.content }, created]
  });
  assert.match(await (await stage(previewProjectId, entry)).text(), /\.\/widgets\/label\.ts/);
  assert.match(await (await stage(previewProjectId, next)).text(), /second/);
  assert.equal((await stage(id, next)).status, 404);
  assert.equal(read(entry), start);
  const body = {
    edits: [edit, edited],
    renames: [{ filePath: before, to: next, baseContent: label }],
    creates: [created]
  };
  await request('/ts-files', { ...body, edits: [edit, { ...edited, baseContent: 'old' }] }, 409);
  await request('/ts-files', { ...body, creates: [{ ...created, filePath: entry }] }, 409);
  assert.equal(read(entry), start);
  assert.ok(!fs.existsSync(path.join(dir, next)));
  const saved = await request('/ts-files', body);
  assert.equal(saved.bundle.project.revision, 2);
  assert.equal(read(entry), edit.content);
  assert.equal(read(next), edited.content);
  assert.equal(read(created.filePath), created.content);
  assert.ok(!fs.existsSync(path.join(dir, before)));
  await request('/ts-files', { renames: [{ filePath: next, to: 'src/else.ts', baseContent: edited.content }] }, 400);
  assert.equal(read(next), edited.content);
});

test('a backup failure restores source files, manifest and revision state', async t => {
  const { dir, read, request } = await fixture(t);
  const meta = read('wing.project.json');
  const backups = path.join(dir, '.wing', 'backups');
  fs.mkdirSync(path.dirname(backups), { recursive: true });
  fs.writeFileSync(backups, 'unavailable');
  await request(
    '/ts-files',
    { edits: [draft], creates: [{ filePath: 'src/part.ts', content: 'export const n=1;' }] },
    500
  );
  assert.equal(read(entry), start);
  assert.equal(read('wing.project.json'), meta);
  assert.ok(!fs.existsSync(path.join(dir, 'src/part.ts')));
  assert.ok(!fs.existsSync(path.join(dir, '.wing/revisions.json')));
  fs.unlinkSync(backups);
  assert.equal((await request('/files', draft)).bundle.project.revision, 2);
});

test('rolling back sibling modules removes only new subfolders in child-first order', async t => {
  const { dir, request } = await fixture(t);
  const backups = path.join(dir, '.wing', 'backups');
  fs.mkdirSync(path.dirname(backups), { recursive: true });
  fs.writeFileSync(backups, 'unavailable');
  fs.mkdirSync(path.join(dir, 'src', 'existing'));
  const creates = ['src/tools/menu/one.ts', 'src/tools/panel/two.ts', 'src/existing/hud/three.ts'].map(filePath => ({
    filePath,
    content: 'export const name="label";'
  }));
  await request('/ts-files', { creates }, 500);
  assert.equal(fs.existsSync(path.join(dir, 'src', 'tools')), false);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'src', 'existing')), []);
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'ui', 'index.ts'), 'utf8'), label);
});

test('an editor keeps lazy dependencies on its playing alias across failed replacement frames', async t => {
  const { request, stage } = await fixture(t);
  const filePath = 'src/preview-only.ts';
  const editorId = 'live';
  const old = await request('/ts-preview', {
    ...draft,
    editorId,
    content: "export const lazy=()=>import('./preview-only')",
    files: [{ filePath, content: label }]
  });
  const keepAlive = old.previewProjectId;
  let candidate;
  for (let i = 0; i < 10; i++) {
    candidate = await request('/ts-preview', {
      ...draft,
      editorId,
      keepAlive,
      content: "throw Error('runtime failure')"
    });
  }
  await request('/ts-preview', { ...draft, editorId, keepAlive, content: 'const n =;' }, 400);
  assert.equal((await stage(candidate.previewProjectId, entry)).status, 200);
  assert.match(await (await stage(keepAlive, filePath)).text(), /first/);
  await request('/ts-preview/' + keepAlive, null);
  assert.equal((await stage(keepAlive, filePath)).status, 404);
});

test('a move cannot break startup imports in a read-only bridge or its helpers', async t => {
  const { request, dir, read } = await fixture(t);
  const filePath = 'src/ui/index.ts';
  const to = 'src/moved.ts';
  const startup = "import './src/ui/index.ts';";
  for (const caller of ['game.mjs', 'setup.mjs']) {
    fs.writeFileSync(
      path.join(dir, 'game.mjs'),
      (caller === 'game.mjs' ? startup : "import './setup.mjs';") + "import './src/main.ts';"
    );
    if (caller !== 'game.mjs') fs.writeFileSync(path.join(dir, caller), startup);
    const result = await request('/ts-files', { renames: [{ filePath, to, baseContent: label }] }, 400);
    assert.equal(result.code, 'MODULE_IMPORT');
    assert.equal(result.filePath, caller);
    assert.equal(read(filePath), label);
    assert.ok(!fs.existsSync(path.join(dir, to)));
  }
});

test('a move cannot silently retarget an untouched caller to a different file with the same stem', async t => {
  const { request, dir, read } = await fixture(t);
  fs.writeFileSync(path.join(dir, entry), "import './ui';");
  fs.writeFileSync(path.join(dir, 'src/ui.ts'), label);
  const result = await request(
    '/ts-files',
    { renames: [{ filePath: 'src/ui.ts', to: 'src/control.ts', baseContent: label }] },
    400
  );
  assert.equal(result.code, 'MODULE_IMPORT');
  assert.equal(result.filePath, entry);
  assert.equal(read('src/ui.ts'), label);
});

test('a draft can reach imported shared modules without exposing unrelated scripts to other players', async t => {
  const { dir, id, request, stage } = await fixture(t);
  fs.mkdirSync(path.join(dir, 'shared'));
  fs.writeFileSync(path.join(dir, 'shared/prize.ts'), label);
  fs.writeFileSync(path.join(dir, 'shared/unused.ts'), label);
  const { previewProjectId } = await request('/ts-preview', {
    ...draft,
    content: "import './buffer';",
    files: [{ filePath: 'src/buffer.ts', content: "export const lazy=()=>import('../shared/prize');" }]
  });
  assert.equal((await stage(previewProjectId, 'shared/prize.ts')).status, 200);
  assert.equal((await stage(previewProjectId, 'shared/unused.ts')).status, 404);
  assert.equal((await stage(id, 'shared/prize.ts')).status, 404);
});

test('an old browser cannot replace a newer layout without a baseline, and legacy tools can still write', async t => {
  const { app, id, url, request, current } = await fixture(t);
  const layout = { uiWidgets: [{ id: 'label', kind: 'label', text: 'new' }] };
  const submit = headers =>
    fetch(url + id + '/layout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ layout: current.layout })
    });
  assert.ok((await submit({})).ok);
  const baseLayout = (await request('')).layout;
  await request('/layout', { baseLayout, layout });
  assert.equal((await submit({ Origin: new URL(app.url).origin })).status, 400);
  assert.equal((await request('')).layout.uiWidgets[0].text, 'new');
});

test('the professional editor retains non-TS files, with project and content checks', async t => {
  const { id, read, request } = await fixture(t);
  const filePath = 'tuning.json';
  const edit = { legacy: true, filePath, baseContent: read(filePath), content: '{"parameters":[],"title":"reloaded"}' };
  await request('/files', { ...edit, content: '{' }, 400);
  const saved = await request('/files', edit);
  assert.equal(read(filePath), edit.content);
  assert.equal(saved.bundle.tuning.title, 'reloaded');
  assert.equal(saved.bundle.project.backupCount, 1);
  assert.equal(saved.projects.find(p => p.id === id).backupCount, 1);
  assert.equal(JSON.parse(read('.wing/revisions.json')).revisions.at(-1).tuning.title, 'reloaded');
  assert.equal((await request('/files', edit, 409)).code, 'MODULE_STALE');
  const meta = read('wing.project.json');
  const changed = { ...JSON.parse(meta), title: 'other title' };
  const saveMeta = { legacy: true, filePath: 'wing.project.json', baseContent: meta, content: JSON.stringify(changed) };
  await request('/files', { ...saveMeta, content: JSON.stringify({ ...changed, id: 'other' }) }, 400);
  const result = await request('/files', saveMeta);
  assert.equal(result.bundle.project.title, changed.title);
  assert.equal(result.bundle.project.id, id);
  assert.equal(result.bundle.project.revision, 3);
  await request('/files', { ...draft, legacy: true, content: "import './missing';" }, 400);
  assert.equal(read(entry), start);
});

test('failed saves abandon only the unpublished auto-fork, and a retry opens the new project', async t => {
  const { dir, home, request, read, current } = await fixture(t, 'five-lanterns');
  const tuning = read('tuning.json');
  fs.writeFileSync(path.join(dir, 'tuning.json'), '{');
  await request('/ts-files', { edits: [draft] }, 500);
  assert.equal(read(entry), start);
  assert.deepEqual(fs.readdirSync(path.join(home, 'projects')), []);
  fs.writeFileSync(path.join(dir, 'tuning.json'), tuning);
  const saved = await request('/ts-files', { edits: [draft] });
  assert.equal(saved.autoForked, true);
  assert.equal(read(entry), start);
  assert.notEqual(saved.bundle.project.projectKey, current.project.projectKey);
  assert.equal(fs.readFileSync(path.join(saved.bundle.project.diskPath, entry), 'utf8'), draft.content);
});

test('gutter breakpoints pause standalone preview statements without changing conditions or template literals', async t => {
  const { request, stage, read } = await fixture(t);
  const content = [
    'let score: number = 0;',
    'if (false)',
    '  score++;',
    'const text = `line',
    'middle`;',
    'export {score, text};'
  ].join('\n');
  const { previewProjectId } = await request('/ts-preview', { ...draft, content, breakpoints: [1, 3, 5] });
  const js = await (await stage(previewProjectId, entry)).text();
  assert.match(js, /^debugger; let score/);
  assert.equal(js.match(/debugger;/g).length, 1);
  const trial = await import('data:text/javascript,' + encodeURIComponent(js));
  assert.equal(trial.score, 0);
  assert.equal(trial.text, 'line\nmiddle');
  assert.equal(read(entry), start);
  await request('/ts-preview', { ...draft, breakpoints: [-1] }, 400);
});

test('a project with a missing import opens for repair while saving and exporting stay strict', async t => {
  const broken = "import './missing';\nexport const score = 1;\n";
  const { current, id, dir, url, read, request } = await fixture(t, 'damaged', broken);
  assert.ok(current.project?.projectKey, current.error);
  const baseContent = current.sourceFiles.find(file => file.path === entry)?.content;
  assert.equal(baseContent, broken);
  const invalid = { filePath: entry, baseContent, content: broken.replace('1', '2') };
  assert.equal((await request('/files', invalid, 400)).code, 'MODULE_IMPORT');
  const archive = url + id + '/export/source.zip';
  const rejected = await fetch(archive);
  assert.equal(rejected.ok, false);
  assert.match((await rejected.json()).error, /missing/);
  assert.equal(read(entry), broken);
  const repair = { ...invalid, content: invalid.content.replace('./missing', './ui') };
  const saved = await request('/files', repair);
  assert.equal(saved.bundle.project.revision, 2);
  assert.equal(read(entry), repair.content);
  const response = await fetch(archive);
  assert.equal(response.status, 200);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  assert.equal(strFromU8(files[entry]), repair.content);
  fs.writeFileSync(path.join(dir, 'tuning.json'), '{');
  assert.equal((await request('', undefined, 500)).code, 'INTERNAL_ERROR');
});
