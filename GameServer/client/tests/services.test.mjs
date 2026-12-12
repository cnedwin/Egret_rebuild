// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { EgretError } from '@egret/engine';
import { createGameCloud } from '../cloud.mjs';
import { createNativeGameCloud } from '../cloud-native.mjs';

const url = 'https://game.example.invalid/lobby';
const token = 'c'.repeat(32), code = 'a'.repeat(64);
const user = { playerId: 'me', expiresAt: 100, rooms: [] };
const login = { ...user, session: token };
const partyId = 'b'.repeat(32);
const team = { partyId, size: 5, leader: false, expiresAt: 99 };
const matched = { ...team, status: 'matched', seat: 'p10', roomId: 'game',
  room: { playerCount: 10, minPlayers: 10, teamCount: 2 } };
const key = { boardId: 'quiz', seasonId: 'one' };
const season = { ...key, startsAt: 1, endsAt: 100, operator: 'best', closed: false,
  participants: 2, tournament: { joinFrom: 0, joinUntil: 10, capacity: 20, maxAttempts: 2 } };
const board = { season, joined: true, total: 2, records: [
  { playerId: 'ally', score: 4, attempts: 2, rank: 1 }
], mine: { playerId: 'me', score: 4, attempts: 1, rank: 2 } };
const error = expected => e => e instanceof EgretError && e.code === expected && !e.cause
  && ![code, token].some(secret => (String(e) + JSON.stringify(e)).includes(secret));
const ok = data => ({ status: 200, data });

async function client(t, service) {
  const cloud = createGameCloud({ url, async request(path, bearer, body, signal) {
    if (path === url + '/login') return ok(login);
    return service(path, bearer, body, signal);
  } });
  t.after(() => cloud.dispose());
  await cloud.login(code);
  return cloud;
}

test('only player methods are exposed, using one private session and exact action bodies', async t => {
  const seen = [];
  let reply;
  const cloud = await client(t, async (path, bearer, body) => {
    seen.push({ path, bearer, body });
    return ok(reply);
  });
  for (const method of ['createSeason', 'recordScore', 'closeSeason', 'issueLogin', 'request', 'session']) {
    assert.equal(method in cloud, false);
  }
  const peer = { playerId: 'ally' }, guild = { guildId: '4' }, intent = { requestId: 'r1' };
  const done = { ok: true }, page = item => ({ items: [item], next: null });
  const change = { ...intent, partyId };
  const invite = 'A123456789012345';
  const forming = { ...team, leader: true, status: 'forming', code: invite };
  const cases = [
    ...['friendRequest', 'friendAccept', 'friendRemove', 'blockPlayer', 'unblockPlayer'].map(name => [name, peer, done]),
    ['friends', { limit: 1 }, { items: [{ ...peer, id: '20', state: 'friend' }], next: '20' }],
    ['createGuild', { ...intent, name: '白鹭' }, guild],
    ['joinGuild', guild, done],
    ['leaveGuild', guild, done],
    ['removeGuildMember', { ...peer, ...guild }, done],
    ['guilds', {}, page({ id: '7', ...guild, name: '白鹭', ownerId: 'ally' })],
    ['guildMembers', guild, page({ id: '8', ...peer })],
    ['sendMessage', { ...intent, ...peer, text: '🪷'.repeat(40) }, { id: '9' }],
    ['sendMessage', { ...intent, ...guild, text: '🪷'.repeat(40) }, { id: '10' }],
    ['messages', { ...guild, before: '9223372036854775807' },
      page({ id: '9223372036854775806', senderId: 'ally', text: '你好' })],
    ['inbox', {}, page({ id: '18', kind: 'guildMessage', ...guild, senderId: 'ally', messageId: '10' })],
    ['readNotification', { id: '18' }, done],
    ['seasons', { boardId: 'quiz' }, { seasons: [season], total: 1 }],
    ['leaderboard', { ...key, limit: 1 }, board],
    ['joinTournament', key, { ...key, joined: true }],
    ['createParty', intent, forming],
    ['joinParty', { ...intent, code: invite }, { ...team, status: 'forming' }],
    ['matchParty', { ...change, region: 'ap', mode: 'fast' },
      { ...team, leader: true, status: 'queued', region: 'ap', mode: 'fast' }],
    ['cancelParty', change, forming],
    ['leaveParty', change, { partyId, status: 'left' }],
    ['disbandParty', change, { partyId, status: 'disbanded' }],
    ['partyStatus', {}, { status: 'idle' }],
    ['partyStatus', { partyId }, matched]
  ];
  for (const [name, body, response] of cases) {
    reply = response;
    const result = await cloud[name](body);
    assert.deepEqual(result, response, name);
    assert.notEqual(result, response);
    assert.deepEqual(seen.pop(), { path: url + '/' + name, bearer: token, body });
  }
  reply = { game: 'buzzer', roomId: 'game', seat: 'p2', grant: 'grant', expiresAt: 90 };
  await assert.rejects(cloud.getRoomGrant('game'), error('INVALID_CLOUD_RESPONSE'));
  reply.seat = 'p10';
  assert.equal((await cloud.getRoomGrant('game')).seat, matched.seat);
});

