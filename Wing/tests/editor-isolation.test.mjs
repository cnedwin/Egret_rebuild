// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startWorkbenchServer } from './workbench-server.mjs';
import { encodePng } from '../server/native-png.mjs';

const executablePath = process.env.WING_TEST_BROWSER_EXE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE to test the built editor';
const a = 'catch-the-moon',
  b = 'mist-ferry';
// The server lets go of an idle socket after some seconds, and refuses the request that takes it just then. A save must
// not be sent twice, so it has a socket of its own, and nothing before it in the same page leaves one behind.
const ownSocket = { Connection: 'close' };
const forward = route => route.fetch({ headers: { ...route.request().headers(), ...ownSocket } });

async function fixture(t, cards = false, prepare, template) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-intent-')));
  const gamesRoot = path.join(root, 'games');
  let browser, app;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  });
  for (const id of [a, b])
    fs.cpSync(path.join(import.meta.dirname, 'fixtures/games', id), path.join(gamesRoot, id), { recursive: true });
  const tuning = id => path.join(gamesRoot, id, 'tuning.json');
  const doc = JSON.parse(fs.readFileSync(tuning(a)));
  delete doc.presets[1].values.ballFallSpeed;
  fs.writeFileSync(tuning(a), JSON.stringify(doc));
  const current = template ?? a;
  if (template)
    fs.cpSync(path.join(import.meta.dirname, '../games', template), path.join(gamesRoot, template), {
      recursive: true
    });
  app = await startWorkbenchServer({ gamesRoot, home: path.join(root, 'home'), protectTemplates: !!template });
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1420, height: 880 } });
  page.setDefaultTimeout(14000);
  const project = app.url + '/api/projects/' + current;
  await page.request.post(app.url + '/api/workspace/opened', { headers: ownSocket, data: { projectId: current } });
  if (cards)
    await page.route(project, async route => {
      const response = await forward(route);
      const json = await response.json();
      json.coDirectorCards = [
        {
          kind: 'milestone',
          id: 'step',
          badge: '下一步',
          title: '搭建「修复场景」',
          reason: '游戏测试',
          actionPrompt: '继续搭建第 1 步：修复场景',
          milestone: 0
        },
        { kind: 'idea', id: 'idea', badge: '建议', title: '起风', reason: '游戏测试', actionPrompt: '加一阵风' }
      ];
      await route.fulfill({ response, json });
    });
  if (prepare) await prepare({ page, project, dir: path.dirname(tuning(a)) });
  await page.goto(app.url);
  await page.getByTestId('mode-pro').click();
  const switchTo = async id => {
    await page.getByTestId('project-select').selectOption(id);
    const { title } = JSON.parse(fs.readFileSync(path.join(gamesRoot, id, 'wing.project.json')));
    await page.waitForFunction(text => document.querySelector('.stage-subbar strong')?.textContent === text, title);
  };
  await switchTo(current);
  return { page, project, switchTo, tuning };
}

test('a game that is caught in a loop leaves the workbench to its creator', { skip }, async t => {
  const { page } = await fixture(t);
  const stage = await (await page.getByTestId('main-stage-iframe').elementHandle()).contentFrame();
  await stage.locator('canvas').first().waitFor({ state: 'attached' });
  // Its page stands still until this is answered, however long the workbench takes on a slow computer.
  const free = Promise.withResolvers();
  await page.route('**/caught', async route => {
    await free.promise;
    await route.fulfill({ body: '' });
  });
  const caught = page.waitForRequest('**/caught');
  const loop = stage.evaluate(() => {
    const ask = new XMLHttpRequest();
    ask.open('GET', '/caught', false);
    ask.send();
  });
  await caught;
  await page.getByTestId('dock-tab-assets').click();
  await page.locator('[data-testid=dock-tab-assets][aria-selected=true]').waitFor();
  free.resolve();
  await loop;
});

