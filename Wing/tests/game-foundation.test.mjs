// SPDX-License-Identifier: Apache-2.0
// The foundation every game in Wing stands on, on a real stage: its words in two languages, settings saved and
// applied, saves kept by version and brought forward, the pause menu Escape opens, and the credits.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const GAME = `import { wingPlay } from '/runtime/wing-sdk.mjs';
const migrated = location.search.includes('v2=1');
let frames = 0;
await wingPlay({
  width: 960,
  height: 540,
  async setup(game, wing) {
    wing.progress.configure(
      migrated ? { version: 2, migrations: { 1: data => ({ ...data, gold: (data.coins ?? 0) * 10 }) } } : { version: 1 }
    );
    wing.scenes.register('title', { pause: false, setup(g, w) { g.text(w.text('start'), { x: 480, y: 120 }); } });
    wing.scenes.register('field', {
      setup(g, w) { g.text(w.text('wave', { n: 3 }), { x: 480, y: 120 }); },
      update() { frames += 1; }
    });
    await wing.scenes.start('title', game);
  },
  update(seconds, game, wing) {
    wing.scenes.step(seconds, game);
    wing.state({ frames, scene: wing.scenes.current });
  }
});
`;

test('a game has its words in two languages, settings, versioned saves, a pause menu and credits', {
  skip
}, async t => {
  const { chromium } = await import('playwright-core');
  const home = tempDir(t, 'foundation-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const id = 'foundation';
  const dir = path.join(gamesRoot, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: '潮汐守望', mode: '2d', revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({
      strings: {
        label: '文字',
        rows: [
          { id: 'start', zh: '开始游戏', en: 'Start' },
          { id: 'wave', zh: '第 {n} 波', en: 'Wave {n}' },
          { id: 'only', zh: '只有中文' }
        ]
      },
      credits: { label: '制作人员', rows: [{ role: '策划', name: '阿岚' }] }
    })
  );
  fs.writeFileSync(path.join(dir, 'game.mjs'), GAME);
  const app = await createWingServer({ gamesRoot, port: 0 });
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const { previewOrigin } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const page = await browser.newPage();
  const open = async query => {
    await page.goto(`${previewOrigin}/stage.html?project=${id}${query}`);
    await page.waitForFunction(
      () => window.__wingController?.runtime?.rawGame && window.__wingController.wing.scenes.current
    );
  };
  const run = fn => page.evaluate(fn);
  await open('');

  // The words, in the game's first language, a parameter filled; a key without a row shows itself and is reported.
  assert.deepEqual(
    await run(() => {
      const w = window.__wingController.wing;
      return [w.language, w.text('start'), w.text('wave', { n: 3 }), w.text('missing-key')];
    }),
    ['zh', '开始游戏', '第 3 波', 'missing-key']
  );
  // Settings are applied to the game and change its words.
  const changed = await run(() => {
    const { wing: w, runtime } = window.__wingController;
    w.settings.set({ language: 'en', sfx: 0.3, music: 0.5 });
    return {
      language: w.language,
      start: w.text('start'),
      only: w.text('only'),
      sfx: runtime.rawGame.sfx.volume,
      music: runtime.rawGame.music.volume
    };
  });
  assert.deepEqual(changed, { language: 'en', start: 'Start', only: '只有中文', sfx: 0.3, music: 0.3 });
  // A save, by version, and the newest for Continue.
  assert.deepEqual(
    await run(() => {
      const w = window.__wingController.wing;
      return [w.progress.has('auto'), w.progress.save('auto', { coins: 4 }), w.progress.latest()?.slot];
    }),
    [false, true, 'auto']
  );

  // Escape pauses a screen of play: its update stops until the menu closes.
  await run(() => window.__wingController.wing.scenes.goto('field'));
  await page.waitForFunction(() => window.__wingController.runtime.latestState?.scene === 'field');
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__wingController.wing.pause.paused);
  const held = await run(() => window.__wingController.runtime.latestState.frames);
  await page.waitForTimeout(400);
  assert.equal(await run(() => window.__wingController.runtime.latestState.frames), held, 'nothing moves while paused');
  assert.equal(await run(() => window.__wingController.runtime.rawGame.paused), true);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__wingController.wing.pause.paused);
  await page.waitForFunction(frames => window.__wingController.runtime.latestState.frames > frames, held);
  // A title is not paused: Escape there is the game's own.
  await run(() => window.__wingController.wing.scenes.goto('title'));
  await page.waitForFunction(() => window.__wingController.runtime.latestState?.scene === 'title');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert.equal(await run(() => window.__wingController.wing.pause.paused), false);
  // The settings and the credits open over the game, and hold it while they are open.
  assert.equal(await run(() => window.__wingController.wing.settings.open()), true);
  assert.equal(await run(() => window.__wingController.runtime.rawGame.paused), true);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__wingController.runtime.rawGame.paused);
  assert.equal(await run(() => window.__wingController.wing.credits()), true);
  const report = await run(() => window.__wingController.getShellReport());
  assert.equal(report.pauseOpened, 1);
  assert.equal(report.settingsOpened, 1);
  assert.equal(report.creditsOpened, 1);
  assert.deepEqual(report.missingText, ['missing-key']);
  assert.deepEqual(report.untranslated, ['only']);
  assert.deepEqual(report.slots, ['auto']);

  // Another visit, by a later build that writes version 2: the settings are kept and the old save is brought forward.
  await open('&v2=1');
  assert.deepEqual(
    await run(() => {
      const w = window.__wingController.wing;
      return { language: w.language, sfx: w.settings.values.sfx, save: w.progress.load('auto') };
    }),
    { language: 'en', sfx: 0.3, save: { coins: 4, gold: 40 } }
  );
  // The page may ask for a language, as a playtest does.
  await open('&lang=zh');
  assert.equal(await run(() => window.__wingController.wing.text('start')), '开始游戏');
});
