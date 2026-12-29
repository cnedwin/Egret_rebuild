// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { createWingServer } from '../server/index.mjs';
import { retainedFrame } from './workbench-interaction.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';
// A computer without a graphics card that is busy with other things takes many seconds to start a stage, and as many
// again for its first frames. A test starts up to five.
const START_MS = 30_000;
const TEST_MS = 120_000;
const fixture = `import { wingPlay, wingPlay3d } from '/runtime/wing-sdk.mjs';
const mode3d = location.search.includes('mode3d');
const slow = new URLSearchParams(location.search).has('slow');
await (mode3d ? wingPlay3d : wingPlay)({
  width: 640, height: 360, pauseButton: false,
  ...(location.search.includes('continuous') ? { renderMode: 'continuous' } : {}),
  ...(location.search.includes('custom') ? { beforeRender() {} } : {}),
  ...(location.search.includes('timing') ? { onFrameTiming() {} } : {}),
  async setup(game, wing) {
    window.starts = (window.starts || 0) + 1;
    window.steps = 0;
    function screen() {
      const group = game.sprite(undefined, game.ui);
      group.x = 30;
      group.y = 20;
      group.scaleX = 1.5;
      group.scaleY = 2;
      const title = game.text('Before', { size: 16, x: 10, y: 8, layer: group, color: 0xff3322 });
      wing.tag(title, { id: 'title' });
      title.x = 24;
      window.titleNode = title;
      window.buttonNode = game.button('Play', { x: 230, y: 215 }, () => {});
      game.button('Behind', { x: 95, y: 299, width: 120 }, () => { window.leakedTap = true; });
      window.counter = game.text('Lives', { x: 150, y: 55 });
      wing.ui.button('Help', { x: 440, y: 210 }, () => {});
      if (mode3d) wing.tag(game.box(1, 1, 1, 0xff0000), { id: 'cube' });
      game.text('Map', { x: 25, y: 320, layer: game.world });
      const hidden = game.sprite(undefined, game.ui);
      hidden.visible = false;
      game.text('Hidden', { layer: hidden });
    }
    wing.scenes.register('intro', { label: 'Intro', setup: screen });
    wing.scenes.register('menu', { label: 'Menu', setup: screen });
    wing.scenes.register('deferred', { label: 'Deferred', setup() {
      game.after(0, () => game.text('Deferred title', { x: 120, y: 44 }));
    } });
    wing.scenes.register('hidden', { setup() {
      game.after(0, () => {
        const text = game.text('Async title', { x: 115, y: 55 });
        text.visible = false;
        window.hiddenCount=(window.hiddenCount||0)+1;
        setTimeout(() => { text.visible = true; }, 120);
      });
    } });
    await wing.scenes.start('intro', game);
  },
  update(dt, game) {
    // Bound the real work even when the preview never yields. No clock or frame hooks.
    if (slow && window.slowFrames > 0) {
      window.slowFrames--;
      const until = performance.now() + 100;
      while (performance.now() < until) {}
    }
    if (!window.steps++) game.text('dynamic', { x: 10, y: 290 });
    if (!window.counter?.isDisposed) window.counter.text = 'Live counter';
  }
});`;

async function bridge(t, modular = false) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-stage-'));
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'retro-game');
  let browser, app;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        fs.rmSync(home, { recursive: true, force: true });
      }
    }
  });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), '{"id":"retro-game","title":"Game","mode":"2d","revision":1}');
  if (modular) {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
    fs.writeFileSync(
      path.join(dir, 'src/main.ts'),
      `import { wingPlay } from '@egret/wing/runtime';
      await wingPlay({
        width:640,height:360,pauseButton:false,
        async setup(game, wing) {
          wing.scenes.register('intro',{label:'Intro'});
          wing.scenes.register('menu',{label:'Menu'});
          await wing.scenes.start('intro',game);
        }
      });`
    );
  } else fs.writeFileSync(path.join(dir, 'game.mjs'), fixture);
  fs.writeFileSync(path.join(dir, 'tuning.json'), '{"parameters":[]}');
  const save = layout => fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(layout));
  app = await createWingServer({ gamesRoot, homeDir: home, protectTemplates: false, port: 0 });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(START_MS);
  await page.goto(app.url + '/api/bootstrap');
  await page.setContent('<iframe width="820" height="420"></iframe>');
  const stage = previewOrigin + '/stage.html?project=retro-game';
  const load = async (query = '&retro=1&draft=1') => {
    const loaded = await page.evaluate(
      ({ url, ms }) =>
        new Promise(resolve => {
          const iframe = document.querySelector('iframe');
          const timeout = setTimeout(() => resolve({ type: 'timeout', message: 'Stage did not start' }), ms);
          function receive(event) {
            const msg = event.data;
            if (event.source !== iframe.contentWindow || !['ready', 'runtime-error'].includes(msg?.type)) return;
            window.removeEventListener('message', receive);
            clearTimeout(timeout);
            resolve(msg);
          }
          window.addEventListener('message', receive);
          iframe.src = url;
        }),
      { url: stage + query, ms: START_MS }
    );
    assert.equal(loaded.type, 'ready', loaded.message);
    return page.frames()[1];
  };
  let requestId = 0;
  const apply = async (layout, patch = {}) => {
    const response = await page.evaluate(
      ({ message, ms }) =>
        new Promise(resolve => {
          const target = document.querySelector('iframe').contentWindow;
          const timeout = setTimeout(() => resolve({ error: 'Layout did not arrive' }), ms);
          function receive(event) {
            if (
              event.source !== target ||
              event.data?.type !== 'retro-frame' ||
              event.data.requestId !== message.requestId
            )
              return;
            window.removeEventListener('message', receive);
            clearTimeout(timeout);
            resolve(event.data);
          }
          window.addEventListener('message', receive);
          target.postMessage(message, '*');
        }),
      {
        message: {
          target: 'egret-wing-stage',
          type: 'retro-apply',
          requestId: ++requestId,
          layout,
          playing: false,
          ...patch
        },
        ms: START_MS
      }
    );
    assert.equal(response.error, undefined);
    return response;
  };
  return { load, apply, save, page, home, url: app.url + '/api/projects/retro-game' };
}