test('opening another directory with the same id changes the stage and rejects the previous export and upload', {
  skip
}, async t => {
  const twins = [];
  const { page, project } = await fixture(t, false, ({ dir }) => {
    for (const name of ['East', 'West']) {
      const folder = path.join(dir, '..', '..', name, 'twins');
      twins.push(folder);
      fs.mkdirSync(folder, { recursive: true });
      const write = (file, value) => fs.writeFileSync(path.join(folder, file), JSON.stringify(value));
      write('wing.project.json', { id: 'twins', title: name, mode: '2d', revision: 1 });
      write('slots.json', { slots: [{ id: 'hero', kind: 'sprite2d', label: name }] });
      write('tuning.json', { parameters: [] });
      fs.writeFileSync(
        path.join(folder, 'game.mjs'),
        `import { wingPlay } from '/runtime/wing-sdk.mjs';\nawait wingPlay({width:640,height:360,setup(){globalThis.twin='${name}'}});\n`
      );
    }
  });
  const by = name => page.getByTestId(name);
  const open = async (folder, name) => {
    await by('open-project-hub').click();
    await by('hub-folders').locator('summary').click();
    await by('open-external-input').fill(folder);
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/open-external')),
      by('btn-open-external-folder').click()
    ]);
    assert.equal(response.status(), 200);
    const key = (await response.json()).project.projectKey;
    await page.waitForFunction(title => document.querySelector('.stage-subbar strong')?.textContent === title, name);
    await by('main-stage-iframe').contentFrame().locator('canvas').first().waitFor({ state: 'attached' });
    const frame = await (await by('main-stage-iframe').elementHandle()).contentFrame();
    await frame.waitForFunction(title => window.twin === title, name);
    return key;
  };
  const left = await by('main-stage-iframe').elementHandle();
  const east = await open(twins[0], 'East');
  // The next game has a frame of its own: one that came back to the previews' process at once would be lost to the test.
  assert.equal(await left.evaluate(frame => frame.isConnected), false);
  const west = await open(twins[1], 'West');
  assert.notEqual(west, east);
  await by('open-publish-modal').click();
  const url = new URL(await by('btn-export-source').getAttribute('href'), project);
  assert.equal(url.searchParams.get('projectKey'), west);
  url.searchParams.set('projectKey', east);
  assert.equal((await page.request.get(url.href)).status(), 409);
  const upload = new URL('/api/projects/twins/slots/hero/upload', project);
  const before = fs.readFileSync(path.join(twins[1], 'slots.json'));
  const stale = await page.request.post(upload.href, {
    headers: { 'x-wing-project-key': east },
    data: { clear: true }
  });
  assert.equal(stale.status(), 409);
  assert.deepEqual(fs.readFileSync(path.join(twins[1], 'slots.json')), before);
  await page.getByLabel('关闭发布与测试').click();
  await by('dock-tab-assets').click();
  const png = name => ({
    name,
    mimeType: 'image/png',
    buffer: Buffer.from(encodePng({ width: 1, height: 1, data: new Uint8Array([255, 0, 0, 255]) }))
  });
  const [accepted] = await Promise.all([
    page.waitForResponse(r => r.url() === upload.href),
    page.getByText('本地上传', { exact: true }).locator('input').setInputFiles(png('new.png'))
  ]);
  assert.equal(accepted.status(), 200);
  assert.equal(accepted.request().headers()['x-wing-project-key'], west);
  const slots = index => JSON.parse(fs.readFileSync(path.join(twins[index], 'slots.json'))).slots;
  assert.ok(slots(1)[0].url);
  assert.equal(slots(0)[0].url, undefined);
  await page.getByRole('checkbox', { name: /编号连续的图片/ }).uncheck();
  const [imported] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/assets/import')),
    by('asset-file-input').setInputFiles([png('walk01.png'), png('walk02.png')])
  ]);
  assert.equal(imported.status(), 200);
  assert.equal(imported.request().headers()['x-wing-project-key'], west);
  assert.equal((await imported.json()).importedCount, 2);
  assert.equal(slots(1).length, 3);
  assert.equal(slots(0).length, 1);
  assert.equal(await open(twins[0], 'East'), east);
});

