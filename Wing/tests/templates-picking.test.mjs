// SPDX-License-Identifier: Apache-2.0
// Exercise the published controls through Play's real picking and pointer routes, including after the stage expands.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createWingServer } from '../server/index.mjs';
import { FEATURED_TEMPLATE_IDS } from '../server/workspace-manager.mjs';
import { isolateWingHome } from './wing-home.mjs';

isolateWingHome();

// The voyage can stop before the tap reaches the button, before the checkpoint is accepted, or during
// the asynchronous field setup. Observe these separately without advancing the game or replaying input.
function watchPage(page, sub) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const pending = new Set();
  const failed = [];
  let voyage;
  sub.after(async () => {
    try {
      if (voyage) {
        // A stalled renderer must not keep the failed test from closing its page.
        const trace = await Promise.race([
          voyage.evaluate(read => read()).catch(error => error.message.split('\n')[0]),
          delay(1000, 'renderer did not answer', { ref: false })
        ]);
        const loading = [...pending].slice(0, 4).map(r => new URL(r.url()).pathname);
        sub.diagnostic('Fogharbor ' + JSON.stringify({ trace, errors, loading, failed: failed.slice(0, 4) }));
      }
    } finally {
      await page.close();
    }
  });
  async function watchVoyage(button = null) {
    page.on('request', request => pending.add(request));
    page.on('requestfinished', request => pending.delete(request));
    page.on('requestfailed', request => {
      pending.delete(request);
      failed.push([new URL(request.url()).pathname, request.failure()?.errorText]);
    });
    page.on('response', response => {
      if (response.status() >= 400) failed.push([new URL(response.url()).pathname, response.status()]);
    });
    voyage = await page.evaluateHandle(button => {
      const { runtime, wing } = window.__wingController;
      const events = [];
      const note = (event, detail) => events.push([Math.round(performance.now()), event, detail]);
      const state = () => {
        const game = runtime.rawGame;
        const loop = game?.browser?.loop;
        const host = game?.browser?.host?.getStatus();
        const reported = runtime.latestState;
        return {
          current: wing.scenes.current,
          reported: reported?.scene,
          time: reported?.time,
          round: runtime.round,
          updates: runtime.frameCount,
          frames: loop?.snapshot().frames,
          lastSerial: host?.lastSerial,
          pendingFrames: host?.pendingFrames,
          firstSubmitMs: game?.browser?.getStartupTiming?.().firstSubmitMs,
          loop: loop?.state,
          paused: game?.paused,
          errors: runtime.errors.slice(0, 2)
        };
      };
      note('title ready', state());
      for (const type of ['pointerdown', 'pointerup', 'pointercancel']) {
        window.addEventListener(type, e => note(type, [e.pointerId, e.clientX, e.clientY]), true);
      }
      runtime.rawGame.browser.pointer.observe(({ kind, contact, target, reason }) => {
        note(kind, { id: contact.session.pointerId, button: button ? button === target : undefined, reason });
      });
      let current = wing.scenes.current;
      window.addEventListener('wing-stage-event', ({ detail }) => {
        if (detail.type === 'funnel-event' && detail.event === 'level_start') note('level_start', detail.at);
        if (detail.type === 'scenes-updated' && detail.currentScene !== current) {
          current = detail.currentScene;
          note('scene', current);
        }
      });
      let last = 'title';
      const timer = setInterval(() => {
        const reported = runtime.latestState;
        if (reported?.scene !== last) {
          last = reported?.scene;
          note('reported', state());
        }
        if (last === 'field' && reported.time > 0) {
          note('playing', state());
          clearInterval(timer);
        }
      }, 100);
      return () => ({ events, elapsed: Math.round(performance.now()), final: state() });
    }, button);
  }
  return { errors, watchVoyage };
}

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
      const { errors, watchVoyage } = watchPage(page, sub);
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
        let before = await counts();
        assert.ok(Object.keys(before).length > 0);
        const leftByRestart = async () => {
          await control.dispose();
          await page.evaluate(() => window.__wingController.wing.scenes.goto('title'));
          control = await opening();
          const after = await counts();
          const left = Object.keys(after).filter(location => after[location] > Math.max(1, before[location] ?? 0));
          before = after;
          return left;
        };
        let left = await leftByRestart();
        // Lamplit Verse opens a canvas of its own for the faces of its slips just after its title first shows, which on
        // a slow computer may be after the first count, and keeps it. The engine listens for that canvas as well.
        const ofCanvas = location => location.startsWith('document/visibilitychange/');
        if (id === 'lamplit-verse' && left.length && left.every(ofCanvas)) left = await leftByRestart();
        assert.deepEqual(left, [], id + ' left duplicate handlers');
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
      if (id === 'fogharbor-lamplighter') await watchVoyage(control);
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
    const { errors, watchVoyage } = watchPage(page, sub);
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
    await watchVoyage();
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

  await t.test('Fogharbor keeps the unfinished field hidden until the last landmark arrives', async sub => {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true });
    const { errors } = watchPage(page, sub);
    await page.goto(previewOrigin + '/stage.html?project=fogharbor-lamplighter');
    const timeout = { timeout: 90_000 };
    await page.waitForFunction(() => window.__wingController?.runtime.latestState?.scene === 'title', null, timeout);
    // Hold a real, non-preloaded texture. Let the render loop and all other loads proceed normally.
    const asset = await page.evaluate(
      () => new URL(window.__wingController.wing.asset('mark-post'), location.href).href
    );
    const { origin, pathname } = new URL(asset);
    const match = url => url.origin === origin && url.pathname === pathname;
    const gate = Promise.withResolvers();
    await page.route(
      match,
      async route => {
        await gate.promise;
        if (!page.isClosed()) await route.continue();
      },
      { times: 1 }
    );
    const checkFrame = async loading => {
      const serial = await page.evaluate(
        () => window.__wingController.runtime.rawGame.browser.host.getStatus().lastSerial
      );
      await page.waitForFunction(
        previous => {
          const { runtime } = window.__wingController;
          if (runtime.errors.length) throw Error(runtime.errors.join(', '));
          return runtime.rawGame.browser.host.getStatus().lastSerial > previous;
        },
        serial,
        timeout
      );
      const view = await page.evaluate(() => {
        const ctrl = window.__wingController;
        const boxes = ctrl.getEntityScreenBoxes();
        const keeper = ctrl.wing.table('characters', []).find(row => row.id === 'cen');
        return {
          scene: ctrl.wing.scenes.current,
          loading: boxes.some(box => box.id === 'departure-light'),
          landmark: boxes.some(box => box.id === 'mark-post'),
          hud: ctrl.getShownWords().includes(keeper[ctrl.wing.language]),
          playing: ctrl.runtime.latestState.time > 0,
          errors: ctrl.runtime.errors
        };
      });
      assert.deepEqual(view, {
        scene: 'field',
        loading,
        landmark: !loading,
        hud: !loading,
        playing: !loading,
        errors: []
      });
    };
    try {
      const [x, y] = openings['fogharbor-lamplighter'];
      await Promise.all([page.waitForRequest(req => match(new URL(req.url())), timeout), page.touchscreen.tap(x, y)]);
      await page.setViewportSize({ width: 1180, height: 570 });
      await page.waitForFunction(() => window.__wingController.runtime.rawGame.screen.width > 960, null, timeout);
      await checkFrame(true);
      assert.equal(await page.evaluate(() => window.__wingController.runtime.latestState.time), 0);
    } finally {
      gate.resolve();
    }
    await page.waitForFunction(
      () => {
        const { runtime } = window.__wingController;
        if (runtime.errors.length) throw Error(runtime.errors.join(', '));
        return runtime.latestState.scene === 'field' && runtime.latestState.time > 0;
      },
      null,
      timeout
    );
    await checkFrame(false);
    assert.deepEqual(errors, []);
  });

  await t.test('Fogharbor retries failed equipment on the same voyage, including after Continue', async sub => {
    const viewport = { width: 960, height: 540 };
    const page = await browser.newPage({ viewport, hasTouch: true });
    const { errors, watchVoyage } = watchPage(page, sub);
    const timeout = { timeout: 90_000 };
    await page.goto(previewOrigin + '/stage.html?project=fogharbor-lamplighter');
    const [x, y] = openings['fogharbor-lamplighter'];
    await page.waitForFunction(
      ({ x, y }) => {
        if (window.__stageBootError) throw Error(window.__stageBootError);
        const runtime = window.__wingController?.runtime;
        return runtime?.latestState?.scene === 'title' && document.elementFromPoint(x, y) === runtime.rawGame.canvas;
      },
      { x, y },
      timeout
    );
    await watchVoyage();
    const warnings = [];
    page.on('console', message => {
      if (message.type() === 'warning' && message.text().includes('[Fogharbor]')) warnings.push(message.text());
    });
    const log = await page.evaluateHandle(() => {
      const events = { starts: 0, rejections: [] };
      window.addEventListener('unhandledrejection', e => events.rejections.push(String(e.reason)));
      window.addEventListener('wing-stage-event', ({ detail }) => {
        if (detail.type === 'funnel-event' && detail.event === 'level_start') events.starts++;
      });
      return events;
    });
    const [gear, post, wick] = await page.evaluate(() =>
      ['gear-wire', 'mark-post', 'gear-wick'].map(
        id => new URL(window.__wingController.wing.asset(id), location.href).pathname
      )
    );
    const matches = path => url => url.origin === previewOrigin && url.pathname === path;
    const requested = path => page.waitForRequest(r => matches(path)(new URL(r.url())), timeout);
    const scene = (name, afterFrame = -1) =>
      page.waitForFunction(
        ({ name, log, x, y, afterFrame }) => {
          const { wing, runtime } = window.__wingController;
          if (runtime.errors.length || log.rejections.length)
            throw Error([...runtime.errors, ...log.rejections].join());
          const state = runtime.latestState;
          if (runtime.frameCount <= afterFrame || wing.scenes.current !== name || state?.scene !== name) return false;
          if (name === 'title') {
            return runtime.rawGame.browser.stage.hitTest(x, y)?.label?.text === wing.text('resume');
          }
          if (name === 'departure-error') {
            return window.__wingController.getEntityScreenBoxes().some(box => box.id === 'departure-retry');
          }
          return name !== 'field' || state.time > 0;
        },
        { name, log, x, y, afterFrame },
        timeout
      );
    const checkpoint = () =>
      page.evaluate(() => {
        const { run, career } = window.__wingController.wing.progress.load('auto');
        return { id: run.id, seed: run.seed, voyages: career.voyages, runs: career.runs, coins: career.coins };
      });
    const zh = await page.evaluate(() => window.__wingController.wing.language === 'zh');
    const retry = () => page.touchscreen.tap(608, 348);

    // Let a landmark and another piece of equipment finish after their field has closed.
    // The latter uses loadTexture directly. Its late lease must be released so a later visit loads it anew.
    const late = Promise.withResolvers();
    let wickRequests = 0;
    await page.route(matches(wick), async route => {
      wickRequests++;
      await late.promise;
      if (!page.isClosed()) await route.continue();
    });
    await page.route(matches(post), async route => {
      await late.promise;
      if (!page.isClosed()) await route.continue();
    });
    sub.after(() => late.resolve());
    let voyage;
    for (const action of ['start', 'retry', 'leave', 'resume']) {
      if (action === 'leave') {
        await page.touchscreen.tap(352, 348);
        await scene('title');
      }
      const fail = Promise.withResolvers();
      await page.route(
        matches(gear),
        async route => {
          await fail.promise;
          if (!page.isClosed()) await route.abort('failed');
        },
        { times: 1 }
      );
      let field, beforeExit;
      try {
        await Promise.all([
          requested(gear),
          action === 'start' && requested(post),
          action === 'start' && requested(wick),
          action === 'retry' ? retry() : page.touchscreen.tap(x, y)
        ]);
        field = await page.evaluateHandle(() => window.__wingController.wing.scenes.scope);
        const loading = await field.evaluate(scope => {
          const c = window.__wingController;
          return (
            scope.state === 'open' &&
            c.wing.scenes.current === 'field' &&
            c.getEntityScreenBoxes().some(box => box.id === 'departure-light')
          );
        });
        assert.ok(loading, action);
        voyage ??= await checkpoint();
        assert.ok(voyage.id && voyage.voyages === 1);
        if (action === 'leave') {
          // The editor switches back while setup is still pending. Resolve the blocked request only afterwards.
          beforeExit = await page.evaluate(() => {
            const { wing, runtime } = window.__wingController;
            void wing.scenes.goto('title');
            return runtime.frameCount;
          });
        }
      } finally {
        fail.resolve();
      }
      await scene(action === 'leave' ? 'title' : 'departure-error', beforeExit);
      assert.ok(await field.evaluate(scope => scope.state === 'closed' && scope.signal.aborted));
      if (action === 'leave') {
        assert.deepEqual(await checkpoint(), voyage);
        assert.equal(warnings.length, 2);
        continue;
      }
      assert.match(warnings.at(-1) ?? '', /ASSET_LOAD_FAILED/);
      if (action === 'start') {
        const responses = [post, wick].map(asset =>
          page.waitForResponse(r => matches(asset)(new URL(r.url())), timeout)
        );
        late.resolve();
        for (const response of await Promise.all(responses)) {
          assert.equal(response.status(), 200);
          assert.equal(await response.finished(), null);
        }
        await page.setViewportSize({ width: 1180, height: 570 });
        await page.waitForFunction(() => window.__wingController.runtime.rawGame.screen.width > 960, null, timeout);
        await page.setViewportSize(viewport);
        await page.waitForFunction(() => window.__wingController.runtime.rawGame.screen.width === 960, null, timeout);
      }
      const { words, buttons, ids, time } = await page.evaluate(() => {
        const c = window.__wingController;
        return {
          words: c.getShownWords(),
          buttons: [608, 352].map(x => c.runtime.rawGame.browser.stage.hitTest(x, 348)?.label?.text),
          ids: c.getEntityScreenBoxes().map(box => box.id),
          time: c.runtime.latestState.time
        };
      });
      assert.ok(words.includes(zh ? '海图加载失败' : 'Could not load the harbor'), JSON.stringify(words));
      assert.deepEqual(buttons, zh ? ['重试', '返回标题'] : ['Retry', 'Back to title']);
      assert.equal(time, 0);
      assert.ok(!ids.includes('departure-light') && !ids.includes('mark-post'));
      assert.deepEqual(await checkpoint(), voyage);
    }
    const [loaded] = await Promise.all([page.waitForResponse(r => matches(gear)(new URL(r.url())), timeout), retry()]);
    assert.equal(loaded.status(), 200);
    await scene('field');
    assert.deepEqual(await checkpoint(), voyage);
    const ids = await page.evaluate(() => window.__wingController.getEntityScreenBoxes().map(box => box.id));
    assert.ok(ids.includes('mark-post') && !ids.some(id => id.startsWith('departure-')));
    assert.equal(warnings.length, 3);
    assert.ok(wickRequests > 1, 'the failed field retained the late equipment texture');
    assert.deepEqual(await log.jsonValue(), { starts: 1, rejections: [] });
    assert.deepEqual(errors, []);
  });
});

