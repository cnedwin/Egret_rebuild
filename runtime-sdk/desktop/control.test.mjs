// SPDX-License-Identifier: Apache-2.0
// CPU checks for the development controller. verify-control.mjs covers the real player.
import test from 'node:test';
import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {comparePlayerSample, startPlayerSession} from './control.mjs';

const sha = 'd'.repeat(64);
const sample = {frame: 12, privateBytes: 55, gpuAllocatedBytes: 1024, intervalMs: {count: 8, p95: 12.5},
  audio: {frames: 100, audibleFrames: 10}};
const expected = {frame: 12, maxPrivateBytes: 55, maxGpuAllocatedBytes: 1024, maxIntervalP95Ms: 12.5, audible: true,
  screenSha256: sha};

test('a paused checkpoint accepts equality and reports each exceeded limit', () => {
  assert.deepEqual(comparePlayerSample(expected, sample, sha), []);
  const mismatches = comparePlayerSample({...expected, frame: 13, maxPrivateBytes: 54, maxGpuAllocatedBytes: 1023,
    maxIntervalP95Ms: 12.49, audible: false}, sample, 'a'.repeat(64));
  assert.deepEqual(mismatches.map(row => row.field), Object.keys(expected));
  assert.deepEqual(mismatches[0], {field: 'frame', expected: 13, actual: 12});
});

test('missing evidence is not zero or proof of silence', () => {
  const failures = comparePlayerSample({...expected, audible: false}, {intervalMs: {count: 0, p95: 0}});
  assert.equal(failures.length, Object.keys(expected).length);
  assert(failures.every(item => item.actual === null));
  assert.deepEqual(comparePlayerSample({audible: false}, {audio: {frames: 100, audibleFrames: 0}}), []);
  for (const audio of [{frames: 0, audibleFrames: 0}, {frames: 100, audibleFrames: 0, truncated: true}])
    assert.equal(comparePlayerSample({audible: false}, {audio})[0].actual, null);
});

test('invalid gates cannot accidentally pass', () => {
  for (const value of [null, {}, [], {typo: 0}, {frame: NaN}, {maxPrivateBytes: -1}, {screenSha256: 'a'},
    {maxIntervalP95Ms: Infinity}, {audible: 0}]) assert.throws(() => comparePlayerSample(value, sample, sha));
});

test('help requires no engine, display, scene or host and shows valid JSON lines', () => {
  const cli = fileURLToPath(new URL('./control.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [cli, '--help'], {encoding: 'utf8'});
  assert.equal(run.status, 0);
  const ops = run.stdout.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line).op);
  assert(ops.includes('record') && ops.includes('check') && ops.at(-1) === 'stop');
});

test('a disconnected reader gets no second write', () => {
  const url = new URL('./control.mjs', import.meta.url).href;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import {runPlayerCli} from '${url}';
    import {Writable} from 'node:stream';
    let writes = 0;
    Object.defineProperty(process, 'stdout', {value: new Writable({
      write(chunk, encoding, done) { writes++; done(Object.assign(Error('broken pipe'), {code: 'EPIPE'})); }
    })});
    const status = await runPlayerCli(['--unknown-option']);
    process.exitCode = status === 1 && writes === 1 ? 0 : 1;
  `], {encoding: 'utf8', timeout: 10000});
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
});

test('no launch for untrusted modes, invalid combinations, scene writes or a reused evidence directory', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-player-check-'));
  t.after(() => fs.rmSync(root, {force: true, recursive: true}));
  const scene = path.join(root, 'scene');
  fs.mkdirSync(scene);
  fs.writeFileSync(path.join(scene, 'desktop-scene.json'), '{}');
  const options = {host: process.execPath, scene, out: root};
  for (const values of [{mode: 'attach'}, {backend: 'unknown'}, {mode: 'window', audio: true},
    {mode: 'window', fixedStep: true}, {out: path.join(scene, 'output')}, {}]) {
    await assert.rejects(startPlayerSession({...options, ...values}), /headless|backend|outside|EEXIST/);
  }
  assert.deepEqual(fs.readdirSync(scene), ['desktop-scene.json']);
  assert.deepEqual(fs.readdirSync(root), ['scene']);
});
