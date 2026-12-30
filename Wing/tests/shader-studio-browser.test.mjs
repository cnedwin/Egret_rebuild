// SPDX-License-Identifier: Apache-2.0
// The shader panel in a real page: an effect from the library, a mistake, its repair, values, and an object of the stage
// that wears it. A stand-in for the agent's address counts requests: a mistake alone must never cause one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { encodePng } from '../server/native-png.mjs';
import { startWorkbenchServer } from './workbench-server.mjs';

const root = path.dirname(import.meta.dirname);
const engine = fs.readFileSync(path.join(root, 'vendor/egret2d/egret2d.mjs'), 'utf8');
const skip =
  (!process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE for the shader panel') ||
  (!engine.includes('compileShader2D') && 'The engine in this tree has no custom shaders');

// Only a picture slot and a pickable object are needed for the two-window, texture and drop checks.
// Keep the full template in the end-to-end edit, slow preview, hot reload and template copy checks.
const pixel = [12, 224, 126, 255];
function singleObject(dir) {
  fs.writeFileSync(
    path.join(dir, 'src/main.ts'),
    `import { wingPlay } from '@egret/wing/runtime';
await wingPlay({
  width: 450, height: 800, backend: 'webgl2', pixelRatio: 0.5,
  setup(game) {
    game.rect(225, 680, 220, 180, 0x3388ff);
  }
});
`
  );
  const file = path.join(dir, 'slots.json');
  const catalog = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(
    path.join(dir, 'assets/sample.png'),
    encodePng({ width: 1, height: 1, data: Uint8Array.from(pixel) })
  );
  catalog.slots = [
    {
      id: 'sample',
      kind: 'sprite2d',
      label: 'Sample',
      file: 'assets/sample.png',
      url: '/games-live/five-lanterns/assets/sample.png'
    }
  ];
  fs.writeFileSync(file, JSON.stringify(catalog));
}

async function open(t, { template = false, prepare, fileTimings = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-shader-'));
  const dir = path.join(home, 'games', 'five-lanterns');
  let server, browser;
  t.after(async () => {
    await browser?.close().catch(() => {});
    await server?.close().catch(() => {});
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  });
  // The template's pictures take sixteen megabytes, and every save makes a version of the project with all it holds.
  const kept = prepare === singleObject ? from => path.basename(path.dirname(from)) !== 'assets' : () => true;
  fs.cpSync(path.join(root, 'games', 'five-lanterns'), dir, { recursive: true, filter: kept });
  prepare?.(dir);
  server = await startWorkbenchServer({
    home,
    gamesRoot: path.join(home, 'games'),
    slotFixtures: true,
    fileTimings,
    protectTemplates: template
  });
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({
    executablePath: process.env.WING_TEST_BROWSER_EXE,
    headless: true,
    args: process.platform === 'darwin' ? ['--use-mock-keychain'] : []
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const errors = [];
  const asked = [];
  let stages = 0;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (request.method() === 'POST' && /\/(?:iterate|heal)/.test(request.url())) asked.push(request.url());
  });
  page.on('framenavigated', frame => {
    if (frame.url().includes('stage.html')) stages++;
  });
  await page.goto(server.url);
  await page.getByTestId('project-select').selectOption('five-lanterns');
  const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
  const until = async (what, ready) => {
    for (let tries = 0; tries < 150; tries++) {
      if (await ready()) return;
      await new Promise(done => setTimeout(done, 100));
    }
    assert.fail('timed out: ' + what);
  };
  /** The sources the running stage is given from now on, as pairs of file and text. */
  const given = async () => {
    const stage = page.frames().find(frame => frame.url().includes('stage.html'));
    await stage.evaluate(() => {
      window.__given = [];
      window.addEventListener('message', event => {
        if (event.data?.type === 'shader-source') window.__given.push(event.data.source);
      });
    });
    return () => stage.evaluate(() => window.__given.at(-1));
  };
  const api = (at, method, body) =>
    page.evaluate(
      async ([at, method, body]) => {
        const about = await (await fetch('/api/projects/five-lanterns')).json();
        const reply = await fetch('/api/projects/five-lanterns/' + at, {
          method,
          headers: { 'content-type': 'application/json', 'x-wing-project-key': about.project.projectKey },
          body: JSON.stringify(body)
        });
        return [reply.status, await reply.json()];
      },
      [at, method, body]
    );
  return {
    browser,
    page,
    home,
    dir,
    onTiming: server.onTiming,
    id: name => page.getByTestId(name),
    errors,
    asked,
    stages: () => stages,
    read,
    until,
    given,
    api
  };
}
/** Runs in the stage: what its game has done by now, told once it is `ready`, or after `ms`. */
async function stageState({ pick, reload, ms }) {
  const end = performance.now() + ms;
  for (;;) {
    const controller = window.__wingController;
    const runtime = controller?.runtime;
    const game = runtime?.rawGame;
    const loop = game?.browser?.loop;
    const snapshot = loop?.snapshot();
    const timing = game?.browser?.getStartupTiming?.();
    const assets = performance.getEntriesByType('resource').filter(one => one.name.includes('/assets/'));
    const state = {
      url: location.href,
      document: performance.timeOrigin,
      navigation: performance.getEntriesByType('navigation')[0]?.type,
      connected: document.body?.isConnected === true,
      error: window.__stageBootError,
      loop: loop?.state,
      paused: {
        studio: runtime?.pausedByStudio,
        hub: runtime?.hubVisible,
        preview: runtime?.previewPaused,
        modal: runtime?.modalPaused,
        shell: runtime?.shellPaused,
        game: game?.paused
      },
      updates: runtime?.frameCount ?? 0,
      frames: snapshot?.frames ?? 0,
      ageMs: Math.round(performance.now()),
      scene: controller?.wing?.scenes?.current,
      setupDone: Boolean(runtime?.stepOne),
      assets: assets.length,
      lastAsset: assets.at(-1)?.name.split('/').at(-1)?.split('?')[0],
      engineOpenMs: timing?.engineOpenMs,
      firstSubmitMs: timing?.firstSubmitMs,
      lastSerial: game?.browser?.host?.getStatus().lastSerial,
      hit: !pick || Boolean(game && runtime.frameCount && controller.pickEntity(innerWidth / 2, innerHeight * 0.87))
    };
    // location.reload() keeps both the URL and the frame. A sibling or the old document cannot satisfy this wait.
    const reloaded =
      !reload || (state.document !== reload.document && state.url === reload.url && state.navigation === 'reload');
    const drawn = state.updates > 0 && state.frames > 0 && Number.isFinite(state.firstSubmitMs);
    state.ready = state.connected && reloaded && drawn && state.hit;
    if (state.ready || state.error || performance.now() >= end) return state;
    await new Promise(done => setTimeout(done, 50));
  }
}

// The library can load while the frame is still navigating. Wait for the game itself, and for a hit
// at the intended drop point when dragging. The stage looks for itself and answers once: where the processor draws, it
// hears a question only between two frames, and one asked in short tries of several questions each may draw for a
// minute and never be heard to the end.
async function stageReady(page, { pick = false, frame = 'main-stage-iframe', reload } = {}) {
  const iframe = page.getByTestId(frame);
  const started = Date.now();
  const until = started + 60000;
  const left = () => Math.max(1, until - Date.now());
  let last, navigationError, observedMs;
  let attempts = 0;
  while (Date.now() < until) {
    attempts++;
    let owner, target, unheard;
    let moved = false;
    const navigating = one => {
      if (one === target) moved = true;
    };
    try {
      owner = await iframe.elementHandle({ timeout: left() });
      target = await owner.contentFrame();
      if (!target) {
        await page.waitForTimeout(100);
        continue;
      }
      page.on('framenavigated', navigating);
      // A document that goes away meanwhile rejects, and the next one is asked.
      const state = await Promise.race([
        target.evaluate(stageState, { pick, reload, ms: left() }),
        new Promise(done => {
          unheard = setTimeout(done, left() + 2000);
        })
      ]);
      observedMs = Date.now() - started;
      if (!state) break;
      last = state;
      last.expected = await iframe.evaluate((el, original) => (el === original ? el.src : null), owner, {
        timeout: left() + 2000
      });
    } catch (error) {
      // The old document can disappear between resolving the iframe and its answer.
      if (!/TimeoutError|execution context was destroyed|detached|navigation/i.test(String(error))) throw error;
      navigationError = error.message.split('\n')[0];
      await page.waitForTimeout(100);
      continue;
    } finally {
      clearTimeout(unheard);
      page.off('framenavigated', navigating);
      await owner?.dispose();
    }
    if (moved || target.isDetached() || target.url() !== last.url) continue;
    const current = last.url === last.expected && new URL(last.url).searchParams.get('project') === 'five-lanterns';
    if (current && last.error) assert.fail(last.error);
    if (current && last.ready) return { ...last, observedMs, attempts };
    await page.waitForTimeout(100);
  }
  const problem = pick ? 'no object at the shader drop point' : 'five-lanterns did not draw a frame';
  assert.fail(problem + ' ' + JSON.stringify({ frame, reload, last, observedMs, attempts, navigationError }));
}

/** Opens the panel and adds one effect. Report a failed save at its source instead of waiting for the editor. */
async function withEffect({ page, id, until, stages }, effect) {
  await id('mode-pro').click();
  await id('dock-tab-shader').click();
  const card = page.locator(`[data-effect=${effect}]`);
  await card.waitFor();
  await stageReady(page);
  const loaded = stages();
  const [response] = await Promise.all([
    page.waitForResponse(
      r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/projects/five-lanterns/ts-files'
    ),
    card.click()
  ]);
  if (!response.ok()) assert.fail(`Adding ${effect}: ${response.status()} ${await response.text()}`);
  await id('shader-editor').waitFor();
  await until('every platform', async () => (await page.locator('[data-target][data-state=passed]').count()) === 3);
  return loaded;
}

test('an effect goes from the library to an object of the stage, through a mistake that asks no agent', {
  skip,
  timeout: 180_000
}, async t => {
  const all = await open(t);
  const { page, id, errors, asked, stages, read, until } = all;
  const loaded = await withEffect(all, 'dissolve');
  const editor = id('shader-editor');
  const code = await editor.inputValue();
  assert.equal(read('src/shaders/dissolve.ts'), code);
  assert.ok((await page.locator('.sh-editor .tok-engine').count()) > 0);

  await editor.fill(code.replace('localPosition / grain;', 'localPosition / grian;'));
  const check = page.locator('[data-testid=shader-check][data-state=failed]');
  await check.waitFor();
  const row = id('shader-problems').locator('> button').first();
  const line = code.split('\n').findIndex(text => text.includes('localPosition / grain;')) + 1;
  assert.match(await row.textContent(), new RegExp(`^${line}:\\d+ .*grian`));
  await row.click();
  assert.deepEqual(
    await editor.evaluate(el => [
      el.value.slice(0, el.selectionStart).split('\n').length,
      el.value.slice(el.selectionStart, el.selectionEnd)
    ]),
    [line, 'grian']
  );
  await page.waitForTimeout(800);
  assert.deepEqual(asked, [], 'a mistake is shown and nothing else');

  await editor.fill(code.replace('mix(1.0, 0.25,', 'mix(1.0, 0.35,'));
  await page.locator('[data-testid=shader-live][data-state=ready]').waitFor();
  await id('shader-save').click();
  await until('the file', () => read('src/shaders/dissolve.ts').includes('0.35'));

  await page.locator('[data-param=progress] input[type=number]').fill('0.4');
  await until('the value', () => {
    try {
      return JSON.parse(read('src/shaders/params.json')).shaders['src/shaders/dissolve.ts']?.progress === 0.4;
    } catch {
      return false;
    }
  });

  await putOn(all);
  await id('shader-change').waitFor();
  assert.ok(Number(await page.locator('[data-stat=batches] dd').textContent()) > 0);
  assert.equal(stages(), loaded, 'the game was never started anew');

  await id('mode-simple').click();
  await id('dock-tab-shader').click();
  await page.locator('[data-shader], [data-testid=shader-wear]').first().waitFor();
  assert.equal(await id('shader-editor').count(), 0, 'no code on the simple desk');
  assert.deepEqual([asked, errors], [[], []]);
});

test('a preview that draws slowly rests while the panel waits, and the editor opens before the list is read', {
  skip,
  timeout: 120_000
}, async t => {
  const { page, id, errors, asked, until } = await open(t);
  await id('mode-pro').click();
  await id('dock-tab-shader').click();
  await page.locator('[data-effect=dissolve]').waitFor();
  // The library can appear before the iframe has even navigated to stage.html.
  const first = await stageReady(page);
  t.diagnostic('Five Lanterns ' + JSON.stringify(first));
  const stage = await (await id('main-stage-iframe').elementHandle()).contentFrame();
  assert.ok(stage, 'the live stage is attached');
  await stage.waitForFunction(() => window.__wingController?.runtime.frameCount > 1);
  const loop = () => stage.evaluate(() => window.__wingController.runtime.rawGame.browser.loop.state);
  // Each frame takes as long as on a computer that draws without a graphics card.
  await stage.evaluate(() => {
    const slow = () => {
      const end = performance.now() + 60;
      while (window.__wingController.runtime.rawGame.browser.loop.state === 'running' && performance.now() < end);
      requestAnimationFrame(slow);
    };
    slow();
  });
  const written = Promise.withResolvers();
  const listed = Promise.withResolvers();
  t.after(() => {
    written.resolve();
    listed.resolve();
  });
  const hold = (what, gate) =>
    page.route('**/api/projects/*/' + what, async route => {
      await gate.promise;
      await route.continue().catch(() => {});
    });
  await hold('ts-files', written);
  await page.locator('[data-effect=dissolve]').click();
  await until('the preview rests', async () => (await loop()) === 'idle');
  // The panel goes on asking for the counters. That wakes no preview.
  await page.waitForTimeout(1500);
  assert.equal(await loop(), 'idle');
  // A command is shown. After it the preview rests again, since it is still slow.
  await id('main-stage-iframe').evaluate(frame =>
    frame.contentWindow.postMessage({ target: 'egret-wing-stage', type: 'set-paused', paused: false }, '*')
  );
  await until('the command is shown', async () => (await loop()) === 'running');
  await until('the preview rests again', async () => (await loop()) === 'idle');
  const heldAt = Date.now();
  const held = await stage.evaluate(() => {
    const token = new URLSearchParams(location.search).get('wingStage');
    window.__renewals = 0;
    window.addEventListener('message', event => {
      const message = event.data;
      if (event.source === parent && message?.type === 'template-write-active' && message.stage === token)
        window.__renewals++;
    });
    return window.__wingController.runtime.frameCount;
  });

  await hold('shaders', listed);
  // The sample of the shader is a second picture, and as slow as the preview.
  const sample = page.locator('.sh-sample canvas');
  await page.evaluate(() => {
    const slow = () => {
      const end = performance.now() + 60;
      while (!document.querySelector('.sh-sample [data-rests]') && performance.now() < end);
      requestAnimationFrame(slow);
    };
    slow();
  });
  written.resolve();
  await id('shader-editor').waitFor();
  await until('the sample rests', async () => (await sample.getAttribute('data-rests')) !== null);
  await until('every platform', async () => (await page.locator('[data-target][data-state=passed]').count()) === 3);
  await page.locator('[data-param=progress] input[type=number]').fill('0.4');
  await id('shader-save').waitFor();
  assert.equal(await loop(), 'idle');
  // The editor is alive but the list is still held. Cross the 20 s disconnect guard
  // with the real clock, counting work already done since the loop yielded.
  await page.waitForTimeout(Math.max(0, heldAt + 21000 - Date.now()));
  assert.ok(await stage.evaluate(() => window.__renewals > 0), 'the current workbench confirmed its wait');
  assert.equal(await loop(), 'idle');
  assert.equal(await stage.evaluate(() => window.__wingController.runtime.frameCount), held);
  listed.resolve();
  await until('the preview goes on', async () => (await loop()) === 'running');
  await until('the sample goes on', async () => (await sample.getAttribute('data-rests')) === null);
  // A confirmation already in flight cannot put the resumed, still slow game back to sleep.
  const resumed = await stage.evaluate(() => window.__wingController.runtime.frameCount);
  await id('main-stage-iframe').evaluate(frame => {
    const stage = new URL(frame.src).searchParams.get('wingStage');
    frame.contentWindow.postMessage(
      { target: 'egret-wing-stage', type: 'template-write-active', stage },
      new URL(frame.src).origin
    );
  });
  await page.waitForTimeout(1000);
  assert.equal(await loop(), 'running');
  await until('a real update after the late confirmation', () =>
    stage.evaluate(before => window.__wingController.runtime.frameCount > before, resumed)
  );
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  assert.deepEqual([asked, errors], [[], []]);
});

test('the retro page has a stage of its own, and guards a draft', { skip, timeout: 120_000 }, async t => {
  const { page, id, errors, asked, until } = await open(t);
  await id('mode-retro').click();
  await id('retro-tab-shader').click();
  await id('shader-blank').click();
  await id('shader-blank-name').fill('Fire Ring');
  await id('shader-blank-create').click();
  const editor = id('shader-editor');
  await until(
    'the new file',
    async () => (await editor.getAttribute('data-path').catch(() => '')) === 'src/shaders/fire-ring.ts'
  );
  await id('shader-stage').waitFor();
  await editor.fill((await editor.inputValue()) + '\n');
  await until('the draft', () => id('retro-discuss').isDisabled());
  let warned = 0;
  page.on('dialog', dialog => {
    warned++;
    void dialog.accept();
  });
  await id('shader-discard').click();
  await until('no draft', async () => !(await id('retro-discuss').isDisabled()));
  assert.equal(warned, 1);
  assert.deepEqual([asked, errors], [[], []]);
});

test('the stage always ends with the text that was kept, and a mistake that was saved does not stop the game', {
  skip,
  timeout: 180_000
}, async t => {
  const all = await open(t);
  const { page, id, errors, asked, stages, read, until, given } = all;
  await withEffect(all, 'dissolve');
  const editor = id('shader-editor');
  const saved = await editor.inputValue();
  const last = await given();
  const other = saved.replace('mix(1.0, 0.25,', 'mix(1.0, 0.35,');
  const ready = page.locator('[data-testid=shader-live][data-state=ready]');

  await editor.fill(other);
  await until('the draft on the stage', async () => (await last()) === other);
  await editor.fill(saved);
  await until('the saved text on the stage again', async () => (await last()) === saved);

  // Saved before the half second of rest is over.
  await editor.fill(other);
  await until('the draft again', async () => (await last()) === other);
  await ready.waitFor();
  const third = other.replace('0.35', '0.45');
  await editor.fill(third);
  await editor.press('ControlOrMeta+s');
  await until('the file', () => read('src/shaders/dissolve.ts') === third);
  await until('the same text on the stage', async () => (await last()) === third);
  const loaded = stages();

  const wrong = third.replace("type: 'float'", "type: 'flaot'");
  assert.notEqual(wrong, third);
  await editor.fill(wrong);
  await page.locator('[data-testid=shader-check][data-state=failed]').waitFor();
  await id('shader-save').click();
  await until('the file with the mistake', () => read('src/shaders/dissolve.ts') === wrong);
  await page.waitForTimeout(1500);
  assert.equal(stages(), loaded, 'a mistake never starts the game anew');
  assert.equal(await last(), third);

  // The builds say so before they are made, and are not refused.
  await id('open-publish-modal').click();
  const told = await id('shader-publish-status').textContent();
  assert.match(told, /有 1 个着色器写错了/);
  assert.match(told, /src\/shaders\/dissolve\.ts 第 \d+ 行/);
  await page.getByLabel('关闭发布与测试').click();
  assert.deepEqual([asked, errors], [[], []]);
});

// Keep a real answer in flight until the editor has finished saving. No machine-speed assumptions.
async function holdCheck(page, endpoint, source) {
  const release = Promise.withResolvers();
  await page.route(endpoint, async route => {
    if (route.request().postDataJSON().source !== source) return route.continue();
    // The server lets go of an idle socket after some seconds, and may do so just as this request takes it.
    const response = await route.fetch({ maxRetries: 2 });
    await release.promise;
    await route.fulfill({ response });
  });
  return release.resolve;
}

async function saveSource({ page, id, until, read }, source) {
  const editor = id('shader-editor');
  await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/files') && r.ok()),
    editor.press('ControlOrMeta+s')
  ]);
  await until('the save and its refresh', () => editor.isEditable());
  assert.equal(read('src/shaders/dissolve.ts'), source);
}

