// SPDX-License-Identifier: Apache-2.0
// The life of a screen on a real stage. Wing sets the whole game up again for every change of screen: what the screen
// before made must not stay on the next (the nodes a 3D game adds to its scene, its loops, what it gave the screen's
// scope, its pause items and handlers, a picture still loading), a setup must not wrap its own wrappers again, and
// Wing's panels must not lie under a game's touch controls or open over a game's own overlay.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { bootMeta } from '../server/play-preview.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';

/** A picture of one pixel, which the page is made to wait for. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64'
);

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Writes a game of one file into a games folder. */
function writeGame(gamesRoot, id, mode, code, extra = {}) {
  const dir = path.join(gamesRoot, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id, title: '潮汐守望', mode, revision: 1 }));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify({}));
  fs.writeFileSync(path.join(dir, 'game.mjs'), code);
  for (const [name, value] of Object.entries(extra)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  return dir;
}

/** A Wing over a games folder of its own, a browser, and a way to open a game's stage. */
async function stageOf(t, gamesRoot, home) {
  const { chromium } = await import('playwright-core');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const app = await createWingServer({ gamesRoot, port: 0 });
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const { previewOrigin } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  // `init` runs in the page before the stage does, as a pad stood in for.
  return async (id, pageOptions = {}, init = null) => {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, ...pageOptions });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error?.message || error)));
    if (init) await page.addInitScript(init);
    await page.goto(`${previewOrigin}/stage.html?project=${id}`);
    await page.waitForFunction(
      () => window.__wingController?.runtime?.rawGame && window.__wingController.wing.scenes.current
    );
    return { page, errors, run: (fn, arg) => page.evaluate(fn, arg) };
  };
}

/** Changes the screen and waits until its setup has run. */
async function goto(page, id) {
  const round = await page.evaluate(() => window.__wingController.runtime.round);
  await page.evaluate(scene => void window.__wingController.wing.scenes.goto(scene), id);
  await page.waitForFunction(
    ([scene, before]) => {
      const { runtime, wing } = window.__wingController;
      return wing.scenes.current === scene && runtime.round > before;
    },
    [id, round]
  );
  await page.waitForTimeout(150);
}

const WORLD = `import { wingPlay3d } from '/runtime/wing-sdk.mjs';
import { Object3D } from '/vendor/egret/egret3d.mjs';
const seen = { setups: 0, shown: 0, disposed: 0, heard: 0, late: null };
window.__seen = seen;
await wingPlay3d({
  width: 960,
  height: 540,
  async setup(game, wing) {
    seen.setups += 1;
    // A wrapper of the game's own, set in every setup, as a game that lays out Wing's screens sets one.
    const show = game.show;
    game.show = (view, options) => {
      seen.shown += 1;
      return show(view, options);
    };
    wing.scenes.register('title', { pause: false, setup(g) { g.text('title', { x: 480, y: 200 }); } });
    wing.scenes.register('race', {
      setup(g, w) {
        for (let i = 0; i < 3; i++) {
          const track = new Object3D();
          track.name = 'track';
          g.scene.addChild(track);
        }
        g.box(1, 1, 1, 0xff0000);
        g.lamp(0xffaa00, { y: 2 });
        seen.loop = g.sfx.loop('hum');
        w.scenes.scope.use({ dispose() { seen.disposed += 1; } });
        w.settings.onChange(() => { seen.heard += 1; }, { signal: w.scenes.scope.signal });
        w.pause.items([{ text: 'Save and leave', leave: true, tap() {} }]);
        w.pause.back(() => false);
        w.pause.enabled = false;
        void g.image('/slow-picture.png', { x: 100, y: 100, width: 40, height: 40, layer: g.ui })
          .then(picture => { seen.late = picture.parent ? 'placed' : 'nowhere'; }, () => { seen.late = 'refused'; });
      }
    });
    wing.scenes.register('garage', { setup(g) { g.text('garage', { x: 480, y: 200 }); } });
    await wing.scenes.start('title', game);
  },
  update(seconds, game, wing) {
    wing.scenes.step(seconds, game);
  }
});
`;

