// SPDX-License-Identifier: Apache-2.0
// Exercise the built workbench with a real stage, a private Wing home and an isolated game copy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startWorkbenchServer } from './workbench-server.mjs';

const executablePath = process.env.WING_TEST_BROWSER_EXE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';
const id = 'catch-the-moon';
const other = 'mist-ferry';
let root, app, browser, project, save, file;
const disk = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

after(async () => {
  if (!root) return;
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
before(async () => {
  if (skip) return;
  const { chromium } = await import('playwright-core');
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-document-saves-')));
  const gamesRoot = path.join(root, 'games');
  file = path.join(gamesRoot, id, '.wing', 'bible.md');
  for (const name of [id, other]) {
    fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'games', name), path.join(gamesRoot, name), {
      recursive: true
    });
  }
  app = await startWorkbenchServer({ gamesRoot, home: path.join(root, 'home'), protectTemplates: false });
  project = app.url + '/api/projects/' + id;
  save = app.url + '/api/memory/bible';
  browser = await chromium.launch({ executablePath, headless: true });
});

async function openEditor(t, projectId = id) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(14000);
  const read = async (target = projectId) => {
    const response = await page.request.get(app.url + '/api/projects/' + target);
    assert.equal(response.status(), 200);
    return response.json();
  };
  const initial = await read();
  const opened = await page.request.post(app.url + '/api/workspace/opened', { data: { projectId } });
  assert.equal(opened.status(), 200);
  await page.goto(app.url);
  await page.getByTestId('mode-pro').click();
  await page.getByTestId('dock-tab-memory').click();
  const card = page.locator('.section-card').filter({ hasText: 'bible.md' });
  const input = card.locator('textarea:not([readonly])');
  const button = card.getByRole('button', { name: '保存设定', exact: true });
  const toast = page.locator('.toast-banner');
  const title = page.locator('.stage-subbar strong').first();
  const waitTitle = text =>
    page.waitForFunction(value => document.querySelector('.stage-subbar strong')?.textContent === value, text);
  await waitTitle(initial.project.title);
  assert.equal(await input.inputValue(), initial.bible);
  // The title may change, but an ongoing game must keep its actual document, even at an identical URL.
  const stage = page.getByTestId('main-stage-iframe');
  const canvas = await stage.contentFrame().locator('canvas').first().elementHandle();
  const src = await stage.getAttribute('src');
  const checkStage = async () => {
    assert.equal(await stage.getAttribute('src'), src, 'Stage URL changed');
    assert.ok(await canvas.evaluate(el => el.isConnected), 'The running canvas was replaced');
  };
  const rename = async name => {
    const response = await page.request.post(app.url + '/api/projects/' + projectId + '/rename', {
      data: { title: name }
    });
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).project.title, name);
  };
  return { page, input, button, card, toast, title, waitTitle, read, rename, checkStage };
}

async function bounded(promise, label) {
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Timed out waiting for ' + label)), 14000);
    });
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Do not synthesize a snapshot. Hold just the first complete response until the second action is visible.
async function delayResponse(page, url, trigger, whileHeld) {
  const ready = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route(
    url,
    async route => {
      const response = await route.fetch();
      ready.resolve({ response, request: route.request() });
      await release.promise;
      await route.fulfill({ response });
    },
    { times: 1 }
  );
  try {
    await trigger();
    const { response, request } = await bounded(ready.promise, url);
    assert.equal(response.status(), 200);
    await whileHeld(await response.json());
    const delivered = page.waitForResponse(reply => reply.request() === request);
    release.resolve();
    assert.equal(await bounded((await delivered).finished(), 'response body'), null);
    await bounded(
      page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))),
      'two frames after delivery'
    );
  } finally {
    release.resolve();
  }
}

async function saveAndRead({ page, input, card, button, toast, read }, text) {
  const [response] = await Promise.all([page.waitForResponse(save), button.click()]);
  assert.equal(response.status(), 200);
  assert.equal(response.request().postDataJSON().content, text);
  await toast.filter({ hasText: '作品设定集已保存' }).waitFor();
  await card
    .getByText(/未保存/)
    .first()
    .waitFor({ state: 'hidden' });
  assert.equal(disk(), text);
  assert.equal((await read()).bible, text);
  assert.equal(await input.inputValue(), text);
  return response.request().postDataJSON();
}

