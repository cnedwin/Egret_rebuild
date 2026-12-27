// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, EgretError, Sprite } from '@egret/engine';
import { GameRoom, RoomEvent } from '../index.mjs';
import { joinGameRoom } from '../scene.mjs';

const hasCode = code => error => error instanceof EgretError && error.code === code;
const invitation = { game: 'dribble', roomId: 'court', ticket: 'fixture' };

class Socket {
  bufferedAmount = 0;
  closed = 0;
  sent = [];
  send(bytes) { this.sent.push(JSON.parse(bytes)); }
  close() { this.closed++; }
  view(tick, x, epoch = '1') {
    this.onmessage?.({ data: JSON.stringify({
      version: 1, type: 'view', roomId: 'court', matchId: 'match', game: 'dribble',
      seat: 'p1', epoch, seq: String(tick + 1), view: { tick, ball: { x, y: 50 } }
    }) });
  }
}

async function fixture(t) {
  const engine = await createEngine({ host: {
    surface: {}, stop() {}, async close() {},
    setTimeout(cb, ms) { const id = setTimeout(cb, ms); return () => clearTimeout(id); }
  } });
  t.after(() => engine.dispose());
  const scope = engine.createScope();
  const ball = scope.use(new Sprite());
  const updates = [];
  const sockets = [];
  const scene = { scope, invalidate() { assert.equal(this, scene); updates.push(ball.x); } };
  const options = {
    ...invitation,
    url: 'ws://127.0.0.1:8787/v1/socket',
    createSocket() {
      const socket = new Socket();
      sockets.push(socket);
      return socket;
    },
    draw(view, room) {
      assert.ok(room instanceof GameRoom);
      assert.equal(view, room.snapshot.view);
      assert.ok(Object.isFrozen(view.ball));
      if (view.ball.x === ball.x) return false;
      ball.x = view.ball.x;
    }
  };
  return { scene, scope, options, sockets, updates };
}

test('Egret scene draws the first projection and subsequent changes, including after reconnect', async t => {
  const { scene, scope, options, sockets, updates } = await fixture(t);
  const joining = joinGameRoom(scene, options);
  const [socket] = sockets;
  socket.onopen();
  assert.deepEqual(socket.sent, [{ version: 1, type: 'join', ...invitation }]);
  socket.view(0, 10);
  const room = await joining;
  assert.deepEqual(updates, [10]);
  socket.view(1, 20);
  socket.view(1, 90);
  socket.view(2, 20);
  assert.deepEqual(updates, [10, 20]);
  assert.equal(room.snapshot.view.tick, 2);
  room.disconnect();
  const restored = room.reconnect();
  sockets[1].onopen();
  sockets[1].view(3, 30, '2');
  await restored;
  assert.deepEqual(updates, [10, 20, 30]);
  const command = room.sendCommand('move', { x: 1, y: 0 });
  scope.dispose();
  await assert.rejects(command, hasCode('ROOM_DISPOSED'));
  assert.equal(room.state, 'disposed');
  assert.equal(sockets[1].onmessage, null);
  assert.deepEqual(sockets.map(s => s.closed), [1, 1]);
  sockets[1].view(4, 40, '2');
  assert.deepEqual(updates, [10, 20, 30]);
});

test('a join rejects when the first socket closes before the scene can draw', async t => {
  const { scene, scope, options, sockets, updates } = await fixture(t);
  const before = scope.size;
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  sockets[0].onclose({});
  await assert.rejects(joining, hasCode('ROOM_DISCONNECTED'));
  assert.deepEqual(updates, []);
  assert.equal(scope.size, before);
  assert.equal(sockets[0].closed, 1);
});

test('a queued loss between joining and the scene handoff prevents the first paint', async t => {
  const { scene, scope, options, sockets, updates } = await fixture(t);
  const before = scope.size;
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  queueMicrotask(() => sockets[0].onclose({}));
  await assert.rejects(joining, hasCode('ROOM_DISCONNECTED'));
  assert.deepEqual(updates, []);
  assert.equal(scope.size, before);
  assert.equal(sockets[0].closed, 1);
});

for (const [action, code] of [['disconnect', 'ROOM_DISCONNECTED'], ['pause', 'ROOM_PAUSED']]) {
  test('the first paint cannot return a room after ' + action, async t => {
    const { scene, scope, options, sockets } = await fixture(t);
    const before = scope.size;
    const joining = joinGameRoom(scene, { ...options, draw(view, room) { room[action](); } });
    sockets[0].view(0, 10);
    await assert.rejects(joining, hasCode(code));
    assert.equal(scope.size, before);
    assert.equal(sockets[0].closed, 1);
  });
}

test('resume rejects when the first redraw fails and releases the room', async t => {
  const { scene, scope, options, sockets } = await fixture(t);
  const before = scope.size;
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  const room = await joining;
  const errors = [];
  room.on(RoomEvent.ERROR, event => { errors.push(event.payload.code); });
  scene.invalidate = () => { throw new Error('redraw failed'); };
  room.pause();
  const resumed = room.resume();
  assert.equal(room.resume(), resumed);
  sockets[1].view(1, 20);
  await assert.rejects(resumed, hasCode('ROOM_DISPOSED'));
  assert.deepEqual(errors, ['ROOM_DRAW_FAILED']);
  assert.equal(scope.size, before);
  assert.deepEqual(sockets.map(socket => socket.closed), [1, 1]);
});

