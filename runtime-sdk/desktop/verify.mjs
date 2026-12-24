// SPDX-License-Identifier: Apache-2.0
// Verify the desktop host on this machine, one graphics back end at a time:
// the shared 2D pixel corpora, the reference scene and, optionally, a Wing
// template game (fresh start, injected touches, save and reload, injected keys
// and a scripted pad, then a paced run for timing and memory). Everything lands in one new directory with a
// summary.json that names no local paths.
//
//   node runtime-sdk/desktop/verify.mjs --host <egret-desktop> --esbuild <esbuild module dir> --out <new dir>
//     [--backends dx12,vulkan,gl] [--allow-software] [--frames 600] [--window]
//     [--dx12-compiler auto|dxc|fxc] [--angle-dir <dir with libEGL and libGLESv2>] [--dxc-dir <dir with dxcompiler.dll>]
//     [--power high|low]
//     [--wing-game <id> [--wing <Wing dir>] [--tap FRAME:X:Y ...] [--key FRAME:down|up:CODE ...]
//      [--pad FRAME:CONTROL=VALUE ...]]
//
// Keys and a pad that do the same in the game, as Enter and a pad's A on a
// focused button, are checked to draw the same frame. The touched run also
// writes the game's sound mix: the touches must start a sound that loads and
// is heard, and the mix, which the GPU plays no part in, must be the same
// bytes on every back end.
//
// --angle-dir names a directory holding ANGLE's libEGL and libGLESv2, for a
// host whose GL back end goes through ANGLE, and --dxc-dir one holding
// dxcompiler.dll. A Windows host is given them with --library-dir, since it
// never searches PATH; elsewhere ANGLE's directory goes first on the
// library search path. The summary records the libraries' digests, not the
// paths, and each run report says where the host loaded them from.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {decodePng} from './png.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const defaults = {win32: 'dx12,vulkan,gl', darwin: 'metal'}[process.platform] ?? 'vulkan,gl';
const {values} = parseArgs({options: {
  host: {type: 'string'}, esbuild: {type: 'string'}, out: {type: 'string'},
  backends: {type: 'string', default: defaults}, 'allow-software': {type: 'boolean', default: false},
  frames: {type: 'string', default: '600'}, window: {type: 'boolean', default: false},
  'dx12-compiler': {type: 'string', default: 'auto'}, 'angle-dir': {type: 'string'}, 'dxc-dir': {type: 'string'},
  'wing-game': {type: 'string'}, wing: {type: 'string'}, tap: {type: 'string', multiple: true, default: []},
  key: {type: 'string', multiple: true, default: []}, pad: {type: 'string', multiple: true, default: []},
  power: {type: 'string', default: 'high'}
}});
if (!values.host || !values.esbuild || !values.out) throw new Error('--host, --esbuild and --out are required');
const host = path.resolve(values.host);
const out = path.resolve(values.out);
if (existsSync(out)) throw new Error('--out must name a new directory');
const backends = values.backends.split(',').map(name => name.trim()).filter(Boolean);
const frames = Number.parseInt(values.frames, 10);
if (!Number.isInteger(frames) || frames < 1) throw new Error('--frames must be a positive integer');
if (!['auto', 'dxc', 'fxc'].includes(values['dx12-compiler'])) throw new Error('--dx12-compiler is auto, dxc or fxc');
if (!['high', 'low'].includes(values.power)) throw new Error('--power is high or low');
const libraryDirs = [];
const digests = (dir, names) => Object.fromEntries(names.map(name => {
  const bytes = readFileSync(path.join(dir, name));
  return [name, {bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')}];
}));
let angle = null;
if (values['angle-dir']) {
  const dir = path.resolve(values['angle-dir']);
  const libraries = readdirSync(dir).filter(name => /^lib(EGL|GLESv2)\.(dll|dylib|so)$/.test(name)).sort();
  if (libraries.length !== 2) throw new Error('--angle-dir must hold libEGL and libGLESv2');
  angle = digests(dir, libraries);
  if (process.platform === 'win32') {
    libraryDirs.push(dir);
  } else {
    // Children inherit the environment.
    const key = process.platform === 'darwin' ? 'DYLD_LIBRARY_PATH' : 'LD_LIBRARY_PATH';
    process.env[key] = [dir, process.env[key]].filter(Boolean).join(path.delimiter);
  }
}
let dxc = null;
if (values['dxc-dir']) {
  if (process.platform !== 'win32') throw new Error('--dxc-dir is for a Windows host');
  const dir = path.resolve(values['dxc-dir']);
  if (!existsSync(path.join(dir, 'dxcompiler.dll'))) throw new Error('--dxc-dir must hold dxcompiler.dll');
  dxc = digests(dir, readdirSync(dir).filter(name => /^dx(compiler|il)\.dll$/i.test(name)).sort());
  libraryDirs.push(dir);
}
const libraryArgs = libraryDirs.flatMap(dir => ['--library-dir', dir]);
// Every host run takes these; the default `auto` is the host's own default.
const software = [...(values['allow-software'] ? ['--allow-software'] : []), '--dx12-compiler', values['dx12-compiler'],
  '--power', values.power, ...libraryArgs];
mkdirSync(out, {recursive: true});

function run(command, args, timeout = 10 * 60 * 1000) {
  const result = spawnSync(command, args, {encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024});
  const lines = `${result.stderr ?? ''}${result.error ? `\n${result.error.message}` : ''}`.trim().split('\n');
  return {ok: result.status === 0, tail: lines.slice(-4).join('\n')};
}
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const readJson = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;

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
  'attempts', 'dx12Compiler', 'glPath', 'libraries', 'frames', 'logical', 'stage', 'readyMs', 'publishedMs', 'firstFrameMs', 'startupMs',
  'gpuOpenMs', 'pipelineMs', 'fontLoadMs', 'captureMs', 'encodeMs', 'gpuWaitMs', 'intervalMs',
  'v8HeapUsedBytes', 'v8HeapCommittedBytes', 'pageBytes', 'pageCount', 'gpuAllocatedBytes', 'gpuReservedBytes',
  'processResidentBytes', 'processPeakResidentBytes', 'processPrivateBytes', 'videoMemory', 'lastFrame', 'taps', 'keys', 'gamepads', 'post',
  'supersample', 'supersampleMode', 'supersampleFallback', 'output', 'textDensity', 'stageBytes', 'inputDigest',
  'inputBytes', 'stalls', 'swapchain', 'audio', 'failure']
  .filter(key => key in report).map(key => [key, report[key]]));

