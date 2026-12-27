// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright-core';

const browserPath = process.env.WING_TEST_BROWSER_EXE;
// A local 7.6 single-file build made with --with studio,display. Keep the shipped bundle untouched.
const displayBundle = process.env.WING_TEST_DISPLAY_BUNDLE;
const vendor = new URL('../public/vendor/egret/egret2d.mjs', import.meta.url);
const sdk = new URL('../public/runtime/wing-sdk.mjs', import.meta.url);
const browserSkip = !browserPath && 'Set WING_TEST_BROWSER_EXE to run the studio in Chromium';
const displaySkip =
  browserSkip || (!displayBundle && 'Set WING_TEST_DISPLAY_BUNDLE to the 7.6 studio,display egret2d.mjs');
const widgets = [
  {
    id: 'front',
    kind: 'scale9-btn',
    width: 140,
    height: 56,
    x: 200,
    y: 100,
    anchor: 'free',
    text: 'Start',
    radius: 26,
    badge: '',
    zIndex: 3,
    action: 'emit-event',
    eventName: 'launch',
    pixelHit: true,
    renderTexture: true,
    observeDisplay: true
  },
  {
    id: 'back',
    kind: 'panel',
    x: 200,
    y: 100,
    width: 160,
    height: 68,
    anchor: 'free',
    zIndex: -1,
    cacheAsBitmap: true,
    pixelHit: true,
    renderTexture: true
  }
];

async function bridge(t, bundle, setup = '') {
  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    const js = body => route.fulfill({ contentType: 'text/javascript', body });
    if (path === '/runtime/wing-sdk.mjs') return js(readFileSync(sdk));
    if (path === '/vendor/egret/egret2d.mjs') return js(readFileSync(bundle));
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<body style="margin:0"><iframe src="/stage" width="640" height="360" style="border:0"></iframe>'
      });
    if (path === '/stage')
      return route.fulfill({
        contentType: 'text/html',
        body: `
      <body style="margin:0"><script type="module">
      import {wingPlay} from '/runtime/wing-sdk.mjs';
      import * as engineKit from '/vendor/egret/egret2d.mjs';
      window.__WING_INLINE_BOOT__ = { projectId:'display' };
      window.__WING_RETRO_STAGE__ = true;
      window.kit = engineKit;
      window.events = [];
      ${setup}
      window.game = await wingPlay({
        width:640, height:360, pixelRatio:1, pauseButton:false, renderMode:'continuous',
        setup(g, wing) {
          window.under = g.button('Under', { x:200, y:100, width:180, height:90 }, () => events.push('under'));
          wing.onUiEvent('launch', () => events.push('front'));
        }
      });
      </script>`
      });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://wing.test/');
  const frame = page.frames().find(item => item.url().endsWith('/stage'));
  await frame
    .waitForFunction(() => !!window.game, undefined, { timeout: 10000 })
    .catch(error => {
      throw new Error(errors.join('\n') || error.message);
    });
  const apply = async (uiWidgets, playing = false) => {
    const boxes = await frame.evaluate(
      async ({ uiWidgets, playing }) => {
        const next = await window.__wingController.applyRetroLayout({ layout: { uiWidgets }, playing });
        return structuredClone(next.boxes).filter(box => box.isUiWidget);
      },
      { uiWidgets, playing }
    );
    return Object.fromEntries(boxes.map(box => [box.id, box.display]));
  };
  return { frame, apply, page, errors };
}

