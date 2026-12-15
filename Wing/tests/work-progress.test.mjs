// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { unzipSync } from 'fflate';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createWingServer } from '../server/index.mjs';

const executablePath = process.env.WING_TEST_BROWSER_EXE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE to run progress checks in Chromium';
const wing = path.resolve(import.meta.dirname, '..');

test('project copy progress clears automatically, native ZIP downloads survive a lost completion frame', {
  skip
}, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-work-progress-'));
  const home = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(root, 'home');
  const held = Promise.withResolvers();
  let browser, app;
  t.after(async () => {
    held.resolve();
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        if (home === undefined) delete process.env.EGRET_WING_HOME;
        else process.env.EGRET_WING_HOME = home;
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  });
  const gamesRoot = path.join(root, 'games');
  const id = 'five-lanterns';
  fs.cpSync(path.join(wing, 'games', id), path.join(gamesRoot, id), { recursive: true });
  app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
  // Only the hub, server, native download and socket are under test here.
  // Keep game rendering off this runner while measuring the three-second threshold.
  await page.route(
    url => url.origin === app.orchestrator.previewOrigin && url.pathname === '/stage.html',
    route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Editor fixture</title>' })
  );
  const progress = page.getByTestId('work-progress');
  const endpoint = app.url + '/api/projects/' + id + '/fork';
  await page.route(endpoint, async route => {
    await held.promise;
    await route.continue();
  });
  const frames = [];
  const completed = Promise.withResolvers();
  let missEnd = false,
    stream;
  await page.routeWebSocket('**/ws', socket => {
    const remote = socket.connectToServer();
    stream = socket;
    remote.onMessage(data => {
      const msg = JSON.parse(data);
      if (msg.event === 'download-work') {
        frames.push(msg);
        if (!msg.label && missEnd) return;
        if (!msg.label) completed.resolve(msg.id);
      }
      socket.send(data);
    });
  });
  await page.goto(app.url);
  const fork = page.getByTestId('btn-fork-' + id);
  await fork.waitFor();
  const start = performance.now();
  await Promise.all([page.waitForRequest(endpoint), fork.click()]);
  await progress.waitFor({ timeout: 15000 });
  assert.ok(performance.now() - start >= 3000);
  assert.match(await progress.textContent(), /复制|克隆/);
  assert.ok(await fork.evaluate(el => document.activeElement === el), 'Kept focus on the button');
  assert.equal(await progress.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  assert.equal(await progress.getByRole('progressbar').getAttribute('aria-valuenow'), null);
  const box = await progress.boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - 550) < 1 && Math.abs(box.y + box.height / 2 - 360) < 1);
  held.resolve();
  await progress.waitFor({ state: 'detached' });
  await page.getByTestId('project-hub').waitFor({ state: 'detached' });
  const copy = await page.getByTestId('project-select').inputValue();
  assert.notEqual(copy, id);
  await page.getByTestId('open-project-hub').click();
  const backup = page.getByTestId('user-proj-card-' + copy).getByRole('link', { name: '备份' });
  const href = await backup.getAttribute('href');
  const download = async () => {
    const [item] = await Promise.all([page.waitForEvent('download'), backup.click()]);
    const file = await item.path();
    const zip = unzipSync(fs.readFileSync(file), { filter: entry => entry.name === 'wing.project.json' });
    assert.equal(JSON.parse(Buffer.from(zip['wing.project.json']).toString()).id, copy);
    const token = new URL(item.url()).searchParams.get('wingWork');
    assert.match(token, /^[0-9a-f]{24}-\d+$/);
    await page.waitForFunction(
      original => Array.from(document.links).some(link => link.getAttribute('href') === original),
      href
    );
    return token;
  };
  const token = await download();
  assert.equal(await Promise.race([completed.promise, delay(15000, null, { ref: false })]), token);
  assert.deepEqual(
    frames.filter(m => m.id === token).map(m => m.label),
    ['正在压缩项目备份', '']
  );
  await progress.waitFor({ state: 'detached' });
  // The second download still completes even if the final WebSocket frame is lost.
  missEnd = true;
  assert.notEqual(await download(), token);
  await progress.waitFor({ timeout: 15000 });
  assert.match(await progress.innerText(), /压缩项目备份/);
  await stream.close();
  await progress.waitFor({ state: 'detached' });
  assert.equal(await backup.getAttribute('href'), href);
});

test('each task waits three seconds, tracks real values and clears on finish or cancellation', { skip }, async t => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.join(wing, 'src'),
      loader: 'jsx',
      contents: `
      import {createRoot} from 'react-dom/client';
      import {WorkProgress,beginWork,workFetch} from './WorkProgress';
      createRoot(document.body).render(<WorkProgress/>);
      Object.assign(window,{beginWork,workFetch});
    `
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    outfile: 'test.js'
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 280, height: 320 }, reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:20Z'));
  await page.addStyleTag({ content: outputFiles.find(f => f.path.endsWith('.css')).text });
  await page.addScriptTag({ content: outputFiles.find(f => f.path.endsWith('.js')).text });
  const progress = page.getByTestId('work-progress');
  await page.evaluate(() => {
    window.one = beginWork('打包');
    window.flash = beginWork('短任务');
    flash.finish();
  });
  await page.clock.fastForward(2999);
  assert.equal(await progress.count(), 0);
  await page.evaluate(() => (window.two = beginWork('备份')));
  await page.clock.fastForward(1);
  await progress.waitFor();
  assert.equal((await progress.textContent()).trim(), '打包');
  assert.ok((await progress.boundingBox()).width <= 280);
  assert.equal(await progress.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  await page.evaluate(() => one.update('预处理', 62));
  assert.equal(await progress.getByRole('progressbar').getAttribute('aria-valuenow'), '62');
  await page.clock.fastForward(2999);
  assert.match(await progress.textContent(), /2 项/);
  await page.evaluate(() => {
    one.finish();
    one.finish();
    one.update('过期', 95);
  });
  assert.equal((await progress.textContent()).trim(), '备份');
  await page.evaluate(() => two.finish());
  await progress.waitFor({ state: 'detached' });
  await page.evaluate(async () => {
    await workFetch('传输', 'data:text/plain,ok', { signal: AbortSignal.abort() }).then(
      () => {
        throw Error('Unexpected success');
      },
      error => {
        if (error.name !== 'AbortError') throw error;
      }
    );
  });
  await page.clock.fastForward(3000);
  assert.equal(await progress.count(), 0);
});