test('a change of screen leaves nothing of the screen before, and wraps no wrapper again', { skip }, async t => {
  const home = tempDir(t, 'screen-life');
  const gamesRoot = path.join(home, 'games');
  writeGame(gamesRoot, 'world', '3d', WORLD);
  const open = await stageOf(t, gamesRoot, home);
  const { page, errors, run } = await open('world');
  let releasePicture;
  const pictureAsked = new Promise(resolve => {
    page.route('**/slow-picture.png', async route => {
      resolve();
      await new Promise(done => (releasePicture = done));
      await route.fulfill({ contentType: 'image/png', body: PIXEL });
    });
  });
  const ground = await run(() => window.__wingController.runtime.rawGame.scene.children.length);

  await goto(page, 'race');
  await pictureAsked;
  const racing = await run(() => {
    const { runtime, wing, shell } = window.__wingController;
    return {
      tracks: runtime.rawGame.scene.children.filter(node => node.name === 'track').length,
      nodes: runtime.rawGame.scene.children.length,
      items: shell.report().pauseItems,
      backs: shell.report().backHandlers,
      enabled: wing.pause.enabled
    };
  });
  assert.deepEqual(racing, {
    tracks: 3,
    nodes: ground + 5,
    items: ['Save and leave (leave)'],
    backs: 1,
    enabled: false
  });

  // The player leaves the race while its picture still loads; the picture arrives on the next screen.
  await goto(page, 'garage');
  releasePicture();
  await page.waitForFunction(() => window.__seen.late !== null);
  const after = await run(() => {
    const { runtime, wing, shell } = window.__wingController;
    const seen = window.__seen;
    wing.settings.set({ music: 0.5 });
    return {
      nodes: runtime.rawGame.scene.children.length,
      loopStopped: seen.loop.stopped,
      disposed: seen.disposed,
      heard: seen.heard,
      late: seen.late,
      items: shell.report().pauseItems,
      backs: shell.report().backHandlers,
      enabled: wing.pause.enabled,
      errors: runtime.errors
    };
  });
  // The scene holds the camera and the lights of the day again; the loop has stopped, the scope ended once, its
  // listener is no longer told, the picture landed nowhere and is no error, and the pause menu forgot the race.
  assert.deepEqual(after, {
    nodes: ground,
    loopStopped: true,
    disposed: 1,
    heard: 0,
    late: 'nowhere',
    items: [],
    backs: 0,
    enabled: true,
    errors: []
  });

  // Every setup set the game's wrapper of `game.show`; Wing's credits go through it once, not once a setup.
  const setups = await run(() => window.__seen.setups);
  assert.ok(setups >= 3, String(setups));
  const shown = await run(() => {
    const seen = window.__seen;
    const before = seen.shown;
    window.__wingController.wing.credits();
    return seen.shown - before;
  });
  assert.equal(shown, 1);
  assert.deepEqual(errors, []);
});

const PANELS = `import { wingPlay } from '/runtime/wing-sdk.mjs';
const seen = { space: 0, overlay: false, closedByBack: 0, button: null };
window.__seen = seen;
await wingPlay({
  width: 960,
  height: 540,
  async setup(game, wing) {
    wing.scenes.register('title', { pause: false, setup(g) { g.text('title', { x: 480, y: 200 }); } });
    wing.scenes.register('field', {
      setup(g, w) {
        // A touch key where the pause menu's first button opens, as a phone game's jump key lies under it.
        seen.button = g.touchButton('A', { x: 480, y: 242, radius: 70, key: 'space', always: true });
        w.pause.items([{ text: 'Save and leave', leave: true, tap() {} }]);
        w.pause.back(() => {
          if (!seen.overlay) return false;
          seen.overlay = false;
          seen.closedByBack += 1;
          return true;
        });
      },
      update(seconds, g) {
        if (g.keys.down('space')) seen.space += 1;
      }
    });
    await wing.scenes.start('title', game);
  },
  update(seconds, game, wing) {
    wing.scenes.step(seconds, game);
  }
});
`;

