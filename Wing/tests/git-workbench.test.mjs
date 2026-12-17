// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isolateGit } from './git-environment.mjs';
import { startWorkbenchServer } from './workbench-server.mjs';
import { watchWorkbench } from './workbench-interaction.mjs';

// Keep the short click-to-request deadline. Windows can take longer to start
// Git, hash a complete template and build the new copy on a cold filesystem.
const diskDeadline = process.platform === 'win32' ? 90_000 : 30_000;
const executablePath = process.env.WING_TEST_BROWSER_EXE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';

// Neither the fixture nor its child server should inherit the caller's repository or global hooks.
isolateGit();

process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Game Studio';
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'studio@example.invalid';

async function openGame(t, { template = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-git-ui-')));
  const project = template ? 'five-lanterns' : 'catch-the-moon';
  const gamesRoot = path.join(root, 'games'),
    dir = path.join(gamesRoot, project),
    home = path.join(root, 'home');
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
  fs.cpSync(path.join(import.meta.dirname, template ? '../games' : 'fixtures/games', project), dir, {
    recursive: true
  });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true }).trim();
  if (!template) git('init', '-q');
  app = await startWorkbenchServer({ gamesRoot, home, protectTemplates: template });
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 768 } });
  page.setDefaultTimeout(14000);
  const errors = [],
    requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => {
    if (r.url().includes('/git/')) requests.push(r);
  });
  const id = name => page.getByTestId(name);
  const interaction = await watchWorkbench(t, page, app);
  const post = async (action, button) => {
    const endpoint = '/api/projects/' + project + '/git/' + action;
    const [request, gesture] = await Promise.allSettled([
      page.waitForRequest(r => r.method() === 'POST' && r.url() === app.url + endpoint),
      interaction.click(button, {
        label: 'Git ' + action,
        endpoint,
        timeout: diskDeadline,
        testId: action === 'save' ? 'save-version' : undefined
      })
    ]);
    if (gesture.status === 'rejected') throw gesture.reason;
    if (request.status === 'rejected') throw request.reason;
    const { response } = gesture.value;
    assert.equal(response.request(), request.value);
    return response;
  };
  const save = async () => {
    const response = await post('save', id('save-version'));
    const result = await response.json();
    assert.equal(response.status(), 200, result.error);
    await page.locator('[data-testid="save-version"]:enabled').waitFor();
    return result;
  };
  await page.goto(app.url);
  if (template) {
    // A fresh workspace with only bundled templates opens the hub asynchronously.
    // Select the game there before driving the editor underneath it.
    const hub = id('project-hub');
    await hub.waitFor();
    await id('project-select').selectOption(project);
    await hub.waitFor({ state: 'hidden' });
  } else {
    await id('mode-pro').click();
    await id('dock-tab-memory').click();
  }
  const input = page
    .locator('.section-card')
    .filter({ hasText: 'bible.md' })
    .locator('textarea:enabled:not([readonly])');
  return { page, id, input, save, post, git, requests, errors, dir, home, project, app };
}

