// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { EgretError } from '@egret/engine';
import { createGameClient, createGameTicketProvider, RoomEvent } from '../index.mjs';
import { createNativeGameTransport } from '../native.mjs';

const primary = 'wss://a.example.invalid/v1/socket';
const backup = 'wss://b.example.invalid/v1/socket';
const other = 'wss://unlisted.invalid/v1/socket';
const session = 'https://login.example.invalid/v1/session';
const alternate = 'https://spare.example.invalid/v1/session';
const identity = { roomId: 'quiz', game: 'buzzer' };
const invite = { ...identity, ticket: 'single.seat' };
const login = { ...identity, seat: 'p1', grant: 'one.grant', url: session };
const view = { ...identity, type: 'view', version: 1, matchId: 'same', seat: 'p1',
  epoch: '4', seq: '6', view: { round: 3 } };
const code = expected => err => err instanceof EgretError && err.code === expected;

function setup(t, options = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const sockets = [];
  const client = createGameClient({
    url: primary, fallbackUrls: [backup],
    createSocket(url) {
      const socket = {
        url, bufferedAmount: 0, frames: [],
        send(bytes) { this.frames.push(bytes); },
        receive(data) { this.onmessage?.({ data: JSON.stringify(data) }); },
        close() { this.closed = true; }
      };
      sockets.push(socket);
      return socket;
    },
    ...options
  });
  t.after(() => client.dispose());
  return { client, sockets, tick: ms => t.mock.timers.tick(ms) };
}

test('a dropped receipt stays explicit and byte-identical after failover to a new epoch', async t => {
  const fallbackUrls = [backup];
  const { client, sockets, tick } = setup(t, { fallbackUrls });
  fallbackUrls[0] = other;
  const joined = client.joinRoom(invite);
  const [first] = sockets;
  first.onopen();
  first.receive(view);
  const room = await joined;
  const payload = { choice: 1 };
  const command = room.sendCommand('answer', payload, { commandId: 'same-id' });
  payload.choice = 2;
  const stale = first.onmessage;
  const lateClose = first.onclose;
  first.onerror();
  lateClose({ code: 1006 });
  await assert.rejects(command, e => code('ROOM_DISCONNECTED')(e) && e.commandId === 'same-id');
  const restored = room.reconnect();
  assert.equal(room.reconnect(), restored);
  tick(200);
  assert.deepEqual(sockets.map(s => s.url), [primary, backup]);
  const next = sockets[1];
  next.onopen();
  next.receive({ ...view, epoch: '5', seq: '1', view: { round: 4 } });
  await restored;
  assert.deepEqual(next.frames, [first.frames[0]]);
  await assert.rejects(room.sendCommand('answer', {}, { commandId: 'same-id' }), code('ROOM_COMMAND_UNCONFIRMED'));
  const replay = room.retryCommand('same-id');
  assert.equal(next.frames[1], first.frames[1]);
  const receipt = { version: 1, type: 'receipt', commandId: 'same-id', epoch: '4', seq: '7', accepted: true };
  stale({ data: JSON.stringify({ ...receipt, seq: '99' }) });
  next.receive(receipt);
  assert.deepEqual(await replay, receipt);
  await assert.rejects(room.retryCommand('same-id'), code('ROOM_UNKNOWN_COMMAND'));
  next.onclose({ code: 1006 });
  tick(200);
  assert.equal(sockets[2].url, primary);
  room.disconnect();
  tick(20000);
  assert.equal(sockets.length, 3);
});

