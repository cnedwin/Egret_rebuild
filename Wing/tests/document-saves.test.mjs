// SPDX-License-Identifier: Apache-2.0
// Exercise the built workbench with a real stage, a private Wing home and an isolated game copy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startWorkbenchServer } from './workbench-server.mjs';
import { retainedFrame } from './workbench-interaction.mjs';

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

// The memory tab renders an empty disabled field while the selected project is still loading.
const bibleCard = page => page.locator('.section-card').filter({ hasText: 'bible.md' });
const bibleField = page => bibleCard(page).locator('textarea:enabled:not([readonly])');

async function openEditor(t, projectId = id, service = app) {
  // Keep the full desktop editor with the same preview budget as the asset and replay journeys.
  const page = await browser.newPage({ viewport: { width: 1280, height: 600 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(14000);
  const read = async (target = projectId) => {
    // Long fixture delays can straddle the server's keep-alive window. Isolate
    // the test client's reads from idle sockets without replaying any write.
    const response = await page.request.get(service.url + '/api/projects/' + target, {
      headers: { Connection: 'close' }
    });
    assert.equal(response.status(), 200);
    return response.json();
  };
  const initial = await read();
  const opened = await page.request.post(service.url + '/api/workspace/opened', {
    headers: { Connection: 'close' },
    data: { projectId }
  });
  assert.equal(opened.status(), 200);
  await page.goto(service.url);
  await page.getByTestId('mode-pro').click();
  await page.getByTestId('dock-tab-memory').click();
  const card = bibleCard(page);
  const input = bibleField(page);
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
    const response = await page.request.post(service.url + '/api/projects/' + projectId + '/rename', {
      headers: { Connection: 'close' },
      data: { title: name }
    });
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).project.title, name);
  };
  return { page, input, button, card, toast, title, waitTitle, read, rename, checkStage };
}

async function bounded(promise, label, milliseconds = 14000) {
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Timed out waiting for ' + label)), milliseconds);
    });
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// A forwarded request would leave an idle socket as well, and a read some seconds later would take it just as the
// server lets it go.
const forward = (route, options) =>
  route.fetch({ ...options, headers: { ...route.request().headers(), Connection: 'close' } });