test('one click saves the draft, isolated history plays and restores without overwriting the current game', {
  skip
}, async t => {
  const { page, id, input, save, post, git, requests, errors, dir, home, project, app } = await openGame(t);
  // A desktop window must still expose the existing shortcuts alongside version controls.
  for (const control of ['open-mobile-qr', 'open-quick-spark', 'save-version', 'git-history'])
    assert.ok(await id(control).isVisible(), control);
  await input.fill('第一版，保留月光');
  assert.equal(requests.length, 0);
  const first = await save();
  assert.equal(first.created, true);
  assert.equal(git('show', 'HEAD:.wing/bible.md'), '第一版，保留月光');
  assert.equal(first.version.hash, git('rev-parse', 'HEAD'));
  assert.equal((await save()).created, false);
  await input.fill('第二版，继续打磨');
  assert.equal(git('rev-list', '--count', 'HEAD'), '1');
  await save();
  assert.equal(git('rev-list', '--count', 'HEAD'), '2');
  const current = git('rev-parse', 'HEAD');
  await input.fill('尚未保存的第三稿');
  await id('git-history').click();
  const rows = id('git-version-row');
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(), 2);
  const play = await post('play', rows.nth(1).getByRole('button', { name: '试玩', exact: true }));
  const preview = await play.json();
  assert.equal(play.status(), 200, preview.error);
  await id('git-preview').contentFrame().locator('canvas').first().waitFor();
  assert.notEqual(new URL(preview.url).origin, app.url);
  const [close] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/git/close')),
    id('exit-git-play').click()
  ]);
  assert.equal(close.status(), 200);
  await id('close-git-history').click();
  assert.equal(await input.inputValue(), '尚未保存的第三稿');
  await id('git-history').click();
  const response = await post('restore', rows.nth(1).getByRole('button', { name: '恢复为副本', exact: true }));
  const restored = await response.json();
  assert.equal(response.status(), 200, restored.error);
  assert.notEqual(restored.projectId, project);
  assert.equal(
    fs.readFileSync(path.join(home, 'projects', restored.projectId, '.wing/bible.md'), 'utf8'),
    '第一版，保留月光'
  );
  assert.equal(git('rev-parse', 'HEAD'), current);
  assert.equal(fs.readFileSync(path.join(dir, '.wing/bible.md'), 'utf8'), '第二版，继续打磨');
  assert.equal(requests.filter(r => r.url().endsWith('/git/save')).length, 3);
  await id('close-git-history').waitFor({ state: 'hidden' });
  assert.equal(await input.inputValue(), '尚未保存的第三稿');
  await input.fill('第二版，继续打磨');
  await id('dock-tab-tuning').click();
  const range = id('codirector-desk').locator('input[type="range"]').first();
  await range.focus();
  const old = Number(await range.inputValue());
  await range.press('ArrowRight');
  const value = Number(await range.inputValue());
  assert.notEqual(value, old);
  const changed = await save();
  assert.equal(changed.created, true);
  assert.ok(changed.version.summary.includes(old + ' → ' + value), changed.version.summary);
  const tuning = JSON.parse(git('show', 'HEAD:tuning.json'));
  assert.equal(tuning.parameters[0].value, value);
  await id('mode-retro').click();
  await id('retro-add-popup-panel').click();
  await id('retro-text').fill('上元灯会');
  assert.equal((await save()).created, true);
  assert.match(git('show', 'HEAD:layout.json'), /上元灯会/);
  assert.equal(git('rev-list', '--count', 'HEAD'), '4');
  assert.deepEqual(errors, []);
});

