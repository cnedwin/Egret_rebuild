// SPDX-License-Identifier: Apache-2.0
// The foundation every game in Wing stands on, on a real stage: its words in two languages, settings saved and
// applied, saves kept by version and brought forward, the pause menu Escape opens, and the credits.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { describePlaytest, playtestGame } from '../server/playtest.mjs';
import { feelLine, journeyLine } from '../server/studio-replies.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';

const WALKED = `import { wingPlay } from '/runtime/wing-sdk.mjs';
let shown = 0;
let box = null;
await wingPlay({
  width: 960,
  height: 540,
  async setup(game, wing) {
    wing.scenes.register('title', {
      pause: false,
      front: { resume: (g, w) => void w.scenes.goto('beach') },
      setup(g, w) { g.text(w.text('start'), { x: 480, y: 200 }); }
    });
    wing.scenes.register('beach', {
      setup(g, w) {
        g.text('海湾里的贝壳', { x: 480, y: 200 });
        g.text(w.text('score', { n: 3 }), { x: 480, y: 260 });
        w.text('ghost');
        box = g.rect(100, 420, 40, 40, 0xffcc00);
        w.slot2d('hero', { x: 480, y: 420, width: 48, height: 48 });
        if (w.autoplay) w.progress.save('auto', { at: 'beach' });
      },
      update(seconds, g) {
        shown += 1;
        if (shown % 12 === 0) {
          g.tween(box).to({ x: box.x > 400 ? 100 : 800 }, 0.3, 'quadOut');
          g.sfx.play('click');
        }
      }
    });
    wing.scenes.register('shop', { setup(g, w) { g.text(w.text('shop'), { x: 480, y: 200 }); } });
    await wing.scenes.start('title', game);
  },
  update(seconds, game, wing) {
    wing.scenes.step(seconds, game);
    if (wing.autoplay && wing.scenes.current === 'title') void wing.scenes.goto('beach');
    wing.state({ shown, scene: wing.scenes.current });
  }
});
`;

test('after its self-play, Wing walks through a game as a returning player would', { skip }, async t => {
  const home = tempDir(t, 'walk-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'walked');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'walked', title: '海湾', mode: '2d' }));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({
      strings: {
        rows: [
          { id: 'start', zh: '开始', en: 'Start' },
          { id: 'score', zh: '{n} 分', en: 'Score {n}' },
          { id: 'shop', zh: '集市', en: 'Market' }
        ]
      }
    })
  );
  fs.writeFileSync(path.join(dir, 'game.mjs'), WALKED);
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const { previewOrigin } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=walked`,
    outDir: tempDir(t, 'walk-shots'),
    autoplaySeconds: 3
  });
  assert.equal(seen.bootError, '');
  const { journey } = seen;
  // A returning player finds the self-play's save, and the front offers to continue it.
  assert.deepEqual(journey.front.slots, ['auto']);
  assert.deepEqual(journey.front.items, ['继续', '设置', '制作人员']);
  // Every screen is opened and pictured; Escape on the first screen of play pauses it.
  assert.deepEqual(
    journey.screens.map(screen => [screen.id, screen.errors.length]),
    [
      ['title', 0],
      ['beach', 0],
      ['shop', 0]
    ]
  );
  assert.deepEqual(journey.pause, { tried: true, opened: true, held: true, on: 'beach' });
  // In English, the words written into the view stay Chinese; a key the strings table lacks is reported.
  assert.deepEqual(journey.language.left, ['海湾里的贝壳']);
  assert.deepEqual(seen.shell.missingText, ['ghost']);
  // The agent sees the screen its self-play never reached and the game in English.
  assert.ok(seen.shots.some(shot => shot.label === 'shop'));
  assert.ok(seen.shots.some(shot => shot.name === '7-language.png'));
  const told = describePlaytest(seen);
  assert.match(told, /The self-play had saved \(auto\), and the front offered: 继续, 设置, 制作人员\./);
  assert.match(told, /these words on `beach` were still Chinese: 「海湾里的贝壳」/);
  assert.match(told, /keys the strings table lacks: ghost/);
  // What it did to answer its player while it played itself, and four moments of it.
  const { feel } = seen.autoplay;
  assert.ok(feel.counts.tweens > 0 && feel.counts.sounds > 0, JSON.stringify(feel));
  assert.equal(feel.counts.slotActors, 1);
  assert.ok(feel.moved > 0, JSON.stringify(feel));
  // Read per minute of the game's own seconds since the page opened, which a scene's restart does not set back.
  assert.ok(feel.seconds >= 3, JSON.stringify(feel));
  assert.ok(seen.shots.some(shot => shot.name === '8-motion.png'));
  assert.match(
    describePlaytest(seen),
    /To answer its player while it played itself \(\d+ seconds of its time\), the game made \d+ tweens/
  );
  assert.match(feelLine(seen), /^- \*\*手感\*\*：自动试玩时每分钟 \d+ 次动效、\d+ 个音效，半秒内画面有 [\d.]+% 在动/);
  // On a phone held across, as the game is held, with its pace on a processor four times slower.
  assert.equal(journey.phone.held, 'landscape');
  assert.deepEqual(journey.phone.size, { width: 844, height: 390 });
  assert.equal(journey.phone.on, 'beach');
  assert.ok(Number.isInteger(journey.phone.fps) && journey.phone.fps > 0, JSON.stringify(journey.phone));
  assert.ok(fs.statSync(journey.phone.file).size > 2000);
  assert.ok(seen.shots.some(shot => shot.name === '9-phone.png'));
  assert.match(describePlaytest(seen), /On a phone held across \(844×390\), `beach` looks as 9-phone\.png shows/);
  assert.match(
    journeyLine(seen),
    /^- \*\*全流程\*\*：走过 3 个画面，Esc 能暂停，切到英文后还有 1 处中文，有存档时标题页能“继续”，读屏软件能按到 3 个控件（2 个画面一个也按不到），3 个画面的界面层次清楚，手机尺寸已截图，处理器慢 4 倍时每秒 \d+ 帧/
  );
  // A screen reader reaches the front's buttons, which Wing names, and nothing on the screens of play.
  assert.deepEqual(
    journey.screens.map(screen => [screen.id, screen.reach.controls]),
    [
      ['title', 3],
      ['beach', 0],
      ['shop', 0]
    ]
  );
  assert.match(describePlaytest(seen), /A screen reader finds nothing to press on `beach`, `shop`\./);
});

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
  // Every game has a semantic tree: the settings reach assistive technology as named controls in a dialog.
  await page.waitForFunction(() => (window.__wingController.getSemanticsReport()?.controls ?? 0) > 0);
  const reached = await run(() => window.__wingController.getSemanticsReport());
  assert.ok(reached.roles.dialog >= 1 && reached.roles.switch >= 3, JSON.stringify(reached));
  assert.equal(reached.unnamed, 0, JSON.stringify(reached));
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