test('a slow primary preview yields for its own template write and wakes on release or input', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, page } = await bridge(t);
  const frame = await load('&wingStage=primary&slow');
  const canvas = frame.locator('canvas:not([data-wing-overlay])').first();
  const write = (active, stage = 'primary') =>
    page.evaluate(
      message => {
        const iframe = document.querySelector('iframe');
        iframe.contentWindow.postMessage(message, new URL(iframe.src).origin);
      },
      { target: 'egret-wing-stage', type: 'template-write', stage, active }
    );
  const snapshot = () => frame.evaluate(() => window.__wingController.runtime.rawGame.browser.loop.snapshot());
  const waitForDraw = ({ frames }) =>
    frame.waitForFunction(n => window.__wingController.runtime.rawGame.browser.loop.snapshot().frames > n, frames);
  const startLoad = () =>
    frame.evaluate(() => {
      window.slowFrames = 16;
      return window.steps;
    });
  async function yieldPreview() {
    await startLoad();
    await write(true);
    await frame.waitForFunction(() => window.__wingController.runtime.rawGame.browser.loop.state === 'idle', null, {
      polling: 50
    });
    return snapshot();
  }

  await frame.waitForFunction(() => window.steps > 0);
  const initial = await startLoad();
  await write(true, 'previous');
  // A message from the game itself cannot stand in for the parent, even with the right stage.
  await frame.evaluate(() => {
    window.postMessage(
      { target: 'egret-wing-stage', type: 'template-write', stage: 'primary', active: true },
      location.origin
    );
  });
  await frame.waitForFunction(n => window.steps >= n + 9, initial);
  const held = await yieldPreview();
  // With the cover of the start still in it, this picture would differ from the later one whatever the canvas shows.
  await frame.locator('#egret-boot-splash').waitFor({ state: 'detached' });
  const before = await canvas.screenshot();
  const stopped = await frame.evaluate(() => {
    window.slowFrames = 0;
    window.titleNode.visible = false;
    return window.steps;
  });
  await write(false, 'previous');
  await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.deepEqual(await snapshot(), held);

  await write(false);
  await frame.waitForFunction(n => window.steps > n, stopped);
  await waitForDraw(held);
  assert.ok((await snapshot()).steps > held.steps);
  assert.ok(!before.equals(await canvas.screenshot()), 'the newly edited scene must reach the canvas');

  const again = await yieldPreview();
  // A pause chosen by the game belongs to it, even when the player wakes the preview early.
  await frame.evaluate(() => window.__wingController.runtime.rawGame.pause());
  await canvas.click({ position: { x: 10, y: 10 } });
  await waitForDraw(again);
  await write(false);
  assert.equal(await frame.evaluate(() => window.__wingController.runtime.rawGame.paused), true);
});

test('a slow main 2D preview yields under a blocking editor and resumes its own loop on uncover', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, page } = await bridge(t);
  const frame = await load('&wingStage=primary&slow');
  await frame.waitForFunction(() => window.steps > 0);
  const cover = (visible, stage = 'primary') =>
    page.evaluate(
      message => {
        const iframe = document.querySelector('iframe');
        iframe.contentWindow.postMessage(message, new URL(iframe.src).origin);
      },
      { target: 'egret-wing-stage', type: 'editor-cover', stage, visible }
    );
  const before = await frame.evaluate(() => {
    window.slowFrames = 16;
    return window.steps;
  });
  await cover(true);
  await frame.waitForFunction(() => window.__wingController.runtime.rawGame.browser.loop.state === 'idle', null, {
    polling: 50
  });
  const held = await frame.evaluate(() => {
    window.slowFrames = 0;
    return window.steps;
  });
  assert.ok(held > before);
  await cover(false, 'previous');
  await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await frame.evaluate(() => window.steps), held);
  await cover(false);
  await frame.waitForFunction(n => window.steps > n, held);
  assert.equal(await frame.evaluate(() => window.__wingController.runtime.pausedByStudio), false);
});

