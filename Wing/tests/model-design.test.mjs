// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createModelDesigns } from '../server/model-design.mjs';
import { writeParametricModel } from '../server/multimodal-byok.mjs';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

const shape = {
  parts: [
    {
      name: 'hull',
      shape: 'loft',
      sections: [
        [0, 0, 0, 0, 0],
        [0, 0.5, 0, 0.48, 0.45],
        [0.1, 1, 0, 0.22, 0.16],
        [0.5, 1.6, 0, 0, 0]
      ],
      color: '#366997'
    },
    {
      name: 'rim',
      shape: 'sphere',
      scale: [0.68, 0.09, 0.57],
      pos: [0, 0.8, 0],
      rotation: [0, 0, 18],
      metallic: 0.8,
      color: '#da922a'
    }
  ]
};

test('a draft previews actual GLB, protects a template, and cannot be replayed or overwrite a concurrent edit', async () => {
  const old = process.env.EGRET_WING_HOME;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-'));
  process.env.EGRET_WING_HOME = path.join(root, 'home');
  let app;
  try {
    const gamesRoot = path.join(root, 'games');
    const source = path.join(gamesRoot, 'cloudlight-watch');
    fs.cpSync(path.join(ROOT_DIR, 'games', 'cloudlight-watch'), source, { recursive: true });
    const initial = fs.readFileSync(path.join(source, 'slots.json'));
    app = await createWingServer({ port: 0, gamesRoot, protectTemplates: true });
    const call = async (body, id = 'cloudlight-watch', slot = 'enemy-boss') => {
      const res = await fetch(app.url + '/api/projects/' + id + '/slots/' + slot + '/model-design', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      return { status: res.status, ...(await res.json()) };
    };
    let calls = 0;
    const settings = app.byok.loadRawConfig();
    app.byok.loadRawConfig = () => ({
      ...settings,
      preferredBrain: 'openai',
      openai: { apiKey: 'fixture' },
      preferred3dProvider: 'tripo',
      tripo: { apiKey: 'fixture' }
    });
    app.byok.generateMultimodalText = async ({ systemPrompt, userPrompt, providerOverride, strictProvider }) => {
      calls++;
      assert.equal(providerOverride, 'openai');
      assert.equal(strictProvider, true);
      assert.match(systemPrompt, /loft/i);
      assert.match(userPrompt, /青铜/);
      return { provider: 'fixture', text: JSON.stringify(shape) };
    };
    const prepare = { action: 'preview', prompt: '青铜飞鱼' };
    const first = await call(prepare);
    assert.equal(first.status, 200, first.error);
    assert.equal(first.modelStats.lofts, 1);
    assert.ok(first.modelStats.triangles > 20);
    const bytes = Buffer.from(first.model.split(',')[1], 'base64');
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal((await call({ action: 'apply', token: first.token }, 'cloudlight-watch', 'unknown')).status, 404);
    assert.deepEqual(initial, fs.readFileSync(path.join(source, 'slots.json')));
    const apply = { action: 'apply', token: first.token };
    const done = await call(apply);
    assert.equal(done.status, 200, done.error);
    assert.ok(done.autoForked);
    assert.equal(done.slots.find(s => s.id === 'enemy-boss').file, 'assets/' + path.basename(done.stageUrl));
    assert.equal(calls, 1);
    assert.deepEqual(Buffer.from(await (await fetch(app.url + done.stageUrl)).arrayBuffer()), bytes);
    assert.deepEqual(initial, fs.readFileSync(path.join(source, 'slots.json')));
    assert.equal((await call(apply)).status, 409);
    const alt = await call(prepare, done.projectId);
    const newer = await call(prepare, done.projectId);
    const replacement = await call({ action: 'apply', token: newer.token }, done.projectId);
    assert.equal(replacement.status, 200);
    assert.equal((await call({ action: 'apply', token: alt.token }, done.projectId)).status, 409);
    const restored = await call({ action: 'undo', token: replacement.undoToken }, done.projectId);
    assert.equal(restored.status, 200);
    assert.equal(restored.stageUrl, done.stageUrl);
    assert.equal(
      (await call({ action: 'undo', token: done.undoToken }, done.projectId)).status,
      409,
      'no second undo after restoring the immediately previous model'
    );
    const cancel = await call(prepare, done.projectId);
    assert.equal((await call({ action: 'discard', token: cancel.token }, done.projectId)).status, 200);
    assert.equal((await call({ action: 'apply', token: cancel.token }, done.projectId)).status, 409);
    // A revision must not evict its parent in a full cache. Applying either consumes this chain
    // even for a template whose slot stays unchanged when Wing makes a copy.
    const parent = await call(prepare);
    for (let index = 0; index < 5; index++) assert.equal((await call(prepare)).status, 200);
    app.byok.generateMultimodalText = async () => ({
      provider: 'fixture',
      text: JSON.stringify({ edits: [{ name: 'rim', set: { roughness: 0.81 } }] })
    });
    const child = await call({ action: 'refine', token: parent.token, prompt: '让边缘变粗糙' });
    assert.equal(child.status, 200);
    assert.equal((await call({ action: 'restore', token: parent.token })).status, 200);
    assert.equal((await call({ action: 'apply', token: child.token })).status, 200);
    assert.equal((await call({ action: 'apply', token: parent.token })).status, 409);
    app.byok.generateMultimodalText = async () => {
      throw Error('sensitive fixture text');
    };
    const failed = await call(prepare, done.projectId);
    assert.equal(failed.status, 502);
    assert.doesNotMatch(JSON.stringify(failed), /sensitive/);
    assert.equal((await call({ ...prepare, prompt: '  ' }, done.projectId)).status, 400);
  } finally {
    try {
      await app?.close();
    } finally {
      if (old === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = old;
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
  }
});

test('HTTP refinement changes only the named material and leaves drafts intact until apply', async t => {
  const old = process.env.EGRET_WING_HOME;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-refine-'));
  process.env.EGRET_WING_HOME = path.join(root, 'home');
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (old === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = old;
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  const id = 'snow-shrine-3d';
  const gamesRoot = path.join(root, 'games');
  const dir = path.join(gamesRoot, id);
  fs.cpSync(path.join(ROOT_DIR, 'tests', 'fixtures', 'games', id), dir, { recursive: true });
  app = await createWingServer({ port: 0, gamesRoot });
  const settings = app.byok.loadRawConfig();
  app.byok.loadRawConfig = () => ({
    ...settings,
    preferredBrain: 'openai',
    preferred3dProvider: 'agent',
    openai: { apiKey: 'fixture' }
  });
  const requests = [];
  let answer = shape;
  app.byok.generateMultimodalText = async input => {
    requests.push(input);
    return { provider: 'fixture', text: JSON.stringify(answer) };
  };
  const post = async (body, status, slot = 'lantern-bearer-3d') => {
    const res = await fetch(`${app.url}/api/projects/${id}/slots/${slot}/model-design`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const result = await res.json();
    assert.equal(res.status, status, result.error);
    return result;
  };
  const manifest = () => fs.readFileSync(path.join(dir, 'slots.json'));
  const initial = manifest();
  const files = fs.readdirSync(dir, { recursive: true }).sort();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const preview = { action: 'preview', prompt: '青铜飞鱼' };
  const expired = await post(preview, 200);
  t.mock.timers.tick(5 * 60000);
  const first = await post(preview, 200);
  t.mock.timers.tick(15 * 60000);
  const refine = { action: 'refine', token: first.token, prompt: '只把边框改成青绿色' };
  await post({ ...preview, views: 'not a picture' }, 400);
  await post({ ...refine, views: 'never to the API' }, 400);
  await post({ ...refine, token: expired.token }, 409);
  await post({ action: 'restore', token: expired.token }, 409);
  await post(refine, 409, 'shrine-torii-3d');
  assert.equal(requests.length, 2, 'reject expired and cross-slot tokens before calling the model');
  answer = { edits: [{ name: 'missing', set: { color: '#009988' } }] };
  await post(refine, 502);
  answer = { edits: [{ name: 'rim', set: { color: '#009988' } }] };
  const next = await post(refine, 200);
  assert.equal(requests.length, 4);
  assert.match(requests.at(-1).userPrompt, /只把边框改成青绿色/);
  assert.match(requests.at(-1).userPrompt, /rim/);
  assert.ok(next.token && next.token !== first.token);
  await post({ action: 'restore', token: first.token }, 200);
  await post({ action: 'restore', token: first.token }, 409, 'shrine-torii-3d');
  assert.deepEqual(next.modelStats, first.modelStats);
  assert.deepEqual(manifest(), initial);
  assert.deepEqual(fs.readdirSync(dir, { recursive: true }).sort(), files);
  const unpack = draft => {
    const bytes = Buffer.from(draft.model.split(',')[1], 'base64');
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    const end = 20 + bytes.readUInt32LE(12);
    return { bytes, doc: JSON.parse(bytes.subarray(20, end)), geometry: bytes.subarray(end) };
  };
  const before = unpack(first),
    after = unpack(next);
  assert.deepEqual(after.geometry, before.geometry);
  // Only the rim's base colour changes. Check the actual linear RGB values stored in the GLB.
  const rim = doc => doc.materials.find(m => m.name === 'rim').pbrMetallicRoughness;
  const color = rim(after.doc).baseColorFactor;
  assert.notDeepEqual(rim(before.doc).baseColorFactor, color);
  assert.deepEqual(
    color.map(value => Number(value.toFixed(7))),
    [0, 0.3185468, 0.2462013, 1]
  );
  rim(before.doc).baseColorFactor = color;
  assert.deepEqual(after.doc, before.doc);
  const done = await post({ action: 'apply', token: next.token }, 200);
  assert.deepEqual(Buffer.from(await (await fetch(app.url + done.stageUrl)).arrayBuffer()), after.bytes);
  await post({ action: 'apply', token: first.token }, 409);
  assert.equal(requests.length, 4);
});

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-owner-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const first = path.join(root, 'a', 'island'),
    second = path.join(root, 'b', 'island');
  const original = {
    id: 'hero',
    kind: 'model3d',
    prompt: 'old',
    url: null,
    glbUrl: '/games-live/island/assets/old.glb',
    rigBody: 'body',
    clips: ['idle'],
    taskId: 'original-task',
    taskProvider: 'meshy',
    taskPrompt: 'original model prompt',
    taskError: 'prior error'
  };
  const read = dir => JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  const save = (dir, doc) => fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify(doc));
  for (const dir of [first, second]) {
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'assets', 'old.glb'), 'original');
    save(dir, { slots: [original, { id: 'other', kind: 'model3d', prompt: 'beam' }] });
  }
  const project = { id: 'island', dir: first, isTemplate: false, storageSource: 'workspace' };
  const design = createModelDesigns({
    byok: { generateSlotAsset: async input => writeParametricModel({ ...input, answer: shape, provider: 'fixture' }) },
    resolveProject: () => ({ ...project }),
    ensureWritableTarget: () => ({ ...project, autoForked: false })
  });
  const run = (action, token, slot = 'hero') => design(project.id, slot, { action, prompt: 'bronze', token });
  return { first, second, original, read, save, project, run };
}

test('a draft and its undo stay with their physical project and storage source across workspace switches', async t => {
  const { first, second, project, read, save, run } = workspace(t);
  const untouched = read(second);
  const preview = await run('preview');
  project.dir = second;
  await assert.rejects(run('apply', preview.token), { status: 409 });
  assert.deepEqual(read(second), untouched);
  assert.deepEqual(fs.readdirSync(path.join(second, 'assets')), ['old.glb']);
  project.dir = first;
  const another = await run('preview');
  project.storageSource = 'external';
  await assert.rejects(run('apply', another.token), { status: 409 });
  project.storageSource = 'workspace';
  const pending = run('preview');
  project.dir = second;
  await assert.rejects(pending, { status: 409 });
  project.dir = first;
  const done = await run('apply', (await run('preview')).token);
  save(second, read(first));
  project.dir = second;
  await assert.rejects(run('undo', done.undoToken), { status: 409 });
  assert.deepEqual(read(second), read(first));
  project.dir = first;
  const beforeSwap = await run('preview');
  fs.renameSync(first, first + '-old');
  fs.cpSync(second, first, { recursive: true });
  await assert.rejects(run('apply', beforeSwap.token), { status: 409 });
  assert.deepEqual(read(first), read(second));
});

test('a one-slot edit preserves legacy field names, URLs and extensions in the source manifest', async t => {
  const { first, read, save, run } = workspace(t);
  const previous = {
    id: 'hero',
    type: 'model3d',
    description: 'figure',
    glbUrl: '/games-live/old-owner/assets/old.glb',
    extension: { author: 'user' }
  };
  const other = {
    id: 'other',
    type: 'sprite2d',
    description: 'picture',
    url: '/games-live/old-owner/assets/frame.png'
  };
  fs.writeFileSync(
    path.join(first, 'wing.project.json'),
    JSON.stringify({ id: 'island', mode: '3d', forkedFrom: 'old-owner' })
  );
  const doc = { custom: { version: 7 }, slots: [previous, other] };
  save(first, doc);
  const done = await run('apply', (await run('preview')).token);
  assert.deepEqual(read(first).slots[1], other);
  assert.deepEqual(read(first).custom, doc.custom);
  const restored = await run('undo', done.undoToken);
  assert.deepEqual(read(first), doc);
  assert.equal(restored.stageUrl, '/games-live/island/assets/old.glb');
  assert.equal(restored.slots[0].kind, 'model3d');
  assert.equal(restored.slots[0].prompt, 'figure');
});

test('undo history is bounded across slots, with the latest 32 still available', async t => {
  const { first, save, run } = workspace(t);
  const slots = Array.from({ length: 33 }, (_, i) => ({ id: 'model-' + i, kind: 'model3d', prompt: 'item' }));
  save(first, { slots });
  const tokens = [];
  for (const { id } of slots)
    tokens.push((await run('apply', (await run('preview', undefined, id)).token, id)).undoToken);
  await assert.rejects(run('undo', tokens[0], slots[0].id), { status: 409 });
  for (const i of [1, 32]) assert.equal((await run('undo', tokens[i], slots[i].id)).stageUrl, null);
});

test('undo restores one prior slot, preserves other edits and files, and expires without exporting history', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { first, read, save, original, run } = workspace(t);
  const apply = async () => run('apply', (await run('preview')).token);
  const done = await apply();
  assert.equal(done.undoUntil, Date.now() + 20 * 60000);
  const doc = read(first);
  assert.equal(doc.slots[0].glbUrl, done.stageUrl);
  for (const key of ['taskId', 'taskProvider', 'taskPrompt', 'taskError', 'clips', 'rigBody'])
    assert.ok(!(key in doc.slots[0]), key);
  assert.doesNotMatch(JSON.stringify(doc), /undo|old\.glb|original-task/);
  doc.slots[1].prompt = 'new beam';
  save(first, doc);
  await assert.rejects(run('undo', done.undoToken, 'other'), { status: 409 });
  const restored = await run('undo', done.undoToken);
  assert.equal(restored.stageUrl, original.glbUrl);
  assert.deepEqual(restored.slots[0], original);
  assert.deepEqual(read(first).slots, [original, doc.slots[1]]);
  assert.equal(fs.readFileSync(path.join(first, 'assets', 'old.glb'), 'utf8'), 'original');
  assert.equal(fs.readdirSync(path.join(first, 'assets')).length, 2);
  await assert.rejects(run('undo', done.undoToken), { status: 409 });
  const latest = await apply();
  const changed = read(first);
  changed.slots[0].prompt = 'edited outside';
  save(first, changed);
  await assert.rejects(run('undo', latest.undoToken), { status: 409 });
  assert.deepEqual(read(first), changed);
  const limited = await apply();
  t.mock.timers.tick(20 * 60000);
  await assert.rejects(run('undo', limited.undoToken), { status: 409 });
  assert.equal(read(first).slots[0].glbUrl, limited.stageUrl);
});

