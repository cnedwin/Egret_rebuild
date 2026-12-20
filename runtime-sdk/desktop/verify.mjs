// SPDX-License-Identifier: Apache-2.0
// Verify the desktop host on this machine, one graphics back end at a time:
// the shared 2D pixel corpora, the reference scene and, optionally, a Wing
// template game (fresh start, injected touches, save and reload, then a paced
// run for timing and memory). Everything lands in one new directory with a
// summary.json that names no local paths.
//
//   node runtime-sdk/desktop/verify.mjs --host <egret-desktop> --esbuild <esbuild module dir> --out <new dir>
//     [--backends dx12,vulkan,gl] [--allow-software] [--frames 600] [--window]
//     [--wing-game <id> [--wing <Wing dir>] [--tap FRAME:X:Y ...]]
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {inflateSync} from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const defaults = {win32: 'dx12,vulkan,gl', darwin: 'metal'}[process.platform] ?? 'vulkan,gl';
const {values} = parseArgs({options: {
  host: {type: 'string'}, esbuild: {type: 'string'}, out: {type: 'string'},
  backends: {type: 'string', default: defaults}, 'allow-software': {type: 'boolean', default: false},
  frames: {type: 'string', default: '600'}, window: {type: 'boolean', default: false},
  'wing-game': {type: 'string'}, wing: {type: 'string'}, tap: {type: 'string', multiple: true, default: []}
}});
if (!values.host || !values.esbuild || !values.out) throw new Error('--host, --esbuild and --out are required');
const host = path.resolve(values.host);
const out = path.resolve(values.out);
if (existsSync(out)) throw new Error('--out must name a new directory');
const backends = values.backends.split(',').map(name => name.trim()).filter(Boolean);
const frames = Number.parseInt(values.frames, 10);
if (!Number.isInteger(frames) || frames < 1) throw new Error('--frames must be a positive integer');
const software = values['allow-software'] ? ['--allow-software'] : [];
mkdirSync(out, {recursive: true});

function run(command, args, timeout = 10 * 60 * 1000) {
  const result = spawnSync(command, args, {encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024});
  const lines = `${result.stderr ?? ''}${result.error ? `\n${result.error.message}` : ''}`.trim().split('\n');
  return {ok: result.status === 0, tail: lines.slice(-4).join('\n')};
}
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const readJson = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;

/** Decode the host's own screenshots: 8-bit RGBA, not interlaced. */
function decodePng(file) {
  const bytes = readFileSync(file);
  let width = 0, height = 0;
  const data = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at), type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error('Expected 8-bit RGBA PNG');
    } else if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * 4, pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? pixels[y * stride + x - 4] : 0, b = y ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y ? pixels[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predictor = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      pixels[y * stride + x] = (row[x] + predictor) & 255;
    }
  }
  return {width, height, pixels};
}

/** Largest channel difference and the share of pixels differing by more than 8. */
function compare(fileA, fileB) {
  if (!existsSync(fileA) || !existsSync(fileB)) return null;
  const a = decodePng(fileA), b = decodePng(fileB);
  if (a.width !== b.width || a.height !== b.height) return {sameSize: false};
  let max = 0, over = 0;
  for (let i = 0; i < a.pixels.length; i += 4) {
    let delta = 0;
    for (let c = 0; c < 4; c++) delta = Math.max(delta, Math.abs(a.pixels[i + c] - b.pixels[i + c]));
    max = Math.max(max, delta);
    if (delta > 8) over++;
  }
  return {sameSize: true, maxChannelDelta: max, pixelsOver8: over / (a.width * a.height)};
}

const keep = report => report && Object.fromEntries(['backend', 'adapter', 'deviceType', 'driver', 'driverInfo', 'software',
  'frames', 'logical', 'stage', 'readyMs', 'firstFrameMs', 'fontLoadMs', 'captureMs', 'encodeMs', 'gpuWaitMs', 'intervalMs',
  'v8HeapUsedBytes', 'v8HeapCommittedBytes', 'pageBytes', 'pageCount', 'gpuAllocatedBytes', 'gpuReservedBytes',
  'processResidentBytes', 'processPeakResidentBytes', 'processPrivateBytes', 'lastFrame', 'taps', 'failure']
  .filter(key => key in report).map(key => [key, report[key]]));