for (const [name, bundle, skip] of [
  ['bundled', vendor, browserSkip],
  ['display', displayBundle, displaySkip]
]) {
  test(name + ' keeps an open popup above deeper siblings and resets list selections between playtests', {
    skip
  }, async t => {
    const { frame, apply, page, errors } = await bridge(t, bundle);
    const popup = {
      id: 'modal',
      kind: 'popup-panel',
      x: 200,
      y: 100,
      width: 230,
      height: 180,
      anchor: 'free',
      initialHidden: true,
      action: 'close-popup'
    };
    const button = {
      id: 'launch',
      kind: 'scale9-btn',
      x: 200,
      y: 100,
      width: 120,
      height: 60,
      anchor: 'free',
      zIndex: 99999,
      action: 'open-popup',
      popupId: 'modal'
    };
    const widgets = [popup, button];
    await apply(widgets);
    await apply(widgets, true);
    const waitForTop = id =>
      frame.waitForFunction(
        async id => {
          const state = await window.__wingController.applyRetroLayout({ inspectOnly: true });
          return state.boxes.filter(b => b.isUiWidget).at(-1)?.id === id;
        },
        id,
        { timeout: 5000 }
      );
    await page.mouse.click(200, 100);
    await waitForTop('modal');
    await page.mouse.click(200, 100);
    await waitForTop('launch');
    const reset = await apply(widgets, false);
    assert.deepEqual(Object.keys(reset), ['modal', 'launch']);
    if (bundle === displayBundle) assert.equal(reset.modal.zIndex.value, 0);
    const list = [
      {
        id: 'choices',
        kind: 'list',
        x: 200,
        y: 100,
        width: 180,
        height: 110,
        items: ['a', 'b', 'c', 'd'],
        rowHeight: 40
      }
    ];
    await apply(list, true);
    const waitForIndex = idx =>
      frame.waitForFunction(
        async idx => {
          const state = await window.__wingController.applyRetroLayout({ inspectOnly: true });
          return state.boxes.find(b => b.id === 'choices')?.props.selectedIndex === idx;
        },
        idx,
        { timeout: 5000 }
      );
    await page.mouse.click(200, 100);
    await waitForIndex(1);
    await apply(list, false);
    await waitForIndex(-1);
    await apply(list, true);
    await waitForIndex(-1);
    assert.deepEqual(errors, []);
  });
}

test('Wing preserves depth order and reports missing display support on the default bundle', {
  skip: browserSkip
}, async t => {
  const { apply, errors } = await bridge(t, vendor);
  const report = await apply(widgets);
  assert.deepEqual(Object.keys(report), ['back', 'front']);
  assert.equal(report.front.zIndex.state, 'fallback');
  assert.equal(report.front.zIndex.value, 3);
  for (const item of [
    report.front.pixelHit,
    report.front.renderTexture,
    report.front.observeDisplay,
    report.back.cacheAsBitmap
  ]) {
    assert.deepEqual(item, { available: false, state: 'unsupported', reason: 'display-module' });
  }
  assert.deepEqual(await apply([]), {});
  assert.deepEqual(errors, []);
});

test('Wing applies 7.6 display features to its own siblings and reads back actual pixels once', {
  skip: displaySkip
}, async t => {
  const { frame, apply, page, errors } = await bridge(t, displayBundle);
  const base = await frame.evaluate(() => game.ui.numChildren);
  const report = await apply(widgets);
  assert.deepEqual(Object.keys(report), ['back', 'front']);
  const { front, back } = report;
  assert.equal(front.zIndex.state, 'active');
  assert.equal(front.zIndex.value, 3);
  assert.equal(front.zIndex.index, 1);
  assert.equal(back.zIndex.value, -1);
  assert.equal(back.zIndex.index, 0);
  assert.deepEqual(front.observeDisplay.events, ['attached', 'addedToStage']);
  assert.equal(front.observeDisplay.count, 2);
  assert.equal(back.pixelHit.reason, 'button-only');
  assert.equal(front.pixelHit.state, 'ready', front.pixelHit.reason);
  assert.equal(front.pixelHit.bytes, 980);
  assert.equal(front.renderTexture.state, 'ready', front.renderTexture.reason);
  assert.equal(front.renderTexture.revision, 1);
  assert.equal(back.renderTexture.state, 'ready', back.renderTexture.reason);
  const sample = await frame.evaluate(async data => {
    const image = new Image();
    image.src = data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const alpha = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
    return [image.width, image.height, alpha(0, 0), alpha(70, 28)];
  }, front.renderTexture.picture);
  assert.deepEqual(sample, [140, 56, 0, 255]);
  const stats = () =>
    frame.evaluate(() => ({
      rootSorted: kit.getDrawOrderStatus(game.ui).enabled,
      active: kit.getPixelHitStats(game.browser.stage).active,
      reads: kit.getDisplayTextureStats(game.engine).readbacks,
      pending: kit.getDisplayTextureStats(game.engine).pendingWrites
    }));
  // The background bitmap cache also contributes to pendingWrites. It can still be baking after all three
  // inspector readbacks finish. Check both counters on the same frame after the first actual cache hit.
  await frame.waitForFunction(() => {
    const stats = kit.getDisplayTextureStats(game.engine);
    return stats.cacheHits > 0 && stats.pendingWrites === 0;
  });
  assert.deepEqual(await stats(), { rootSorted: false, active: 1, reads: 3, pending: 0 });
  const refreshed = await apply(widgets, true);
  assert.ok(refreshed.back.cacheAsBitmap.hits > 0);
  assert.ok(refreshed.back.cacheAsBitmap.rebuilds > 0);
  assert.equal((await stats()).reads, 3);
  const log = await frame.evaluate(async () => {
    const group = game.ui.getChildAt(game.ui.numChildren - 1);
    const front = kit.getDrawOrder(group).at(-1);
    for (let i = 0; i < 3; i++) {
      group.removeChild(front);
      group.addChild(front);
    }
    const result = await window.__wingController.applyRetroLayout({ inspectOnly: true });
    return result.boxes.find(item => item.id === 'front').display.observeDisplay;
  });
  assert.equal(log.count, 14);
  assert.deepEqual(log.events, Array(2).fill(['removedFromStage', 'detached', 'attached', 'addedToStage']).flat());
  assert.equal((await stats()).reads, 3);
  await page.mouse.click(131, 73);
  await frame.waitForFunction(() => events.length > 0);
  await page.mouse.click(200, 100);
  await frame.waitForFunction(() => events.length > 1);
  assert.deepEqual(await frame.evaluate(() => events), ['under', 'front']);
  const after = await apply([]);
  assert.deepEqual(after, {});
  assert.equal((await stats()).active, 0);
  assert.equal(await frame.evaluate(() => game.ui.numChildren), base);
  assert.deepEqual(errors, []);
});

