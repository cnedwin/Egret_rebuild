// SPDX-License-Identifier: Apache-2.0
// Run against EGS_BIN with generation-aware table admission.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { binary, connect, request, startService } from './support.mjs';

const source = new URL('../', import.meta.url);
const prefix = '/v1/admin/matches/';
async function service(t, stock = false) {
  const project = await mkdtemp(join(tmpdir(), 'egs-lamps-'));
  const records = join(project, 'records');
  const cleanup = () => rm(project, { recursive: true, force: true, maxRetries: 3 });
  try {
    // An independent fixture uses the local SDK file and needs no Wing checkout.
    for (const name of ['rules', 'worker.mjs', 'play', 'client'])
      await cp(new URL(name, source), join(project, name), { recursive: true });
    await writeFile(join(project, 'LICENSE'), 'SPDX-License-Identifier: Apache-2.0\n');
    await copyFile(new URL('examples/referee/game.json', source), join(project, 'game.json'));
    if (!stock) await copyFile(new URL('examples/referee/quest.ts', source), join(project, 'rules/quest.ts'));
    const run = await startService(t, 'quest', undefined, { TEMP: tmpdir(), TMP: tmpdir() },
      ['--project', project, '--record-dir', records]);
    t.after(cleanup);
    const post = (path, body, credential = run.admin) => fetch(run.url + prefix + path, {
      method: 'POST', headers: credential ? { authorization: 'Bearer ' + credential } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body)
    });
    async function admin(path, body, expected = 200) {
      const res = await post(path, body);
      assert.equal(res.status, expected, path);
      if (path === 'referee') assert.equal(res.headers.get('cache-control'), 'no-store');
      return res.json();
    }
    return { ...run, records, project, post, admin };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

test('referee authenticates before bounded parsing and rejects query strings', async t => {
  const { post } = await service(t);
  const huge = 'x'.repeat(16385);
  assert.equal((await post('referee', huge, null)).status, 401);
  assert.equal((await post('referee', huge, 'invalid')).status, 401);
  assert.equal((await post('referee', huge)).status, 413);
  assert.equal((await post('referee?x=1', huge)).status, 400);
  const read = { roomId: 'absent', generation: 'a'.repeat(32), action: { op: 'read' } };
  assert.equal((await post('referee', JSON.stringify(read).padEnd(1025))).status, 413);
  assert.equal((await post('referee', { ...read, seat: 'system' })).status, 400);
  assert.equal((await post('referee', { ...read, action: { op: 'read', nowMs: 1 } })).status, 400);
  assert.ok([404, 409, 410].includes((await post('referee', read)).status));
});

async function open(t, run, roomId, watch) {
  const { admin } = run;
  const opened = await admin('open', { roomId, requestId: randomUUID() });
  assert.equal(opened.roomId, roomId);
  const match = { roomId, generation: opened.generation };
  const dormant = await run.post('referee', { ...match, action: { op: 'read' } });
  assert.ok([404, 409, 410].includes(dormant.status), 'reads must not create an actor');
  assert.equal((await admin('status', match)).seq, '0');
  const clients = {};
  for (const seat of ['p1', 'p2', 'p3', 'p4', ...(watch ? ['spectator'] : [])]) {
    const { grant } = await admin('grant', { ...match, seat });
    const res = await fetch(run.url + '/v1/session', { method: 'POST', headers: { authorization: 'Bearer ' + grant } });
    assert.equal(res.status, 200);
    const { ticket } = await res.json();
    if (seat === 'p1') {
      for (const credential of [grant, ticket]) {
        assert.equal((await run.post('referee', { ...match, action: { op: 'read' } }, credential)).status, 401);
      }
    }
    const player = await connect(t, { ...run, roomId, tickets: { [seat]: ticket } }, seat);
    assert.equal(player.current.type, 'view');
    assert.equal(player.current.matchId, match.generation);
    clients[seat] = player;
  }
  const { p1 } = clients;
  assert.equal((await p1.send(request(p1, 'start'))).accepted, true);
  const status = () => admin('status', match);
  const before = await status();
  const ref = (action, code) => admin('referee', { ...match, action }, code);
  return { match, clients, before, status, ref, read: () => ref({ op: 'read' }) };
}

test('managed Quest compares actual player receipts, rejects races, replays and fences old generations',
  { timeout: 45000 }, async t => {
    const stock = await service(t, true);
    const base = await open(t, stock, 'plain', false);
    for (const seat of ['p1', 'p2']) {
      const player = base.clients[seat];
      const { view } = await player.until(m => m.view.turn === seat && m.view.phase === 'playing');
      assert.equal((await player.send(request(player, 'choose', { choice: view.choices[0].choice }))).accepted, true);
    }
    const after = await base.status();
    const twoPlayers = after.commandBudget.used - base.before.commandBudget.used;
    assert.equal(twoPlayers, 2);
    assert.equal(BigInt(after.seq) - BigInt(base.before.seq), 2n);
    await stock.admin('close', { ...base.match, reason: 'dissolved' });

    const run = await service(t);
    const { match, clients, before, status, read, ref } = await open(t, run, 'lamps', true);
    const { p1, p2, spectator } = clients;
    for (const player of [p1, spectator]) {
      assert.equal((await player.send(request(player, 'referee', { op: 'resolve' }))).error, 'FORBIDDEN');
    }
    const move = request(p1, 'choose', { choice: 1 });
    const result = await p1.send(move);
    assert.equal(result.accepted, true);
    const pending = await read();
    assert.equal(result.seq, pending.seq);
    assert.deepEqual(pending.referee.pending, { seat: 'p1', intentSeq: pending.seq, choice: 1 });
    for (const [seat, player] of Object.entries(clients)) {
      const { view } = await player.until(row => row.seq === pending.seq);
      assert.deepEqual(view, pending.views[seat]);
      assert.ok(!('refereeV1' in view));
      if (seat === 'spectator') assert.ok(!('private' in view));
      else assert.equal(view.private.submitted, seat === 'p1' ? 1 : null);
    }
    const resolve = { op: 'resolve', requestId: randomUUID(), expectedSeq: pending.seq, intentSeq: pending.seq, choice: 3 };
    assert.equal((await ref({ ...resolve, intentSeq: '1' }, 422)).error, 'STALE_INTENT');
    const [a, b] = await Promise.all([ref(resolve), ref(resolve)]);
    assert.deepEqual(a, b);
    assert.equal(a.accepted, true);
    assert.equal((await ref({ ...resolve, choice: 0 }, 409)).error, 'REQUEST_CONFLICT');
    assert.equal((await ref({ ...resolve, requestId: randomUUID() }, 409)).error, 'STALE_SEQ');
    assert.deepEqual(await p1.send(move), result);
    assert.equal((await p1.until(row => row.seq === a.seq)).view.private.certified, 3);
    const observed = await status();
    const withReferee = observed.commandBudget.used - before.commandBudget.used;
    assert.equal(withReferee, 1);
    assert.equal(BigInt(observed.seq) - BigInt(before.seq), 2n);
    t.diagnostic(JSON.stringify({ commitsPerCase: 2, playerReceipts: { twoPlayers, withReferee } }));

    const { referee, serverNowMs, seq } = await read();
    assert.equal(referee.pending, null);
    const timer = { op: 'timer', expectedSeq: seq, requestId: randomUUID(), timerId: referee.timer.timerId };
    assert.equal((await ref(timer, 422)).error, 'TOO_EARLY');
    await wait(Math.max(0, referee.timer.dueMs - serverNowMs) + 50);
    assert.equal((await read()).seq, seq, 'no automatic timer or extra player');
    const fired = await ref(timer);
    assert.deepEqual(await ref(timer), fired);
    assert.deepEqual(await ref(resolve), a);
    assert.equal((await status()).commandBudget.used, observed.commandBudget.used);
    assert.equal((await p2.until(m => m.seq === fired.seq)).view.scores.p2, 0);
    for (const seat of ['p3', 'p4']) {
      const player = clients[seat];
      await player.until(m => m.view.turn === seat);
      const submitted = await player.send(request(player, 'choose', { choice: 0 }));
      assert.equal(submitted.accepted, true);
      const intent = { requestId: randomUUID(), expectedSeq: submitted.seq, intentSeq: submitted.seq };
      if (seat === 'p3') {
        const seats = ['p1', 'p2', 'p3', 'p4'];
        const fields = Object.fromEntries(seats.map(s => [s, { token: randomUUID() }]));
        const publish = { op: 'publish', ...intent, public: { channel: 0 }, private: fields };
        assert.equal((await ref({ ...publish, private: { p1: fields.p1 } }, 422)).error, 'INVALID_RECIPIENTS');
        assert.equal((await run.post('referee', { ...match, action: { ...publish, private: { spectator: {} } } })).status, 400);
        const ack = await ref(publish);
        assert.deepEqual(await ref(publish), ack);
        for (const [recipient, client] of Object.entries(clients)) {
          const { view } = await client.until(f => f.seq === ack.seq);
          assert.equal(view.channel, 0);
          assert.equal(view.private?.token, fields[recipient]?.token);
          for (const other of seats.filter(s => s !== recipient))
            assert.ok(!JSON.stringify(view).includes(fields[other].token));
        }
        assert.equal((await read()).rulingBudget.remaining, 4093);
      } else {
        await ref({ op: 'resolve', ...intent, choice: 0 });
      }
    }
    const end = await read();
    assert.equal(end.views.spectator.phase, 'finished');
    assert.deepEqual(await ref(resolve), a);
    await run.admin('close', { ...match, reason: 'settled' });
    const file = join(run.records, match.generation + '.egs');
    const replay = JSON.parse(execFileSync(binary, ['--project', run.project, 'replay', file],
      { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: tmpdir(), TMP: tmpdir() } }));
    assert.equal(String(replay.steps), end.seq);
    assert.equal(replay.winner, end.views.spectator.winner);
    const rows = (await readFile(file, 'utf8')).trim().split('\n').slice(1).map(line => JSON.parse(line));
    const rulings = rows.filter(row => row.input.type === 'referee');
    assert.equal(rulings.length, 4);
    assert.ok(rulings.every(row => row.input.seat === 'system'));
    const next = await run.admin('open', { roomId: match.roomId, previousGeneration: match.generation, requestId: randomUUID() });
    assert.notEqual(next.generation, match.generation);
    const fresh = { roomId: match.roomId, generation: next.generation };
    const { grant } = await run.admin('grant', { ...fresh, seat: 'p1' });
    const session = await fetch(run.url + '/v1/session', { method: 'POST', headers: { authorization: 'Bearer ' + grant } });
    assert.equal(session.status, 200);
    const owner = await connect(t, { ...run, roomId: fresh.roomId, tickets: { p1: (await session.json()).ticket } }, 'p1');
    assert.equal(owner.current.matchId, next.generation);
    for (const action of [{ op: 'read' }, resolve]) {
      assert.ok([404, 409, 410].includes((await run.post('referee', { ...match, action })).status));
    }
    assert.equal((await run.admin('status', fresh)).seq, owner.current.seq);
    await run.admin('close', { ...fresh, reason: 'dissolved' });
  });
