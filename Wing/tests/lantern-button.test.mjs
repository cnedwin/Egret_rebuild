// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { createWingServer } from '../server/index.mjs';
import { isolateWingHome } from './wing-home.mjs';

const home = isolateWingHome();

test('Lantern Bay moves the face, caption and touch target of the opening button together', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to test the title screen'
}, async t => {
  const { chromium } = await import('playwright-core');
  const gamesRoot = path.join(home, 'games');
  const id = 'lantern-bay-market';
  const dir = path.join(gamesRoot, id);
  fs.cpSync(path.join(import.meta.dirname, '../games', id), dir, { recursive: true });
  const app = await createWingServer({ port: 0, engineSources: null, gamesRoot, protectTemplates: false });
  t.after(() => app.close());
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 450, height: 800 }, hasTouch: true });
  await page.goto(app.url + '/api/bootstrap');
  const url = previewOrigin + '/stage.html?project=lantern-bay-market&retro=1&draft=1';
  await page.setContent('<body style="margin:0"><iframe style="border:0" width="450" height="800"></iframe>');
  await page.evaluate(src => {
    const iframe = document.querySelector('iframe');
    window.addEventListener('message', ({ source, data }) => {
      if (source === iframe.contentWindow && ['ready', 'runtime-error'].includes(data?.type)) window.stageStatus = data;
    });
    iframe.src = src;
  }, url);
  await page.waitForFunction(() => window.stageStatus);
  const status = await page.evaluate(() => window.stageStatus);
  assert.equal(status.type, 'ready', status.message);
  const frame = page.frames()[1];
  const result = await frame.evaluate(async () => {
    const ctrl = window.__wingController;
    const { boxes, currentScene } = await ctrl.applyRetroLayout({ layout: {}, playing: false });
    const button = boxes.find(box => box.kind === 'button' && box.props.y === 706);
    if (!button?.editable)
      throw Error('No editable opening button in ' + currentScene + ': ' + boxes.map(b => b.label));
    const change = { signature: button.signature, x: 225, y: 480, text: '小满首摊' };
    const layout = { overrides: { [currentScene + ':' + button.id]: change } };
    await ctrl.applyRetroLayout({ layout, playing: true });
    return { layout, old: JSON.parse(button.signature)[1], shown: ctrl.getShownWords() };
  });
  assert.ok(result.shown.includes('小满首摊'), JSON.stringify(result));
  assert.ok(!result.shown.includes(result.old));
  const started = () => frame.evaluate(() => window.__wingController.wing.progress.has('auto'));
  await page.touchscreen.tap(225, 706);
  assert.equal(await started(), false);
  await page.touchscreen.tap(225, 480);
  assert.equal(await started(), true);
  await page.close();

  fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(result.layout));
  const response = await fetch(app.url + '/api/projects/' + id + '/export/playable.html');
  assert.equal(response.status, 200);
  const file = path.join(home, 'opening.html');
  fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  for (const src of [previewOrigin + '/stage.html?project=' + id, pathToFileURL(file).href]) {
    const play = await browser.newPage({ viewport: { width: 450, height: 800 }, hasTouch: true });
    await play.goto(src);
    await play.waitForFunction(() => {
      const ctrl = window.__wingController;
      return (
        ctrl?.runtime.latestState?.scene === 'title' &&
        ctrl.runtime.rawGame.browser.getStartupTiming().firstSubmitMs !== undefined
      );
    });
    // A first submission can still be behind the stage's fading startup screen.
    // The standalone page may have no splash. In both cases inspect the uncovered game.
    await play.locator('#egret-boot-splash').waitFor({ state: 'detached' });
    await play.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.ok((await play.evaluate(() => window.__wingController.getShownWords())).includes('小满首摊'));
    // Look for the gold face independently of the control's label and hit area. Without a graphics card, a game that
    // goes on drawing leaves the browser no time for a picture: it stands still for this one.
    await play.evaluate(() => window.__wingController.runtime.rawGame.browser.loop.stop());
    const { width, rgba } = decodePngToRgba(await play.screenshot());
    await play.evaluate(() => window.__wingController.runtime.rawGame.browser.loop.start());
    const gold = y => {
      let count = 0;
      for (let row = y - 15; row < y + 15; row++) {
        for (let x = 105; x < 345; x++) {
          const i = (row * width + x) * 4;
          if (rgba[i] > 225 && rgba[i + 1] > 116 && rgba[i + 1] < 236 && rgba[i + 2] < 156) count++;
        }
      }
      return count;
    };
    assert.ok(gold(480) > 3600 && gold(706) < 3600, [src, gold(480), gold(706)].join(' '));
    await play.mouse.click(225, 706);
    assert.equal(await play.evaluate(() => window.__wingController.wing.progress.has('auto')), false);
    await play.mouse.click(225, 480);
    assert.equal(await play.evaluate(() => window.__wingController.wing.progress.has('auto')), true);
    await play.close();
  }
});
