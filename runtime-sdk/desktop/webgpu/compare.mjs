// SPDX-License-Identifier: Apache-2.0
// Draw one packed scene in the desktop host and in a headless browser, both with the engine's WebGPURenderer3D, and
// compare the pictures pixel by pixel and the time a frame takes. prepare.mjs makes the scene; both sides run the very
// same bundle.
//
//   node runtime-sdk/desktop/webgpu/compare.mjs --host <egret-desktop> --scene <prepared dir> --out <new dir>
//     --playwright <playwright module dir> --browser <Edge or Chrome executable>
//     [--frames 60] [--time-frames 0] [--rounds 2] [--backend auto|metal|dx12|vulkan] [--search <?name=value>]
//
// Writes host.png, browser.png, difference.png (differences eightfold) and summary.json. A scene that is to draw the
// same in both takes its time from its frames or from performance.now(), and its chance from Math.random().
// --time-frames draws that many frames more on the real clock, `rounds` times on each side by turns.
import {execFileSync, spawn} from 'node:child_process';
import {createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {decodePng, encodePng} from '../png.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));

/** How far two pictures of one size are apart: `pixels` holds four bytes for each. */
export function comparePixels(one, two) {
  if (one.width !== two.width || one.height !== two.height) throw Error(`The pictures are ${one.width}x${one.height} and ${two.width}x${two.height}`);
  const count = one.width * one.height, difference = new Uint8Array(count * 4), above = {0: 0, 1: 0, 2: 0, 4: 0, 8: 0, 16: 0, 32: 0};
  let most = 0, sum = 0, square = 0;
  for (let at = 0; at < count * 4; at += 4) {
    let far = 0;
    for (let channel = 0; channel < 3; channel++) {
      const apart = Math.abs(one.pixels[at + channel] - two.pixels[at + channel]);
      far = Math.max(far, apart);
      sum += apart;
      square += apart * apart;
      difference[at + channel] = Math.min(255, apart * 8);
    }
    difference[at + 3] = 255;
    most = Math.max(most, far);
    for (const limit of Object.keys(above)) if (far > limit) above[limit]++;
  }
  const mean = square / (count * 3);
  return {difference, largest: most, mean: sum / (count * 3), psnr: mean === 0 ? null : 10 * Math.log10(255 * 255 / mean),
    // The share of the pixels, in percent, with a channel that is further apart than this.
    percentAbove: Object.fromEntries(Object.entries(above).map(([limit, pixels]) => [limit, Number((pixels / count * 100).toFixed(4))]))};
}

export function summary(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), at = share => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
  return {median: Number(at(0.5).toFixed(3)), p95: Number(at(0.95).toFixed(3)), most: Number(sorted.at(-1).toFixed(3))};
}

/** The bytes in memory of a process and of all that it started. */
function residentBytes(root) {
  let rows;
  if (process.platform === 'win32') {
    const text = execFileSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.WorkingSetSize / 1024)" }'], {encoding: 'utf8'});
    rows = text.trim().split(/\r?\n/);
  } else rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], {encoding: 'utf8'}).trim().split('\n');
  const all = rows.map(row => row.trim().split(/\s+/).map(Number)), family = new Set([root]);
  for (let grown = true; grown;) {
    grown = false;
    for (const [pid, parent] of all) if (family.has(parent) && !family.has(pid)) grown = Boolean(family.add(pid));
  }
  return all.reduce((sum, [pid, , size]) => family.has(pid) ? sum + size * 1024 : sum, 0);
}

function runHost(options, args) {
  return new Promise((resolve, reject) => {
    const report = path.join(options.out, 'host-report.json');
    const child = spawn(options.host, ['--scene', options.scene, '--headless', '--no-dialog', '--backend', options.backend, '--report', report,
      ...(options.search ? ['--search', options.search] : []), ...args], {stdio: ['ignore', 'ignore', 'pipe']});
    let errors = '';
    child.stderr.on('data', data => { errors = (errors + data).slice(-8000); });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve(JSON.parse(readFileSync(report, 'utf8'))) : reject(Error(`The host ended with ${code}\n${errors}`)));
  });
}