// Do not synthesize a snapshot. Hold just the first complete response until the second action is visible.
async function delayResponse(page, url, trigger, whileHeld) {
  const ready = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route(
    url,
    async route => {
      const response = await forward(route);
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
  const stage = await (await peer.page.getByTestId('main-stage-iframe').elementHandle()).contentFrame();
  // The hub can cover the canvas before the asynchronous game boot installs its clock.
  await stage.waitForFunction(() => {
    const runtime = window.__wingController?.runtime;
    return runtime?.hubVisible && !!runtime.rawGame?.browser?.loop;
  });
  await retainedFrame(stage);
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
  const steps = await stage.evaluate(() => window.__wingController.runtime.frameCount);
  await peer.page.getByTestId('hub-back').click();
  await stage.waitForFunction(n => window.__wingController.runtime.frameCount > n, steps);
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

test('returning to the same project keeps its draft and rejects a reply from its previous session', {
  skip
}, async t => {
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
});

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
  // Keep both documents and sockets connected. Only one live game needs to animate during the conflict.
  await pauseGame(writer.page);
  const stale = await openEditor(t);
  const base = await stale.input.inputValue();
  const kept = '窗口一已保存';
  const draft = '窗口二保留此稿';
  await stale.input.fill(draft);
  await writer.input.fill(kept);
  await saveAndRead(writer, kept);
  await writer.checkStage();
  await stale.page.bringToFront();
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

// The server has already committed to disk. Drop just the reply, then observe the client's actual verification read.
async function loseReply(editor, endpoint, text, whileHeld, fork) {
  const { page, input, button, toast } = editor;
  const received = Promise.withResolvers();
  const saving = Promise.withResolvers();
  // Use the existing asset journey budget only between receipt of this template POST and the text writer.
  // The click, ordinary saves, response after the copy and verification keep their own short deadlines.
  const copyBudget = 90_000;
  const times = {};
  const stop = fork?.server.onTiming(event => {
    if (event.endpoint !== '/api/memory/bible') return;
    times[event.phase] = event.at;
    if (event.phase === 'request') received.resolve(event);
    if (event.phase === 'saving') saving.resolve(event);
  });
  const ready = Promise.withResolvers();
  // A successful HTTP reply can overtake either IPC notification. Only a failed fetch ends both waits.
  ready.promise.catch(() => {
    received.resolve(null);
    saving.resolve(null);
  });
  const resume = Promise.withResolvers();
  const requests = [];
  const observe = r => {
    if (r.url().split('?')[0] === endpoint) requests.push(r);
  };
  page.on('request', observe);
  // The route stays after the one reply it loses, and lets every later request pass. When its last route is used up,
  // Playwright stops intercepting, and a request that the page sends at that moment may never be reported to
  // observe(): here that is the verification read.
  let lost = false;
  await page.route(endpoint, async route => {
    if (lost) return await route.continue();
    lost = true;
    try {
      const response = await forward(route, fork ? { timeout: copyBudget + 2 * 14000 } : {});
      assert.equal(response.status(), 200);
      times.response = performance.timeOrigin + performance.now();
      const body = await response.json();
      times.decoded = performance.timeOrigin + performance.now();
      ready.resolve(body);
      await resume.promise;
    } catch (error) {
      ready.reject(error);
    } finally {
      await route.abort('connectionreset');
    }
  });
  try {
    await input.fill(text);
    const clicked = performance.timeOrigin + performance.now();
    // The template is copied in place. Wait for the POST below, never a preview iframe navigation.
    await button.click(fork ? { noWaitAfter: true } : {});
    if (fork) {
      const started = await bounded(received.promise, 'template POST');
      const writing = await bounded(saving.promise, 'template copy and backup', copyBudget);
      if (!started || !writing) return await ready.promise;
      assert.equal(writing.id, started.id);
      fork.t.diagnostic(
        'Template click to POST ' +
          Math.round(started.at - clicked) +
          ' ms, POST to writer ' +
          Math.round(writing.at - started.at) +
          ' ms.'
      );
      assert.ok(started.at - clicked < 14000, 'late template POST');
      assert.ok(writing.at - started.at < copyBudget, 'late template copy and backup');
    }
    const result = await bounded(ready.promise, 'committed response');
    await whileHeld(result);
    const verification = performance.now();
    resume.resolve();
    await toast.filter({ hasText: /保存失败|已保存|已自动为你克隆/ }).waitFor();
    assert.deepEqual(
      requests.map(r => r.method()),
      ['POST', 'GET']
    );
    if (fork) {
      const reply = await requests[1].response();
      const status = reply?.status() ?? requests[1].failure()?.errorText ?? 'no response';
      fork.t.diagnostic(
        'Copy verification ' + status + ' after ' + Math.round(performance.now() - verification) + ' ms.'
      );
      assert.match(await toast.innerText(), /已自动为你克隆/);
      assert.equal(status, 200);
      const copy = await reply.json();
      assert.equal(copy.projectKey, result.projectKey);
      for (const receipt of [result, copy]) {
        assert.equal(receipt.copy.id, result.projectId);
        assert.equal(receipt.copy.projectKey, result.projectKey);
        assert.equal(receipt.bible, text);
        assert.equal(receipt.operation, requests[0].headers()['x-wing-operation']);
        assert.equal(receipt.sourceKey, requests[0].postDataJSON().projectKey);
        for (const field of ['projects', 'workspace', 'bundle']) assert.ok(!Object.hasOwn(receipt, field));
      }
    }
    const operation = requests[0].headers()['x-wing-operation'];
    assert.ok(operation);
    assert.equal(requests[1].headers()['x-wing-operation'], operation);
    assert.equal(requests[1].headers()['x-wing-project-key'], requests[0].postDataJSON().projectKey);
    assert.equal(new URL(requests[1].url()).searchParams.get('projectId'), requests[0].postDataJSON().projectId);
    assert.ok(!decodeURIComponent(requests[1].url()).includes(text));
    return result;
  } finally {
    resume.resolve();
    stop?.();
    if (fork && times.saving) {
      const phases = ['committed', 'finish', 'response', 'decoded'];
      fork.t.diagnostic(
        'Milliseconds since entering saveBible: ' +
          phases
            .map(phase => phase + '=' + (times[phase] ? Math.round(times[phase] - times.saving) : 'pending'))
            .join(', ')
      );
    }
    page.off('request', observe);
  }
}

test('a lost receipt verifies the saved text without resubmission or clearing later typing', { skip }, async t => {
  const editor = await openEditor(t);
  const first = '已落盘的初稿',
    next = '继续创作的新稿';
  await loseReply(editor, save, first, async () => {
    assert.equal(disk(), first);
    await editor.input.fill(next);
  });
  assert.match(await editor.toast.innerText(), /已保存上一稿/);
  assert.match(await editor.card.innerText(), /未保存/);
  assert.equal(await editor.input.inputValue(), next);
  assert.equal((await saveAndRead(editor, next)).baseBible, first);
  await editor.checkStage();
});

test('a slow verification read preserves later typing and resolves without repeating the write', { skip }, async t => {
  const editor = await openEditor(t);
  const text = '落盘后再核实一次';
  const next = '核实期间也能编辑';
  await editor.page.route(
    save + '?*',
    async route => {
      await delay(4300);
      await route.continue();
    },
    { times: 1 }
  );
  await loseReply(editor, save, text, async () => {
    assert.equal(disk(), text);
    await editor.input.fill(next);
  });
  assert.match(await editor.toast.innerText(), /已保存上一稿/);
  assert.equal(await editor.input.inputValue(), next);
  assert.equal((await saveAndRead(editor, next)).baseBible, text);
  await editor.checkStage();
});

test('a later remote edit cannot confirm an ambiguous save', { skip }, async t => {
  const editor = await openEditor(t);
  const draft = '我提交的文字';
  await loseReply(editor, save, draft, async result => {
    const peer = await editor.page.request.post(save, {
      headers: { Connection: 'close' },
      data: { projectId: id, projectKey: result.projectKey, baseBible: draft, content: '别处的新稿' }
    });
    assert.equal(peer.status(), 200);
  });
  assert.match(await editor.toast.innerText(), /保存失败/);
  assert.match(await editor.card.innerText(), /未保存/);
  assert.equal(disk(), '别处的新稿');
  assert.equal(await editor.input.inputValue(), draft);
  await editor.checkStage();
});

test('a replaced copy cannot take the stage or discard the original draft', { skip }, async t => {
  const gamesRoot = path.join(root, 'replaced-templates');
  const home = path.join(root, 'replaced-home');
  const official = 'five-lanterns';
  const dir = path.join(gamesRoot, official);
  fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'games', id), dir, { recursive: true });
  const manifest = path.join(dir, 'wing.project.json');
  const meta = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  fs.writeFileSync(manifest, JSON.stringify({ ...meta, id: official }));
  const template = await startWorkbenchServer({ gamesRoot, home, protectTemplates: true });
  let editor;
  try {
    editor = await openEditor(t, official, template);
  } finally {
    t.after(() => template.close());
  }
  const text = '核对前保留这份原稿';
  await editor.input.fill(text);
  await editor.page.route(template.url + '/api/projects/*', async route => {
    const url = new URL(route.request().url());
    const copyId = url.pathname.split('/').pop();
    if (copyId === official) return route.continue();
    await route.fulfill({ status: 200, json: { project: { id: copyId, projectKey: 'replaced' }, bible: text } });
  });
  const [response] = await Promise.all([
    editor.page.waitForResponse(template.url + '/api/memory/bible'),
    editor.button.click()
  ]);
  const result = await response.json();
  assert.equal(result.bible, text);
  assert.equal(fs.readFileSync(path.join(home, 'projects', result.projectId, '.wing', 'bible.md'), 'utf8'), text);
  await editor.toast.filter({ hasText: '无法打开副本' }).waitFor();
  assert.equal(await editor.page.getByTestId('project-select').inputValue(), official);
  assert.equal(await editor.input.inputValue(), text);
  assert.match(await editor.card.innerText(), /未保存/);
  await editor.checkStage();
});

async function pauseGame(page) {
  const stage = await (await page.getByTestId('main-stage-iframe').elementHandle()).contentFrame();
  await stage.waitForFunction(() => window.__wingController?.runtime.frameCount > 0);
  await page.keyboard.press('Alt+p');
  await stage.waitForFunction(() => window.__wingController?.runtime.pausedByStudio);
  // The studio leaves the clock of the scene alone. Its tweens would go on, and every frame of them be drawn.
  await stage.evaluate(() => window.__wingController.runtime.rawGame.pause());
}

test('a lost first template receipt follows only the operation’s copy and keeps subsequent edits', {
  skip
}, async t => {
  const gamesRoot = path.join(root, 'templates'),
    home = path.join(root, 'template-home');
  const official = 'five-lanterns';
  fs.cpSync(path.join(import.meta.dirname, '../games', official), path.join(gamesRoot, official), {
    recursive: true
  });
  const template = await startWorkbenchServer({ gamesRoot, home, protectTemplates: true });
  // Close the page and its WebSocket before asking the dedicated server to exit.
  let editor;
  try {
    editor = await openEditor(t, official, template);
  } finally {
    t.after(() => template.close());
  }
  // Keep the full game and its backup. Let the real preview finish loading, then pause it so software
  // rendering and the initial asset requests don't compete with the copy or its verification read.
  await pauseGame(editor.page);
  const preview = await (await editor.page.getByTestId('main-stage-iframe').elementHandle()).contentFrame();
  await preview.evaluate(() => {
    window.writeEvents = [];
    window.addEventListener('message', e => {
      if (e.source === window.parent && e.data?.type === 'template-write') window.writeEvents.push(e.data.active);
    });
  });
  const refreshes = [];
  editor.page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/bootstrap' || path === '/api/workspace' || path.startsWith('/api/projects/'))
      refreshes.push(path);
  });
  const first = '首次保存模板',
    next = '在副本中继续';
  const opening = Promise.withResolvers();
  const resume = Promise.withResolvers();
  t.after(() => resume.resolve());
  const result = await loseReply(
    editor,
    template.url + '/api/memory/bible',
    first,
    async committed => {
      assert.ok(committed.autoForked);
      await editor.page.route(
        template.url + '/api/projects/' + committed.projectId,
        async route => {
          opening.resolve(route.request());
          await resume.promise;
          await route.continue();
        },
        { times: 1 }
      );
      await editor.input.fill('正在输入');
    },
    { server: template, t }
  );
  try {
    const request = await bounded(opening.promise, 'opening the saved copy');
    assert.equal(request.headers()['x-wing-project-key'], result.projectKey);
    assert.equal(await editor.page.getByTestId('project-select').inputValue(), official);
    await editor.checkStage();
    // A lost POST is followed by verification and a read of the exact copy. Both still belong to this save.
    assert.deepEqual(await preview.evaluate(() => window.writeEvents), [true]);
    assert.equal(await editor.input.inputValue(), '正在输入');
    await editor.input.fill(next);
  } finally {
    resume.resolve();
  }
  const released = performance.now();
  await editor.waitTitle(result.copy.title);
  t.diagnostic('Saved copy selected after release (ms) ' + Math.round(performance.now() - released));
  assert.equal(refreshes.filter(path => path === '/api/projects/' + result.projectId).length, 1);
  assert.equal(await editor.page.getByTestId('project-select').inputValue(), result.projectId);
  assert.equal(await editor.input.inputValue(), next);
  assert.match(await editor.card.innerText(), /未保存/);
  const copy = path.join(home, 'projects', result.projectId, '.wing', 'bible.md');
  assert.equal(fs.readFileSync(copy, 'utf8'), first);
  assert.equal(fs.existsSync(path.join(gamesRoot, official, '.wing', 'bible.md')), false);
  assert.equal(
    fs
      .readdirSync(path.join(home, 'projects'), { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.name.startsWith('.')).length,
    1
  );
  const [stored] = await Promise.all([
    editor.page.waitForResponse(template.url + '/api/memory/bible'),
    editor.button.click()
  ]);
  assert.equal(stored.status(), 200);
  assert.equal(stored.request().postDataJSON().baseBible, first);
  assert.equal(fs.readFileSync(copy, 'utf8'), next);
  assert.ok(!refreshes.includes('/api/bootstrap'), 'a copy announcement must not bootstrap the editor again');
  assert.ok(refreshes.includes('/api/workspace'), 'other windows need a catalog refresh');
});

