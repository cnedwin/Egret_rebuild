// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as turn, setTimeout as wait } from 'node:timers/promises';
import { EgretError } from '@egret/engine';
import * as egs from '../index.mjs';

const join = { roomId: 'court', game: 'dribble' };
const session = { ...join, seat: 'p1', grant: 'login.test', url: 'https://game.example.invalid/v1/session' };
const issued = { ...join, seat: 'p1', ticket: 'seat.test', expiresAt: 100 };
const view = { ...join, type: 'view', version: 1, matchId: 'first', seat: 'p1', epoch: '3', seq: '4', view: { tick: 3 } };
const code = expected => error => error instanceof EgretError && error.code === expected;

function setup(t, reconnectTimeoutMs = 3000) {
  const sockets = [];
  const client = egs.createGameClient({
    url: 'wss://game.example.invalid/v1/socket', reconnectTimeoutMs,
    createSocket() {
      const socket = {
        bufferedAmount: 0, frames: [], closed: false,
        send(bytes) { this.frames.push(JSON.parse(bytes)); },
        receive(frame) { this.onmessage?.({ data: JSON.stringify(frame) }); },
        close() { this.closed = true; }
      };
      sockets.push(socket);
      return socket;
    }
  });
  t.after(() => client.dispose());
  async function enter(getTicket) {
    const ready = client.joinRoom({ ...join, getTicket });
    await turn();
    sockets[0].onopen();
    sockets[0].receive(view);
    return ready;
  }
  return { client, sockets, enter };
}

test('session exchange accepts one seat, binds the response and keeps credentials out of failures', async () => {
  const lifetime = new AbortController();
  let count = 0;
  const getTicket = egs.createGameTicketProvider({ ...session, async request(url, grant, signal) {
    assert.deepEqual([url, grant, signal], [session.url, session.grant, lifetime.signal]);
    return { status: 200, data: { ...issued, ticket: 'seat.' + ++count } };
  } });
  assert.equal(await getTicket(lifetime.signal), 'seat.1');
  assert.equal(await getTicket(lifetime.signal), 'seat.2');
  lifetime.abort();
  await assert.rejects(getTicket(lifetime.signal));
  assert.equal(count, 2);

  for (const bad of [
    { url: 'http://game.example.invalid/v1/session' }, { url: session.url + '?leak' },
    { url: 'https://me@game.example.invalid/v1/session' }, { url: session.url + '/other' },
    { seat: 'admin' }, { grant: 'bad\r\nvalue' }, { roomId: '' }
  ]) assert.throws(() => egs.createGameTicketProvider({ ...session, ...bad }), code('INVALID_SESSION'));

  for (const data of [
    undefined, null, ...[{ seat: 'p2' }, { roomId: 'other' }, { game: 'buzzer' },
      { ticket: '' }, { expiresAt: 0 }, { tickets: {} }].map(change => ({ ...issued, ...change }))
  ]) {
    const provide = egs.createGameTicketProvider({ ...session, request: async () => ({ status: 200, data }) });
    await assert.rejects(provide(new AbortController().signal), code('INVALID_TICKET'));
  }
  const failed = egs.createGameTicketProvider({ ...session, request: async () => { throw Error(session.grant); } });
  await assert.rejects(failed(new AbortController().signal), error =>
    code('SESSION_UNAVAILABLE')(error) && !error.cause && !String(error).includes(session.grant));
});

test('explicit ticket and renewable session are exclusive, unauthorized exchange stops before opening', async t => {
  const { client, sockets } = setup(t);
  let attempts = 0;
  const getTicket = egs.createGameTicketProvider({ ...session, request: async () => {
    attempts++;
    return { status: 401 };
  } });
  await assert.rejects(client.joinRoom({ ...join, ticket: 'old', getTicket }), code('INVALID_JOIN'));
  await assert.rejects(client.joinRoom({ ...join, getTicket }), code('INVALID_TICKET'));
  await assert.rejects(client.joinRoom({ ...join, getTicket: async () => '' }), code('INVALID_TICKET'));
  assert.equal(attempts, 1);
  assert.equal(sockets.length, 0);
});

test('an expired grant during recovery requests a new login without revealing credentials', async t => {
  const { enter, sockets } = setup(t);
  let calls = 0;
  const getTicket = egs.createGameTicketProvider({ ...session, request: async () =>
    ++calls === 1 ? { status: 200, data: issued } : { status: 403, data: { grant: session.grant } }
  });
  const room = await enter(getTicket);
  const errors = [];
  room.on(egs.RoomEvent.ERROR, event => { errors.push(event.payload); });
  room.pause();
  await assert.rejects(room.resume(), code('INVALID_TICKET'));
  assert.equal(room.state, 'disconnected');
  assert.equal(sockets.length, 1);
  assert.equal(calls, 2);
  assert.deepEqual(errors.map(error => [error.code, error.cause]), [['INVALID_TICKET', undefined]]);
  assert.doesNotMatch(JSON.stringify([room, errors]), /login\.test|seat\.test/);
});

