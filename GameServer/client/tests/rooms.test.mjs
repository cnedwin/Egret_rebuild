// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { EgretError } from '@egret/engine';
import { createGameCloud } from '../cloud.mjs';
import { createNativeGameCloud } from '../cloud-native.mjs';

const url = 'https://game.example.invalid/lobby';
const credential = 'a'.repeat(64), session = 'b'.repeat(32);
const login = { playerId: 'me', expiresAt: 100, rooms: [], session };
const ok = data => ({ status: 200, data });
const error = code => e => e instanceof EgretError && e.code === code && !e.cause
  && ![credential, session].some(secret => (String(e) + JSON.stringify(e)).includes(secret));
const invalid = error('INVALID_CLOUD_RESPONSE');
const intent = { requestId: 'open-1' };
const room = { playerCount: 8, minPlayers: 2, teamCount: 0 };
const invite = { joinCode: '123456ABCD', watchCode: '00000000FF', codeExpiresAt: 100 };
const join = { requestId: 'enter', code: invite.joinCode };
const watch = { requestId: 'see', code: invite.watchCode };
const table = { roomId: 'table' };
const host = { ...table, seat: 'p1', status: 'waiting' };
const queued = { roomId: 'queue', seat: 'p7', status: 'waiting', room };
const withdrawn = { roomId: 'queue', seat: 'p7', status: 'cancelled' };
const details = { ...host, admission: 'invitation', phase: 'admitted', canRequestGrant: true, canCancel: false };
const query = { ...table, matchId: 'round-1' };
const finished = { ...query, phase: 'finished', winner: 'p1', seq: '12' };
const grant = { ...table, game: 'buzzer', grant: 'grant', expiresAt: 99, seat: 'p1' };

async function client(t, respond, rooms = []) {
  const cloud = createGameCloud({ url, async request(path, bearer, body, signal) {
    if (path === url + '/login') return ok({ ...login, rooms });
    return respond(path, bearer, body, signal);
  } });
  t.after(() => cloud.dispose());
  await cloud.login(credential);
  return cloud;
}

test('login keeps legacy summaries only and rejects IDs containing the private session', async t => {
  let reply;
  const cloud = createGameCloud({ url, request: async () => ok(reply) });
  t.after(() => cloud.dispose());
  for (reply of [{ ...login, rooms: [{ ...host, seat: 'p16', room }] },
    { ...login, playerId: 'user_' + session },
    { ...login, rooms: [{ ...host, roomId: 'room_' + session }] }]) {
    await assert.rejects(cloud.login(credential), invalid);
  }
  reply = { ...login, rooms: [{ ...details, ...invite, room }] };
  assert.deepEqual((await cloud.login(credential)).rooms, [host]);
});

test('room methods send the exact action once and project only the authorized fields', async t => {
  const seen = [];
  let reply;
  const cloud = await client(t, (path, bearer, body) => {
    seen.push({ path, bearer, body });
    return ok(reply);
  });
  for (const name of ['create', 'match', 'join', 'watch', 'cancel', 'result', 'roomDetails', 'session']) {
    assert.equal(name in cloud, false);
  }
  const match = { requestId: 'queue', room };
  const key = { roomId: queued.roomId };
  const member = { roomId: 'other', status: 'waiting', seat: 'p2', room };
  const viewer = { roomId: 'observed', status: 'matched', seat: 'spectator' };
  const cases = [
    ['createRoom', 'create', intent, { ...host, ...invite }],
    ['createRoom', 'create', intent, { ...host, status: 'matched', watchCode: invite.watchCode, codeExpiresAt: 100 }],
    ['createRoom', 'create', intent, { ...host, status: 'matched' }],
    ['joinRoomByCode', 'join', join, member],
    ['watchRoom', 'watch', watch, viewer],
    ['matchRoom', 'match', match, queued],
    ['getRoomDetails', 'roomDetails', key, { ...queued, admission: 'queue', phase: 'queued',
      canCancel: true, canRequestGrant: false }],
    ['cancelMatch', 'cancel', key, withdrawn],
    ['cancelMatch', 'cancel', key, withdrawn],
    ['matchRoom', 'match', match, withdrawn],
    ['getRoomDetails', 'roomDetails', key, { ...withdrawn, admission: 'queue', phase: 'cancelled',
      canCancel: false, canRequestGrant: false }],
    ['getRoomDetails', 'roomDetails', table, { ...details, status: 'matched' }],
    ['getRoomResult', 'result', query, finished]
  ];
  for (const [method, action, body, data] of cases) {
    reply = data;
    const result = await cloud[method](body, new AbortController().signal);
    assert.deepEqual(result, data);
    assert.notEqual(result, data);
    assert.deepEqual(seen.splice(0), [{ path: url + '/' + action, bearer: session, body }]);
  }
});