// The tuning request can settle between a toolbar render and its click.
// Enter the previous render's writer synchronously in the save callback,
// before React is allowed to publish the next toolbar. No timing sleeps.
test('Git save joins only its own completed tuning write before React commits the next render', {
  skip,
  timeout: 60_000
}, async t => {
  const { build } = await import('esbuild');
  const { chromium } = await import('playwright-core');
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.resolve(import.meta.dirname, '../src/workbench'),
      loader: 'jsx',
      contents: `
        import {createRoot} from 'react-dom/client';
        import {flushSync} from 'react-dom';
        import {useTuningDraft} from './useTuningDraft';
        import {prepareGame} from './git-editor';
        const session = {current: {sectionVersion: () => 0}};
        function Editor() {
          window.draft = useTuningDraft('key', session, () => window.saved?.());
          return null;
        }
        window.harness = {session, flushSync, prepareGame};
        flushSync(() => createRoot(document.body).render(<Editor/>));
      `
    },
    bundle: true,
    write: false,
    jsx: 'automatic'
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const writes = [];
  await page.route('**/*', route => {
    const request = route.request();
    if (request.isNavigationRequest())
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    if (request.method() !== 'POST' || !request.url().endsWith('/api/projects/game/tuning')) return route.abort();
    const { speed } = request.postDataJSON().values;
    writes.push(speed);
    const fork = speed === 4;
    return route.fulfill({
      json: {
        projectId: fork ? 'copy' : 'game',
        projectKey: fork ? 'copy-key' : 'key',
        autoForked: fork,
        // A 200 response containing the wrong value is not a receipt.
        tuning: { parameters: [{ key: 'speed', value: speed === 3 ? 99 : speed }] }
      }
    });
  });
  await page.goto('https://wing.invalid/');
  await page.addScriptTag({ content: outputFiles[0].text });
  const outcome = await page.evaluate(async () => {
    const { session, flushSync, prepareGame } = window.harness;
    const owner = { id: 'game', projectKey: 'key' };
    function edit(speed, target = owner) {
      flushSync(() => window.draft.edit(target, { parameters: [{ key: 'speed', value: 0 }] }, { speed }, true));
      const write = window.draft.saveForVersion;
      if (!write) throw Error('Expected a pending writer');
      return () =>
        prepareGame(
          target,
          [write],
          () => true,
          () => true
        ).then(
          game => game.id,
          () => null
        );
    }
    function settle(speed, target) {
      let previous;
      const done = new Promise(resolve => {
        window.saved = () => {
          window.saved = undefined;
          resolve(previous());
        };
        previous = edit(speed, target);
      });
      return { previous, done };
    }
    const { previous, done } = settle(1, owner);
    const completed = await done;
    const first = session.current;
    session.current = { ...first };
    const switched = await previous();
    session.current = first;
    const next = edit(2);
    const [replaced, current] = await Promise.all([previous(), next()]);
    const afterReplacement = await previous();
    const reject = edit(3);
    const failed = await reject();
    flushSync(() => window.draft.discard());
    const discarded = await reject();
    const fork = await settle(4, { ...owner, isTemplate: true }).done;
    return { completed, switched, replaced, current, afterReplacement, failed, discarded, fork };
  });
  assert.deepEqual(writes, [1, 2, 3, 4]);
  assert.deepEqual(outcome, {
    completed: 'game',
    switched: null,
    replaced: null,
    current: 'game',
    afterReplacement: null,
    failed: null,
    discarded: null,
    fork: 'copy'
  });
});

test('typing a newer Bible draft during a tuning write cancels the pending version without discarding text', {
  skip
}, async t => {
  const { page, id, input, save, git, requests, errors } = await openGame(t);
  await input.fill('原始设定');
  const original = await save();
  await input.fill('设定稿 A');
  await id('dock-tab-tuning').click();
  const range = id('codirector-desk').locator('input[type="range"]').first();
  // Hold the earlier writer so the user can type between the two real document saves.
  const gate = Promise.withResolvers();
  const tuning = request => request.method() === 'POST' && request.url().endsWith('/tuning');
  await page.route(
    '**/api/projects/*/tuning',
    async route => {
      await gate.promise;
      await route.continue();
    },
    { times: 1 }
  );
  try {
    await range.focus();
    await Promise.all([page.waitForRequest(tuning), range.press('ArrowRight').then(() => id('save-version').click())]);
    await page.locator('[data-testid="save-version"]:disabled').waitFor();
    await id('dock-tab-memory').click();
    await input.fill('设定稿 B');
    assert.equal(await input.inputValue(), '设定稿 B');
  } finally {
    gate.resolve();
  }
  await page.locator('[data-testid="save-version"]:enabled').waitFor();
  assert.equal(await input.inputValue(), '设定稿 B');
  assert.equal(requests.filter(r => r.url().endsWith('/git/save')).length, 1);
  assert.equal(git('rev-parse', 'HEAD'), original.version.hash);
  assert.equal(git('show', 'HEAD:.wing/bible.md'), '原始设定');
  assert.equal((await save()).created, true);
  assert.equal(git('show', 'HEAD:.wing/bible.md'), '设定稿 B');
  assert.deepEqual(errors, []);
});

