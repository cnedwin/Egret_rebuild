#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// One trusted launcher, one player and a private pair of pipes. The game and
// the request stream cannot change the executable, scene or evidence root.
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {encodeRecording} from './control-video.mjs';

const LIMIT = 16384;
const actions = new Set(['tap', 'mouse', 'wheel', 'key', 'keyFocused', 'pad', 'compose', 'commit', 'resize']);
const simple = new Set(['pause', 'resume', 'inspect', 'screenshot', 'release', 'stop']);
const backends = new Set(['auto', 'dx12', 'vulkan', 'gl', 'metal']);
function need(value, reason) { if (!value) throw Error(reason); }
function integer(value, min, max) {
  need(Number.isInteger(value) && value >= min && value <= max, 'Expected an integer in ' + min + '..' + max);
  return value;
}
function string(text, max = 4096) {
  need(typeof text === 'string' && !/[\x00-\x1f\x7f]/u.test(text) && Buffer.byteLength(text) <= max, 'Invalid string');
  return text;
}

function regular(name, dir = false) {
  need(typeof name === 'string' && name.length > 0, 'Missing launch path');
  const real = fs.realpathSync(name);
  const stat = fs.statSync(real);
  need(dir ? stat.isDirectory() : stat.isFile(), 'Invalid launch path');
  return real;
}

function prepare(options) {
  const {mode = 'headless', backend = 'auto', libraryDir, audio = false, fixedStep = false} = options;
  const headless = mode === 'headless';
  need(headless || mode === 'window', 'Expected headless or window');
  need(backends.has(backend), 'Unsupported backend');
  need(headless || (!audio && !fixedStep), 'Use audio capture and fixed time in headless mode');
  const host = regular(options.host ?? process.env.EGRET_DESKTOP_HOST);
  const scene = regular(options.scene, true);
  const manifest = regular(path.join(scene, 'desktop-scene.json'));
  const rate = JSON.parse(fs.readFileSync(manifest, 'utf8').replace(/^\uFEFF/, '')).frameRate;
  const frameRate = Number.isFinite(rate) && rate >= 1 && rate <= 240 ? rate : 60;
  need(typeof options.out === 'string' && options.out.length, 'Choose a fresh evidence folder');
  const out = path.join(regular(path.dirname(path.resolve(options.out)), true), path.basename(path.resolve(options.out)));
  const relative = path.relative(scene, out);
  need(relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative), 'Keep output outside the scene');
  const libraries = libraryDir ? ['--library-dir', regular(libraryDir, true)] : [];
  fs.mkdirSync(out, {mode: 0o700});
  const capture = path.join(out, 'capture');
  fs.mkdirSync(capture, {mode: 0o700});
  const args = ['--scene', scene, '--backend', backend, '--control-dir', capture, '--no-dialog',
    '--report', path.join(out, 'report.json'), '--save-dir', path.join(out, 'saves'), ...libraries];
  if (headless) args.push('--headless');
  if (fixedStep) args.push('--fixed-step');
  if (audio) args.push('--audio-out', path.join(out, 'mix.wav'));
  return {host, mode, backend, args, capture, out, audio, fixedStep, frameRate};
}

// Preserve framing even if one bad request is much larger than the limit.
async function* lines(stream, max) {
  let line = Buffer.alloc(0), overflow = false;
  for await (const data of stream) {
    let start = 0;
    while (start < data.length) {
      const nl = data.indexOf(10, start), end = nl < 0 ? data.length : nl;
      if (line.length + end - start > max) overflow = true;
      if (!overflow) line = Buffer.concat([line, data.subarray(start, end)]);
      if (nl === -1) break;
      yield overflow ? null : line.toString('utf8').replace(/\r$/, '');
      line = Buffer.alloc(0);
      overflow = false;
      start = end + 1;
    }
  }
  if (line.length || overflow) yield overflow ? null : line.toString('utf8');
}

