#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Usage: node examples/open-world/film/verify.mjs --playwright <module folder> --browser <executable> --output <folder>
//        [--backend webgpu|webgl2] [--size 1920x1080] [--times 2,4.4,8.9]
// Opens the film headless and photographs each moment three ways: played up to from the start, jumped to from a later
// moment, and jumped to again from an earlier one. The three pictures must be the same file, byte for byte. It then
// tries the page's own slider, pause and skip, and times the player over the whole film.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createExampleServer } from '../../../tools/serve-example.mjs';

const options = { backend: 'webgpu', size: '1920x1080', times: '2,4.4,6.9,8.9,10.95,12.6,14.6' };
for (let i = 2; i < process.argv.length; i += 2) options[process.argv[i].slice(2)] = process.argv[i + 1];
for (const key of ['playwright', 'browser', 'output'])
  if (!options[key]) throw new TypeError(`--${key} is missing; see the top of this file`);
const [width, height] = options.size.split('x').map(Number),
  times = options.times.split(',').map(Number);
const { chromium } = await import(pathToFileURL(path.resolve(options.playwright, 'index.mjs')).href);
fs.mkdirSync(options.output, { recursive: true });

const server = createExampleServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const report = { backend: options.backend, size: [width, height], moments: [], errors: [] };
let browser;
try {
  browser = await chromium.launch({
    executablePath: options.browser,
    headless: true,
    args: ['--use-mock-keychain', '--mute-audio']
  });
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('console', message => message.type() === 'error' && report.errors.push(message.text().slice(0, 1000)));
  const query = new URLSearchParams({ name: 'film', backend: options.backend, width, height, time: 0, hud: 0 });
  await page.goto(`http://127.0.0.1:${server.address().port}/examples/open-world/lab.html?${query}`);
  const opened = await page.evaluate(async () => {
    await window.lab.ready;
    return { error: window.lab.error, hardware: window.lab.info?.hardware };
  });
  if (opened.error) throw new Error(opened.error);
  report.hardware = opened.hardware;
  const take = async file => {
    // Draws the picture again where it stands, for effects that look at the frames before.
    await page.evaluate(() => window.lab.set({}));
    const bytes = await page.screenshot(file ? { path: path.join(options.output, file) } : {});
    return createHash('sha256').update(bytes).digest('hex');
  };
  const jump = time => page.evaluate(time => window.lab.context.film.player.seek(time).time, time);

  for (const time of times) {
    const at = await page.evaluate(async time => {
      const { film } = window.lab.context;
      while (film.player.time < time) await window.lab.step(1);
      film.player.pause();
      return film.player.time;
    }, time);
    const played = await take(`${options.backend}-${time}.png`);
    report.moments.push({ time: at, played });
    await page.evaluate(() => window.lab.context.film.player.play());
  }
  await page.evaluate(() => window.lab.context.film.player.pause());
  for (const [way, order] of [
    ['jumpedBack', [...report.moments].reverse()],
    ['jumpedForward', report.moments]
  ])
    for (const moment of order) {
      await jump(moment.time);
      moment[way] = await take();
    }
  report.same = report.moments.every(
    ({ played, jumpedBack, jumpedForward }) => played === jumpedBack && played === jumpedForward
  );

  // The whole film from the start, for the cost of the player alone.
  report.playerMilliseconds = [];
  for (let run = 0; run < 2; run++)
    report.playerMilliseconds.push(
      await page.evaluate(async () => {
        const { film } = window.lab.context;
        film.player.seek(0).play();
        film.cost();
        while (film.player.state === 'playing' && film.player.time < 15) await window.lab.step(30);
        return film.cost();
      })
    );

  // The page's own controls.
  await page.goto(
    `http://127.0.0.1:${server.address().port}/examples/open-world/lab.html?name=film&backend=${options.backend}`
  );
  await page.evaluate(() => window.lab.ready);
  const state = () => page.evaluate(() => (({ time, state }) => ({ time, state }))(window.lab.context.film.player));
  await page.getByRole('button', { name: /Pause/ }).click();
  await page.getByRole('slider').fill('7.5');
  const slid = await state();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(options.output, `${options.backend}-controls.png`) });
  const rested = await state();
  await page.getByRole('button', { name: /Play/ }).click();
  await page.waitForTimeout(500);
  const running = await state();
  // A switch makes a new player, which must run at the speed the page shows.
  await page.getByRole('combobox').selectOption('0.5');
  await page.evaluate(() => window.lab.set({ lips: false }));
  const rate = await page.evaluate(() => window.lab.context.film.player.rate);
  await page.getByRole('button', { name: /Skip/ }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(options.output, `${options.backend}-after-skip.png`) });
  report.controls = {
    slid,
    rested,
    running,
    rate,
    skipped: await state(),
    events: await page.locator('#status').textContent()
  };
  report.controlsWork =
    slid.time === 7.5 &&
    rested.time === 7.5 &&
    running.time > 7.5 &&
    rate === 0.5 &&
    report.controls.skipped.state === 'ended';
  report.errors.push(...(await page.evaluate(() => window.lab.errors)));
} catch (error) {
  report.errors.push(String(error?.message ?? error));
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
fs.writeFileSync(path.join(options.output, `${options.backend}-report.json`), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, moments: report.moments.length }, null, 2));
if (!report.same || !report.controlsWork || report.errors.length > 0) process.exitCode = 1;
