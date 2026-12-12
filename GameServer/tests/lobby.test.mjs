// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test as nodeTest } from 'node:test';
import { binary, startService } from './support.mjs';
import { createGameClient, createGameTicketProvider } from '../client/index.mjs';

const test = process.env.EGS_TEST_LOBBY === '1' ? nodeTest : nodeTest.skip;
const lobby = join(dirname(binary), 'examples', process.platform === 'win32' ? 'lobby.exe' : 'lobby');
const proof = () => randomBytes(32).toString('hex');

async function start(t, upstream, otherProof, { players, accounts = 4 } = {}) {
  const flags = players ? ['--players', String(players)] : [];
  const egs = upstream ?? await startService(t, 'buzzer', undefined, {}, flags);
  const names = ['alice', 'bob', 'cam', 'dan'];
  const identities = Array.from({ length: accounts }, (_, i) => ({
    playerId: names[i] ?? 'user' + i, credential: proof()
  }));
  if (otherProof) identities[0].deviceCredentials = [otherProof];
  const child = spawn(lobby, [], { stdio: ['ignore', 'pipe', 'inherit'], env: {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_ADMIN_KEY: egs.admin,
    ...(players ? { EGS_LOBBY_PLAYERS: String(players) } : {}),
    EGS_LOBBY_IDENTITIES: JSON.stringify(identities), EGS_PORT: new URL(egs.url).port,
  } });
  const exit = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exit;
  });
  const [line] = await Promise.race([once(createInterface({ input: child.stdout }), 'line'),
    exit.then(() => { throw Error('Lobby failed to start'); })]);
  assert.deepEqual(Object.keys(JSON.parse(line)), ['port']);
  const base = 'http://127.0.0.1:' + JSON.parse(line).port + '/lobby/';
  async function post(token, route, data = {}, expected = 200) {
    const res = await fetch(base + route, {
      method: 'POST', headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(data)
    });
    if (Array.isArray(expected)) assert.ok(expected.includes(res.status), route + ' ' + res.status);
    else assert.equal(res.status, expected, route);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.text();
    assert.ok(!body.includes(egs.admin) && !identities.some(id => body.includes(id.credential)));
    if (otherProof) assert.ok(!body.includes(otherProof));
    if (res.status !== 200) return assert.equal(body, '');
    const parsed = JSON.parse(body);
    if (route !== 'grant') assert.ok(!body.includes('"grant"'));
    return parsed;
  }
  async function login(index) {
    const id = identities[index];
    const session = await post(id.credential, 'login');
    assert.equal(session.playerId, id.playerId);
    return session.session;
  }
  async function enter(token, roomId, seat) {
    const login = await post(token, 'grant', { roomId });
    assert.deepEqual(Object.keys(login).sort(), ['expiresAt', 'game', 'grant', 'roomId', 'seat']);
    assert.equal(login.seat, seat);
    const getTicket = createGameTicketProvider({
      ...login, url: 'https://game.example.invalid/v1/session',
      async request(_, grant, signal) {
        const response = await fetch(egs.url + '/v1/session', {
          method: 'POST', headers: { authorization: 'Bearer ' + grant }, signal
        });
        return { status: response.status, data: await response.json() };
      }
    });
    const client = createGameClient({ url: egs.url.replace('http:', 'ws:') + '/v1/socket' });
    t.after(() => client.dispose());
    const room = await client.joinRoom({ roomId, game: egs.game, getTicket });
    assert.equal(room.snapshot.seat, seat);
    return room;
  }
  const sessions = await Promise.all(identities.map((_, i) => login(i)));
  return { post, login, enter, sessions, egs };
}