/**
 * The 32-bit values of named data symbols a Windows executable exports, or
 * null for a name it does not export. Hybrid-graphics drivers read two such
 * symbols to put the program on the discrete GPU.
 */
function peDataExports(file, names) {
  const b = readFileSync(file);
  const found = Object.fromEntries(names.map(name => [name, null]));
  if (b.length < 0x40 || b.toString('latin1', 0, 2) !== 'MZ') return found;
  const pe = b.readUInt32LE(0x3c);
  if (b.toString('latin1', pe, pe + 4) !== 'PE\0\0') return found;
  const sections = b.readUInt16LE(pe + 6), optionalSize = b.readUInt16LE(pe + 20), optional = pe + 24;
  const directories = optional + (b.readUInt16LE(optional) === 0x20b ? 112 : 96);
  const exportRva = b.readUInt32LE(directories), table = optional + optionalSize;
  const offset = rva => {
    for (let i = 0; i < sections; i++) {
      const at = table + i * 40, va = b.readUInt32LE(at + 12), size = Math.max(b.readUInt32LE(at + 8), b.readUInt32LE(at + 16));
      if (rva >= va && rva < va + size) return rva - va + b.readUInt32LE(at + 20);
    }
    return null;
  };
  const dir = exportRva ? offset(exportRva) : null;
  if (dir === null) return found;
  const count = b.readUInt32LE(dir + 24), functions = offset(b.readUInt32LE(dir + 28));
  const nameTable = offset(b.readUInt32LE(dir + 32)), ordinals = offset(b.readUInt32LE(dir + 36));
  for (let i = 0; i < count; i++) {
    const nameAt = offset(b.readUInt32LE(nameTable + i * 4));
    const name = b.toString('latin1', nameAt, b.indexOf(0, nameAt));
    if (!(name in found)) continue;
    const valueAt = offset(b.readUInt32LE(functions + b.readUInt16LE(ordinals + i * 2) * 4));
    found[name] = valueAt === null ? null : b.readUInt32LE(valueAt);
  }
  return found;
}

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
  options: {backends, allowSoftware: values['allow-software'], frames, window: values.window, game: game ?? null, taps: values.tap,
    keys: values.key, pads: values.pad,
    dx12Compiler: values['dx12-compiler'], dxcBesideHost: existsSync(path.join(path.dirname(host), 'dxcompiler.dll')),
    libraryDirs: libraryDirs.length, power: values.power},
  angle,
  dxc,
  scenes: Object.fromEntries(Object.entries(built).map(([name, result]) => [name, result.ok ? 'built' : result.tail])),
  backends: {}};