test('only configured routes are used, even for server hints, socket errors and concurrent rooms', async t => {
  const { client, sockets, tick } = setup(t);
  const first = client.joinRoom(invite);
  sockets[0].onopen();
  sockets[0].receive({ version: 1, type: 'error', error: 'ROOM_UNAVAILABLE', url: other, fallbackUrls: [other] });
  tick(200);
  const second = client.joinRoom({ ...invite, roomId: 'second' });
  assert.deepEqual(sockets.map(s => s.url), [primary, backup, primary]);
  sockets[2].onopen();
  sockets[2].receive({ ...view, roomId: 'second' });
  sockets[1].onopen();
  sockets[1].receive(view);
  const room = await first;
  const sibling = await second;
  room.pause();
  const restored = room.resume();
  assert.equal(sockets[3].url, backup);
  sockets[3].onopen();
  sockets[3].receive(view);
  await restored;
  sockets[3].onerror();
  room.pause();
  tick(10000);
  assert.equal(sockets.length, 4);
  room.dispose();
  assert.equal(client.isDisposed, false);
  assert.equal(sibling.state, 'ready');
});

test('grant exchange has its own trusted list, per-room cursor and fresh ticket on every attempt', async t => {
  const { client, sockets, tick } = setup(t);
  const calls = [];
  const fallbackUrls = [alternate];
  const getTicket = createGameTicketProvider({ ...login, fallbackUrls, async request(url, grant) {
    calls.push([url, grant]);
    if (calls.length === 1) return { status: 503, data: { url: other } };
    return { status: 200, data: { ...identity, seat: 'p1', expiresAt: 60, ticket: 'ticket.' + calls.length } };
  } });
  fallbackUrls[0] = 'https://unlisted.invalid/v1/session';
  const joined = client.joinRoom({ ...identity, getTicket });
  await turn();
  assert.equal(sockets.length, 0);
  tick(200);
  await turn();
  sockets[0].onopen();
  sockets[0].onerror();
  tick(400);
  await turn();
  sockets[1].onopen();
  sockets[1].receive(view);
  await joined;
  const second = client.joinRoom({ ...identity, getTicket });
  await turn();
  sockets[2].onopen();
  sockets[2].receive(view);
  await second;
  assert.deepEqual(calls, [session, alternate, alternate, session].map(url => [url, login.grant]));
  assert.deepEqual(sockets.map(s => s.url), [primary, backup, primary]);
  assert.deepEqual(sockets.map(s => JSON.parse(s.frames[0]).ticket), ['ticket.2', 'ticket.3', 'ticket.4']);
  assert.ok(sockets.every(s => !s.frames[0].includes(login.grant)));
});

test('silent ticket and handshake attempts yield to backups, ignoring late callbacks', async t => {
  const { client, sockets, tick } = setup(t, { reconnectTimeoutMs: 3000 });
  const late = Promise.withResolvers();
  let firstSignal;
  const getTicket = createGameTicketProvider({ ...login, fallbackUrls: [alternate], async request(url, grant, signal) {
    if (url === session) { firstSignal = signal; return late.promise; }
    return { status: 200, data: { ...identity, seat: 'p1', expiresAt: 60, ticket: 'fresh' } };
  } });
  const joined = client.joinRoom({ ...identity, getTicket });
  tick(750);
  assert.equal(firstSignal.aborted, true);
  tick(200);
  await turn();
  const first = sockets[0];
  first.onopen();
  const retired = first.onmessage;
  tick(750);
  assert.equal(first.closed, true);
  tick(250);
  await turn();
  late.resolve({ status: 401 });
  retired({ data: 'invalid' });
  await turn();
  assert.deepEqual(sockets.map(s => s.url), [primary, backup]);
  sockets[1].onopen();
  sockets[1].receive(view);
  const room = await joined;
  tick(10000);
  assert.equal(room.state, 'ready');
});

test('one four-second HTTPS request leaves a separate budget for the socket handshake', async t => {
  const { client, sockets, tick } = setup(t);
  let requests = 0;
  const getTicket = createGameTicketProvider({ ...login, request: async (url, grant, signal) => {
    requests++;
    await new Promise(resolve => setTimeout(resolve, 4000));
    assert.equal(signal.aborted, false);
    return { status: 200, data: { ...identity, seat: 'p1', expiresAt: 60, ticket: 'slow' } };
  } });
  const joined = client.joinRoom({ ...identity, getTicket });
  tick(4000);
  await turn();
  assert.equal(requests, 1);
  assert.equal(sockets.length, 1);
  sockets[0].onopen();
  tick(1000);
  sockets[0].receive(view);
  assert.equal((await joined).state, 'ready');
  assert.equal(requests, 1);
});

