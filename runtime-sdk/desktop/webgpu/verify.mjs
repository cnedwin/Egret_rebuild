// SPDX-License-Identifier: Apache-2.0
// Check the desktop host's browser renderer without a window: what its WebGPU and its page answer, the input that
// reaches a scene, and that a scene draws the same picture twice, after a lost device and after a change of size.
//
//   node runtime-sdk/desktop/webgpu/verify.mjs --host <egret-desktop> --esbuild <esbuild module dir> --out <new dir>
//     [--backends metal | dx12,vulkan] [--allow-software] [--frames 60] [--long 1200] [--library-dir <dir>]
//
// Add --startup-window on interactive Windows to check a visible window as well.
// Build the engine first. Writes the pictures and summary.json, and ends with 1 if anything failed.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {createStandardMaterial3D, createTorusGeometry3D, exportGlb3D, Mesh3D} from '@egret/engine/world3d';
import {decodePng, pngBytes} from '../png.mjs';
import {prepareWebGpuScene} from './prepare.mjs';

const {values} = parseArgs({options: {
  host: {type: 'string'}, esbuild: {type: 'string'}, out: {type: 'string'}, backends: {type: 'string', default: process.platform === 'win32' ? 'dx12,vulkan' : 'metal'},
  'allow-software': {type: 'boolean', default: false}, frames: {type: 'string', default: '60'}, long: {type: 'string', default: '1200'},
  'overlay-only': {type: 'boolean', default: false},
  'startup-window': {type: 'boolean', default: false},
  'library-dir': {type: 'string', multiple: true, default: []}
}});
if (!values.host || !values.esbuild || !values.out) throw Error('Supply --host, --esbuild and --out');
const root = fileURLToPath(new URL('../../..', import.meta.url)), out = path.resolve(values.out), host = path.resolve(values.host);
if (existsSync(out)) throw Error('Use a new output directory');
const frames = Number(values.frames), long = Number(values.long);
if (![frames, long].every(count => Number.isInteger(count) && count >= 40)) throw Error('--frames and --long take 40 or more');
mkdirSync(path.join(out, 'files/pictures'), {recursive: true});
mkdirSync(path.join(out, 'files/models'), {recursive: true});

// A picture whose corners differ: red first, and half clear blue at the start of the last row.
const pixels = new Uint8Array(8 * 4 * 4);
for (let at = 0; at < 32; at++) pixels.set(at === 0 ? [255, 0, 0, 255] : at === 24 ? [0, 0, 255, 128] : [at * 7, 160, 90, 255], at * 4);
writeFileSync(path.join(out, 'files/pictures/corners.png'), pngBytes(8, 4, pixels));
writeFileSync(path.join(out, 'files/pictures/wide.png'), pngBytes(4097, 1, new Uint8Array(4097 * 4)));
writeFileSync(path.join(out, 'files/models/box.glb'),
  exportGlb3D(new Mesh3D(createTorusGeometry3D({radius: 0.6, tube: 0.25}), createStandardMaterial3D({color: 0xd08040, roughness: 0.4}))));

const common = {esbuild: values.esbuild}, scenes = {check: path.join(out, 'check'), courtyard: path.join(out, 'courtyard')};
scenes.skin = path.join(out, 'skin');
await prepareWebGpuScene({...common, out: scenes.skin, entry: path.join(root, 'runtime-sdk/desktop/webgpu/check-overlay.mjs'),
  width: 400, height: 240});
if (!values['overlay-only']) await prepareWebGpuScene({...common, out: scenes.check, entry: path.join(root, 'runtime-sdk/desktop/webgpu/check.mjs'), assets: path.join(out, 'files'),
  search: `?word=${encodeURIComponent('白鹭')}`, width: 640, height: 360});
if (!values['overlay-only']) await prepareWebGpuScene({...common, out: scenes.courtyard, example: path.join(root, 'examples/open-world/courtyard.mjs')});