test('the live workbench saves a template as a new Git project while the preview is running', { skip }, async t => {
  const { page, id, project, dir, home, errors, save } = await openGame(t, { template: true });
  await id('mode-pro').click();
  const stage = id('main-stage-iframe').contentFrame();
  const start = performance.now();
  try {
    await stage.locator('canvas').first().waitFor();
  } catch (error) {
    const state = await stage
      .locator('body')
      .evaluate(
        body => {
          const win = body.ownerDocument.defaultView;
          return {
            boot: win.__stageBootError,
            scene: win.__wingController?.runtime.latestState?.scene,
            frames: win.__wingController?.runtime.frameCount,
            canvasCount: body.querySelectorAll('canvas').length
          };
        },
        undefined,
        { timeout: 1000 }
      )
      .catch(() => null);
    t.diagnostic(JSON.stringify({ template: project, state, errors }));
    throw error;
  }
  t.diagnostic(`Template canvas ready in ${Math.round(performance.now() - start)} ms`);
  const frame = await (await stage.locator('body').elementHandle()).ownerFrame();
  await frame.waitForFunction(() => window.__wingController?.runtime.frameCount > 1);
  const events = [];
  await page.exposeBinding('__writePreview', ({ frame: sender }, data) => {
    if (sender === frame) events.push(data);
  });
  await frame.evaluate(() => {
    window.addEventListener(
      'message',
      e => {
        if (e.source !== window.parent || e.data?.type !== 'template-write') return;
        const loop = window.__wingController.runtime.rawGame.browser.loop;
        void window.__writePreview({ active: e.data.active, frames: loop.snapshot().frames, state: loop.state });
      },
      true
    );
  });
  const result = await save();
  t.diagnostic('Live template preview ' + JSON.stringify(events));
  assert.ok(result.autoForked && result.created && result.projectId !== project);
  assert.ok(fs.existsSync(path.join(home, 'projects', result.projectId, '.git')));
  assert.equal(fs.existsSync(path.join(dir, '.git')), false);
  assert.equal(events[0]?.active, true);
  assert.equal(events[0].state, 'running');
  assert.deepEqual(errors, []);
});

test('publishing a template version keeps a newer Retro layout draft open', { skip }, async t => {
  const { page, id, project, dir, home, errors, app } = await openGame(t, { template: true });
  await id('mode-retro').click();
  await id('retro-add-popup-panel').waitFor();
  assert.equal(await id('project-select').inputValue(), project);
  const gate = Promise.withResolvers();
  await page.route(
    '**/api/projects/*/git/save',
    async route => {
      await gate.promise;
      await route.continue();
    },
    { times: 1 }
  );
  const endpoint = '/api/projects/' + project + '/git/save';
  const save = request => request.url() === app.url + endpoint;
  const phases = [];
  const stop = app.onTiming(event => {
    if (event.endpoint === endpoint) phases.push(event);
  });
  t.after(stop);
  let published;
  try {
    await Promise.all([page.waitForRequest(save), id('save-version').click()]);
    await id('retro-add-popup-panel').click();
    await id('retro-text').fill('未保存的新品活动');
    assert.ok(await id('retro-save').isEnabled());
    published = page.waitForResponse(save, { timeout: diskDeadline });
  } finally {
    gate.resolve();
  }
  const released = performance.now();
  let response, result, responseMs, lag;
  try {
    response = await published;
    result = await response.json();
    responseMs = Math.round(performance.now() - released);
    lag = await app.serviceLag();
  } finally {
    const serverMs = phases.length === 2 ? Math.round(phases[1].at - phases[0].at) : undefined;
    t.diagnostic('Template Git after release (ms) ' + JSON.stringify({ responseMs, serverMs, lag, phases }));
  }
  assert.deepEqual(
    phases.map(p => p.phase),
    ['request', 'finish']
  );
  assert.equal(phases[0].id, phases[1].id);
  assert.equal(response.status(), 200, result.error);
  assert.ok(result.autoForked && result.created && result.projectId !== project);
  assert.ok(fs.existsSync(path.join(home, 'projects', result.projectId, '.git')));
  assert.equal(fs.existsSync(path.join(dir, '.git')), false);
  await page.locator('[data-testid="save-version"]:enabled').waitFor();
  assert.equal(await id('project-select').inputValue(), project);
  assert.equal(await id('retro-text').inputValue(), '未保存的新品活动');
  assert.ok(await id('retro-save').isEnabled());
  assert.deepEqual(errors, []);
});