test("Wing's panels take the input from a game's touch keys and its overlays, and name the game in its language", {
  skip
}, async t => {
  const home = tempDir(t, 'panels');
  const gamesRoot = path.join(home, 'games');
  writeGame(gamesRoot, 'panels', '2d', PANELS, {
    'release.json': { version: '1.0.0', name: { zh: '潮汐守望', en: 'Tide Watch' } },
    'tables.json': {
      credits: {
        rows: [
          { id: 'makers', role: '策划', name: '潮汐工作室', roleEn: 'Design', nameEn: 'Tide Studio' },
          { id: 'engine', role: '引擎', name: 'Egret Engine 7' }
        ]
      }
    }
  });
  const open = await stageOf(t, gamesRoot, home);
  const { page, errors, run } = await open('panels', { hasTouch: true, isMobile: false });
  await goto(page, 'field');
  assert.equal(await run(() => window.__seen.button.visible), true);

  // The pause menu opens over the touch key: the key is hidden and takes no touch, and the menu's button takes it.
  await run(() => window.__wingController.wing.pause.open());
  await page.waitForFunction(() => window.__seen.button.visible === false);
  const menu = await run(() => window.__wingController.getUiReport().controls.map(control => control.name));
  assert.ok(menu.includes('Save and leave'), JSON.stringify(menu));
  // The game's own way back to its title takes the place of Wing's, which leaves without saving.
  assert.ok(!menu.includes('回到标题') && !menu.includes('Title screen'), JSON.stringify(menu));
  const resume = await run(() =>
    window.__wingController.getUiReport().controls.find(control => control.name === '继续游戏')
  );
  assert.ok(resume, JSON.stringify(menu));
  const at = await run(
    ({ x, y }) => {
      const box = window.__wingController.runtime.rawGame.canvas.getBoundingClientRect();
      return { x: box.left + (x * box.width) / 960, y: box.top + (y * box.height) / 540 };
    },
    { x: resume.x + resume.width / 2, y: resume.y + resume.height / 2 }
  );
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForFunction(() => !window.__wingController.wing.pause.paused);
  await page.waitForFunction(() => window.__seen.button.visible === true);
  assert.equal(await run(() => window.__seen.space), 0);

  // Escape closes the game's own overlay first, and opens the pause menu only when nothing of the game's is open.
  await run(() => {
    window.__seen.overlay = true;
  });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__seen.closedByBack === 1);
  await page.waitForTimeout(150);
  assert.equal(await run(() => window.__wingController.wing.pause.paused), false);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__wingController.wing.pause.paused);
  await run(() => window.__wingController.wing.pause.close());

  // A modal view of the game's own has Escape, even one Escape does not close.
  const modal = await run(() => {
    const view = window.__wingController.runtime.wrappedGame.show({
      label: 'A letter',
      modal: true,
      root: { type: 'panel', width: 300, height: 120, anchor: 'center', children: [{ type: 'text', text: 'A letter' }] }
    });
    window.__letter = view;
    return true;
  });
  assert.equal(modal, true);
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert.equal(await run(() => window.__wingController.wing.pause.paused), false);
  await run(() => window.__letter.close());
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__wingController.wing.pause.paused);
  await run(() => window.__wingController.wing.pause.close());

  // The credits are headed by the game's name in the language shown, and a row speaks it where it has the words.
  const titles = [];
  const rows = [];
  for (const language of ['zh', 'en']) {
    const shown = await run(next => {
      const { wing, shell } = window.__wingController;
      wing.settings.set({ language: next });
      wing.credits();
      const report = shell.report();
      return { title: report.creditsTitle, rows: report.creditsRows };
    }, language);
    titles.push(shown.title);
    rows.push(shown.rows);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__wingController.shell.blocking);
  }
  assert.deepEqual(titles, ['潮汐守望', 'Tide Watch']);
  assert.deepEqual(rows, [
    [
      ['策划', '潮汐工作室'],
      ['引擎', 'Egret Engine 7']
    ],
    [
      ['Design', 'Tide Studio'],
      ['引擎', 'Egret Engine 7']
    ]
  ]);
  assert.deepEqual(errors, []);
});

const FROZEN = `import { wingPlay } from '/runtime/wing-sdk.mjs';
const seen = { updates: 0, overlay: false, closedByBack: 0 };
window.__seen = seen;
await wingPlay({
  width: 960,
  height: 540,
  async setup(game, wing) {
    wing.scenes.register('title', { pause: false, setup(g) { g.text('title', { x: 480, y: 200 }); } });
    wing.scenes.register('duel', {
      setup(g, w) {
        g.text('duel', { x: 480, y: 200 });
        w.pause.back(() => {
          if (!seen.overlay) return false;
          seen.overlay = false;
          seen.closedByBack += 1;
          return true;
        });
      },
      update() {
        seen.updates += 1;
      }
    });
    await wing.scenes.start('title', game);
  },
  update(seconds, game, wing) {
    wing.scenes.step(seconds, game);
  }
});
`;

/** A standard pad of the page, whose Start the test holds and lets go: `window.__pad.start(true)`. */
function standInPad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const pad = { index: 0, id: 'Wing test pad', mapping: 'standard', connected: true, timestamp: 0, buttons };
  pad.axes = [0, 0, 0, 0];
  window.__pad = {
    start(down) {
      buttons[9] = { pressed: down, touched: down, value: down ? 1 : 0 };
    }
  };
  Object.defineProperty(Navigator.prototype, 'getGamepads', {
    configurable: true,
    value: () => [pad, null, null, null]
  });
}