const reason = error => String(error?.message ?? error).slice(0, 512);
const fileHash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function connect(config) {
  const {host, args, out, mode} = config;
  const child = spawn(host, args, {cwd: out, shell: false, windowsHide: mode === 'headless', stdio: ['pipe', 'pipe', 'pipe']});
  let pending, failure, id = 0, bytes = 0, exited = false;
  const trace = path.join(out, 'host.log');
  function abort(error) {
    failure ??= error;
    if (pending) { clearTimeout(pending.timer); pending.reject(failure); pending = null; }
    if (!exited && !child.killed) child.kill();
  }
  const closed = new Promise(resolve => {
    child.once('close', (code, signal) => {
      exited = true;
      // stdout can still have a buffered last line in its async iterator.
      resolve({code, signal});
    });
  });
  child.once('error', abort);
  child.stdin.on('error', abort);
  child.stderr.on('error', abort);
  child.stderr.on('data', data => {
    if (bytes >= 2 ** 20) return;
    try {
      fs.appendFileSync(trace, data.subarray(0, 2 ** 20 - bytes), {mode: 0o600});
      bytes += data.length;
    } catch (error) { abort(error); }
  });
  function wait(sequence, timeout) {
    return new Promise((resolve, reject) => {
      if (failure || exited) return reject(failure ?? Error('Player exited'));
      const timer = setTimeout(() => abort(Error('Player request timed out')), timeout);
      pending = {id: sequence, timer, resolve, reject};
    });
  }
  const ready = wait(0, 90000);
  void (async () => {
    try {
      for await (const line of lines(child.stdout, 8 * 1024 * 1024)) {
        if (!line?.startsWith('EGRET_CONTROL ')) continue;
        const reply = JSON.parse(line.slice('EGRET_CONTROL '.length));
        need(pending && pending.id === reply.id && typeof reply.ok === 'boolean', 'Out-of-order player reply');
        clearTimeout(pending.timer);
        pending.resolve(reply);
        pending = null;
      }
      if (pending) abort(Error('Player closed before its reply. Check host.log and the player version.'));
    } catch (error) { abort(error); }
  })();
  async function send(verb, arg = '') {
    if (failure || exited) throw failure ?? Error('Player exited');
    need(!pending, 'A command is still running');
    const limit = verb === 'advance' ? Math.max(180000, 30000 + Math.ceil(1500 * arg / config.frameRate)) : 30000;
    const sequence = ++id, result = wait(sequence, limit);
    child.stdin.write(sequence + '\t' + verb + '\t' + arg + '\n');
    return result;
  }
  async function finish() {
    if (!exited) child.stdin.end();
    const timer = setTimeout(() => abort(Error('Player did not exit')), 10000);
    try { return await closed; } finally { clearTimeout(timer); }
  }
  return {ready, send, finish, closed, abort};
}

function summary(report, metrics, frame, fixedStep) {
  const mem = key => Number.isFinite(report[key]) ? report[key] : null;
  return {frame, ...metrics, fixedStep, intervalMs: report.intervalMs ?? null,
    residentBytes: mem('processResidentBytes'), peakResidentBytes: mem('processPeakResidentBytes'),
    privateBytes: mem('processPrivateBytes'), v8HeapUsedBytes: mem('v8HeapUsedBytes'),
    gpuAllocatedBytes: mem('gpuAllocatedBytes'), gpuReservedBytes: mem('gpuReservedBytes'),
    videoMemory: report.videoMemory ?? null, draws: report.webgpu?.draws ?? null,
    presents: report.webgpu?.windowPresents?.calls ?? null, audio: report.audio?.capture ?? null,
    mixedFrames: report.audio?.mixedFrames ?? null, audibleFrames: report.audio?.audibleFrames ?? null,
    failure: report.failure ?? null};
}

// Assertions run while paused, so an automatically captured mismatch belongs
// to the sample we just checked. Unknown measurements must never pass a gate.
export function comparePlayerSample(expect, sample, digest) {
  need(expect && typeof expect === 'object' && !Array.isArray(expect) && Object.keys(expect).length, 'Missing expectations');
  const mismatches = [];
  for (const [field, wanted] of Object.entries(expect)) {
    let value, pass;
    if (field === 'screenSha256') {
      need(typeof wanted === 'string' && /^[0-9a-f]{64}$/.test(wanted), 'Expected a lowercase PNG SHA-256');
      value = digest;
      pass = value === wanted;
    } else if (field === 'audible') {
      need(typeof wanted === 'boolean', 'Expected an audible boolean');
      const frames = sample.audio?.audibleFrames;
      value = !sample.audio?.truncated && Number.isSafeInteger(sample.audio?.frames) &&
        Number.isSafeInteger(frames) && frames >= 0 && frames <= sample.audio.frames &&
        sample.audio.frames > 0 ? frames > 0 : null;
      pass = value === wanted;
    } else {
      need(['frame', 'maxPrivateBytes', 'maxGpuAllocatedBytes', 'maxIntervalP95Ms'].includes(field), 'Unknown expectation');
      need(Number.isFinite(wanted) && wanted >= 0, 'Expected a non-negative limit');
      value = field === 'frame' ? sample.frame : field === 'maxPrivateBytes' ? sample.privateBytes :
        field === 'maxGpuAllocatedBytes' ? sample.gpuAllocatedBytes : sample.intervalMs?.count ? sample.intervalMs.p95 : null;
      pass = Number.isFinite(value) && (field === 'frame' ? value === wanted : value <= wanted);
    }
    if (!pass) mismatches.push({field, expected: wanted, actual: value ?? null});
  }
  return mismatches;
}

