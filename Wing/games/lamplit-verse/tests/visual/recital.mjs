// Exercise the real Wing settings and the same entry points a tap uses.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.WING_BROWSER_EXE,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});

try {
  for (const calm of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 450, height: 800 } });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(process.env.WING_GAME_URL || 'http://127.0.0.1:42874/');
    await page.waitForFunction(() => window.__wingController?.wing.scenes.current === 'title');
    const report = await page.evaluate(async calm => {
      const { wing, runtime } = window.__wingController;
      const game = runtime.wrappedGame;
      const module = path => {
        const resource = performance
          .getEntriesByType('resource')
          .find(entry => new URL(entry.name).pathname.endsWith('/src/' + path + '.ts'));
        return import(resource.name);
      };
      const { data } = await module('data');
      const { startRun } = await module('session');
      const { tableActions } = await module('scenes/table');
      const { evaluateVerse } = await module('verse');
      const { scoreRecital, recitalPitch } = await module('recital');
      const { openingCards, startingSeals } = data.runRules[0];
      const bill = evaluateVerse(openingCards, startingSeals);
      const expectedNotes = scoreRecital(bill, 0, data.encounters[0].target)
        .beats.filter(beat => beat.note !== null)
        .map(beat => recitalPitch(beat.note));
      const events = [],
        notes = [],
        motion = { shake: 0, hitStop: 0 };
      wing.settings.set({ calm });
      const track = wing.commercial.track.bind(wing.commercial);
      wing.commercial.track = (name, props) => {
        events.push({ name, ...props });
        return track(name, props);
      };
      for (const key of Object.keys(motion)) {
        const original = runtime.rawGame[key].bind(runtime.rawGame);
        runtime.rawGame[key] = (...args) => {
          motion[key]++;
          return original(...args);
        };
      }
      async function waitFor(check) {
        const until = performance.now() + 25000;
        while (!check()) {
          if (performance.now() > until) throw Error('Timed out waiting for the next desk action');
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      }
      startRun(game, wing);
      await waitFor(() => wing.scenes.current === 'table' && tableActions.ready());
      const sound = game.sfx.play.bind(game.sfx);
      game.sfx.play = (id, options) => {
        if (id === 'sfx-step') notes.push(options.pitch);
        return sound(id, options);
      };
      openingCards.forEach(id => tableActions.select(id));
      if (!tableActions.play()) throw Error('Opening verse was declined');
      await waitFor(() => wing.scenes.current === 'result');
      return { motion, notes, expectedNotes, events, score: bill.total, errors: runtime.errors };
    }, calm);
    assert.deepEqual(errors, []);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.notes, report.expectedNotes);
    for (const count of Object.values(report.motion)) assert.ok(calm ? count === 0 : count > 0);
    assert.deepEqual(
      report.events.map(e => e.name),
      ['run_start', 'level_start', 'tutorial_complete', 'level_win']
    );
    for (const event of report.events) {
      assert.equal(event.level, 1);
      assert.ok(Number.isFinite(event.seconds) && event.seconds >= 0);
    }
    assert.equal(report.events.at(-1).score, report.score);
    console.log(JSON.stringify({ calm, score: report.score, notes: report.notes.length, ...report.motion }));
    await page.close();
  }
} finally {
  await browser.close();
}
