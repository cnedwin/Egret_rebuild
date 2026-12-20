// SPDX-License-Identifier: Apache-2.0
// Opt-in turn-table admission. Only the temporary public density project is served.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { binary, connect } from './support.mjs';
import { launch, prepare } from './density/host.mjs';
import { createTable } from './density/client.mjs';

const tables = ['--turn-tables', '256'];
const budget = ['--turn-memory-mib', '32'];
const matches = '/v1/admin/matches/';
let project;
before(async () => { project = await prepare(); });
after(async () => { await project?.cleanup(); });

async function api(host, path, body, expected = 200, key = host.admin) {
  const response = await fetch(host.url + path, {
    method: path === '/v1/admin/capacity' ? 'GET' : 'POST',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (response.status !== 200 || expected !== 200) {
    await response.body?.cancel();
    assert.equal(response.status, expected, path);
    return;
  }
  return response.json();
}

// Use the full report: host.capacity() intentionally returns only selected fields.
const capacity = host => api(host, '/v1/admin/capacity');

// Fresh, distinct IDs prevent a previous managed booking from causing a spurious 409.
async function legacy(host, status) {
  await api(host, '/v1/rooms', { roomId: 'legacy-room' }, status);
  await api(host, '/v1/grants', { roomId: 'legacy-grant', seat: 'p1' }, status);
}

test('ordinary serve stays compatible and invalid turn-table profiles fail before listening', async () => {
  // Verify the fixture against launch()'s reviewed pin before any manual CLI probes.
  const host = await launch(project, { workers: 1, timings: false });
  try {
    const report = await capacity(host);
    assert.equal(report.roomLimit, 64);
    assert.equal(report.connectionLimit, 512);
    assert.ok(!('turnTables' in report));
    await legacy(host, 200);
  } finally { await host.stop(); }

  const pool = ['--rule-workers', '1'];
  const pin = ['--stateless-rules-sha256', project.rulesHash];
  // launch() supplies both the pin and --game quest. Exercise invalid combinations
  // directly, with valid credentials and EOF so an unexpected success exits promptly.
  function reject(args, reason, game = 'quest', env = {}) {
    const result = spawnSync(binary, ['--project', project.root, 'serve', '--bind', '127.0.0.1',
      '--port', '0', '--game', game, ...args], {
      windowsHide: true, timeout: 6000, encoding: 'utf8', input: '',
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
        TEMP: tmpdir(), TMP: tmpdir(), TMPDIR: tmpdir(), EGS_MANAGED_CHILD: '1',
        EGS_SECRET: randomBytes(32).toString('hex'), EGS_ADMIN_KEY: randomBytes(32).toString('hex'), ...env },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, 'Expected a configuration refusal');
    assert.ok(!result.stdout.trim(), 'Invalid host reported readiness');
    assert.doesNotMatch(result.stderr, /unexpected argument|unrecognized option|panicked at/i);
    assert.match(result.stderr, reason);
  }
  reject([...tables, ...pool], /--turn-tables.*pinned/i);
  reject([...tables, ...pin], /explicit --rule-workers/);
  reject([...tables, ...pin, '--rule-workers', '0'], /1 to 64 stateless rule workers/);
  reject([...tables, ...pool, '--stateless-rules-sha256', '0'.repeat(64)], /complete rulesHash/);
  reject([...tables, ...pool, ...pin, '--players', '4', '--min-players', '4'], /--turn-tables.*Quest/i, 'buzzer');
  reject([...tables, ...pool, ...pin, '--min-players', '2'], /--turn-tables.*four/i);
  reject([...tables, ...pool, ...pin], /standalone serve/, 'quest', { EGS_DATABASE_URL: 'unused' });
  reject([...budget, ...pool, ...pin], /--turn-memory-mib requires --turn-tables/);
});

test('256 turn tables require managed four-seat generations and reserve 64 reconnect slots', async () => {
  const host = await launch(project, { workers: 1, timings: false, extra: tables });
  try {
    const report = await capacity(host);
    assert.equal(report.roomLimit, 256);
    assert.equal(report.connectionLimit, 1088);
    assert.equal(report.ruleWorkers, 1);
    assert.equal(report.layoutCapacity.storage, 'memory');
    assert.equal(report.turnTables.eventDriven, true);
    assert.equal(report.turnTables.overlapSlots, 64);
    await legacy(host, 409);
    const open = { roomId: 'managed', requestId: randomUUID() };
    await api(host, matches + 'open', open, 401, 'invalid');
    for (const room of [{ playerCount: 2, minPlayers: 2 }, { playerCount: 4, minPlayers: 2 }]) {
      await api(host, matches + 'open', { ...open, requestId: randomUUID(), room }, 400);
    }
    const ready = await api(host, matches + 'open', open);
    assert.equal(ready.state, 'ready');
    assert.equal(ready.room.playerCount, 4);
    assert.equal(ready.room.minPlayers, 4);
    await api(host, matches + 'grant', { roomId: open.roomId, generation: ready.generation, seat: 'spectator' }, 400);
    assert.equal((await capacity(host)).activeRooms, 0);
    await api(host, matches + 'close', { roomId: open.roomId, generation: ready.generation, reason: 'dissolved' });
  } finally { await host.stop(); }
});

async function connections(host, count) {
  const deadline = performance.now() + 3000;
  for (;;) {
    const report = await capacity(host);
    if (report.connections === count) return report;
    assert.ok(performance.now() < deadline, 'Socket count did not converge to ' + count);
    await wait(15);
  }
}

test('32 MiB admits eight active tables, retains disconnected seats and recycles settled capacity',
  { timeout: 45000 }, async t => {
    const host = await launch(project, { workers: 2, timings: false, extra: [...tables, ...budget] });
    const live = [];
    const open = async (roomId, previousGeneration) => {
      const table = await createTable({ ...host, roomId, previousGeneration, observe() {} });
      live.push(table);
      return table;
    };
    const ninth = { roomId: 'table-9', requestId: randomUUID() };
    let returned;
    try {
      for (let i = 1; i <= 8; i++) await open('table-' + i);
      const full = await connections(host, 32);
      assert.equal(full.roomLimit, 8);
      assert.equal(full.connectionLimit, 96);
      assert.equal(full.activeRooms, 8);
      assert.equal(full.availableRooms, 0);
      assert.equal(full.turnTables.requested, 256);
      assert.equal(full.turnTables.budgetMiB, 32);
      assert.equal(full.turnTables.perTableMiB, 4);
      assert.equal(full.turnTables.reservedMiB, 32);
      assert.equal(full.turnTables.remainingMiB, 0);
      assert.equal(full.ruleWorkers, 2);
      assert.equal(full.ruleProcesses.private, 0);
      await api(host, matches + 'open', ninth, 503);

      // A real decision proves the counter is live. Empty ticks can return IDLE
      // without changing seq, so check worker calls while all 32 seats are online.
      const [first, second] = live;
      const decision = await first.step();
      const before = await capacity(host);
      assert.ok(Number.isSafeInteger(before.ruleCalls) && before.ruleCalls > full.ruleCalls);
      await wait(1200);
      const idle = await capacity(host);
      assert.equal(idle.ruleCalls, before.ruleCalls);
      assert.equal(idle.activeRooms, 8);
      assert.equal(idle.connections, 32);

      // A live replacement must evict the old socket and retain its private snapshot.
      await first.rejoin('p1');
      assert.equal((await connections(host, 32)).activeRooms, 8);
      const match = { roomId: 'table-1', generation: first.generation };
      const saved = await api(host, matches + 'referee', { ...match, action: { op: 'read' } });
      assert.ok(saved.views.p1.private.marker);
      first.dispose(); // Normal socket closes only, no administrative close.
      const offline = await connections(host, 28);
      assert.equal(offline.activeRooms, 8);
      assert.equal(offline.turnTables.reservedMiB, 32);
      await api(host, matches + 'open', ninth, 503);
      const held = await api(host, matches + 'status', match);
      assert.equal(held.state, 'active');
      assert.equal(held.seq, decision.seq);
      const { grant } = await api(host, matches + 'grant', { ...match, seat: 'p1' });
      const { ticket } = await api(host, '/v1/session', undefined, 200, grant);
      returned = await connect(t, { url: host.url, game: 'quest', roomId: match.roomId, tickets: { p1: ticket } }, 'p1');
      assert.equal(returned.current.matchId, match.generation);
      assert.equal(returned.current.seq, decision.seq);
      assert.ok(isDeepStrictEqual(returned.current.view, saved.views.p1), 'Reconnected private view changed');

      // Wait past the delegation deadline without a rule tick. A disconnected
      // seat is put under controller management and a return reverses it.
      returned.ws.close();
      await connections(host, 28);
      const deadline = performance.now() + 6000;
      let delegated;
      do {
        await wait(100);
        delegated = await api(host, matches + 'referee', { ...match, action: { op: 'read' } });
      } while (!delegated.views.p1.bots.includes('p1') && performance.now() < deadline);
      assert.ok(delegated.views.p1.bots.includes('p1'));
      const back = await api(host, matches + 'grant', { ...match, seat: 'p1' });
      const fresh = await api(host, '/v1/session', undefined, 200, back.grant);
      returned = await connect(t, { url: host.url, game: 'quest', roomId: match.roomId, tickets: { p1: fresh.ticket } }, 'p1');
      assert.ok(!returned.current.view.bots.includes('p1'));
      assert.equal(returned.current.view.private.marker, saved.views.p1.private.marker);
      assert.deepEqual(returned.current.view.scores, saved.views.p1.scores);

      // Settle a complete eight-hand match. Time through all four joins and start,
      // not just a successful layout reservation or a decrease in activeRooms.
      for (let i = 0; i < 32; i++) assert.equal((await second.step()).finished, i === 31);
      await second.close('settled');
      const start = performance.now();
      let replacement;
      while (!replacement) {
        try { replacement = await open(ninth.roomId); }
        catch (error) {
          if (error.message !== 'HTTP_open_503' || performance.now() - start >= 2000) throw error;
          await wait(20);
        }
      }
      assert.ok(performance.now() - start <= 2000, 'Ninth table did not start within 2 seconds of close');
      assert.equal((await capacity(host)).activeRooms, 8);
      await replacement.step();
      await api(host, matches + 'open', { roomId: 'table-10', requestId: randomUUID() }, 503);
      await replacement.close('dissolved');
      assert.equal((await capacity(host)).turnTables.remainingMiB, 4);
      const next = await open('table-2', second.generation);
      assert.notEqual(next.generation, second.generation);
      assert.equal((await capacity(host)).activeRooms, 8);
    } finally {
      returned?.ws.close();
      for (const table of live) table.dispose();
      await host.stop();
    }
  });
