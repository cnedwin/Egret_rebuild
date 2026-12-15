// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { suggestRetroEdit } from '../server/retro-advice.mjs';

async function sourceProject(t, protectTemplates = true) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-edit-'));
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
  const id = 'five-lanterns';
  const template = path.join(gamesRoot, id);
  const copies = path.join(home, 'projects');
  const filePath = 'src/main.ts';
  const baseContent =
    "import { label } from './ui/label';\nexport const speed: number = 10;\n" +
    'document.documentElement.dataset.current = label + speed;\n';
  const content = baseContent.replace('10', '24');
  const labelSource = 'export const label: string = "A";\n';
  fs.mkdirSync(path.join(template, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(template, 'wing.project.json'),
    JSON.stringify({ id, mode: '2d', title: 'Test', revision: 1 })
  );
  fs.writeFileSync(path.join(template, 'tuning.json'), '{"parameters":[]}');
  fs.writeFileSync(path.join(template, 'game.mjs'), "import './src/main.ts';");
  fs.writeFileSync(path.join(template, filePath), baseContent);
  fs.mkdirSync(path.join(template, 'src/ui'));
  fs.writeFileSync(path.join(template, 'src/ui/label.ts'), labelSource);
  fs.writeFileSync(path.join(template, 'src/other.js'), 'export const js = true;');
  app = await createWingServer({ gamesRoot, protectTemplates, port: 0, getLanHosts: () => ['127.0.0.1'] });
  return { id, app, template, copies, filePath, baseContent, content, labelSource };
}

test('modular upgrade checks the actual entry and owner before forking and converts only the copy', async t => {
  const { id, app, template, copies, labelSource } = await sourceProject(t);
  fs.unlinkSync(path.join(template, 'src/main.ts'));
  const filePath = 'game.mjs';
  const baseContent = 'await wingPlay({ width: 741, height: 540 });\r\n';
  const game = path.join(template, filePath);
  fs.writeFileSync(game, baseContent);
  const url = app.url + '/api/projects/' + id;
  const { project } = await (await fetch(url)).json();
  const upgrade = async (body, owner, status, endpoint = url) => {
    const response = await fetch(endpoint + '/upgrade-modular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(owner ? { 'x-wing-project-key': owner } : {}) },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    assert.equal(response.status, status, data.error ?? 'Unexpected modular upgrade result');
    return data;
  };
  const draft = { filePath, baseContent };
  const key = project.projectKey;
  assert.equal((await upgrade(draft, 'another-owner', 409)).code, 'PROJECT_CHANGED');
  assert.equal((await upgrade({ ...draft, baseContent: baseContent.trim() }, key, 409)).code, 'MODULE_STALE');
  await upgrade({ ...draft, filePath: 'src/ui/label.ts', baseContent: labelSource }, key, 400);
  await upgrade({ filePath }, key, 400);
  await upgrade(draft, undefined, 400);
  const reserved = path.join(template, 'src/ui/hud.ts');
  fs.writeFileSync(reserved, 'export const mine = 1;');
  await upgrade(draft, key, 409);
  assert.equal(fs.readFileSync(reserved, 'utf8'), 'export const mine = 1;');
  fs.unlinkSync(reserved);
  // A valid module export cannot become a statement inside the generated scene function.
  const exported = 'export const speed = 1;\n' + baseContent;
  fs.writeFileSync(game, exported);
  const failure = await upgrade({ filePath, baseContent: exported }, key, 422);
  assert.equal(failure.code, 'MODULE_SYNTAX');
  assert.equal(failure.filePath, 'src/scenes/stage.scene.ts');
  assert.equal(fs.readFileSync(game, 'utf8'), exported);
  assert.deepEqual(fs.readdirSync(copies), []);
  fs.writeFileSync(game, baseContent);
  const result = await upgrade(draft, key, 200);
  assert.equal(result.autoForked, true);
  assert.notEqual(result.bundle.project.projectKey, key);
  const copy = path.join(copies, result.projectId);
  assert.match(fs.readFileSync(path.join(copy, 'src/scenes/stage.scene.ts'), 'utf8'), /width: 741/);
  assert.equal(fs.readFileSync(path.join(copy, 'src/ui/label.ts'), 'utf8'), labelSource);
  assert.equal(fs.readFileSync(game, 'utf8'), baseContent);
  assert.ok(!fs.existsSync(path.join(template, 'src/main.ts')));
  const next = app.url + '/api/projects/' + result.projectId;
  await upgrade(draft, result.bundle.project.projectKey, 409, next);
  assert.equal((await upgrade(undefined, undefined, 200, next)).alreadyModular, true);
  assert.equal((await upgrade({}, undefined, 200, next)).alreadyModular, true);
});

test('a replacement project at the same path cannot inherit an upgrade addressed to the old directory', async t => {
  const { id, app, template, copies } = await sourceProject(t, false);
  fs.unlinkSync(path.join(template, 'src/main.ts'));
  const filePath = 'game.mjs';
  const baseContent = 'await wingPlay({ width: 504, height: 900 });\n';
  fs.writeFileSync(path.join(template, filePath), baseContent);
  const url = app.url + '/api/projects/' + id;
  const key = async () => (await (await fetch(url)).json()).project.projectKey;
  const upgrade = owner =>
    fetch(url + '/upgrade-modular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-wing-project-key': owner },
      body: JSON.stringify({ filePath, baseContent })
    });
  const prior = await key();
  fs.renameSync(template, template + '-original');
  fs.cpSync(template + '-original', template, { recursive: true });
  assert.equal((await upgrade(prior)).status, 409);
  assert.equal(fs.readFileSync(path.join(template, filePath), 'utf8'), baseContent);
  const current = await key();
  const response = await upgrade(current);
  const result = await response.json();
  assert.equal(response.status, 200, result.error);
  assert.equal(result.bundle.project.projectKey, current);
  assert.equal(result.autoForked, false);
  assert.match(fs.readFileSync(path.join(template, 'src/scenes/stage.scene.ts'), 'utf8'), /width: 504/);
  assert.deepEqual(fs.readdirSync(copies), []);
});

