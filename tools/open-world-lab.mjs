// SPDX-License-Identifier: Apache-2.0
// Takes pictures and timings of a scene of examples/open-world/ in a headless browser, for each set of switches.
//
//   node tools/open-world-lab.mjs --playwright <module folder> --browser <executable> --name figures \
//     [--backend webgpu|webgl2] [--size 1920x1080] [--sets "none;shadows;shadows,occlusion"] [--frames 120]
//     [--time 1] --output <new or empty folder>
//
// A set names the switches that are on, and every other switch is off; "none" is all off, "default" is how the scene
// starts. Without --sets there is one set, "default". The pictures are taken first, with time standing still, then the
// sets are timed in turns, forwards and backwards, so that a machine that warms up slows every set alike. The frame
// rate is not held to the display's. A run ends within a minute: when time is short it takes fewer turns, and the
// report says how many. It writes <set>.png and report.json.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createExampleServer } from './serve-example.mjs';

const BUDGET = 55000;
const TURNS = 4;
const USAGE =
  'node tools/open-world-lab.mjs --playwright <module folder> --browser <executable> --name <scene> ' +
  '[--backend webgpu|webgl2] [--size 1920x1080] [--sets "none;a;a,b"] [--frames 120] [--time 1] --output <folder>';

function parse(args) {
  const options = { backend: 'webgpu', size: '1920x1080', sets: 'default', frames: '120', time: '1' };
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]?.slice(2);
    if (
      !args[i]?.startsWith('--') ||
      !['playwright', 'browser', 'name', 'backend', 'size', 'sets', 'frames', 'time', 'output'].includes(key) ||
      args[i + 1] === undefined
    )
      throw new TypeError(`Not understood: ${args[i]}\n${USAGE}`);
    options[key] = args[i + 1];
  }
  for (const key of ['playwright', 'browser', 'name', 'output'])
    if (!options[key]) throw new TypeError(`--${key} is missing\n${USAGE}`);
  if (!['webgpu', 'webgl2'].includes(options.backend)) throw new TypeError('--backend is webgpu or webgl2');
  const size = /^(\d+)x(\d+)$/.exec(options.size);
  if (!size) throw new TypeError('--size is written 1920x1080');
  const frames = Number(options.frames);
  if (!Number.isSafeInteger(frames) || frames < TURNS || frames > 2000)
    throw new TypeError(`--frames is ${TURNS} to 2000`);
  return { ...options, width: Number(size[1]), height: Number(size[2]), frames };
}

const round = value => (value === undefined ? null : Math.round(value * 1000) / 1000);
function summary(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b),
    at = share => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  return { median: round(at(0.5)), p95: round(at(0.95)), samples: sorted.length };
}

/** The passes of the last turn, each with the median of its GPU time in all the turns that drew the same ones. */
function passesOf(rows) {
  const drawn = ({ passes }) =>
      JSON.stringify(passes.map(({ view, kind, width, height }) => [view, kind, width, height])),
    last = rows.at(-1),
    alike = rows.filter(row => drawn(row) === drawn(last));
  return last.passes.map((pass, i) => ({
    ...pass,
    gpu: summary(alike.flatMap(row => row.passes[i].gpu))?.median ?? null
  }));
}

/** What each switch of the scene is in a set. */
function switches(set, toggles) {
  if (set === 'default') return Object.fromEntries(toggles.map(toggle => [toggle.key, toggle.on === true]));
  const on = set === 'none' ? [] : set.split(',').map(key => key.trim());
  for (const key of on)
    if (!toggles.some(toggle => toggle.key === key))
      throw new Error(`No switch "${key}"; the scene has: ${toggles.map(toggle => toggle.key).join(', ') || 'none'}`);
  return Object.fromEntries(toggles.map(toggle => [toggle.key, on.includes(toggle.key)]));
}

