// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, EventDispatcher, EgretError } from '@egret/engine';
import { createGameClient, GameClient, GameRoom, RoomEvent } from '../index.mjs';

const url = 'ws://127.0.0.1:9090/v1/socket';
const join = { roomId: 'quiz', game: 'buzzer', ticket: 'local-ticket' };
const snapshot = {
  version: 1, type: 'view', roomId: 'quiz', game: 'buzzer', matchId: 'm1',
  epoch: '1', seq: '9007199254740992', seat: 'p1', view: { round: 1, actions: ['buzz'] }
};

class Socket {
  packets = [];
  bufferedAmount = 0;
  send(message) { this.packets.push(JSON.parse(message)); }
  receive(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
  close() { this.closed = true; this.onclose?.({}); }
}

function setup(t, options = {}) {
  const connections = [];
  const client = createGameClient({
    url, createSocket(path) {
      assert.equal(path, url);
      const socket = new Socket();
      connections.push(socket);
      return socket;
    },
    ...options
  });
  t.after(() => client.dispose());
  return { client, connections };
}

async function joined(t, data = {}, options = {}) {
  const { client, connections } = setup(t, options);
  const ready = client.joinRoom(join);
  const [socket] = connections;
  socket.onopen();
  socket.receive({ ...snapshot, ...data });
  return { client, connections, socket, room: await ready };
}

const hasCode = code => error => error instanceof EgretError && error.code === code;

test('join is explicit and sends the ticket only in the versioned first message', async t => {
  const { client, connections } = setup(t);
  assert.ok(client instanceof GameClient);
  assert.equal(connections.length, 0);
  const result = client.joinRoom(join);
  const [socket] = connections;
  socket.onopen();
  assert.deepEqual(socket.packets, [{ version: 1, type: 'join', ...join }]);
  socket.receive(snapshot);
  const room = await result;
  assert.ok(room instanceof GameRoom && room instanceof EventDispatcher);
  assert.equal(room.state, 'ready');
  assert.deepEqual(room.snapshot, snapshot);
  assert.throws(() => { room.snapshot.view.actions.push('answer'); }, TypeError);
  assert.doesNotMatch(JSON.stringify([client, room]), /local-ticket/);
});

test('closing the client after the first view cannot resolve a join with a disposed room', async t => {
  const { client, connections } = setup(t);
  const joining = client.joinRoom(join);
  const [socket] = connections;
  socket.onopen();
  socket.receive(snapshot);
  client.dispose();
  await assert.rejects(joining, hasCode('ROOM_DISPOSED'));
  assert.equal(socket.closed, true);
  assert.equal(socket.onmessage, null);
});

test('Egret event priority, once and independent unsubscribe survive large string sequence numbers', async t => {
  const { room, socket } = await joined(t);
  const seen = [];
  const off = room.on(RoomEvent.CHANGE, event => {
    assert.equal(event.target, room);
    assert.equal(event.payload, room.snapshot);
    seen.push(event.payload.seq);
  });
  room.on(RoomEvent.CHANGE, () => { seen.push('first'); }, { once: true, priority: 1 });
  socket.receive({ ...snapshot, seq: '9007199254740993' });
  socket.receive(snapshot);
  socket.receive({ ...snapshot, seq: '9007199254740993' });
  socket.receive({ ...snapshot, epoch: '2', seq: '4' });
  socket.receive({ ...snapshot, epoch: '1', seq: '9007199254740994' });
  off();
  off();
  socket.receive({ ...snapshot, epoch: '2', seq: '5' });
  assert.deepEqual(seen, ['first', '9007199254740993', '4']);
  assert.equal(room.snapshot.seq, '5');
});

test('commands bind to the room and round, correlate receipts and stay out of spectator traffic', async t => {
  const { room, socket } = await joined(t);
  const pending = room.sendCommand('buzz', {}, { commandId: 'c-1' });
  assert.deepEqual(socket.packets[1], {
    version: 1, type: 'buzz', commandId: 'c-1', turnOrTick: '1',
    epoch: '1', roomId: 'quiz', matchId: 'm1', payload: {}
  });
  await assert.rejects(room.sendCommand('answer', {}, { commandId: 'c-1' }), hasCode('ROOM_COMMAND_PENDING'));
  const receipt = { version: 1, type: 'receipt', commandId: 'c-1', accepted: false, error: 'BUZZ_TAKEN', seq: '77', epoch: '1' };
  socket.receive({ ...receipt, commandId: 'other', accepted: true });
  socket.receive(receipt);
  assert.deepEqual(await pending, receipt);
  assert.equal(room.snapshot.seq, snapshot.seq);
  const viewer = await joined(t, { seat: 'spectator' });
  await assert.rejects(viewer.room.sendCommand('buzz'), hasCode('ROOM_READ_ONLY'));
  assert.equal(viewer.socket.packets.length, 1);
});

test('lost receipt can be retried with identical command bytes after rejoining a new epoch', async t => {
  const { room, connections, socket } = await joined(t);
  const command = room.sendCommand('answer', { choice: 1 }, { commandId: 'retry' });
  const oldMessage = socket.onmessage;
  room.disconnect();
  await assert.rejects(command, error => hasCode('ROOM_DISCONNECTED')(error) && error.commandId === 'retry');
  assert.equal(room.state, 'disconnected');
  const ready = room.reconnect();
  const next = connections[1];
  next.onopen();
  next.receive({ ...snapshot, epoch: '2', seq: '1', view: { round: 3 } });
  await ready;
  oldMessage({ data: JSON.stringify({ ...snapshot, epoch: '8' }) });
  assert.equal(room.snapshot.epoch, '2');
  assert.deepEqual(next.packets[0], socket.packets[0]);
  const replay = room.retryCommand('retry');
  assert.deepEqual(next.packets[1], socket.packets[1]);
  next.receive({ version: 1, type: 'receipt', commandId: 'retry', seq: '99', epoch: '1', accepted: true });
  assert.equal((await replay).accepted, true);
  await assert.rejects(room.retryCommand('retry'), hasCode('ROOM_UNKNOWN_COMMAND'));
});

test('a connection loss triggers one reconnect and an explicit disconnect cancels further attempts', async t => {
  const { room, connections, socket } = await joined(t);
  const updates = [];
  room.on(RoomEvent.STATE_CHANGE, e => { updates.push(e.payload); });
  socket.close();
  assert.equal(room.state, 'reconnecting');
  const pending = room.reconnect();
  await new Promise(resolve => setTimeout(resolve, 320));
  assert.equal(connections.length, 2);
  connections[1].onopen();
  connections[1].receive(snapshot);
  await pending;
  assert.deepEqual(updates, ['reconnecting', 'ready']);
  connections[1].close();
  room.disconnect();
  await new Promise(resolve => setTimeout(resolve, 320));
  assert.equal(connections.length, 2);
  assert.equal(room.state, 'disconnected');
});

test('manual room disposal and Egret scope disposal both stop traffic and settle pending work', async t => {
  const { client, room, socket } = await joined(t);
  const engine = await createEngine({ host: {
    surface: {}, stop() {}, async close() {},
    setTimeout(cb, ms) { const id = setTimeout(cb, ms); return () => clearTimeout(id); }
  } });
  t.after(() => engine.dispose());
  const scene = engine.createScope();
  scene.use(client);
  const pending = room.sendCommand('buzz');
  scene.dispose();
  client.dispose();
  room.dispose();
  await assert.rejects(pending, hasCode('ROOM_DISPOSED'));
  assert.equal(socket.closed, true);
  assert.equal(room.state, 'disposed');
  assert.throws(() => room.on(RoomEvent.CHANGE, () => {}), hasCode('ROOM_DISPOSED'));
  await assert.rejects(client.joinRoom(join), hasCode('GAME_CLIENT_DISPOSED'));
});

test('malformed views and explicit ticket rejection fail closed without leaking credentials', async t => {
  for (const [message, code] of [
    [{ version: 1, type: 'error', error: 'INVALID_TICKET' }, 'INVALID_TICKET'],
    [{ ...snapshot, roomId: 'elsewhere' }, 'ROOM_INVALID_MESSAGE'],
    [{ ...snapshot, epoch: 3 }, 'ROOM_INVALID_MESSAGE'],
    [{ ...snapshot, seq: '18446744073709551616' }, 'ROOM_INVALID_MESSAGE'],
    [{ ...snapshot, version: 2 }, 'ROOM_INVALID_MESSAGE']
  ]) {
    const { client, connections } = setup(t);
    const promise = client.joinRoom(join);
    const [socket] = connections;
    socket.onopen();
    socket.receive(message);
    await assert.rejects(promise, hasCode(code));
    assert.equal(socket.closed, true);
    assert.equal(connections.length, 1);
  }
});

test('a missing handshake or lost receipt has a bounded lifetime', async t => {
  const { client, connections } = setup(t, { reconnectTimeoutMs: 25 });
  await assert.rejects(client.joinRoom(join), hasCode('ROOM_CONNECT_TIMEOUT'));
  assert.equal(connections[0].closed, true);
  const { room, socket } = await joined(t, {}, { commandTimeoutMs: 25 });
  await assert.rejects(room.sendCommand('buzz'), error =>
    hasCode('ROOM_RECEIPT_TIMEOUT')(error) && error.commandId === socket.packets[1].commandId);
  socket.bufferedAmount = 1024 * 1024;
  await assert.rejects(room.sendCommand('buzz'), hasCode('ROOM_SEND_QUEUE_FULL'));
  assert.equal(socket.packets.length, 2);
});

test('stale snapshots on reconnect cannot restore control or move a room backwards', async t => {
  const { room, connections } = await joined(t);
  room.disconnect();
  const pending = room.reconnect();
  connections[1].onopen();
  connections[1].receive({ ...snapshot, seq: '4' });
  await assert.rejects(pending, hasCode('ROOM_STALE_SNAPSHOT'));
  assert.equal(room.state, 'disconnected');
});

test('both join and command messages obey the host’s UTF-8 byte limit', async t => {
  const { client, connections } = setup(t);
  const oversized = '测'.repeat(5500);
  await assert.rejects(client.joinRoom({ ...join, ticket: oversized }), hasCode('ROOM_FRAME_TOO_LARGE'));
  assert.equal(connections.length, 0);
  const { room, socket } = await joined(t);
  await assert.rejects(room.sendCommand('answer', { text: oversized }), hasCode('ROOM_FRAME_TOO_LARGE'));
  assert.equal(socket.packets.length, 1);
});

test('a command takes its logical tick from the latest dribble view', async t => {
  const { client, connections } = setup(t);
  const ready = client.joinRoom({ ...join, game: 'dribble' });
  const [socket] = connections;
  socket.onopen();
  socket.receive({ ...snapshot, game: 'dribble', view: { tick: 37, actions: ['move'] } });
  const room = await ready;
  const command = room.sendCommand('move', { x: 1, y: -1 });
  const { commandId, turnOrTick, payload } = socket.packets[1];
  assert.equal(turnOrTick, '37');
  assert.deepEqual(payload, { x: 1, y: -1 });
  socket.receive({ version: 1, type: 'receipt', epoch: '1', seq: '42', accepted: true, commandId });
  assert.ok((await command).accepted);
});

test('a contradictory seat or invalid turn cannot be used as a command source', async t => {
  for (const view of [
    { round: 2, seat: 'spectator' }, { round: 2, game: 'dribble' },
    { round: -3 }, { round: 0.5 }, { round: '1' }, { round: 1, tick: 3 }
  ]) {
    const { socket, room } = await joined(t);
    socket.receive({ ...snapshot, view, epoch: '2' });
    assert.equal(room.state, 'disconnected');
  }
});

test('a failing transport close cannot strand a room or an outstanding command', async t => {
  for (const action of ['disconnect', 'failure', 'invalid']) {
    const { room, socket } = await joined(t);
    const cause = new Error('fixture close failed');
    const errors = [];
    room.on(RoomEvent.ERROR, event => { errors.push(event.payload); });
    socket.close = () => { throw cause; };
    const pending = room.sendCommand('buzz');
    if (action === 'disconnect') room.disconnect();
    if (action === 'failure') socket.onerror({});
    if (action === 'invalid') socket.receive({});
    await assert.rejects(pending, hasCode(action === 'invalid' ? 'ROOM_INVALID_MESSAGE' : 'ROOM_DISCONNECTED'));
    assert.equal(room.state, action === 'failure' ? 'reconnecting' : 'disconnected');
    assert.ok(errors.some(error => hasCode('ROOM_CLEANUP_FAILED')(error) && error.cause === cause));
    await assert.rejects(room.sendCommand('buzz'), hasCode('ROOM_DISCONNECTED'));
    assert.equal(socket.onmessage, null);
  }
});

test('a throwing close preserves join errors and explicit disposal still reports failures', async t => {
  const { client, connections } = setup(t);
  const ready = client.joinRoom(join);
  const cause = new Error('fixture close failed');
  connections[0].close = () => { throw cause; };
  connections[0].receive({ version: 1, type: 'error', error: 'INVALID_TICKET' });
  await assert.rejects(ready, hasCode('INVALID_TICKET'));
  const active = await joined(t);
  active.socket.close = () => { throw cause; };
  assert.throws(() => active.client.dispose(), error => hasCode('ROOM_CLEANUP_FAILED')(error) && error.cause === cause);
  assert.equal(active.room.state, 'disposed');
});
