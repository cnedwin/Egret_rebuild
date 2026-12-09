// SPDX-License-Identifier: Apache-2.0
// The actual Play entry in a real browser: a repeating timer is called once for every time it falls due in seconds of
// play, however many of those fall in one step, at a time scale of 8 and after a long frame alike, and keeps its phase.
// Timers made in a step wait for the next one, and none is called after the game ends or starts again from inside
// one. The page's frames are the browser's own; a long frame is made by holding the page busy in an update.
//
//   node tests/web/play-timers-browser.mjs <absolute Playwright index.mjs> <new absolute output directory>
//     <absolute browser executable>
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFloatingStickServer, route } from '../../examples/play/verify-floating-stick.mjs';

const [library, output, executablePath] = process.argv.slice(2);
if (![library, output, executablePath].every(file => file && path.isAbsolute(file)))
  throw Error(
    'Usage: node tests/web/play-timers-browser.mjs <Playwright index.mjs> <new output directory> <browser executable>'
  );
await mkdir(output, { recursive: false });
const { chromium } = await import(pathToFileURL(library).href);
const { server, origin } = await createFloatingStickServer();
let browser;
const report = { pass: false, checks: [], errors: [], cases: {} };
const check = (name, condition, detail) => {
  report.checks.push({ name, pass: Boolean(condition), ...(detail === undefined ? {} : { detail }) });
  assert.ok(condition, name + (detail === undefined ? '' : ': ' + JSON.stringify(detail)));
};
try {
  browser = await chromium.launch({
    executablePath,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  report.browser = browser.version();
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', error => report.errors.push(String(error)));
  await page.goto(origin + route);
  const cases = await page.evaluate(async () => {
    const { play } = await import('@egret/engine/play');
    const frames = count =>
      new Promise(resolve => {
        const next = left => (left === 0 ? resolve() : requestAnimationFrame(() => next(left - 1)));
        next(count);
      });
    // Each step ends with the game's update, after its timers: what a probe reads there is the state of the step.
    let probe;
    const faults = [];
    const game = await play({
      width: 160,
      height: 90,
      backend: 'webgl2',
      audio: false,
      onError: error => faults.push(String(error?.code ?? error)),
      update: (seconds, g) => probe?.(seconds, g)
    });
    /**
     * Calls of a repeat made at `start` every `every` seconds, as each step ends: how many came, and how many were due.
     * A call due within a millionth of a second of the end of a step may fall either side of it, as sums of seconds
     * round.
     */
    const watch = (every, start, calls) => {
      const steps = [];
      probe = (seconds, g) => {
        const at = (g.time - start) / every;
        steps.push({ time: g.time, seconds, least: Math.floor(at - 1e-6), most: Math.floor(at + 1e-6), calls: calls.length });
      };
      return steps;
    };
    const late = (steps, every, start, calls) => {
      // A call comes in the step in which it falls due, never before: the k-th at or after start + k × every.
      const early = calls.filter((time, index) => time < start + (index + 1) * every - 1e-6).length;
      const short = steps.filter(step => step.calls < step.least || step.calls > step.most);
      return { early, short: short.slice(0, 5), shortSteps: short.length };
    };
    const result = { faults };
    try {
      // A. At a time scale of 8 a step of a sixtieth of a second is about 0.13 s of play, and even one of a two
      // hundred and fortieth is 0.033 s: several calls of a repeat of 0.01 s fall in it.
      game.timeScale = 8;
      {
        const calls = [],
          start = game.time,
          every = 0.01;
        const end = game.every(every, () => calls.push(game.time));
        const steps = watch(every, start, calls);
        await frames(40);
        probe = undefined;
        end();
        result.scaled = {
          steps: steps.length,
          calls: calls.length,
          most: Math.max(...steps.map((step, index) => step.calls - (index === 0 ? 0 : steps[index - 1].calls))),
          ...late(steps, every, start, calls)
        };
      }
      // B. A long frame: an update that holds the page a quarter of a second makes the next step as long as a step
      // may be, a tenth of a second, in which five calls of a repeat of 0.02 s fall.
      game.timeScale = 1;
      {
        const calls = [],
          start = game.time,
          every = 0.02;
        const end = game.every(every, () => calls.push(game.time));
        const steps = watch(every, start, calls);
        const watching = probe;
        let held = 0;
        probe = (seconds, g) => {
          watching(seconds, g);
          if (steps.length % 6 === 3 && held < 3) {
            held++;
            const until = performance.now() + 250;
            while (performance.now() < until);
          }
        };
        await frames(24);
        probe = undefined;
        end();
        const counts = steps.map((step, index) => step.calls - (index === 0 ? 0 : steps[index - 1].calls));
        result.long = {
          steps: steps.length,
          calls: calls.length,
          longest: Math.max(...steps.map(step => step.seconds)),
          most: Math.max(...counts),
          ...late(steps, every, start, calls)
        };
      }
      // C. A timer made inside a timer waits for the next step, even at a time scale of 8 and a delay of 0.
      game.timeScale = 8;
      {
        let updates = 0;
        const made = [];
        probe = () => updates++;
        const end = game.every(0.01, () => {
          if (made.length < 6) {
            const entry = { madeIn: updates, calledIn: -1 };
            made.push(entry);
            game.after(0, () => (entry.calledIn = updates));
          }
        });
        await frames(10);
        end();
        probe = undefined;
        result.nested = made;
      }
      // D. A repeat that calls itself off partway through a step is called no more.
      {
        let count = 0;
        const end = game.every(0.01, () => {
          count++;
          if (count === 2) end();
        });
        await frames(10);
        result.selfEnded = count;
      }
      // E. A repeat that starts the game again partway through a step is called no more, in the old game or the new.
      {
        let count = 0;
        game.every(0.01, () => {
          count++;
          if (count === 2) void game.restart();
        });
        await frames(10);
        result.restarted = { count, time: game.time };
      }
      // F. A repeat that ends the game partway through a step is called no more.
      {
        game.timeScale = 8;
        let count = 0;
        game.every(0.01, () => {
          count++;
          if (count === 3) void game.dispose();
        });
        await frames(10);
        result.disposed = { count, state: game.browser.loop.state };
      }
    } finally {
      await game.dispose();
    }
    return result;
  });
  report.cases = cases;
  check('no game faults', cases.faults.length === 0, cases.faults);
  check('at a time scale of 8 every due repeat is called in its step', cases.scaled.shortSteps === 0, cases.scaled);
  check('at a time scale of 8 a step holds several calls', cases.scaled.most >= 2, cases.scaled);
  check('at a time scale of 8 no call comes early', cases.scaled.early === 0, cases.scaled);
  check('after a long frame every due repeat is called in its step', cases.long.shortSteps === 0, cases.long);
  check('a long frame made a long step', cases.long.longest > 0.09, cases.long);
  check('a long step holds several calls', cases.long.most >= 4, cases.long);
  check('after a long frame no call comes early', cases.long.early === 0, cases.long);
  check(
    'a timer made in a step is called in the next',
    cases.nested.length === 6 && cases.nested.every(entry => entry.calledIn === entry.madeIn + 1),
    cases.nested
  );
  check('a repeat that ends itself is called no more', cases.selfEnded === 2, cases.selfEnded);
  check('a repeat that restarts the game is called no more', cases.restarted.count === 2, cases.restarted);
  check(
    'a repeat that ends the game is called no more',
    cases.disposed.count === 3 && cases.disposed.state === 'closed',
    cases.disposed
  );
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(
    JSON.stringify({
      pass: report.pass,
      browser: report.browser,
      checks: report.checks.map(entry => (entry.pass ? 'PASS ' : 'FAIL ') + entry.name),
      errors: report.errors,
      failure: report.failure
    })
  );
}