async function run(options) {
  const started = performance.now(),
    left = () => BUDGET - (performance.now() - started);
  fs.mkdirSync(options.output, { recursive: true });
  if (fs.readdirSync(options.output).length > 0) throw new Error(`--output is not empty: ${options.output}`);
  const entry = fs.statSync(options.playwright).isDirectory()
    ? path.join(options.playwright, 'index.mjs')
    : options.playwright;
  const { chromium } = await import(pathToFileURL(path.resolve(entry)).href);
  const server = createExampleServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const report = {
    scene: options.name,
    backend: options.backend,
    size: [options.width, options.height],
    machine: { cpu: os.cpus()[0]?.model, platform: `${os.platform()} ${os.release()}`, node: process.version },
    // Other work on the machine shows here; compare runs only when it is low.
    load: { before: os.loadavg()[0] },
    complete: false,
    sets: [],
    console: [],
    errors: []
  };
  let browser, timer;
  try {
    const work = async () => {
      browser = await chromium.launch({
        executablePath: options.browser,
        headless: true,
        timeout: 20000,
        args: ['--use-mock-keychain', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync']
      });
      report.browser = browser.version();
      const page = await browser.newPage({
        viewport: { width: options.width, height: options.height },
        deviceScaleFactor: 1
      });
      page.on('pageerror', error => report.errors.push(String(error)));
      page.on('console', message => {
        if (['error', 'warning'].includes(message.type()) && report.console.length < 100)
          report.console.push(`${message.type()}: ${message.text().slice(0, 4000)}`);
      });
      const query = new URLSearchParams({
        name: options.name,
        backend: options.backend,
        width: options.width,
        height: options.height,
        time: options.time,
        hud: '0'
      });
      await page.goto(`http://127.0.0.1:${server.address().port}/examples/open-world/lab.html?${query}`);
      const opened = await page.evaluate(async () => {
        await window.lab.ready;
        return { error: window.lab.error, info: window.lab.info, opening: window.lab.opening };
      });
      if (opened.error) throw new Error(opened.error);
      report.hardware = opened.info.hardware;
      report.openedAfter = Math.round(performance.now() - started);
      report.opening = Object.fromEntries(Object.entries(opened.opening).map(([part, ms]) => [part, Math.round(ms)]));
      const sets = options.sets
        .split(';')
        .map(name => name.trim())
        .filter(Boolean)
        .map(name => ({ name, on: switches(name, opened.info.toggles), rows: [] }));
      for (const [index, set] of sets.entries()) {
        const url = await page.evaluate(async on => {
          await window.lab.set(on);
          return window.lab.shot();
        }, set.on);
        set.picture = `${index}-${set.name.replace(/[^\w-]+/g, '+')}.png`;
        const bytes = Buffer.from(url.split(',')[1], 'base64');
        // Two runs of one address draw the same pixels, so equal digests mean equal pictures.
        set.sha256 = createHash('sha256').update(bytes).digest('hex');
        fs.writeFileSync(path.join(options.output, set.picture), bytes);
      }
      const each = Math.ceil(options.frames / TURNS);
      let turns = 0,
        longest = 0;
      for (; turns < TURNS && left() > longest * 1.3; turns++) {
        const turn = performance.now();
        for (const set of turns % 2 ? [...sets].reverse() : sets)
          set.rows.push(
            await page.evaluate(
              async ([on, frames]) => {
                await window.lab.set(on);
                return window.lab.measure({ frames, warm: 10, gpuFrames: 8 });
              },
              [set.on, each]
            )
          );
        longest = Math.max(longest, performance.now() - turn);
      }
      report.turns = turns;
      report.complete = turns === TURNS;
      for (const { name, on, picture, sha256, rows } of sets) {
        const last = rows.at(-1),
          all = key => summary(rows.flatMap(row => row[key]));
        report.sets.push({
          name,
          on: Object.keys(on).filter(key => on[key]),
          picture,
          sha256,
          // Milliseconds. `frame` is from one frame to the next; `render` is the CPU inside render().
          frame: all('interval'),
          update: all('update'),
          render: all('render'),
          // From the start of render() until the GPU was done, with one frame at a time in flight.
          alone: all('alone'),
          // The GPU's own clock, from the first pass to the last, with one frame at a time in flight. The wait for the
          // CPU between a mirror and the view after it is in it. None when the passes ran over one another.
          gpu: all('gpu'),
          // The passes' own times added up. Where passes overlap this counts time twice: compare it between sets only.
          gpuPasses: all('gpuPasses'),
          gpuTiming: last.gpuStatus,
          // Medians of each turn: far apart means the machine was busy, so measure again.
          frameByTurn: rows.map(row => summary(row.interval).median),
          triangles: last.triangles,
          drawCalls: last.drawCalls,
          passes: passesOf(rows),
          notes: last.notes
        });
      }
      report.errors.push(...(await page.evaluate(() => window.lab.errors)));
    };
    await Promise.race([
      work(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('The run took longer than a minute')), BUDGET + 3000);
      })
    ]);
  } catch (error) {
    report.complete = false;
    report.errors.push(String(error?.message ?? error));
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => {});
    server.closeAllConnections();
    server.close();
    report.load.after = os.loadavg()[0];
    report.took = Math.round(performance.now() - started);
    fs.writeFileSync(path.join(options.output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  return report;
}

const report = await run(parse(process.argv.slice(2)));
const { hardware } = report;
console.log(
  `${report.scene} ${report.backend} ${report.size.join('x')} on ${hardware?.name ?? 'unknown'}` +
    `${hardware?.software ? ' (SOFTWARE DRAWING: not a measurement of a GPU)' : ''}, ${report.turns ?? 0} turns, ` +
    `load ${report.load.before.toFixed(1)} to ${report.load.after.toFixed(1)}`
);
if (report.opening) {
  const { scene, shaders, frames } = report.opening;
  console.log(`  opening: scene ${scene} ms, shaders ${shaders} ms, first frames ${frames} ms`);
}
const pair = value => (value ? `${value.median} / ${value.p95}` : 'none');
const gpuText = set => {
  if (set.gpu) return `GPU ${pair(set.gpu)} ms`;
  return set.gpuPasses ? `GPU no whole time, passes added up ${pair(set.gpuPasses)} ms` : `GPU ${set.gpuTiming}`;
};
for (const set of report.sets)
  console.log(
    `  ${set.name}: frame ${pair(set.frame)} ms, render() ${pair(set.render)} ms, ` +
      `alone ${pair(set.alone)} ms, ${gpuText(set)}, ${set.triangles} triangles, ${set.drawCalls} draws`
  );
for (const line of [...report.errors, ...report.console]) console.error('  ' + line);
if (report.errors.length > 0 || report.sets.length === 0) process.exitCode = 1;