export async function startPlayerSession(options) {
  const config = prepare(options);
  const {out, capture, mode, backend, audio, fixedStep} = config;
  const channel = connect(config);
  let ready;
  try {
    ready = await channel.ready;
    need(ready.ok, ready.error || 'The player did not start');
  } catch (error) {
    channel.abort(error);
    await channel.finish();
    throw error;
  }
  const started = performance.now();
  let closed = false, tail = Promise.resolve(), queue = 0, recording = null, previous, timer, sampling = false;
  let samples = 0, commands = 0, watchError;
  const append = (name, value) => fs.appendFileSync(path.join(out, name), JSON.stringify(value) + '\n', {mode: 0o600});
  const stopWatch = () => { clearInterval(timer); timer = undefined; };
  void channel.closed.then(() => { stopWatch(); closed = true; });
  async function inspect() {
    const reply = await channel.send('inspect');
    if (!reply.ok) return reply;
    const report = reply.report ?? {}, now = performance.now();
    const seconds = previous ? (now - previous.time) / 1000 : 0;
    const fps = previous && seconds >= 0.010 && reply.frame >= previous.frame ? (reply.frame - previous.frame) / seconds : null;
    previous = {time: now, frame: reply.frame};
    const metrics = {...reply.metrics, fps, wallMs: now - started};
    if (samples < 10000) {
      append('metrics.jsonl', summary(report, metrics, reply.frame, fixedStep));
      samples++;
    }
    if (samples >= 10000) stopWatch();
    return {...reply, metrics, samples, sampleLimitReached: samples >= 10000, ...(watchError ? {watchError} : {})};
  }

  async function finishVideo(fps) {
    need(recording, 'No active recording');
    integer(fps, 1, 240);
    const reply = await channel.send('endRecord');
    if (!reply.ok) return reply;
    const {id, every} = recording;
    recording = null;
    const captured = integer(reply.count, 0, 600);
    let video, error;
    if (!captured) error = 'No frames captured. Advance the player after record.';
    else {
      try { video = encodeRecording(capture, id, captured, fps); }
      catch (problem) { error = reason(problem) || 'Video encoding failed'; }
    }
    // EOF and idle expiry have no reader for the successful stop reply.
    // Persist only bounded recording fields, never raw host or file errors.
    const summaryFile = 'capture/video-' + id + '.json';
    const file = video ? 'capture/' + video.file : undefined;
    const truncated = Boolean(reply.truncated || video?.reason);
    const captureReason = ['Recording frame limit reached', 'Recording byte limit reached'].includes(reply.reason)
      ? reply.reason : reply.truncated ? 'captureFailed' : null;
    const receipt = {ok: !!video, frame: integer(reply.frame, 0, 0xffffffff), every, fps,
      count: video?.count ?? 0, captured, truncated, file,
      reason: video ? video.reason ?? captureReason : captured ? 'encodeFailed' : captureReason ?? 'emptyRecording'};
    fs.writeFileSync(path.join(out, summaryFile), JSON.stringify(receipt) + '\n', {flag: 'wx', mode: 0o600});
    if (!video) return {...reply, ok: false, error, summaryFile};
    return {...reply, ...video, reason: video.reason ?? reply.reason ?? null, file, every, truncated, summaryFile};
  }
  async function perform(input) {
    need(!closed, 'Player session closed');
    need(input && typeof input === 'object' && !Array.isArray(input), 'Expected a request object');
    const op = string(input.op, 32);
    if (op === 'input') {
      need(actions.has(input.action), 'Unknown input action');
      return channel.send(input.action, string(input.value));
    }
    if (op === 'advance') return channel.send(op, integer(input.frames, 1, 3600));
    if (op === 'inspect') return inspect();
    if (op === 'check') {
      const snap = await inspect();
      if (!snap.ok) return snap;
      need(snap.paused, 'Pause before checking a frame');
      const sample = summary(snap.report, snap.metrics, snap.frame, fixedStep);
      let shot;
      if (input.expect?.screenSha256 !== undefined) shot = await perform({op: 'screenshot'});
      const mismatches = comparePlayerSample(input.expect, sample, shot?.sha256);
      if (mismatches.length && !shot) shot = await perform({op: 'screenshot'});
      const result = {ok: !mismatches.length, frame: snap.frame, mismatches,
        ...(mismatches.length ? {error: 'Player check failed'} : {}),
        ...(shot ? {file: shot.file, sha256: shot.sha256, captureError: shot.error} : {})};
      if (commands < 10000) append('checks.jsonl', {...result, expect: input.expect});
      return result;
    }
    if (op === 'watch') {
      const ms = input.intervalMs;
      if (ms !== 0) integer(ms, 250, 60000);
      stopWatch();
      if (ms) {
        need(samples < 10000, 'Sample budget reached');
        watchError = undefined;
        timer = setInterval(() => {
          if (sampling || queue || closed) return;
          sampling = true;
          void request({op: 'inspect'}).then(result => {
            if (!result.ok) { watchError = result.error; stopWatch(); }
          }).finally(() => { sampling = false; });
        }, ms);
      }
      return {ok: true, intervalMs: ms, file: 'metrics.jsonl', samples};
    }
    if (op === 'record') {
      need(!recording, 'Recording already active');
      const every = integer(input.every ?? 1, 1, 600);
      const reply = await channel.send(op, every);
      if (reply.ok) recording = {id: reply.id, every};
      return reply;
    }
    if (op === 'endRecord') return finishVideo(input.fps ?? 30);
    need(simple.has(op), 'Unknown player operation');
    if (op === 'stop') {
      stopWatch();
      let video;
      if (recording) {
        try { video = await finishVideo(30); } catch (error) { video = {ok: false, error: reason(error)}; }
      }
      try {
        const reply = await channel.send('stop');
        const exit = await channel.finish();
        const reportFile = 'report.json';
        need(reply.ok && exit.code === 0 && fs.existsSync(path.join(out, reportFile)), 'Player failed to finish. Check host.log');
        const report = JSON.parse(fs.readFileSync(path.join(out, reportFile), 'utf8'));
        const audioFile = audio && fs.existsSync(path.join(out, 'mix.wav')) ? 'mix.wav' : undefined;
        const error = report.failure || (audio && !audioFile ? 'No WAV produced' : video && !video.ok ? video.error : undefined);
        return {...reply, ok: !error, error, reportFile, audioFile, audio: report.audio ?? null, video, samples};
      } finally {
        closed = true;
        await channel.finish();
      }
    }
    const reply = await channel.send(op);
    if (!reply.ok || op !== 'screenshot') return reply;
    const png = 'shot-' + reply.id + '.png';
    const file = path.join(capture, png);
    need(fs.lstatSync(file).isFile(), 'Missing captured frame');
    return {...reply, file: 'capture/' + png, sha256: fileHash(file)};
  }

  function request(input) {
    if (queue >= 64) return Promise.resolve({ok: false, error: 'Too many outstanding commands'});
    queue++;
    const task = tail.then(async () => {
      try {
        const result = await perform(input);
        const {id: nativeId, ...reply} = result;
        // Never record typed text, key values, arbitrary request fields or paths.
        if (commands++ < 10000) append('commands.jsonl', {op: input.op, nativeId, frame: reply.frame,
          ok: reply.ok, wallMs: performance.now() - started});
        return reply;
      } catch (error) { return {ok: false, error: reason(error)}; }
      finally { queue--; }
    });
    tail = task.then(() => {});
    return task;
  }
  return {
    ready: {...ready, protocol: 'egret.player/1', mode, backend, fixedStep, audio},
    request, closed: channel.closed,
    async close() {
      stopWatch();
      await tail;
      const stopped = !closed ? await request({op: 'stop'}) : undefined;
      const exit = await channel.finish();
      return stopped ? {...exit, stopped} : exit;
    }
  };
}

