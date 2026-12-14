// SPDX-License-Identifier: Apache-2.0
// Follow an actual workbench click through the stage, local moment storage, reload and a new round.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { MemoryEngine } from '../server/memory-engine.mjs';

test('after rollback, the next revision follows both the project and its saved history', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-revision-'));
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = root;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const id = 'revision-test';
  fs.mkdirSync(path.join(root, id));
  const memory = new MemoryEngine(root);
  assert.equal(memory.nextRevision(id, 3), 4);
  memory.saveRevisionSnapshot(id, { revision: 8, code: 'export const score=8;' });
  memory.saveRevisionSnapshot(id, { revision: 4, code: 'export const score=4;' });
  assert.equal(memory.nextRevision(id, 4), 9);
  assert.equal(memory.nextRevision(id, 11), 12);
  assert.throws(() => memory.nextRevision(id, Number.MAX_SAFE_INTEGER), /修订号/);
});

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the workbench in Chromium';

async function workbench(t, project, source) {
  const { chromium } = await import('playwright-core');
  const previous = process.env.EGRET_WING_HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-replay-'));
  const gamesRoot = path.join(home, 'games');

  let app, browser;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        if (previous === undefined) delete process.env.EGRET_WING_HOME;
        else process.env.EGRET_WING_HOME = previous;
        fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }
  });
  process.env.EGRET_WING_HOME = home;
  fs.cpSync(path.join(import.meta.dirname, source, project), path.join(gamesRoot, project), { recursive: true });
  app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { app, page, gamesRoot, errors };
}

test('a saved moment survives reload, refuses a different scene and replays without advancing the paused round', {
  skip
}, async t => {
  const project = 'echoes-beneath-ice';
  const { app, page, errors } = await workbench(t, project, '../games');
  const get = id => page.getByTestId(id);
  const status = get('replay-status');
  async function replayResult(button) {
    const started = performance.now();
    await button.click();
    // Keep the usual deadline for the first response. A five-second clip can take over 30 seconds on
    // software rendering. Only a running replay needs more time. Report refusals or mismatches immediately.
    const report = status.locator('span');
    await report.waitFor();
    const acknowledged = performance.now();
    const result = report.filter({ hasNotText: '正在复看' });
    try {
      await result.waitFor({ timeout: 90_000 });
      return await result.innerText();
    } finally {
      t.diagnostic(
        `Replay acknowledged after ${Math.round(acknowledged - started)} ms. Result wait ${Math.round(performance.now() - acknowledged)} ms.`
      );
    }
  }
  async function stage(label) {
    const frame = await (await get('main-stage-iframe').elementHandle()).contentFrame();
    await frame.waitForURL(url => url.searchParams.get('project') === project);
    // Echoes reports its scene in update. Its setup already has a game, and neither step
    // guarantees that the animated shore and its title UI have reached their renderers.
    const started = performance.now();
    const budget = 30_000;
    let phase = 'title';
    try {
      const marker = await frame.waitForFunction(
        () => {
          if (window.__stageBootError) throw Error(window.__stageBootError);
          const runtime = window.__wingController?.runtime;
          const game = runtime?.rawGame;
          if (!game || runtime.latestState?.scene !== 'title') return;
          const { lastSerial, pendingFrames } = game.browser.host.getStatus();
          return { frame: game.app.renderer.info.frame, lastSerial, pendingFrames };
        },
        undefined,
        { timeout: budget }
      );
      const title = await marker.jsonValue();
      const elapsed = performance.now() - started;
      t.diagnostic(`${label} title after ${Math.round(elapsed)} ms: ${JSON.stringify(title)}`);
      phase = 'title rendering';
      assert.ok(elapsed < budget, `${label} title used the entire render budget`);
      const rendered = await frame.waitForFunction(
        async initial => {
          const { runtime } = window.__wingController;
          const game = runtime.rawGame;
          const { frame, drawCalls } = game.app.renderer.info;
          const { host } = game.browser;
          const { lastSerial, pendingFrames } = host.getStatus();
          if (
            runtime.latestState.scene === 'title' &&
            frame > initial.frame &&
            drawCalls > 0 &&
            lastSerial > initial.lastSerial
          ) {
            // Wait for the UI work already submitted, even while later frames keep arriving.
            await host.whenIdle();
            return { frame, drawCalls, lastSerial, pendingAtSubmit: pendingFrames };
          }
        },
        title,
        { timeout: budget - elapsed }
      );
      const draw = await rendered.jsonValue();
      t.diagnostic(
        `${label} title rendered after ${Math.round(performance.now() - started)} ms: ${JSON.stringify(draw)}`
      );
      return frame;
    } catch (error) {
      t.diagnostic(`${label} ${phase} failed after ${Math.round(performance.now() - started)} ms.`);
      throw error;
    }
  }
  async function openSpark(label) {
    const started = performance.now();
    try {
      await get('open-quick-spark').click();
    } finally {
      t.diagnostic(`${label} quick spark click took ${Math.round(performance.now() - started)} ms.`);
    }
  }
  async function play(frame) {
    await get('main-stage-iframe').focus();
    await page.keyboard.press('Enter', { delay: 120 });
    await frame.waitForFunction(() => window.__wingController.runtime.latestState.scene === 'arena');
    await page.keyboard.down('l');
    await frame.waitForFunction(() => {
      const { runtime } = window.__wingController;
      return runtime.latestState.frame >= 40 && runtime.currentRunInputs.at(-1)?.held.includes('l');
    });
    await page.keyboard.up('l');
  }

  await page.goto(app.url);
  await get('project-hub').waitFor();
  await get('project-select').selectOption(project);
  await get('project-hub').waitFor({ state: 'hidden' });
  const first = await stage('Initial');
  await play(first);
  // Review the move while it is still recent. The live game keeps recording during the save dialog,
  // and on a slow renderer each display frame advances at most 0.1 seconds of the replay.
  assert.equal(await replayResult(get('review-last')), '当前 · 终点状态一致');
  await openSpark('Save');
  await page
    .getByText(/保存画面和操作/)
    .first()
    .waitFor();
  await get('quick-spark-input').fill('留住这次格挡');
  const saving = page.waitForResponse(r => r.url().endsWith('/api/sparks') && r.request().method() === 'POST');
  await get('quick-spark-save').click();
  const { spark, sparks } = await (await saving).json();
  assert.equal(spark.replay, undefined);
  const clip = sparks.find(s => s.id === spark.id).replay;
  assert.equal(clip.scene, 'arena');
  assert.ok(clip.actions.some(action => action.guard));

  await page.reload();
  const second = await stage('Reload');
  await openSpark('Reload');
  assert.match(await replayResult(get('spark-replay')), /场景|关卡/);
  await status.getByRole('button', { name: '收起回放结果' }).click();
  await status.waitFor({ state: 'hidden' });
  assert.equal(await second.evaluate(() => window.__wingController.wing.scenes.current), 'title');
  await get('mode-pro').click();
  await get('dock-tab-memory').click();
  const item = page.locator('.spark-item').filter({ hasText: '留住这次格挡' });
  await item.getByAltText('试玩瞬间快照').waitFor();
  const replay = item.getByRole('button', { name: '复看操作' });
  await play(second);
  await get('btn-pause-resume').click();
  await second.waitForFunction(() => window.__wingController.runtime.pausedByStudio);
  const live = () =>
    second.evaluate(() => {
      const { runtime } = window.__wingController;
      return [runtime.round, runtime.frameCount, runtime.latestState, JSON.stringify(localStorage)];
    });
  const before = await live();
  assert.equal(await replayResult(replay), '当前 · 终点状态一致');
  assert.deepEqual(await live(), before);
  assert.deepEqual(errors, []);
});