test('a malformed success and an unavailable verification endpoint both leave the draft intact', { skip }, async t => {
  const editor = await openEditor(t);
  const draft = '不能确认时保留';
  await editor.input.fill(draft);
  await editor.page.route(save, route => route.fulfill({ status: 200, contentType: 'application/json', body: '{' }), {
    times: 1
  });
  await expectRejected(editor, 200, draft);
  const next = await openEditor(t);
  await next.page.route(
    save + '?*',
    route => route.fulfill({ status: 503, json: { error: 'temporarily unavailable' } }),
    { times: 1 }
  );
  await loseReply(next, save, draft, async () => assert.equal(disk(), draft));
  assert.match(await next.toast.innerText(), /保存失败/);
  assert.equal(await next.input.inputValue(), draft);
  assert.match(await next.card.innerText(), /未保存/);
});

async function resumeMemory(editor) {
  const { page } = editor;
  const accept = dialog => dialog.accept();
  page.on('dialog', accept);
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
  } finally {
    page.off('dialog', accept);
  }
  await page.getByTestId('mode-pro').click();
  await page.getByTestId('dock-tab-memory').click();
  await editor.input.waitFor();
}

test('a bible draft survives only a reload of its own tab and disappears on save', { skip }, async t => {
  const editor = await openEditor(t);
  const { page, input, card } = editor;
  const original = await input.inputValue();
  const draft = '仅当前页的设定草稿';
  await input.fill(draft);
  await page.waitForFunction(text => sessionStorage.getItem('wing-bible-recovery-v1')?.includes(text), draft);
  // A popup starts with a copy of the opener's session storage in Chromium.
  const [peer] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate(() => {
      window.open(location.href, '_blank');
    })
  ]);
  try {
    await peer.getByTestId('mode-pro').click();
    await peer.getByTestId('dock-tab-memory').click();
    const field = bibleField(peer);
    assert.equal(await field.inputValue(), original);
    assert.equal(await peer.evaluate(() => sessionStorage.getItem('wing-bible-recovery-v1')), null);
  } finally {
    await peer.close();
  }
  await resumeMemory(editor);
  assert.equal(await input.inputValue(), draft);
  assert.match(await card.innerText(), /未保存/);
  await saveAndRead(editor, draft);
  await page.waitForFunction(() => sessionStorage.getItem('wing-bible-recovery-v1') === null);
  await resumeMemory(editor);
  assert.equal(await input.inputValue(), draft);
  assert.doesNotMatch(await card.innerText(), /未保存/);
});

