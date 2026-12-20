// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { connect, request, startService } from './support.mjs';

const publicRoom = { playerCount: 4, minPlayers: 2 };
const open = { roomId: 'table', requestId: 'booking1', room: publicRoom };

async function start(t, extra = []) {
  const run = await startService(t, 'buzzer', randomBytes(32).toString('hex'), {}, ['--players', '4', ...extra]);
  async function api(action, body, expected = 200, credential = run.admin) {
    const path = action.startsWith('/') ? action : '/admin/matches/' + action;
    const res = await fetch(run.url + '/v1' + path, {
      method: action === '/admin/capacity' ? 'GET' : 'POST',
      headers: { authorization: 'Bearer ' + credential },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    assert.equal(res.status, expected, action + ' returned ' + res.status);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    if (expected === 200) return res.json();
    await res.body?.cancel();
  }
  const join = async (identity, seat = 'p1', oldTicket) => {
    const { roomId } = identity;
    const ticket = oldTicket ?? (await api('/session', undefined, 200,
      (await api('grant', { ...identity, seat })).grant)).ticket;
    return connect(t, { ...run, roomId, tickets: { [seat]: ticket } }, seat);
  };
  return { api, join };
}

test('only the operator can take a fixed table through an explicit generation', async t => {
  const { api } = await start(t);
  for (const name of ['open', 'grant', 'close', 'status', 'rotate']) {
    await api(name, open, 401, 'untrusted');
    await api(name + '?id=bad', open, 400);
  }
  await api('/rooms', { roomId: 'legacy' });
  await api('open', { ...open, roomId: 'legacy' }, 409);
  await api('open', { ...open, room: { playerCount: 5 } }, 400);
  const booking = await api('open', open);
  assert.deepEqual(await api('open', open), booking);
  const identity = { roomId: booking.roomId, generation: booking.generation };
  await api('open', { ...open, requestId: 'other' }, 409);
  await api('grant', { ...identity, seat: 'p5' }, 400);
  await api('close', { ...identity, reason: 'disconnected' }, 400);
  await api('/rooms', { roomId: open.roomId }, 409);
  await api('/grants', { roomId: open.roomId, seat: 'p1' }, 409);
  assert.equal((await api('/admin/capacity')).activeRooms, 0);
  const closed = await api('close', { ...identity, reason: 'dissolved' });
  assert.equal(closed.seq, '0');
  assert.equal((await api('open', open)).state, 'closed');
  await api('grant', { ...identity, seat: 'p1' }, 409);
  assert.equal((await api('/admin/capacity')).layoutCapacity.used, 2);
});

test('reconnect keeps a match, close retires only it and old traffic cannot enter a rematch', async t => {
  const { api, join } = await start(t, ['--rule-workers', '0']);
  const { roomId, generation } = await api('open', open);
  const id = { roomId, generation };
  const other = { roomId: 'other', generation: (await api('open', { ...open, roomId: 'other' })).generation };
  const neighbor = await join(other);
  const grant = (await api('grant', { ...id, seat: 'p1' })).grant;
  const { ticket } = await api('/session', undefined, 200, grant);
  const first = await join(id, 'p1', ticket);
  assert.equal(first.current.matchId, generation);
  const disconnected = once(first.ws, 'close');
  first.ws.close();
  await disconnected;
  const player = await join(id, 'p1', ticket);
  assert.equal(player.current.matchId, generation);
  await join(id, 'p2');
  const command = request(player, 'start');
  const receipt = await player.send(command);
  assert.equal(receipt.accepted, true);
  assert.deepEqual(await player.send(command), receipt);
  const status = await api('status', id);
  assert.deepEqual(status.commandBudget, { used: 1, remaining: 4095, limit: 4096, warning: false });
  const end = { ...id, reason: 'settled' };
  await api('close', { ...end, expectedSeq: null }, 400);
  await api('close', { ...end, expectedSeq: '0' }, 409);
  await api('close', { ...end, expectedSeq: '00' }, 400);
  const beforeClose = await api('/admin/capacity');
  const stopped = once(player.ws, 'close');
  const [a, b] = await Promise.all([api('close', end), api('close', end)]);
  assert.deepEqual(a, b);
  assert.equal(a.state, 'closed');
  assert.equal(a.commandBudget.used, 1);
  await stopped;
  assert.equal(player.current.error, 'MATCH_CLOSED');
  assert.equal((await api('/admin/capacity')).rejected, beforeClose.rejected);
  assert.equal((await api('/admin/capacity')).activeRooms, 1);
  assert.equal(neighbor.current.matchId, other.generation);
  await api('close', { ...id, reason: 'dissolved' }, 409);
  const next = { ...open, previousGeneration: generation, requestId: 'booking2' };
  const [current, duplicate] = await Promise.all([api('open', next), api('open', next)]);
  assert.deepEqual(current, duplicate);
  assert.notEqual(current.generation, generation);
  await api('close', end, 409);
  await api('open', open, 409);
  await api('grant', { ...id, seat: 'p1' }, 409);
  await api('/session', undefined, 401, grant);
  assert.equal((await join(id, 'p1', ticket)).current.error, 'INVALID_TICKET');
  const fresh = { roomId, generation: current.generation };
  const owner = await join(fresh);
  assert.equal(owner.current.matchId, current.generation);
  await join(fresh, 'p2');
  assert.equal((await owner.send(command)).error, 'INVALID_COMMAND');
  assert.equal((await api('status', fresh)).commandBudget.used, 0);
  const retry = { ...request(owner, 'start'), commandId: command.commandId };
  assert.equal((await owner.send(retry)).accepted, true);
  assert.equal((await api('status', fresh)).commandBudget.used, 1);
  assert.equal((await api('/admin/capacity')).layoutCapacity.used, 2);
});

test('bounded rematches reuse one layout and rotation retries cannot skip a generation', async t => {
  const { api, join } = await start(t);
  const { roomId, generation } = await api('open', open);
  let id = { roomId, generation };
  const started = performance.now();
  for (let i = 0; i < 65; i++) {
    const p = await join(id);
    assert.equal(p.current.matchId, id.generation);
    const rotation = { ...id, reason: 'settled', expectedSeq: p.current.seq, requestId: 'round-' + i };
    const replacement = await api('rotate', rotation);
    assert.deepEqual(await api('rotate', rotation), replacement);
    if (i === 0) await api('rotate', { ...rotation, requestId: 'late' }, 409);
    id = { roomId, generation: replacement.generation };
  }
  const report = await api('/admin/capacity');
  assert.equal(report.activeRooms, 0);
  assert.equal(report.layoutCapacity.used, 1);
  assert.equal(report.layoutCapacity.limit, 4096);
  assert.equal((await api('status', id)).commandBudget.remaining, 4096);
  t.diagnostic('65 joined matches on one table in ' + Math.round(performance.now() - started) + ' ms');
});

test('drain blocks rotation without evicting players, seat refusal budgets are separate', async t => {
  const { api, join } = await start(t);
  const { roomId, generation } = await api('open', open);
  const id = { roomId, generation };
  const one = await join(id);
  assert.equal((await one.send(request(one, 'start'))).error, 'NEED_PLAYERS');
  const status = await api('status', id);
  assert.equal(status.commandBudget.used, 0);
  assert.deepEqual(status.refusalBudgets.p1, { used: 1, remaining: 1023, limit: 1024, warning: false });
  assert.equal(status.refusalBudgets.p2.used, 0);
  const ready = await api('open', { ...open, roomId: 'waiting' });
  const initial = (await api('/admin/capacity')).rejected;
  await api('/admin/drain', { draining: true });
  await api('rotate', { roomId: 'waiting', generation: ready.generation, reason: 'settled', requestId: 'next' }, 503);
  assert.equal((await api('/admin/capacity')).rejected, initial + 1);
  await api('rotate', { ...id, reason: 'settled', requestId: 'new' }, 503);
  assert.equal((await api('/admin/capacity')).rejected, initial + 2);
  assert.equal((await join(id)).current.matchId, generation);
  assert.equal((await api('status', id)).state, 'active');
  await api('close', { ...id, reason: 'dissolved' });
  await api('open', { ...open, previousGeneration: generation, requestId: 'new' }, 503);
});
