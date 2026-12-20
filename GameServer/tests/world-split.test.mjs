// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { realmServer } from './world-fixture.mjs';
import { maintainWorld } from '../extensions/worldClient.mjs';

async function until(check) {
  for (let n = 0; n < 240; n++) {
    if (await check()) return;
    await wait(20);
  }
  assert.fail('Timed out waiting for a service transition');
}

test('independent chat lifetime, nearby presence loss and cross-service ticket rejection', { timeout: 20000 }, async t => {
  const key = randomBytes(32).toString('hex');
  const world = await realmServer(t, 'pass', false, ['--positions'], 'world', key);
  const startChat = () => realmServer(t, 'pass', false, [
    '--chat', 'world,nearby', '--nearby-meters', '150', '--world-port', String(world.backend.port),
  ], 'chat', key);
  const chat = await startChat();
  const ticket = await chat.invite(1);
  await assert.rejects(world.connect(ticket), /INVALID_TICKET/);
  const a = await world.connect(await world.invite(1));
  const b = await world.connect(await world.invite(2));
  const events = [], received = [];
  const sender = await chat.connect(ticket, e => events.push(e));
  await chat.connect(await chat.invite(2), e => received.push(e));
  assert.equal((await chat.post('tickets', { realm: 'pass', player: 3, entry: [1,2] })).status, 400);
  await until(async () => (await chat.status()).positions === 2);
  sender.send({ op: 'attack', side: 'thrust', target: 2 });
  sender.send({ op: 'say', channel: 'nearby', text: '山门' });
  await until(() => received.some(e => e.text === '山门'));
  assert.ok(events.some(e => e.code === 'CHAT_ONLY'));
  assert.deepEqual(a.chat.channels, []);
  // Abruptly stop the chat process during a committed swing.
  a.send({ op: 'attack', target: 2, side: 'right' });
  await until(() => a.actors.get(1).swing);
  await chat.shutdown();
  await until(() => sender.signal.aborted && b.actors.get(2).hp === 75);
  assert.equal(a.signal.aborted, false);
  const second = await startChat();
  const errors = [];
  const fresh = await second.connect(await second.invite(1), e => errors.push(e));
  await second.connect(await second.invite(2), e => received.push(e));
  await until(async () => (await second.status()).positions === 2);
  await world.shutdown();
  await until(async () => (await second.status()).positions === null);
  fresh.send({ op: 'say', channel: 'nearby', text: 'stale' });
  fresh.send({ op: 'say', channel: 'world', text: 'still online' });
  await until(() => received.some(e => e.text === 'still online'));
  assert.equal(received.some(e => e.text === 'stale'), false);
  assert.ok(errors.some(e => e.code === 'POSITION_UNAVAILABLE'));
});

test('a lost connection defends only during grace, reauthenticates and clears held input', { timeout: 15000 }, async t => {
  const world = await realmServer(t, 'north', false, ['--auto-guard', '--grace-seconds', '8']);
  const observer = await world.connect(await world.invite(2));
  const Original = globalThis.WebSocket;
  let socket;
  globalThis.WebSocket = class extends Original {
    constructor(...args) { super(...args); socket = this; }
  };
  t.after(() => { globalThis.WebSocket = Original; });
  const states = [], joined = [];
  let attempts = 0;
  const link = maintainWorld({
    endpoint: world.endpoint, realm: 'north', authTimeoutMs: 300,
    authorize() {
      attempts++;
      if (attempts === 2) return new Promise(() => {});
      return world.invite(1);
    },
    onReady: (session, returning) => joined.push({ session, returning }),
    onState: (state, code) => states.push([state, code]),
  });
  t.after(() => link.close());
  await until(() => link.current && observer.actors.has(1));
  const first = link.current;
  first.send({ op: 'move', x: 1, y: 0 });
  await until(() => observer.actors.get(1).pos.x > observer.actors.get(2).pos.x);
  socket.close();
  await until(() => observer.actors.get(1).guard === 'thrust');
  const resting = observer.actors.get(1).pos;
  await until(() => joined.length === 2);
  assert.equal(first.signal.aborted, true);
  assert.equal(joined[1].returning, true);
  assert.equal(link.current.actors.get(1).guard, null);
  assert.equal(link.current.graceSeconds, 8);
  assert.equal(link.current.resumed, true);
  assert.deepEqual(link.current.actors.get(1).pos, resting);
  assert.equal(attempts, 3);
  assert.ok(states.some(([state, code]) => state === 'retrying' && code === 'AUTH_TIMEOUT'));
  link.close();
  await wait(450);
  assert.equal(attempts, 3);
  assert.equal(link.current, undefined);
});

test('permanent refusals stop and transient failures have a finite budget', async () => {
  for (const [reason, expected] of [['FORBIDDEN',1], ['TEMPORARY',2]]) {
    let attempts = 0;
    let result;
    const link = maintainWorld({
      attempts: 2, authorize() { attempts++; throw new Error(reason); },
      onReady() { assert.fail('Unexpected join'); },
      onState(state, code) { if (state === 'closed') result = code; },
    });
    await until(() => result);
    assert.equal(attempts, expected);
    assert.equal(result, reason);
    link.close();
  }
});