test('reload compares the original bible with disk and requires review before saving', { skip }, async t => {
  const editor = await openEditor(t);
  const { input, page, button, card } = editor;
  const base = await editor.read();
  const updated = '另一窗口的定稿';
  const remote = await page.request.post(save, {
    headers: { Connection: 'close' },
    data: { projectId: id, projectKey: base.project.projectKey, baseBible: base.bible, content: updated }
  });
  assert.equal(remote.status(), 200);
  const draft = '还原我的草稿';
  await input.fill(draft);
  await resumeMemory(editor);
  assert.equal(await input.inputValue(), draft);
  assert.match(await card.innerText(), /另一窗口的定稿/);
  assert.ok(await button.isDisabled());
  assert.equal(disk(), updated);
  await page.getByRole('button', { name: '已核对，保留草稿', exact: true }).click();
  assert.equal((await saveAndRead(editor, draft)).baseBible, updated);
});

test('blocked tab storage leaves the bible editable and savable', { skip }, async t => {
  const editor = await openEditor(t);
  const draft = '浏览器不允许存储';
  await editor.page.evaluate(
    () =>
      Object.defineProperty(window, 'sessionStorage', {
        configurable: true,
        get() {
          throw new DOMException('blocked', 'SecurityError');
        }
      }) && true
  );
  await editor.input.fill(draft);
  await editor.toast.filter({ hasText: '无法暂存设定集' }).waitFor();
  assert.equal(await editor.input.inputValue(), draft);
  await saveAndRead(editor, draft);
});