test('hub copy and delete keep the card directory when another window opens a project with the same id', {
  skip
}, async t => {
  const folders = {};
  const { page, project } = await fixture(t, false, ({ dir }) => {
    for (const title of ['East', 'West']) {
      const folder = (folders[title] = path.join(dir, '..', '..', title, 'twins'));
      fs.cpSync(dir, folder, { recursive: true });
      const file = path.join(folder, 'wing.project.json');
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file)), id: 'twins', title }));
    }
  });
  const card = page.getByTestId('user-proj-card-twins');
  const open = async title => {
    const response = await page.request.post(new URL('/api/projects/open-external', project).href, {
      headers: ownSocket,
      data: { folderPath: folders[title] }
    });
    assert.equal(response.status(), 200);
    await card.getByText(title, { exact: true }).waitFor();
    return (await response.json()).project.projectKey;
  };
  const endpoint = action => new URL('/api/projects/twins/' + action, project).href;
  await page.getByTestId('open-project-hub').click();
  const east = await open('East');
  await page.getByTestId('btn-delete-proj-twins').click();
  await page
    .getByTestId('confirm-dialog')
    .getByText(/删除《East》/)
    .waitFor();
  const west = await open('West');
  assert.notEqual(west, east);
  const [deletion] = await Promise.all([
    page.waitForResponse(endpoint('delete')),
    page.getByTestId('confirm-ok').click()
  ]);
  assert.equal(deletion.request().headers()['x-wing-project-key'], east);
  assert.equal(deletion.status(), 409);
  assert.equal((await deletion.json()).code, 'PROJECT_CHANGED');

  // The click was on West, but the server will resolve the same id to East by the time it gets the request.
  await page.route(endpoint('fork'), async route => {
    await open('East');
    await route.continue();
  });
  const [copy] = await Promise.all([
    page.waitForResponse(endpoint('fork')),
    card.getByRole('button', { name: '复制', exact: true }).click()
  ]);
  assert.equal(copy.request().headers()['x-wing-project-key'], west);
  assert.equal(copy.status(), 409);
  assert.equal((await copy.json()).code, 'PROJECT_CHANGED');
  const catalog = await (await page.request.get(new URL('/api/workspace', project).href)).json();
  assert.equal(catalog.userProjects.find(p => p.id === 'twins').projectKey, east);
  assert.ok(!catalog.userProjects.some(p => p.forkedFrom === 'twins'));
  assert.deepEqual((await (await page.request.get(new URL('/api/trash', project).href)).json()).items, []);
});

test('visiting the main model page does not reset explicit specialist choices', { skip }, async t => {
  const { page } = await fixture(t);
  const by = name => page.getByTestId(name);
  await by('open-more-menu').click();
  await by('open-byok-modal').click();
  await by('mode-specialist-matrix').click();
  const choices = { image: 'procedural-hd', '3d': 'agent', audio: 'procedural-wav' };
  for (const [key, value] of Object.entries(choices)) await by('route-preferred-' + key).selectOption(value);
  await by('mode-single-primary').click();
  await by('mode-specialist-matrix').click();
  for (const [key, value] of Object.entries(choices))
    assert.equal(await by('route-preferred-' + key).inputValue(), value);
});

test('a preset keeps other pending slider edits and cannot write through a project switch', { skip }, async t => {
  const { page, project, switchTo, tuning } = await fixture(t);
  const other = fs.readFileSync(tuning(b));
  await page.getByTestId('dock-tab-tuning').click();
  const sliders = page.locator('.slider-row input[type=range]');
  const writes = [];
  page.on('request', r => {
    if (r.url().endsWith('/tuning') && r.method() === 'POST') writes.push(r.url());
  });
  const saved = page.waitForResponse(
    r => r.url() === project + '/tuning' && r.request().postDataJSON().values.telegraphLeadSec === 0.95
  );
  await sliders.nth(1).press('ArrowRight');
  await sliders.first().press('ArrowRight');
  await page.getByRole('button', { name: '惬意童话档' }).click();
  await switchTo(b);
  assert.equal((await saved).status(), 200);
  // Observe the previous trailing timer even if the preset completed immediately.
  await page.waitForTimeout(400);
  assert.ok(
    writes.every(url => url === project + '/tuning'),
    writes.join(' ')
  );
  assert.deepEqual(fs.readFileSync(tuning(b)), other);
  const params = JSON.parse(fs.readFileSync(tuning(a))).parameters;
  assert.equal(params[0].value, 0.95);
  assert.equal(params[1].value, 250);
});