test('weak network retries exchange and socket loss with fresh tickets, pause halts backoff', async t => {
  const { client, sockets } = setup(t);
  let count = 0;
  const getTicket = egs.createGameTicketProvider({ ...session, request: async () => {
    if (++count === 1) return { status: 503 };
    return { status: 200, data: { ...issued, ticket: 'ticket.' + count } };
  } });
  const pending = client.joinRoom({ ...join, getTicket });
  for (let i = 0; !sockets.length && i < 100; i++) await wait(20);
  sockets[0].onopen();
  assert.equal(sockets[0].frames[0].ticket, 'ticket.2');
  sockets[0].onclose();
  for (let i = 0; sockets.length < 2 && i < 100; i++) await wait(20);
  sockets[1].onopen();
  assert.equal(sockets[1].frames[0].ticket, 'ticket.3');
  sockets[1].receive(view);
  const room = await pending;
  sockets[1].onerror();
  const recovery = room.reconnect();
  room.pause();
  await assert.rejects(recovery, code('ROOM_PAUSED'));
  await wait(260);
  assert.equal(count, 3);
  assert.equal(sockets.length, 2);
});

test('resume waits for the same seat and match, old receipts remain explicit retries', async t => {
  const { sockets, enter } = setup(t);
  let counter = 0;
  const room = await enter(async () => 'ticket.' + ++counter);
  const states = [];
  room.on(egs.RoomEvent.STATE_CHANGE, event => { states.push(event.payload); });
  const pending = room.sendCommand('move', { x: 0, y: 1 }, { commandId: 'retry' });
  const old = sockets[0].onmessage;
  room.pause();
  room.pause();
  assert.ok(sockets[0].closed);
  assert.equal(room.state, 'paused');
  await assert.rejects(pending, error => code('ROOM_PAUSED')(error) && error.commandId === 'retry');
  await assert.rejects(room.sendCommand('move'), code('ROOM_DISCONNECTED'));
  await assert.rejects(room.reconnect(), code('ROOM_PAUSED'));
  const resuming = room.resume();
  assert.equal(resuming, room.resume());
  await turn();
  sockets[1].onopen();
  old({ data: JSON.stringify({ ...view, seq: '999' }) });
  assert.equal(room.state, 'reconnecting');
  await assert.rejects(room.retryCommand('retry'), code('ROOM_DISCONNECTED'));
  sockets[1].receive({ ...view, seq: '5', view: { tick: 5 } });
  await resuming;
  assert.equal(room.snapshot.view.tick, 5);
  assert.deepEqual(states, ['paused', 'reconnecting', 'ready']);
  assert.deepEqual(sockets[1].frames, [{ version: 1, type: 'join', ...join, ticket: 'ticket.2' }]);
  const retry = room.retryCommand('retry');
  assert.deepEqual(sockets[1].frames[1], sockets[0].frames[1]);
  sockets[1].receive({ type: 'receipt', version: 1, commandId: 'retry', epoch: '3', seq: '5', accepted: true });
  assert.ok((await retry).accepted);
  for (const bad of [{ seat: 'p2' }, { matchId: 'other' }, { seq: '3' }]) {
    room.pause();
    const resume = room.resume();
    await turn();
    sockets.at(-1).onopen();
    sockets.at(-1).receive({ ...view, ...bad });
    await assert.rejects(resume, code(bad.seq ? 'ROOM_STALE_SNAPSHOT' : 'ROOM_INVALID_MESSAGE'));
  }
  room.dispose();
  await assert.rejects(room.resume(), code('ROOM_DISPOSED'));
});

test('pause, disposal and timeouts cancel outstanding ticket requests even with late responses', async t => {
  const { client, sockets, enter } = setup(t);
  const jobs = [];
  const room = await enter(signal => {
    if (!sockets.length) return Promise.resolve('initial');
    const job = Promise.withResolvers();
    jobs.push({ signal, ...job });
    return job.promise;
  });
  room.pause();
  const first = room.resume();
  room.pause();
  assert.ok(jobs[0].signal.aborted);
  await assert.rejects(first, code('ROOM_PAUSED'));
  const second = room.resume();
  jobs[0].resolve('abandoned');
  await turn();
  assert.equal(sockets.length, 1);
  client.dispose();
  assert.ok(jobs[1].signal.aborted);
  jobs[1].resolve('disposed');
  await assert.rejects(second, code('ROOM_DISPOSED'));
  await turn();
  assert.equal(sockets.length, 1);

  const short = setup(t, 25);
  let slow;
  const pending = short.client.joinRoom({ ...join, getTicket: signal => {
    slow = signal;
    return new Promise(() => {});
  } });
  await assert.rejects(pending, code('ROOM_CONNECT_TIMEOUT'));
  assert.ok(slow.aborted);
  assert.equal(short.sockets.length, 0);
});

test('transport close cannot revive a disconnected room or write through a detached socket', async t => {
  const { sockets, enter } = setup(t);
  const room = await enter(async () => 'seat');
  let writing;
  sockets[0].close = () => {
    writing = room.sendCommand('move');
    room.disconnect();
  };
  sockets[0].onerror();
  await assert.rejects(writing, code('ROOM_DISCONNECTED'));
  assert.equal(room.state, 'disconnected');
  await wait(260);
  assert.equal(sockets.length, 1);
});