const results = [];
const scrub = text => String(text).split(out).join('<out>').split(root).join('<repo>/').split(os.homedir()).join('~');
function run(backend, name, scene, args, windowed = false) {
  const files = ['json', 'png'].map(kind => path.join(out, `${backend}-${name}.${kind}`));
  const result = spawnSync(host, ['--scene', scene, ...(windowed ? [] : ['--headless', '--fixed-step']), '--no-dialog', '--backend', backend, '--report', files[0], '--screenshot', files[1],
    ...(values['allow-software'] ? ['--allow-software'] : []), ...values['library-dir'].flatMap(dir => ['--library-dir', dir]), ...args],
  {encoding: 'utf8', timeout: 10 * 60 * 1000, maxBuffer: 64 * 1024 * 1024});
  const report = existsSync(files[0]) ? JSON.parse(readFileSync(files[0], 'utf8')) : null;
  if (result.status !== 0) throw Error(`${name} ended with ${result.status}: ${scrub(`${result.stderr}\n${report?.failure ?? ''}`.trim().split('\n').slice(-6).join('\n'))}`);
  return {report, log: `${result.stderr}`, picture: decodePng(files[1])};
}
function check(backend, name, work) {
  const started = performance.now(), entry = {backend, name, ok: true};
  try { Object.assign(entry, work()); } catch (error) { Object.assign(entry, {ok: false, error: scrub(error.message)}); }
  entry.seconds = Number(((performance.now() - started) / 1000).toFixed(1));
  results.push(entry);
  console.log(`${entry.ok ? 'ok' : 'FAILED'} ${backend} ${name}${entry.ok ? '' : `: ${entry.error}`}`);
}
const expect = (condition, message) => { if (!condition) throw Error(message); };
const same = (one, two) => one.width === two.width && one.height === two.height && Buffer.from(one.pixels).equals(Buffer.from(two.pixels));

// Keep the loading-to-first interval when it exists. No device-independent speed target.
function checkIntervals(report) {
  const {intervalMs: {count, maxAt, max}, frameIntervalsMs: samples} = report;
  expect(samples.length === count && samples.every(ms => Number.isFinite(ms) && ms >= 0) &&
    Math.abs(samples[maxAt] - max) < .0001 && Math.abs(Math.max(...samples) - max) < .0001, 'Incomplete interval trace');
}