test('honor host defaults, explicit settings, expired codes and both kinds of cancelled receipts', async t => {
  let reply;
  const cloud = await client(t, () => ok(reply));
  const small = { ...intent, room: { playerCount: 4 } };
  const layout = { playerCount: 4, minPlayers: 4, teamCount: 0 };
  reply = { ...host, room: layout };
  assert.deepEqual(await cloud.createRoom(small), reply);
  reply = { ...queued, status: 'cancelled' };
  assert.deepEqual(await cloud.matchRoom({ ...intent, room }), reply);
  reply = withdrawn;
  assert.deepEqual(await cloud.matchRoom({ ...intent, room }), reply);
  reply = { ...host, roomId: 'full', status: 'matched', room, watchCode: invite.watchCode, codeExpiresAt: 123 };
  assert.deepEqual(await cloud.matchRoom(intent), reply);
  reply = { ...host, roomId: 'team', room: { ...room, teamCount: 2 }, ...invite };
  assert.deepEqual(await cloud.createRoom({ ...intent, room: reply.room }), reply);
});

test('reject client claims, invalid layouts, codes and IDs without sending a request', async t => {
  let calls = 0;
  const cloud = await client(t, () => { calls++; });
  for (const bad of [null, {}, { playerCount: 1 }, { playerCount: 17 }, { playerCount: 2.5 },
    { ...room, minPlayers: 9 }, { ...room, minPlayers: null }, { ...room, minPlayers: 1 },
    { ...room, teamCount: 1 }, { playerCount: 2, teamCount: 2 }, { playerCount: 5, teamCount: 2 },
    { ...room, seat: 'p2' }, { get playerCount() { calls++; return 8; } }]) {
    for (const name of ['createRoom', 'matchRoom']) {
      await assert.rejects(cloud[name]({ ...intent, room: bad }), error('INVALID_CLOUD_REQUEST'));
    }
  }
  for (const [name, body] of [
    ['createRoom', {}], ['matchRoom', { requestId: 'a'.repeat(65) }], ['createRoom', { ...intent, seat: 'p1' }],
    ['joinRoomByCode', { ...join, watch: false }], ['watchRoom', { ...watch, code: '0'.repeat(16) }],
    ['joinRoomByCode', { ...join, code: 'ZZZZZZZZZZ' }], ['watchRoom', { code: invite.watchCode }],
    ['cancelMatch', { ...table, requestId: 'extra' }], ['getRoomDetails', { roomId: '../room' }],
    ['getRoomResult', { ...query, winner: 'p1' }], ['getRoomResult', table], ['getRoomResult', { ...table, matchId: '' }]
  ]) await assert.rejects(cloud[name](body), error('INVALID_CLOUD_REQUEST'));
  await assert.rejects(cloud.createRoom(intent, {}), error('INVALID_CLOUD_REQUEST'));
  assert.equal(calls, 0);
});

test('receipt validation keeps the original nested request independent of adapter and caller edits', async t => {
  const input = { ...intent, room: { ...room } };
  let body;
  const cloud = await client(t, async (_, key, envelope) => {
    body = envelope;
    envelope.room.minPlayers = 5;
    await Promise.resolve();
    return ok({ ...host, room: envelope.room });
  });
  const call = cloud.createRoom(input);
  assert.equal(input.room.minPlayers, 2);
  input.room.playerCount = 6;
  assert.equal(body.room.playerCount, 8);
  await assert.rejects(call, invalid);
});