test('a failed stage texture or painting readback leaves the template playable', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the templates in Chromium'
}, async t => {
  const { chromium } = await import('playwright-core');
  const app = await createWingServer({ port: 0, engineSources: null });
  t.after(() => app.close());
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  async function open(sub, id, setup) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true });
    const { errors } = watchPage(page, sub);
    await page.addInitScript(() => {
      window.failures = [];
      window.starts = 0;
      addEventListener('unhandledrejection', e => window.failures.push(String(e.reason)));
      addEventListener('wing-stage-event', ({ detail }) => {
        if (detail.type === 'funnel-event' && detail.event === 'level_start') window.starts++;
      });
    });
    await setup?.(page);
    await page.goto(previewOrigin + '/stage.html?project=' + id);
    const wait = (name, phase, round = 0) =>
      page.waitForFunction(
        ({ name, phase, round }) => {
          const c = window.__wingController;
          const errors = c?.runtime.errors ?? [];
          if (window.__stageBootError || window.failures.length || errors.length)
            throw Error(window.__stageBootError || [...window.failures, ...errors].join());
          const state = c?.runtime.latestState;
          return (
            c?.wing.scenes.current === name &&
            state?.scene === name &&
            c.runtime.round >= round &&
            (!phase || state.phase === phase) &&
            (name !== 'level' || state.elapsed > 0.2)
          );
        },
        { name, phase, round },
        { timeout: 90_000 }
      );
    await wait('title');
    return { page, wait, errors };
  }

  await t.test(
    'Stitch of Light continues the saved attempt after missing files and an unbound slot are restored',
    async sub => {
      const missing = new Set(['tiles-alley', 'confetti']);
      const refused = new Set();
      const { page, wait, errors } = await open(sub, 'stitch-of-light', async page => {
        for (const asset of missing) {
          await page.route('**/assets/' + asset + '.png*', route => {
            if (!missing.has(asset)) return route.continue();
            refused.add(asset);
            return route.fulfill({ status: 404, body: 'missing ' + asset });
          });
        }
      });
      // Reuse an isolated game scope across scene changes. A missing audio device must be
      // retried, but it must not leave a cleanup or settings listener behind on each attempt.
      const audio = await page.evaluate(async () => {
        const { setupAudio } = await import('/games-live/stitch-of-light/src/audio.ts');
        const scope = window.__wingController.runtime.rawGame.engine.createScope();
        const game = { scope, sfx: { define() {} } };
        let listeners = 0,
          attempts = 0;
        const wing = {
          table: () => [],
          settings: {
            values: { music: 0, voice: 0 },
            onChange() {
              listeners++;
              return () => {
                listeners--;
              };
            }
          }
        };
        const Device = window.AudioContext;
        const samples = [];
        try {
          window.AudioContext = class extends Device {
            constructor(...args) {
              if (++attempts <= 2) throw Error('Device unavailable');
              super(...args);
            }
          };
          for (let n = 0; n < 4; n++) {
            setupAudio(game, wing);
            samples.push([scope.size, listeners]);
          }
        } finally {
          window.AudioContext = Device;
          scope.dispose();
        }
        return { samples, attempts, listeners };
      });
      assert.deepEqual(audio.samples, [
        [1, 1],
        [1, 1],
        [1, 1],
        [1, 1]
      ]);
      assert.equal(audio.attempts, 3, 'the recovered device should be reused');
      assert.equal(audio.listeners, 0);
      const original = await page.evaluate(() => window.__wingController.runtime.round);
      const save = () =>
        page.evaluate(() => {
          const { levelId, heroId, attempt } = window.__wingController.wing.progress.load('auto').run;
          return { levelId, heroId, attempt };
        });
      const [x, y] = openings['stitch-of-light'];
      await page.touchscreen.tap(x, y);
      await wait('title', 'title', original + 2);
      assert.ok(refused.has('tiles-alley'));
      const failed = await save();
      assert.equal(failed.attempt, 1);
      missing.delete('tiles-alley');
      // The game scope also owns other levels' background loads and the fading retry message.
      // Observe this attempt's public registrations instead, without retaining or releasing any assets ourselves.
      const observeLevel = () =>
        page.evaluateHandle(() => {
          const { wing, runtime } = window.__wingController;
          const scopes = Object.getPrototypeOf(wing.scenes.scope);
          const assets = Object.getPrototypeOf(runtime.rawGame.engine.assets);
          const { use } = scopes;
          const { acquire } = assets;
          const objects = [];
          const textures = [];
          scopes.use = function (item) {
            const result = use.call(this, item);
            if (wing.scenes.current === 'level') {
              const kind = item.worldToScreen ? 'camera' : item.tileAt ? 'map' : item.burst ? 'emitter' : null;
              if (kind) objects.push({ kind, item, owner: this, level: wing.scenes.scope });
            }
            return result;
          };
          assets.acquire = function (ref, ...args) {
            const result = acquire.call(this, ref, ...args);
            if (wing.scenes.current === 'level' && typeof ref.id === 'string') {
              const name = ref.id.startsWith('data:image/png;')
                ? 'chip'
                : /\/(tiles-alley|shadow-atlas|spark)\.png(?:\?|$)/.exec(ref.id)?.[1];
              if (name)
                result.then(
                  lease => textures.push({ name, lease }),
                  () => {}
                );
            }
            return result;
          };
          return () => {
            scopes.use = use;
            assets.acquire = acquire;
            const retained = [];
            for (const { kind, item, owner, level } of objects) {
              if (
                owner !== level ||
                level.state !== 'closed' ||
                level.size !== 0 ||
                item.state !== 'closed' ||
                (item.display && !item.display.isDisposed)
              )
                retained.push(kind);
            }
            for (const { name, lease } of textures) {
              try {
                void lease.value;
                retained.push(name);
              } catch (error) {
                if (error.code !== 'ASSET_LEASE_RELEASED') throw error;
              }
            }
            return { retained, objects: objects.map(o => o.kind).sort(), textures: textures.map(t => t.name).sort() };
          };
        });
      // Failing later, after the map and emitters were created, used to retain them on every retry.
      for (let n = 0; n < 2; n++) {
        refused.clear();
        const observer = await observeLevel();
        let check;
        try {
          const round = await page.evaluate(() => window.__wingController.runtime.round);
          await page.touchscreen.tap(x, y);
          await wait('title', 'title', round + 2);
          assert.ok(refused.has('confetti'));
          assert.deepEqual(await save(), failed);
          const start = await page.evaluate(() => window.__wingController.runtime.frameCount);
          await page.waitForFunction(start => window.__wingController.runtime.frameCount >= start + 20, start);
        } finally {
          try {
            check = await observer.evaluate(finish => finish());
          } finally {
            await observer.dispose();
          }
        }
        assert.deepEqual(check.objects, ['camera', 'emitter', 'emitter', 'map']);
        assert.deepEqual(check.textures, ['chip', 'shadow-atlas', 'spark', 'tiles-alley']);
        assert.deepEqual(check.retained, [], 'a failed attempt retained level resources: ' + check.retained.join(', '));
      }
      missing.clear();
      // An empty slot has no URL to request, so a missing-file response cannot cover this path.
      const { url, round } = await page.evaluate(async () => {
        const c = window.__wingController;
        const url = c.wing.asset('spark');
        await c.setSlot('spark', null);
        return { url, round: c.runtime.round };
      });
      assert.ok(url);
      assert.equal(await page.evaluate(() => window.__wingController.wing.asset('spark')), null);
      await page.touchscreen.tap(x, y);
      await wait('title', 'title', round + 2);
      assert.deepEqual(await save(), failed);
      await page.evaluate(url => window.__wingController.setSlot('spark', url), url);
      await page.touchscreen.tap(x, y);
      await wait('level');
      assert.deepEqual(await save(), failed);
      assert.equal(await page.evaluate(() => window.starts), 1);
      assert.deepEqual(errors, []);
    }
  );

  await t.test('Inkfeather can open and close the scroll when its painting cannot be read back', async sub => {
    const { page, wait, errors } = await open(sub, 'inkfeather-seven');
    await page.evaluate(() => {
      // Fail only the detached report canvas (574 by 314 at double density). Leave the stage and the atlas intact.
      const read = CanvasRenderingContext2D.prototype.getImageData;
      window.blocked = 0;
      CanvasRenderingContext2D.prototype.getImageData = function (...args) {
        if (this.canvas.width === 1148 && this.canvas.height === 628) {
          window.blocked++;
          throw new DOMException('Readback unavailable', 'SecurityError');
        }
        return read.apply(this, args);
      };
      return window.__wingController.wing.scenes.goto('end');
    });
    const drawn = () =>
      page.evaluate(() => {
        // The route and destination are painted on a sprite above the island chart. A blank mount is a failed fallback.
        const pending = [window.__wingController.runtime.rawGame.ui];
        while (pending.length) {
          const node = pending.pop();
          if (node.x === 27 && node.y === 61 && node.graphics && !node.numChildren) {
            const { width, height } = node.getBounds();
            if (width >= 14 && height >= 14) return true;
          }
          for (let i = 0; i < node.numChildren; i++) pending.push(node.getChildAt(i));
        }
        return false;
      });
    await wait('end', 'results');
    assert.ok(await page.evaluate(() => window.blocked > 0));
    assert.ok(await drawn(), 'a route is drawn on the report');
    await page.touchscreen.tap(448, 498);
    await wait('scroll', 'results');
    assert.ok(await page.evaluate(() => window.blocked > 1));
    assert.ok(await drawn(), 'the route is also available on the scroll');
    await page.touchscreen.tap(480, 270);
    await wait('end', 'results');
    await page.touchscreen.tap(91, 498);
    await wait('title');
    assert.deepEqual(errors, []);
  });
});