test('only the current main 3D view yields and a covered capture includes fresh world pixels', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, page } = await bridge(t);
  const frame = await load('&wingStage=live&mode3d');
  const cover = (visible, stage = 'live') =>
    page.evaluate(
      message => {
        const iframe = document.querySelector('iframe');
        iframe.contentWindow.postMessage(message, new URL(iframe.src).origin);
      },
      { target: 'egret-wing-stage', type: 'editor-cover', stage, visible }
    );
  await frame.waitForFunction(() => window.steps > 1);
  await cover(true, 'old');
  const read = (busyMs = 0) =>
    frame.evaluate(async busyMs => {
      const ctrl = window.__wingController;
      const app = ctrl.runtime.rawGame.app;
      await new Promise(resolve =>
        requestAnimationFrame(started => {
          while (performance.now() - started < busyMs);
          resolve();
        })
      );
      const before = app.renderer.info.frame;
      const image = await ctrl.captureStage(160, 90);
      const pixels = image.getContext('2d').getImageData(0, 0, 160, 90).data;
      // The fixture's cube is red and central. The transparent HUD's label
      // is well outside the sample region.
      let red = 0;
      for (let y = 36; y < 54; y++)
        for (let x = 71; x < 89; x++) {
          const at = (y * 160 + x) * 4;
          if (pixels[at] > 70 && pixels[at] > pixels[at + 1] * 1.6 && pixels[at] > pixels[at + 2] * 1.6) red++;
        }
      return { red, frames: app.renderer.info.frame - before };
    }, busyMs);
  await frame.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await frame.evaluate(() => window.__wingController.runtime.rawGame.app.view.paused), false);
  const initial = await read();
  assert.ok(initial.red > 0);
  // The world sits out the frame after so long a one, where the interface is drawn alone.
  const late = await read(400);
  assert.ok(late.red > 0);
  // A game may hold its world still itself, and a picture draws nothing over what its player sees.
  const app = await frame.evaluateHandle(() => window.__wingController.runtime.rawGame.app);
  await app.evaluate(app => void (app.view.paused = true));
  assert.equal((await read()).frames, 0);
  await app.evaluate(app => void (app.view.paused = false));
  // One whose loop has stopped cannot be told from one that sits out a late frame, which may come here as well.
  await app.evaluate(app => app.stop());
  let drawn;
  for (let tries = 0; tries < 20 && drawn !== 0; tries++) drawn = (await read()).frames;
  assert.equal(drawn, 0);
  await app.evaluate(app => app.start());
  await cover(true);
  await frame.waitForFunction(() => window.__wingController.runtime.rawGame.app.view.paused);
  const captured = await read();
  assert.ok(captured.frames > 0 && captured.red > 0);
  await frame.waitForFunction(() => window.__wingController.runtime.rawGame.app.view.paused);
  await cover(false);
  await frame.waitForFunction(() => !window.__wingController.runtime.rawGame.app.view.paused);
  for (const query of ['&wingStage=live&custom', '&wingStage=live&timing', '&wingStage=live&draft=1', '']) {
    const other = await load('&mode3d' + query);
    await cover(true);
    await other.waitForFunction(() => window.steps > 2);
    assert.equal(await other.evaluate(() => window.__wingController.runtime.rawGame.app.view.paused), false);
  }
});