// On Windows a preview read or a scanner may briefly hold the directory. Only retry a rejected move.
async function moveDirectory(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.promises.rename(from, to);
    } catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt >= 5)
        throw error;
      await delay(50 * 2 ** attempt);
    }
  }
}

test('an external folder replacement with the same project id cannot inherit a bible recovery point', {
  skip
}, async t => {
  const editor = await openEditor(t);
  const original = await editor.read();
  await editor.input.fill('仅限原工程的未存文字');
  const current = path.join(root, 'games', id);
  const previous = path.join(root, 'before-replacement');
  const next = path.join(root, 'replacement');
  fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'games', id), next, { recursive: true });
  fs.mkdirSync(path.join(next, '.wing'), { recursive: true });
  fs.writeFileSync(path.join(next, '.wing', 'bible.md'), '同名工程的文件');
  // Release the preview's media handles. Keep the editor tab and its actual reload lifecycle intact.
  const releasePreview = async () => {
    const stage = await (await editor.page.getByTestId('main-stage-iframe').elementHandle()).contentFrame();
    await stage.goto('about:blank');
  };
  await releasePreview();
  await moveDirectory(current, previous);
  try {
    await moveDirectory(next, current);
    await resumeMemory(editor);
    assert.notEqual((await editor.read()).project.projectKey, original.project.projectKey);
    assert.equal(await editor.input.inputValue(), '同名工程的文件');
    assert.doesNotMatch(await editor.card.innerText(), /未保存/);
  } finally {
    if (fs.existsSync(current)) {
      await releasePreview();
      await moveDirectory(current, next);
    }
    await moveDirectory(previous, current);
  }
  await resumeMemory(editor);
  assert.equal(await editor.input.inputValue(), '仅限原工程的未存文字');
});
