// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate as nextTurn, setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import vm from 'node:vm';
import { exportProject } from '../../runtime-sdk/android/player/export-project.mjs';
import { readNetworkProfile } from '../../runtime-sdk/project/network-profile.mjs';
import { createNativeNetworkMailbox } from '../../runtime-sdk/project/network-mailbox.mjs';
import { connect, server } from '../tests/support.mjs';

const project = fileURLToPath(new URL('.', import.meta.url));
const sdk = fileURLToPath(new URL('../../runtime-sdk/', import.meta.url));
const profile = join(project, 'network-profile.json');
const esbuild = process.env.EGRET_PLAYER_ESBUILD;
const origin = 'wss://game.example.invalid';

async function prepare(platform, output) {
  assert.ok(esbuild, 'Set EGRET_PLAYER_ESBUILD to the esbuild 0.28.2 module directory');
  const policy = await readNetworkProfile(profile);
  assert.deepEqual(policy, { origins: [origin], webSocketRedirects: 'reject' });
  if (platform === 'ios') {
    const pack = (...args) => promisify(execFile)(process.execPath, [
      join(sdk, 'ios/prepare.mjs'), '--project', project, '--esbuild', esbuild, '--out', output, ...args,
    ]);
    await assert.rejects(pack(), /missing network/);
    await assert.rejects(access(output), { code: 'ENOENT' });
    await pack('--network', profile);
    assert.deepEqual(JSON.parse(await readFile(join(output, 'network-profile.json'), 'utf8')),
      { schemaVersion: 2, ...policy });
  } else {
    await assert.rejects(exportProject(project, output, esbuild), /missing network/);
    await assert.rejects(access(output), { code: 'ENOENT' });
    await exportProject(project, output, esbuild, {
      networkEnabled: true, capabilityReport: true, verifyDeliveryInputs: true,
    });
  }
  const report = JSON.parse(await readFile(join(output, 'native-capabilities.json'), 'utf8'));
  assert.equal(report.profile.platform, platform);
  assert.equal(report.mode, 'required');
  assert.equal(report.admitted, true);
  assert.ok(report.required.includes('network'));
  assert.equal(report.profile.networkEnabled, true);
  assert.equal(report.unsupportedImportCount, 0);
}

// Controlled native provider. The packaged game never receives a WebSocket,
// URL parser, DOM, crypto API or Node module. Only this host can use loopback.
function networkHost(run, pull, deliver, stalled) {
  const received = [], commands = [], buffered = [];
  let socket, read, sequence = 0, outstanding, stopped = false, acknowledged = 0;
  function reply(id, value = null) {
    if (!stopped) deliver(id, true, JSON.stringify(value));
  }
  function dispatch() {
    if (read === undefined || !buffered.length) return;
    assert.equal(outstanding, undefined);
    const id = read;
    read = undefined;
    const text = buffered.shift();
    outstanding = ++sequence;
    reply(id, { done: false, text, sequence });
  }
  function wake() {
    queueMicrotask(() => {
      if (stopped) return;
      for (const job of pull()) {
        if (job.cancel) {
          if (read === job.id) read = undefined;
          continue;
        }
        const request = JSON.parse(job.json);
        switch (request.op) {
          case 'capabilities':
            reply(job.id, { webSocket: true, webSocketRedirects: 'reject' });
            break;
          case 'open':
            assert.equal(request.url, origin + '/v1/socket');
            assert.equal(request.allowText, true);
            assert.equal(socket, undefined);
            if (stalled) { stalled.resolve(); break; }
            assert.match(run.url, /^http:\/\/127\.0\.0\.1:\d+$/);
            socket = new WebSocket(run.url.replace('http:', 'ws:') + '/v1/socket');
            socket.onopen = () => reply(job.id);
            socket.onmessage = ({ data }) => {
              const row = JSON.parse(data);
              received.push(row);
              buffered.push(data);
              dispatch();
            };
            break;
          case 'receive':
            assert.equal(read, undefined);
            read = job.id;
            dispatch();
            break;
          case 'ack':
            assert.equal(request.sequence, outstanding);
            outstanding = undefined;
            acknowledged++;
            reply(job.id);
            break;
          case 'sendText': {
            const row = JSON.parse(request.text);
            if (row.type === 'join') assert.ok(row.ticket === run.tickets.p1);
            commands.push({ type: row.type, commandId: row.commandId });
            socket.send(request.text);
            reply(job.id);
            break;
          }
          case 'close':
            socket.close();
            reply(job.id);
            break;
          default: assert.fail('Unexpected native operation');
        }
      }
    });
  }
  return {
    wake, received, commands,
    get acknowledgements() { return acknowledged; },
    stop() {
      stopped = true;
      socket?.close();
    },
    async closed() {
      if (socket && socket.readyState !== WebSocket.CLOSED) await once(socket, 'close');
      if (socket) assert.equal(socket.readyState, WebSocket.CLOSED);
    },
  };
}