test('a fast 503 leaves time for a four-second secondary ticket service', async t => {
  const { client, sockets, tick } = setup(t);
  const getTicket = createGameTicketProvider({ ...login, fallbackUrls: [alternate], async request(url, grant, signal) {
    if (url === session) return { status: 503 };
    await new Promise(resolve => setTimeout(resolve, 4000));
    assert.equal(signal.aborted, false);
    return { status: 200, data: { ...identity, seat: 'p1', expiresAt: 60, ticket: 'second' } };
  } });
  const joined = client.joinRoom({ ...identity, getTicket });
  await turn();
  tick(200);
  await turn();
  tick(4000);
  await turn();
  assert.equal(sockets.length, 1);
  sockets[0].onclose({ code: 1006 });
  tick(400);
  await turn();
  tick(4000);
  await turn();
  assert.equal(sockets[1].url, backup);
  sockets[1].onopen();
  sockets[1].receive(view);
  assert.equal((await joined).state, 'ready');
});

test('a sole ticket provider uses the overall deadline and cannot bind after expiry', async t => {
  const { client, sockets, tick } = setup(t, { reconnectTimeoutMs: 1600 });
  const stalled = Promise.withResolvers();
  let signal, count = 0;
  const joined = client.joinRoom({ ...identity, getTicket: request => {
    signal = request;
    count++;
    return stalled.promise;
  } });
  tick(1599);
  assert.equal(signal.aborted, false);
  tick(1);
  await assert.rejects(joined, code('ROOM_CONNECT_TIMEOUT'));
  assert.equal(signal.aborted, true);
  stalled.resolve('abandoned');
  await turn();
  assert.equal(count, 1);
  assert.equal(sockets.length, 0);
});

test('a lost receipt retires a silent transport only in multi-ingress mode, without auto-replay', async t => {
  const { client, sockets, tick } = setup(t, { commandTimeoutMs: 50 });
  const joined = client.joinRoom(invite);
  const [first] = sockets;
  first.onopen();
  first.receive(view);
  const room = await joined;
  const stale = first.onmessage;
  const command = room.sendCommand('answer', { choice: 1 }, { commandId: 'silent' });
  tick(50);
  await assert.rejects(command, e => code('ROOM_RECEIPT_TIMEOUT')(e) && e.commandId === 'silent');
  assert.equal(room.state, 'reconnecting');
  assert.equal(first.closed, true);
  const restored = room.reconnect();
  tick(200);
  const next = sockets[1];
  assert.equal(next.url, backup);
  next.onopen();
  next.receive({ ...view, epoch: '5', seq: '1' });
  await restored;
  assert.deepEqual(next.frames, [first.frames[0]]);
  const receipt = { version: 1, type: 'receipt', commandId: 'silent', epoch: '4', seq: '7', accepted: true };
  stale({ data: JSON.stringify(receipt) });
  const replay = room.retryCommand('silent');
  assert.equal(next.frames[1], first.frames[1]);
  next.receive(receipt);
  assert.deepEqual(await replay, receipt);
  await assert.rejects(room.retryCommand('silent'), code('ROOM_UNKNOWN_COMMAND'));
});

test('without fallbacks a receipt timeout still leaves the current connection ready', async t => {
  const { client, sockets, tick } = setup(t, { fallbackUrls: [], commandTimeoutMs: 50 });
  const joined = client.joinRoom(invite);
  sockets[0].onopen();
  sockets[0].receive(view);
  const room = await joined;
  const command = room.sendCommand('buzz', {}, { commandId: 'single' });
  tick(500);
  await assert.rejects(command, code('ROOM_RECEIPT_TIMEOUT'));
  assert.equal(room.state, 'ready');
  assert.equal(sockets.length, 1);
});