test('reject inconsistent roles, code bundles, room settings and private reply data', async t => {
  let reply;
  const cloud = await client(t, () => ok(reply));
  for (const [method, input, data] of [
    ['createRoom', intent, { ...host, seat: 'p2' }],
    ['createRoom', intent, { ...host, status: 'cancelled' }],
    ['createRoom', intent, { ...host, joinCode: invite.joinCode }],
    ['createRoom', intent, { ...host, watchCode: invite.watchCode, codeExpiresAt: 100 }],
    ['createRoom', intent, { ...host, status: 'matched', watchCode: invite.watchCode }],
    ['createRoom', intent, { ...host, ...invite, codeExpiresAt: 0 }],
    ['createRoom', intent, { ...host, ...invite, status: 'matched' }],
    ['createRoom', intent, { ...host, ...invite, watchCode: invite.joinCode }],
    ['createRoom', intent, { ...host, ...invite, joinCode: 'bad' }],
    ['createRoom', { ...intent, room }, host],
    ['createRoom', { ...intent, room: { playerCount: 8 } }, { ...host, room }],
    ['createRoom', intent, { ...host, room: { playerCount: 8 } }],
    ['matchRoom', intent, { ...queued, seat: 'spectator' }],
    ['matchRoom', intent, { ...queued, seat: 'p9' }],
    ['matchRoom', intent, { ...host, ...invite }],
    ['matchRoom', { ...intent, room: { playerCount: 4 } }, withdrawn],
    ['cancelMatch', { roomId: queued.roomId }, { ...withdrawn, room }],
    ['matchRoom', intent, { ...queued, status: 'matched', watchCode: invite.watchCode, codeExpiresAt: 100 }],
    ['watchRoom', watch, host], ['watchRoom', watch, { ...host, seat: 'spectator', ...invite }],
    ['joinRoomByCode', join, host], ['joinRoomByCode', join, { ...host, seat: 'spectator' }],
    ['joinRoomByCode', join, { ...host, seat: 'p2', status: 'cancelled' }],
    ['cancelMatch', table, withdrawn], ['cancelMatch', table, host],
    ['cancelMatch', table, { ...host, status: 'cancelled', seat: 'spectator' }],
    ['createRoom', intent, { ...host, session }], ['createRoom', intent, { ...host, roomId: 'id_' + session }]
  ]) {
    reply = data;
    await assert.rejects(cloud[method](input), invalid, method);
  }
});

test('details separate allocation from permission to enter, withdraw or look up a final result', async t => {
  let reply;
  const cloud = await client(t, () => ok(reply));
  const done = { ...details, phase: 'finished', matchId: query.matchId, canRequestGrant: false };
  const full = { ...details, admission: 'queue', status: 'matched', seat: 'spectator', roomId: 'full', room };
  const waiting = { ...details, ...queued, admission: 'queue', phase: 'queued', canRequestGrant: false, canCancel: true };
  const cancelled = { ...waiting, ...withdrawn, phase: 'cancelled', canCancel: false };
  for (reply of [details, done, full, { ...full, phase: 'finished', matchId: 'end', canRequestGrant: false },
    waiting, cancelled]) {
    assert.deepEqual(await cloud.getRoomDetails({ roomId: reply.roomId }), reply);
  }
  for (reply of [
    { ...details, roomId: 'other' }, { ...details, admission: 'queue' }, { ...details, canRequestGrant: false },
    { ...details, canCancel: true }, { ...details, matchId: 'early' }, { ...details, phase: 'playing' },
    { ...details, phase: 'finished', canRequestGrant: false }, { ...done, canRequestGrant: true },
    { ...done, matchId: session }, { ...details, ...invite }, { ...details, session },
    { ...details, room: { ...room, teamCount: 3 } }, { ...details, roomId: 'unknown', seat: 'p9', room },
    { ...waiting, admission: 'invitation' }, { ...waiting, status: 'matched' },
    { ...waiting, roomId: 'unknown', seat: 'spectator' },
    { ...waiting, canCancel: false }, { ...waiting, canRequestGrant: true },
    { ...cancelled, status: 'waiting' }, { ...cancelled, canCancel: true }, { ...cancelled, matchId: 'late' }
  ]) {
    await assert.rejects(cloud.getRoomDetails(reply.roomId === 'other' ? table : { roomId: reply.roomId }), invalid);
  }
});