test('a slow main 3D game rests as a whole for as long as it is said to be covered', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, page } = await bridge(t);
  // A stage that hears nothing more takes its game up again after twenty seconds. Here the test says when they are over.
  await page.addInitScript(() => {
    const { setTimeout: later, clearTimeout: forget } = window;
    window.waits = new Map();
    let last = 0;
    window.setTimeout = (work, ms, ...rest) => {
      if (ms !== 20000) return later(work, ms, ...rest);
      window.waits.set(--last, work);
      return last;
    };
    window.clearTimeout = id => void (window.waits.delete(id) || forget(id));
  });
  const frame = await load('&wingStage=live&mode3d&slow');
  const tell = message =>
    page.evaluate(
      message => {
        const iframe = document.querySelector('iframe');
        iframe.contentWindow.postMessage(message, new URL(iframe.src).origin);
      },
      { target: 'egret-wing-stage', ...message }
    );
  const cover = visible => tell({ type: 'editor-cover', stage: 'live', visible });
  const now = () =>
    frame.evaluate(() => {
      const { app, browser } = window.__wingController.runtime.rawGame;
      return { loop: browser.loop.state, world: app.view.paused, steps: window.steps };
    });
  const atRest = async () => {
    await frame.waitForFunction(() => window.__wingController.runtime.rawGame.browser.loop.state === 'idle', null, {
      polling: 50
    });
    return now();
  };
  const rest = async () => {
    await frame.evaluate(() => {
      window.slowFrames = 60;
    });
    await cover(true);
    return atRest();
  };
  await frame.waitForFunction(() => window.steps > 1);
  // Its world alone would leave the canvas over it, which is drawn in every frame.
  const held = await rest();
  assert.equal(held.world, true);
  // Its twenty seconds begin anew each time it hears so, and it draws nothing for that.
  for (let said = 0; said < 3; said++) {
    const [wait] = await frame.evaluate(() => [...window.waits.keys()]);
    await cover(true);
    await frame.waitForFunction(wait => window.waits.size === 1 && !window.waits.has(wait), wait);
  }
  assert.deepEqual(await now(), held);
  // What it is told to do meanwhile, such as to take in a new model, may need frames. It rests again once that is done.
  await frame.evaluate(() => {
    const ctrl = window.__wingController;
    window.slowFrames = 60;
    ctrl.resetLayout = async () => {
      await new Promise(done => setTimeout(done, 1500));
      window.loopThen = ctrl.runtime.rawGame.browser.loop.state;
    };
  });
  await tell({ type: 'reset-layout' });
  await frame.waitForFunction(() => window.loopThen);
  assert.equal(await frame.evaluate(() => window.loopThen), 'running');
  const again = await atRest();
  // A note is written about a game that goes on, so its world alone rests. The dialog after it stops the whole again.
  await frame.evaluate(() => {
    window.slowFrames = 60;
  });
  await tell({ type: 'editor-cover', stage: 'live', visible: true, playing: true });
  // More than a second of slow frames, twice as long as the stage looks at them.
  await frame.waitForFunction(steps => window.steps > steps + 12, again.steps);
  const noted = await now();
  assert.deepEqual([noted.loop, noted.world], ['running', true]);
  await cover(true);
  await atRest();
  await cover(false);
  await frame.waitForFunction(
    steps => window.steps > steps && !window.__wingController.runtime.rawGame.app.view.paused,
    again.steps
  );
  // With nobody left to say so, the game goes on beneath what covers it.
  const left = await rest();
  await frame.evaluate(() => {
    for (const over of window.waits.values()) over();
  });
  await frame.waitForFunction(steps => window.steps > steps, left.steps);
  assert.equal((await now()).loop, 'running');
});

test('a stage starts its game once it knows how large it is, and tells a tall phone from a wide one', {
  skip
}, async t => {
  const { load, page } = await bridge(t);
  // In a process of its own a page may run its first scripts before it hears its size, and reads none until then.
  await page.addInitScript(() => {
    if (window === window.top) return;
    const names = ['innerWidth', 'innerHeight'];
    const real = names.map(name => Object.getOwnPropertyDescriptor(window, name));
    for (const name of names) Object.defineProperty(window, name, { configurable: true, get: () => 0 });
    setTimeout(() => {
      names.forEach((name, at) => Object.defineProperty(window, name, real[at]));
      window.dispatchEvent(new Event('resize'));
    }, 400);
    let controller;
    Object.defineProperty(window, '__wingController', {
      configurable: true,
      get: () => controller,
      set(made) {
        window.madeAt ??= innerWidth + ' × ' + innerHeight;
        controller = made;
      }
    });
  });
  await page.evaluate(() => Object.assign(document.querySelector('iframe'), { width: 360, height: 640 }));
  const frame = await load('&preview=wechat');
  assert.deepEqual(
    await frame.evaluate(() => [window.madeAt, window.__WING_SAFE_INSETS__.top, window.__WING_WEAPP_CAPSULE__.right]),
    ['360 × 640', 44, 348]
  );
});

test('a missing editor adapter leaves the live game running', { skip }, async t => {
  const { load, page } = await bridge(t);
  let requested = false;
  await page.route('**/runtime/editor-preview-3d.mjs', route => {
    requested = true;
    return route.abort();
  });
  const frame = await load('&wingStage=live&mode3d');
  await frame.waitForFunction(() => window.__wingController.runtime.rawGame.app.renderer.info.frame > 2);
  assert.ok(requested);
});

test('a static Retro layout redraws edits and captures, preserving play and custom frame policies', {
  skip
}, async t => {
  const { load, apply } = await bridge(t);
  const frame = await load();
  const card = { id: 'card', kind: 'panel', width: 200, height: 80, x: 330, y: 160 };
  const draft = color => ({ uiWidgets: [{ ...card, color }] });
  await apply(draft('#112233'));
  const initial = await retainedFrame(frame);
  const changed = draft('#7744cc');
  await apply(changed);
  // Measure the edit before requesting a picture, which itself needs another draw.
  const edited = await retainedFrame(frame);
  assert.ok(edited > initial);
  const { picture } = await apply(changed, { captureId: 'card' });
  assert.match(picture, /^data:image\/png;base64,/);
  const { width, height, rgba } = decodePngToRgba(Buffer.from(picture.split(',')[1], 'base64'));
  const center = 4 * (Math.floor(height / 2) * width + Math.floor(width / 2));
  assert.deepEqual([...rgba.slice(center, center + 4)], [119, 68, 204, 255]);
  assert.ok((await retainedFrame(frame)) > edited);
  const continuous = async stage => {
    const drawn = await stage.evaluate(async () => {
      const { loop } = window.__wingController.runtime.rawGame.browser;
      const start = loop.snapshot().frames;
      for (let i = 0; i < 12 && loop.snapshot().frames < start + 4; i++)
        await new Promise(resolve => requestAnimationFrame(resolve));
      return loop.snapshot().frames - start;
    });
    assert.ok(drawn >= 4, 'play and explicit rendering must continue drawing a static scene');
  };
  await apply(changed, { playing: true });
  await frame.waitForFunction(() => window.steps > 3);
  await continuous(frame);
  await apply(changed);
  await retainedFrame(frame);
  for (const query of ['continuous', 'custom', 'timing', 'resume=1'])
    await continuous(await load('&retro=1&draft=1&' + query));
});

