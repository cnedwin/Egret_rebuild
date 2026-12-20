// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { connect, request } from './support.mjs';
import { authorize, capacity, fixture, payload, serve } from './stateless-fixture.mjs';

async function post(host, path, body, token = host.admin) {
  const response = await fetch(host.url + '/v1/' + path, {
    method: 'POST', headers: { authorization: 'Bearer ' + token },
    body: JSON.stringify(body)
  });
  assert.equal(response.status, 200, path);
  return response.json();
}

async function joinTable(t, host, roomId) {
  const { generation } = await post(host, 'admin/matches/open', { roomId, requestId: 'open-' + roomId });
  const table = { roomId, generation };
  const { grant } = await post(host, 'admin/matches/grant', { ...table, seat: 'p1' });
  const { ticket } = await post(host, 'session', undefined, grant);
  const player = await connect(t, { ...host, roomId, tickets: { p1: ticket } }, 'p1');
  assert.equal(player.current.matchId, generation);
  return {
    player,
    async close() {
      const result = await post(host, 'admin/matches/close', { ...table, reason: 'dissolved' });
      assert.equal(result.state, 'closed');
      const terminal = await player.until(frame => frame.type === 'error');
      assert.equal(terminal.error, 'MATCH_CLOSED');
    }
  };
}

async function check(host, workers, rooms, expected) {
  const response = await fetch(host.url + '/healthz');
  assert.equal(response.status, 200);
  const health = await response.json();
  const report = await capacity(host);
  assert.equal(report.activeRooms, rooms);
  assert.equal(health.ruleWorkers, workers);
  assert.equal(health.ruleProcesses, undefined);
  assert.equal(report.ruleWorkers, workers);
  assert.deepEqual(report.ruleProcesses, expected);
}

test('rule process handles follow match closure and worker replacement', { timeout: 30000 }, async t => {
  const { root, hash } = fixture(t);
  for (const workers of [0, 2]) {
    await t.test(workers ? 'shared' : 'private', async child => {
      const args = workers ? authorize(hash, workers) : [];
      const host = await serve(child, root, ['--players', '2', ...args]);
      // Startup evaluates init once. Only the shared pool keeps that child.
      const warm = { private: 0, shared: 1, spawned: 1 };
      await check(host, workers, 0, workers ? warm : { private: 0, shared: 0, spawned: 1 });

      // Sequential joins reuse a single child even with two configured slots.
      const first = await joinTable(child, host, 'first');
      const second = await joinTable(child, host, 'second');
      await check(host, workers, 2, workers ? warm : { private: 2, shared: 0, spawned: 3 });
      await first.close();
      await check(host, workers, 1, workers ? warm : { private: 1, shared: 0, spawned: 3 });

      // A rule fault retires the handle without ending the remaining match.
      const { player } = second;
      const fault = await player.send(request(player, 'buzz', { fault: true }));
      assert.equal(fault.error, 'RULES_FAILED');
      const spawned = workers ? 1 : 3;
      await check(host, workers, 1, { private: 0, shared: 0, spawned });
      const next = await player.send(request(player, 'buzz', payload(2, 1)));
      assert.equal(next.accepted, true);
      await check(host, workers, 1, { private: workers ? 0 : 1, shared: workers ? 1 : 0, spawned: spawned + 1 });
      await second.close();
      await check(host, workers, 0, { private: 0, shared: workers ? 1 : 0, spawned: spawned + 1 });
    });
  }
});