test('the art panel rotates a compiled model and requests confirmation before replacing it', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium'
}, async () => {
  const { chromium } = await import('playwright-core');
  const old = process.env.EGRET_WING_HOME;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-browser-'));
  process.env.EGRET_WING_HOME = path.join(root, 'home');
  let app, browser;
  try {
    const gamesRoot = path.join(root, 'games');
    const source = path.join(gamesRoot, 'snow-shrine-3d');
    fs.cpSync(path.join(ROOT_DIR, 'tests', 'fixtures', 'games', 'snow-shrine-3d'), source, { recursive: true });
    const before = fs.readFileSync(path.join(source, 'slots.json'));
    app = await createWingServer({ port: 0, gamesRoot, protectTemplates: false });
    const settings = app.byok.loadRawConfig();
    app.byok.loadRawConfig = () => ({
      ...settings,
      preferredBrain: 'openai',
      openai: { apiKey: 'fixture' },
      preferred3dProvider: 'agent'
    });
    app.byok.generateMultimodalText = async () => ({ provider: 'fixture', text: JSON.stringify(shape) });
    browser = await chromium.launch({ headless: true, executablePath: process.env.WING_TEST_BROWSER_EXE });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url);
    await page.getByTestId('dock-tab-assets').click();
    const open = page.getByTestId('btn-gen-lantern-bearer-3d');
    await open.click();
    const modal = page.getByRole('dialog', { name: /Agent 建模/ });
    const generate = modal.getByRole('button', { name: '生成预览' });
    const apply = modal.getByRole('button', { name: '应用此模型' });
    assert.ok(await apply.isDisabled());
    await generate.click();
    await modal.getByText(/1 件曲面/).waitFor();
    await modal.getByRole('button', { name: '应用此模型', disabled: false }).waitFor();
    await modal.getByRole('button', { name: '正面' }).click();
    const canvas = modal.locator('canvas');
    const front = await canvas.screenshot();
    await modal.getByRole('button', { name: '侧面' }).click();
    const side = await canvas.screenshot();
    assert.notDeepEqual(side, front);
    const description = modal.locator('textarea');
    const original = await description.inputValue();
    await description.fill(original + '，换成蓝色衣服');
    assert.ok(await apply.isDisabled());
    await description.fill(original);
    assert.ok(await apply.isEnabled());
    // Replay the capability and receipt of a local Codex preview. The render is real. A different
    // selected writer must refuse the attachment and preserve the draft and view direction.
    assert.equal(await modal.getByText('按四视图精修').count(), 0);
    await page.route('**/model-design', async route => {
      if (route.request().postDataJSON().action !== 'preview') return route.continue();
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), canSeeViews: true, requested: { model: 'fixture', effort: 'ultra' } }
      });
    });
    await modal.getByRole('button', { name: '重新生成' }).click();
    await modal.getByText(/请求 fixture.*ultra/).waitFor();
    await modal.getByRole('button', { name: '应用此模型', disabled: false }).waitFor();
    await page.unroute('**/model-design');
    await modal.getByRole('button', { name: '侧面' }).click();
    const beforeViews = await canvas.screenshot();
    const received = page.waitForResponse(
      r => r.url().endsWith('/model-design') && r.request().postDataJSON().action === 'refine'
    );
    await modal.getByRole('button', { name: '按四视图精修' }).click();
    const rejected = await received;
    assert.equal(rejected.status(), 400);
    const views = Buffer.from(rejected.request().postDataJSON().views, 'base64');
    assert.equal(views.length, 1000 * 720 * 4);
    for (const [x, y] of [
      [0, 0],
      [500, 0],
      [0, 360],
      [500, 360]
    ]) {
      const colors = new Set();
      for (let row = y; row < y + 360; row += 5)
        for (let col = x; col < x + 500; col += 5) colors.add(views.readUInt32LE((row * 1000 + col) * 4));
      assert.ok(colors.size > 10);
    }
    await modal.getByRole('button', { name: '保留此稿' }).click();
    assert.deepEqual(await canvas.screenshot(), beforeViews);
    const generateText = app.byok.generateMultimodalText;
    app.byok.generateMultimodalText = async () => ({
      provider: 'fixture',
      text: JSON.stringify({ edits: [{ name: 'rim', set: { color: '#00aa55' } }] })
    });
    const edit = modal.getByLabel('精修要求');
    await edit.fill('把金边改成绿色');
    assert.ok(await apply.isDisabled());
    await modal.getByRole('button', { name: '局部精修' }).click();
    await modal.getByRole('button', { name: '回到上一稿' }).waitFor();
    await modal.getByRole('button', { name: '应用此模型', disabled: false }).waitFor();
    assert.match(await description.inputValue(), /把金边改成绿色/);
    const refuseRestore = async route => {
      if (route.request().postDataJSON()?.action === 'restore')
        return route.fulfill({ status: 409, json: { error: 'expired' } });
      return route.continue();
    };
    await page.route('**/model-design', refuseRestore);
    await modal.getByRole('button', { name: '回到上一稿' }).click();
    await modal.getByRole('alert').waitFor();
    assert.match(await description.inputValue(), /把金边改成绿色/);
    await modal.getByRole('button', { name: '保留此稿' }).click();
    assert.ok(await apply.isEnabled());
    await page.unroute('**/model-design', refuseRestore);
    await modal.getByRole('button', { name: '回到上一稿' }).click();
    await modal.getByRole('button', { name: '应用此模型', disabled: false }).waitFor();
    assert.equal(await description.inputValue(), original);
    assert.deepEqual(before, fs.readFileSync(path.join(source, 'slots.json')));
    app.byok.generateMultimodalText = async () => ({ text: '{}', provider: 'fixture' });
    await modal.getByRole('button', { name: '重新生成' }).click();
    await modal.getByRole('alert').waitFor();
    assert.ok(await apply.isDisabled());
    app.byok.generateMultimodalText = generateText;
    assert.deepEqual(before, fs.readFileSync(path.join(source, 'slots.json')));
    await modal.getByRole('button', { name: '取消' }).click();
    assert.deepEqual(before, fs.readFileSync(path.join(source, 'slots.json')));
    await open.click();
    await generate.click();
    await apply.click();
    await modal.waitFor({ state: 'detached' });
    const model = JSON.parse(fs.readFileSync(path.join(source, 'slots.json'), 'utf8')).slots.find(
      slot => slot.id === 'lantern-bearer-3d'
    );
    assert.match(model.glbUrl, /\/assets\/design-.*\.glb$/);
    assert.equal(model.modelStats.lofts, 1);
    const undo = page.getByRole('button', { name: '撤销本次建模', exact: true });
    const reverted = page.waitForResponse(
      r =>
        r.url().endsWith('/slots/lantern-bearer-3d/model-design') &&
        r.request().method() === 'POST' &&
        r.request().postDataJSON().action === 'undo'
    );
    await undo.click();
    const reply = await reverted;
    assert.equal(reply.status(), 200);
    assert.equal((await reply.json()).stageUrl, null, 'the slot returns to its code model');
    await undo.waitFor({ state: 'hidden' });
    const prior = JSON.parse(before.toString('utf8')).slots.find(slot => slot.id === 'lantern-bearer-3d');
    const restored = JSON.parse(fs.readFileSync(path.join(source, 'slots.json'), 'utf8')).slots.find(
      slot => slot.id === 'lantern-bearer-3d'
    );
    assert.deepEqual(restored, prior);
    assert.deepEqual(errors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        if (old === undefined) delete process.env.EGRET_WING_HOME;
        else process.env.EGRET_WING_HOME = old;
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  }
});