export const playerUsage = [
  'node runtime-sdk/desktop/control.mjs --host <player> --scene <prepared scene> --out <new folder>',
  '  [--mode headless|window] [--backend auto|dx12|vulkan|metal|gl] [--library-dir <dir>]',
  '  [--fixed-step] [--audio]   (fixed time and WAV capture are headless only)',
  'The first reply is ready and paused. Send one JSON object per line on stdin. EOF closes the player.',
  'Input goes to the next frame. Use release then advance to reset. Use pause for reproducible checks.',
  'Input actions: tap X:Y, mouse move:X:Y or down:X:Y:left or up:X:Y:left or leave, wheel X:Y:DX:DY,',
  'keyFocused down:KeyW or up:KeyW requires a focused window. Match keyId to inspect.report.controlKeys.recent.',
  'key down:KeyW or up:KeyW, pad a=1 or lx=-0.5, compose text, commit text, resize W:H[:scale].',
  '{"op":"input","action":"key","value":"down:KeyW"}',
  '{"op":"advance","frames":2}',
  '{"op":"check","expect":{"frame":3,"maxPrivateBytes":2147483648}}',
  '{"op":"release"}', '{"op":"record","every":1}', '{"op":"advance","frames":30}',
  '{"op":"endRecord","fps":30}', '{"op":"inspect"}', '{"op":"screenshot"}',
  '{"op":"watch","intervalMs":500}', '{"op":"resume"}', '{"op":"pause"}', '{"op":"stop"}',
  'Use --out for a private local folder. The host only accepts requests on its own pipes.'
].join('\n');