test('only a matching server projection returns an unsigned decimal sequence and a phase-appropriate winner', async t => {
  let reply;
  const cloud = await client(t, () => ok(reply));
  for (const phase of ['waiting', 'playing']) {
    reply = { ...query, phase, winner: null, seq: '0' };
    assert.deepEqual(await cloud.getRoomResult(query), reply);
  }
  for (const winner of ['team', 'teamA', 'teamB', ...Array.from({ length: 16 }, (_, i) => 'p' + (i + 1))]) {
    reply = { ...finished, seq: '18446744073709551615', winner };
    assert.deepEqual(await cloud.getRoomResult(query), reply);
  }
  for (const patch of [
    { roomId: 'wrong' }, { matchId: 'wrong' }, { phase: 'waiting' }, { phase: 'playing' }, { phase: 'cancelled' },
    { winner: null }, { winner: 'spectator' }, { winner: 'teamC' }, { winner: 'p0' }, { winner: 'p17' },
    { session }, ...[0, '01', '-1', '1e1', '18446744073709551616'].map(seq => ({ seq }))
  ]) {
    reply = { ...finished, ...patch };
    await assert.rejects(cloud.getRoomResult(query), invalid);
  }
});

test('login, party, grant, details and out-of-order room receipts agree on one immutable seat', async t => {
  const pending = Promise.withResolvers();
  let reply;
  const cloud = await client(t, path => path.endsWith('/match') ? pending.promise : ok(reply), [host]);
  reply = { ...details, seat: 'p2' };
  await assert.rejects(cloud.getRoomDetails(table), invalid);
  const late = cloud.matchRoom(intent);
  reply = { ...details, ...queued, admission: 'queue', status: 'matched' };
  const row = await cloud.getRoomDetails({ roomId: queued.roomId });
  row.seat = 'p2';
  pending.resolve(ok({ ...queued, seat: 'p2' }));
  await assert.rejects(late, invalid);
  reply = { partyId: 'd'.repeat(32), size: 4, expiresAt: 100, leader: false, roomId: queued.roomId,
    status: 'matched', seat: 'p4', room: { playerCount: 8, minPlayers: 8, teamCount: 2 } };
  await assert.rejects(cloud.partyStatus({}), invalid);
  reply = { ...grant, roomId: queued.roomId, seat: 'p7' };
  assert.deepEqual(await cloud.getRoomGrant(queued.roomId), reply);
  reply = { ...grant, roomId: 'view', seat: 'spectator' };
  assert.deepEqual(await cloud.getRoomGrant('view'), reply);
  reply = { ...details, roomId: 'view' };
  await assert.rejects(cloud.getRoomDetails({ roomId: 'view' }), invalid);
  reply = { ...host, roomId: 'second', ...invite };
  await cloud.createRoom(intent);
  reply = { ...grant, roomId: 'second', seat: 'spectator' };
  await assert.rejects(cloud.getRoomGrant('second'), invalid);
  reply = { ...grant, grant: 'prefix.' + session };
  await assert.rejects(cloud.getRoomGrant(table.roomId), invalid);
});

test('missing room capabilities, denials and conflicts do not retry or retire the current session', async t => {
  let calls = 0, status = 404;
  const cloud = await client(t, () => { calls++; return { status, data: { session } }; });
  for (const [name, input] of [
    ['createRoom', intent], ['matchRoom', intent], ['joinRoomByCode', join], ['watchRoom', watch],
    ['getRoomDetails', table], ['getRoomResult', query], ['cancelMatch', table]
  ]) await assert.rejects(cloud[name](input), error('CLOUD_NOT_FOUND'));
  assert.equal(calls, 7);
  for (const [http, code] of [[400, 'INVALID_CLOUD_REQUEST'], [403, 'CLOUD_FORBIDDEN'], [409, 'CLOUD_CONFLICT'],
    [429, 'CLOUD_BUSY'], [503, 'CLOUD_UNAVAILABLE'], [401, 'CLOUD_UNAUTHORIZED']]) {
    status = http;
    await assert.rejects(cloud.getRoomResult(query), error(code));
  }
  await assert.rejects(cloud.matchRoom(intent), error('CLOUD_UNAUTHORIZED'));
  assert.equal(calls, 13);
});