test('saving while the stage compiles keeps the same running game', { skip, timeout: 120_000 }, async t => {
  const all = await open(t, { prepare: singleObject });
  const { page, id, given, stages, errors, asked } = all;
  await withEffect(all, 'dissolve');
  const editor = id('shader-editor');
  const frame = id('main-stage-iframe');
  const src = await frame.getAttribute('src');
  const loaded = stages();
  const last = await given();
  const next = (await editor.inputValue()).replace('0.25', '0.45');
  const release = await holdCheck(page, '**/games-live/*/shader-check', next);
  try {
    await editor.fill(next);
    await page.locator('[data-testid=shader-live][data-state=compiling]').waitFor();
    assert.equal(await last(), next);
    await saveSource(all, next);
    assert.equal(await frame.getAttribute('src'), src, 'a pending compile cannot request a restart');
  } finally {
    release();
  }
  await page.locator('[data-testid=shader-live][data-state=ready]').waitFor();
  assert.equal(stages(), loaded);
  assert.equal(await last(), next);
  assert.deepEqual([asked, errors], [[], []]);
});

test('saving before the first check keeps mistakes off the stage and previews the repair', {
  skip,
  timeout: 120_000
}, async t => {
  const all = await open(t, { prepare: singleObject });
  const { page, id, stages, given, until, errors, asked } = all;
  await withEffect(all, 'dissolve');
  const editor = id('shader-editor');
  const frame = id('main-stage-iframe');
  const src = await frame.getAttribute('src');
  const loaded = stages();
  const last = await given();
  const text = await editor.inputValue();
  const wrong = text.replace("type: 'float'", "type: 'flaot'");
  const fixed = text.replace('0.25', '0.45');
  for (const source of [wrong, fixed]) {
    const release = await holdCheck(page, '**/api/projects/*/shaders/check', source);
    try {
      await editor.fill(source);
      await saveSource(all, source);
      assert.equal(await frame.getAttribute('src'), src, 'saving unchecked text cannot restart the stage');
    } finally {
      release();
    }
    if (source === wrong) {
      await page.locator('[data-testid=shader-check][data-state=failed]').waitFor();
      assert.equal(await last(), undefined);
    }
  }
  await until('the first valid source', async () => (await last()) === fixed);
  await page.locator('[data-testid=shader-live][data-state=ready]').waitFor();
  assert.equal(stages(), loaded);
  assert.deepEqual([asked, errors], [[], []]);
});