test('a second device takes over one lobby identity without enabling storage', { timeout: 10000 }, async t => {
  const device = proof();
  const { post, sessions: [first, other] } = await start(t, undefined, device);
  await post(first, 'linkDevice', {}, 404);
  await post(first, 'devices', {}, 404);
  await post(first, 'claimDevice', {}, 404);
  const { roomId } = await post(first, 'create', { requestId: 'continue' });
  const next = await post(device, 'login');
  assert.equal(next.playerId, 'alice');
  assert.equal(next.rooms[0].roomId, roomId);
  await post(first, 'grant', { roomId }, 401);
  await post(other, 'grant', { roomId }, 403);
  assert.equal((await post(next.session, 'grant', { roomId })).seat, 'p1');
  await post(next.session, 'readSave', { slot: 0 }, 404);
  await post(next.session, 'writeSave', { slot: 0, version: '0', data: {} }, 404);
  await post(next.session, 'logout', { playerId: 'bob' }, 400);
  assert.deepEqual(await post(next.session, 'logout'), { ok: true });
  await post(next.session, 'grant', { roomId }, 401);
  await post(next.session, 'logout', {}, 401);
  assert.ok((await post(other, 'create', { requestId: 'unrelated' })).roomId);
});

test('invalid account aliases and partial cloud configuration fail before listening', () => {
  const admin = proof(), credential = proof(), alias = proof();
  const alice = { playerId: 'alice', credential, deviceCredentials: [alias] };
  const basic = { playerId: 'alice', credential };
  const db = 'postgresql://127.0.0.1:1/unused';
  for (const [accounts, config] of [
    [[alice, { playerId: 'bob', credential: alias }]],
    [[alice, { playerId: alias, credential: proof() }]],
    [[{ ...alice, deviceCredentials: [credential] }]],
    [[{ ...alice, deviceCredentials: [admin] }]],
    [[{ ...alice, deviceCredentials: Array.from({ length: 8 }, proof) }]],
    [[basic], { EGS_LOBBY_NAMESPACE: 'demo' }],
    [[basic], { EGS_LOBBY_DATABASE_URL: db }]
  ]) {
    const result = spawnSync(lobby, [], { timeout: 2500, encoding: 'utf8', env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_ADMIN_KEY: admin,
      EGS_PORT: '1', EGS_LOBBY_IDENTITIES: JSON.stringify(accounts), ...config
    } });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    for (const value of [admin, alias, credential, db]) assert.ok(!result.stderr.includes(value));
  }
});

async function win(player) {
  for (let i = 0; i < 5; i++) {
    assert.ok((await player.sendCommand('buzz')).accepted);
    const view = player.snapshot.view;
    const sum = view.question.match(/\d+/g).map(Number).reduce((x, y) => x + y);
    assert.ok((await player.sendCommand('answer', { choice: view.choices.indexOf(sum) })).accepted);
  }
}

test('a full 16-player room serves all first result reads without taking a spectator slot',
  { timeout: 45000 }, async t => {
    const { post, enter, sessions, egs } = await start(t, undefined, undefined, { players: 16, accounts: 61 });
    const players = sessions.slice(0, 16), viewers = sessions.slice(16, 60), outsider = sessions[60];
    const { roomId, joinCode, watchCode } = await post(players[0], 'create', { requestId: 'full' });
    const watch = { requestId: 'watch', code: watchCode };
    await Promise.all(viewers.map(token => post(token, 'watch', watch)));
    await post(outsider, 'watch', watch, 403);
    await post(outsider, 'grant', { roomId }, 403);
    // One spectator opens four extra tabs. Fill all 48 public sockets before players arrive.
    const tabs = [...viewers, ...Array(4).fill(viewers[0])];
    const observers = [];
    for (let i = 0; i < tabs.length; i += 8) {
      observers.push(...await Promise.all(tabs.slice(i, i + 8).map(token => enter(token, roomId, 'spectator'))));
    }
    await assert.rejects(enter(viewers[0], roomId, 'spectator'), { code: 'ROOM_FULL' });
    const competitors = await Promise.all(players.map(async (token, i) => {
      const seat = i ? (await post(token, 'join', { requestId: 'play', code: joinCode })).seat : 'p1';
      return enter(token, roomId, seat);
    }));
    const host = competitors[0];
    const query = { roomId, matchId: host.snapshot.matchId };
    await post(outsider, 'result', query, 403);
    assert.ok((await host.sendCommand('start')).accepted);
    await win(host);
    const all = [...competitors, ...observers];
    const result = { ...query, phase: 'finished', winner: 'p1', seq: host.snapshot.seq };
    await t.waitFor(() => assert.ok(all.every(r => r.state === 'ready' && r.snapshot.seq === result.seq
      && r.snapshot.view.phase === 'finished' && r.snapshot.view.winner === 'p1')), { timeout: 5000 });
    assert.equal(new Set(all.map(r => r.snapshot.connectionId)).size, 64);
    const replies = await Promise.all(players.map(token => post(token, 'result', query)));
    for (const reply of replies) assert.deepEqual(reply, result);
    // Stop the gateway so the next read must use the authenticated lobby cache.
    for (const room of all) room.disconnect();
    egs.child.kill();
    await egs.exit;
    assert.deepEqual(await post(viewers[0], 'result', query), result);
    await post(outsider, 'result', query, 403);
    await post(players[0], 'result', { ...query, matchId: '0'.repeat(32) }, 409);
  });