test('project completions use the active dimensionality, including the 3D overrides of play methods', async t => {
  const { id, app, template, copies } = await sourceProject(t);
  const read = async () => {
    const response = await fetch(app.url + '/api/projects/' + id + '/ts-members');
    assert.equal(response.status, 200);
    const { members } = await response.json();
    const result = new Map(members.map(m => [m.owner + '.' + m.name, m.signature]));
    assert.equal(result.size, members.length);
    return result;
  };
  const flat = await read();
  assert.match(flat.get('game.burst'), /options\?: PlayBurstOptions/);
  assert.equal(flat.has('game.box'), false);
  assert.equal(flat.get('game.screen.height'), 'readonly height: number');
  assert.match(flat.get('wing.onTable'), /listener: \(rows: Row\[\]\) => void/);
  assert.match(flat.get('wing.ui.panel'), /readonly tone\?: 'surface' \| 'raised'/);
  assert.equal(flat.has('wing.ui.tone'), false);
  assert.match(flat.get('wing.save.get'), /^get<T/);
  assert.match(flat.get('wing.scenes.goto'), /Promise<void>/);
  fs.writeFileSync(path.join(template, 'wing.project.json'), JSON.stringify({ id, mode: '3d', title: 'Test' }));
  const world = await read();
  assert.match(world.get('game.burst'), /z: number, options\?: PlayBurst3D/);
  assert.match(world.get('game.box'), /PlayThing3D/);
  assert.match(world.get('game.camera.lookAt'), /z: number/);
  assert.equal(world.get('game.rect'), flat.get('game.rect'));
  assert.deepEqual(fs.readdirSync(copies), []);
});

test('source saves check syntax and stale drafts before making a personal copy', async t => {
  const { id, app, template, copies, filePath, baseContent, content, labelSource } = await sourceProject(t);
  const files = project => app.url + '/api/projects/' + project + '/files';
  const save = async (body, status, project = id) => {
    const response = await fetch(files(project), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    assert.equal(response.status, status, data.error);
    return data;
  };
  const draft = { filePath, baseContent, content };
  for (const filePath of ['../other.ts', 'src/../main.ts', 'tuning.json', '.wing/notes.ts', 'game.mjs', 'src/other.js'])
    assert.equal((await save({ ...draft, filePath }, 400)).code, 'MODULE_PATH_INVALID');
  assert.equal((await save({ ...draft, baseContent: baseContent.trim() }, 409)).code, 'MODULE_STALE');
  assert.equal((await save({ ...draft, content: 'const =' }, 400)).code, 'MODULE_SYNTAX');
  const label = { filePath: 'src/ui/label.ts', baseContent: labelSource };
  assert.equal((await save(label, 400)).code, 'MODULE_CONTENT_INVALID');
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const preview = async (module, status = 200) => {
    const response = await fetch(app.url + '/api/projects/' + id + '/ts-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(module)
    });
    const data = await response.json();
    assert.equal(response.status, status, data.error);
    return data.previewProjectId;
  };
  const stage = (project, name = filePath) => fetch(previewOrigin + '/games-live/' + project + '/' + name);
  await preview({ filePath, content: 'export const =' }, 400);
  await preview({ filePath: 'src/other.js', content }, 400);
  await preview({ filePath: 'src/missing.ts', content }, 400);
  const first = await preview({ filePath, content });
  const second = await preview({ filePath, content: content.replace('24', '81') });
  assert.notEqual(first, second);
  assert.match(await (await stage(first, 'game.mjs')).text(), /src\/main\.ts/);
  assert.match(await (await stage(first)).text(), /speed = 24/);
  assert.match(await (await stage(second)).text(), /speed = 81/);
  assert.match(await (await stage(first, label.filePath)).text(), /label = "A"/);
  assert.match(await (await stage(id)).text(), /speed = 10/);
  assert.equal((await stage(first, 'src/main.ts?rev=1')).status, 409);
  assert.equal((await (await stage(first, 'boot.json')).json()).projectId, first);
  assert.equal(fs.readFileSync(path.join(template, filePath), 'utf8'), baseContent);
  const nested = await preview({ filePath: label.filePath, content: labelSource.replace('A', 'B') });
  if (process.env.WING_TEST_BROWSER_EXE) {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    try {
      const page = await browser.newPage();
      for (const [project, expected] of [
        [first, 'A24'],
        [second, 'A81'],
        [nested, 'B10'],
        [id, 'A10']
      ]) {
        await page.goto(previewOrigin + '/stage.html?project=' + project);
        await page.waitForFunction(value => document.documentElement.dataset.current === value, expected, {
          timeout: 5000
        });
      }
    } finally {
      await browser.close();
    }
  }
  for (let i = 0; i < 6; i++) await preview({ filePath, content });
  assert.equal((await stage(first)).status, 404);
  assert.equal((await stage(second)).status, 200);
  assert.deepEqual(fs.readdirSync(copies), []);
  const saved = await save(draft, 200);
  const copy = saved.projectId;
  assert.ok(saved.autoForked && saved.projects.some(project => project.id === copy));
  assert.notEqual(copy, id);
  assert.equal(fs.readFileSync(path.join(template, filePath), 'utf8'), baseContent);
  assert.equal(saved.bundle.sourceFiles.find(file => file.path === filePath).content, content);
  assert.equal((await save({ ...draft, content: 'export const x = 0;' }, 409, copy)).code, 'MODULE_STALE');
  const updated = await save({ ...label, content: labelSource.replace('A', 'B') }, 200, copy);
  assert.equal(updated.autoForked, false);
  const result = await (await fetch(files(copy))).json();
  assert.equal(result.files.find(f => f.path === filePath).content, content);
  assert.equal(result.files.find(f => f.path === label.filePath).content, labelSource.replace('A', 'B'));
  assert.equal(fs.readFileSync(path.join(template, label.filePath), 'utf8'), labelSource);
});