test('a sample whose frames are slow leaves the page half of its time, and is drawn only in sight', {
  skip,
  timeout: 120_000
}, async t => {
  const all = await open(t, { prepare: singleObject });
  const { page, id, errors } = all;
  // The workbench's own engine, each of whose frames holds the page as one does that the processor draws.
  const FRAME_MS = 120;
  const workbench = new URL(page.url()).origin;
  await page.route(
    url => url.origin === workbench && url.pathname === '/vendor/egret/egret2d.mjs' && !url.search,
    route =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `import { createBrowserFrameLoop as open } from '/vendor/egret/egret2d.mjs?engine';
export * from '/vendor/egret/egret2d.mjs?engine';
export function createBrowserFrameLoop(options) {
  const beforeRender = () => { for (const end = performance.now() + ${FRAME_MS}; performance.now() < end; ); };
  return (window.sampleLoop = open({ ...options, beforeRender }));
}
`
      })
  );
  // Water reads the time, so its picture is another one at every refresh of the screen.
  await withEffect(all, 'water');
  await page.locator('[data-testid=shader-sample][data-state=drawing]').waitFor();
  const canvas = id('shader-sample').locator('canvas');
  /** Scrolls the panel until the sample is in sight, or out of it. */
  const show = shown =>
    canvas.evaluate((el, shown) => {
      const pane = el.closest('.sh-scroll');
      const { top, bottom } = pane.getBoundingClientRect();
      const inSight = () => el.getBoundingClientRect().bottom > top && el.getBoundingClientRect().top < bottom;
      if (shown) el.scrollIntoView({ block: 'center' });
      for (const to of shown ? [] : [0, pane.scrollHeight]) if (inSight()) pane.scrollTop = to;
      return inSight();
    }, shown);
  const framesIn = ms =>
    page.evaluate(async ms => {
      const { frames } = window.sampleLoop.snapshot();
      const began = performance.now();
      await new Promise(done => setTimeout(done, ms));
      return { drawn: window.sampleLoop.snapshot().frames - frames, ms: performance.now() - began };
    }, ms);
  const moves = async () => {
    const { frames } = await page.evaluate(() => window.sampleLoop.snapshot());
    await page.waitForFunction(frames => window.sampleLoop.snapshot().frames > frames + 1, frames);
  };

  assert.equal(await show(true), true);
  await moves();
  const seen = await framesIn(3000);
  assert.ok(2 * FRAME_MS * (seen.drawn - 1) <= seen.ms, `${seen.drawn} frames in ${Math.round(seen.ms)} ms`);

  assert.equal(await show(false), false);
  // The browser tells the sample of it after a refresh of the page, and one more frame may have begun by then.
  await page.evaluate(async () => {
    for (let n = 0; n < 4; n++) await new Promise(done => requestAnimationFrame(done));
  });
  assert.equal((await framesIn(1500)).drawn, 0, 'nobody sees it');
  assert.equal(await show(true), true);
  await moves();
  assert.deepEqual(errors, []);
});

