// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { binary } from './support.mjs';
import { Table } from '../examples/table-rotation/table.mjs';
import { rotate, withHost } from '../examples/table-rotation/demo.mjs';

const owner = 'host';
const roomId = 'table-1';
function fixture({ players = 2, intercept } = {}) {
  const calls = [];
  let next = 1;
  async function admin(action, body) {
    calls.push([action, structuredClone(body)]);
    const override = intercept?.(action, body);
    if (override !== undefined) return override;
    if (action === 'open') return { roomId, generation: 'g' + next++ };
    if (action === 'grant') return { grant: 'test.' + body.seat, privateField: true };
    if (action === 'status') return { seq: '3', commandBudget: { used: 2, limit: 10, remaining: 8, warning: false } };
    assert.equal(action, 'close');
  }
  const t = new Table({ roomId, owner, players, admin });
  const hold = (player = 'member', first = 1, last = 3, seat = 'p2') =>
    t.approve(owner, t.request(player, { seat, first, last }).id);
  const cover = (player, first) =>
    t.approve(owner, t.request(player, { seat: 'p2', first, substitute: true }).id);
  return { t, calls, hold, cover };
}

test('only the owner approves a pending application and opens or closes the table', async () => {
  const { t, calls } = fixture();
  const request = t.request('member', { seat: 'p2', first: 1 });
  assert.throws(() => t.approve('member', request.id), /OWNER_ONLY/);
  assert.throws(() => t.approve(owner, 'unknown'), /STALE_REQUEST/);
  await assert.rejects(t.open(owner, 1), /MISSING_PLAYER/);
  t.approve(owner, request.id);
  assert.throws(() => t.approve(owner, request.id), /STALE_REQUEST/);
  await assert.rejects(t.open('member', 1), /OWNER_ONLY/);
  assert.equal(calls.length, 0);
  const g = await t.open(owner, 1);
  await assert.rejects(t.close('member', g, 'dissolved'), /OWNER_ONLY/);
  await assert.rejects(t.close(owner, g, 'other'), /INVALID_REASON/);
  await assert.rejects(t.grant('outsider', g), /NOT_SEATED/);
  assert.equal(calls.length, 1);
});

test('closed intervals exclude both seat and player overlap, including substitutes', () => {
  const { t, hold, cover } = fixture({ players: 3 });
  assert.throws(() => hold(owner), /INVALID_PLAYER/);
  for (const seat of ['p1', 'p4', 'spectator']) assert.throws(() => hold('a', 1, 2, seat), /INVALID_SEAT/);
  assert.throws(() => hold('a', 2, 1), /INVALID_RANGE/);
  assert.throws(() => cover('b', 1), /NO_RESERVATION/);
  hold('a', 1, 3);
  assert.throws(() => hold('b', 3, 4), /SEAT_BUSY/);
  assert.throws(() => hold('a', 2, 2, 'p3'), /PLAYER_BUSY/);
  assert.throws(() => t.request('b', { seat: 'p2', first: 1, last: 2, substitute: true }), /ONE_GAME_ONLY/);
  cover('b', 2);
  assert.throws(() => cover('c', 2), /SEAT_BUSY/);
  assert.throws(() => hold('b', 2, 3, 'p3'), /PLAYER_BUSY/);
  hold('c', 4, 5);
});

test('three generations reuse the room, never the substitute or an old grant request', async () => {
  const { t, calls, hold, cover } = fixture();
  hold();
  for (const number of [1, 2, 3]) {
    if (number === 2) cover('guest', 2);
    const g = await t.open(owner, number);
    const [, body] = calls.at(-1);
    assert.equal(body.roomId, roomId);
    assert.deepEqual(body.room, { playerCount: 2, minPlayers: 2 });
    if (number === 1) assert.ok(!('previousGeneration' in body));
    else assert.equal(body.previousGeneration, 'g' + (number - 1));
    const active = number === 2 ? 'guest' : 'member';
    await assert.rejects(t.grant(number === 2 ? 'member' : 'guest', g), /NOT_SEATED/);
    assert.equal((await t.grant(owner, g)).seat, 'p1');
    assert.deepEqual(await t.grant(active, g), { roomId, generation: g.generation, seat: 'p2', grant: 'test.p2' });
    assert.deepEqual(calls.at(-1), ['grant', { roomId, generation: g.generation, seat: 'p2' }]);
    assert.equal((await t.status(g)).commandBudget.remaining, 8);
    assert.deepEqual(calls.at(-1), ['status', { roomId, generation: g.generation }]);
    await t.close(owner, g, 'settled');
    assert.deepEqual(calls.at(-1), ['close', { roomId, generation: g.generation, reason: 'settled' }]);
    await assert.rejects(t.open(owner, number), /NOT_NEXT/);
  }
  assert.equal(new Set(calls.filter(([a]) => a === 'open').map(([, b]) => b.requestId)).size, 3);
  await assert.rejects(t.open(owner, 4), /MISSING_PLAYER/);
});