// Scenes are built once and shared by every back end.
const scenes = path.join(out, 'scenes');
mkdirSync(scenes);
const prepare = path.join(here, 'prepare.mjs');
const built = {fixture: run(process.execPath, [prepare, '--esbuild', values.esbuild, '--out', path.join(scenes, 'fixture')])};
const game = values['wing-game'];
if (game) {
  const wing = path.resolve(values.wing ?? path.join(repo, 'Wing'));
  const project = path.join(out, 'projects', game);
  try {
    const {nativeProject} = await import(pathToFileURL(path.join(wing, 'server', 'native-project.mjs')).href);
    // The Android target shares the V8 portable contract the desktop host runs.
    const {entries} = await nativeProject({projectDir: path.join(wing, 'games', game), vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public', 'runtime', 'wing-sdk.mjs'), rsdkRoot: repo}, 'android');
    for (const [name, bytes] of Object.entries(entries)) {
      const file = path.join(project, name);
      mkdirSync(path.dirname(file), {recursive: true});
      writeFileSync(file, bytes);
    }
    built.game = run(process.execPath, [prepare, '--esbuild', values.esbuild, '--project', project, '--out', path.join(scenes, game)]);
  } catch (error) {
    built.game = {ok: false, tail: String(error?.message ?? error)};
  }
}

const summary = {schemaVersion: 1, generatedAt: new Date().toISOString(),
  machine: {platform: process.platform, release: os.release(), arch: process.arch, cpu: os.cpus()[0]?.model ?? null,
    cpuCount: os.cpus().length, memoryBytes: os.totalmem()},
  host: {file: path.basename(host), bytes: statSync(host).size, sha256: sha256(host)},
  options: {backends, allowSoftware: values['allow-software'], frames, window: values.window, game: game ?? null, taps: values.tap},
  scenes: Object.fromEntries(Object.entries(built).map(([name, result]) => [name, result.ok ? 'built' : result.tail])),
  backends: {}};
let failed = Object.values(built).some(result => !result.ok);

for (const backend of backends) {
  const dir = path.join(out, backend);
  mkdirSync(dir);
  const entry = summary.backends[backend] = {};
  const pixels = run(process.execPath, [path.join(here, 'check-wgpu-project.mjs'), '--host', host, '--backend', backend, ...software]);
  entry.pixels = pixels.ok ? 'passed' : pixels.tail;
  const play = (scene, name, extra, headless = true) => {
    const result = run(host, ['--scene', path.join(scenes, scene), '--backend', backend, ...software, ...(headless ? ['--headless'] : []),
      '--screenshot', path.join(dir, `${name}.png`), '--report', path.join(dir, `${name}.json`), ...extra]);
    return {ok: result.ok, report: keep(readJson(path.join(dir, `${name}.json`))), ...(!result.ok && {error: result.tail})};
  };
  const fixed = count => ['--fixed-step', '--unpaced', '--frames', String(count)];
  const saves = name => ['--save-dir', path.join(dir, `saves-${name}`)];
  entry.fixture = play('fixture', 'fixture', [...fixed(120), ...saves('fixture')]);
  let ok = pixels.ok && entry.fixture.ok;
  if (game && built.game.ok) {
    const taps = values.tap.flatMap(tap => ['--tap', tap]);
    entry.game = {
      fresh: play(game, 'game-fresh', [...fixed(200), ...saves('fresh')]),
      input: play(game, 'game-input', [...fixed(200), ...taps, ...saves('play')]),
      reload: play(game, 'game-reload', [...fixed(200), ...saves('play')]),
      paced: play(game, 'game-paced', ['--frames', String(frames), ...saves('paced')])
    };
    const shot = name => path.join(dir, `${name}.png`);
    const savedFiles = existsSync(path.join(dir, 'saves-play'))
      ? readdirSync(path.join(dir, 'saves-play'), {recursive: true}).filter(name => !String(name).endsWith('.lock') &&
        statSync(path.join(dir, 'saves-play', String(name))).isFile()).length : 0;
    entry.game.checks = values.tap.length ? {
      inputChanged: entry.game.input.ok && sha256(shot('game-input')) !== sha256(shot('game-fresh')),
      saveWritten: savedFiles > 0,
      reloadRestored: entry.game.reload.ok && sha256(shot('game-reload')) !== sha256(shot('game-fresh'))
    } : {};
    if (values.window) entry.game.window = play(game, 'game-window', ['--frames', String(frames), ...saves('window')], false);
    ok &&= Object.values(entry.game).every(result => result.ok !== false) && Object.values(entry.game.checks).every(Boolean);
  }
  entry.ok = ok;
  failed ||= !ok;
}

// The same fixed-step frame on every back end: rasterization may differ in
// the last bits of anti-aliased edges, not in what is drawn.
const [first, ...rest] = backends;
summary.crossBackend = Object.fromEntries(rest.flatMap(backend => ['fixture', ...(game ? ['game-fresh'] : [])].map(name =>
  [`${backend}/${name} vs ${first}/${name}`, compare(path.join(out, first, `${name}.png`), path.join(out, backend, `${name}.png`))])));
writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
for (const [backend, entry] of Object.entries(summary.backends)) {
  const paced = entry.game?.paced?.report;
  console.log(`${backend.padEnd(7)} ${entry.ok ? 'PASS' : 'FAIL'}  pixels=${entry.pixels === 'passed' ? 'ok' : 'FAIL'}` +
    `  adapter=${entry.fixture.report?.adapter ?? '-'} (${entry.fixture.report?.deviceType ?? '-'})` +
    (entry.game ? `  checks=${JSON.stringify(entry.game.checks)}` : '') +
    (paced?.intervalMs ? `  interval p50/p99=${paced.intervalMs.p50.toFixed(2)}/${paced.intervalMs.p99.toFixed(2)}ms` +
      `  firstFrame=${paced.firstFrameMs}ms  resident=${(paced.processResidentBytes / 1048576).toFixed(0)}MiB` : '') +
    (entry.game?.window ? `  window=${entry.game.window.ok ? 'ok' : 'FAIL'}` +
      (entry.game.window.report?.intervalMs ? ` p50/p99=${entry.game.window.report.intervalMs.p50.toFixed(2)}/${entry.game.window.report.intervalMs.p99.toFixed(2)}ms` : '') : ''));
}
console.log(`summary: ${path.join(out, 'summary.json')}`);
process.exitCode = failed ? 1 : 0;