async function putOn({ page, id, read }) {
  await id('shader-pick').click();
  // Picking ends on the first hit. Another click while the panel catches up could reach the running game.
  const layer = page.frameLocator('[data-testid="main-stage-iframe"]').locator('#inspect-layer.active');
  const stage = await layer.boundingBox();
  await layer.click({ position: { x: stage.width / 2, y: stage.height * 0.87 } });

  // The panel offers to take the effect off before the stage has applied it. Check the actual save.
  const [saved] = await Promise.all([
    page.waitForResponse(
      r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/projects/five-lanterns/layout'
    ),
    id('shader-put-on').click()
  ]);
  if (!saved.ok()) assert.fail(`Saving the shader layout: ${saved.status()} ${await saved.text()}`);
  await id('shader-take-off').waitFor();
  const bindings = layout =>
    Object.entries(layout.overrides)
      .filter(([, entry]) => entry?.shader)
      .map(([key, entry]) => [key, entry.shader]);
  const sent = bindings(saved.request().postDataJSON().layout);
  assert.deepEqual(
    sent.map(([, shader]) => shader),
    ['src/shaders/dissolve.ts']
  );
  assert.deepEqual(bindings((await saved.json()).layout), sent, 'the server saved the selected object and effect');
  assert.deepEqual(bindings(JSON.parse(read('layout.json'))), sent, 'the same binding is on disk');
}