test('the isolated layout frame edits a paused game, restores setup, and reopens the same UI in play', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, apply, save } = await bridge(t);
  const panel = { id: 'card', kind: 'panel', width: 250, height: 90, color: '#112233', x: 455, y: 92 };
  const label = { id: 'caption', kind: 'label', text: 'Draft', color: '#decaf0', fontSize: 23, x: 455, y: 92 };
  const title = { x: 41, y: 20, scaleX: 1.5, scaleY: 1.1, text: 'After', color: '#123456', fontSize: 18 };
  const saved = { overrides: { 'intro:title': title }, uiWidgets: [panel, label] };
  save(saved);
  const frame = await load();
  const find = (result, id) => result.boxes.find(box => box.id === id);
  await frame.evaluate(() => {
    localStorage.setItem('retro-test', 'draft');
    sessionStorage.setItem('retro-test', 'draft');
    // A sibling or the game itself cannot speak for the editor.
    window.postMessage(
      { target: 'egret-wing-stage', type: 'retro-apply', requestId: 99, playing: true, layout: {} },
      '*'
    );
  });
  const first = await apply(saved);
  assert.deepEqual([first.designWidth, first.designHeight, first.currentScene], [640, 360, 'intro']);
  assert.deepEqual(
    first.scenes.map(s => s.id),
    ['intro', 'menu', 'deferred', 'hidden']
  );
  assert.ok(first.rect.left > 0);
  const heading = find(first, 'title');
  for (const [key, value] of Object.entries(title)) assert.equal(heading.props[key], value);
  assert.equal(heading.props.parentScaleX, 1.5);
  assert.equal(heading.props.parentScaleY, 2);
  assert.equal(
    first.boxes.some(box => box.props.text === 'Hidden'),
    false
  );
  assert.equal(
    first.boxes.some(box => box.kind === 'sprite' && box.editable),
    false
  );
  assert.equal(first.boxes.find(box => box.props.text === 'Help').editable, true);
  assert.equal(find(first, 'caption').props.color, '#decaf0');
  assert.equal(find(first, 'caption').props.fontSize, 23);
  assert.ok(Math.abs(find(first, 'card').width - (250 * first.rect.width) / 640) < 0.01);
  assert.equal(
    await frame.evaluate(() => window.__wingController.runtime.isPointerConsumedByUi({ x: 455, y: 92 })),
    false
  );
  assert.deepEqual(
    await frame.evaluate(() => [window.starts, window.steps, window.__wingController.runtime.rawGame.paused]),
    [1, 0, true]
  );

  const moved = await apply({ ...saved, uiWidgets: [panel, { ...label, scale: 0.5, x: 72, y: 170 }] });
  assert.equal(find(moved, 'caption').props.x, 72);
  assert.equal(find(moved, 'caption').props.scaleX, 0.5);
  assert.equal(first.boxes.find(box => box.props.text === 'Map').editable, true);
  const empty = await apply({ overrides: { 'intro:title': { text: '' } } });
  assert.equal(find(empty, 'title').props.text, '');
  const original = await apply({});
  assert.equal(find(original, 'caption'), undefined);
  assert.equal(find(original, 'card'), undefined);
  const reset = find(original, 'title').props;
  assert.deepEqual(
    [reset.text, reset.x, reset.y, reset.color, reset.fontSize, reset.scaleX, reset.scaleY],
    ['Before', 24, 8, '#ff3322', 16, 1, 1]
  );
  const play = original.boxes.find(box => box.props.text === 'Play');
  assert.ok(play.editable && play.signature);
  assert.ok(Math.abs(play.cx - (230 * first.rect.width) / 640) < 0.01);
  const buttonKey = 'intro:' + play.id;
  const stale = await apply({ overrides: { [buttonKey]: { signature: 'different words', text: 'Lost' } } });
  assert.equal(find(stale, play.id).props.text, 'Play');
  saved.overrides[buttonKey] = { signature: play.signature, text: 'Start', x: 245, fontSize: 17, color: '#112233' };
  const changed = await apply(saved);
  assert.equal(find(changed, play.id).props.text, 'Start');
  assert.equal(find(changed, 'title').props.text, 'After');
  assert.equal(await frame.evaluate(() => window.starts), 1);

  const menu = await apply(saved, { sceneId: 'menu' });
  assert.equal(menu.currentScene, 'menu');
  assert.equal(find(menu, 'title').props.text, 'Before');
  assert.equal(find(menu, play.id).props.text, 'Play');
  await apply(saved, { sceneId: 'menu' });
  assert.equal(await frame.evaluate(() => window.starts), 2);
  const later = await apply(saved, { sceneId: 'deferred' });
  assert.equal(later.boxes.find(b => b.props.text === 'Deferred title').editable, true);
  const back = await apply(saved, { sceneId: 'intro', playing: true });
  assert.equal(find(back, play.id).props.text, 'Start');
  await frame.waitForFunction(() => window.steps > 1);
  assert.equal(
    await frame.evaluate(() => window.__wingController.runtime.isPointerConsumedByUi({ x: 455, y: 92 })),
    false
  );
  const paused = await apply(saved);
  assert.equal(paused.boxes.find(box => box.props.text === 'dynamic').editable, false);
  assert.equal(paused.boxes.find(box => box.props.text === 'Live counter').editable, false);
  assert.equal(await frame.evaluate(() => window.__wingController.runtime.rawGame.paused), true);
  const popup = {
    id: 'gift',
    kind: 'popup-panel',
    text: 'Chest',
    backgroundColor: '#123456',
    color: '#aaeeff',
    fontSize: 19,
    bodyText: 'The team sent a card',
    buttonText: 'Thanks',
    action: 'close-popup',
    initialHidden: true
  };
  const open = { id: 'open', kind: 'scale9-btn', text: 'Read', anchor: 'free', x: 510, y: 305, action: 'open-popup' };
  const modal = { ...saved, uiWidgets: [open, popup] };
  const withGift = await apply(modal);
  assert.equal(find(withGift, 'gift').color, '#123456');
  assert.equal(find(withGift, 'gift').uiSpec.fontSize, 19);
  const playing = await apply(modal, { playing: true });
  assert.equal(find(playing, 'gift'), undefined);
  const canvas = frame.locator('canvas:not([data-wing-overlay])').first();
  const click = box => canvas.click({ position: { x: box.cx, y: box.cy } });
  await click(find(playing, 'open'));
  await frame.waitForFunction(() => window.__wingController.getEntityScreenBoxes().some(b => b.id === 'gift'));
  await click(find(withGift, 'gift'));
  await frame.waitForFunction(() => !window.__wingController.getEntityScreenBoxes().some(b => b.id === 'gift'));
  assert.equal(await frame.evaluate(() => window.__wingController.wing.save.get('coins', 100)), 100);
  const missing = await apply({ ...saved, uiWidgets: [open] }, { playing: true });
  const steps = await frame.evaluate(() => window.steps);
  await click(find(missing, 'open'));
  await frame.waitForFunction(last => window.steps > last + 2, steps);
  assert.equal(await frame.evaluate(() => window.__wingController.wing.save.get('coins', 100)), 100);
  assert.equal(find(await apply(modal), 'gift').editable, true);

  save(saved);
  const normal = await load('');
  await normal.waitForFunction(() => window.steps > 1);
  assert.deepEqual(
    await normal.evaluate(() => [localStorage.getItem('retro-test'), sessionStorage.getItem('retro-test')]),
    [null, null]
  );
  const live = await normal.evaluate(() => {
    const ctrl = window.__wingController;
    return {
      title: window.titleNode.text,
      button: window.buttonNode.label.text,
      x: window.buttonNode.x,
      color: window.buttonNode.label.color,
      editing: Boolean(ctrl.applyRetroLayout),
      widgets: ctrl
        .getEntityScreenBoxes()
        .filter(box => box.isUiWidget)
        .map(box => box.id)
    };
  });
  assert.deepEqual(live, {
    title: 'After',
    button: 'Start',
    x: 245,
    color: 0x112233,
    editing: false,
    widgets: ['card', 'caption']
  });
});

