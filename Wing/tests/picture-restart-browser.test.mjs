// SPDX-License-Identifier: Apache-2.0
// A Wing game restarts for each of its screens. Since Engine 7.3 a picture of `game.image` ends with the sprite that
// holds it, so Wing keeps a lease of each picture the game has shown; the next screen must find it still loaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportPlayableHtml } from '../server/exporter.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');

test('a picture the game has shown is still loaded when the screen after a restart shows it', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the offline game'
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-picture-restart-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.copyFileSync(path.join(wingDir, 'games/five-lanterns/assets/tile-fire.png'), path.join(dir, 'assets/tile.png'));
  for (const [name, data] of Object.entries({
    'slots.json': { slots: [] },
    'wing.project.json': { id: 'demo', title: 'Pictures', mode: '2d', width: 320, height: 400, revision: 1 },
    'layout.json': { props: [], uiWidgets: [] },
    'tuning.json': { parameters: [] }
  }))
    fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
  // Each setup shows the same picture and records its texture; the first two restart the game, as a change of screen
  // in Wing does.
  fs.writeFileSync(
    path.join(dir, 'src/main.ts'),
    `import {wingPlay} from '/runtime/wing-sdk.mjs';
await wingPlay({width:320,height:400,pauseButton:false,async setup(game) {
  const holder=await game.image('assets/tile.png',{x:160,y:200});
  const shown=(window.shown??=[]);
  shown.push(holder.getChildAt(0).textureLease.value);
  if (shown.length<3) setTimeout(()=>void game.restart(),0);
}});`
  );
  const html = await exportPlayableHtml({
    projectDir: dir,
    vendorDir: path.join(wingDir, 'vendor'),
    sdkPath: path.join(wingDir, 'public/runtime/wing-sdk.mjs'),
    offlineApp: true
  });
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, html);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 400 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(file).href);
    await page
      .waitForFunction(() => window.shown?.length === 3, undefined, { timeout: 20000 })
      .catch(e => assert.fail(errors.join('|') || e.message));
    // One texture on all three screens: neither restart loaded the picture again.
    const same = await page.evaluate(() => window.shown.map(texture => texture === window.shown[0]));
    assert.deepEqual(same, [true, true, true]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
