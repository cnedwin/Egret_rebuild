// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test as nodeTest } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { openLobby, setup } from './lobby-fixture.mjs';

const test = process.env.EGS_TEST_LOBBY === '1' ? nodeTest : nodeTest.skip;

test('twelve invitations keep seats across login rotation and serialize the last two competitors',
  { timeout: 15000 }, async t => {
    const { post, sessions, login, recover } = await setup(t, 12);
    const create = { requestId: 'host' };
    const room = { playerCount: 12, minPlayers: 12, teamCount: 0 };
    const { roomId, joinCode, watchCode } = await post(sessions[0], 'create', create);
    const join = { requestId: 'join', code: joinCode };
    await post(sessions[1], 'join', { ...join, seat: 'p10' }, 400);
    await post(sessions[0], 'join', join, 403);
    const viewer = sessions[13];
    assert.equal((await post(viewer, 'watch', { requestId: 'watch', code: watchCode })).seat, 'spectator');
    await post(viewer, 'join', join, 403);
    for (let i = 1; i < 11; i++) {
      const result = await post(sessions[i], 'join', join);
      assert.deepEqual(result, { room, roomId, seat: 'p' + (i + 1), status: 'waiting' });
      assert.deepEqual(await post(sessions[i], 'join', join), result);
    }
    const last = await Promise.all(sessions.slice(11, 13).map(token => post(token, 'join', join, [200, 409])));
    assert.deepEqual(last.filter(Boolean), [{ room, roomId, seat: 'p12', status: 'matched' }]);
    await post(sessions[11 + last.findIndex(v => !v)], 'grant', { roomId }, 403);
    assert.equal((await post(sessions[11 + last.findIndex(Boolean)], 'grant', { roomId })).seat, 'p12');
    assert.equal((await post(sessions[0], 'create', create)).joinCode, undefined);
    const fresh = await login(9);
    assert.deepEqual(fresh.rooms, [{ room, roomId, seat: 'p10', status: 'matched' }]);
    await post(sessions[9], 'grant', { roomId }, 401);
    assert.equal((await post(fresh.session, 'grant', { roomId })).seat, 'p10');
    const { cloud, rooms } = await recover(9);
    assert.deepEqual(rooms, [{ roomId, seat: 'p10', status: 'matched' }]);
    assert.equal((await cloud.getRoomGrant(roomId)).seat, 'p10');
    await cloud.logout();
    assert.equal((await post(viewer, 'grant', { roomId })).seat, 'spectator');
  });

test('a pending sixteen-player queue replaces a withdrawn member without renumbering other seats',
  { timeout: 15000 }, async t => {
    const { post, sessions } = await setup(t, 16);
    const join = { requestId: 'match' };
    const first = await post(sessions[0], 'match', join);
    const room = { roomId: first.roomId };
    const match = i => post(sessions[i], 'match', join);
    assert.equal((await match(1)).seat, 'p2');
    assert.equal((await match(2)).seat, 'p3');
    await post(sessions[2], 'grant', room, 409);
    const withdrawn = await post(sessions[1], 'cancel', room);
    assert.equal(withdrawn.status, 'cancelled');
    assert.equal((await match(3)).seat, 'p2');
    assert.equal((await match(2)).seat, 'p3');
    assert.deepEqual(await match(1), withdrawn);
    await post(sessions[1], 'match', { requestId: 'again' }, 409);
    for (let i = 4; i <= 16; i++) assert.equal((await match(i)).seat, 'p' + i);
    assert.equal((await match(0)).status, 'matched');
    assert.equal((await post(sessions[16], 'grant', room)).seat, 'p16');
    assert.deepEqual(await post(sessions[1], 'cancel', room), withdrawn);
    await post(sessions[1], 'grant', room, 409);
    await post(sessions[0], 'cancel', room, 409);
    const next = { roomId: (await match(17)).roomId };
    assert.notEqual(next.roomId, first.roomId);
    assert.equal((await match(18)).seat, 'p2');
    const ownerLeft = await post(sessions[17], 'cancel', next);
    assert.equal(ownerLeft.status, 'cancelled');
    const replacement = await post(sessions[1], 'match', { requestId: 'again' });
    assert.equal(replacement.seat, 'p1');
    assert.equal(replacement.roomId, next.roomId);
    assert.deepEqual(await match(17), ownerLeft);
    assert.equal((await match(18)).seat, 'p2');
    await post(sessions[17], 'grant', next, 409);
  });