test('a busy snapshot waits for the submitted frames before drawing and reads the pixels just once', {
  skip: displaySkip
}, async t => {
  // Keep the real host and render target. Model a queue that cannot admit another draw until its current
  // submissions finish even if the browser continues delivering animation frames.
  const { frame, apply, errors } = await bridge(
    t,
    displayBundle,
    `
    window.__WING_STANDALONE_EGRET__ = true;
    window.drained = false;
    window.Egret = { ...engineKit, createRenderTexture2D(...args) {
      const target = engineKit.createRenderTexture2D(...args);
      const host = game.browser.host;
      const status = host.getStatus.bind(host), idle = host.whenIdle.bind(host);
      host.getStatus = () => window.drained ? status() : { ...status(), pendingFrames: 2 };
      host.whenIdle = async () => { await idle(); window.drained = true; };
      return Object.create(target, { draw: { value: (...options) => {
        if (!window.drained) throw Object.assign(Error('busy'), {code: 'WEBGL2_BACKPRESSURE'});
        return target.draw(...options);
      }}});
    }};
  `
  );
  const { panel } = await apply([
    { id: 'panel', kind: 'panel', x: 150, y: 110, width: 50, height: 40, renderTexture: true }
  ]);
  assert.equal(panel.renderTexture.state, 'ready', panel.renderTexture.reason);
  assert.equal(await frame.evaluate(() => kit.getDisplayTextureStats(game.engine).readbacks), 1);
  assert.deepEqual(errors, []);
});

test('Wing limits 7.6 snapshots, rejects dynamic pixel masks and ignores results from a replaced draft', {
  skip: displaySkip
}, async t => {
  const { frame, apply, errors } = await bridge(t, displayBundle);
  const panels = Array.from({ length: 17 }, (_, index) => ({
    id: 'tile_' + index,
    kind: 'panel',
    x: 200,
    y: 180,
    width: 48,
    height: 32,
    renderTexture: true
  }));
  const report = await apply([
    ...panels,
    { ...widgets[0], renderTexture: false, dataKey: 'score', dataSource: 'state' }
  ]);
  assert.equal(report.front.pixelHit.reason, 'button-only');
  assert.equal(report.tile_0.renderTexture.state, 'ready', report.tile_0.renderTexture.reason);
  assert.equal(report.tile_16.renderTexture.reason, 'budget');
  const reads = () => frame.evaluate(() => kit.getDisplayTextureStats(game.engine).readbacks);
  assert.equal(await reads(), 16);
  await frame.evaluate(async widgets => {
    const apply = uiWidgets => window.__wingController.applyRetroLayout({ layout: { uiWidgets }, playing: false });
    const first = apply(widgets);
    await apply([]);
    await first;
  }, widgets);
  assert.equal(await reads(), 16);
  assert.equal(await frame.evaluate(() => kit.getPixelHitStats(game.browser.stage).active), 0);
  const large = await apply([{ ...panels[0], width: 600, height: 300 }]);
  assert.equal(large.tile_0.renderTexture.width, 384);
  assert.equal(large.tile_0.renderTexture.height, 192);
  assert.deepEqual(errors, []);
});