test('a 3D game exposes its UI only and mounts saved controls on an ordinary boot', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, apply, save } = await bridge(t);
  const saved = {
    overrides: { 'intro:title': { text: 'Overlay' }, 'intro:cube': { x: 666 } },
    uiWidgets: [{ id: 'label', kind: 'label', x: 115, y: 284, text: 'HUD' }]
  };
  save(saved);
  await load('&retro=1&draft=1&mode3d');
  const { boxes } = await apply(saved);
  assert.equal(
    boxes.some(b => b.id === 'cube' || b.props.text === 'Map'),
    false
  );
  assert.equal(boxes.find(b => b.id === 'title').props.text, 'Overlay');
  assert.equal(boxes.find(b => b.id === 'label').props.text, 'HUD');
  const play = await load('&mode3d');
  await play.waitForFunction(() => window.steps > 1);
  assert.equal(await play.evaluate(() => window.titleNode.text), 'Overlay');
  assert.equal(
    await play.evaluate(() => window.__wingController.getEntityScreenBoxes().some(b => b.id === 'label')),
    true
  );
  // A helper that tags what others made says where they made it.
  assert.equal(
    await play.evaluate(() => {
      const editor = window.__wingController;
      editor.wing.tag(window.titleNode, { id: 'title', source: 'src/home/HomeScene.ts:50' });
      return editor.getEntityScreenBoxes().find(b => b.id === 'title').source;
    }),
    'src/home/HomeScene.ts:50'
  );
});