test('a full 5v5 queue exchanges ten grants and reports the team result to every member',
  { timeout: 30000 }, async t => {
    const { post, sessions, enter } = await setup(t, 10, true);
    const players = sessions.slice(0, 10);
    const matches = await Promise.all(players.map(token => post(token, 'match', { requestId: 'match' })));
    const { roomId } = matches[0];
    assert.ok(matches.every(row => row.roomId === roomId));
    assert.equal(new Set(matches.map(row => row.seat)).size, 10);
    const rooms = await Promise.all(players.map((token, i) => enter(token, roomId, matches[i].seat)));
    const seat = name => rooms.find(r => r.snapshot.seat === name);
    assert.ok((await seat('p1').sendCommand('start')).accepted);
    const scorer = seat('p10');
    for (let i = 0; i < 200 && scorer.snapshot.view.phase === 'waiting'; i++) await wait(10);
    assert.equal(scorer.snapshot.view.phase, 'playing');
    assert.equal(scorer.snapshot.view.teams.p10, 'teamB');
    for (let i = 0; i < 5; i++) {
      assert.ok((await scorer.sendCommand('buzz')).accepted);
      const view = scorer.snapshot.view;
      const sum = view.question.match(/\d+/g).map(Number).reduce((a, b) => a + b);
      assert.ok((await scorer.sendCommand('answer', { choice: view.choices.indexOf(sum) })).accepted);
    }
    const query = { roomId, matchId: scorer.snapshot.matchId };
    for (const token of players) {
      assert.deepEqual(await post(token, 'result', query), {
        ...query, phase: 'finished', winner: 'teamB', seq: scorer.snapshot.seq
      });
    }
  });

test('one lobby reserves distinct private layouts and matches only compatible rooms',
  { timeout: 20000 }, async t => {
    const { post, sessions: [a, b, c, d, e], enter } = await setup(t, 12);
    const four = { playerCount: 4, minPlayers: 2, teamCount: 2 };
    const six = { playerCount: 6 };
    for (const room of [null, {}, { playerCount: 13 }, { ...four, minPlayers: null },
      { ...four, playerCount: 5 }, { ...six, minPlayers: 7 }, { ...six, seat: 'p2' }]) {
      await post(a, 'create', { requestId: 'private', room }, 400);
    }
    const small = await post(a, 'create', { requestId: 'private', room: four });
    const large = await post(a, 'create', { requestId: 'private2', room: six });
    assert.deepEqual(small.room, four);
    assert.deepEqual(large.room, { ...six, minPlayers: 6, teamCount: 0 });
    await post(a, 'create', { requestId: 'private', room: six }, 409);
    assert.deepEqual(await post(a, 'create', { requestId: 'private', room: four }), small);
    await post(b, 'join', { requestId: 'join', code: small.joinCode });
    await post(c, 'watch', { requestId: 'watch', code: large.watchCode });
    const viewer = await enter(c, large.roomId, 'spectator');
    assert.equal(Object.keys(viewer.snapshot.view.scores).length, 6);
    const owner = await enter(a, small.roomId, 'p1');
    await enter(b, small.roomId, 'p2');
    assert.equal(Object.keys(owner.snapshot.view.scores).length, 4);
    assert.equal(owner.snapshot.view.teams.p2, 'teamB');
    assert.ok((await owner.sendCommand('start')).accepted);
    assert.deepEqual(owner.snapshot.view.bots, ['p3', 'p4']);
    const queue = (token, room) => post(token, 'match', { requestId: 'queue', room });
    const x = await queue(a, four);
    const y = await queue(b, { ...four, minPlayers: 3 });
    const z = await queue(c, { ...four, teamCount: 0 });
    assert.equal(new Set([x.roomId, y.roomId, z.roomId]).size, 3);
    assert.equal((await queue(d, four)).roomId, x.roomId);
    assert.equal((await queue(e, { playerCount: 4, minPlayers: 2 })).roomId, z.roomId);
  });

test('a twelve-seat quest accepts individual turns, restores p12 and reports a late winner',
  { timeout: 30000 }, async t => {
    const { post, sessions, enter, enterWithGrant, recover } = await setup(t, 12, false, 'quest');
    const [host] = sessions;
    const room = { playerCount: 12, teamCount: 2 };
    for (const route of ['create', 'match']) {
      await post(host, route, { requestId: 'island', room }, 400);
    }
    await post(host, 'createParty', { requestId: 'party' }, 400);
    const { roomId, joinCode, watchCode } = await post(host, 'create', { requestId: 'island' });
    const players = sessions.slice(0, 12);
    for (let i = 1; i < players.length; i++) {
      const joined = await post(players[i], 'join', { requestId: 'join', code: joinCode });
      assert.equal(joined.seat, 'p' + (i + 1));
    }
    const { cloud, rooms } = await recover(11);
    assert.deepEqual(rooms, [{ roomId, seat: 'p12', status: 'matched' }]);
    const grant = await cloud.getRoomGrant(roomId);
    assert.equal(grant.game, 'quest');
    assert.equal(grant.seat, 'p12');
    await post(sessions[11], 'grant', { roomId }, 401);
    const spectator = sessions[12];
    await post(spectator, 'watch', { requestId: 'watch', code: watchCode });
    const viewer = await enter(spectator, roomId, 'spectator');
    const clients = await Promise.all(players.map((token, i) => i === 11
      ? enterWithGrant(grant, roomId, 'p12')
      : enter(token, roomId, 'p' + (i + 1))));
    assert.ok((await clients[0].sendCommand('start')).accepted);
    for (const [i, client] of clients.entries()) {
      for (let n = 0; n < 200 && !client.snapshot.view.actions.includes('choose'); n++) await wait(10);
      const { view } = client.snapshot;
      assert.equal(view.turn, client.snapshot.seat);
      assert.ok(view.choices.length > 0);
      assert.deepEqual(viewer.snapshot.view.choices, []);
      // Rest at the lighthouse until the last seat sails for three points.
      assert.ok((await client.sendCommand('choose', { choice: i === 11 ? 0 : 1 })).accepted);
    }
    const { matchId, seq } = clients[11].snapshot;
    assert.deepEqual(await post(host, 'result', { roomId, matchId }),
      { roomId, matchId, seq, phase: 'finished', winner: 'p12' });
  });