test('a successful save persists the exact text and can be read back without reloading the game', { skip }, async t => {
  const editor = await openEditor(t);
  const text = '接住月亮\n\n三次击球，月亮变圆。\n';
  await editor.input.fill(text);
  await saveAndRead(editor, text);
  await editor.checkStage();
});

test('a rename updates the title without losing a draft, caret or running game', { skip }, async t => {
  const { input, rename, waitTitle, checkStage } = await openEditor(t);
  const before = disk();
  await input.fill('草稿中的月亮');
  await input.press('ArrowLeft');
  await rename('Moon festival');
  await waitTitle('Moon festival');
  assert.equal(await input.inputValue(), '草稿中的月亮');
  assert.equal(await input.evaluate(el => el.selectionStart), '草稿中的月'.length);
  assert.equal(disk(), before);
  await checkStage();
});

test('the project hub keeps typing after a rename and follows the other window', { skip }, async t => {
  const editor = await openEditor(t);
  const peer = await openEditor(t, other);
  const hub = async ({ page }) => {
    await page.getByTestId('open-project-hub').click();
    const card = page.getByTestId('user-proj-card-' + id);
    await card.waitFor();
    const input = card.getByRole('textbox', { name: '新的项目名' });
    const edit = async name => {
      await card.getByRole('button', { name: '重命名' }).click();
      await input.fill(name);
    };
    const submit = () => card.getByRole('button', { name: '保存', exact: true }).click();
    return { card, input, edit, submit };
  };
  const here = await hub(editor);
  const there = await hub(peer);
  await here.edit('月亮初稿');
  await delayResponse(editor.page, project + '/rename', here.submit, async saved => {
    assert.equal(saved.project.title, '月亮初稿');
    await editor.waitTitle('月亮初稿');
    await here.input.fill('月亮定稿');
  });
  assert.ok(await here.input.isVisible(), 'The first response dismissed the newer title');
  assert.equal(await here.input.inputValue(), '月亮定稿');
  await here.submit();
  await here.card.getByText('月亮定稿', { exact: true }).waitFor();
  await editor.waitTitle('月亮定稿');
  await there.card.getByText('月亮定稿', { exact: true }).waitFor();
  await there.edit('月下团圆');
  await there.submit();
  await editor.waitTitle('月下团圆');
  await here.card.getByText('月下团圆', { exact: true }).waitFor();
  assert.equal((await editor.read()).project.title, '月下团圆');
  await editor.checkStage();
  await peer.checkStage();
});

test('an older project GET arriving last cannot rewind a title, draft or game', { skip }, async t => {
  const { page, title, input, rename, waitTitle, read, checkStage } = await openEditor(t);
  await delayResponse(
    page,
    project,
    () => rename('Older'),
    async old => {
      assert.equal(old.project.title, 'Older');
      await rename('Newer');
      await waitTitle('Newer');
      const latest = await read();
      assert.equal(latest.project.title, 'Newer');
      assert.equal(old.project.revision, latest.project.revision);
      await input.fill('第二次改名后的草稿');
    }
  );
  assert.equal(await title.textContent(), 'Newer');
  assert.equal(await input.inputValue(), '第二次改名后的草稿');
  await checkStage();
});

test(
  'returning to the same project keeps its draft and rejects a reply from its previous session',
  { skip },
  async t => {
    const { page, title, input, rename, waitTitle, read } = await openEditor(t);
    const picker = page.getByTestId('project-select');
    const second = await read(other);
    await input.fill('第一份工程的草稿');
    await delayResponse(
      page,
      project,
      () => rename('Before switch'),
      async old => {
        assert.equal(old.project.title, 'Before switch');
        await picker.selectOption(other);
        await waitTitle(second.project.title);
        assert.equal(await input.inputValue(), second.bible);
        await input.fill('第二份工程的草稿');
        await rename('After switch');
        await picker.selectOption(id);
        await waitTitle('After switch');
      }
    );
    assert.equal(await title.textContent(), 'After switch');
    assert.equal(await input.inputValue(), '第一份工程的草稿');
    await picker.selectOption(other);
    await waitTitle(second.project.title);
    assert.equal(await input.inputValue(), '第二份工程的草稿');
  }
);