test('first frame waits for visible controls and restoring live text keeps its current value', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, apply } = await bridge(t);
  const frame = await load();
  await apply({}, { sceneId: 'hidden' });
  // The second request follows a frame that registered the entities while their art was loading.
  await apply({}, { sceneId: 'intro' });
  await frame.evaluate(() => window.__wingController.wing.scenes.goto('hidden'));
  await frame.waitForFunction(() => window.hiddenCount === 2);
  const presented = await apply({});
  assert.ok(presented.boxes.find(b => b.props.text === 'Async title')?.editable);
  const original = await apply({}, { sceneId: 'intro' });
  const counter = original.boxes.find(b => b.props.text === 'Lives');
  const layout = {
    overrides: {
      ['intro:' + counter.id]: { signature: counter.signature, text: 'Modified', x: 111, color: '#112233' }
    }
  };
  await apply(layout, { playing: true });
  await frame.waitForFunction(() => window.steps > 1);
  const stopped = await apply(layout);
  const reading = stopped.boxes.find(b => b.id === counter.id);
  assert.equal(reading.editable, false);
  assert.equal(reading.dynamic, true);
  const reset = (await apply({})).boxes.find(b => b.id === counter.id);
  assert.equal(reset.props.text, 'Live counter');
  assert.equal(reset.props.x, counter.props.x);
  assert.equal(reset.props.color, counter.props.color);
});

test('layout-only visibility, a selected popup, live data and UI actions survive the stage bridge', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, apply, save } = await bridge(t);
  const button = {
    id: 'show',
    kind: 'scale9-btn',
    text: 'Open',
    anchor: 'free',
    x: 95,
    y: 299,
    action: 'open-popup',
    scale: 0.75,
    popupId: 'second'
  };
  const popup = { id: 'first', kind: 'popup-panel', text: 'Gift', initialHidden: true, action: 'close-popup' };
  const label = {
    id: 'score',
    kind: 'label',
    text: 'Score {value}',
    dataSource: 'state',
    dataKey: 'score',
    anchor: 'bottom-center-safe',
    height: 24
  };
  const modal = { uiWidgets: [button, popup, { ...popup, id: 'second', text: 'Mail' }, label] };
  const frame = await load();
  const find = (result, id) => result.boxes.find(b => b.id === id);
  const preview = await apply(modal, { hidden: ['first'] });
  assert.equal(
    await frame.evaluate(() => window.__wingController.getEntityScreenBoxes().some(b => b.id === 'first')),
    false
  );
  assert.equal(find(preview, 'second').props.text, 'Mail');
  assert.equal(find(preview, 'score').props.x, 320);
  assert.equal(find(preview, 'score').props.y, 330);
  assert.equal(preview.picture, undefined);
  const crop = await apply(modal, { captureId: 'second' });
  assert.match(crop.picture, /^data:image\/png;base64,/);
  const canvas = frame.locator('canvas:not([data-wing-overlay])').first();
  const click = box => canvas.click({ position: { x: box.cx, y: box.cy } });
  await frame.evaluate(() => window.__wingController.wing.state({ score: 12 }));
  const playing = await apply(modal, { playing: true });
  await frame.waitForFunction(
    () =>
      window.__wingController.runtime.rawGame.ui.getChildAt(0) &&
      Array.from({ length: window.__wingController.runtime.rawGame.ui.numChildren }, (_, i) =>
        window.__wingController.runtime.rawGame.ui.getChildAt(i)
      ).some(n => n.__wingEntityId === 'score' && n.getChildAt(1).text === 'Score 12')
  );
  await click(find(playing, 'show'));
  assert.equal(await frame.evaluate(() => !!window.leakedTap), false);
  await frame.waitForFunction(() => window.__wingController.getEntityScreenBoxes().some(b => b.id === 'second'));
  assert.equal(
    await frame.evaluate(() => window.__wingController.getEntityScreenBoxes().some(b => b.id === 'first')),
    false
  );
  await click(find(preview, 'second'));
  const clickedAt = await frame.evaluate(() => window.steps);
  await frame.waitForFunction(n => window.steps > n + 20, clickedAt);
  const afterOpen = await apply(modal, { playing: true });
  assert.equal(find(afterOpen, 'show').props.scaleX, 0.75);
  await frame.waitForFunction(() => !window.__wingController.getEntityScreenBoxes().some(b => b.id === 'second'));
  await frame.evaluate(() => {
    const w = window.__wingController.wing;
    w.onUiEvent('read', event => (window.read = event), { signal: w.scenes.scope.signal });
  });
  const events = await apply(
    { uiWidgets: [{ ...button, action: 'emit-event', eventName: 'read' }] },
    { playing: true }
  );
  await click(find(events, 'show'));
  await frame.waitForFunction(() => window.read);
  assert.deepEqual(await frame.evaluate(() => window.read), { widgetId: 'show', sceneId: 'intro' });
  const toMenu = { uiWidgets: [{ ...button, action: 'goto-scene', sceneTarget: 'menu' }] };
  const router = await apply(toMenu, { playing: true });
  await click(find(router, 'show'));
  await frame.waitForFunction(() => window.__wingController.wing.scenes.current === 'menu');
  save(modal);
  const normal = await load('');
  await normal.waitForFunction(() => window.steps > 1);
  await normal
    .locator('canvas:not([data-wing-overlay])')
    .first()
    .click({ position: { x: find(playing, 'show').cx, y: find(playing, 'show').cy } });
  await normal.waitForFunction(() => window.__wingController.getEntityScreenBoxes().some(b => b.id === 'second'));
});