for (const source of ['loss', 'stop']) {
  test('a replacement ready before close returns survives ' + source, async t => {
    const { client, sockets } = setup(t);
    const joining = client.joinRoom({ ...join, ticket: 'seat.test' });
    sockets[0].onopen();
    sockets[0].receive(view);
    const room = await joining;
    let replacement;
    sockets[0].close = () => {
      sockets[0].closed = true;
      room.pause();
      replacement = room.resume();
      sockets[1].onopen();
      sockets[1].receive({ ...view, seq: '5' });
    };
    if (source === 'loss') sockets[0].onerror();
    else sockets[0].receive({});
    await replacement;
    assert.equal(room.state, 'ready');
    assert.equal(room.snapshot.seq, '5');
    await wait(260);
    assert.equal(sockets.length, 2);
    assert.equal(sockets[1].closed, false);
    client.dispose();
    assert.ok(sockets.every(socket => socket.closed));
  });
}

for (const source of ['loss', 'stop', 'send']) {
  test('a reentrant pause and resume owns exactly one replacement after ' + source, async t => {
    const { sockets, enter, client } = setup(t);
    let calls = 0;
    const room = await enter(async () => 'ticket.' + ++calls);
    let replacement;
    function replace() {
      room.pause();
      replacement = room.resume();
      replacement.catch(() => {});
    }
    if (source === 'send') {
      sockets[0].send = () => { replace(); throw Error('retired transport'); };
      await assert.rejects(room.sendCommand('move'), code('ROOM_PAUSED'));
    } else {
      sockets[0].close = replace;
      if (source === 'loss') sockets[0].onerror();
      else sockets[0].receive({});
    }
    // Keep the replacement handshake pending beyond the first automatic retry.
    await wait(260);
    assert.equal(calls, 2);
    assert.equal(sockets.length, 2);
    sockets[1].onopen();
    sockets[1].receive(view);
    await replacement;
    assert.equal(room.state, 'ready');
    client.dispose();
    assert.ok(sockets[1].closed);
  });
}

test('a throwing reconnect listener settles the shared attempt and permits another resume', async t => {
  const { sockets, enter } = setup(t);
  const room = await enter(async () => 'seat');
  const cause = Error('view unavailable');
  let nested;
  room.on(egs.RoomEvent.STATE_CHANGE, event => {
    if (!nested && event.payload === 'reconnecting') {
      nested = room.resume();
      throw cause;
    }
  });
  room.pause();
  const pending = room.resume();
  assert.equal(pending, nested);
  await assert.rejects(pending, error => error.cause === cause);
  assert.equal(room.state, 'disconnected');
  assert.equal(sockets.length, 1);
  const resumed = room.resume();
  await turn();
  sockets[1].onopen();
  sockets[1].receive(view);
  await resumed;
  assert.equal(room.state, 'ready');
});

test('a disconnected listener failure cannot hide a rejected grant or strand recovery', async t => {
  const { sockets, enter } = setup(t);
  let issued = 0;
  const room = await enter(async () => ++issued === 2 ? '' : 'ticket');
  const cause = Error('disconnected view unavailable');
  const errors = [];
  room.on(egs.RoomEvent.STATE_CHANGE, event => {
    if (event.payload === 'disconnected') throw cause;
  });
  room.on(egs.RoomEvent.ERROR, event => { errors.push(event.payload); });
  room.pause();
  await assert.rejects(room.resume(), code('INVALID_TICKET'));
  assert.deepEqual(errors.map(error => error.code), ['INVALID_TICKET', 'ROOM_STATE_CHANGE_FAILED']);
  assert.equal(errors[1].cause, cause);
  const resumed = room.resume();
  await turn();
  sockets[1].onopen();
  sockets[1].receive(view);
  await resumed;
  assert.equal(room.state, 'ready');
});

test('a ticket for a larger quiz is still bound to its exact assigned seat', async () => {
  for (const seat of ['p3', 'p9', 'p10', 'p12', 'p16', 'spectator']) {
    const provider = egs.createGameTicketProvider({ ...session, game: 'buzzer', seat,
      request: async () => ({ status: 200, data: { ...issued, game: 'buzzer', seat } }) });
    assert.equal(await provider(new AbortController().signal), issued.ticket);
  }
  for (const seat of ['p0', 'p01', 'p010', 'p17', 'p100', 'P11', 'p10 ', 'teamA', 10, ['p12']]) {
    assert.throws(() => egs.createGameTicketProvider({ ...session, game: 'buzzer', seat }), code('INVALID_SESSION'));
  }
  for (const game of ['dribble', 'firefly']) {
    assert.throws(() => egs.createGameTicketProvider({ ...session, game, seat: 'p3' }), code('INVALID_SESSION'));
  }
  const provider = egs.createGameTicketProvider({ ...session, game: 'buzzer', seat: 'p10',
    request: async () => ({ status: 200, data: { ...issued, game: 'buzzer', seat: 'p1' } }) });
  await assert.rejects(provider(new AbortController().signal), code('INVALID_TICKET'));
});
