// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test as nodeTest } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createGameClient, createGameTicketProvider } from '../client/index.mjs';
import { createGameCloud } from '../client/cloud.mjs';
import { binary, startService } from './support.mjs';

const test = process.env.EGS_TEST_LOBBY === '1' ? nodeTest : nodeTest.skip;
const lobby = join(dirname(binary), 'examples', process.platform === 'win32' ? 'lobby.exe' : 'lobby');
const proof = () => randomBytes(32).toString('hex');

async function launch(t, env, refuse = false) {
  const child = spawn(lobby, [], { stdio: ['ignore', 'pipe', refuse ? 'ignore' : 'inherit'],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } });
  const exit = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exit;
  });
  if (refuse) {
    assert.equal((await exit)[0], 1);
    return;
  }
  const [line] = await Promise.race([once(createInterface({ input: child.stdout }), 'line'),
    exit.then(() => { throw Error('Unexpected process exit'); })]);
  return JSON.parse(line).port;
}

async function setup(t, count, teams = false) {
  const { admin, url: gateway } = await startService(t, 'buzzer', proof(), {}, [
    '--players', String(count), ...(teams ? ['--teams', '2'] : [])
  ]);
  const port = new URL(gateway).port;
  const ids = Array.from({ length: count + 3 }, (_, i) => ({ playerId: 'user' + i, credential: proof() }));
  const env = { EGS_PORT: String(port), EGS_ADMIN_KEY: admin,
    EGS_LOBBY_IDENTITIES: JSON.stringify(ids), EGS_LOBBY_PLAYERS: String(count) };
  if (count === 12) await launch(t, { ...env, EGS_LOBBY_PLAYERS: '10' }, true);
  const lobbyPort = await launch(t, env);
  const url = 'http://127.0.0.1:' + lobbyPort + '/lobby/';
  async function post(token, route, body, expected = 200) {
    const res = await fetch(url + route, { method: 'POST',
      headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
    assert.ok([expected].flat().includes(res.status), route + ' ' + res.status);
    const text = await res.text();
    if (res.status !== 200) return assert.equal(text, '');
    assert.ok(!text.includes(admin) && !ids.some(id => text.includes(id.credential)));
    return JSON.parse(text);
  }
  const login = i => post(ids[i].credential, 'login', {});
  const sessions = await Promise.all(ids.map(async (_, i) => (await login(i)).session));
  async function enter(token, roomId, expected) {
    const grant = await post(token, 'grant', { roomId });
    assert.equal(grant.seat, expected);
    const getTicket = createGameTicketProvider({ ...grant, url: 'https://game.example.invalid/v1/session',
      async request(_, key, signal) {
        const r = await fetch('http://127.0.0.1:' + port + '/v1/session', {
          method: 'POST', headers: { authorization: 'Bearer ' + key }, signal
        });
        return { status: r.status, data: await r.json() };
      } });
    const client = createGameClient({ url: 'ws://127.0.0.1:' + port + '/v1/socket' });
    t.after(() => client.dispose());
    return client.joinRoom({ roomId, game: grant.game, getTicket });
  }
  async function recover(i) {
    const cloud = createGameCloud({ url: 'https://game.example.invalid/lobby', async request(endpoint, token, body, signal) {
      const action = new URL(endpoint).pathname.split('/').at(-1);
      const response = await fetch(url + action, { method: 'POST',
        headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(body), signal });
      return { status: response.status, data: response.ok ? await response.json() : undefined };
    } });
    t.after(() => cloud.dispose());
    const { rooms } = await cloud.login(ids[i].credential);
    return { cloud, rooms };
  }
  return { post, sessions, login, enter, recover };
}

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