test('a saved change to a bound uniform restarts the stage once, whichever reply arrives first', {
  skip,
  timeout: 120_000
}, async t => {
  const all = await open(t, { prepare: singleObject });
  const { page, id, stages, until, errors, asked } = all;
  await withEffect(all, 'dissolve');
  await stageReady(page, { pick: true });
  await putOn(all);
  const editor = id('shader-editor');
  const frame = id('main-stage-iframe');
  const initial = await editor.inputValue();
  const renamed = initial.replaceAll(/\bgrain\b/g, 'grainSize');
  assert.notEqual(initial, renamed);

  for (const source of [renamed, initial]) {
    const loaded = stages();
    const src = await frame.getAttribute('src');
    if (source === renamed) {
      await editor.fill(source);
      await page.locator('[data-testid=shader-live] button').waitFor();
      assert.equal(await frame.getAttribute('src'), src, 'an unsaved change cannot restart the stage');
      // Refreshing the sidebar is independent of both the file commit and the stage reply.
      const list = '**/api/projects/*/shaders';
      await page.route(list, route => route.fulfill({ status: 503, json: { error: 'offline' } }));
      try {
        await Promise.all([
          page.waitForResponse(r => r.url().endsWith('/shaders') && r.status() === 503),
          saveSource(all, source)
        ]);
      } finally {
        await page.unroute(list);
      }
    } else {
      const release = await holdCheck(page, '**/games-live/*/shader-check', source);
      try {
        await editor.fill(source);
        await page.locator('[data-testid=shader-live][data-state=compiling]').waitFor();
        await saveSource(all, source);
        assert.equal(await frame.getAttribute('src'), src, 'wait for the stage to confirm the shape change');
      } finally {
        release();
      }
    }
    await until('a new stage', () => stages() > loaded);
    await stageReady(page, { pick: true });
    const revision = url => Number(new URL(url).searchParams.get('t'));
    assert.equal(revision(await frame.getAttribute('src')), revision(src) + 1);
    assert.equal(stages(), loaded + 1);
  }
  assert.deepEqual([asked, errors], [[], []]);
});