for (const backend of values.backends.split(',').filter(Boolean)) {
  check(backend, 'transparent Play and SkinUi on a static WebGPU canvas', () => {
    const steps = ['--frames', '48', '--tap', '6:200:120', '--tap', '10:20:20', '--tap', '13:200:198',
      '--compose', '16:nihao', '--commit', '18:你好', '--compose', '19:ming', '--compose', '20:',
      '--key', '22:down:Enter', '--key', '23:up:Enter'];
    const result = run(backend, 'skin', scenes.skin, steps);
    const detached = run(backend, 'skin-detached', scenes.skin, [...steps, '--search', '?detach']);
    for (const {log, report} of [result, detached]) {
      const record = JSON.parse(/skin-results (\{.*\})/.exec(log)?.[1] ?? 'null');
      expect(record && record.taps === 1 && record.world === 1 && record.submissions > 0 &&
        record.text === '你好' && !record.editing && !record.keyLeaks, 'Missing input or extra events on the world');
      expect(report.webgpu.devices === 1, 'The UI must borrow the device');
    }
    expect(detached.log.includes('skin-detached'), 'Second Play session was not closed');
    const {width, height, pixels} = result.picture, base = detached.picture.pixels;
    expect(width === 400 && height === 240 && pixels.length === base.length, 'Unexpected output size');
    let letters = 0, face = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const x = i / 4 % width, y = Math.floor(i / 4 / width);
      for (let k = 0; k < 4; k++) {
        expect(base[i+k] === base[k], 'UI pixels remained after closing');
        if (x < 40 || x >= 360 || y < 40) expect(pixels[i+k] === base[k], 'UI covered the empty world');
      }
      if (x >= 110 && x < 290 && y >= 90 && y < 150) {
        if (pixels[i] > 205 && pixels[i+1] > 205 && pixels[i+2] > 205) letters++;
        if (pixels[i+2] > 130 && pixels[i] < 140) face++;
      }
    }
    expect(letters > 20 && face > 3000 && base[2] > base[1] && base[1] > base[0], 'Expected text, button and world');
    return {letters, face};
  });
  if (values['overlay-only']) continue;
  check(backend, 'answers and input', () => {
    const wave = path.join(out, backend + '-check.wav');
    const {report, log, picture} = run(backend, 'check', scenes.check, ['--audio-out', wave, '--frames', '60', '--tap', '10:320:180', '--mouse', '20:down:100:50', '--mouse', '22:up:100:50',
      '--wheel', '24:100:50:0:120', '--key', '30:down:KeyW', '--key', '31:up:KeyW', '--pad', '34:a=1', '--resize', '40:800:450']);
    const recording = readFileSync(wave);
    expect(recording.toString('ascii', 0, 4) === 'RIFF' && recording.toString('ascii', 8, 12) === 'WAVE' &&
      recording.readUInt16LE(22) === 2 && recording.readUInt32LE(24) === 48000 && recording.readUInt16LE(34) === 16 &&
      recording.readUInt32LE(40) === 48000 * 4 && recording.length === 44 + 48000 * 4, 'Expected one second of stereo PCM');
    const lines = log.split('\n').map(line => /^\[js\] (check|heard): (.*)$/.exec(line)?.slice(1).join(' ')).filter(Boolean);
    for (const wanted of ['adapter', 'buffers', 'scopes', 'shaders', 'drawing', 'pictures', 'canvas', 'absent', 'page', 'loss', 'app'])
      expect(lines.includes(`check ${wanted}`), `No answer from the check ${wanted}`);
    for (const wanted of ['touch down 320 180', 'touch up', 'click 320 180', 'mouse down 100 50', 'mouse up', 'click 100 50', 'wheel 1', 'key KeyW w', 'pad 0', 'resize 800 450'])
      expect(lines.includes(`heard ${wanted}`), `The scene did not hear ${wanted}; it heard ${lines.filter(line => line.startsWith('heard')).join(', ')}`);
    expect(picture.width === 800 && picture.height === 450, `The picture is ${picture.width}x${picture.height}`);
    return {adapter: report.adapter, software: report.software};
  });
  check(backend, 'a static opening picture leaves the game clock and input alone', () => {
    const {report, log, picture} = run(backend, 'prepared', scenes.check, ['--search', `?word=${encodeURIComponent('白鹭')}&prepare=1`,
      '--frames', '40', '--key', '1:down:KeyW', '--key', '2:up:KeyW']);
    expect(log.includes('check: prepared') && log.includes('heard: key KeyW w'), 'Missing static render or input');
    expect(report.frames === 40 && report.intervalMs.count === 39 && report.fixedStepWaitMs.count === 40 &&
      !report.webgpu.windowPresents && picture.width === 640 && picture.height === 360, 'Unexpected headless frame accounting');
    checkIntervals(report);
    return {readyMs: report.readyMs, firstFrameMs: report.firstFrameMs, fixedStepWaitMs: report.fixedStepWaitMs};
  });
  if (values['startup-window']) check(backend, 'opening the game window', () => {
    const {report} = run(backend, 'window', scenes.courtyard, ['--frames', '60'], true);
    const {firstPresent, loadingCard, loadingCardEnd, beforeReveal, afterReveal} = report.startupMs;
    expect(report.frames === 60 && report.webgpu.windowPresents.fresh > 0 && firstPresent >= 0 &&
      afterReveal >= beforeReveal, 'Missing window picture or reveal');
    if (process.platform === 'win32' && ['dx12', 'vulkan'].includes(backend)) {
      expect(loadingCard >= afterReveal && firstPresent >= loadingCard && loadingCardEnd >= firstPresent,
        'The startup card did not cover the wait for the first picture');
    }
    checkIntervals(report);
    return {readyMs: report.readyMs, firstFrameMs: report.firstFrameMs, startupMs: report.startupMs, intervals: report.intervalMs};
  });
  let still;
  check(backend, 'the same picture twice', () => {
    const [one, two] = ['first', 'second'].map(name => run(backend, name, scenes.courtyard, ['--frames', String(frames)]));
    const shades = new Set();
    for (let at = 0; at < one.picture.pixels.length; at += 4 * 97) shades.add(one.picture.pixels[at] << 8 | one.picture.pixels[at + 1]);
    expect(shades.size > 500, `The picture has only ${shades.size} shades`);
    expect(same(one.picture, two.picture), 'Two runs differ');
    still = one.picture;
    return {readyMs: one.report.readyMs, firstFrameMs: one.report.firstFrameMs, scriptMs: one.report.captureMs.p50, drawn: one.report.webgpu.lastFrame};
  });
  check(backend, 'a lost device', () => {
    const {report, picture, log} = run(backend, 'lost', scenes.courtyard, ['--frames', String(frames), '--lose-device', '0']);
    expect(report.webgpu.devices === 2, `The scene used ${report.webgpu.devices} devices`);
    expect(!/Uncaptured/.test(log), `The host told more than the loss: ${log}`);
    expect(still && same(still, picture), 'The picture after a lost device differs');
  });
  check(backend, 'no picture from a device that is gone', () => {
    let error;
    try { run(backend, 'gone', scenes.courtyard, ['--frames', '40', '--lose-device', '39']); } catch (reason) { error = reason.message; }
    expect(/ended with 1:[^]*the GPU device was lost/.test(error), `The host should say why there is no picture: ${error}`);
  });
  check(backend, 'only the surviving device retains native objects', () => {
    const {report, picture, log} = run(backend, 'retire', scenes.check, ['--frames', '5', '--search', '?retire=3']);
    const match = /check: retire 3 timestamp=(true|false) published=(\d+)/.exec(log);
    expect(match && match[2] === '0', 'A late pipeline was published or the device check did not complete');
    expect(!/Uncaptured/.test(log), 'Unexpected validation error during device retirement');
    const timed = match[1] === 'true';
    const counts = {buffers: 1, samplers: 1, bindGroupLayouts: 2, pipelineLayouts: 1, bindGroups: 1,
      shaderModules: 1, pipelines: 1, querySets: timed ? 1 : 0};
    for (const [kind, wanted] of Object.entries(counts))
      expect(report.webgpu.live[kind] === wanted, kind + ' live after loss: ' + report.webgpu.live[kind] + ', expected ' + wanted);
    const at = (Math.floor(picture.height / 2) * picture.width + Math.floor(picture.width / 2)) * 4;
    expect(picture.pixels[at + 1] > 240 && picture.pixels[at] < 16, 'The unaffected device did not draw its green triangle');
    return {live: report.webgpu.live, timestampQuery: timed};
  });
  check(backend, '80 lost devices give their memory back', () => {
    const bytes = [1, 80].map(count => run(backend, `lose-${count}`, scenes.check, ['--frames', '40', '--search', `?word=${encodeURIComponent('白鹭')}&lose=${count}`]).report.processPrivateBytes);
    expect(bytes[1] - bytes[0] < 128 * 1024 * 1024, `${bytes[0] >> 20} MiB grew to ${bytes[1] >> 20}`);
    return {privateBytes: bytes};
  });
  check(backend, 'another size and back', () => {
    const {picture} = run(backend, 'resized', scenes.courtyard, ['--frames', String(frames), '--resize', '20:640:360', '--resize', '30:1280:720']);
    expect(still && same(still, picture), 'The picture after a change of size differs');
  });
  check(backend, `${long} frames keep their objects`, () => {
    const live = [frames, long].map(count => run(backend, `long-${count}`, scenes.courtyard, ['--frames', String(count), '--unpaced']).report);
    const [early, late] = live.map(report => Object.values(report.webgpu.live).reduce((sum, count) => sum + count, 0));
    expect(late <= early * 1.25 + 64, `${early} live objects grew to ${late}`);
    return {objects: [early, late], peakResidentBytes: live.map(report => report.processPeakResidentBytes)};
  });
}
writeFileSync(path.join(out, 'summary.json'), JSON.stringify({schemaVersion: 1, system: `${os.platform()} ${os.arch()}`, results}, null, 2) + '\n');
if (!results.length || results.some(entry => !entry.ok)) process.exitCode = 1;
