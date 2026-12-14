// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';
const fixture = `import { wingPlay, wingPlay3d } from '/runtime/wing-sdk.mjs';
const mode3d = location.search.includes('mode3d');
await (mode3d ? wingPlay3d : wingPlay)({
  width: 640, height: 360, pauseButton: false,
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
    await wing.scenes.start('intro', game);
  },
  update(dt, game) {
    if (!window.steps++) game.text('dynamic', { x: 10, y: 290 });
    if (!window.counter?.isDisposed) window.counter.text = 'Live counter';
  }
});`;

async function bridge(t) {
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
  fs.writeFileSync(path.join(dir, 'game.mjs'), fixture);
  fs.writeFileSync(path.join(dir, 'tuning.json'), '{"parameters":[]}');
  const save = layout => fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(layout));
  app = await createWingServer({ gamesRoot, homeDir: home, protectTemplates: false, port: 0 });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(app.url + '/api/bootstrap');
  await page.setContent('<iframe width="820" height="420"></iframe>');
  const stage = previewOrigin + '/stage.html?project=retro-game';
  const load = async (query = '&retro=1&draft=1') => {
    const loaded = await page.evaluate(
      url =>
        new Promise(resolve => {
          const iframe = document.querySelector('iframe');
          const timeout = setTimeout(() => resolve({ type: 'timeout', message: 'Stage did not start' }), 10000);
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
      stage + query
    );
    assert.equal(loaded.type, 'ready', loaded.message);
    return page.frames()[1];
  };
  let requestId = 0;
  const apply = async (layout, patch = {}) => {
    const response = await page.evaluate(
      message =>
        new Promise(resolve => {
          const target = document.querySelector('iframe').contentWindow;
          const timeout = setTimeout(() => resolve({ error: 'Layout did not arrive' }), 5000);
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
      { target: 'egret-wing-stage', type: 'retro-apply', requestId: ++requestId, layout, playing: false, ...patch }
    );
    assert.equal(response.error, undefined);
    return response;
  };
  return { load, apply, save };
}

test('the isolated layout frame edits a paused game, restores setup, and reopens the same UI in play', {
  skip,
  timeout: 45000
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
    ['intro', 'menu', 'deferred']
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
  timeout: 30000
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
});