test('a reconnect rejects when the ready listener pauses before redraw', async t => {
  const { scene, options, sockets, updates } = await fixture(t);
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  const room = await joining;
  room.on(RoomEvent.STATE_CHANGE, event => {
    if (event.payload === 'ready') room.pause();
  });
  room.disconnect();
  const restored = room.reconnect();
  sockets[1].view(1, 20);
  await assert.rejects(restored, hasCode('ROOM_PAUSED'));
  assert.equal(room.state, 'paused');
  assert.deepEqual(updates, [10]);
});

test('a ready listener can replace a socket without dispatching the retired view', async t => {
  const { scene, options, sockets } = await fixture(t);
  const draws = [], changes = [];
  const joining = joinGameRoom(scene, { ...options, draw(view) { draws.push(view.tick); } });
  sockets[0].view(0, 10);
  const room = await joining;
  let replacement;
  room.on(RoomEvent.CHANGE, event => changes.push(event.payload.view.tick));
  room.on(RoomEvent.STATE_CHANGE, event => {
    if (event.payload !== 'ready' || room.snapshot.view.tick !== 1) return;
    room.disconnect();
    replacement = room.reconnect();
    sockets[2].view(2, 30);
  });
  room.disconnect();
  const first = room.reconnect();
  sockets[1].view(1, 20);
  await assert.rejects(first, hasCode('ROOM_DISCONNECTED'));
  await replacement;
  assert.deepEqual(draws, [0, 2]);
  assert.deepEqual(changes, [2]);
});

test('a reconnect cannot report success from a replacement socket in the same turn', async t => {
  const { scene, options, sockets } = await fixture(t);
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  const room = await joining;
  room.disconnect();
  const first = room.reconnect();
  sockets[1].view(1, 20);
  room.disconnect();
  const replacement = room.reconnect();
  sockets[2].view(2, 30);
  await assert.rejects(first, hasCode('ROOM_DISCONNECTED'));
  await replacement;
  assert.equal(room.state, 'ready');
  assert.equal(room.snapshot.view.tick, 2);
  assert.deepEqual(sockets.map(socket => socket.closed), [1, 1, 0]);
});

test('a plain scene can dispose one binding without stopping the other', async t => {
  const { scope, options, sockets } = await fixture(t);
  const values = [];
  const attach = () => joinGameRoom({ scope }, { ...options, draw(view) { values.push(view.tick); } });
  const before = scope.size;
  const first = attach();
  const second = attach();
  sockets[0].view(1, 10);
  sockets[1].view(2, 20);
  const [a, b] = await Promise.all([first, second]);
  assert.equal(scope.size, before + 2);
  a.dispose();
  a.dispose();
  assert.equal(scope.size, before + 1);
  sockets[0].view(3, 30);
  sockets[1].view(4, 40);
  assert.deepEqual(values, [1, 2, 4]);
  assert.equal(b.state, 'ready');
  b.dispose();
  assert.equal(scope.size, before);
  scope.dispose();
  assert.deepEqual(sockets.map(s => s.closed), [1, 1]);
});

test('scope closure during join or between the first frame and promise continuation never paints', async t => {
  for (const delivered of [true, false]) {
    const { scene, scope, options, sockets, updates } = await fixture(t);
    const joining = joinGameRoom(scene, options);
    if (delivered) sockets[0].view(0, 10);
    scope.dispose();
    await assert.rejects(joining, hasCode('ROOM_DISPOSED'));
    sockets[0].view(1, 20);
    assert.deepEqual(updates, []);
    assert.equal(sockets[0].closed, 1);
    await assert.rejects(joinGameRoom(scene, options), hasCode('SCOPE_CLOSED'));
    assert.equal(sockets.length, 1);
  }
});

test('reentrant scope disposal inside a socket factory closes the returned transport', async t => {
  for (const reconnect of [false, true]) {
    const { scene, scope, options, sockets } = await fixture(t);
    const create = options.createSocket;
    options.createSocket = () => {
      if (!reconnect || sockets.length) scope.dispose();
      return create();
    };
    const joining = joinGameRoom(scene, options);
    if (reconnect) {
      sockets[0].view(0, 10);
      const room = await joining;
      room.disconnect();
      await assert.rejects(room.reconnect(), hasCode('ROOM_DISPOSED'));
      assert.equal(room.state, 'disposed');
    } else await assert.rejects(joining, hasCode('ROOM_DISPOSED'));
    assert.equal(sockets.at(-1).closed, 1);
    assert.equal(sockets.at(-1).onmessage, undefined);
  }
});

