// SPDX-License-Identifier: Apache-2.0
// Compare the desktop host with the browser build of the same game, frame for
// frame. The host runs the game headless on its fixed-step clock and keeps a
// screenshot of the last frame. A browser page (compare-page.mjs) steps the
// same game on the same clock through the engine's shared WebGPU or WebGL2
// host and reads back its last frame. The tool compares the pixels and
// writes, into one new directory, the images, difference images and a
// summary.json that names no local paths.
//
//   node runtime-sdk/desktop/compare-browser.mjs --host <egret-desktop> --esbuild <esbuild module dir> --out <new dir>
//     (--project <prepared portable game> | --wing-game <id> [--wing <Wing dir>])
//     [--frames 200] [--tap FRAME:X:Y ...] [--snapshot FRAME ...] [--backends webgpu,webgl2]
//     [--host-backend auto|dx12|vulkan|metal|gl] [--dx12-compiler auto|dxc|fxc] [--library-dir <dir> ...] [--allow-software]
//     [--playwright <playwright-core dir> [--channel msedge|chrome] [--headless]] [--timeout <seconds>]
//
// --snapshot also compares an earlier frame: the browser reads it back on the
// way, and the host runs again up to it.
//
// With --playwright the tool starts the browser itself with Playwright's
// default launch; without it, it prints one local address per back end and
// waits for a browser on this machine to open them.
import {spawnSync} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {bundleSharedBrowserPage} from '../examples/shared-game/browser-bundle.mjs';
import {inputFile} from '../project/input-files.mjs';
import {decodePng, encodePng} from './png.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, '../..');
const {values} = parseArgs({options: {
  host: {type: 'string'}, esbuild: {type: 'string'}, out: {type: 'string'}, project: {type: 'string'},
  'wing-game': {type: 'string'}, wing: {type: 'string'}, frames: {type: 'string', default: '200'},
  tap: {type: 'string', multiple: true, default: []}, snapshot: {type: 'string', multiple: true, default: []},
  backends: {type: 'string', default: 'webgpu,webgl2'},
  'host-backend': {type: 'string', default: 'auto'}, 'dx12-compiler': {type: 'string', default: 'auto'},
  'library-dir': {type: 'string', multiple: true, default: []}, 'allow-software': {type: 'boolean', default: false},
  playwright: {type: 'string'}, channel: {type: 'string'}, headless: {type: 'boolean', default: false},
  timeout: {type: 'string', default: '300'}
}});
if (!values.host || !values.esbuild || !values.out || !values.project === !values['wing-game'])
  throw new Error('Supply --host, --esbuild, --out and one of --project or --wing-game');
const host = path.resolve(values.host), out = path.resolve(values.out);
if (existsSync(out)) throw new Error('Use a new output directory');
const frames = Number(values.frames), timeoutMs = Number(values.timeout) * 1000;
if (!Number.isInteger(frames) || frames < 1 || frames > 100000) throw new Error('--frames takes a whole number of frames');
const taps = values.tap.map(text => {
  const [frame, x, y] = text.split(':').map(Number);
  if (!Number.isInteger(frame) || frame < 0 || ![x, y].every(Number.isFinite)) throw new Error(`Bad --tap ${text}`);
  return {frame, x, y};
});
const snapshots = [...new Set(values.snapshot.map(Number))].sort((a, b) => a - b);
if (snapshots.some(frame => !Number.isInteger(frame) || frame < 0 || frame >= frames - 1))
  throw new Error('--snapshot takes a frame before the last');
const backends = values.backends.split(',').filter(Boolean);
if (!backends.length || backends.some(name => !['webgpu', 'webgl2'].includes(name))) throw new Error('--backends takes webgpu and webgl2');
mkdirSync(out, {recursive: true});

// Paths and the user's home never reach summary.json.
const scrub = text => String(text).split(out).join('<out>').split(repo).join('<repo>').split(os.homedir()).join('~');
function run(command, args, timeout = 10 * 60 * 1000) {
  const result = spawnSync(command, args, {encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024});
  const lines = `${result.stderr ?? ''}${result.error ? `\n${result.error.message}` : ''}`.trim().split('\n');
  return {ok: result.status === 0, tail: scrub(lines.slice(-4).join('\n'))};
}
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const readJson = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;