test('invalid and ambiguous requests never reach the transport', async t => {
  let calls = 0;
  const cloud = await client(t, () => { calls++; });
  for (const [name, body] of [
    ['friends', undefined], ['friends', { before: '0' }], ['inbox', { limit: 51 }],
    ['messages', { playerId: 'ally', guildId: '1' }], ['messages', {}], ['messages', { guildId: null }],
    ['sendMessage', { playerId: 'ally', text: '🪷'.repeat(41), requestId: 'a' }],
    ['sendMessage', { playerId: 'ally', text: 'a\n', requestId: 'b' }],
    ['createGuild', { name: '\ud800', requestId: 'c' }], ['joinGuild', { guildId: '01' }],
    ['friendAccept', { playerId: 'me' }], ['readNotification', { id: '9223372036854775808' }],
    ['friendRequest', { get playerId() { calls++; return 'ally'; } }],
    ['leaderboard', { ...key, offset: -1 }], ['seasons', key], ['joinTournament', { ...key, score: 99 }],
    ['partyStatus', { playerId: 'other' }], ['createParty', { requestId: 'x', leader: true }],
    ['joinParty', { requestId: 'x', code: 'abc' }], ['matchParty', { partyId, requestId: 'x', region: 'a/b' }]
  ]) await assert.rejects(cloud[name](body), error('INVALID_CLOUD_REQUEST'));
  for (const bad of [code.toUpperCase(), token, null]) {
    await assert.rejects(cloud.claimLogin(bad), error('INVALID_LOGIN_CODE'));
  }
  assert.equal(calls, 0);
});

test('reject malformed pages, private fields and claims inconsistent with the request', async t => {
  let reply;
  const cloud = await client(t, async (_, key, body) => {
    body.seasonId = 'other';
    return ok(reply);
  });
  for (const [name, body, data] of [
    ['friends', {}, { items: [], next: '2' }],
    ['messages', { playerId: 'ally', before: '3' }, { items: [{ id: '3', text: 'Hi', senderId: 'ally' }], next: null }],
    ['inbox', {}, { items: [{ id: '2', kind: 'guildMessage', senderId: 'ally' }], next: null }],
    ['createGuild', { name: 'Birds', requestId: 'x' }, { guildId: '2', session: token }],
    ['joinTournament', key, { ...key, seasonId: 'other', joined: true }],
    ['leaderboard', { ...key, limit: 1 }, { ...board, mine: { ...board.mine, playerId: 'other' } }],
    ['leaderboard', { ...key, limit: 1 }, { ...board, records: [board.mine] }],
    ['partyStatus', { partyId }, { ...matched, seat: 'p11' }],
    ['partyStatus', {}, { ...matched, seat: 'spectator' }],
    ['partyStatus', {}, { ...matched, partyId: token }],
    ['partyStatus', {}, { ...team, status: 'forming', code: '1234567890123456' }]
  ]) {
    reply = data;
    await assert.rejects(cloud[name](body), error('INVALID_CLOUD_RESPONSE'));
  }
});

test('claimLogin replaces a session and cancels pending service calls even if transport ignores abort', async t => {
  let signal, resume;
  const calls = [];
  const cloud = await client(t, async (path, bearer, body, abort) => {
    calls.push([path, bearer, body]);
    if (path.endsWith('/friends')) {
      signal = abort;
      return new Promise(resolve => { resume = resolve; });
    }
    if (path.endsWith('/claimLogin')) return ok({ ...login, session: 'd'.repeat(32) });
    return { status: 401 };
  });
  const pending = assert.rejects(cloud.friends({}), error('CLOUD_CANCELLED'));
  assert.deepEqual(await cloud.claimLogin(code), user);
  await pending;
  assert.ok(signal.aborted);
  resume(ok({ items: [], next: null }));
  await assert.rejects(cloud.inbox({}), error('CLOUD_UNAUTHORIZED'));
  await assert.rejects(cloud.partyStatus({}), error('CLOUD_UNAUTHORIZED'));
  assert.deepEqual(calls, [[url + '/friends', token, {}], [url + '/claimLogin', code, {}],
    [url + '/inbox', 'd'.repeat(32), {}]]);
});

test('native request adapter preserves UTF-8 service payloads, snapshots and failure codes', async t => {
  const calls = [];
  let response = login, status = 200;
  const cloud = createNativeGameCloud({ async request(path, options) {
    calls.push([path, options.headers.authorization, JSON.parse(Buffer.from(options.bytes).toString())]);
    return { status, bytes: Buffer.from(JSON.stringify(response)) };
  } }, { url });
  t.after(() => cloud.dispose());
  await cloud.claimLogin(code);
  response = { id: '8' };
  const input = { guildId: '1', requestId: 'hello', text: '🙂 白鹭' };
  const send = cloud.sendMessage(input);
  input.text = 'changed';
  assert.deepEqual(await send, response);
  assert.deepEqual(calls, [[url + '/claimLogin', 'Bearer ' + code, {}],
    [url + '/sendMessage', 'Bearer ' + token, { ...input, text: '🙂 白鹭' }]]);
  for (const [http, name] of [[400, 'INVALID_CLOUD_REQUEST'], [403, 'CLOUD_FORBIDDEN'], [404, 'CLOUD_NOT_FOUND'],
    [409, 'CLOUD_CONFLICT'], [429, 'CLOUD_BUSY'], [503, 'CLOUD_UNAVAILABLE']]) {
    status = http;
    await assert.rejects(cloud.leaderboard(key), error(name));
  }
});