// The engine calls no update during a hit stop or while `timeScale` is 0, and forgets a frame's presses as the frame
// ends: Escape and Start, which Wing read in its update, were lost, and Echoes Beneath the Ice listened for Escape on the
// page itself through its duels' slow parries.
test("Escape and a pad's Start reach the pause menu while a hit stop or a time scale of 0 holds the game", {
  skip
}, async t => {
  const home = tempDir(t, 'frozen');
  const gamesRoot = path.join(home, 'games');
  writeGame(gamesRoot, 'frozen', '2d', FROZEN);
  const open = await stageOf(t, gamesRoot, home);
  const { page, errors, run } = await open('frozen', {}, standInPad);
  await goto(page, 'duel');
  const state = () =>
    run(() => ({
      paused: window.__wingController.wing.pause.paused,
      opened: window.__wingController.shell.report().pauseOpened,
      closedByBack: window.__seen.closedByBack
    }));
  const close = () => run(() => window.__wingController.wing.pause.close());
  // Wing reads Escape and a pad's Start once a frame, before the game's update. The Windows runner draws in software
  // and can take a few hundred milliseconds a frame, so each wait for what the next frames do allows three seconds;
  // the assertions below, not these bounds, state that the game stood still.
  const nextFrames = { timeout: 3000 };

  // A hit stop of a second holds the game's update: Escape opens the menu at once, before the game moves again.
  const held = await run(() => {
    window.__wingController.runtime.rawGame.hitStop(1);
    return window.__seen.updates;
  });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__wingController.wing.pause.paused, null, nextFrames);
  assert.equal(await run(() => window.__seen.updates), held);
  assert.deepEqual(await state(), { paused: true, opened: 1, closedByBack: 0 });
  await close();

  // At a time scale of 0, the game's overlay takes Escape first, and the next Escape opens the menu.
  await run(() => {
    window.__wingController.runtime.rawGame.timeScale = 0;
    window.__seen.overlay = true;
  });
  await page.waitForTimeout(100);
  const still = await run(() => window.__seen.updates);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__seen.closedByBack === 1, null, nextFrames);
  await page.waitForTimeout(150);
  assert.deepEqual(await state(), { paused: false, opened: 1, closedByBack: 1 });
  // A key held down over many frames is one press.
  await page.keyboard.down('Escape');
  await page.waitForTimeout(250);
  await page.keyboard.up('Escape');
  await page.waitForFunction(() => window.__wingController.wing.pause.paused, null, nextFrames);
  assert.deepEqual(await state(), { paused: true, opened: 2, closedByBack: 1 });
  // Escape on the menu closes it, and the frames that follow, still held, do not open it again.
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__wingController.wing.pause.paused, null, nextFrames);
  await page.waitForTimeout(200);
  assert.deepEqual(await state(), { paused: false, opened: 2, closedByBack: 1 });

  // A pad's Start, held for a few frames, opens the menu; Start on the menu closes it, and it stays closed.
  await run(() => window.__pad.start(true));
  await page.waitForFunction(() => window.__wingController.wing.pause.paused, null, nextFrames);
  await run(() => window.__pad.start(false));
  await page.waitForTimeout(150);
  assert.deepEqual(await state(), { paused: true, opened: 3, closedByBack: 1 });
  await run(() => window.__pad.start(true));
  await page.waitForFunction(() => !window.__wingController.wing.pause.paused, null, nextFrames);
  await page.waitForTimeout(150);
  await run(() => window.__pad.start(false));
  await page.waitForTimeout(150);
  assert.deepEqual(await state(), { paused: false, opened: 3, closedByBack: 1 });
  // All the while the game's update stood still.
  assert.equal(await run(() => window.__seen.updates), still);

  // At a time scale of 1 again, Escape opens the menu once, as it always did.
  await run(() => {
    window.__wingController.runtime.rawGame.timeScale = 1;
  });
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__wingController.wing.pause.paused, null, nextFrames);
  await page.waitForTimeout(150);
  assert.deepEqual(await state(), { paused: true, opened: 4, closedByBack: 1 });
  await close();
  assert.deepEqual(errors, []);
  assert.deepEqual(await run(() => window.__wingController.runtime.errors), []);
});

test("a game's name reaches its screens in both languages, from release.json or its strings", t => {
  const dir = tempDir(t, 'names');
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'n', title: '霞渡放鸢' }));
  assert.deepEqual(bootMeta(dir).names, { zh: '霞渡放鸢', en: '' });
  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({ strings: { rows: [{ id: 'title', zh: '霞渡', en: 'Kite Ferry' }] } })
  );
  assert.deepEqual(bootMeta(dir).names, { zh: '霞渡', en: 'Kite Ferry' });
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ name: { zh: '霞渡放鸢', en: 'Kitewake' } }));
  assert.deepEqual(bootMeta(dir), {
    title: '霞渡放鸢',
    names: { zh: '霞渡放鸢', en: 'Kitewake' },
    language: 'zh',
    artBy: []
  });
});
