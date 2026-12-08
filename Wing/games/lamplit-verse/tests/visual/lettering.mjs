// Run against a served Wing build: WING_GAME_URL, WING_BROWSER_EXE and
// PLAYWRIGHT_CORE_PATH may be set for a local installation.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const seats = [1, 6, 9, 12];
const browser = await chromium.launch({
  executablePath: process.env.WING_BROWSER_EXE,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const page = await browser.newPage({ viewport: { width: 450, height: 800 }, deviceScaleFactor: 1 });
// Wing preview serves each module below the project URL with a revision query.
// Reuse its evaluated modules so the fixture and the scene share one run.
await page.addInitScript(() => {
  performance.setResourceTimingBufferSize(4000);
  window.gameModule = path => {
    const resource = performance
      .getEntriesByType('resource')
      .find(entry => new URL(entry.name).pathname.endsWith(path));
    if (!resource) throw new Error('Game has not loaded ' + path);
    return import(resource.name);
  };
});
const failures = [];
page.on('pageerror', e => failures.push(e.message));
const output = process.env.WING_VISUAL_OUTPUT;
if (output) await mkdir(output, { recursive: true });

async function shot(seat, name) {
  const bytes = await page.screenshot({ type: 'png' });
  if (output) await writeFile(path.join(output, `e${seat}-${name}.png`), bytes);
  return bytes.toString('base64');
}

// This gate changes only when a finished texture can replace its live display.
// The game still acquires its own glyphs, bakes the normal face, and binds it to
// the real hand and draft. A screenshot can now see both sides of one swap.
await page.route('**/src/scenes/face-renderer.ts*', async route => {
  const response = await route.fetch();
  const original = await response.text();
  const instrumented = original.replace(/export\s+(async\s+)?function renderFace\(/, '$1function originalRenderFace(');
  assert.notEqual(instrumented, original, 'renderFace export missing');
  await route.fulfill({
    response,
    body:
      instrumented +
      `
    export async function renderFace(...args) {
      if(window.beforeLetterBake)await window.beforeLetterBake;
      const texture=await originalRenderFace(...args);
      if(texture && window.letterGate){
        window.stagedLetterFaces.add(args[1]);
        await window.letterGate;
      }
      return texture;
    }
  `
  });
});

async function holdSecondBeat() {
  // Mark the second real card beat at the sound event. Slow the clock to hold
  // that frame while the ordinary Egret glow and game score are on screen.
  await page.evaluate(async () => {
    const game = window.__wingController.runtime.wrappedGame,
      { tableActions } = await window.gameModule('/src/scenes/table.ts');
    const normal = game.sfx.play;
    let struck = 0;
    window.secondWord = false;
    game.sfx.play = function (id, opts) {
      const result = normal.call(this, id, opts);
      if (id === 'sfx-glyph' && ++struck === 2) {
        window.secondWord = true;
        game.timeScale = 0.001;
        game.sfx.play = normal;
      }
      return result;
    };
    if (!tableActions.play()) throw Error('Seat declined a legal two-slip line');
  });
  await page.waitForFunction(() => window.secondWord, null, { timeout: 7000 });
}

try {
  await page.goto(process.env.WING_GAME_URL || 'http://127.0.0.1:42874/');
  await page.waitForFunction(() => window.__wingController?.wing.scenes.current === 'title');
  await page.evaluate(async seats => {
    const r = await window.gameModule('/src/rules.ts'),
      m = await window.gameModule('/src/market.ts');
    const policy = await window.gameModule('/src/shop-policy.ts'),
      { chooseTableTurn } = await window.gameModule('/src/turn-policy.ts');
    const { state } = await window.gameModule('/src/state.ts');
    window.hands = new Map();
    r.beginRun(3);
    while (window.hands.size < seats.length && state.phase !== 'end') {
      if (state.phase === 'table') {
        const seat = state.encounterIndex + 1;
        if (seats.includes(seat) && !window.hands.has(seat)) window.hands.set(seat, structuredClone(state));
        const turn = chooseTableTurn();
        turn.sealOrder.forEach((id, i) => r.moveSeal(id, i));
        if (turn.action === 'play') turn.ids.forEach((id, i) => r.moveCard(id, i));
        turn.ids.forEach(id => r.toggleCard(id));
        if (turn.action === 'play') r.submitSelected();
        else r.discardSelected();
      } else {
        r.enterShop();
        for (let item = policy.chooseWares(); item; item = policy.chooseWares()) {
          if (item.slot === 'book') m.buyBook();
          else if (item.slot === 'material') m.buyMaterial(item.cardId);
          else {
            m.buySeal(item.slot);
            const move = policy.multiplyLast();
            if (move) r.moveSeal(state.sealOrder[move.from], move.to);
          }
        }
        r.leaveShop();
      }
    }
    if (window.hands.size !== seats.length) throw Error('Missing seat fixture');
  }, seats);

  for (const seat of seats) {
    const positions = await page.evaluate(async seat => {
      const controller = window.__wingController,
        wing = controller.wing;
      const game = controller.runtime.rawGame,
        { restore } = await window.gameModule('/src/rules.ts');
      const { state } = await window.gameModule('/src/state.ts'),
        { tableActions } = await window.gameModule('/src/scenes/table.ts');
      const { handPoint, draftPoint } = await window.gameModule('/src/scenes/desk-art.ts');
      await wing.scenes.goto('title');
      wing.settings.set({ language: 'zh', calm: true });
      window.stagedLetterFaces = new Set();
      window.beforeLetterBake = seat === 12 ? new Promise(resolve => (window.startLetterBake = resolve)) : null;
      window.letterGate = new Promise(resolve => (window.releaseLetters = resolve));
      if (!restore(window.hands.get(seat))) throw Error('Invalid saved seat ' + seat);
      wing.progress.save('auto', state);
      await wing.scenes.goto('table');
      if (seat === 12) {
        // These two host-sample words also belong to the player's real hand.
        // Both canonical artworks originate in the host strip, hidden on play.
        const shared = state.hostSample.bill.cardIds.filter(
          id => state.hand.includes(id) && state.cardEdits[id] === state.hostSample.cardEdits[id]
        );
        if (shared.length < 2) throw Error('Fourth-host shared-rack fixture changed');
        shared.slice(0, 2).forEach((id, i) => tableActions.swap('card', id, i + 1));
      }
      const ids = state.hand.slice(1, 3);
      if (!tableActions.draft(ids)) throw Error('Could not draft rack positions 2/3');
      // Traverse the actual placement trees for both selected cards. These
      // references also distinguish a real bitmap handover from a live fallback.
      const all = [];
      function walk(node) {
        if (node.face && node.face.views?.has(node)) all.push(node);
        for (let i = 0; i < (node.numChildren ?? 0); i++) walk(node.getChildAt(i));
      }
      walk(game.ui);
      const places = [
        ...ids.map((id, i) => ({ id, ...handPoint(i + 1), kind: 'rack', sx: 1, sy: 1 })),
        ...ids.map((id, i) => ({ ...draftPoint(i), id, kind: 'draft', sx: 73 / 94, sy: 66 / 96 }))
      ];
      window.letterViews = places.map(p =>
        all.find(node => Math.abs(node.parent?.x - p.x) < 2 && Math.abs(node.parent?.y - p.y) < 3)
      );
      if (!window.letterViews.every(Boolean)) throw Error('Missing hand/draft display nodes');
      window.letterNodes = [];
      function findLabels(node) {
        if (typeof node.text === 'string' && node.text) window.letterNodes.push(node);
        for (let i = 0; i < (node.numChildren ?? 0); i++) findLabels(node.getChildAt(i));
      }
      window.letterViews.forEach(findLabels);
      if (window.letterNodes.length < 12) throw Error('Missing native lettering before swap');
      await Promise.all(window.letterNodes.map(node => node.ready));
      return places;
    }, seat);
    // Finish both candidate images while the real letters remain visible.
    // Hiding native text to photograph the art must never influence a bake.
    if (seat !== 12)
      await page.waitForFunction(
        () => window.letterViews.every(v => window.stagedLetterFaces.has(v.face.master.source)),
        null,
        { timeout: 20000 }
      );
    await page.waitForTimeout(160);
    const before = await shot(seat, 'live');
    await page.evaluate(() =>
      window.letterNodes.forEach(text => {
        text.alpha = 0;
      })
    );
    await page.waitForTimeout(100);
    const bare = await shot(seat, 'art-only');
    await page.evaluate(() =>
      window.letterNodes.forEach(text => {
        text.alpha = 1;
      })
    );
    let beforePublication = null;
    if (seat === 12) {
      // Let Wing drop the now-hidden host glyphs while the rack and draft remain
      // visible. A slow GPU finishes its work in exactly this legal game state.
      await holdSecondBeat();
      await page.waitForTimeout(130);
      beforePublication = await shot(seat, 'counting-while-pending');
      await page.evaluate(() => {
        window.startLetterBake();
        window.beforeLetterBake = null;
      });
    }
    await page.evaluate(() => {
      window.releaseLetters();
      window.letterGate = null;
    });
    await page.waitForFunction(() => window.letterViews.every(v => v.face.images.get(v)?.textureLease), null, {
      timeout: 20000
    });
    await page.waitForTimeout(160);
    const after = await shot(seat, 'cached');

    if (seat !== 12) await holdSecondBeat();
    const scoring = await shot(seat, 'counting');
    await page.evaluate(() => {
      window.__wingController.runtime.wrappedGame.timeScale = 1;
    });

    const results = await page.evaluate(
      async ({ before, bare, after, scoring, beforePublication, positions }) => {
        async function read(encoded) {
          const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + encoded)).blob());
          const cv = document.createElement('canvas');
          cv.width = img.width;
          cv.height = img.height;
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, 0, 0);
          img.close();
          return ctx.getImageData(0, 0, cv.width, cv.height).data;
        }
        const [live, art, cached, beat] = await Promise.all([before, bare, after, scoring].map(read));
        const pending = beforePublication ? await read(beforePublication) : null;
        function value(data, x, y) {
          const i = 4 * (Math.floor(y) * 450 + Math.floor(x));
          return (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
        }
        // Use the photographed live ink as the template. A painted mountain or
        // leaf in the same area cancels against the art-only image. Allow one
        // pixel of raster rounding when the 2x texture is scaled into a draft.
        const zones = [
          ['season', -40, -44, -21, -24],
          ['rank', 15, -44, 39, -24],
          ['word', -32, -28, 32, 26]
        ];
        return positions.flatMap((p, pi) =>
          zones.map(([zone, l, t, r, b]) => {
            let ink = 0,
              matched = 0,
              beatMatch = 0,
              pendingMatch = 0;
            for (let y = Math.round(p.y + t * p.sy); y < Math.round(p.y + b * p.sy); y++) {
              for (let x = Math.round(p.x + l * p.sx); x < Math.round(p.x + r * p.sx); x++) {
                if (value(art, x, y) - value(live, x, y) < 45) continue;
                ink++;
                function survives(data) {
                  for (let dy = -1; dy <= 1; dy++)
                    for (let dx = -1; dx <= 1; dx++) {
                      if (value(art, x + dx, y + dy) - value(data, x + dx, y + dy) > 27) return true;
                    }
                  return false;
                }
                if (survives(cached)) matched++;
                if (pi === 3 && survives(beat)) beatMatch++;
                if (pending && survives(pending)) pendingMatch++;
              }
            }
            return {
              card: p.id,
              kind: p.kind,
              zone,
              ink,
              matched,
              beat: pi === 3 ? beatMatch : null,
              pending: pending ? pendingMatch : null
            };
          })
        );
      },
      { before, bare, after, scoring, beforePublication, positions }
    );
    for (const r of results) {
      const location = `seat ${seat} ${r.kind} ${r.card} ${r.zone}`;
      assert.ok(r.ink >= 8, location + ': no readable native reference (' + r.ink + ' ink pixels)');
      assert.ok(r.matched / r.ink >= 0.78, location + ': missing cached strokes ' + r.matched + '/' + r.ink);
      if (r.beat !== null)
        assert.ok(r.beat / r.ink >= 0.72, location + ': missing counting strokes ' + r.beat + '/' + r.ink);
      if (r.pending !== null)
        assert.ok(
          r.pending / r.ink >= 0.72,
          location + ': missing live strokes during pending bake ' + r.pending + '/' + r.ink
        );
    }
    const minRatio = Math.min(...results.map(r => r.matched / r.ink));
    console.log(
      `Seat ${seat}: ${results.length} cached regions, 3 mid-score regions${beforePublication ? ', 12 waiting for publication' : ''}; minimum retained strokes ${(minRatio * 100).toFixed(1)}%`
    );
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