test('a built-in provider pins the first view to the assigned seat, including on the first fallback', async t => {
  const { client, sockets, tick } = setup(t);
  const getTicket = createGameTicketProvider({ ...login, request: async () => ({
    status: 200, data: { ...identity, seat: 'p1', expiresAt: 60, ticket: 'one' }
  }) });
  for (const fallback of [false, true]) {
    const joined = client.joinRoom({ ...identity, getTicket });
    await turn();
    if (fallback) {
      sockets.at(-1).onerror();
      tick(200);
      await turn();
    }
    const socket = sockets.at(-1);
    socket.onopen();
    socket.receive({ ...view, seat: 'p2' });
    await assert.rejects(joined, code('ROOM_INVALID_MESSAGE'));
    assert.ok(socket.closed);
  }
  tick(20000);
  assert.equal(sockets.length, 3);
});

test('session-only failover accepts an explicit default WSS port and a normalized socket URL', async t => {
  const withPort = primary.replace('/v1', ':443/v1');
  const { client, sockets, tick } = setup(t, { url: withPort, fallbackUrls: [] });
  const getTicket = createGameTicketProvider({ ...login, fallbackUrls: [alternate], request: async url =>
    url === session ? { status: 503 } :
      { status: 200, data: { ...identity, seat: 'p1', expiresAt: 60, ticket: 'one' } }
  });
  const joined = client.joinRoom({ ...identity, getTicket });
  await turn();
  tick(200);
  await turn();
  assert.equal(sockets[0].url, primary);
  sockets[0].url = withPort;
  sockets[0].onopen();
  sockets[0].receive(view);
  assert.equal((await joined).state, 'ready');
});

test('the default fetch exchange refuses visible and opaque redirects without trying a backup', async t => {
  const { client, sockets, tick } = setup(t);
  const calls = [];
  const replies = [Response.redirect('https://unlisted.invalid/v1/session', 302),
    { type: 'opaqueredirect', status: 0 }, { redirected: true, status: 200 }];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.redirect]);
    return replies.shift();
  });
  const getTicket = createGameTicketProvider({ ...login, fallbackUrls: [alternate] });
  for (let i = 0; i < 3; i++) {
    await assert.rejects(client.joinRoom({ ...identity, getTicket }), code('INVALID_TICKET'));
  }
  tick(20000);
  assert.deepEqual(calls, Array(3).fill([session, 'manual']));
  assert.equal(sockets.length, 0);
});

test('terminal responses, policy closures and unexpected destinations do not start another attempt', async t => {
  const { client, sockets, tick } = setup(t);
  for (const error of ['INVALID_TICKET', 'SESSION_REPLACED', 'FORBIDDEN', 'UNKNOWN_ERROR']) {
    const joined = client.joinRoom(invite);
    sockets.at(-1).onopen();
    sockets.at(-1).receive({ version: 1, type: 'error', error, url: other });
    await assert.rejects(joined, code(error));
  }
  const closed = client.joinRoom(invite);
  sockets.at(-1).onclose({ code: 1008 });
  await assert.rejects(closed, code('ROOM_CLOSED'));
  const redirected = client.joinRoom(invite);
  sockets.at(-1).url = other;
  sockets.at(-1).onopen();
  await assert.rejects(redirected, code('INVALID_SERVER_URL'));
  assert.equal(sockets.at(-1).frames.length, 0);
  for (const status of [302, 401, 403]) {
    let requests = 0;
    const getTicket = createGameTicketProvider({ ...login, fallbackUrls: [alternate], async request() {
      requests++;
      return { status };
    } });
    await assert.rejects(client.joinRoom({ ...identity, getTicket }), code('INVALID_TICKET'));
    assert.equal(requests, 1);
  }
  await assert.rejects(client.joinRoom({ ...identity, getTicket: async () => { throw Error('private'); } }), code('INVALID_TICKET'));
  tick(30000);
  assert.equal(sockets.length, 6);
});

