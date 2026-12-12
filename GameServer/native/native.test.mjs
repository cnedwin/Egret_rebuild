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
import { connect, request as command, startService } from '../tests/support.mjs';

const project = fileURLToPath(new URL('.', import.meta.url));
const sdk = fileURLToPath(new URL('../../runtime-sdk/', import.meta.url));
const profile = join(project, 'network-profile.json');
const esbuild = process.env.EGRET_PLAYER_ESBUILD;
const origin = 'wss://game.example.invalid';
const api = 'https://game.example.invalid';

async function prepare(platform, output) {
  assert.ok(esbuild, 'Set EGRET_PLAYER_ESBUILD to the esbuild 0.28.2 module directory');
  const policy = await readNetworkProfile(profile);
  assert.deepEqual(policy, { origins: [api, origin], webSocketRedirects: 'reject' });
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
function networkHost(run, pull, deliver, stalled, ackNext) {
  const received = [], commands = [], buffered = [], issued = [];
  let expired = false;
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
    reply(id, { done: false, text, sequence, ...(ackNext && { ackNext }) });
  }
  async function login(id, request) {
    if (run.lobby && request.url.startsWith(api + '/lobby/')) {
      assert.equal(request.method, 'POST');
      assert.equal(request.contentType, 'application/json');
      const body = JSON.parse(Buffer.from(request.body, 'base64'));
      const token = request.headers.authorization.slice(7);
      const action = request.url.slice((api + '/lobby/').length);
      const data = await run.lobby.post(token, action, body);
      run.actions.push(action);
      if (action === 'grant') run.grant = data.grant;
      return reply(id, { status: 200, body: Buffer.from(JSON.stringify(data)).toString('base64') });
    }
    assert.equal(request.url, api + '/v1/session');
    assert.equal(request.method, 'POST');
    assert.ok(request.headers.authorization === 'Bearer ' + run.grant);
    if (expired) return reply(id, { status: 401, body: '' });
    const response = await fetch(run.url + '/v1/session', { method: 'POST', headers: request.headers });
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    const ticket = JSON.parse(bytes).ticket;
    assert.ok(!issued.includes(ticket));
    issued.push(ticket);
    reply(id, { status: response.status, body: bytes.toString('base64') });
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
            reply(job.id, { webSocket: true, webSocketRedirects: 'reject', httpMethods: ['POST'], httpHeaders: true });
            break;
          case 'http':
            void login(job.id, request);
            break;
          case 'open':
            assert.equal(request.url, origin + '/v1/socket');
            assert.equal(request.allowText, true);
            assert.ok(!socket || socket.readyState >= WebSocket.CLOSING);
            if (stalled) { stalled.resolve(); break; }
            assert.match(run.url, /^http:\/\/127\.0\.0\.1:\d+$/);
            socket = new WebSocket(run.url.replace('http:', 'ws:') + '/v1/socket');
            socket.onopen = () => reply(job.id);
            const active = socket;
            socket.onmessage = ({ data }) => {
              if (active !== socket || active.readyState !== WebSocket.OPEN) return;
              const row = JSON.parse(data);
              received.push(row);
              buffered.push(data);
              dispatch();
            };
            break;
          case 'receive':
            assert.equal(read, undefined);
            assert.equal(request.ackSequence, outstanding);
            if (outstanding !== undefined) {
              assert.ok(ackNext);
              outstanding = undefined;
              acknowledged++;
            }
            read = job.id;
            dispatch();
            break;
          case 'ack':
            assert.equal(ackNext, false);
            assert.equal(request.sequence, outstanding);
            outstanding = undefined;
            acknowledged++;
            reply(job.id);
            break;
          case 'sendText': {
            const row = JSON.parse(request.text);
            if (row.type === 'join') assert.ok(row.ticket === issued.at(-1));
            commands.push({ type: row.type, commandId: row.commandId });
            socket.send(request.text);
            reply(job.id);
            break;
          }
          case 'close':
            read = outstanding = undefined;
            buffered.length = 0;
            socket?.close();
            reply(job.id);
            break;
          default: assert.fail('Unexpected native operation');
        }
      }
    });
  }
  return {
    wake, received, commands,
    expire() {
      expired = true;
      assert.notEqual(read, undefined);
      reply(read, { done: true, code: 1000 });
      read = undefined;
    },
    get loginCount() { return issued.length; },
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

async function exercise(t, platform, output, { cancelOnOpen = false, account, teams = false } = {}) {
  const stalled = cancelOnOpen ? Promise.withResolvers() : null;
  const seat = teams ? 'p10' : 'p1';
  const other = teams ? 'p1' : 'p2';
  const { url, admin } = account?.egs ?? await startService(t, 'buzzer', undefined, {},
    teams ? ['--players', '10', '--teams', '2'] : []);
  let roomId = 'mobile', lobby, linkedCredential;
  if (account) {
    lobby = await account.start();
    const { session } = await lobby.post(account.a, 'login', {});
    const { linkCode } = await lobby.post(session, 'linkDevice', {});
    ({ credential: linkedCredential } = await lobby.post(linkCode, 'claimDevice', {}));
    ({ roomId } = await lobby.post(session, 'create', { requestId: 'native' }));
    await lobby.post(session, 'writeSave', { slot: 0, version: '0', data: { theme: '星光🌌' } });
  }
  const post = async (path, body) => {
    const result = await fetch(url + path, { method: 'POST', headers: { authorization: 'Bearer ' + admin }, body: JSON.stringify(body) });
    assert.equal(result.status, 200);
    return result.json();
  };
  const run = { url, lobby, actions: [], ...await post('/v1/rooms', { roomId }), ...await post('/v1/grants', { roomId, seat }) };
  const peer = stalled ? null : await connect(t, run, other);
  if (teams) await Promise.all(Array.from({ length: 8 }, (_, i) => connect(t, run, 'p' + (i + 2))));
  const ready = Promise.withResolvers();
  const timers = new Map();
  let scene;
  const android = platform === 'android';
  const mailbox = android ? createNativeNetworkMailbox((id, ok) => scene.hostResult(id, ok)) : undefined;
  const host = networkHost(run, () => android ? mailbox.pull() : scene.networkRequests(),
    (...args) => android ? mailbox.deliver(...args) : scene.networkResult(...args), stalled, !android);
  let loginRequired = 0;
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
    takeGameLogin: () => ({ roomId, ...(account ? { credential: linkedCredential } : { grant: run.grant, ...(teams ? { seat } : {}) }), onLoginRequired: () => loginRequired++ }),
  });
  const bootstrap = android ? join(sdk, 'android/player/v8/project-bootstrap.js') : join(output, 'bootstrap.js');
  const script = await readFile(join(output, android ? 'game.js' : 'scene.js'), 'utf8');
  assert.ok(!script.includes(run.grant) && !script.includes(admin));
  if (account) assert.ok(!script.includes(linkedCredential));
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
    if (account) assert.deepEqual(run.actions, ['login', 'readSave', 'grant', 'logout']);
    const packet = () => Buffer.from(scene.frame(0));
    const first = packet();
    assert.equal(first.toString('ascii', 0, 4), 'EGR2');
    assert.equal(first.readUInt32LE(8), 320);
    assert.equal(first.readUInt32LE(12), 120);
    assert.equal(first.readUInt32LE(16), account ? 0x192140ff : 0x111f31ff);
    assert.equal(host.received[0].seat, seat);
    if (teams) {
      const initial = host.received[0].view;
      assert.equal(Object.keys(initial.scores).length, 10);
      assert.equal(initial.teams.p10, 'teamB');
      assert.deepEqual(initial.teamScores, { teamA: 0, teamB: 0 });
    }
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
    if (teams) {
      assert.ok((await peer.send(command(peer, 'start'))).accepted);
      for (let i = 0; i < 200 && host.received.at(-1).view?.phase !== 'playing'; i++) await wait(10);
      assert.equal(host.received.at(-1).view.phase, 'playing');
    } else await tap(20, 1);
    await peer.until(row => row.view.phase === 'playing');
    await tap(20, teams ? 1 : 2);
    const { view } = await peer.until(row => row.view.holder === seat);
    assert.notDeepEqual(packet().subarray(24), first.subarray(24));
    const [a, b] = view.question.match(/\d+/g).map(Number);
    const choice = view.choices.indexOf(a + b);
    assert.notEqual(choice, -1);
    await tap(choice * 80 + 40, teams ? 2 : 3);
    await peer.until(row => row.view.scores[seat] === 1);
    if (teams) assert.deepEqual(peer.current.view.teamScores, { teamA: 0, teamB: 1 });
    assert.equal(host.acknowledgements, host.received.length);
    const actions = teams ? ['buzz', 'answer'] : ['start', 'buzz', 'answer'];
    assert.deepEqual(host.commands.map(row => row.type), ['join', ...actions]);
    assert.deepEqual(host.commands.slice(1).map(row => row.commandId), actions.map((_, i) => connectionId + '-' + (i + 1)));
    assert.notDeepEqual(packet().subarray(24), first.subarray(24));
    assert.equal(host.loginCount, 1);
    scene.pause();
    await host.closed();
    const oldCount = host.received.length;
    assert.ok((await peer.send(command(peer, 'buzz'))).accepted);
    const held = await peer.until(row => row.view.holder === other);
    const sum = held.view.question.match(/\d+/g).map(Number).reduce((a, b) => a + b);
    assert.ok((await peer.send(command(peer, 'answer', { choice: held.view.choices.indexOf(sum) }))).accepted);
    await peer.until(row => row.view.scores[other] === 1);
    assert.equal(host.received.length, oldCount);
    scene.resume();
    for (let i = 0; i < 250 && host.received.length === oldCount; i++) await wait(10);
    assert.equal(host.loginCount, 2);
    const restored = host.received[oldCount];
    assert.notEqual(restored.connectionId, connectionId);
    assert.equal(restored.matchId, host.received[0].matchId);
    assert.equal(restored.seat, seat);
    assert.equal(restored.view.scores[other], 1);
    assert.equal(restored.view.scores[seat], 1);
    if (teams) assert.deepEqual(restored.view.teamScores, { teamA: 1, teamB: 1 });
    assert.equal(host.commands.filter(row => row.type === 'answer').length, 1);
    // Expiry during an automatic reconnect also hands control back to business login.
    for (let i = 0; i < 150 && host.acknowledgements < host.received.length; i++) await wait(10);
    host.expire();
    for (let i = 0; i < 200 && !loginRequired; i++) await wait(10);
    assert.equal(loginRequired, 1);
    scene.pause();
    scene.resume();
    await nextTurn();
    assert.equal(host.loginCount, 2);
    assert.equal(loginRequired, 1);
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
        child => exercise(child, platform, output, { cancelOnOpen: true }));
      await t.test('p10 scores for team B and recovers both team totals after suspension',
        child => exercise(child, platform, output, { teams: true }));
      if (process.env.EGS_TEST_LOBBY === '1' && process.env.EGS_TEST_DATABASE_URL) {
        await t.test('the second device restores a theme and obtains p1 with the same session', async child => {
          const { fixture } = await import('../tests/cloud-fixture.mjs');
          await exercise(child, platform, output, { account: await fixture(child) });
        });
      }
    });
}