async function expectRejected({ page, card, toast, input, button, read, checkStage }, status, draft) {
  const before = disk();
  const stored = (await read()).bible;
  const [response] = await Promise.all([page.waitForResponse(save), button.click()]);
  assert.equal(response.status(), status);
  assert.equal(response.request().method(), 'POST');
  assert.equal(response.request().postDataJSON().content, draft);
  await toast.filter({ hasText: '保存失败' }).waitFor();
  const message = await toast.innerText();
  assert.match(message, /保存失败/);
  assert.doesNotMatch(message, /已保存/);
  assert.equal(await input.inputValue(), draft);
  assert.match(await card.innerText(), /未保存/);
  if (status !== 409) assert.ok(await button.isEnabled());
  assert.equal(disk(), before);
  assert.equal((await read()).bible, stored);
  await checkStage();
  return response;
}

test('a rejected save reports failure and leaves the draft available for retry', { skip }, async t => {
  const editor = await openEditor(t);
  const draft = '被拒绝的设定';
  await editor.input.fill(draft);
  await editor.page.route(save, route => route.fulfill({ status: 500, json: { error: 'Test write rejected' } }), {
    times: 1
  });
  await expectRejected(editor, 500, draft);
  await saveAndRead(editor, draft);
  await editor.checkStage();
});

test('an HTTP 200 for a different physical project cannot confirm the save', { skip }, async t => {
  const editor = await openEditor(t);
  const draft = '不属于另一份工程';
  const second = await editor.read(other);
  const projectKey = second.project.projectKey;
  assert.ok(projectKey && projectKey !== (await editor.read()).project.projectKey);
  await editor.input.fill(draft);
  await editor.page.route(
    save,
    route =>
      route.fulfill({
        status: 200,
        json: { projectId: id, projectKey, bible: draft }
      }),
    { times: 1 }
  );
  await expectRejected(editor, 200, draft);
});

test('two windows editing the same text produce one stored save and one recoverable conflict', { skip }, async t => {
  const writer = await openEditor(t);
  const stale = await openEditor(t);
  const base = await stale.input.inputValue();
  const kept = '窗口一已保存';
  const draft = '窗口二保留此稿';
  await stale.input.fill(draft);
  await writer.input.fill(kept);
  await saveAndRead(writer, kept);
  await writer.checkStage();
  const response = await expectRejected(stale, 409, draft);
  assert.equal(response.request().postDataJSON().baseBible, base);
  assert.equal((await response.json()).code, 'BIBLE_CONFLICT');
  assert.equal(disk(), kept);
  await stale.page.getByRole('button', { name: '已核对，保留草稿', exact: true }).click();
  assert.equal(disk(), kept, 'Review alone must not write to disk');
  assert.equal(await stale.input.inputValue(), draft);
  const reviewed = await saveAndRead(stale, draft);
  assert.equal(reviewed.baseBible, kept);
  await stale.checkStage();
});

test('typing during a save keeps the next edit dirty until its own successful write', { skip }, async t => {
  const editor = await openEditor(t);
  const { page, input, button, card } = editor;
  const first = '第一稿';
  const next = first + '，继续创作';
  await input.fill(first);
  await delayResponse(
    page,
    save,
    () => button.click(),
    async () => {
      assert.equal(disk(), first);
      await input.fill(next);
    }
  );
  assert.equal(await input.inputValue(), next);
  assert.match(await card.innerText(), /未保存/);
  assert.equal(disk(), first);
  await saveAndRead(editor, next);
  await editor.checkStage();
});

test('returning to the old text during a delayed save survives switching away and back', { skip }, async t => {
  const editor = await openEditor(t);
  const { page, input, button, card, read, waitTitle } = editor;
  const picker = page.getByTestId('project-select');
  const initial = await read();
  const second = await read(other);
  const original = initial.bible;
  const pending = original + '新增的段落';
  await input.fill(pending);
  await delayResponse(
    page,
    save,
    () => button.click(),
    async saved => {
      assert.equal(saved.bible, pending);
      assert.equal(disk(), pending);
      await input.fill(original);
      await picker.selectOption(other);
      await waitTitle(second.project.title);
      assert.equal(await input.inputValue(), second.bible);
      await picker.selectOption(id);
      await waitTitle(initial.project.title);
      assert.equal(await input.inputValue(), original);
    }
  );
  assert.equal(await input.inputValue(), original);
  assert.match(await card.innerText(), /未保存/);
  assert.equal(disk(), pending);
  const restored = await saveAndRead(editor, original);
  assert.equal(restored.baseBible, pending);
});