test('a step carries what is on the desk, a suggestion nothing, and only a finished step clears the draft', {
  skip
}, async t => {
  const { page, project, switchTo } = await fixture(t, true);
  const bundle = await (await page.request.get(project, { headers: ownSocket })).json();
  const chat = page.getByTestId('chat-input');
  const add = name =>
    page
      .locator('.composer-input-row input[type=file]')
      .setInputFiles({ name, mimeType: 'image/png', buffer: Buffer.from('private fixture') });
  await chat.fill('窗口一的原文');
  await add('private.png');
  await page.locator('.att-chip').waitFor();
  const route = project + '/iterate';
  await page.route(route, r => r.fulfill({ status: 409, json: { code: 'BUILD_STOPPED' } }));
  const asked = async button => {
    const [response] = await Promise.all([page.waitForResponse(route), button.click()]);
    const { prompt, milestone, words, attachments } = response.request().postDataJSON();
    return { prompt, milestone, words, attachments: attachments.map(file => file.name) };
  };
  await page.getByTestId('codirector-drawer').locator('summary').click();
  assert.deepEqual(await asked(page.getByRole('button', { name: '一键试做此建议' })), {
    prompt: '加一阵风',
    milestone: undefined,
    words: undefined,
    attachments: []
  });
  const step = page.getByTestId('build-next-milestone');
  assert.equal(await step.innerText(), '带上这句话，做第 1 步');
  const taken = {
    prompt: '继续搭建第 1 步：修复场景',
    milestone: 0,
    words: '窗口一的原文',
    attachments: ['private.png']
  };
  assert.deepEqual(await asked(step), taken);
  await page.getByTestId('chat-send').click();
  await page.locator('.toast-banner').filter({ hasText: '已停止' }).waitFor();
  await switchTo(b);
  assert.equal(await chat.inputValue(), '');
  assert.equal(await page.locator('.att-chip').count(), 0);
  await chat.fill('窗口二');
  await switchTo(a);
  assert.equal(await chat.inputValue(), '窗口一的原文');
  assert.match(await page.locator('.att-chip').innerText(), /private\.png/);

  await page.unroute(route);
  await page.route(route, r => r.fulfill({ json: { projectId: a, project: bundle.project, bundle } }));
  assert.deepEqual(await asked(step), taken);
  await page.waitForFunction(() => document.querySelector('[data-testid=chat-input]')?.value === '');
  assert.equal(await page.locator('.att-chip').count(), 0);
  await switchTo(b);
  assert.equal(await chat.inputValue(), '窗口二');
});

test('what a step was made with is cleared though the creator went to another game meanwhile', { skip }, async t => {
  const { page, project, switchTo } = await fixture(t, true);
  const bundle = await (await page.request.get(project, { headers: ownSocket })).json();
  const chat = page.getByTestId('chat-input');
  const step = page.getByTestId('build-next-milestone');
  const route = project + '/iterate';
  const left = Promise.withResolvers();
  await page.route(route, async r => {
    await left.promise;
    await r.fulfill({ json: { projectId: a, project: bundle.project, bundle } });
  });
  try {
    await chat.fill('窗口一的原文');
    await Promise.all([page.waitForRequest(route), step.click()]);
    await switchTo(b);
    await chat.and(page.locator(':disabled')).waitFor();
    left.resolve();
    // The desk of the other game waits for the build too, and is free once it is answered.
    await chat.and(page.locator(':enabled')).waitFor();
    assert.equal(await chat.inputValue(), '');
    await switchTo(a);
    await page.waitForFunction(() => document.querySelector('[data-testid=chat-input]')?.value === '');
    assert.equal(await step.innerText(), '搭建这一步');
  } finally {
    left.resolve();
  }
});

async function saved(page, url, button, status = 200) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === url && r.request().method() === 'POST'),
    page.getByTestId(button).click()
  ]);
  assert.equal(response.status(), status);
  if (status === 200 && button.startsWith('retro-'))
    await page.waitForFunction(
      button =>
        document.querySelector('[data-testid="' + button + '"]')?.disabled &&
        !document.querySelector('[data-testid=retro-tab-layout]')?.disabled,
      button
    );
  return response;
}

