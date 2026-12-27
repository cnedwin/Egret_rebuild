// SPDX-License-Identifier: Apache-2.0
// Exercise the published controls through Play's real picking and pointer routes, including after the stage expands.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { FEATURED_TEMPLATE_IDS } from '../server/workspace-manager.mjs';
import { isolateWingHome } from './wing-home.mjs';

isolateWingHome();

// Design centre, width and height of the playable face, and the first scene a fresh game shows after a tap.
// Tidelight plays its first puzzle on the title itself. The door in Lantern Bay is painted 1.5 units below its pivot.
const openings = {
  'cloudlight-watch': [760, 397, 344, 80, 'arena'],
  'echoes-beneath-ice': [788, 460, 292, 92, 'arena'],
  'five-lanterns': [225, 697, 296, 62, 'battle'],
  'fogharbor-lamplighter': [799, 472, 250, 88, 'field'],
  'inkfeather-seven': [795, 480, 251, 88, 'arena'],
  kitewake: [824, 429, 208, 68, 'road'],
  'lamplit-verse': [225, 664, 310, 68, 'table'],
  'lantern-bay-market': [225, 706, 330, 65, 'market', 1.5],
  'last-fogbell': [800, 462, 246, 90, 'mission'],
  'stitch-of-light': [803, 489, 246, 96, 'level'],
  'thousand-doors': [354, 665, 168, 76, 'level'],
  tidelight: [225, 633, 284, 68, 'title']
};