test('dynamic lobbies refuse incompatible hosts and never pass grants for another game',
  { timeout: 15000 }, async t => {
    let game = 'dribble';
    const room = { playerCount: 4, minPlayers: 4, teamCount: 0 };
    let grantGame;
    const server = createServer(async (req, res) => {
      if (req.url === '/healthz') return res.end(JSON.stringify({ version: 1, game, room }));
      if (req.url !== '/v1/grants') return res.writeHead(404).end();
      let body = '';
      for await (const chunk of req) body += chunk;
      const { roomId, seat } = JSON.parse(body);
      res.end(JSON.stringify({ roomId, seat, game: grantGame, grant: 'fixture', expiresAt: 2000000000 }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const { port } = server.address();
    await openLobby(t, 4, port, { refuse: true });
    game = 'quest';
    room.teamCount = 2;
    await openLobby(t, 4, port, { refuse: true });
    room.teamCount = 0;
    for (const name of ['quest', 'buzzer']) {
      game = name;
      const { sessions: [host], post } = await openLobby(t, 4, port);
      const { roomId } = await post(host, 'create', { requestId: 'create' });
      grantGame = game === 'quest' ? 'buzzer' : 'quest';
      await post(host, 'grant', { roomId }, 502);
      grantGame = game;
      assert.equal((await post(host, 'grant', { roomId })).game, game);
    }
  });

test('the public cloud API completes an underfilled invitation, restores the result and starts a fresh room',
  { timeout: 30000 }, async t => {
    const { recover, enterWithGrant } = await setup(t, 8);
    const [owner, guest, observer, outsider] = await Promise.all(
      [0, 1, 2, 3].map(async i => (await recover(i)).cloud));
    const intent = { requestId: 'first', room: { playerCount: 8, minPlayers: 2 } };
    const created = await owner.createRoom(intent);
    const { roomId, joinCode, watchCode } = created;
    assert.deepEqual(await owner.createRoom(intent), created);
    await assert.rejects(owner.createRoom({ ...intent, room: { playerCount: 4 } }));
    const reference = { roomId };
    const joined = await guest.joinRoomByCode({ requestId: 'join', code: joinCode });
    assert.equal(joined.seat, 'p2');
    assert.equal(joined.joinCode, undefined);
    const watched = await observer.watchRoom({ requestId: 'watch', code: watchCode });
    assert.equal(watched.seat, 'spectator');
    const info = await guest.getRoomDetails(reference);
    assert.deepEqual(info, { roomId, seat: 'p2', status: 'waiting', admission: 'invitation',
      room: { ...intent.room, teamCount: 0 }, phase: 'admitted', canRequestGrant: true, canCancel: false });
    await assert.rejects(outsider.getRoomDetails(reference));
    const enter = async (cloud, seat) => enterWithGrant(await cloud.getRoomGrant(roomId), roomId, seat);
    const player = await enter(owner, 'p1');
    const spectator = await enter(observer, 'spectator');
    assert.deepEqual(spectator.snapshot.view.actions, []);
    assert.equal((await player.sendCommand('start')).accepted, false);
    const second = await enter(guest, 'p2');
    const query = { roomId, matchId: player.snapshot.matchId };
    assert.equal((await guest.getRoomResult(query)).phase, 'waiting');
    second.dispose();
    const returned = await enter(guest, 'p2');
    assert.equal(returned.snapshot.matchId, query.matchId);
    assert.ok((await player.sendCommand('start')).accepted);
    for (let i = 0; i < 5; i++) {
      assert.ok((await player.sendCommand('buzz')).accepted);
      const view = player.snapshot.view;
      const sum = view.question.match(/\d+/g).map(Number).reduce((x, y) => x + y);
      assert.ok((await player.sendCommand('answer', { choice: view.choices.indexOf(sum) })).accepted);
    }
    const final = await owner.getRoomResult(query);
    assert.equal(final.phase, 'finished');
    assert.equal(final.winner, 'p1');
    assert.deepEqual(await observer.getRoomResult(query), final);
    await assert.rejects(outsider.getRoomResult(query));
    await assert.rejects(guest.getRoomResult({ roomId, matchId: '0'.repeat(32) }));
    const { cloud, rooms } = await recover(0);
    assert.deepEqual(rooms, [{ roomId, seat: 'p1', status: 'waiting' }]);
    const details = await cloud.getRoomDetails(reference);
    assert.equal(details.phase, 'finished');
    assert.equal(details.canRequestGrant, false);
    assert.equal(details.matchId, query.matchId);
    assert.deepEqual(await cloud.getRoomResult(query), final);
    await assert.rejects(cloud.getRoomGrant(roomId));
    assert.notEqual((await cloud.createRoom({ requestId: 'again' })).roomId, roomId);
  });

test('public queue operations preserve seats across cancellation, refill and a last-seat race',
  { timeout: 30000 }, async t => {
    const { recover } = await setup(t, 8);
    const clients = await Promise.all(Array.from({ length: 10 }, async (_, i) => (await recover(i)).cloud));
    const intent = { requestId: 'queue', room: { playerCount: 8, minPlayers: 2 } };
    const match = i => clients[i].matchRoom(intent);
    const { roomId } = await match(0);
    const ref = { roomId };
    for (let i = 1; i < 7; i++) assert.equal((await match(i)).seat, 'p' + (i + 1));
    const waiting = await clients[0].getRoomDetails(ref);
    assert.equal(waiting.phase, 'queued');
    assert.ok(waiting.canCancel && !waiting.canRequestGrant);
    await assert.rejects(clients[0].getRoomGrant(roomId));
    const cancelled = await clients[1].cancelMatch(ref);
    assert.equal(cancelled.status, 'cancelled');
    assert.deepEqual(await clients[1].cancelMatch(ref), cancelled);
    assert.equal((await match(7)).seat, 'p2');
    const [last, withdrawal] = await Promise.allSettled([match(8), clients[2].cancelMatch(ref)]);
    assert.equal(last.status, 'fulfilled');
    assert.equal(last.value.roomId, roomId);
    if (withdrawal.status === 'fulfilled') {
      assert.equal(withdrawal.value.status, 'cancelled');
      assert.equal((await match(9)).roomId, roomId);
    } else {
      assert.equal((await clients[2].getRoomDetails(ref)).phase, 'admitted');
    }
    const full = await clients[0].getRoomDetails(ref);
    assert.equal(full.status, 'matched');
    assert.ok(full.canRequestGrant && !full.canCancel);
    assert.equal((await clients[1].getRoomDetails(ref)).phase, 'cancelled');
    await assert.rejects(clients[1].getRoomGrant(roomId));
    assert.equal((await clients[3].getRoomGrant(roomId)).seat, 'p4');
    assert.equal((await clients[7].getRoomGrant(roomId)).seat, 'p2');
  });

test('Quest validates a gateway limit before creating a room, queue entry or receipt',
  { timeout: 30000 }, async t => {
    const room = { playerCount: 8, minPlayers: 2, teamCount: 0 };
    const health = { version: 1, game: 'quest', room };
    const server = createServer((req, res) => {
      if (req.url === '/healthz') return res.end(JSON.stringify(health));
      res.writeHead(404).end();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const { port } = server.address();
    for (const limit of [null, '16', 0, 12, 136]) {
      health.fullRoundLimit = limit;
      await openLobby(t, 8, port, { refuse: true });
    }
    health.fullRoundLimit = 16;
    health.game = 'buzzer';
    await openLobby(t, 8, port, { refuse: true });
    health.game = 'quest';
    const { sessions: [owner, guest], post, login } = await openLobby(t, 8, port);
    const invalid = { playerCount: 5, minPlayers: 2 };
    for (const action of ['create', 'match']) {
      await post(owner, action, { requestId: action, room: invalid }, 400);
    }
    const restored = await login(0);
    assert.deepEqual(restored.rooms, []);
    const valid = { playerCount: 4, minPlayers: 3, teamCount: 0 };
    const created = await post(restored.session, 'create', { requestId: 'create', room: valid });
    assert.deepEqual(created.room, valid);
    const matched = await post(restored.session, 'match', { requestId: 'match', room: valid });
    assert.equal(matched.seat, 'p1');
    const next = await post(guest, 'match', { requestId: 'next', room: valid });
    assert.equal(next.roomId, matched.roomId);
    assert.equal(next.seat, 'p2');
    assert.deepEqual((await post(guest, 'create', { requestId: 'default' })).room, room);
  });