test('lobby keeps identity and authority separate and reads only committed spectator fields',
  { timeout: 20000 }, async t => {
    const { post, login, enter, sessions: [a, b, c, d], egs } = await start(t);
    const create = { requestId: 'create' };
    await post(egs.admin, 'login', {}, 401);
    await post(a, 'create', { ...create, playerId: 'bob' }, 400);
    await post(a, 'create?secret=ignored', create, 400);
    const [first, second] = await Promise.all([post(a, 'create', create), post(a, 'create', create)]);
    assert.deepEqual(first, second);
    const { roomId, joinCode, watchCode } = first;
    assert.match(joinCode, /^[0-9A-F]{10}$/);
    assert.notEqual(joinCode, watchCode);
    await post(a, 'match', create, 409);
    const payload = { requestId: 'join', code: joinCode };
    await post(a, 'join', payload, 403);
    await post(d, 'join', { ...payload, code: watchCode }, 403);
    const joined = await post(b, 'join', payload);
    assert.deepEqual(joined, await post(b, 'join', payload));
    assert.equal(joined.seat, 'p2');
    assert.equal(joined.roomId, roomId);
    assert.ok(!joined.joinCode && !joined.watchCode);
    await post(d, 'join', payload, 403);
    const watched = await post(c, 'watch', { requestId: 'watch', code: watchCode });
    assert.equal(watched.seat, 'spectator');
    await post(c, 'grant', { roomId, seat: 'p1' }, 400);
    await post(d, 'grant', { roomId }, 403);
    const host = await enter(a, roomId, 'p1');
    const guest = await enter(b, roomId, 'p2');
    const viewer = await enter(c, roomId, 'spectator');
    const query = { roomId, matchId: host.snapshot.matchId };
    await post(d, 'result', query, 403);
    await post(c, 'result', { ...query, matchId: '0'.repeat(32) }, 409);
    assert.equal((await post(c, 'result', query)).phase, 'waiting');
    await assert.rejects(viewer.sendCommand('start'), { code: 'ROOM_READ_ONLY' });
    assert.ok((await host.sendCommand('start')).accepted);
    guest.disconnect();
    const refreshed = await login(1);
    await post(b, 'grant', { roomId }, 401);
    const again = await enter(refreshed, roomId, 'p2');
    assert.equal(again.snapshot.matchId, query.matchId);
    await win(again);
    const result = await post(a, 'result', query);
    assert.deepEqual(result, { ...query, phase: 'finished', winner: 'p2', seq: again.snapshot.seq });
    assert.deepEqual(await post(c, 'result', query), result);
    await post(d, 'result', query, 403);
  });

