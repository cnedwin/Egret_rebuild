// SPDX-License-Identifier: Apache-2.0
// The actual Play entry in a real browser over a long session of music: a game that is set up again on every screen,
// defines its effects in that setup and asks for its music each time, as the games made in Egret Wing do. The page's
// own AudioContext is replaced by a subclass of this fixture that counts what is decoded and which looped parts are
// started, stopped and ended; nothing of the engine is changed. It counts what the page starts, and nothing was heard.
//
//   node tests/web/play-music-browser.mjs <absolute Playwright index.mjs> <new absolute output directory>
//     <absolute browser executable>
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFloatingStickServer, route } from '../../examples/play/verify-floating-stick.mjs';

const [library, output, executablePath] = process.argv.slice(2);
if (![library, output, executablePath].every(file => file && path.isAbsolute(file)))
  throw Error(
    'Usage: node tests/web/play-music-browser.mjs <Playwright index.mjs> <new output directory> <browser executable>'
  );
await mkdir(output, { recursive: false });
const { chromium } = await import(pathToFileURL(library).href);
const { server, origin } = await createFloatingStickServer();
let browser;
const report = { pass: false, checks: [], errors: [], phases: {} };
const check = (name, condition, detail) => {
  report.checks.push({ name, pass: Boolean(condition), ...(detail === undefined ? {} : { detail }) });
  assert.ok(condition, name + (detail === undefined ? '' : ': ' + JSON.stringify(detail)));
};
try {
  // The default launch: the lock of the output is the one an ordinary browser has.
  browser = await chromium.launch({ executablePath });
  report.browser = browser.version();
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', error => report.errors.push(String(error)));
  // The fixture starts with the page, before anything is evaluated in it: an evaluation counts as a gesture of the
  // person, and the output would no longer be locked.
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', async () => {
      const tell = result => console.log('play-music-locked ' + JSON.stringify(result));
      try {
        const { play } = await import('@egret/engine/play');
        const Native = window.AudioContext;
        const seen = {
          contexts: [],
          effectDecodes: 0,
          musicDecodes: 0,
          started: 0,
          cutEffects: 0,
          /** Looped parts started and not yet ended, stopped at once, or past the end of their fade. */
          alive: new Map()
        };
        // A part of a piece is a loop of four seconds or more; the effects are shorter, the hum and the wind too.
        const isPart = source => source.loop && (source.buffer?.duration ?? 0) >= 4;
        window.AudioContext = class extends Native {
          constructor(...args) {
            super(...args);
            seen.contexts.push(this);
          }
          decodeAudioData(...args) {
            const made = super.decodeAudioData(...args);
            made.then(
              buffer => {
                if (buffer.duration >= 4) seen.musicDecodes++;
                else seen.effectDecodes++;
              },
              () => {}
            );
            return made;
          }
          createBufferSource() {
            const source = super.createBufferSource(),
              start = source.start,
              stop = source.stop;
            let begun = 0;
            source.start = (...args) => {
              begun = this.currentTime;
              if (isPart(source)) {
                seen.started++;
                seen.alive.set(source, Infinity);
                source.addEventListener('ended', () => seen.alive.delete(source));
              }
              return start.apply(source, args);
            };
            source.stop = (...args) => {
              const when = args[0] ?? 0;
              if (isPart(source) && seen.alive.has(source)) seen.alive.set(source, when);
              // An effect is cut when it is stopped before its own end.
              else if (!source.loop && source.buffer !== null && source.buffer.duration > 0.02) {
                const end = begun + source.buffer.duration / source.playbackRate.value;
                if (Math.max(when, this.currentTime) < end - 0.01) seen.cutEffects++;
              }
              return stop.apply(source, args);
            };
            return source;
          }
        };
        const alive = () => {
          const context = seen.contexts[0];
          let count = 0;
          for (const [, end] of seen.alive) if (end > context.currentTime) count++;
          return count;
        };
        const parent = document.createElement('div');
        parent.style.cssText = 'position:relative;width:320px;height:180px';
        document.body.style.margin = '0';
        document.body.append(parent);
        // Two screens and their pieces, as a shop and a level; now and then a boss.
        const stall = { mood: 'calm', seed: 'fixture stall', tempo: 80, bars: 4 },
          lane = { mood: 'battle', seed: 'fixture lane', tempo: 96, bars: 4 },
          boss = { mood: 'tense', seed: 'fixture boss', tempo: 108, bars: 4 };
        let round = 0,
          asked;
        const game = await play({
          parent,
          width: 320,
          height: 180,
          backend: 'webgl2',
          setup(g) {
            // Every setup defines the same twenty effects, and asks for the music of its screen.
            for (let i = 0; i < 20; i++)
              g.sfx.define('fixture-' + i, { wave: 'square', from: 200 + i * 40, to: 120, seconds: 0.25, decay: 2 });
            asked = g.music.play(round % 10 === 9 ? boss : round % 2 === 0 ? stall : lane);
          }
        });
        await asked;
        window.__music = {
          seen,
          alive,
          get state() {
            return seen.contexts[0]?.state;
          },
          /** A screen changes: the game is set up again, and its music begins. */
          async screen() {
            round++;
            const before = seen.started;
            await game.restart();
            await asked;
            return { started: seen.started - before, alive: alive() };
          },
          /** The music changes within a screen. */
          async piece(options) {
            const before = seen.started;
            await game.music.play(options);
            return { started: seen.started - before, alive: alive() };
          },
          effect(i) {
            game.sfx.play('fixture-' + (i % 20));
          },
          counts: () => ({
            effectDecodes: seen.effectDecodes,
            musicDecodes: seen.musicDecodes,
            started: seen.started,
            cutEffects: seen.cutEffects,
            alive: alive()
          }),
          async close() {
            await game.dispose();
            window.AudioContext = Native;
            return seen.contexts.every(context => context.state === 'closed');
          }
        };
        // Before the first press the output is locked and its clock stands still: no fade ends.
        const state = window.__music.state,
          screens = [];
        for (let i = 0; i < 30; i++) screens.push(await window.__music.screen());
        tell({ state, screens, counts: window.__music.counts() });
      } catch (error) {
        tell({ failure: String(error?.stack ?? error) });
      }
    });
  });
  const told = page.waitForEvent('console', {
    predicate: message => message.text().startsWith('play-music-locked '),
    timeout: 180000
  });
  await page.goto(origin + route);
  const locked = JSON.parse((await told).text().slice('play-music-locked '.length));
  check('the locked phase ran', locked.failure === undefined, locked.failure);
  const music = (name, ...args) => page.evaluate(([name, args]) => window.__music[name](...args), [name, args]);
  const wait = seconds => page.waitForTimeout(seconds * 1000);

  check('the output is locked before a press', locked.state !== 'running', locked.state);
  for (const [i, step] of locked.screens.entries()) {
    check('a screen change while locked begins the four parts of its piece', step.started === 4, { i, step });
    check('the looped parts alive while locked stay within the 32 voices', step.alive <= 32, { i, step });
  }
  report.phases.locked = { screens: locked.screens.length, counts: locked.counts };

  // A press lets the page sound, beside the stage where the game has nothing.
  await page.mouse.click(600, 340);
  await page.waitForFunction(() => window.__music.state === 'running');
  const running = [];
  for (let i = 0; i < 60; i++) {
    const step = await music('screen');
    running.push(step);
    check('a screen change begins the four parts of its piece', step.started === 4, { i, step });
    check('the looped parts alive stay within the 32 voices', step.alive <= 32, { i, step });
    await music('effect', i);
    if (i % 6 === 5) {
      const changed = await music('piece', { mood: 'mystery', seed: 'fixture turn ' + (i % 4), bars: 4 });
      check('a change of piece within a screen begins its four parts', changed.started === 4, { i, changed });
    }
    await wait(0.12);
  }
  report.phases.running = { screens: running.length, counts: await music('counts') };
  const { effectDecodes } = await music('counts');
  check('the effects a setup defines again are not made again', effectDecodes === 14 + 20, { effectDecodes });

  // A piece after another, each new: more parts than the mixer may hold at once are made over the session.
  const pieces = [];
  for (let i = 0; i < 70; i++) {
    const step = await music('piece', { mood: ['calm', 'tense', 'battle'][i % 3], seed: 'fixture new ' + i, bars: 4 });
    pieces.push(step);
    check('every new piece begins its four parts', step.started === 4, { i, step });
    check('the looped parts alive stay within the 32 voices', step.alive <= 32, { i, step });
    await wait(0.15);
  }
  report.phases.pieces = { pieces: pieces.length, counts: await music('counts') };

  // Once every fade has ended, the parts of the last piece are what plays.
  await wait(2.5);
  const settled = await music('counts');
  report.settled = settled;
  check('after the fades only the four parts of the last piece play', settled.alive === 4, settled);
  check('no effect was cut for the music', settled.cutEffects === 0, settled);
  check('the game closes its output', await music('close'));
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
      checks: report.checks.length,
      phases: report.phases,
      settled: report.settled,
      errors: report.errors,
      failure: report.failure
    })
  );
}