test('grace and EGS takeover never release a seat, even with a pending replacement', async () => {
  const { t, hold, cover } = fixture();
  hold();
  const pending = t.request('guest', { seat: 'p2', first: 2, substitute: true });
  const g = await t.open(owner, 1);
  const view = { roomId, matchId: g.generation, view: { bots: [] } };
  assert.equal(t.control('member', g, false, view), 'grace');
  view.view.bots.push('p2');
  assert.equal(t.control('member', g, false, view), 'egs');
  assert.throws(() => cover('guest', 1), /ROSTER_LOCKED/);
  assert.throws(() => t.approve(owner, pending.id), /ROSTER_LOCKED/);
  await assert.rejects(t.grant('guest', g), /NOT_SEATED/);
  view.view.bots = [];
  assert.equal(t.control('member', g, true, view), 'player');
  await t.close(owner, g, 'dissolved');
  assert.throws(() => t.approve(owner, pending.id), /STALE_REQUEST/);
  assert.throws(() => cover('guest', 1), /INVALID_RANGE/);
  const next = await t.open(owner, 2);
  assert.throws(() => t.control('member', next, false, view), /STALE_VIEW/);
  assert.throws(() => t.control('member', g, true, view), /STALE_MATCH/);
});

test('late replies and delayed old requests cannot cross a close and reopen', async () => {
  const gate = Promise.withResolvers();
  const { t, hold, calls } = fixture({ intercept(action) {
    if (action === 'grant' || action === 'status') return gate.promise;
  } });
  hold();
  const old = await t.open(owner, 1);
  const replies = [t.grant('member', old), t.status(old)];
  await t.close(owner, old, 'settled');
  await t.open(owner, 2);
  const count = calls.length;
  gate.resolve({ grant: 'late' });
  for (const reply of replies) await assert.rejects(reply, /STALE_MATCH/);
  await assert.rejects(t.grant('member', old), /STALE_MATCH/);
  await assert.rejects(t.status(old), /STALE_MATCH/);
  await assert.rejects(t.close(owner, old, 'dissolved'), /STALE_MATCH/);
  assert.equal(calls.length, count);
});

test('uncertain transitions freeze the roster and retry the same operation', async () => {
  const gate = Promise.withResolvers();
  let opening = true, closing = true;
  const { t, hold, calls, cover } = fixture({ intercept(action) {
    if (action === 'open' && opening) { opening = false; return gate.promise; }
    if (action === 'close' && closing) { closing = false; throw new Error('timeout'); }
  } });
  hold();
  const attempt = t.open(owner, 1);
  await assert.rejects(t.open(owner, 1), /NOT_NEXT/);
  gate.reject(new Error('timeout'));
  await assert.rejects(attempt, /timeout/);
  assert.throws(() => cover('guest', 1), /ROSTER_LOCKED/);
  const g = await t.open(owner, 1);
  assert.deepEqual(calls[0], calls[1]);
  await assert.rejects(t.close(owner, g, 'dissolved'), /timeout/);
  await assert.rejects(t.close(owner, g, 'settled'), /CLOSING/);
  await assert.rejects(t.grant('member', g), /STALE_MATCH/);
  await assert.rejects(t.open(owner, 2), /NOT_NEXT/);
  await t.close(owner, g, 'dissolved');
  assert.deepEqual(calls[2], calls[3]);
});

test('even non-adjacent generations must be fresh', async () => {
  const { t, hold } = fixture({ intercept(action, body) {
    if (action === 'open' && body.previousGeneration === 'g2') return { roomId, generation: 'g1' };
  } });
  hold();
  for (const i of [1, 2]) await t.close(owner, await t.open(owner, i), 'settled');
  await assert.rejects(t.open(owner, 3), /INVALID_GENERATION/);
});

test('an owner can recover a full queue and a player can withdraw only their own request', () => {
  const { t, hold } = fixture();
  const request = i => t.request('guest' + i, { seat: 'p2', first: 1, substitute: true });
  const first = request(0);
  assert.equal(request(0), first);
  for (let i = 1; i < 128; i++) request(i);
  assert.throws(() => hold(), /QUEUE_FULL/);
  assert.throws(() => t.dismiss('guest1', first.id), /NOT_AUTHORIZED/);
  t.dismiss(owner, first.id);
  t.dismiss('guest1', request(1).id);
  hold();
});

test('a sequence conflict allows inspection and a corrected close', async () => {
  const { t, hold } = fixture({ intercept(action, body) {
    if (action === 'close' && body.expectedSeq === '2')
      throw Object.assign(new Error('conflict'), { status: 409 });
  } });
  hold();
  const match = await t.open(owner, 1);
  await assert.rejects(t.close(owner, match, 'settled', '2'), /conflict/);
  await t.close(owner, match, 'settled', (await t.status(match)).seq);
  assert.equal((await t.open(owner, 2)).number, 2);
});

test('an old local handle remains stale past the recent generation window', async () => {
  const delayed = Promise.withResolvers();
  const { t, hold } = fixture({ intercept(action, body) {
    if (action === 'open' && body.previousGeneration === 'g65') return { roomId, generation: 'g1' };
    if (action === 'grant') return delayed.promise;
  } });
  hold('member', 1, 66);
  const old = await t.open(owner, 1);
  const response = t.grant('member', old);
  await t.close(owner, old, 'settled');
  for (let i = 2; i <= 65; i++) await t.close(owner, await t.open(owner, i), 'settled');
  const fresh = await t.open(owner, 66);
  assert.equal(old.generation, fresh.generation);
  delayed.resolve({ grant: 'late' });
  await assert.rejects(response, /STALE_MATCH/);
  await assert.rejects(t.close(owner, old, 'settled'), /STALE_MATCH/);
  assert.throws(() => t.control('member', old, true, { roomId, matchId: old.generation }), /STALE_MATCH/);
});

test('three generations share a table with a substitute and a reconnect', { timeout: 45000 }, async () => {
  await withHost(rotate, binary);
});