test('a socket factory cannot overwrite a newer connection with an abandoned attempt', async t => {
  const { scene, options, sockets, updates } = await fixture(t);
  const create = options.createSocket;
  let replacement;
  options.createSocket = () => {
    const socket = create();
    if (sockets.length === 2) {
      room.disconnect();
      replacement = room.reconnect();
    }
    return socket;
  };
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  const room = await joining;
  room.disconnect();
  await assert.rejects(room.reconnect(), hasCode('ROOM_DISCONNECTED'));
  assert.equal(sockets[1].closed, 1);
  sockets[1].view(9, 90);
  sockets[2].view(2, 20);
  await replacement;
  assert.equal(room.state, 'ready');
  assert.deepEqual(updates, [10, 20]);
});

test('invalid callbacks and failed joins leave no live socket or listener', async t => {
  const { scene, options, sockets } = await fixture(t);
  const before = scene.scope.size;
  await assert.rejects(joinGameRoom(scene, { ...options, ticket: '' }), hasCode('INVALID_JOIN'));
  assert.equal(scene.scope.size, before);
  await assert.rejects(joinGameRoom(scene, { ...options, draw: null }), hasCode('INVALID_GAME_SCENE'));
  await assert.rejects(joinGameRoom({}, options), hasCode('INVALID_GAME_SCENE'));
  await assert.rejects(joinGameRoom({ ...scene, invalidate: 4 }, options), hasCode('INVALID_GAME_SCENE'));
  assert.equal(sockets.length, 0);
  const joining = joinGameRoom(scene, options);
  sockets[0].onmessage({ data: JSON.stringify({ version: 1, type: 'error', error: 'INVALID_TICKET' }) });
  await assert.rejects(joining, hasCode('INVALID_TICKET'));
  assert.equal(scene.scope.size, before);
  assert.equal(sockets[0].closed, 1);
});

test('first draw rejects on disposal, synchronous failure or an async event handler', async t => {
  const cause = new Error('fixture failure');
  const cases = [
    [(_view, room) => room.dispose(), hasCode('ROOM_DISPOSED')],
    [() => { throw cause; }, error => hasCode('ROOM_DRAW_FAILED')(error) && error.cause === cause],
    [async () => { throw cause; }, error => hasCode('ROOM_DRAW_FAILED')(error) && hasCode('ASYNC_EVENT_HANDLER')(error.cause)]
  ];
  for (const [draw, expected] of cases) {
    const { scene, options, sockets, updates } = await fixture(t);
    const before = scene.scope.size;
    const joining = joinGameRoom(scene, { ...options, draw });
    sockets[0].view(0, 10);
    await assert.rejects(joining, expected);
    assert.equal(scene.scope.size, before);
    assert.deepEqual(updates, []);
    assert.equal(sockets[0].closed, 1);
  }
});

test('a later draw failure reaches RoomEvent.ERROR and ends only this room', async t => {
  const { scene, scope, options, sockets } = await fixture(t);
  const before = scope.size;
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  const room = await joining;
  const cause = new Error('invalidation failed');
  scene.invalidate = () => { throw cause; };
  const errors = [];
  room.on(RoomEvent.ERROR, event => { errors.push(event.payload); });
  sockets[0].view(1, 20);
  assert.equal(errors.length, 1);
  assert.ok(hasCode('ROOM_DRAW_FAILED')(errors[0]));
  assert.equal(errors[0].cause, cause);
  assert.equal(room.state, 'disposed');
  assert.equal(sockets[0].closed, 1);
  assert.equal(scope.state, 'open');
  assert.equal(scope.size, before);
});

test('a throwing socket close still releases the scene client and outstanding commands', async t => {
  const { scene, scope, options, sockets } = await fixture(t);
  const before = scope.size;
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  const room = await joining;
  const pending = room.sendCommand('move', { x: 1, y: 0 });
  const cause = new Error('fixture close');
  sockets[0].close = () => { throw cause; };
  assert.throws(() => room.dispose(), error => error === cause);
  await assert.rejects(pending, hasCode('ROOM_DISPOSED'));
  assert.equal(scope.size, before);
  assert.equal(sockets[0].onmessage, null);
  room.dispose();
});

test('listener cleanup failure still releases the room from its scene', async t => {
  const { scene, scope, options, sockets } = await fixture(t);
  const before = scope.size;
  const joining = joinGameRoom(scene, options);
  sockets[0].view(0, 10);
  const room = await joining;
  const cause = new Error('fixture unsubscribe');
  const signal = {
    aborted: false, reason: undefined, addEventListener() {},
    removeEventListener() { throw cause; }
  };
  room.on(RoomEvent.CHANGE, () => {}, { signal });
  assert.throws(() => room.dispose(), error => hasCode('EVENT_LISTENER_CLEANUP_FAILED')(error) && error.cause === cause);
  room.dispose();
  assert.equal(scope.size, before);
  assert.equal(sockets[0].closed, 1);
});

test('asynchronous invalidation fails the first draw and releases the transport', async t => {
  const { scope, options, sockets } = await fixture(t);
  const joining = joinGameRoom({ scope, async invalidate() {} }, options);
  sockets[0].view(0, 10);
  await assert.rejects(joining, error => hasCode('ROOM_DRAW_FAILED')(error) && hasCode('ASYNC_EVENT_HANDLER')(error.cause));
  assert.equal(sockets[0].closed, 1);
});