test('rig save preserves undo across editor tabs and rejects an external parent change', { skip }, async t => {
  let rigPath;
  const { page, project } = await fixture(t, false, async ({ page, project, dir }) => {
    const setup = await page.request.post(project + '/retro-rig', { data: { create: true } });
    assert.ok(setup.ok());
    const { slotId } = await setup.json();
    const { slots } = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json')));
    rigPath = path.join(dir, 'assets', path.basename(slots.find(s => s.id === slotId).url));
  });
  const id = x => page.getByTestId(x);
  await id('mode-retro').click();
  await id('retro-tab-rig').click();
  await id('retro-bone-head').click();
  const angle = id('retro-rig-rotate');
  const ready = () =>
    page.waitForFunction(() => {
      const field = document.querySelector('[data-testid=retro-rig-rotate]');
      return field && !field.disabled && Number.isFinite(field.valueAsNumber);
    });
  await ready();
  const initial = await angle.inputValue();
  await angle.fill('21');
  await angle.press('Tab');
  fs.writeFileSync(path.join(path.dirname(rigPath), 'unrelated.txt'), 'external operation');
  await saved(page, project + '/retro-rig', 'retro-rig-save');
  await id('retro-tab-layout').click();
  await id('retro-tab-rig').click();
  await ready();
  assert.equal(Number(await angle.inputValue()), 21);
  const undo = page.locator('button[title^="撤销"]');
  assert.ok(await undo.isEnabled());
  await undo.click();
  assert.equal(await angle.inputValue(), initial);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  assert.ok(await id('retro-rig-save').isDisabled());
  const handle = id('retro-rotation-handle');
  await handle.hover();
  const point = await handle.boundingBox();
  await page.mouse.down();
  await page.context().setOffline(true);
  await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2 + 20, { steps: 4 });
  const original = fs.readFileSync(rigPath);
  const rig = JSON.parse(original);
  const head = rig.bones.find(b => b.name === 'head');
  const parent = rig.bones.find(b => b.name === head.parent);
  parent.x = (parent.x ?? 0) + 3;
  const external = JSON.stringify(rig);
  fs.writeFileSync(rigPath, external);
  await page.mouse.up();
  await page.context().setOffline(false);
  const draft = await angle.inputValue();
  assert.notEqual(Number(draft), 21);
  const response = await saved(page, project + '/retro-rig', 'retro-rig-save', 409);
  assert.equal((await response.json()).code, 'RIG_CONFLICT');
  assert.equal(fs.readFileSync(rigPath, 'utf8'), external);
  assert.equal(await angle.inputValue(), draft);
  await page.waitForFunction(() => !document.querySelector('[data-testid=retro-rig-save]').disabled);
  const other = JSON.parse(original);
  other.bones = other.bones.map(b => (b.name === 'head' ? { ...b, x: (b.x ?? 0) + 15 } : b));
  const replaced = JSON.stringify(other);
  fs.writeFileSync(rigPath, replaced);
  const second = await saved(page, project + '/retro-rig', 'retro-rig-save', 409);
  assert.equal((await second.json()).code, 'RIG_CONFLICT');
  assert.equal(fs.readFileSync(rigPath, 'utf8'), replaced);
  assert.equal(await angle.inputValue(), draft);
});

test('layout and TypeScript checkpoints follow their documents across editor switches', { skip }, async t => {
  const { page, project } = await fixture(t, false, async ({ page, project }) => {
    const setup = await page.request.post(project + '/upgrade-modular', { data: {} });
    assert.ok(setup.ok());
  });
  const id = x => page.getByTestId(x);
  await id('mode-retro').click();
  await id('retro-add-popup-panel').click();
  await id('retro-text').fill('立夏');
  await saved(page, project + '/layout', 'retro-save');
  await id('retro-tab-source').click();
  const code = id('retro-source-editor');
  const original = await code.inputValue();
  await code.fill('// 临时调整\n' + original);
  await saved(page, project + '/files', 'retro-source-save');
  const next = await code.inputValue();
  assert.match(next, /临时调整/);
  await id('retro-tab-layout').click();
  await page.locator('.rw-overlay').waitFor();
  assert.ok(await id('retro-undo').isEnabled());
  assert.equal(await id('retro-text').inputValue(), '立夏');
  await id('retro-undo').click();
  assert.ok(await id('retro-save').isEnabled());
  await id('retro-redo').click();
  assert.ok(await id('retro-save').isDisabled());
  await id('retro-tab-source').click();
  await id('retro-source-savepoint').click();
  assert.equal(await code.inputValue(), original);
  assert.ok(await id('retro-source-save').isEnabled());
  await id('retro-source-savepoint').click();
  assert.equal(await code.inputValue(), next);
  assert.ok(await id('retro-source-save').isDisabled());
});

