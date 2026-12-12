// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fixture, url } from './cloud-fixture.mjs';

const options = {
  timeout: 30000,
  skip: (process.env.EGS_TEST_LOBBY !== '1' || !process.env.EGS_TEST_DATABASE_URL) &&
    'requires the lobby and a disposable local PostgreSQL database'
};

const key = { boardId: 'stars', seasonId: 'spring' };
const period = { ...key, startsAt: 1, endsAt: 4102444800, operator: 'best' };
const cup = { joinFrom: 1, joinUntil: period.endsAt, capacity: 1, maxAttempts: 2 };
const event = (playerId, eventId, score) => ({ ...key, playerId, eventId, score });

test('seasons freeze the ordered table and retain original receipts across restarts', options, async t => {
  const { start, a, b, egs } = await fixture(t);
  const { post, stop, request } = await start();
  const admin = egs.admin;
  const alice = (await post(a, 'login', {})).session;
  const bob = (await post(b, 'login', {})).session;
  for (const [action, body] of [['createSeason', period], ['recordScore', event('a', 'm1', 7)], ['closeSeason', key]]) {
    const res = await request(url + '/' + action, alice, body);
    assert.ok([401, 403].includes(res.status));
  }
  await post(alice, 'leaderboard', key, 404);
  assert.deepEqual(await post(admin, 'createSeason', period), key);
  await post(admin, 'createSeason', { ...period, operator: 'sum' }, 409);
  await post(alice, 'joinTournament', key, 409);
  const score = (body, status) => post(admin, 'recordScore', body, status);
  const original = await score(event('b', 'm1', 7));
  assert.deepEqual(original, { ...event('b', 'm1', 7), attempts: 1 });
  assert.deepEqual(await score(event('b', 'm2', 1)), { ...event('b', 'm2', 7), attempts: 2 });
  await score(event('b', 'm1', 8), 409);
  await score(event('a', 'm1', 7));
  const first = await post(bob, 'leaderboard', { ...key, limit: 1 });
  assert.equal(first.total, 2);
  assert.equal(first.joined, false);
  assert.deepEqual(first.records, [{ playerId: 'a', score: 7, attempts: 1, rank: 1 }]);
  assert.deepEqual(first.mine, { playerId: 'b', score: 7, attempts: 2, rank: 2 });
  assert.deepEqual(first.season, { ...period, tournament: null, participants: 2, closed: false });
  assert.deepEqual((await post(alice, 'leaderboard', { ...key, offset: 1 })).records, [first.mine]);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await post(admin, 'closeSeason', key), { ...key, closed: true });
  }
  await post(admin, 'createSeason', period);
  await score(event('a', 'm3', 99), 409);
  const next = { ...period, seasonId: 'summer', startsAt: 2, operator: 'sum' };
  await post(admin, 'createSeason', next);
  await score({ ...event('a', 'm1', 123), seasonId: next.seasonId });
  await stop();
  const fresh = await start();
  const back = (await fresh.post(b, 'login', {})).session;
  assert.deepEqual(await fresh.post(admin, 'recordScore', event('b', 'm1', 7)), original);
  const frozen = { ...first.season, closed: true };
  assert.deepEqual(await fresh.post(back, 'leaderboard', { ...key, limit: 1 }), { ...first, season: frozen });
  assert.deepEqual(await fresh.post(back, 'seasons', { boardId: key.boardId, limit: 1, offset: 1 }),
    { total: 2, seasons: [frozen] });
  assert.deepEqual(await fresh.post(back, 'seasons', { boardId: key.boardId, offset: 2 }),
    { total: 2, seasons: [] });
  const isolated = await start(randomUUID());
  const other = (await isolated.post(a, 'login', {})).session;
  await isolated.post(other, 'leaderboard', key, 404);
  assert.deepEqual(await isolated.post(other, 'seasons', { boardId: key.boardId }), { total: 0, seasons: [] });
});

