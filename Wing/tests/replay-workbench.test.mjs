// SPDX-License-Identifier: Apache-2.0
// Follow an actual workbench click through the stage, local moment storage, reload and a new round.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startWorkbenchServer } from './workbench-server.mjs';
import { watchWorkbench } from './workbench-interaction.mjs';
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

test('the workbench server reaps a slow child before reporting a startup deadline', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-startup-'));
  const gamesRoot = path.join(home, 'games');
  fs.mkdirSync(gamesRoot);
  let app;
  t.after(async () => {
    await app?.close();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  });
  await assert.rejects(async () => {
    app = await startWorkbenchServer({ gamesRoot, home, startupTimeoutMs: 1 });
  }, /Wing test server startup timed out/);
});

// Keep the click deadline when the browser reports trusted input after acknowledging a command.
// This is a binding-order unit test. The saved-moment test below checks real input in the browser.
test('an acknowledged pause waits for its pointer events and still rejects a missing press', async t => {
  let deliver;
  const frame = {};
  const page = {
    mainFrame: () => frame,
    exposeBinding: (_, callback) => {
      deliver = callback;
    },
    addInitScript() {}
  };
  const input = await watchWorkbench(t, page);
  const testId = 'btn-pause-resume';
  const exercise = types =>
    input.click(
      {
        async click() {
          setImmediate(() => {
            for (const type of types)
              deliver(
                { frame },
                { at: performance.timeOrigin + performance.now(), type, target: testId, trusted: true }
              );
          });
        }
      },
      { label: 'Delayed pause', testId, sameDocument: true, timeout: 1000 }
    );
  await exercise(['pointerdown', 'pointerup', 'click']);
  await assert.rejects(exercise(['pointerup', 'click']), /Delayed pause pointer sequence/);
});

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the workbench in Chromium';

async function workbench(t, project, source, { deviceScaleFactor } = {}) {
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
  app = await startWorkbenchServer({ gamesRoot, home });
  assert.notEqual(app.pid, process.pid);
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', deviceScaleFactor });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { app, page, gamesRoot, errors };
}