test('reverting a saved value is a reviewable table draft, never an implicit disk update', { skip }, async t => {
  let file;
  const { page, project } = await fixture(t, false, ({ dir }) => {
    file = path.join(dir, 'tables.json');
    fs.writeFileSync(file, JSON.stringify({ cards: { rows: [{ id: 'card', value: 2 }] } }));
  });
  const id = x => page.getByTestId(x);
  await id('dock-tab-tuning').click();
  await id('subtab-tables').click();
  const cell = id('cell-cards-0-value');
  await cell.fill('9');
  await saved(page, project + '/tables', 'table-save');
  await id('table-save').waitFor({ state: 'hidden' });
  const savedBytes = fs.readFileSync(file);
  assert.equal(JSON.parse(savedBytes).cards.rows[0].value, 9);
  await id('subtab-sliders').click();
  await id('subtab-tables').click();
  await id('table-undo-save').click();
  assert.equal(await cell.inputValue(), '2');
  assert.match(await id('table-diff').innerText(), /9\s*→\s*2/);
  assert.deepEqual(fs.readFileSync(file), savedBytes);
  await id('table-discard').click();
  assert.equal(await cell.inputValue(), '9');
});

test('a slow manual send cannot clear a newer attachment with the same name', { skip }, async t => {
  const { page, project } = await fixture(t);
  const chat = page.getByTestId('chat-input');
  const add = data =>
    page
      .locator('.composer-input-row input[type=file]')
      .setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: Buffer.from(data) });
  const chips = page.locator('.att-chip');
  const route = project + '/iterate';
  const bundle = await (await page.request.get(project, { headers: ownSocket })).json();
  let resume;
  const hold = new Promise(resolve => {
    resume = resolve;
  });
  await page.route(route, async r => {
    await hold;
    await r.fulfill({ json: { projectId: a, project: bundle.project, bundle } });
  });
  try {
    await chat.fill('第一次');
    await add('one');
    await chips.first().waitFor();
    const [request] = await Promise.all([page.waitForRequest(route), page.getByTestId('chat-send').click()]);
    const [first] = request.postDataJSON().attachments;
    assert.equal(first.dataUrl, 'data:image/png;base64,' + Buffer.from('one').toString('base64'));
    await add('two');
    await chips.nth(1).waitFor();
    resume();
    await page.waitForFunction(() => document.querySelector('[data-testid=chat-input]')?.value === '');
    assert.equal(await chips.count(), 1);
    await page.unroute(route);
    await page.route(route, r => r.fulfill({ status: 409, json: { code: 'BUILD_STOPPED' } }));
    await chat.fill('第二次');
    const [retry] = await Promise.all([page.waitForRequest(route), page.getByTestId('chat-send').click()]);
    assert.deepEqual(
      retry.postDataJSON().attachments.map(x => x.dataUrl),
      ['data:image/png;base64,' + Buffer.from('two').toString('base64')]
    );
  } finally {
    resume();
  }
});

test('remote tuning and tables reach the active editor while a table draft keeps its own base', { skip }, async t => {
  const cells = value => ({ cards: { rows: [{ id: 'card', value }] } });
  const { page, project } = await fixture(t, false, ({ dir }) =>
    fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify(cells(3)))
  );
  const id = x => page.getByTestId(x);
  const bundle = await (await page.request.get(project, { headers: ownSocket })).json();
  const write = async (name, data) => {
    const response = await page.request.post(project + '/' + name, {
      headers: { ...ownSocket, 'x-wing-project-key': bundle.project.projectKey },
      data
    });
    assert.ok(response.ok());
  };
  await id('dock-tab-tuning').click();
  await id('subtab-tables').click();
  const cell = id('cell-cards-0-value');
  await cell.fill('12');
  await write('tables', { baseTables: cells(3), tables: cells(8) });
  const key = 'telegraphLeadSec';
  const current = bundle.tuning.parameters.find(p => p.key === key).value;
  await write('tuning', { baseValues: { [key]: current }, values: { [key]: 0.95 } });
  assert.equal(await cell.inputValue(), '12');
  const reply = await saved(page, project + '/tables', 'table-save', 409);
  assert.deepEqual(reply.request().postDataJSON().baseTables, cells(3));
  await id('subtab-sliders').click();
  await page.waitForFunction(() => document.querySelector('.slider-row input[type=range]')?.value === '0.95');
  await id('subtab-tables').click();
  assert.equal(await cell.inputValue(), '12');
  await id('table-discard').click();
  assert.equal(await cell.inputValue(), '8');
});