/** What the host gives a scene, for a page: the names that entry.mjs uses, a clock of fixed steps and its frames. */
const PAGE = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body{margin:0;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style>
<canvas id="game" tabindex="0"></canvas>
<script>
const real = {now: performance.now.bind(performance), frame: requestAnimationFrame.bind(globalThis)};
let clock = 0, stepping = true, waiting = [], serial = 0, device = null;
performance.now = () => stepping ? clock : real.now();
globalThis.requestAnimationFrame = callback => { waiting.push([++serial, callback]); return serial; };
globalThis.cancelAnimationFrame = id => { waiting = waiting.filter(([other]) => other !== id); };
const ask = GPUAdapter.prototype.requestDevice;
GPUAdapter.prototype.requestDevice = async function (...given) { return device = await ask.apply(this, given); };
const callbacks = () => { const due = waiting; waiting = []; const now = performance.now(); for (const [, callback] of due) callback(now); };
// A scene may wait for frames of its own before it is ready, as in the host.
let loading = true;
(function load() {
  if (loading && waiting.length) {
    clock += 1000 / 60;
    callbacks();
  }
  if (loading) real.frame(load);
})();
globalThis.EgretPage = {running: null};
globalThis.harness = {failure: null, begun: real.now(),
  ready: new Promise((resolve, reject) => {
    globalThis.EgretDesktop = {ready: () => { loading = false; resolve(real.now() - harness.begun); }, fail: text => { loading = false; harness.failure ??= text; reject(Error(text)); }};
  }),
  /** Draws frames of one fixed step each and gives the last as a picture. */
  async draw(count, step) {
    let picture;
    for (let index = 0; index < count; index++) {
      await new Promise((resolve, reject) => real.frame(() => {
        clock += step;
        try {
          callbacks();
          // The picture of a canvas is gone once this task ends.
          if (index === count - 1) picture = document.querySelector('canvas').toDataURL('image/png');
          resolve();
        } catch (error) { reject(error); }
      }));
      if (index === 0) {
        await device.queue.onSubmittedWorkDone();
        harness.firstFrameMs = real.now();
      }
    }
    await device.queue.onSubmittedWorkDone();
    if (harness.failure) throw Error(harness.failure);
    return picture;
  },
  /** Draws frames as fast as they get done and notes what the script and the whole frame took. */
  async time(count) {
    const script = [], whole = [];
    stepping = false;
    for (let index = 0; index < count; index++) {
      const from = await new Promise(resolve => real.frame(() => { const start = real.now(); callbacks(); script.push(real.now() - start); resolve(start); }));
      await device.queue.onSubmittedWorkDone();
      whole.push(real.now() - from);
    }
    stepping = true;
    if (harness.failure) throw Error(harness.failure);
    return {script, whole};
  },
  get adapter() { const {vendor, architecture, description, isFallbackAdapter} = device.adapterInfo; return {vendor, architecture, description, isFallbackAdapter}; }};
addEventListener('error', event => { harness.failure ??= String(event.error?.stack ?? event.message); });
addEventListener('unhandledrejection', event => { harness.failure ??= String(event.reason?.stack ?? event.reason); });
</script><script src="/fixed-step.js"></script><script src="/scene.js"></script>`;

function serve(scene) {
  const assets = JSON.parse(readFileSync(path.join(scene, 'assets.json'), 'utf8'));
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url, 'http://local').pathname.slice(1));
    // Isolated pages have a finer clock.
    const headers = {'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cache-control': 'no-store'};
    if (name === '') return response.writeHead(200, {...headers, 'content-type': 'text/html; charset=utf-8'}).end(PAGE);
    const file = name === 'scene.js' ? path.join(scene, name) : name === 'fixed-step.js' ? path.join(here, '..', name)
      : Object.hasOwn(assets, name) ? path.join(scene, assets[name].resource) : null;
    if (!file) return response.writeHead(404, headers).end();
    response.writeHead(200, {...headers, 'content-type': name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'});
    createReadStream(file).pipe(response);
  });
  return new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', () => resolve(server)));
}

async function openPage(options, scene, origin) {
  const {chromium} = await import(pathToFileURL(path.resolve(options.playwright, 'index.mjs')).href);
  const process = await chromium.launchServer({executablePath: options.browser, headless: true, timeout: 30000,
    args: ['--use-mock-keychain', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--enable-unsafe-webgpu']});
  try {
    const browser = await chromium.connect(process.wsEndpoint());
    const page = await browser.newPage({viewport: {width: scene.width, height: scene.height}, deviceScaleFactor: 1});
    page.on('console', message => { if (message.type() === 'error') options.notes.push(message.text().slice(0, 2000)); });
    await page.goto(`${origin}/${options.search ?? scene.search ?? ''}`);
    const ready = await page.evaluate(() => Promise.race([harness.ready,
      new Promise((resolve, reject) => setTimeout(() => reject(Error('The scene did not become ready within 120 seconds')), 120000))]));
    return {page, ready, version: browser.version(), process, resident: () => residentBytes(process.process().pid), adapter: await page.evaluate(() => harness.adapter)};
  } catch (error) {
    await process.close();
    throw error;
  }
}

async function run(options) {
  if (existsSync(options.out)) throw Error('Use a new output directory');
  mkdirSync(options.out, {recursive: true});
  const scene = JSON.parse(readFileSync(path.join(options.scene, 'desktop-scene.json'), 'utf8'));
  if (scene.renderer !== 'webgpu') throw Error('--scene takes a directory that webgpu/prepare.mjs made');
  options.notes = [];
  const step = 1000 / 60, file = name => path.join(options.out, name), result = {size: [scene.width, scene.height], frames: options.frames,
    machine: {cpu: os.cpus()[0]?.model, system: `${os.platform()} ${os.release()}`}, load: {before: os.loadavg()[0]}};
  const still = await runHost(options, ['--fixed-step', '--frames', String(options.frames), '--screenshot', file('host.png')]);
  result.host = {backend: still.backend, adapter: still.adapter, readyMs: still.readyMs, firstFrameMs: still.firstFrameMs,
    drawn: still.webgpu.lastFrame, peakResidentBytes: still.processPeakResidentBytes};
  const server = await serve(options.scene), origin = `http://127.0.0.1:${server.address().port}`;
  let opened;
  try {
    opened = await openPage(options, scene, origin);
    const url = await opened.page.evaluate(([count, step]) => harness.draw(count, step), [options.frames, step]);
    writeFileSync(file('browser.png'), Buffer.from(url.split(',')[1], 'base64'));
    result.browser = {version: opened.version, adapter: opened.adapter, readyMs: opened.ready,
      firstFrameMs: await opened.page.evaluate(() => harness.firstFrameMs)};
    const host = decodePng(file('host.png')), browser = decodePng(file('browser.png')), {difference, ...apart} = comparePixels(host, browser);
    encodePng(file('difference.png'), host.width, host.height, difference);
    result.pixels = apart;
    if (options.timeFrames > 0) {
      const times = {host: [], browser: []};
      for (let round = 0; round < options.rounds; round++) {
        const {captureMs, intervalMs, webgpu} = await runHost(options, ['--unpaced', '--frames', String(options.timeFrames)]);
        times.host.push({script: captureMs.p50, scriptP95: captureMs.p95, native: webgpu.nativeMs.p50, whole: intervalMs.p50, wholeP95: intervalMs.p95});
        const {script, whole} = await opened.page.evaluate(count => harness.time(count), options.timeFrames);
        const [taken, all] = [summary(script), summary(whole)];
        times.browser.push({script: taken.median, scriptP95: taken.p95, whole: all.median, wholeP95: all.p95});
      }
      result.times = times;
      result.browser.residentBytes = opened.resident();
    }
  } finally {
    await opened?.process.close();
    server.closeAllConnections();
    server.close();
  }
  result.load.after = os.loadavg()[0];
  if (options.notes.length) result.notes = options.notes;
  writeFileSync(file('summary.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const {values} = parseArgs({options: {
    host: {type: 'string'}, scene: {type: 'string'}, out: {type: 'string'}, playwright: {type: 'string'}, browser: {type: 'string'},
    frames: {type: 'string', default: '60'}, 'time-frames': {type: 'string', default: '0'}, rounds: {type: 'string', default: '2'},
    backend: {type: 'string', default: 'auto'}, search: {type: 'string'}
  }});
  for (const name of ['host', 'scene', 'out', 'playwright', 'browser']) if (!values[name]) throw Error(`Supply --${name}`);
  const whole = (name, least) => {
    const number = Number(values[name]);
    if (!Number.isInteger(number) || number < least || number > 100000) throw Error(`--${name} takes a whole number from ${least}`);
    return number;
  };
  const result = await run({...values, host: path.resolve(values.host), scene: path.resolve(values.scene), out: path.resolve(values.out),
    frames: whole('frames', 1), timeFrames: whole('time-frames', 0), rounds: whole('rounds', 1)});
  console.log(JSON.stringify(result, null, 2));
}