test('two independently wired popups keep their targets through save, scene changes, restart and offline HTML', {
  skip,
  timeout: TEST_MS
}, async t => {
  const { load, apply, page, home, url } = await bridge(t, true);
  const popup = (id, text) => ({
    id,
    kind: 'popup-panel',
    sceneId: 'intro',
    text,
    bodyText: text + ' details',
    buttonText: 'Close ' + id,
    initialHidden: true,
    action: 'close-popup'
  });
  const button = (id, x, action) => ({
    id,
    kind: 'scale9-btn',
    sceneId: 'intro',
    anchor: 'free',
    text: id,
    x,
    y: 295,
    width: 148,
    height: 44,
    action
  });
  const initial = {
    uiWidgets: [
      popup('first', 'First event'),
      popup('second', 'Event draft'),
      { ...button('A', 105, 'open-popup'), popupId: 'first' },
      { ...button('B', 320, 'open-popup'), popupId: 'first' },
      { ...button('Menu', 535, 'goto-scene'), sceneTarget: 'menu' },
      { ...button('Return', 320, 'goto-scene'), sceneTarget: 'intro', sceneId: 'menu' }
    ]
  };
  const project = await (await fetch(url)).json();
  const save = async (layout, baseLayout) => {
    const response = await fetch(url + '/layout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-wing-project-key': project.project.projectKey },
      body: JSON.stringify({ layout, baseLayout })
    });
    const saved = await response.json();
    assert.equal(response.status, 200, saved.error);
    return saved.layout;
  };
  const before = await save(initial, project.layout);
  const editor = await load();
  const edited = {
    ...before,
    uiWidgets: before.uiWidgets.map(w =>
      w.id === 'B' ? { ...w, popupId: 'second' } : w.id === 'second' ? { ...w, text: 'Second event' } : w
    )
  };
  const draft = await apply(edited);
  assert.equal(draft.boxes.find(b => b.id === 'second').props.text, 'Second event');
  const saved = await save(edited, before);
  assert.deepEqual(saved, edited);
  async function verify(frame) {
    const visible = () =>
      frame.evaluate(() =>
        window.__wingController
          .getEntityScreenBoxes()
          .filter(b => b.kind === 'ui-popup-panel')
          .map(b => b.uiSpec.text)
      );
    const click = async id => {
      const point = await frame.evaluate(id => {
        const ctrl = window.__wingController;
        const box = ctrl.getEntityScreenBoxes().find(b => b.id === id);
        const canvas = ctrl.runtime.rawGame.canvas.getBoundingClientRect();
        const offset =
          box.kind === 'ui-popup-panel'
            ? ((box.uiSpec.height / 2 - 25) * canvas.height) / ctrl.runtime.designHeight
            : 0;
        return { x: box.cx, y: box.cy + offset };
      }, id);
      await frame.locator('canvas:not([data-wing-overlay])').first().click({ position: point });
    };
    const waitFor = id =>
      frame.waitForFunction(name => window.__wingController?.getEntityScreenBoxes().some(b => b.id === name), id);
    async function cycle(trigger, id, title) {
      assert.deepEqual(await visible(), []);
      await click(trigger);
      await waitFor(id);
      assert.deepEqual(await visible(), [title]);
      await click(id);
      await frame.waitForFunction(
        () => !window.__wingController.getEntityScreenBoxes().some(b => b.kind === 'ui-popup-panel')
      );
      assert.deepEqual(await visible(), []);
    }
    await waitFor('B');
    await cycle('B', 'second', 'Second event');
    await cycle('A', 'first', 'First event');
    await click('Menu');
    await waitFor('Return');
    assert.deepEqual(await visible(), []);
    await click('Return');
    await waitFor('B');
    await cycle('B', 'second', 'Second event');
    assert.equal(await frame.evaluate(() => window.__wingController.wing.save.get('coins', 100)), 100);
  }
  await apply(edited, { playing: true });
  await verify(editor);
  await verify(await load(''));
  const result = await fetch(url + '/export/playable.html');
  assert.equal(result.status, 200);
  const file = path.join(home, 'playable.html');
  fs.writeFileSync(file, new Uint8Array(await result.arrayBuffer()));
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(file).href);
  await verify(page);
});