export async function runPlayerCli(argv) {
  let session, code = 0, outputClosed = false;
  const disconnected = () => process.stdin.destroy();
  function onOutputError() {
    outputClosed = true;
    code = 1;
    disconnected();
  }
  process.stdout.on('error', onOutputError);
  async function send(value) {
    if (outputClosed || process.stdout.destroyed || process.stdout.writableEnded) return onOutputError();
    // A broken pipe can still appear writable on Windows. Do not report a
    // write failure over the same pipe or leave the player waiting for input.
    await new Promise(resolve => {
      process.stdout.write(JSON.stringify(value) + '\n', error => {
        if (error) onOutputError();
        resolve();
      });
    });
  }
  try {
    const {values} = parseArgs({args: argv, options: {
      host: {type: 'string'}, scene: {type: 'string'}, out: {type: 'string'}, mode: {type: 'string'},
      backend: {type: 'string'}, 'library-dir': {type: 'string'}, 'fixed-step': {type: 'boolean'},
      audio: {type: 'boolean'}, help: {type: 'boolean'}
    }});
    if (values.help) { process.stdout.write(playerUsage + '\n'); return 0; }
    session = await startPlayerSession({...values, libraryDir: values['library-dir'], fixedStep: values['fixed-step']});
    process.once('SIGINT', disconnected);
    process.once('SIGTERM', disconnected);
    void session.closed.then(disconnected);
    await send(session.ready);
    if (outputClosed) return 1;
    for await (const line of lines(process.stdin, LIMIT)) {
      if (line === '') continue;
      let result, id;
      try {
        need(line !== null, 'Request exceeds 16 KiB');
        const request = JSON.parse(line);
        if (request?.id !== undefined) {
          need(Number.isSafeInteger(request.id) || (typeof request.id === 'string' && request.id.length <= 100), 'Invalid id');
          id = request.id;
        }
        result = await session.request(request);
        if (!result.ok) code = 1;
        await send({...result, id});
        if (outputClosed || request?.op === 'stop') break;
      } catch (error) {
        code = 1;
        await send({id, ok: false, error: reason(error)});
        if (outputClosed) break;
      }
    }
  } catch (error) {
    if (!process.stdout.destroyed) await send({ok: false, error: reason(error)});
    code = 1;
  } finally {
    const exit = await session?.close();
    if (exit && (exit.code !== 0 || exit.signal || exit.stopped?.ok === false)) {
      if (!code && !process.stdout.destroyed) await send({ok: false, error: exit.stopped?.error || 'Player ended abnormally'});
      code = 1;
    }
    process.off('SIGINT', disconnected);
    process.off('SIGTERM', disconnected);
    process.stdout.off('error', onOutputError);
  }
  return code;
}
if (import.meta.main)
  process.exitCode = await runPlayerCli(process.argv.slice(2));