test('idle chat stays connected and a silent link cannot switch account on recovery', { timeout: 14000 }, async t => {
  const host = await realmServer(t, 'camp', false, ['--chat', 'room'], 'chat');
  const Original = globalThis.WebSocket;
  let silent = false, invitations = 0, ready = 0, pongs = 0;
  const events = [], states = [];
  // Suppress inbound data at the browser boundary, leaving TCP connected.
  globalThis.WebSocket = class extends Original {
    addEventListener(type, listener, options) {
      if (type !== 'message') return super.addEventListener(type, listener, options);
      return super.addEventListener(type, event => {
        if (event.data === 'pong') pongs++;
        if (!silent) listener.call(this, event);
      }, options);
    }
  };
  t.after(() => { globalThis.WebSocket = Original; });
  const link = maintainWorld({
    endpoint: host.endpoint, realm: 'camp', service: 'chat', probeIntervalMs: 1000,
    authorize: () => host.invite(++invitations, { room: 'hall' }),
    onReady: () => ready++,
    onEvent: msg => events.push(msg),
    onState(state, code) {
      if (state === 'retrying') silent = false;
      states.push(code);
    },
  });
  t.after(() => link.close());
  await until(() => pongs > 0);
  assert.equal(ready, 1);
  silent = true;
  await until(() => states.includes('IDENTITY_CHANGED'));
  assert.deepEqual(states, ['LINK_TIMEOUT', 'IDENTITY_CHANGED']);
  assert.equal(ready, 1);
  assert.equal(link.current, undefined);
  assert.deepEqual(events, []);
});

// Run with an ephemeral localhost certificate and key. Keep normal peer and
// hostname verification enabled. Only this test process trusts the test CA.
if (process.env.EGS_TEST_TLS_KEY) test('verified WSS edge carries compact movement', async t => {
  const { createServer } = await import('node:tls');
  const { connect } = await import('node:net');
  const { readFileSync } = await import('node:fs');
  const { once } = await import('node:events');
  const { openWorld } = await import('../extensions/worldClient.mjs');
  const host = await realmServer(t, 'port');
  let protocol;
  const edge = createServer({
    cert: readFileSync(process.env.NODE_EXTRA_CA_CERTS),
    key: readFileSync(process.env.EGS_TEST_TLS_KEY),
    minVersion: 'TLSv1.3',
  }, socket => {
    protocol = socket.getProtocol();
    const upstream = connect(host.backend.port, '127.0.0.1');
    socket.on('error', () => upstream.destroy());
    upstream.on('error', () => socket.destroy());
    socket.on('close', () => upstream.destroy());
    upstream.on('close', () => socket.destroy());
    socket.pipe(upstream).pipe(socket);
  });
  edge.listen(0, '127.0.0.1');
  await once(edge, 'listening');
  t.after(() => edge.close());
  const endpoint = 'wss://127.0.0.1:' + edge.address().port + '/world/v1/socket';
  let binary = 0;
  const session = await openWorld({
    endpoint, realm: 'port', ticket: await host.invite(4294967295),
    onEvent(msg, actors, data) { if (msg.motion && data instanceof ArrayBuffer) binary++; },
  });
  t.after(() => session.close());
  const start = session.actors.get(session.player).pos.x;
  session.send({ op: 'move', x: -1, y: 1 });
  await until(() => binary > 0);
  assert.ok(session.actors.get(session.player).pos.x < start);
  assert.equal(protocol, 'TLSv1.3');
  console.log(JSON.stringify({ protocol, binary }));
});

if (Number(process.env.EGS_WORLD_LOAD_SECONDS) > 0) test('chat bursts on a separate process while 100 players move', { timeout: 40000 }, async t => {
  const map = await realmServer(t, 'island', true);
  const chat = await realmServer(t, 'island', false, ['--chat','world'], 'chat');
  const seen = new Set();
  let samples = [], errors = 0;
  for (let base = 0; base < 100; base += 10) {
    await Promise.all(Array.from({ length: 10 }, async (_, i) => {
      const id = base + i + 1;
      await map.connect(await map.invite(id), msg => {
        if (msg.type === 'delta' && id === 1) samples.push(performance.now());
        if (msg.type === 'error') errors++;
      });
      await chat.connect(await chat.invite(id), msg => {
        if (msg.type === 'error') errors++;
        if (msg.type === 'chat') {
          const key = [id, msg.from, msg.text[0]].join('/');
          if (seen.has(key)) errors++;
          seen.add(key);
        }
      });
    }));
  }
  const results = [];
  for (const burst of [false, true]) {
    samples = [];
    for (let i = 0; i < 8; i++) {
      for (const client of map.clients) client.send({ op: 'move', x: i % 2 ? 1 : -1, y: 0 });
      if (burst) for (const client of chat.clients) {
        client.send({ op: 'say', channel: 'world', text: String(i).repeat(512) });
      }
      await wait(600);
    }
    const gaps = samples.slice(1).map((x,i) => x-samples[i]).sort((a,b) => a-b);
    assert.ok(gaps.length >= 30);
    results.push({ burst, samples: gaps.length, p95: gaps[Math.ceil(0.95*gaps.length)-1], peak: gaps.at(-1) });
  }
  await until(() => seen.size === 80000);
  assert.equal(errors, 0);
  assert.equal((await chat.status()).online, 100);
  const status = await map.status();
  assert.equal(status.online, 100);
  assert.ok(map.clients.every(client => client.actors.size === 100));
  console.log(JSON.stringify({ deliveries: seen.size, results, owner: status.ownerStepUs }));
});