test('the professional editor never clears a draft on reselection, cancel or a late save', { skip }, async t => {
  const { page, project } = await fixture(t);
  const id = name => page.getByTestId(name);
  await id('open-more-menu').click();
  await id('open-code-modal').click();
  const field = id('module-editor-textarea');
  const original = await field.inputValue();
  const draft = original + '\n// My work';
  await field.fill(draft);
  await id('tree-file-game.mjs').click();
  assert.equal(await field.inputValue(), draft);
  const close = id('modular-code-modal').locator('.modal-header button');
  await close.click();
  await id('confirm-cancel').click();
  assert.equal(await field.inputValue(), draft);
  const sent = Promise.withResolvers(),
    release = Promise.withResolvers();
  await page.route(project + '/files', async route => {
    const response = await forward(route);
    sent.resolve();
    await release.promise;
    await route.fulfill({ response });
  });
  try {
    await id('btn-save-module').click();
    await sent.promise;
    assert.ok(await close.isDisabled());
    await field.fill(draft + ' continued');
  } finally {
    release.resolve();
  }
  await page.waitForFunction(() => !document.querySelector('[data-testid=btn-save-module]').disabled);
  await close.click();
  await id('confirm-cancel').click();
  assert.equal(await field.inputValue(), draft + ' continued');
  await close.click();
  await id('confirm-ok').click();
  await id('open-more-menu').click();
  await id('open-code-modal').click();
  assert.equal((await field.inputValue()).trim(), draft.trim());
});

async function professionalEditor(t, template) {
  const { page, project, tuning } = await fixture(t, false, undefined, template);
  const id = name => page.getByTestId(name);
  await id('open-more-menu').click();
  await id('open-code-modal').click();
  const modal = id('modular-code-modal');
  const field = id('module-editor-textarea');
  await field.waitFor();
  // The files of the game come later and push the settings below them down. A click would miss while they move.
  await modal.locator('[data-testid=code-tree] nav[aria-busy=false]').waitFor();
  const close = modal.locator('.modal-header button');
  const read = file => fs.readFileSync(path.join(path.dirname(tuning(template ?? a)), file), 'utf8');
  return { page, project, id, modal, field, close, read };
}

async function whileSaving(page, url, button, check) {
  const ready = Promise.withResolvers(),
    release = Promise.withResolvers();
  await page.route(
    url,
    async route => {
      try {
        const response = await forward(route);
        ready.resolve({ request: route.request(), response });
        await release.promise;
        await route.fulfill({ response });
      } catch (error) {
        ready.reject(error);
      }
    },
    { times: 1 }
  );

  try {
    await button.click();
    const { request, response } = await ready.promise;
    assert.equal(response.status(), 200);
    return await check(request, response);
  } finally {
    release.resolve();
  }
}
test('a professional upgrade freezes the captured source until the new main module is ready', {
  skip,
  timeout: 40000
}, async t => {
  const { page, project, id, field, close, read } = await professionalEditor(t);
  const base = read('game.mjs');
  const { project: owner } = await (await page.request.get(project, { headers: ownSocket })).json();
  const url = project + '/upgrade-modular';
  await whileSaving(page, url, id('btn-upgrade-modular'), async request => {
    assert.equal(await field.evaluate(el => el.readOnly), true);
    assert.ok(await close.isDisabled());
    assert.ok(await id('btn-save-module').isDisabled());
    assert.ok(await id('tree-file-wing.project.json').isDisabled());
    assert.equal(await field.inputValue(), base.replace(/\r\n?/g, '\n'));
    assert.equal(request.headers()['x-wing-project-key'], owner.projectKey);
    assert.equal(request.headers()['content-type'], 'application/json');
    assert.deepEqual(request.postDataJSON(), { filePath: 'game.mjs', baseContent: base });
  });
  await page.locator('[data-testid="tree-file-src/main.ts"].active').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-testid=module-editor-textarea]')?.readOnly);
  assert.equal(await field.inputValue(), read('src/main.ts').replace(/\r\n?/g, '\n'));
  assert.ok(await field.isEditable());
  assert.ok(await close.isEnabled());
  assert.ok(await id('tree-file-wing.project.json').isEnabled());
});

