// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveRetroRig } from '../server/retro-project.mjs';
import { createWingServer } from '../server/index.mjs';
import { filterWorkbenchSlot, watchWorkbench } from './workbench-interaction.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';

test('large asset lists release distant media, keep focused controls and yield studio work only while editing', {
  skip
}, async t => {
  const { chromium } = await import('playwright-core');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-asset-window-'));
  const before = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(root, 'home');
  let app, browser;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        if (before === undefined) delete process.env.EGRET_WING_HOME;
        else process.env.EGRET_WING_HOME = before;
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  });
  const gamesRoot = path.join(root, 'games');
  const projectId = 'five-lanterns';
  const project = path.join(gamesRoot, projectId);
  fs.cpSync(fileURLToPath(new URL('../games/five-lanterns', import.meta.url)), project, { recursive: true });
  const local = { id: projectId, dir: project };
  await saveRetroRig(
    { requireProject: () => local, ensureWritableTarget: () => local },
    projectId,
    { create: true, slotId: 'actor' },
    () => false
  );
  fs.cpSync(
    fileURLToPath(new URL('./fixtures/games/snow-shrine-3d', import.meta.url)),
    path.join(gamesRoot, 'snow-shrine-3d'),
    { recursive: true }
  );
  app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  // The stage shares a thread with the workbench and waits there for the graphics process with each frame. Without a
  // graphics card a click has waited its full 30 seconds behind it. Nothing here looks at how sharp the picture is, so
  // draw half as many pixels to a side.
  const page = await browser.newPage({ deviceScaleFactor: 0.5 });
  const interaction = await watchWorkbench(t, page);
  const category = async key => {
    const testId = 'asset-cat-' + key;
    const button = page.getByTestId(testId);
    await interaction.click(button, { testId, label: 'filter ' + key, sameDocument: true });
    await button.and(page.locator('.active')).waitFor();
  };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const opened = await page.request.post(app.url + '/api/workspace/opened', { data: { projectId } });
  assert.equal(opened.status(), 200);
  await page.goto(app.url);
  const iframe = await page.getByTestId('main-stage-iframe').elementHandle();
  const stage = await iframe.contentFrame();
  await stage.waitForFunction(
    id => new URLSearchParams(location.search).get('project') === id && window.__wingController?.runtime.frameCount > 0,
    projectId,
    { timeout: 60000 }
  );
  const frame = () => stage.evaluate(() => window.__wingController.runtime.frameCount);
  const first = await frame();
  assert.ok(first > 0);
  // Start observing before the tab click. A slow compositor may otherwise
  // consume two reports before Playwright gets to inspect the first image.
  const observe = editing =>
    stage.evaluateHandle(expected => {
      const frames = [];
      function record(event) {
        const d = event.detail;
        const runtime = window.__wingController.runtime;
        if (d?.type !== 'telemetry' || !!runtime.browsingAssets !== expected || d.paused || d.replaying) return;
        frames.push(d.frame);
        if (frames.length === 2) stop();
      }
      function stop() {
        window.removeEventListener('wing-stage-event', record);
      }
      window.addEventListener('wing-stage-event', record);
      return frames;
    }, editing);
  async function sample(probe) {
    try {
      const ready = await stage.waitForFunction(
        frames => frames.length === 2 && { gap: frames[1] - frames[0] },
        probe,
        { timeout: 30000, polling: 100 }
      );
      const result = await ready.jsonValue();
      await ready.dispose();
      return result.gap;
    } finally {
      await probe.dispose();
    }
  }
  const editingProbe = await observe(true);
  const started = performance.now();
  await page.getByTestId('dock-tab-assets').click();
  const pane = page.getByTestId('codirector-desk').locator('.scroll-pane');
  const top = pane.locator('img[src$="/bg-furnace.jpg"]');
  const bottom = pane.locator('img[src$="/keeper-night.jpg"]');
  await top.waitFor();
  const controls = await pane.locator('.spark-item select').count();
  const images = await pane.locator('.spark-item img').count();
  t.diagnostic(
    JSON.stringify({
      browser: browser.version(),
      firstImageMs: Math.round(performance.now() - started),
      controls,
      images
    })
  );
  const motion = page.getByTestId('slot-motionforge-preview-actor');
  await motion.waitFor();
  assert.equal(await bottom.count(), 0, 'the last picture must not start loading at the top');
  assert.ok(controls > 0 && controls < 16, 'offscreen forms are detached');
  const provider = await top.locator('..').locator('select').elementHandle();
  await provider.focus();
  await pane.evaluate(node => {
    node.scrollTop = node.scrollHeight;
  });
  await bottom.waitFor();
  await top.waitFor({ state: 'detached' });
  await motion.waitFor({ state: 'detached' });
  assert.ok(
    await provider.evaluate(node => document.activeElement === node),
    'scrolling does not destroy the focused control'
  );
  await provider.evaluate(node => node.blur());
  await filterWorkbenchSlot(page, 'sfx-select', 30000);
  const generate = page.getByTestId('btn-gen-sfx-select');
  await generate.waitFor();
  const choose = generate.locator('..').locator('select');
  await choose.selectOption('procedural-wav');
  // Filter before clearing the query. Otherwise a new rig iframe starts up just to be discarded by the click.
  await category('audio');
  await page.getByTestId('asset-search-input').fill('');
  await page.getByTestId('btn-gen-sfx-return').waitFor();
  assert.equal(await choose.inputValue(), 'procedural-wav');
  // Sample while actually scrolling and filtering. Holding this test idle
  // with both the game and the rig preview drawing can starve software GL.
  const editing = await sample(editingProbe);
  await page.setViewportSize({ width: 390, height: 760 });
  const lines = await page.getByTestId('asset-cat-world').evaluate(button => {
    const range = document.createRange();
    range.selectNodeContents(button);
    return new Set([...range.getClientRects()].map(rect => rect.top)).size;
  });
  assert.equal(lines, 1, 'the category and its count fit together on a narrow screen');
  await page.getByTestId('asset-search-input').fill('keeper-night');
  await generate.waitFor({ state: 'detached' });
  assert.equal(await bottom.count(), 0);
  await category('all');
  await bottom.waitFor();
  await bottom.scrollIntoViewIfNeeded();
  assert.ok(await bottom.evaluate(node => node.getBoundingClientRect().right <= innerWidth));
  assert.ok((await frame()) > first, 'the game continues to run while browsing');
  const normalProbe = await observe(false);
  await page.getByTestId('dock-tab-chat').click();
  await bottom.waitFor({ state: 'detached' });
  const restored = await sample(normalProbe);
  assert.deepEqual([editing, restored], [36, 12], 'the stage restores normal reporting after leaving the asset tab');
  t.diagnostic(JSON.stringify({ editing, restored }));

  // Hold two requests without accessing a provider. Directly scroll to the
  // eighth card, hold the press across frames, then start its neighbour.
  await page.setViewportSize({ width: 1280, height: 720 });
  const gate = Promise.withResolvers();
  const requests = [];
  await page.route('**/slots/sfx-*/generate', async route => {
    requests.push(new URL(route.request().url()).pathname);
    await gate.promise;
    await route.abort();
  });
  await page.getByTestId('dock-tab-assets').click();
  await page.getByTestId('asset-search-input').fill('');
  await top.waitFor();
  const next = page.getByTestId('btn-gen-sfx-return');
  try {
    await generate.click({ delay: 180 });
    assert.equal(await generate.getAttribute('aria-busy'), 'true');
    await next.click();
    assert.equal(await next.isDisabled(), true);
    assert.equal(await generate.isDisabled(), true, 'a second generation does not clear the first busy state');
  } finally {
    gate.resolve();
  }
  await pane.locator('button[aria-busy="true"]').first().waitFor({ state: 'detached' });
  assert.deepEqual(requests, [
    '/api/projects/five-lanterns/slots/sfx-select/generate',
    '/api/projects/five-lanterns/slots/sfx-return/generate'
  ]);
  // Supply a local review receipt instead of commissioning a cloud model.
  await page.route('**/api/projects/snow-shrine-3d', async route => {
    // The server lets go of an idle socket after some seconds, and may do so just as this request takes it.
    const response = await route.fetch({ maxRetries: 2 });
    const json = await response.json();
    json.modelReview = {
      expectedSlots: [],
      ready: [],
      image: '/games-live/five-lanterns/assets/bg-furnace.jpg',
      at: Date.now()
    };
    await route.fulfill({ response, json });
  });
  await page.getByTestId('project-select').selectOption('snow-shrine-3d');
  const review = pane.locator('.model-review');
  await review.waitFor();
  assert.equal(await generate.count(), 0, 'no stale action from the previous game');
  assert.equal(await review.locator('img').count(), 0, 'a collapsed review does not load its screenshot');
  await review.locator('summary').click();
  await review.locator('img').waitFor();
  await review.locator('summary').click();
  await review.locator('img').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('a slow sound keeps the template slot busy until its own response, then opens the finished copy', {
  skip
}, async t => {
  const { chromium } = await import('playwright-core');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-slow-generation-'));
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(root, 'home');
  const gate = Promise.withResolvers();
  let browser, app;
  t.after(async () => {
    gate.resolve();
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        if (previous === undefined) delete process.env.EGRET_WING_HOME;
        else process.env.EGRET_WING_HOME = previous;
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  });
  const source = 'five-lanterns';
  const gamesRoot = path.join(root, 'games');
  fs.cpSync(path.resolve(import.meta.dirname, '../games', source), path.join(gamesRoot, source), { recursive: true });
  app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  const settings = app.byok.loadRawConfig();
  app.byok.loadRawConfig = () => ({ ...settings, preferredBrain: 'builtin-synth' });
  const generate = app.byok.generateSlotAsset.bind(app.byok);
  app.byok.generateSlotAsset = async (...args) => {
    // The server has already created and announced the writable copy here.
    await gate.promise;
    return generate(...args);
  };
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage();
  await page.route(
    url => url.origin === app.orchestrator.previewOrigin && url.pathname === '/stage.html',
    route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Editor fixture</title>' })
  );
  const opened = await page.request.post(app.url + '/api/workspace/opened', { data: { projectId: source } });
  assert.equal(opened.status(), 200);
  await page.goto(app.url);
  await page.getByTestId('dock-tab-assets').click();
  const search = page.getByTestId('asset-search-input');
  await search.fill('sfx-select');
  const button = page.getByTestId('btn-gen-sfx-select');
  const project = page.getByTestId('project-select');
  await button.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-select"]').options.length >= 2);
  assert.equal(await project.inputValue(), source);
  assert.equal(await button.getAttribute('aria-busy'), 'true');
  const answer = page.waitForResponse('**/slots/sfx-select/generate');
  gate.resolve();
  const data = await (await answer).json();
  assert.equal(data.autoForked, true);
  await page.waitForFunction(
    copy => document.querySelector('[data-testid="project-select"]').value === copy,
    data.projectId
  );
  await page.locator('.asset-window[data-asset-project="' + data.projectId + '"]').waitFor();
  await search.fill('sfx-select');
  await button.scrollIntoViewIfNeeded();
  await page.locator('audio[src="' + data.url + '"]').waitFor();
  assert.equal(await button.isEnabled(), true);

  // Two replies from the copy can reach the same tab in reverse order.
  // Hold only the first HTTP reply, after both its file and slot have been saved.
  const pending = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/slots/sfx-select/generate', async route => {
    // The server lets go of an idle socket after some seconds, and may do so just as this request takes it.
    // The server makes the sound of one operation once, and answers the same operation again with that sound.
    const response = await route.fetch({ maxRetries: 2 });
    pending.resolve(await response.json());
    await release.promise;
    await route.fulfill({ response });
  });
  let first, second;
  try {
    await button.click();
    first = await Promise.race([pending.promise, delay(30000, null, { ref: false })]);
    assert.ok(first?.url);
    await search.fill('sfx-return');
    const next = page.getByTestId('btn-gen-sfx-return');
    const reply = page.waitForResponse('**/slots/sfx-return/generate');
    await next.click();
    second = await (await reply).json();
    await page.locator('audio[src="' + second.url + '"]').waitFor();
    await search.fill('sfx-select');
    assert.equal(await button.getAttribute('aria-busy'), 'true');
  } finally {
    release.resolve();
  }
  await page.locator('audio[src="' + first.url + '"]').waitFor();
  await search.fill('sfx-return');
  await page.locator('audio[src="' + second.url + '"]').waitFor();
});