// The game: a prepared portable project, or a Wing template exported as the
// Android target exports it, which shares the V8 contract the host runs.
let projectDir = values.project && path.resolve(values.project);
if (values['wing-game']) {
  const wing = path.resolve(values.wing ?? path.join(repo, 'Wing'));
  projectDir = path.join(out, 'project');
  const {nativeProject} = await import(pathToFileURL(path.join(wing, 'server', 'native-project.mjs')).href);
  const {entries} = await nativeProject({projectDir: path.join(wing, 'games', values['wing-game']), vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public', 'runtime', 'wing-sdk.mjs'), rsdkRoot: repo}, 'android');
  for (const [name, bytes] of Object.entries(entries)) {
    const file = path.join(projectDir, name);
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, bytes);
  }
}
const project = JSON.parse(readFileSync(await inputFile(projectDir, 'project.json'), 'utf8'));
if (!project.portableEntry) throw new Error('The game has no portable entry for the browser');

// The host's run.
const scene = path.join(out, 'scene');
const prepared = run(process.execPath, [path.join(here, 'prepare.mjs'), '--esbuild', values.esbuild, '--project', projectDir, '--out', scene]);
if (!prepared.ok) throw new Error(`Preparing the host scene failed:\n${prepared.tail}`);
const frameRate = readJson(path.join(scene, 'desktop-scene.json'))?.frameRate ?? 60;
const libraryArgs = values['library-dir'].flatMap(dir => ['--library-dir', path.resolve(dir)]);
// Each run starts from a fresh save, as the browser page does. The browser
// has neither the post chain nor supersampling, and draws text at density
// two, so the host draws without them to compare like with like.
const runHost = (count, name) => run(host, ['--scene', scene, '--headless', '--fixed-step', '--unpaced', '--frames', String(count),
  '--post', 'off', '--supersample', '1',
  '--backend', values['host-backend'], '--dx12-compiler', values['dx12-compiler'], ...libraryArgs,
  ...(values['allow-software'] ? ['--allow-software'] : []), ...taps.flatMap(({frame, x, y}) => ['--tap', `${frame}:${x}:${y}`]),
  '--screenshot', path.join(out, `${name}.png`), '--report', path.join(out, `${name}-report.json`), '--save-dir', path.join(out, `${name}-save`)]);
const hostRun = runHost(frames, 'host');
const hostReport = readJson(path.join(out, 'host-report.json'));
if (snapshots.length) mkdirSync(path.join(out, 'frames'));
const hostSnapshots = Object.fromEntries(snapshots.map(frame => [frame, runHost(frame + 1, `frames/host-${frame}`).ok]));

// The browser page: the example's assets and bundle, and the comparison page beside them.
const site = path.join(out, 'browser');
const bundled = run(process.execPath, [path.join(repo, 'runtime-sdk/examples/shared-game/prepare-browser.mjs'),
  '--project', projectDir, '--esbuild', values.esbuild, '--out', site]);
if (!bundled.ok) throw new Error(`Preparing the browser build failed:\n${bundled.tail}`);
const bundler = createRequire(import.meta.url)(path.resolve(values.esbuild));
await bundleSharedBrowserPage(bundler, {page: path.join(here, 'compare-page.mjs'), outfile: path.join(site, 'compare.js'),
  project, entry: await inputFile(projectDir, project.portableEntry)});
writeFileSync(path.join(site, 'compare.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><title>Egret desktop comparison</title><link rel="icon" href="data:,">
<style>body{margin:0;background:#101018;color:#eee;font:14px sans-serif}canvas{display:block;width:${project.width}px;height:${project.height}px}</style>
<canvas id="hud" width="${project.width}" height="${project.height}"></canvas><p><button id="start">Start</button> <span id="status">Ready</span></p><script src="./fixed-step.js"></script><script type="module" src="./compare.js"></script></html>\n`);
copyFileSync(path.join(here, 'fixed-step.js'), path.join(site, 'fixed-step.js'));

// A local server for the page and its results.
const token = randomBytes(16).toString('hex');
const waiting = new Map(backends.map(name => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return [name, {promise, resolve}];
}));
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mjs': 'text/javascript; charset=utf-8'};
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (request.method === 'POST' && url.pathname === '/frame') {
    const name = url.searchParams.get('backend'), index = Number(url.searchParams.get('index'));
    const width = Number(url.searchParams.get('width')), height = Number(url.searchParams.get('height'));
    if (url.searchParams.get('token') !== token || !waiting.has(name) || !snapshots.includes(index) ||
        !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 16 * 1024 * 1024) {
      response.writeHead(403).end();
      return;
    }
    const parts = [];
    request.on('data', part => parts.push(part));
    request.on('end', () => {
      const bytes = Buffer.concat(parts);
      if (bytes.length === width * height * 4) encodePng(path.join(out, 'frames', `${name}-${index}.png`), width, height, bytes);
      response.writeHead(204).end();
    });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/result') {
    const slot = waiting.get(url.searchParams.get('backend'));
    if (url.searchParams.get('token') !== token || !slot) { response.writeHead(403).end(); return; }
    const parts = [];
    let size = 0;
    request.on('data', part => { size += part.length; if (size <= 64 * 1024 * 1024) parts.push(part); });
    request.on('end', () => {
      response.writeHead(204).end();
      let meta;
      try { meta = JSON.parse(decodeURIComponent(request.headers['x-egret-compare'] ?? '')); } catch { meta = {failure: 'Unreadable result'}; }
      slot.resolve({meta, bytes: Buffer.concat(parts)});
    });
    return;
  }
  const file = path.resolve(site, '.' + decodeURIComponent(url.pathname));
  if (request.method !== 'GET' || !file.startsWith(site + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store'});
  response.end(readFileSync(file));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const address = name => `http://127.0.0.1:${server.address().port}/compare.html?` + new URLSearchParams({backend: name,
  frames: String(frames), step: String(1000 / frameRate), taps: taps.map(({frame, x, y}) => `${frame}:${x}:${y}`).join(','),
  snapshots: snapshots.join(','), token});
const deadline = (promise, label) => Promise.race([promise, new Promise((_, reject) =>
  setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs).unref())]);

const results = {};
let launch = {kind: 'manual'};
try {
  if (values.playwright) {
    const dir = path.resolve(values.playwright);
    const loaded = await import(pathToFileURL(path.join(dir, 'index.js')).href);
    const chromium = loaded.chromium ?? loaded.default.chromium;
    const browser = await chromium.launch({...(values.channel && {channel: values.channel}), headless: values.headless});
    launch = {kind: 'playwright', playwright: readJson(path.join(dir, 'package.json'))?.version ?? null,
      channel: values.channel ?? 'chromium', headless: values.headless, browserVersion: browser.version()};
    try {
      for (const name of backends) {
        const context = await browser.newContext({viewport: {width: project.width, height: project.height + 40}});
        try {
          const page = await context.newPage();
          await page.goto(address(name));
          // A real press, so that the page may start its audio.
          await page.click('#start');
          results[name] = await deadline(waiting.get(name).promise, name);
        } catch (error) {
          results[name] = {meta: {backend: name, failure: scrub(error?.message ?? error)}, bytes: Buffer.alloc(0)};
        } finally {
          await context.close();
        }
      }
    } finally {
      await browser.close();
    }
  } else {
    console.log('Open each address in a browser on this machine and press Start:');
    for (const name of backends) console.log(`  ${address(name)}`);
    for (const name of backends) {
      try {
        results[name] = await deadline(waiting.get(name).promise, name);
      } catch (error) {
        results[name] = {meta: {backend: name, failure: scrub(error?.message ?? error)}, bytes: Buffer.alloc(0)};
      }
    }
  }
} finally {
  server.close();
}

/**
 * How two frames differ: the share of identical pixels, of pixels within 2
 * and over 8 in any channel, the largest and mean channel difference, and
 * the places (merged 8x8 cells) where they differ by more than 8.
 */
function difference(a, b, file) {
  if (a.width !== b.width || a.height !== b.height) return {sameSize: false};
  const count = a.width * a.height, image = Buffer.alloc(count * 4), cells = new Map();
  let identical = 0, within2 = 0, over8 = 0, largest = 0, sum = 0;
  for (let p = 0, i = 0; p < count; p++, i += 4) {
    let delta = 0;
    for (let c = 0; c < 4; c++) {
      const d = Math.abs(a.pixels[i + c] - b.pixels[i + c]);
      delta = Math.max(delta, d);
      sum += d;
    }
    identical += delta === 0;
    within2 += delta <= 2;
    largest = Math.max(largest, delta);
    // The first frame dimmed to grey; red where the two differ by more than 2.
    const grey = Math.round((a.pixels[i] * 0.299 + a.pixels[i + 1] * 0.587 + a.pixels[i + 2] * 0.114) * 0.35);
    image[i] = delta > 2 ? Math.min(255, 96 + delta * 2) : grey;
    image[i + 1] = image[i + 2] = delta > 2 ? grey >> 1 : grey;
    image[i + 3] = 255;
    if (delta > 8) {
      over8++;
      const key = `${Math.floor((p % a.width) / 8)},${Math.floor(p / a.width / 8)}`;
      cells.set(key, (cells.get(key) ?? 0) + 1);
    }
  }
  encodePng(file, a.width, a.height, image);
  // Join touching cells into regions, largest first.
  const regions = [], seen = new Set();
  for (const start of cells.keys()) {
    if (seen.has(start)) continue;
    const queue = [start];
    seen.add(start);
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1, pixels = 0;
    while (queue.length) {
      const key = queue.pop(), [cx, cy] = key.split(',').map(Number);
      pixels += cells.get(key);
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = `${cx + dx},${cy + dy}`;
        if (cells.has(next) && !seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }
    regions.push({x: x0 * 8, y: y0 * 8, width: (x1 - x0 + 1) * 8, height: (y1 - y0 + 1) * 8, pixels});
  }
  regions.sort((p, q) => q.pixels - p.pixels);
  return {sameSize: true, identical: identical / count, within2: within2 / count, over8: over8 / count,
    maxChannelDelta: largest, meanChannelDelta: sum / (count * 4), regionsOver8: regions.length, largestRegions: regions.slice(0, 12)};
}

const hostImage = existsSync(path.join(out, 'host.png')) ? decodePng(path.join(out, 'host.png')) : null;
const browserImages = {};
const runs = {};
for (const name of backends) {
  const {meta, bytes} = results[name];
  const entry = {...meta};
  const frame = meta.frame;
  if (!meta.failure && frame && bytes.length === frame.width * frame.height * 4) {
    browserImages[name] = {width: frame.width, height: frame.height, pixels: bytes};
    encodePng(path.join(out, `browser-${name}.png`), frame.width, frame.height, bytes);
    entry.image = `browser-${name}.png`;
    if (hostImage) entry.versusHost = {...difference(hostImage, browserImages[name], path.join(out, `diff-host-${name}.png`)),
      image: `diff-host-${name}.png`};
  } else if (!meta.failure) entry.failure = 'The page sent no frame of the expected size';
  if (entry.failure) entry.failure = scrub(entry.failure);
  runs[name] = entry;
}
// Earlier frames, where both sides kept one.
for (const name of backends) {
  const compared = [];
  for (const frame of snapshots) {
    const hostFile = path.join(out, 'frames', `host-${frame}.png`), browserFile = path.join(out, 'frames', `${name}-${frame}.png`);
    if (!existsSync(hostFile) || !existsSync(browserFile)) { compared.push({frame, compared: false}); continue; }
    const {largestRegions, ...rest} = difference(decodePng(hostFile), decodePng(browserFile), path.join(out, 'frames', `diff-host-${name}-${frame}.png`));
    compared.push({frame, ...rest, largestRegions: largestRegions?.slice(0, 4)});
  }
  if (snapshots.length) runs[name].snapshots = compared;
}
const pair = browserImages.webgpu && browserImages.webgl2
  ? {...difference(browserImages.webgpu, browserImages.webgl2, path.join(out, 'diff-webgpu-webgl2.png')), image: 'diff-webgpu-webgl2.png'}
  : null;

const keep = report => report && Object.fromEntries(['backend', 'adapter', 'deviceType', 'driver', 'driverInfo', 'software',
  'dx12Compiler', 'glPath', 'frames', 'stage', 'fixedStep', 'virtualReadyMs', 'taps', 'failure']
  .filter(key => key in report).map(key => [key, report[key]]));
const summary = {schemaVersion: 1, generatedAt: new Date().toISOString(), tool: 'runtime-sdk/desktop/compare-browser.mjs',
  machine: {platform: process.platform, release: os.release(), arch: process.arch, cpu: os.cpus()[0]?.model ?? null,
    cpuCount: os.cpus().length, memoryBytes: os.totalmem()},
  game: {name: project.name ?? null, ...(values['wing-game'] && {wingGame: values['wing-game']}), width: project.width,
    height: project.height, frameRate, frames, taps},
  host: {file: path.basename(host), bytes: statSync(host).size, sha256: sha256(host), ok: hostRun.ok,
    ...(snapshots.length && {snapshotRuns: hostSnapshots}),
    ...(!hostRun.ok && {tail: hostRun.tail}), report: keep(hostReport), image: hostImage ? 'host.png' : null},
  browser: launch, backends: runs, browserPair: pair};
writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
const line = (label, value) => console.log(`${label}: ${value ? `identical ${(value.identical * 100).toFixed(2)}%, over 8 ${(value.over8 * 100).toFixed(2)}%, max ${value.maxChannelDelta}, ${value.regionsOver8} regions` : 'not compared'}`);
for (const name of backends) runs[name].failure ? console.log(`${name}: ${runs[name].failure.split('\n')[0]}`) : line(`host vs ${name}`, runs[name].versusHost);
for (const name of backends) for (const shot of runs[name].snapshots ?? []) line(`  frame ${shot.frame} host vs ${name}`, shot.compared === false ? null : shot);
if (pair) line('webgpu vs webgl2', pair);
process.exitCode = hostRun.ok && backends.every(name => !runs[name].failure) ? 0 : 1;