test('a professional project JSON save displays the committed revision and closes without a discard prompt', {
  skip
}, async t => {
  const { page, project, id, modal, field, close, read } = await professionalEditor(t);
  const file = 'wing.project.json';
  await id('tree-file-' + file).click();
  const original = JSON.parse(await field.inputValue());
  const submitted = JSON.stringify({ ...original, subtitle: '工程设置已调整' });
  await field.fill(submitted);
  const [response] = await Promise.all([page.waitForResponse(project + '/files'), id('btn-save-module').click()]);
  assert.equal(response.status(), 200);
  const committed = (await response.json()).bundle.sourceFiles.find(f => f.path === file).content;
  assert.ok(JSON.parse(committed).revision > original.revision);
  assert.equal(JSON.parse(committed).subtitle, '工程设置已调整');
  assert.equal(committed, read(file));
  await page.waitForFunction(
    () => !document.querySelector('[data-testid=modular-code-modal] .modal-header button').disabled
  );
  assert.equal(await field.inputValue(), committed.replace(/\r\n?/g, '\n'));
  await close.click();
  assert.equal(await id('confirm-ok').count(), 0);
  assert.equal(await modal.count(), 0);
});

test('the professional discard confirmation blocks the save shortcut until cancelled', { skip }, async t => {
  const { page, project, id, field, close, read } = await professionalEditor(t);
  const initial = read('game.mjs');
  const draft = (await field.inputValue()) + '\n// Pending confirmation';
  await field.fill(draft);
  await close.click();
  await id('confirm-cancel').waitFor();
  const files = project + '/files';
  const writes = [];
  page.on('request', r => {
    if (r.url() === files && r.method() === 'POST') writes.push(r);
  });
  await page.keyboard.press('ControlOrMeta+s');
  // Let requests initiated by the key reach the server before checking the on-disk file.
  await page.evaluate(url => fetch(url).then(response => response.json()), project);
  assert.equal(writes.length, 0);
  assert.equal(read('game.mjs'), initial);
  await id('confirm-cancel').click();
  assert.equal(await field.inputValue(), draft);
  const [response] = await Promise.all([page.waitForResponse(files), page.keyboard.press('ControlOrMeta+s')]);
  assert.equal(response.status(), 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].postDataJSON().content, draft);
  assert.equal(read('game.mjs'), draft);
});

test('a professional template manifest save locks its identity until the personal copy is selected', {
  skip,
  timeout: 40000
}, async t => {
  const template = 'five-lanterns';
  const { page, project, id, field, close, read } = await professionalEditor(t, template);
  const file = 'wing.project.json';
  const original = read(file);
  await id('tree-file-' + file).click();
  const draft = JSON.stringify({ ...JSON.parse(original), subtitle: '新副本' });
  await field.fill(draft);
  const copy = await whileSaving(page, project + '/files', id('btn-save-module'), async (request, response) => {
    assert.equal(await field.evaluate(el => el.readOnly), true);
    assert.equal(request.postDataJSON().baseContent, original);
    const result = await response.json();
    assert.ok(result.autoForked);
    assert.notEqual(result.projectId, template);
    return result;
  });
  await page.waitForFunction(
    key => document.querySelector('[data-testid=project-select]')?.value === key,
    copy.projectId
  );
  const saved = copy.bundle.sourceFiles.find(f => f.path === file).content;
  assert.equal(JSON.parse(saved).id, copy.projectId);
  assert.equal(JSON.parse(saved).subtitle, '新副本');
  assert.equal(read(file), original);
  assert.equal(await field.inputValue(), saved.replace(/\r\n?/g, '\n'));
  assert.ok(await field.isEditable());
  await close.click();
  assert.equal(await id('confirm-ok').count(), 0);
});