const source = { kind: 'source', selection: { path: 'src/main.ts', row: 3, code: 'speed += 2;' }, prompt: '减半' };
const pose = { kind: 'pose', selection: { bone: 'head', clip: 'idle', time: 0, rotate: 10 }, prompt: '抬头' };
const widget = { kind: 'widget', selection: { editable: ['color', 'fontSize'], text: '开始' }, prompt: '更醒目' };

function model(answer) {
  return {
    loadRawConfig: () => ({ preferredBrain: 'openai' }),
    pickAvailableLlm: () => 'openai',
    generateMultimodalText: async request => ({ text: answer(request) })
  };
}

test('one explicit request shares only the selection and instruction, and changes no input', async () => {
  for (const [body, patch] of [
    [source, { replacement: 'speed += 1;' }],
    [pose, { rotate: 15, x: 2 }],
    [widget, { color: '#FA3080', fontSize: 22 }]
  ]) {
    const before = structuredClone(body);
    const calls = [];
    const proposal = { summary: '调整选中内容。', patch };
    const byok = model(request => {
      calls.push(request);
      return JSON.stringify(proposal);
    });
    assert.deepEqual(await suggestRetroEdit(body, byok), proposal);
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.equal(call.strictProvider, true);
    assert.equal(call.providerOverride, 'openai');
    assert.deepEqual(call.attachments, []);
    assert.deepEqual(JSON.parse(call.userPrompt), { selection: body.selection, prompt: body.prompt });
    assert.deepEqual(body, before);
  }
});

test('missing intent or invalid selections never invoke a model, and missing credentials have no fallback', async () => {
  let calls = 0;
  const byok = model(() => {
    calls++;
  });
  for (const request of [
    null,
    {},
    { ...source, prompt: '   ' },
    { ...source, kind: 'constructor' },
    { ...source, selection: { code: '' } },
    { ...source, selection: { code: 'x'.repeat(12001) } },
    { ...source, prompt: 'x'.repeat(1601) },
    { ...source, selection: { code: ' ' } },
    { ...widget, selection: {} },
    { ...widget, selection: { editable: [] } },
    { ...pose, selection: null },
    { ...pose, selection: {} },
    { ...pose, selection: { ...pose.selection, time: NaN } }
  ])
    await assert.rejects(suggestRetroEdit(request, byok), { status: 400, code: 'RETRO_REQUEST' });
  await assert.rejects(
    suggestRetroEdit(source, { ...byok, loadRawConfig: () => ({ preferredBrain: 'builtin-synth' }) }),
    { status: 503, code: 'AI_UNAVAILABLE' }
  );
  assert.equal(calls, 0);
});

test('an invalid field rejects the whole proposal, including valid fields in the same reply', async () => {
  for (const [body, patch] of [
    [widget, { color: '#abcdef', text: 'not editable' }],
    [widget, { color: 'green' }],
    [pose, { rotate: 90, bone: 'arm' }],
    [pose, { rotate: 361 }],
    [source, { replacement: 'ok', path: 'src/other.ts' }],
    [source, { replacement: 'x'.repeat(24001) }]
  ]) {
    const byok = model(() => JSON.stringify({ summary: 'Suggestion', patch }));
    await assert.rejects(suggestRetroEdit(body, byok), { status: 502, code: 'RETRO_ADVICE' });
  }
});