let failed = Object.values(built).some(result => !result.ok);
if (process.platform === 'win32') {
  summary.host.discreteGpuExports = peDataExports(host, ['NvOptimusEnablement', 'AmdPowerXpressRequestHighPerformance']);
  failed ||= !Object.values(summary.host.discreteGpuExports).every(value => value === 1);
}

for (const backend of backends) {
  const dir = path.join(out, backend);
  mkdirSync(dir);
  const entry = summary.backends[backend] = {};
  const pixels = run(process.execPath, [path.join(here, 'check-wgpu-project.mjs'), '--host', host, '--backend', backend,
    '--dx12-compiler', values['dx12-compiler'], ...(values['allow-software'] ? ['--allow-software'] : []), ...libraryArgs,
    '--power', values.power]);
  entry.pixels = pixels.ok ? 'passed' : pixels.tail;
  const play = (scene, name, extra, headless = true) => {
    const result = run(host, ['--scene', path.join(scenes, scene), '--backend', backend, ...software,
      ...(headless ? ['--headless'] : ['--no-dialog']),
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
      input: play(game, 'game-input', [...fixed(200), ...taps, ...saves('play'),
        '--audio-out', path.join(dir, 'game-input.wav')]),
      reload: play(game, 'game-reload', [...fixed(200), ...saves('play')]),
      ...(values.key.length && {keys: play(game, 'game-keys', [...fixed(200), ...values.key.flatMap(key => ['--key', key]),
        ...saves('keys')])}),
      ...(values.pad.length && {pad: play(game, 'game-pad', [...fixed(200), ...values.pad.flatMap(pad => ['--pad', pad]),
        ...saves('pad')])}),
      paced: play(game, 'game-paced', ['--frames', String(frames), ...saves('paced')])
    };
    const shot = name => path.join(dir, `${name}.png`);
    const savedFiles = existsSync(path.join(dir, 'saves-play'))
      ? readdirSync(path.join(dir, 'saves-play'), {recursive: true}).filter(name => !String(name).endsWith('.lock') &&
        statSync(path.join(dir, 'saves-play', String(name))).isFile()).length : 0;
    const changed = name => entry.game[name].ok && sha256(shot(`game-${name}`)) !== sha256(shot('game-fresh'));
    const sound = entry.game.input.report?.audio;
    entry.game.checks = {
      ...(values.tap.length && {
        inputChanged: changed('input'),
        saveWritten: savedFiles > 0,
        reloadRestored: changed('reload'),
        soundHeard: Boolean(sound && sound.played > 0 && sound.failed === 0 && sound.capture?.audibleFrames > 0)
      }),
      ...(values.key.length && {keysChanged: changed('keys')}),
      ...(values.pad.length && {padChanged: changed('pad')}),
      ...(values.key.length && values.pad.length && {
        padMatchesKeys: entry.game.keys.ok && entry.game.pad.ok && sha256(shot('game-pad')) === sha256(shot('game-keys'))
      })
    };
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
// The mix comes from the game's clock and the CPU mixer alone.
const mixes = backends.map(backend => path.join(out, backend, 'game-input.wav'));
if (game && values.tap.length && mixes.every(file => existsSync(file))) {
  summary.soundMix = {sha256: sha256(mixes[0]), bytes: statSync(mixes[0]).size,
    sameOnEveryBackend: mixes.every(file => sha256(file) === sha256(mixes[0]))};
  failed ||= !summary.soundMix.sameOnEveryBackend;
}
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
  if (entry.pixels !== 'passed') console.log(String(entry.pixels).trimEnd().replace(/^/gm, '        '));
}
// What else fails the run says so too: a scene that was not packed is missing above.
for (const [name, result] of Object.entries(summary.scenes))
  if (result !== 'built') console.log(`scene ${name} FAIL\n` + String(result).trimEnd().replace(/^/gm, '        '));
if (summary.soundMix?.sameOnEveryBackend === false) console.log('sound FAIL  the mix differs between the back ends');
if (Object.values(summary.host.discreteGpuExports ?? {}).some(value => value !== 1))
  console.log('host FAIL  the executable does not ask for the discrete graphics card');
console.log(`summary: ${path.join(out, 'summary.json')}`);
process.exitCode = failed ? 1 : 0;