test('abort before dispatch, abort in flight and logout discard late room replies', async t => {
  const held = Promise.withResolvers();
  const signals = [];
  const cloud = await client(t, (path, bearer, body, signal) => {
    if (path === url + '/logout') return ok({ ok: true });
    signals.push(signal);
    return held.promise;
  });
  await assert.rejects(cloud.matchRoom(intent, AbortSignal.abort()), error('CLOUD_CANCELLED'));
  assert.equal(signals.length, 0);
  const controller = new AbortController();
  const first = cloud.createRoom(intent, controller.signal);
  const second = cloud.cancelMatch(table);
  controller.abort();
  await assert.rejects(first, error('CLOUD_CANCELLED'));
  assert.deepEqual(signals.map(s => s.aborted), [true, false]);
  const retiring = assert.rejects(second, error('CLOUD_CANCELLED'));
  await cloud.logout();
  await retiring;
  assert.equal(signals[1].aborted, true);
  held.resolve(ok(host));
  await assert.rejects(cloud.getRoomDetails(table), error('CLOUD_UNAUTHORIZED'));
  assert.equal(signals.length, 2);
});

test('an old account cannot seed a seat in the replacement session even if the adapter ignores abort', async t => {
  const held = Promise.withResolvers();
  const fresh = 'f'.repeat(32);
  const cloud = await client(t, (path, bearer) => {
    if (path.endsWith('/claimLogin')) return ok({ ...login, playerId: 'other', session: fresh });
    if (bearer === fresh) return ok({ ...details, seat: 'spectator' });
    return held.promise;
  });
  const pending = assert.rejects(cloud.createRoom(intent), error('CLOUD_CANCELLED'));
  await cloud.claimLogin(credential);
  held.resolve(ok(host));
  await pending;
  assert.equal((await cloud.getRoomDetails(table)).seat, 'spectator');
});

test('the native adapter forwards room requests through the same private session and cancellation path', async t => {
  const calls = [];
  const cloud = createNativeGameCloud({ async request(path, { bytes, headers, signal }) {
    calls.push({ path, headers, body: JSON.parse(Buffer.from(bytes)), signal });
    if (path.endsWith('/roomDetails')) return new Promise(() => {});
    return { status: 200, bytes: Buffer.from(JSON.stringify(path.endsWith('/login') ? login : queued)) };
  } }, { url });
  t.after(() => cloud.dispose());
  await cloud.login(credential);
  const input = { ...intent, room };
  assert.deepEqual(await cloud.matchRoom(input), queued);
  assert.equal(calls[1].path, url + '/match');
  assert.deepEqual(calls[1].body, input);
  assert.deepEqual(calls[1].headers, { authorization: 'Bearer ' + session });
  const controller = new AbortController();
  const pending = cloud.getRoomDetails({ roomId: queued.roomId }, controller.signal);
  controller.abort();
  await assert.rejects(pending, error('CLOUD_CANCELLED'));
  assert.equal(calls[2].signal.aborted, true);
});

test('a result respects the private layout learned from login or admission', async t => {
  const pair = { ...room, playerCount: 2 };
  const teams = { ...room, teamCount: 2 };
  let reply;
  const cloud = await client(t, () => ok(reply), [{ ...host, room: pair }]);
  for (const winner of ['p3', 'p16', 'team', 'teamA']) {
    reply = { ...finished, winner };
    await assert.rejects(cloud.getRoomResult(query), invalid);
  }
  reply = { ...finished, winner: 'p2' };
  assert.deepEqual(await cloud.getRoomResult(query), reply);
  reply = { ...details, room };
  await assert.rejects(cloud.getRoomDetails(table), invalid);
  reply = { ...host, roomId: 'teams', room: teams };
  const created = await cloud.createRoom(intent);
  created.room.teamCount = 0;
  const teamQuery = { ...query, roomId: 'teams' };
  reply = { ...finished, ...teamQuery };
  await assert.rejects(cloud.getRoomResult(teamQuery), invalid);
  reply = { ...reply, winner: 'teamB' };
  assert.deepEqual(await cloud.getRoomResult(teamQuery), reply);
});