test('last tournament slot and scoring retries serialize across two lobbies', options, async t => {
  const { start, a, b, egs } = await fixture(t);
  const one = await start(), two = await start();
  const admin = egs.admin;
  const userA = (await one.post(a, 'login', {})).session;
  const userB = (await two.post(b, 'login', {})).session;
  const tournament = { ...period, operator: 'sum', tournament: cup };
  await one.post(admin, 'createSeason', tournament);
  await two.post(admin, 'recordScore', event('b', 'm1', 3), 409);
  const results = await Promise.all([
    one.request(url + '/joinTournament', userA, key),
    two.request(url + '/joinTournament', userB, key)
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const [owner, winner, host, outsider] = results[0].status === 200
    ? ['a', userA, one, 'b'] : ['b', userB, two, 'a'];
  const joined = { ...key, joined: true };
  assert.deepEqual(await host.post(winner, 'joinTournament', key), joined);
  const waiting = await host.post(winner, 'leaderboard', key);
  assert.equal(waiting.total, 0);
  assert.equal(waiting.season.participants, 1);
  assert.equal(waiting.mine, null);
  assert.equal(waiting.joined, true);
  await one.post(admin, 'recordScore', event(outsider, 'm1', 50), 409);
  const first = event(owner, 'm1', 3);
  const receipts = await Promise.all([one, two].map(h => h.post(admin, 'recordScore', first)));
  assert.deepEqual(receipts, [{ ...first, attempts: 1 }, { ...first, attempts: 1 }]);
  await two.post(admin, 'recordScore', event(owner, 'm2', 4));
  await one.post(admin, 'recordScore', event(owner, 'm3', 1), 409);
  await one.post(admin, 'closeSeason', key);
  assert.deepEqual(await host.post(winner, 'joinTournament', key), joined);
  const ranked = await host.post(winner, 'leaderboard', key);
  assert.deepEqual(ranked.mine, { playerId: owner, score: 7, attempts: 2, rank: 1 });
  assert.deepEqual(ranked.season, { ...tournament, participants: 1, closed: true });
});

test('strict shapes and independent server-side join and score deadlines', options, async t => {
  const { start, a, egs } = await fixture(t);
  const { post } = await start();
  const admin = egs.admin;
  const session = (await post(a, 'login', {})).session;
  for (const body of [
    { ...period, startsAt: period.endsAt }, { ...period, operator: 'replace' },
    { ...period, seasonId: 'bad/id' }, { ...period, boardId: 'x'.repeat(65) },
    { ...period, tournament: null }, { ...period, tournament: [1, 2, 3, 4] },
    ...[{ maxAttempts: 0 }, { capacity: 10001 }, { joinUntil: 1 }, { joinUntil: period.endsAt + 1 },
      { extra: true }].map(patch => ({ ...period, tournament: { ...cup, ...patch } }))
  ]) await post(admin, 'createSeason', body, 400);
  for (const patch of [{ limit: 0 }, { limit: null }, { offset: 10000 }, { offset: -1 },
    { limit: 51 }, { playerId: 'b' }, { namespace: 'other' }]) {
    await post(session, 'leaderboard', { ...key, ...patch }, 400);
  }
  await post(session, 'joinTournament', { ...key, playerId: 'b' }, 400);
  await post(session, 'seasons', key, 400);
  for (const amount of [-1, 0.5, '1', 1000000001]) {
    await post(admin, 'recordScore', event('a', 'm1', amount), 400);
  }
  await post(admin, 'createSeason', { ...period, startsAt: period.endsAt - 60, tournament: cup });
  await post(session, 'joinTournament', key);
  await post(admin, 'recordScore', event('a', 'm1', 1), 409);
  const ended = { ...key, seasonId: 'ended' };
  await post(admin, 'createSeason', { ...period, ...ended, endsAt: 2 });
  await post(admin, 'recordScore', { ...event('a', 'm1', 2), ...ended }, 409);
  assert.equal((await post(session, 'leaderboard', ended)).season.closed, true);
  for (const [seasonId, patch] of [['early', { joinFrom: period.endsAt - 1 }], ['late', { joinUntil: 2 }]]) {
    await post(admin, 'createSeason', { ...period, seasonId, tournament: { ...cup, ...patch } });
    await post(session, 'joinTournament', { ...key, seasonId }, 409);
  }
});

test('score collisions and manual closure have a single order across lobbies', options, async t => {
  const { start, a, egs: { admin } } = await fixture(t);
  const one = await start(), two = await start();
  const player = (await one.post(a, 'login', {})).session;
  await one.post(admin, 'createSeason', period);
  await one.post(admin, 'recordScore', event('unknown', 'new', 8), 403);
  const record = (lobby, id, score) => lobby.request(url + '/recordScore', admin, event('a', id, score));
  const race = await Promise.all([record(one, 'round', 1), record(two, 'round', 2)]);
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
  const winner = race.find(r => r.status === 200).data.score;
  const [final] = await Promise.all([record(one, 'last', 10), two.post(admin, 'closeSeason', key)]);
  assert.ok([200, 409].includes(final.status));
  const { season, mine } = await one.post(player, 'leaderboard', key);
  assert.ok(season.closed);
  assert.equal(mine.score, final.status === 200 ? 10 : winner);
  assert.equal(mine.attempts, final.status === 200 ? 2 : 1);
  const restricted = await start(undefined, 'a');
  assert.deepEqual(await restricted.post(admin, 'recordScore', event('a', 'round', winner)), race.find(r => r.status === 200).data);
  await restricted.post(admin, 'recordScore', event('a', 'new', 3), 403);
});
