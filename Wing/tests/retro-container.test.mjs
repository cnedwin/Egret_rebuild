// SPDX-License-Identifier: Apache-2.0
// The stage and the offline game must show and pick the same item after scrolling, scaling and reordering.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createWingServer } from '../server/index.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play in Chromium';
const fixture = `import { wingPlay } from '/runtime/wing-sdk.mjs';
await wingPlay({
  width: 640, height: 360, pauseButton: false,
  setup(game, wing) {
    window.taps = [];
    game.button('Behind', { x: 187.5, y: 182, width: 120 }, () => window.taps.push('leak'));
    wing.onUiEvent('choose', value => window.taps.push(value));
  }
});`;

const style = {
  strokeWidth: 2,
  strokeColor: '#112233',
  shadowColor: '#ffaa00',
  shadowBlur: 4,
  shadowX: -1,
  shadowY: 2
};
const button = (id, y, zIndex) => ({
  id,
  kind: 'scale9-btn',
  parentId: 'row',
  anchor: 'free',
  x: 0,
  y,
  width: 108,
  height: 36,
  text: id,
  badge: '',
  action: 'emit-event',
  eventName: 'choose',
  zIndex
});
// Children are intentionally written before their parents. Equal depths use file order.
const layout = {
  uiWidgets: [
    button('first', 0, 6),
    button('last', 0, 6),
    button('under', 0, -4),
    button('more', 80, 0),
    { id: 'row', kind: 'panel', parentId: 'window', anchor: 'free', x: 14, y: 40, width: 120, height: 40 },
    {
      id: 'window',
      kind: 'scroll',
      parentId: 'card',
      anchor: 'free',
      x: -8,
      y: 8,
      width: 184,
      height: 100,
      contentHeight: 300,
      scrollY: 40
    },
    {
      id: 'card',
      kind: 'skin',
      x: 180,
      y: 172,
      width: 260,
      height: 232,
      radius: 30,
      scale: 1.25,
      backgroundColor: '#804010'
    },
    {
      id: 'title',
      kind: 'label',
      parentId: 'card',
      anchor: 'free',
      x: 0,
      y: -80,
      text: 'Hello',
      ...style
    },
    {
      id: 'names',
      kind: 'list',
      x: 490,
      y: 168,
      width: 204,
      height: 120,
      rowHeight: 36,
      scrollY: 36,
      items: Array.from({ length: 40 }, (_, index) => 'Name ' + index),
      action: 'emit-event',
      eventName: 'choose',
      ...style
    }
  ]
};

const box = (frame, id) => frame.boxes.find(entry => entry.id === id);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.05, actual + ' vs ' + expected);

