// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import test from 'node:test';
import { connect, request, server, startService } from './support.mjs';

const key = () => randomBytes(32).toString('hex');
const now = () => Math.floor(Date.now() / 1000);
const identity = { roomId: 'room_04', seat: 'p1' };

async function post(run, endpoint, bearer, body, expected = 200) {
  const response = await fetch(run.url + '/v1/' + endpoint, {
    method: 'POST', headers: bearer ? { authorization: 'Bearer ' + bearer } : {},
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  assert.equal(response.status, expected);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  if (expected !== 200) return assert.equal((await response.text()).length, 0);
  return response.json();
}

function validate(row, field, seat, from, seconds) {
  assert.deepEqual(Object.keys(row).sort(), ['expiresAt', 'game', field, 'roomId', 'seat'].sort());
  assert.equal(row.roomId, identity.roomId);
  assert.equal(row.game, 'buzzer');
  assert.equal(row.seat, seat);
  assert.ok(Number.isSafeInteger(row.expiresAt) && row.expiresAt >= from + seconds && row.expiresAt <= now() + seconds);
  assert.ok(typeof row[field] === 'string' && row[field].length > 64 && row[field].length < 512);
}

test('a business login grants one seat and fresh admission preserves committed receipts', { timeout: 20000 }, async t => {
  const run = await startService(t);
  const peers = {};
  const game = { ...run, roomId: identity.roomId, tickets: {} };
  let playerGrant;
  for (const seat of ['p1', 'p2', 'spectator']) {
    const before = now();
    const login = await post(run, 'grants', run.admin, { ...identity, seat });
    validate(login, 'grant', seat, before, 3600);
    const session = await post(run, 'session', login.grant);
    validate(session, 'ticket', seat, before, 120);
    game.tickets[seat] = session.ticket;
    if (seat === 'p1') playerGrant = login.grant;
    peers[seat] = await connect(t, game, seat);
    assert.equal(peers[seat].current.seat, seat);
  }
  assert.equal((await peers.spectator.send(request(peers.spectator, 'start'))).error, 'FORBIDDEN');
  const intent = request(peers.p1, 'start');
  const receipt = await peers.p1.send(intent);
  assert.equal(receipt.accepted, true);
  const renewed = await post(run, 'session', playerGrant);
  assert.ok(renewed.ticket !== game.tickets.p1);
  const next = await connect(t, game, 'p1', { ticket: renewed.ticket });
  assert.equal(next.current.matchId, intent.matchId);
  assert.equal(next.current.view.phase, 'playing');
  assert.deepEqual(await next.send(intent), receipt);
});

test('only the trusted backend can select a seat or room', { timeout: 15000 }, async t => {
  const run = await startService(t);
  await post(run, 'grants', undefined, identity, 401);
  await post(run, 'grants', key(), identity, 401);
  const duplicate = await new Promise((resolve, reject) => {
    const authorization = ['Bearer ' + run.admin, 'Bearer ' + run.admin];
    const req = httpRequest(run.url + '/v1/grants', { method: 'POST', headers: { authorization } }, res => {
      res.resume();
      resolve(res.statusCode);
    });
    req.once('error', reject);
    req.end(JSON.stringify(identity));
  });
  assert.equal(duplicate, 401);
  for (const invalid of [{ seat: 'p1' }, { roomId: 'a' }, { ...identity, seat: 'p3' },
    { ...identity, seat: 'P1' }, { ...identity, roomId: 'a.b' }, { ...identity, roomId: '../room' },
    { ...identity, expiresAt: 1234 }, { ...identity, game: 'dribble' }]) {
    await post(run, 'grants', run.admin, invalid, 400);
  }
  await post(run, 'grants', run.admin, { ...identity, roomId: 'x'.repeat(1024) }, 413);
  const { grant } = await post(run, 'grants', run.admin, identity);
  await post(run, 'session', grant, { seat: 'p2' }, 400);
  await post(run, 'session?roomId=other', grant, undefined, 400);
  await post(run, 'session', undefined, undefined, 401);
  await post(run, 'session', run.admin, undefined, 401);
  await post(run, 'grants', grant, identity, 401);
});

test('grants, admission tickets, games and signing keys remain separate', { timeout: 20000 }, async t => {
  const secret = key();
  const run = await startService(t, 'buzzer', secret);
  const { grant } = await post(run, 'grants', run.admin, identity);
  const { ticket } = await post(run, 'session', grant);
  for (const invalid of [grant + 'x', grant.slice(1), ticket, grant + ' ' + grant]) {
    await post(run, 'session', invalid, undefined, 401);
  }
  const game = { ...run, roomId: identity.roomId, tickets: { p1: ticket } };
  assert.equal((await connect(t, game, 'p1', { ticket: grant })).current.error, 'INVALID_TICKET');
  assert.equal((await connect(t, game, 'p1', { roomId: 'other' })).current.error, 'INVALID_TICKET');
  const peer = await startService(t, 'buzzer', secret);
  const fresh = await post(peer, 'session', grant);
  assert.equal((await connect(t, game, 'p1', { ticket: fresh.ticket })).current.seat, 'p1');
  await post(await startService(t, 'dribble', secret), 'session', grant, undefined, 401);
  await post(await startService(t), 'session', grant, undefined, 401);
  const dev = await server(t, [], { EGS_SECRET: secret });
  await post(dev, 'session', grant, undefined, 401);
  await post(dev, 'grants', run.admin, identity, 401);
});