test('a terminal native close stops before any backup connection', async t => {
  const destinations = [];
  const transport = await createNativeGameTransport({
    capabilities: async () => ({ webSocket: true, webSocketRedirects: 'reject' }),
    async connect(url) {
      destinations.push(url);
      return {
        async sendText() {}, async close() {},
        async receive() { return { done: true, code: 1008 }; }
      };
    }
  }, primary, [backup]);
  const client = createGameClient(transport);
  t.after(() => client.dispose());
  await assert.rejects(client.joinRoom(invite), code('ROOM_CLOSED'));
  assert.deepEqual(destinations, [primary]);
});

test('a fallback may not change match, seat or room, or roll back a snapshot', async t => {
  const { client, sockets, tick } = setup(t);
  for (const patch of [{ matchId: 'different' }, { seat: 'p2' }, { roomId: 'another' }, { epoch: '3' }, { seq: '5' }]) {
    const joined = client.joinRoom(invite);
    sockets.at(-1).onopen();
    sockets.at(-1).receive(view);
    const room = await joined;
    const errors = [];
    room.on(RoomEvent.ERROR, e => errors.push(e.payload.code));
    sockets.at(-1).onclose();
    const recovery = room.reconnect();
    tick(200);
    sockets.at(-1).onopen();
    sockets.at(-1).receive({ ...view, ...patch });
    const reason = patch.epoch || patch.seq ? 'ROOM_STALE_SNAPSHOT' : 'ROOM_INVALID_MESSAGE';
    await assert.rejects(recovery, code(reason));
    assert.deepEqual(errors, [reason]);
    assert.equal(room.snapshot.epoch, view.epoch);
    assert.equal(room.state, 'disconnected');
    room.dispose();
  }
  tick(10000);
  assert.equal(sockets.length, 10);
});

test('trusted lists are short, distinct and protocol-specific, with separate loopback testing', () => {
  for (const fallbackUrls of [backup, null, [null], [primary], [backup, backup], [primary.replace('/v1', ':443/v1')],
    Array(8).fill(backup), [backup + '?redirect=1'], [backup + '#'], [backup.replace('b.', 'user@b.')],
    ['ws://127.0.0.1/v1/socket'], ['ws://b.example.invalid/v1/socket'], [session], ['wss://a.example.invalid/chat']]) {
    assert.throws(() => createGameClient({ url: primary, fallbackUrls }), code('INVALID_SERVER_URL'));
  }
  for (const fallbackUrls of [[session], [alternate + '?leak'], [backup], ['http://b.example.invalid/v1/session']]) {
    assert.throws(() => createGameTicketProvider({ ...login, fallbackUrls }), code('INVALID_SESSION'));
  }
  createGameClient({ url: 'ws://127.0.0.1:8000/v1/socket', fallbackUrls: ['ws://127.0.0.1:8001/v1/socket'] }).dispose();
  createGameClient({ url: 'ws://127.0.0.1:8000/custom' }).dispose();
});

test('the native adapter uses only its pinned list, even without the browser URL constructor', async t => {
  const destinations = [];
  const network = {
    capabilities: async () => ({ webSocket: true, webSocketRedirects: 'reject' }),
    async connect(url) {
      destinations.push(url);
      if (url === primary) throw Error('unreachable');
      let read = false;
      return {
        async sendText() {}, async close() {},
        async receive() {
          if (read) return new Promise(() => {});
          read = true;
          return { done: false, text: JSON.stringify(view) };
        }
      };
    }
  };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const original = globalThis.URL;
  try {
    globalThis.URL = undefined;
    const transport = await createNativeGameTransport(network, primary, [backup]);
    assert.throws(() => transport.createSocket(other), code('INVALID_SERVER_URL'));
    const client = createGameClient(transport);
    t.after(() => client.dispose());
    const joined = client.joinRoom(invite);
    await turn();
    t.mock.timers.tick(200);
    assert.equal((await joined).state, 'ready');
    assert.deepEqual(destinations, [primary, backup]);
  } finally { globalThis.URL = original; }
});
