// SPDX-License-Identifier: Apache-2.0
// Exercise the real local HTTP boundary without starting a GPU process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { createPlayerSessions } from '../server/player-session.mjs';
import { isolateWingHome } from './wing-home.mjs';

const root = isolateWingHome();
const id = 'sample';
const key = 'first-owner';

async function fixture(t, { idleMs, enabled = true } = {}) {
  const homeDir = fs.mkdtempSync(path.join(root, 'player-'));
  const host = path.join(homeDir, 'host');
  const scene = path.join(homeDir, 'scene');
  fs.mkdirSync(scene);
  for (const file of [host, path.join(scene, 'scene.js'), path.join(scene, 'desktop-scene.json')])
    fs.writeFileSync(file, '{}');
  const state = { owner: key, opened: [], messages: [], closed: 0, file: 'capture/shot-1.png' };
  const sessions = createPlayerSessions({
    homeDir,
    idleMs,
    env: enabled ? { EGRET_DESKTOP_HOST: host, EGRET_WING_PLAYER_SCENE: scene, EGRET_WING_PLAYER_PROJECT: id } : {},
    ownerOf: project => project === id && state.owner,
    async launch(settings) {
      state.opened.push(settings);
      if (state.launchGate) {
        state.launchGate.entered.resolve();
        await state.launchGate.release.promise;
      }
      state.nativeExit = Promise.withResolvers();
      if (state.fail) throw Error('private information');
      fs.mkdirSync(settings.out);
      fs.mkdirSync(path.join(settings.out, 'capture'));
      fs.writeFileSync(path.join(settings.out, 'capture/shot-1.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
      return {
        ready: { frame: 1 },
        closed: state.nativeExit.promise,
        async request(message) {
          state.messages.push(message);
          const { op } = message;
          if (state.exitDuringRequest) {
            state.nativeExit.resolve();
            return { ok: false };
          }
          if (op === 'advance' && state.advanceGate) {
            state.advanceGate.entered.resolve();
            await state.advanceGate.resume.promise;
          }
          if (op === 'inspect' && state.pendingInspect) {
            state.pendingInspect.entered.resolve();
            await state.pendingInspect.resume.promise;
          }
          if (op === 'screenshot') return { ok: true, file: state.file };
          if (op === 'endRecord') return { ok: true, file: 'capture/video-2.avi', count: 30, truncated: true };
          if (op === 'stop') {
            // A successful stop waits for the native exit before returning the receipt.
            state.nativeExit.resolve();
            return { ok: true, audioFile: 'mix.wav', reportFile: 'report.json' };
          }
          if (op === 'inspect') state.pendingInspect?.finished.resolve();
          if (op === 'inspect')
            return {
              ok: true,
              frame: 11,
              report: {
                processPrivateBytes: 1234,
                audio: { capture: { audibleFrames: 50 } },
                private: 'do not return'
              },
              metrics: { cpuPercent: 1.5, gpuEnginePercent: null, fps: 10 }
            };
          return { ok: true, frame: 11 };
        },
        async close() {
          state.closed++;
          if (state.pendingInspect) {
            // The real close serializes its stop behind the pending request.
            state.pendingInspect.resume.resolve();
            await state.pendingInspect.finished.promise;
            state.nativeExit.resolve();
            return state.exit;
          }
        }
      };
    }
  });
  const server = http.createServer((req, res) => sessions.handle(req, res, req.url.slice(1)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    await sessions.close();
    await new Promise(resolve => server.close(resolve));
  });
  async function ask(body, status = 200, headers = {}, target = id) {
    const res = await fetch(origin + '/' + target, {
      method: 'POST',
      headers: {
        origin,
        'X-Wing-Project-Key': key,
        'X-Wing-Player': 'control',
        'Content-Type': 'application/json',
        ...headers
      },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    return data;
  }
  return { host, scene, homeDir, state, sessions, ask };
}

test('the player belongs to one configured project and lease, and never takes paths from a page', async t => {
  const { ask, state, host, scene, homeDir } = await fixture(t);
  await ask({ op: 'start' }, 403, { origin: 'http://127.0.0.1:1' });
  await ask({ op: 'start' }, 403, { 'X-Wing-Player': '' });
  await ask({ op: 'start' }, 403, { 'X-Wing-Project-Key': 'other' });
  await ask({ op: 'start' }, 403, {}, 'other');
  await ask({ op: 'start', host: 'other' }, 400);
  await ask({ op: 'start', scene: 'other' }, 400);
  await ask({ op: 'start', path: 'x'.repeat(1024) }, 400);
  assert.equal(state.opened.length, 0);
  const { lease, out, paused } = await ask({ op: 'start' });
  assert.equal(paused, true);
  assert.equal(path.dirname(out), fs.realpathSync.native(path.join(homeDir, 'player-reports')));
  assert.deepEqual(state.opened, [
    {
      out,
      mode: 'headless',
      fixedStep: true,
      audio: true,
      backend: 'auto',
      host: fs.realpathSync.native(host),
      scene: fs.realpathSync.native(scene),
      libraryDir: undefined
    }
  ]);
  const status = await ask({ op: 'status' });
  assert.deepEqual(status, { enabled: true, ready: true, busy: true });
  await ask({ op: 'start' }, 409);
  await ask({ op: 'stop', lease: 'other' }, 410);
  await ask({ op: 'inspect' }, 410);
  await ask({ op: 'stop', lease }, 403, {}, 'other');
  await ask({ op: 'screenshot', lease, file: '../else.png' }, 400);
  await ask({ op: 'advance', lease, frames: 100000 }, 400);
  await ask({ op: 'key', lease, key: 'Space\n', down: true }, 400);
  await ask({ op: 'tap', lease, x: 2, y: -1 }, 400);
  await ask({ op: 'eval', lease }, 400);
  assert.equal(state.messages.length, 0);
  state.owner = 'replacement';
  await ask({ op: 'inspect', lease }, 409);
  assert.equal(state.closed, 1);
});

test('the panel relays timed input, steps, separate audio and video, and a bounded snapshot', async t => {
  const { ask, state } = await fixture(t);
  const { lease } = await ask({ op: 'start' });
  const act = (op, options = {}, status = 200) => ask({ lease, op, ...options }, status);
  await act('key', { key: 'Space', down: true });
  await act('tap', { x: 20, y: 3 });
  await act('release');
  assert.equal((await act('resume')).paused, false);
  await act('record', {}, 400);
  assert.equal((await act('pause')).paused, true);
  assert.equal((await act('record')).recording, true);
  await act('resume', {}, 400);
  await act('endRecord', {}, 422);
  await act('advance', { frames: 30 });
  const clip = await act('endRecord');
  assert.equal(clip.video, 'capture/video-2.avi');
  assert.equal(clip.count, 30);
  assert.equal(clip.truncated, true);
  assert.deepEqual(state.messages, [
    { op: 'input', action: 'key', value: 'down:Space' },
    { op: 'input', action: 'tap', value: '20:3' },
    { op: 'release' },
    { op: 'resume' },
    { op: 'pause' },
    { op: 'record', every: 1 },
    { op: 'advance', frames: 30 },
    { op: 'endRecord', fps: 30 }
  ]);
  const sampled = await act('inspect');
  assert.equal(sampled.audibleFrames, 50);
  assert.equal(sampled.cpu, 1.5);
  assert.equal(sampled.gpu, null);
  assert.equal(sampled.privateBytes, 1234);
  assert(!JSON.stringify(sampled).includes('do not return'));
  assert.match((await act('screenshot')).image, /^data:image\/png;base64,/);
  const receipt = await act('stop');
  assert(receipt.audio && receipt.report);
  assert.equal(state.closed, 1);
  await act('inspect', {}, 410);
  const next = await ask({ op: 'start' });
  assert.notEqual(lease, next.lease);
  await act('stop', {}, 410);
  state.file = '../other.png';
  await ask({ op: 'screenshot', lease: next.lease }, 410);
  assert.equal(state.closed, 2);
});

test('the panel is opt-in, refuses replaced builds, and drops the lease after a failed launch', async t => {
  const off = await fixture(t, { enabled: false });
  assert.deepEqual(await off.ask({ op: 'status' }), { enabled: false });
  await off.ask({ op: 'start' }, 403);
  const { ask, state, host } = await fixture(t);
  state.fail = true;
  const failed = await ask({ op: 'start' }, 503);
  assert(!failed.error.includes('private information'));
  state.fail = false;
  fs.writeFileSync(host, 'changed');
  await ask({ op: 'start' }, 409);
  assert.equal(state.opened.length, 1);
});

test('idle expiry and Wing shutdown each close their own session once', async t => {
  const { ask, state, sessions } = await fixture(t, { idleMs: 60 });
  const { lease } = await ask({ op: 'start' });
  for (let i = 0; i < 100 && !state.closed; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(state.closed, 1);
  await ask({ op: 'inspect', lease }, 410);
  await ask({ op: 'start' });
  await sessions.close();
  await sessions.close();
  assert.equal(state.closed, 2);
  await ask({ op: 'start' }, 403);
});

test('a slow advance starts its idle window only after it finishes', async t => {
  const { ask, state } = await fixture(t, { idleMs: 120 });
  const { lease } = await ask({ op: 'start' });
  state.advanceGate = { entered: Promise.withResolvers(), resume: Promise.withResolvers() };
  const advancing = ask({ op: 'advance', frames: 30, lease });
  try {
    await Promise.race([state.advanceGate.entered.promise, advancing]);
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(state.closed, 0);
  } finally {
    state.advanceGate.resume.resolve();
    await advancing;
  }
  assert.equal(state.closed, 0);
  for (let i = 0; i < 100 && !state.closed; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(state.closed, 1);
  await ask({ op: 'inspect', lease }, 410);
});

test('only a real project replacement retires the original session when the new panel opens', async t => {
  const { ask, state } = await fixture(t);
  const { lease } = await ask({ op: 'start' });
  const other = { 'X-Wing-Project-Key': 'replacement' };
  assert.deepEqual(await ask({ op: 'status' }, 200, other), { enabled: false });
  await ask({ op: 'stop', lease }, 403, other);
  assert.equal(state.closed, 0);
  state.owner = 'replacement';
  assert.deepEqual(await ask({ op: 'status' }, 200, other), { enabled: false });
  assert.equal(state.closed, 1);
  await ask({ op: 'start' }, 403, other);
  assert.equal(state.opened.length, 1);
});

test('a player exiting during a request releases the session for a fresh launch', async t => {
  const { ask, state } = await fixture(t);
  const { lease } = await ask({ op: 'start' });
  state.exitDuringRequest = true;
  await ask({ op: 'inspect', lease }, 410);
  assert.equal(state.closed, 1);
  state.exitDuringRequest = false;
  const next = await ask({ op: 'start' });
  assert.notEqual(next.lease, lease);
  await ask({ op: 'stop', lease: next.lease });
  assert.equal(state.closed, 2);
});

async function stopDuringInspect(t, exit, status) {
  const { ask, state } = await fixture(t);
  const { lease } = await ask({ op: 'start' });
  await ask({ op: 'record', lease });
  await ask({ op: 'advance', lease, frames: 10 });
  state.exit = exit;
  state.pendingInspect = {
    entered: Promise.withResolvers(),
    resume: Promise.withResolvers(),
    finished: Promise.withResolvers()
  };
  const reading = ask({ op: 'inspect', lease }, 410);
  await Promise.race([state.pendingInspect.entered.promise, reading]);
  const [, result] = await Promise.all([reading, ask({ op: 'stop', lease }, status)]);
  assert.equal(state.closed, 1);
  await ask({ op: 'inspect', lease }, 410);
  return result;
}

test('a stop during a pending sample must report a failed player exit or save', async t => {
  for (const exit of [
    { code: 1, stopped: { ok: false, error: 'private information' } },
    { code: 0, stopped: { ok: false } },
    { code: 1, stopped: { ok: true, audioFile: 'mix.wav', reportFile: 'report.json' } },
    { code: 0, stopped: { ok: true, audioFile: 'mix.wav' } },
    { code: 0, stopped: { ok: true, reportFile: 'report.json' } },
    { code: 0, stopped: { ok: true, audioFile: 'mix.wav', reportFile: 'report.json', video: { ok: false } } },
    {
      code: 0,
      stopped: {
        ok: true,
        audioFile: 'mix.wav',
        reportFile: 'report.json',
        video: { ok: true, file: '../video-1.avi' }
      }
    },
    { code: 0 }
  ]) {
    const result = await stopDuringInspect(t, exit, 410);
    assert(!result.stopped);
    assert(!result.error.includes('private information'));
  }
});

test('a stop during a pending sample returns only the verified recording receipt', async t => {
  const answer = await stopDuringInspect(
    t,
    {
      code: 0,
      stopped: {
        ok: true,
        frame: 11,
        reportFile: 'report.json',
        audioFile: 'mix.wav',
        audio: { private: 'do not return' },
        video: { ok: true, file: 'capture/video-1.avi', count: 10, truncated: false }
      }
    },
    200
  );
  assert.equal(answer.stopped, true);
  assert.equal(answer.frame, 11);
  assert.equal(answer.recording, false);
  assert.equal(answer.audio, true);
  assert.equal(answer.report, true);
  assert.equal(answer.video, 'capture/video-1.avi');
  assert.equal(answer.count, 10);
  assert.equal(answer.truncated, false);
  assert(!JSON.stringify(answer).includes('do not return'));
});

test('closing Wing during a launch waits for the child and closes it exactly once', async t => {
  const { ask, state, sessions } = await fixture(t);
  state.launchGate = { entered: Promise.withResolvers(), release: Promise.withResolvers() };
  const pending = ask({ op: 'start' }, 503);
  await Promise.race([state.launchGate.entered.promise, pending]);
  const closing = sessions.close();
  state.launchGate.release.resolve();
  await Promise.all([pending, closing]);
  assert.equal(state.closed, 1);
  await ask({ op: 'start' }, 403);
});

test('the Wing player command does not launch the workbench or switch update slots', () => {
  const file = path.resolve(import.meta.dirname, '../bin/egret-wing.mjs');
  const result = spawnSync(process.execPath, [file, 'player', '--help'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
    env: { ...process.env, EGRET_WING_HOME: root }
  });
  assert.ifError(result.error);
  assert.doesNotMatch(result.stdout + result.stderr, /已就绪|首次启动正在构建|没有“player”/);
  if (fs.existsSync(path.resolve(import.meta.dirname, '../../runtime-sdk/desktop/control.mjs'))) {
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /--scene/);
  } else {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /完整引擎源码/);
  }
});