test('the portal sample loads project textures on the isolated stage origin', {
  skip,
  timeout: 180_000
}, async t => {
  const all = await open(t, { prepare: singleObject });
  const { page, id, errors } = all;
  await withEffect(all, 'portal');
  await page.locator('[data-testid=shader-sample][data-state=drawing]').waitFor();
  const file = '/games-live/five-lanterns/assets/sample.png';
  const failed = [];
  page.on('requestfailed', request => {
    if (new URL(request.url()).pathname !== file) return;
    // Reloading the game cancels its own background requests. The editor must never fetch the picture itself.
    if (request.frame() === page.mainFrame() || request.failure().errorText !== 'net::ERR_ABORTED')
      failed.push(request.failure().errorText);
  });
  // Check a real frame at the centre of the portal. Read one pixel instead of taking repeated full-page screenshots.
  async function checkPicture(whileLoading) {
    await id('shader-texture-beyond').selectOption('sample');
    await whileLoading?.();
    // The panel of the Retro page is narrower, and leaves the sample below its edge, where nothing is drawn.
    await id('shader-sample').locator('canvas').scrollIntoViewIfNeeded();
    await page
      .waitForFunction(
        expected => {
          const canvas = document.querySelector('[data-testid="shader-sample"] canvas');
          if (!canvas || canvas.hasAttribute('data-rests')) return false;
          const context = new OffscreenCanvas(1, 1).getContext('2d');
          context.drawImage(canvas, canvas.width >> 1, canvas.height >> 1, 1, 1, 0, 0, 1, 1);
          const actual = context.getImageData(0, 0, 1, 1).data;
          return expected.every((n, i) => Math.abs(n - actual[i]) < 25);
        },
        pixel,
        { timeout: 30000 }
      )
      .catch(async error => {
        const status = await page.locator('[data-testid=shader-sample]').evaluate(sample => ({
          state: sample.dataset.state,
          resting: sample.querySelector('canvas')?.hasAttribute('data-rests'),
          message: sample.querySelector('[role=status]')?.textContent
        }));
        error.message += ' ' + JSON.stringify({ status, stages: all.stages(), failed, errors });
        throw error;
      });
    assert.deepEqual(failed, []);
  }
  // A stage can restart after receiving the request, before it has returned any pixels.
  const reload = await page
    .frameLocator('[data-testid="main-stage-iframe"]')
    .locator('body')
    .evaluate(() => {
      window.addEventListener(
        'message',
        event => {
          if (event.data?.type !== 'shader-picture') return;
          event.stopImmediatePropagation();
          location.reload();
        },
        true
      );
      return { document: performance.timeOrigin, url: location.href };
    });
  const restarted = all.stages();
  await checkPicture(async () => {
    await all.until('the requested stage reload', () => all.stages() > restarted);
    const next = await stageReady(page, { reload });
    t.diagnostic(JSON.stringify({ reload, next }));
  });
  assert.ok(all.stages() > restarted);
  await id('mode-retro').click();
  await id('retro-tab-shader').click();
  await stageReady(page, { frame: 'shader-stage' });
  // The new material must open as far as the last slider edit, even if its picture was still loading.
  const opening = page.locator('[data-param=open] input[type=number]');
  await opening.fill('0');
  await page.locator('[data-param=open] input[type=range][value="0"]').waitFor();
  const release = Promise.withResolvers();
  t.after(() => release.resolve());
  await page.route('**' + file, async route => {
    if (route.request().resourceType() === 'fetch') await release.promise;
    await route.continue().catch(() => {});
  });
  const requested = page.waitForRequest(r => r.resourceType() === 'fetch' && new URL(r.url()).pathname === file);
  await checkPicture(async () => {
    try {
      await requested;
      await opening.fill('1');
      await page.locator('[data-param=open] input[type=range][value="1"]').waitFor();
    } finally {
      release.resolve();
    }
  });
  assert.deepEqual([errors, failed], [[], []]);
});