test('simultaneous invitations admit one player and login rotation does not reset guessing limits',
  { timeout: 10000 }, async t => {
    const { post, login, sessions: [a, b, c, d] } = await start(t);
    const { roomId, joinCode, watchCode } = await post(a, 'create', { requestId: 'private' });
    const body = { requestId: 'play', code: joinCode };
    const results = await Promise.all([b, c].map(token => post(token, 'join', body, [200, 403])));
    assert.equal(results.filter(Boolean).length, 1);
    const [winner, rejected] = results[0] ? [b, c] : [c, b];
    assert.equal((await post(winner, 'grant', { roomId })).seat, 'p2');
    await post(rejected, 'grant', { roomId }, 403);
    const watch = { requestId: 'watch', code: watchCode };
    await post(winner, 'watch', watch, 403);
    for (let i = 0; i < 5; i++) await post(d, 'join', { ...body, code: 'WRONG' }, 403);
    const restored = await login(3);
    await post(restored, 'watch', watch, 429);
    await post(d, 'watch', watch, 401);
    await post(a, 'create', { requestId: 'x'.repeat(600) }, 413);
  });

test('login rotation discards a grant still in flight and wrong-seat upstream replies fail closed',
  { timeout: 10000 }, async t => {
    const admin = proof();
    const blocked = Promise.withResolvers();
    let reply;
    const gateway = createServer(async (req, res) => {
      let data = '';
      for await (const chunk of req) data += chunk;
      if (reply) res.end(JSON.stringify(reply));
      else blocked.resolve({ req, data, res });
    });
    gateway.listen(0, '127.0.0.1');
    await once(gateway, 'listening');
    t.after(() => {
      gateway.close();
      gateway.closeAllConnections();
    });
    const { post, login, sessions: [a] } = await start(t, {
      admin, url: 'http://127.0.0.1:' + gateway.address().port
    });
    const { roomId } = await post(a, 'create', { requestId: 'pending' });
    const pending = post(a, 'grant', { roomId }, 401);
    const { req, data, res } = await blocked.promise;
    assert.equal(req.url, '/v1/grants');
    assert.ok(req.headers.authorization === 'Bearer ' + admin);
    assert.deepEqual(JSON.parse(data), { roomId, seat: 'p1' });
    const replacement = await login(0);
    reply = { roomId, seat: 'p1', game: 'buzzer', grant: 'test.grant', expiresAt: 9999999999 };
    res.end(JSON.stringify(reply));
    await pending;
    reply.seat = 'p2';
    await post(replacement, 'grant', { roomId }, 502);
  });

test('match cancellation cannot evict another player or silently enter another queue',
  { timeout: 15000 }, async t => {
    const { post, sessions: [a, b, c, d] } = await start(t);
    const args = { requestId: 'first' };
    const waiting = await post(a, 'match', args);
    const room = { roomId: waiting.roomId };
    assert.equal(waiting.status, 'waiting');
    await post(a, 'grant', room, 409);
    await post(a, 'match', { requestId: 'another' }, 409);
    await post(b, 'cancel', room, 403);
    const cancelled = await post(a, 'cancel', room);
    assert.equal(cancelled.status, 'cancelled');
    assert.deepEqual(await post(a, 'match', args), cancelled);
    assert.deepEqual(await post(a, 'cancel', room), cancelled);
    await post(a, 'grant', room, 409);
    const [p, q] = await Promise.all([post(b, 'match', args), post(c, 'match', args)]);
    assert.equal(p.roomId, q.roomId);
    assert.notEqual(p.roomId, room.roomId);
    assert.deepEqual([p.seat, q.seat].sort(), ['p1', 'p2']);
    assert.equal((await post(b, 'match', args)).status, 'matched');
    await post(p.seat === 'p1' ? b : c, 'cancel', { roomId: p.roomId }, 409);
    const other = await post(d, 'match', args);
    assert.notEqual(other.roomId, p.roomId);
    assert.equal(other.status, 'waiting');
    assert.equal((await post(b, 'grant', { roomId: p.roomId })).seat, p.seat);
  });