test('a comparison stage keeps the live game’s Web Storage, databases, caches and ad bridge untouched', {
  skip
}, async t => {
  const project = 'catch-the-moon';
  const { app, page, gamesRoot, errors } = await workbench(t, project, 'fixtures/games');
  const memory = new MemoryEngine(gamesRoot);
  const code = fs.readFileSync(path.join(gamesRoot, project, 'game.mjs'), 'utf8');
  for (const revision of [91, 92, 93])
    memory.saveRevisionSnapshot(project, { revision, code, tuning: { parameters: [] } });
  const url = app.orchestrator.previewOrigin + '/stage.html?project=' + project;
  await page.addInitScript(() => {
    if (new URLSearchParams(location.search).get('rev') === '93')
      Object.defineProperty(window, 'localStorage', { configurable: false, value: window.localStorage });
  });
  await page.goto(url);
  const wait = frame =>
    frame.waitForFunction(() => window.__wingController?.runtime.rawGame || window.__stageBootError);
  await wait(page);
  const write = async (frame, where) =>
    frame.evaluate(async value => {
      localStorage.best = value;
      sessionStorage.setItem('best', value + '-tab');
      window.__wingController.wing.save.set('where', value);
      await new Promise((resolve, reject) => {
        const r = indexedDB.open(value, 1);
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          r.result.close();
          resolve();
        };
      });
      const cache = await caches.open(value);
      await cache.put('/cover', new Response(value));
    }, where);
  const read = frame =>
    frame.evaluate(async () => [
      localStorage.getItem('best'),
      sessionStorage.best,
      window.__wingController.wing.save.get('where', null),
      (await indexedDB.databases())
        .map(db => db.name)
        .filter(n => ['live', 'history'].includes(n) || n.startsWith('wing-compare:')),
      (await caches.keys()).filter(n => ['live', 'history'].includes(n) || n.startsWith('wing-compare:')),
      await (await caches.match('/cover'))?.text()
    ]);
  const open = async revision => {
    const name = 'revision-' + revision;
    await page.evaluate(
      ({ src, name }) => {
        const frame = document.createElement('iframe');
        frame.name = name;
        frame.src = src;
        document.body.appendChild(frame);
      },
      { src: url + '&rev=' + revision, name }
    );
    const frame = await (await page.locator('iframe[name="' + name + '"]').elementHandle()).contentFrame();
    await frame.waitForURL(url => url.searchParams.has('rev'));
    await wait(frame);
    return frame;
  };
  const ad = frame =>
    frame.evaluate(() => {
      let called = false;
      window.__WING_WEAPP_REWARDED_AD__ = () => {
        called = true;
      };
      window.__wingController.wing.commercial.rewardedAd();
      return called;
    });
  await write(page, 'live');
  const before = await read(page);
  assert.deepEqual(before, ['live', 'live-tab', 'live', ['live'], ['live'], 'live']);
  assert.equal(await ad(page), true);
  const previous = await open(91);
  const empty = [null, undefined, null, [], [], undefined];
  assert.deepEqual(await read(previous), empty);
  await write(previous, 'history');
  assert.deepEqual(await read(previous), ['history', 'history-tab', 'history', ['history'], ['history'], 'history']);
  assert.equal(await ad(previous), false);
  const another = await open(92);
  assert.deepEqual(await read(another), empty);
  await previous.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  const blocked = await open(93);
  assert.match(await blocked.evaluate(() => window.__stageBootError), /隔离历史舞台/);
  assert.equal(await blocked.evaluate(() => window.__wingController), undefined);
  assert.deepEqual(await read(page), before);
  assert.deepEqual(errors, []);
});