test('a dropped shader keeps the pictures chosen for its object, and follows its file to another name', {
  skip,
  timeout: 180_000
}, async t => {
  const all = await open(t, { prepare: singleObject });
  const { page, id, errors, asked, read, until, api } = all;
  await withEffect(all, 'portal');
  await id('shader-back').click();
  const worn = () => Object.values(JSON.parse(read('layout.json')).overrides ?? {}).find(one => one?.shader);
  await stageReady(page, { pick: true });
  // A cold shader can finish after the fallback for stages that cannot pick an object.
  await page
    .frameLocator('[data-testid="main-stage-iframe"]')
    .locator('body')
    .evaluate(() => {
      const game = window.__wingController;
      const apply = game.setEntityShader;
      game.setEntityShader = async function (...args) {
        game.setEntityShader = apply;
        await new Promise(resolve => setTimeout(resolve, 5700));
        return apply.apply(game, args);
      };
    });
  const stage = await id('main-stage-iframe').boundingBox();
  const card = page.locator('[data-shader="src/shaders/portal.ts"]');
  await card.hover();
  await page.mouse.down();
  await page.mouse.move(stage.x + 40, stage.y + 40, { steps: 5 });
  await id('shader-drop').waitFor();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height * 0.87, { steps: 5 });
  await page.mouse.up();
  await until('the object under it wears it', () => {
    try {
      return worn()?.shader === 'src/shaders/portal.ts';
    } catch {
      return false;
    }
  });
  await id('shader-take-off').waitFor({ timeout: 5000 });
  const choice = page.locator('.sh-pictures select').first();
  const texture = (await choice.getAttribute('data-testid')).replace('shader-texture-', '');
  await choice.selectOption({ index: 1 });
  await until('the picture', () => worn()?.shaderTextures?.[texture]);
  const picture = worn().shaderTextures[texture];
  await id('shader-scope-one').click();
  await page.locator('[data-param=open] input[type=number]').fill('0.3');
  await until('the value', () => worn()?.shaderValues?.open === 0.3);
  assert.equal(worn().shaderTextures?.[texture], picture);

  // Renamed elsewhere, with a draft open here.
  const editor = id('shader-editor');
  const text = read('src/shaders/portal.ts');
  await editor.fill(text + '// mine\n');
  const [status] = await api('ts-files', 'POST', {
    renames: [{ filePath: 'src/shaders/portal.ts', baseContent: text, to: 'src/shaders/fade.ts' }]
  });
  assert.equal(status, 200);
  assert.equal(worn().shader, 'src/shaders/fade.ts');
  await id('shader-gone').waitFor();
  assert.equal(await editor.inputValue(), text + '// mine\n');
  page.on('dialog', dialog => void dialog.accept());
  await id('shader-discard').click();
  await until('the list again', async () => (await editor.count()) === 0);
  await page.locator('[data-shader="src/shaders/fade.ts"]').waitFor();
  assert.deepEqual([asked, errors], [[], []]);
});