async function exercise(t, platform, output, cancelOnOpen = false) {
  const stalled = cancelOnOpen ? Promise.withResolvers() : null;
  const run = stalled ? { roomId: 'test', tickets: { p1: 'ephemeral' } } : await server(t);
  const peer = stalled ? null : await connect(t, run, 'p2');
  const ready = Promise.withResolvers();
  const timers = new Map();
  let scene;
  const android = platform === 'android';
  const mailbox = android ? createNativeNetworkMailbox((id, ok) => scene.hostResult(id, ok)) : undefined;
  const host = networkHost(run, () => android ? mailbox.pull() : scene.networkRequests(),
    (...args) => android ? mailbox.deliver(...args) : scene.networkResult(...args), stalled);
  const bridge = {
    now: () => performance.now(),
    schedule(id, delay) {
      timers.set(id, setTimeout(() => {
        timers.delete(id);
        context.EgretRuntimeTasks.fire(id);
      }, delay));
    },
    cancel(id) { clearTimeout(timers.get(id)); timers.delete(id); },
    ready: (w, h) => ready.resolve([w, h]), fail: ready.reject,
    networkVersion: () => 1, networkWake: host.wake, networkClose: host.stop,
    upload() { assert.fail('Unexpected texture upload'); },
  };
  if (android) Object.assign(bridge, {
    hostStart(...args) { const ok = mailbox.bridge.hostStart(...args); host.wake(); return ok; },
    hostTake: mailbox.bridge.hostTake, hostCancel: mailbox.bridge.hostCancel,
  });
  const context = vm.createContext({
    EgretNativePlayer: bridge, ...(android ? {} : { EgretApple: bridge }),
    takeGameInvitation: () => ({ roomId: run.roomId, ticket: run.tickets.p1 }),
  });
  const bootstrap = android ? join(sdk, 'android/player/v8/project-bootstrap.js') : join(output, 'bootstrap.js');
  const script = await readFile(join(output, android ? 'game.js' : 'scene.js'), 'utf8');
  assert.ok(!script.includes(run.tickets.p1));
  assert.doesNotMatch(script, /sourceMappingURL=|lastChoices|botReadyMs/);
  try {
    vm.runInContext(await readFile(bootstrap, 'utf8'), context, { timeout: 2000 });
    vm.runInContext(script, context, { timeout: 2000 });
    scene = android ? context.EgretPlayerProject : context.EgretIosScene;
    const opening = android ? scene.start() : ready.promise;
    if (stalled) {
      const cancelled = opening.then(() => false, () => true);
      await stalled.promise;
      // No native timer may be needed to drain a close during the handshake.
      const closing = scene.close().then(() => 'closed', error => {
        if (!android) return error.name;
        // The Android project aggregates failures from all retiring services.
        assert.equal(error.name, 'AggregateError');
        assert.equal(error.errors.length, 1);
        return error.errors[0].name;
      });
      assert.equal(await Promise.race([closing, nextTurn('still waiting')]), 'AbortError');
      assert.equal(await cancelled, true);
      assert.equal(timers.size, 0);
      assert.deepEqual(host.commands, []);
      return;
    }
    if (android) await opening;
    else {
      assert.deepEqual(await opening, [320, 120]);
      assert.ok(scene.publish());
    }
    const packet = () => Buffer.from(scene.frame(0));
    const first = packet();
    assert.equal(first.toString('ascii', 0, 4), 'EGR2');
    assert.equal(first.readUInt32LE(8), 320);
    assert.equal(first.readUInt32LE(12), 120);
    const connectionId = host.received[0].connectionId;
    assert.match(connectionId, /^[0-9a-f]{32}$/);
    async function tap(x, count) {
      for (const type of ['down', 'up']) {
        const handled = android ? scene.input({ type, id: 0, x, y: 60 }) : scene.touch(type, 1, x, 60, 320, 120);
        assert.equal(handled, true);
      }
      for (let i = 0; i < 200; i++) {
        if (host.acknowledgements === host.received.length &&
            host.received.filter(row => row.type === 'receipt' && row.accepted).length === count) return;
        await wait(10);
      }
      assert.fail('Native command did not receive a receipt');
    }
    await tap(20, 1);
    await peer.until(row => row.view.phase === 'playing');
    await tap(20, 2);
    const { view } = await peer.until(row => row.view.holder === 'p1');
    const [a, b] = view.question.match(/\d+/g).map(Number);
    const choice = view.choices.indexOf(a + b);
    assert.notEqual(choice, -1);
    await tap(choice * 80 + 40, 3);
    await peer.until(row => row.view.scores.p1 === 1);
    assert.equal(host.acknowledgements, host.received.length);
    assert.deepEqual(host.commands.map(row => row.type), ['join', 'start', 'buzz', 'answer']);
    assert.deepEqual(host.commands.slice(1).map(row => row.commandId), [1, 2, 3].map(n => connectionId + '-' + n));
    assert.notDeepEqual(packet().subarray(24), first.subarray(24));
  } finally {
    try {
      if (!stalled) {
        await scene?.close();
        assert.equal(timers.size, 0);
      }
    }
    finally {
      mailbox?.close();
      host.stop();
      for (const timer of timers.values()) clearTimeout(timer);
      await host.closed();
    }
  }
}

for (const platform of ['ios', 'android']) {
  test(platform + ' packaged Egret client sends real game commands through the native mailbox',
    { timeout: 30_000 }, async t => {
      const root = await mkdtemp(join(tmpdir(), 'egs-native-'));
      t.after(() => rm(root, { recursive: true, force: true }));
      const output = join(root, platform);
      await prepare(platform, output);
      await exercise(t, platform, output);
      await t.test('closing during the handshake cancels admission before sending a ticket',
        child => exercise(child, platform, output, true));
    });
}
