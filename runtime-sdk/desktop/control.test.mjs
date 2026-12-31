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

// Use actual stdin, stdout and recording files, with a tiny Node child in
// place of the GPU host. Only the isolated CLI process changes its spawn.
function recordSession(t, scenario, script, expectedExit = 0) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-record-'));
  t.after(() => fs.rmSync(base, {recursive: true, force: true}));
  const scene = path.join(base, 'scene'), out = path.join(base, 'out');
  fs.mkdirSync(scene);
  fs.writeFileSync(path.join(scene, 'desktop-scene.json'), '{}');
  const player = `
    import fs from 'node:fs';
    import {createInterface} from 'node:readline';
    import {pngBytes} from ${JSON.stringify(new URL('./png.mjs', import.meta.url).href)};
    const scenario = process.argv[1];
    let frame = 1, recording;
    const send = (id, extra = {}) => console.log('EGRET_CONTROL ' + JSON.stringify({id, ok:true, paused:true, frame, ...extra}));
    send(0);
    for await (const line of createInterface({input:process.stdin})) {
      const [number, op, arg] = line.split('\\t'), id = Number(number);
      if (scenario === 'keys' && (op === 'keyFocused' || op === 'key')) {
        const accepted = op === 'key';
        send(id, {ok:accepted, queued:accepted, keyId:id});
        continue;
      }
      if (op === 'record') recording = id;
      if (op === 'advance') frame += Number(arg);
      if (op === 'endRecord') {
        const count = scenario === 'empty' ? 0 : 2;
        if (scenario === 'collision') fs.writeFileSync('capture/video-' + recording + '.json', 'existing');
        for (let i = 0; i < count && scenario !== 'missing'; i++) {
          const w = i && scenario === 'resize' ? 2 : 1;
          fs.writeFileSync('capture/record-' + recording + '-' + i + '.png', pngBytes(w, 1, Buffer.alloc(w * 4)));
        }
        send(id, {count, truncated:scenario === 'limit', reason:scenario === 'limit' ? 'Recording frame limit reached' : null});
      } else {
        if (op === 'stop') fs.writeFileSync('report.json', '{}');
        send(id);
      }
    }
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import cp from 'node:child_process';
    import {syncBuiltinESMExports} from 'node:module';
    const spawn = cp.spawn;
    cp.spawn = (exe, args, options) => spawn(exe, ['--input-type=module', '-e', ${JSON.stringify(player)}, process.argv[1]], options);
    syncBuiltinESMExports();
    const {runPlayerCli} = await import(${JSON.stringify(new URL('./control.mjs', import.meta.url).href)});
    process.exitCode = await runPlayerCli(['--host', process.execPath, '--scene', process.argv[2], '--out', process.argv[3]]);
  `, scenario, scene, out], {encoding: 'utf8', timeout: 15000, windowsHide: true,
    input: script.map(row => JSON.stringify(row)).join('\n') + '\n'});
  assert.ifError(run.error);
  assert.equal(run.status, expectedExit, run.stderr || run.stdout);
  assert(fs.existsSync(path.join(out, 'report.json')), run.stdout);
  return {out, rows: run.stdout.trim().split('\n').map(line => JSON.parse(line)),
    read: id => fs.readFileSync(path.join(out, 'capture', 'video-' + id + '.json'), 'utf8')};
}

const record = {op: 'record', every: 2}, step = {op: 'advance', frames: 4};

test('foreground input keeps request and delivery IDs separate without logging keys', t => {
  const {rows, out} = recordSession(t, 'keys', [
    {op: 'input', id: 'client', action: 'keyFocused', value: 'down:KeyQ'},
    {op: 'input', id: 'background', action: 'key', value: 'up:KeyQ'},
    {op: 'stop'}
  ], 1);
  assert.equal(rows[1].id, 'client');
  assert.equal(rows[1].ok, false);
  assert.equal(rows[1].queued, false);
  assert.equal(rows[1].keyId, 1);
  assert.equal(rows[2].id, 'background');
  assert.equal(rows[2].ok, true);
  assert.equal(rows[2].queued, true);
  assert.equal(rows[2].keyId, 2);
  const log = fs.readFileSync(path.join(out, 'commands.jsonl'), 'utf8');
  assert.doesNotMatch(log, /KeyQ|client|background/);
  assert.equal(JSON.parse(log.split('\n')[0]).nativeId, rows[1].keyId);
});

test('EOF preserves a truncated recording receipt without an unsolicited success reply', t => {
  const {rows, read} = recordSession(t, 'resize', [record, step]);
  assert.equal(rows.length, 3);
  assert.deepEqual(JSON.parse(read(1)), {ok: true, frame: 5, every: 2, fps: 30, count: 1, captured: 2,
    truncated: true, reason: 'sizeChanged', file: 'capture/video-1.avi'});
});

test('endRecord and stop retain separate receipts for each recording and native limits', t => {
  const {rows, read} = recordSession(t, 'limit', [record, step, {op: 'endRecord', fps: 24}, record, step, {op: 'stop'}]);
  for (const [id, response, fps] of [[1, rows[3], 24], [4, rows[6].video, 30]]) {
    assert.equal(response.summaryFile, 'capture/video-' + id + '.json');
    assert.deepEqual(JSON.parse(read(id)), {ok: true, frame: response.frame, every: 2, fps, count: 2, captured: 2,
      truncated: true, reason: 'Recording frame limit reached', file: response.file});
  }
});

test('empty and failed encodes leave a bounded failure receipt, and an existing receipt is never replaced', t => {
  for (const scenario of ['empty', 'missing', 'collision']) {
    const {rows, read} = recordSession(t, scenario, scenario === 'empty' ? [record] : [record, step], 1);
    assert.equal(rows.at(-1).ok, false);
    if (scenario === 'collision') assert.equal(read(1), 'existing');
    else assert.deepEqual(JSON.parse(read(1)), {ok: false, frame: scenario === 'empty' ? 1 : 5,
      every: 2, fps: 30, count: 0, captured: scenario === 'empty' ? 0 : 2,
      truncated: false, reason: scenario === 'empty' ? 'emptyRecording' : 'encodeFailed'});
  }
});
