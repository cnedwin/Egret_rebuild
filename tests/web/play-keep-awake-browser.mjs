// SPDX-License-Identifier: Apache-2.0
// Keeping the screen awake through the actual Play browser entry, with a wake lock scripted by this fixture in place
// of the page's own. It checks what Play asks of the lock from keepAwake, restart and dispose, and what it reads back;
// not whether a screen stays on, and not what a browser's own lock does when its page is hidden.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFloatingStickServer, route } from '../../examples/play/verify-floating-stick.mjs';

const [library, output, executablePath] = process.argv.slice(2);
if (![library, output, executablePath].every(file => file && path.isAbsolute(file)))
  throw Error(
    'Usage: node tests/web/play-keep-awake-browser.mjs <Playwright index.mjs> <new output directory> <browser executable>'
  );
await mkdir(output, { recursive: false });
const { chromium } = await import(pathToFileURL(library).href);
const { server, origin } = await createFloatingStickServer();
let browser;
const report = { pass: false, checks: [], errors: [] };
try {
  browser = await chromium.launch({
    executablePath,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  report.browser = browser.version();
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', error => report.errors.push(String(error)));
  await page.goto(origin + route);
  const seen = await page.evaluate(async () => {
    const { play } = await import('@egret/engine/play');
    // The page's own lock is an accessor of Navigator.prototype; this own property stands in front of it until the end.
    const asked = [],
      locks = [];
    class Lock extends EventTarget {
      released = false;
      releases = 0;
      release() {
        this.releases++;
        if (!this.released) {
          this.released = true;
          this.dispatchEvent(new Event('release'));
        }
        return Promise.resolve();
      }
    }
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request(type) {
          asked.push(type);
          const lock = new Lock();
          locks.push(lock);
          return Promise.resolve(lock);
        }
      }
    });
    const seen = {};
    let game;
    try {
      game = await play({ width: 320, height: 180, backend: 'webgl2', audio: false });
      seen.before = game.wakeLock;
      seen.offFirst = await game.keepAwake(false);
      seen.askedAfterOff = asked.length;
      const first = game.keepAwake(true);
      seen.askedInCall = asked.slice();
      seen.pending = game.wakeLock;
      seen.first = await first;
      seen.again = await game.keepAwake(true);
      seen.held = game.wakeLock;
      seen.askedOnce = asked.length;
      try {
        game.keepAwake('yes');
        seen.refused = null;
      } catch (error) {
        seen.refused = error?.code ?? String(error);
      }
      seen.off = await game.keepAwake(false);
      seen.releasedOff = locks[0].released;
      seen.on = await game.keepAwake(true);
      await game.restart();
      seen.afterRestart = game.wakeLock;
      seen.releasedByRestart = locks[1].released;
      await game.dispose();
      seen.releasedByDispose = locks[1].releases === 1;
      seen.disposed = game.wakeLock;
      seen.late = await game.keepAwake(true);
      seen.askedInAll = asked.length;
    } finally {
      delete navigator.wakeLock;
      await game?.dispose();
    }
    seen.ownPropertyGone = !Object.prototype.hasOwnProperty.call(navigator, 'wakeLock');
    return seen;
  });
  report.seen = seen;
  const check = (name, condition) => {
    assert.ok(condition, name + ': ' + JSON.stringify(seen));
    report.checks.push(name);
  };
  check('off before anything is asked, and letting go first asks nothing', seen.before === 'off' && seen.offFirst === 'off' && seen.askedAfterOff === 0);
  check('the screen lock is asked for within the call', seen.askedInCall.length === 1 && seen.askedInCall[0] === 'screen' && seen.pending === 'pending');
  check('held once answered; asking again asks nothing', seen.first === 'held' && seen.again === 'held' && seen.held === 'held' && seen.askedOnce === 1);
  check('what is not true or false is refused as play refuses', seen.refused === 'PLAY_OPTIONS_INVALID');
  check('letting go releases the lock', seen.off === 'off' && seen.releasedOff === true);
  check('a restart leaves the lock as it is', seen.on === 'held' && seen.afterRestart === 'held' && seen.releasedByRestart === false);
  check('dispose releases the lock once and later asks nothing', seen.releasedByDispose && seen.disposed === 'off' && seen.late === 'off' && seen.askedInAll === 2);
  check("the page's own lock is in front again", seen.ownPropertyGone);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ pass: report.pass, browser: report.browser, checks: report.checks, errors: report.errors, failure: report.failure }));
}