test('a saved moment survives reload, refuses a different scene and replays without advancing the paused round', {
  skip
}, async t => {
  const project = 'echoes-beneath-ice';
  // The stage and the workbench share a thread, and the engine asks for GL errors with each frame, which waits until
  // the graphics process has worked through everything sent to it. Without a graphics card that takes seconds, and a
  // click waits with it. Nothing here looks at how sharp the picture is, so draw half as many pixels to a side.
  const { app, page, errors } = await workbench(t, project, '../games', { deviceScaleFactor: 0.5 });
  // Fewer pixels do not shorten every wait. The first drawing of a scene stops for as long at any density, and a
  // Windows runner has spent 19 seconds on five frames; some clicks had not arrived after the usual 30. Opening the
  // dialog and reloading only have to happen, not to be quick, so they may take as long as a replay.
  const unhurried = { timeout: 90_000 };
  // Keep the full desktop toolbar and the game's 960 × 540 UI. Limit the
  // 3D preview surface so software rasterization leaves time for controls.
  await page.setViewportSize({ width: 1280, height: 600 });
  const get = id => page.getByTestId(id);
  const status = get('replay-status');
  const input = await watchWorkbench(t, page, app);
  async function replayResult(button, label, liveFrame) {
    const started = performance.now();
    await input.click(button, { label });
    // Keep the usual deadline for the first response. A five-second clip can take over 30 seconds on
    // software rendering. Only a running replay needs more time. Report refusals or mismatches immediately.
    const report = status.locator('span');
    await report.waitFor();
    const acknowledged = performance.now();
    const result = report.filter({ hasNotText: '正在复看' });
    try {
      const budget = 90_000;
      await result.waitFor({ timeout: budget });
      const message = await result.innerText();
      if (liveFrame && message === '当前 · 终点状态一致') {
        // replay-finished restores the rules before a frame of the live arena
        // has been drawn. Capture the live scene, never the replay's last pose.
        const remaining = budget - (performance.now() - acknowledged);
        assert.ok(remaining > 0, 'no time left for the live arena');
        await renderedScene(liveFrame, 'Restored', 'arena', remaining);
      }
      return message;
    } finally {
      t.diagnostic(
        `Replay acknowledged after ${Math.round(acknowledged - started)} ms. Result wait ${Math.round(performance.now() - acknowledged)} ms.`
      );
    }
  }
  async function stage(label) {
    const frame = await (await get('main-stage-iframe').elementHandle()).contentFrame();
    await frame.waitForURL(url => url.searchParams.get('project') === project);
    await renderedScene(frame, label, 'title', 30_000);
    return frame;
  }
  // Echoes reports its scene in update. Only the next submitted frame proves
  // both the 3D scene and the overlay have reached their renderers.
  async function renderedScene(frame, label, scene, budget) {
    const started = performance.now();
    let phase = scene;
    try {
      const marker = await frame.waitForFunction(
        expected => {
          if (window.__stageBootError) throw Error(window.__stageBootError);
          const runtime = window.__wingController?.runtime;
          const game = runtime?.rawGame;
          if (!game || runtime.replaying || runtime.latestState?.scene !== expected) return;
          const { lastSerial, pendingFrames } = game.browser.host.getStatus();
          return { frame: game.app.renderer.info.frame, lastSerial, pendingFrames };
        },
        scene,
        { timeout: budget }
      );
      const initial = await marker.jsonValue();
      const elapsed = performance.now() - started;
      t.diagnostic(`${label} ${scene} after ${Math.round(elapsed)} ms: ${JSON.stringify(initial)}`);
      phase = scene + ' rendering';
      assert.ok(elapsed < budget, `${label} ${scene} used the entire render budget`);
      const rendered = await frame.waitForFunction(
        ({ scene, initial }) => {
          const { runtime } = window.__wingController;
          const game = runtime.rawGame;
          const { frame, drawCalls } = game.app.renderer.info;
          const { host } = game.browser;
          const { lastSerial, pendingFrames } = host.getStatus();
          if (
            !runtime.replaying &&
            runtime.latestState.scene === scene &&
            frame > initial.frame &&
            drawCalls > 0 &&
            lastSerial > initial.lastSerial
          ) {
            // Only a match can return a promise. Playwright accepts a promise
            // immediately, even if an async predicate resolves to undefined.
            return host.whenIdle().then(() => ({ frame, drawCalls, lastSerial, pendingAtSubmit: pendingFrames }));
          }
        },
        { scene, initial },
        { timeout: budget - elapsed }
      );
      const draw = await rendered.jsonValue();
      assert.ok(draw?.frame > initial.frame && draw.drawCalls > 0 && draw.lastSerial > initial.lastSerial);
      t.diagnostic(
        `${label} ${scene} rendered after ${Math.round(performance.now() - started)} ms: ${JSON.stringify(draw)}`
      );
    } catch (error) {
      t.diagnostic(`${label} ${phase} failed after ${Math.round(performance.now() - started)} ms.`);
      throw error;
    }
  }
  async function retained(frame, label, playing) {
    // The transparent HUD and 3D scene have independent clocks. Observe actual render
    // submissions, including the clock that continues recording while writing a note.
    await frame.waitForFunction(() => window.__wingController.runtime.rawGame.app.view.paused);
    const sample = await frame.evaluate(async playing => {
      const { runtime } = window.__wingController;
      const { app } = runtime.rawGame;
      const start = app.renderer.info.frame;
      const ticks = runtime.frameCount;
      const scale = app.resolutionScale;
      const quality = app.quality;
      // Display callbacks can outpace the game clock. Keep the original baseline even
      // through hit stops. Three real steps must pass without another scene submission.
      const { loop } = runtime.rawGame.browser;
      const initial = loop.snapshot().steps;
      let steps = 0;
      for (let i = 0; i < 24; i++) {
        await new Promise(requestAnimationFrame);
        steps = loop.snapshot().steps - initial;
        if (steps >= 3 && (!playing || runtime.frameCount > ticks)) break;
      }
      return {
        steps,
        draws: app.renderer.info.frame - start,
        updates: runtime.frameCount - ticks,
        sameQuality: app.resolutionScale === scale && app.quality === quality,
        quality,
        scale
      };
    }, playing);
    t.diagnostic(label + ' ' + JSON.stringify(sample));
    assert.ok(sample.steps >= 3, label + ' needs three actual loop steps');
    assert.equal(sample.draws, 0);
    assert.equal(sample.updates > 0, playing);
    assert.ok(sample.sameQuality);
  }
  async function openSpark(label) {
    const testId = 'open-quick-spark';
    const opens = get('quick-spark-input');
    return input.click(get(testId), { label: label + ' quick spark', testId, opens, ...unhurried });
  }
  async function play(frame) {
    await get('main-stage-iframe').focus();
    // A software-rendered frame may outlast an entire key tap. Release
    // only after the running game has received the real key.
    await page.keyboard.down('Enter');
    try {
      await frame.waitForFunction(() => window.__wingController.runtime.latestState.scene === 'arena');
    } finally {
      await page.keyboard.up('Enter');
    }
    await guard(frame);
  }

  async function guard(frame, during) {
    await page.keyboard.down('l');
    try {
      await frame.waitForFunction(() => {
        const { runtime } = window.__wingController;
        return runtime.latestState.frame >= 40 && runtime.currentRunInputs.at(-1)?.held.includes('l');
      });
      return await during?.();
    } finally {
      await page.keyboard.up('l');
    }
  }

  await page.goto(app.url);
  await get('project-hub').waitFor();
  await get('project-select').selectOption(project);
  await get('project-hub').waitFor({ state: 'hidden' });
  const first = await stage('Initial');
  await play(first);
  // Review the move while it is still recent. The live game keeps recording during the save dialog,
  // and on a slow renderer each display frame advances at most 0.1 seconds of the replay.
  assert.equal(await replayResult(get('review-last'), 'Review current round', first), '当前 · 终点状态一致');
  // The restored game advances while the toolbar becomes clickable. Its
  // five-second recording can already have evicted the move we reviewed.
  // Perform a fresh guard and hold it through the real capture click.
  await get('main-stage-iframe').focus();
  const capture = await guard(first, () => openSpark('Save'));
  await page
    .getByText(/保存画面和操作/)
    .first()
    .waitFor();
  t.diagnostic('Capture with replay shown after ' + capture.elapsed() + ' ms.');
  await retained(first, 'Writing a note', true);
  await get('quick-spark-input').fill('留住这次格挡');
  const { response } = await input.click(get('quick-spark-save'), {
    label: 'Save moment',
    testId: 'quick-spark-save',
    endpoint: '/api/sparks'
  });
  const { spark, sparks } = await response.json();
  assert.equal(spark.replay, undefined);
  await first.waitForFunction(() => !window.__wingController.runtime.rawGame.app.view.paused);
  const clip = sparks.find(s => s.id === spark.id).replay;
  assert.equal(clip.scene, 'arena');
  assert.ok(clip.actions.some(action => action.guard));
  const lastGuard = clip.actions.findLastIndex(action => action.guard);
  t.diagnostic(`Saved ${clip.actions.length} actions, skip ${clip.skip}, last guard at ${lastGuard}.`);
  assert.ok(lastGuard >= clip.skip, 'the guard must play after the checkpoint pre-roll');

  await page.reload(unhurried);
  const second = await stage('Reload');
  await openSpark('Reload');
  assert.match(await replayResult(get('spark-replay'), 'Reject different scene'), /场景|关卡/);
  await status.getByRole('button', { name: '收起回放结果' }).click();
  await status.waitFor({ state: 'hidden' });
  assert.equal(await second.evaluate(() => window.__wingController.wing.scenes.current), 'title');
  await get('mode-pro').click();
  await get('dock-tab-memory').click();
  const item = page.locator('.spark-item').filter({ hasText: '留住这次格挡' });
  await item.getByAltText('试玩瞬间快照').waitFor();
  const replay = item.getByRole('button', { name: '复看操作' });
  await play(second);
  // Pause changes the current arena in place. Its state, not a navigation, is the acknowledgement.
  const pauseStarted = performance.now();
  await input.click(get('btn-pause-resume'), {
    label: 'Pause arena',
    testId: 'btn-pause-resume',
    sameDocument: true
  });
  const remaining = 30_000 - (performance.now() - pauseStarted);
  assert.ok(remaining > 0, 'pause click exceeded its deadline');
  await second.waitForFunction(() => window.__wingController.runtime.pausedByStudio, undefined, { timeout: remaining });
  const live = () =>
    second.evaluate(() => {
      const { runtime } = window.__wingController;
      return [runtime.round, runtime.frameCount, runtime.latestState, JSON.stringify(localStorage)];
    });
  const before = await live();
  await retained(second, 'Paused arena', false);
  assert.equal(await replayResult(replay, 'Replay saved moment'), '当前 · 终点状态一致');
  await retained(second, 'After saved replay', false);
  assert.deepEqual(await live(), before);
  await get('btn-pause-resume').click();
  await renderedScene(second, 'Continued', 'arena', 30_000);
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
  const url = app.previewOrigin + '/stage.html?project=' + project;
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