test('Each official template keeps its opening action on the painted key when the window changes', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the templates in Chromium'
}, async t => {
  assert.deepEqual(Object.keys(openings).sort(), [...FEATURED_TEMPLATE_IDS].sort());
  const { chromium } = await import('playwright-core');
  const app = await createWingServer({ port: 0, engineSources: null });
  t.after(() => app.close());
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  for (const [id, [x, y, width, height, scene, offset = 0]] of Object.entries(openings)) {
    await t.test(id, async sub => {
      const project = new URL('../games/' + id + '/wing.project.json', import.meta.url);
      const design = JSON.parse(fs.readFileSync(project, 'utf8'));
      const viewport = { width: design.width, height: design.height };
      const page = await browser.newPage({ viewport, hasTouch: true });
      sub.after(() => page.close());
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(previewOrigin + '/stage.html?project=' + id);
      const opening = () =>
        page.waitForFunction(
          ({ x, y }) => {
            if (window.__stageBootError) throw Error(window.__stageBootError);
            const runtime = window.__wingController?.runtime;
            if (runtime?.latestState?.scene !== 'title') return null;
            const game = runtime.rawGame;
            if (!game?.canvas || document.elementFromPoint(x, y) !== game.canvas) return null;
            const hit = game.browser.stage.hitTest(x, y);
            return hit?.label?.text ? hit : null;
          },
          { x, y },
          { timeout: 90_000 }
        );

      let control = await opening();
      // Each restart gives the game a fresh PlayGame wrapper. Check real registrations on the original
      // event targets, including the music player's unlock keys, without replacing addEventListener.
      if (['five-lanterns', 'lamplit-verse', 'thousand-doors', 'stitch-of-light'].includes(id)) {
        const session = await page.context().newCDPSession(page);
        const counts = async () => {
          const totals = {};
          for (const expression of ['window', 'document']) {
            const {
              result: { objectId }
            } = await session.send('Runtime.evaluate', { expression });
            const { listeners } = await session.send('DOMDebugger.getEventListeners', { objectId, depth: 0 });
            await session.send('Runtime.releaseObject', { objectId });
            for (const { type, scriptId, lineNumber, columnNumber } of listeners) {
              if (!['keydown', 'keyup', 'visibilitychange', 'pointerdown'].includes(type)) continue;
              const key = [expression, type, scriptId, lineNumber, columnNumber].join('/');
              totals[key] = (totals[key] ?? 0) + 1;
            }
          }
          return totals;
        };
        const initial = await counts();
        assert.ok(Object.keys(initial).length > 0);
        await control.dispose();
        await page.evaluate(() => window.__wingController.wing.scenes.goto('title'));
        control = await opening();
        const current = await counts();
        for (const [location, count] of Object.entries(current)) {
          assert.ok(count <= Math.max(1, initial[location] ?? 0), id + ' left duplicate handlers at ' + location);
        }
        await session.detach();
      }
      const titleScope = await page.evaluateHandle(() => window.__wingController.wing.scenes.scope);
      // A creator can add a decoration with its own hit surface. It extends past both ends of the button.
      // Give Play time to recompute any automatic bounds before trying the centre and the two margins.
      await control.evaluate((button, width) => {
        const game = window.__wingController.runtime.rawGame;
        const light = game.sprite(
          p =>
            p
              .beginFill(0xfff7dc, 0.08)
              .drawRect(-width / 2 - 16, -4, width + 32, 8)
              .endFill(),
          button
        );
        light.touchEnabled = true;
      }, width);
      const landscape = viewport.width > viewport.height;
      await page.setViewportSize(landscape ? { width: 844, height: 390 } : { width: 390, height: 844 });
      await page.waitForFunction(landscape => {
        const { width, height } = window.__wingController.runtime.rawGame.screen;
        return landscape ? width > 960 : height > 800;
      }, landscape);
      const point = await control.evaluate(async (button, width) => {
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        const game = window.__wingController.runtime.rawGame;
        const pick = x => {
          const point = button.localToGlobal(x, 0);
          return game.browser.stage.hitTest(point.x, point.y);
        };
        const centre = button.localToGlobal(0, 0);
        const box = game.canvas.getBoundingClientRect();
        const x = box.left + (centre.x * box.width) / game.screen.width;
        const y = box.top + (centre.y * box.height) / game.screen.height;
        return {
          area: button.hitArea,
          centre: pick(0) === button,
          outside: [-1, 1].some(side => pick(side * (width / 2 + 4)) === button),
          onCanvas: document.elementFromPoint(x, y) === game.canvas,
          x,
          y
        };
      }, width);
      assert.deepEqual(point.area, { x: -width / 2, y: offset - height / 2, width, height }, id);
      assert.ok(point.centre && !point.outside && point.onCanvas, JSON.stringify(point));
      await page.touchscreen.tap(Math.round(point.x), Math.round(point.y));
      await page.waitForFunction(
        ({ id, scene }) => {
          const { runtime, wing } = window.__wingController;
          if (runtime.errors.length) throw Error(runtime.errors.join(', '));
          const state = runtime.latestState;
          if (state?.scene !== scene || wing.scenes.current !== scene) return false;
          if (id === 'tidelight') return state.moves === 1 && state.levelSolved === 1;
          if (id === 'thousand-doors') return state.ammoSpent === 1;
          return true;
        },
        { id, scene },
        { timeout: 90_000, polling: 100 }
      );
      if (scene !== 'title') assert.equal(await titleScope.evaluate(scope => scope.state), 'closed', id);
      assert.deepEqual(errors, []);
    });
  }

  await t.test('Fogharbor steers with the same finger that dragged the boat away from the title', async sub => {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true });
    sub.after(() => page.close());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(previewOrigin + '/stage.html?project=fogharbor-lamplighter');
    await page.waitForFunction(
      () => {
        if (window.__stageBootError) throw Error(window.__stageBootError);
        const r = window.__wingController?.runtime;
        return r?.latestState?.scene === 'title' && document.elementFromPoint(180, 220) === r.rawGame.canvas;
      },
      null,
      { timeout: 90_000 }
    );
    const session = await page.context().newCDPSession(page);
    const drag = async (type, x, y) => {
      await session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }]
      });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    };
    const travel = async () => {
      const { time, distanceWalked } = await page.evaluate(() => window.__wingController.runtime.latestState);
      const state = await page.waitForFunction(time => {
        const r = window.__wingController.runtime;
        if (r.errors.length) throw Error(r.errors.join(', '));
        return r.latestState.time > time + 0.2 ? r.latestState : null;
      }, time);
      return (await state.jsonValue()).distanceWalked - distanceWalked;
    };
    await drag('touchStart', 180, 220);
    await drag('touchMove', 255, 220);
    // The screen name changes before setup has loaded the field's textures.
    // Hold the original pointer until the first simulation tick, then measure motion.
    await page.waitForFunction(
      () => {
        const { runtime, wing } = window.__wingController;
        if (runtime.errors.length) throw Error(runtime.errors.join(', '));
        const state = runtime.latestState;
        return wing.scenes.current === 'field' && state.scene === 'field' && state.time > 0;
      },
      null,
      { timeout: 90_000 }
    );
    const sailing = await travel();
    await drag('touchMove', 180, 220);
    const centred = await travel();
    await drag('touchMove', 180, 310);
    const steering = await travel();
    await drag('touchEnd');
    const released = await travel();
    // Allow for the hero's short braking distance when the stick is centred or released.
    assert.ok(
      sailing > 10 && centred < 10 && steering > 10 && released < 10,
      JSON.stringify({ sailing, centred, steering, released })
    );
    assert.deepEqual(errors, []);
  });
});