test('two windows of one game see each other, and neither loses a draft', { skip, timeout: 180_000 }, async t => {
  const all = await open(t, { prepare: singleObject, fileTimings: true });
  const { browser, page, id, errors, asked, read, until } = all;
  await withEffect(all, 'dissolve');
  const second = await (await browser.newContext({ locale: 'zh-CN' })).newPage();
  second.on('pageerror', error => errors.push(error.message));
  await second.goto(page.url());
  await second.getByTestId('project-select').selectOption('five-lanterns');
  await second.getByTestId('mode-pro').click();
  await second.getByTestId('dock-tab-shader').click();
  await second.locator('[data-shader="src/shaders/dissolve.ts"]').click();
  const theirs = second.getByTestId('shader-editor');
  await theirs.waitFor();

  await page.locator('[data-param=progress] input[type=number]').fill('0.4');
  await until(
    'the value over there',
    async () => (await second.locator('[data-param=progress] input[type=number]').inputValue()) === '0.4'
  );

  const file = 'src/shaders/dissolve.ts';
  const text = read(file);
  const ours = text + '// ours\n';
  const other = text + '// theirs\n';
  // A click alone says nothing about which edit was sent or whether the server accepted it.
  async function save(owner, label, baseContent, content) {
    const endpoint = '/api/projects/five-lanterns/files';
    const snapshots = () => fs.globSync('.wing/backups/snapshot-*.zip', { cwd: all.dir });
    const before = new Set(snapshots());
    const started = Date.now();
    const timing = [];
    const mark = phase => timing.push({ phase, ms: Date.now() - started });
    const matches = request => request.method() === 'POST' && new URL(request.url()).pathname === endpoint;
    const sent = request => {
      if (matches(request)) mark('sent');
    };
    owner.on('request', sent);
    const unsubscribe = all.onTiming(({ endpoint: path, id, phase, at, status }) => {
      if (path === endpoint) timing.push({ id, phase, ms: Math.round(at - started), status });
    });
    try {
      const [response] = await Promise.all([
        owner
          .waitForResponse(r => matches(r.request()))
          .then(async reply => {
            mark('response');
            if (!reply.ok()) assert.fail(`${label} HTTP ${reply.status()} ${(await reply.text()).slice(0, 300)}`);
            return reply;
          }),
        owner
          .getByTestId('shader-save')
          .click()
          .then(() => {
            mark('clicked');
            return until(label, () => read(file) === content);
          })
          .then(() => mark('on disk'))
      ]);
      const edit = response.request().postDataJSON();
      assert.equal(edit.filePath, file, label);
      assert.equal(edit.content, content, label);
      assert.equal(edit.baseContent, baseContent, label);
      assert.equal(read(file), content, label + ' on disk');
    } finally {
      owner.off('request', sent);
      unsubscribe();
      // A slow body, a backup before the commit and a slow reply after it call for different fixes.
      // Preserve the original failure even if a file cannot be read during shutdown.
      try {
        const disk = read(file);
        mark(disk === content ? 'saved' : disk === baseContent ? 'unchanged' : 'other content');
        for (const name of snapshots()) {
          if (before.has(name)) continue;
          const info = fs.statSync(path.join(all.dir, name));
          timing.push({ phase: 'snapshot mtime', ms: Math.round(info.mtimeMs - started), bytes: info.size });
        }
      } catch (error) {
        mark('disk observation failed: ' + error.code);
      }
      t.diagnostic(`${label} after ${Date.now() - started} ms ${JSON.stringify(timing)}`);
    }
  }
  await theirs.fill(other);
  await id('shader-editor').fill(ours);
  await save(page, 'our file', text, ours);
  await second.getByTestId('shader-conflict').waitFor();
  assert.equal(await theirs.inputValue(), other);
  await second.getByTestId('shader-keep-mine').click();
  await save(second, 'their file', ours, other);
  await until('their text here', async () => (await id('shader-editor').inputValue()) === other);
  assert.deepEqual([asked, errors], [[], []]);
});

test('a template stays as it is, and its copy goes on with the drafts', { skip, timeout: 180_000 }, async t => {
  const file = 'src/shaders/dissolve.ts';
  const effect = fs.readFileSync(path.join(root, 'public/shader-effects/effects/dissolve.mjs'), 'utf8');
  const { page, home, id, errors, asked, read, until } = await open(t, {
    template: true,
    prepare(dir) {
      fs.mkdirSync(path.join(dir, 'src/shaders'), { recursive: true });
      fs.writeFileSync(path.join(dir, file), effect);
    }
  });
  await id('mode-pro').click();
  await id('dock-tab-shader').click();
  await page.locator(`[data-shader="${file}"]`).click();
  const editor = id('shader-editor');
  await editor.fill(effect + '// mine\n');
  await page.locator('[data-param=progress] input[type=number]').fill('0.4');
  const copies = () =>
    fs
      .globSync('**/src/shaders/params.json', { cwd: home })
      .filter(name => fs.readFileSync(path.join(home, name), 'utf8').includes('0.4'));
  await until('the copy', () => copies().length === 1);
  await until('the panel of the copy', async () => (await id('project-select').inputValue()) !== 'five-lanterns');
  await editor.waitFor();
  assert.equal(await editor.inputValue(), effect + '// mine\n');
  assert.equal(read(file), effect);
  assert.throws(() => read('src/shaders/params.json'), /ENOENT/);
  await id('shader-save').click();
  const copy = path.join(home, path.dirname(copies()[0]), 'dissolve.ts');
  await until('the file of the copy', () => fs.readFileSync(copy, 'utf8').endsWith('// mine\n'));
  assert.equal(read(file), effect);
  assert.deepEqual([asked, errors], [[], []]);
});