test('nested controls preserve their parent transforms, clipped picks and list gestures through offline export', {
  skip,
  timeout: 60000
}, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-container-'));
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'cards');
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
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), '{"id":"cards","title":"Cards","mode":"2d","revision":1}');
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
  fs.writeFileSync(path.join(dir, 'src/main.ts'), fixture.replace('/runtime/wing-sdk.mjs', '@egret/wing/runtime'));
  fs.writeFileSync(path.join(dir, 'tuning.json'), '{"parameters":[]}');
  fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(layout));
  app = await createWingServer({ gamesRoot, homeDir: home, protectTemplates: false, port: 0 });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(app.url + '/api/bootstrap');
  await page.setContent('<style>*{margin:0;border:0}</style><iframe width="640" height="360"></iframe>');
  await page.locator('iframe').evaluate((frame, url) => {
    frame.src = url;
  }, previewOrigin + '/stage.html?project=cards&retro=1&draft=1');
  const stage = page.frames()[1];
  await stage.waitForFunction(
    () => (window.__wingController?.runtime.rawGame?.canvas && window.taps) || window.__stageBootError
  );
  assert.equal(await stage.evaluate(() => window.__stageBootError || null), null);
  const apply = args => stage.evaluate(value => window.__wingController.applyRetroLayout(value), args);
  const inspect = () => apply({ inspectOnly: true });
  const edit = await apply({ layout, playing: false });
  assert.equal(edit.boxes.filter(b => b.isUiWidget).length, layout.uiWidgets.length);
  const last = box(edit, 'last');
  near(last.props.parentScaleX, 1.25);
  near(last.props.parentScaleY, 1.25);
  near(last.cx, 187.5);
  near(last.cy, 182);
  near(last.clip.left, 55);
  near(last.clip.top, 119.5);
  near(last.clip.height, 125);
  assert.equal(box(edit, 'window').props.maxScrollY, 200);
  assert.equal(box(edit, 'names').props.maxScrollY, 40 * 36 - 120);
  assert.deepEqual(
    edit.boxes.filter(b => b.uiSpec?.parentId === 'row').map(b => b.id),
    ['under', 'more', 'first', 'last']
  );
  assert.deepEqual(
    await stage.evaluate(() => {
      const { ui } = window.__wingController.runtime.rawGame;
      const nodes = [];
      function visit(node) {
        nodes.push(node);
        for (let i = 0; i < node.numChildren; i++) visit(node.getChildAt(i));
      }
      visit(ui);
      const label = nodes.find(n => n.text === 'Hello');
      const list = nodes.find(n => n.items?.length === 40);
      const skin = nodes.find(n => n.__wingEntityId === 'card').getChildAt(0);
      return [
        skin.area.width,
        skin.getChildAt(0).look.radius,
        skin.getChildAt(0).look.color,
        label.stroke,
        label.strokeColor,
        label.shadow.color,
        label.shadow.blur,
        label.shadow.offsetX,
        label.shadow.offsetY,
        list.numChildren < 12,
        nodes.some(n => n.text === 'Name 1' && n.stroke === 2)
      ];
    }),
    [260, 30, 0x804010, 2, 0x112233, 0xffaa00, 4, -1, 2, true, true]
  );
  const moved = await apply({
    layout: { uiWidgets: layout.uiWidgets.map(w => (w.id === 'card' ? { ...w, x: 220, scale: 1.5 } : w)) }
  });
  near(box(moved, 'last').cx, 229);
  // The fully scaled card plus its two six-unit margins now fills the screen.
  near(box(moved, 'last').cy, 192);
  near(box(moved, 'last').clip.height, 150);

  async function play(frame) {
    const result = () => frame.evaluate(() => window.taps);
    const read = id =>
      frame.evaluate(key => window.__wingController.getEntityScreenBoxes().find(b => b.id === key), id);
    const canvas = frame.locator('canvas:not([data-wing-overlay])').first();
    const click = (x, y) => canvas.click({ position: { x, y } });
    const wait = (id, y) =>
      frame.waitForFunction(
        ([key, at]) => window.__wingController.getEntityScreenBoxes().find(b => b.id === key)?.props.scrollY === at,
        [id, y]
      );
    const button = await read('last');
    const hidden = await read('more');
    assert.ok(hidden.top > hidden.clip.top + hidden.clip.height);
    await click(hidden.cx, hidden.cy);
    await click(button.cx, button.cy);
    await frame.waitForFunction(() => window.taps.length > 0);
    assert.deepEqual(await result(), [{ widgetId: 'last', sceneId: null }]);
    const list = await read('names');
    near(list.props.scrollY, 36);
    await click(list.cx, list.top + list.height * 0.15);
    await frame.waitForFunction(() => window.taps.length === 2);
    assert.deepEqual((await result())[1], { widgetId: 'names', sceneId: null, index: 1, item: 'Name 1' });
    assert.equal((await read('names')).props.selectedIndex, 1);
    const rect = await canvas.boundingBox();
    await page.mouse.move(rect.x + button.cx, rect.y + button.cy);
    await page.mouse.wheel(0, (80 * rect.height) / 360);
    await wait('window', 120);
    const revealed = await read('more');
    near(revealed.cy, button.cy);
    await click(revealed.cx, revealed.cy);
    await frame.waitForFunction(() => window.taps.length === 3);
    assert.equal((await result())[2].widgetId, 'more');
    await page.mouse.move(rect.x + list.cx, rect.y + list.cy + 30);
    await page.mouse.down();
    await page.mouse.move(rect.x + list.cx, rect.y + list.cy - 30, { steps: 8 });
    await page.mouse.up();
    await frame.waitForFunction(
      () => window.__wingController.getEntityScreenBoxes().find(b => b.id === 'names').props.scrollY > 36
    );
    assert.equal((await result()).length, 3);
    assert.equal((await read('names')).props.selectedIndex, 1);
  }

  await apply({ layout, playing: true });
  await play(stage);
  const live = await inspect();
  assert.equal(box(live, 'window').props.scrollY, 120);
  assert.equal(box(live, 'names').props.selectedIndex, 1);
  assert.equal(await stage.evaluate(() => window.__wingController.runtime.pausedByStudio), false);
  await stage.evaluate(() => {
    const ctrl = window.__wingController;
    ctrl.updateUiWidget('window', { scrollY: 2000 });
  });
  assert.equal(box(await inspect(), 'window').props.scrollY, 200);
  await stage.evaluate(() => window.__wingController.removeLevelProp('card'));
  assert.deepEqual(
    (await inspect()).boxes.filter(b => b.isUiWidget).map(b => b.id),
    ['names']
  );
  assert.deepEqual(await stage.evaluate(() => window.__wingController.getLayout().uiWidgets.map(w => w.id)), ['names']);

  // An imported draft can bypass save-time validation. No broken link should create a root control.
  const branch = Array.from({ length: 9 }, (_, i) => ({
    id: 'p' + i,
    kind: 'panel',
    ...(i > 0 && { parentId: 'p' + (i - 1) })
  }));
  const bad = await apply({
    layout: {
      uiWidgets: [
        ...branch,
        { id: 'loop', kind: 'panel', parentId: 'loop' },
        { id: 'ghost', kind: 'label', parentId: 'missing' },
        { id: 'foreign', kind: 'label', sceneId: 'elsewhere', parentId: 'p0' },
        { id: 'popup', kind: 'popup-panel', parentId: 'p0' }
      ]
    }
  });
  assert.deepEqual(
    bad.boxes.filter(b => b.isUiWidget).map(b => b.id),
    branch.slice(0, 8).map(w => w.id)
  );

  const result = await fetch(app.url + '/api/projects/cards/export/playable.html');
  assert.equal(result.status, 200);
  const file = path.join(home, 'playable.html');
  fs.writeFileSync(file, new Uint8Array(await result.arrayBuffer()));
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(() => window.__wingController?.getEntityScreenBoxes().some(b => b.id === 'last'));
  await play(page);
  const afterRemoval = await page.evaluate(() => {
    const ctrl = window.__wingController;
    ctrl.addUiWidget('popup-panel', { id: 'gift', initialHidden: true });
    ctrl.updateUiWidget('last', { action: 'open-popup', popupId: 'gift' });
    return ctrl.removeLevelProp('gift').layout.uiWidgets.find(w => w.id === 'last');
  });
  assert.equal(afterRemoval.action, 'none');
  assert.equal(afterRemoval.popupId, undefined);
  assert.deepEqual(errors, []);
});
