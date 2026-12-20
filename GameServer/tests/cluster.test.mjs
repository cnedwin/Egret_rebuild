// SPDX-License-Identifier: Apache-2.0
// Run against a disposable PostgreSQL database on loopback. Each case uses
// a new room. It leaves the durable records available for inspection.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { binary, connect, request, server } from './support.mjs';
import { evaluate } from '../rules/index.ts';
import { auditDribble, auditReceipts, auditTakeover, readRoom } from '../deploy/cluster-audit.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;
const audit = process.env.EGS_PG_AUDIT === '1';
const options = { timeout: 40000, skip: !database && 'requires EGS_TEST_DATABASE_URL' };
const host = '127.0.0.1';
const leaseExpiry = 4300;
const run = promisify(execFile);

// Keep peer addresses stable across process restarts. For a partition, close
// only the connections passing through this test's dedicated database relay.
async function relay(t, target) {
  const sockets = new Set();
  const pairs = new Map();
  let droppedBytes = 0;
  const listener = createServer(client => {
    if (!target) return client.destroy();
    const upstream = createConnection(target);
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.setNoDelay(true);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => {
        sockets.delete(socket);
        pairs.delete(upstream);
        client.destroy();
        upstream.destroy();
      });
    }
    pairs.set(upstream, client);
    client.pipe(upstream).pipe(client);
  });
  listener.listen(0, host);
  await once(listener, 'listening');
  function route(port) {
    target = port && { host, port };
    for (const socket of sockets) socket.destroy();
  }
  t.after(async () => {
    route(null);
    await new Promise(resolve => listener.close(resolve));
  });
  return {
    port: listener.address().port, route,
    blockReplies() {
      assert.equal(pairs.size, 1);
      for (const [upstream, client] of pairs) {
        upstream.unpipe(client);
        upstream.on('data', data => { droppedBytes += data.length; });
        upstream.resume();
      }
    },
    get droppedBytes() { return droppedBytes; }
  };
}

async function cluster(t, ids, game = 'buzzer') {
  const url = new URL(database);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.equal(url.hostname, host, 'Use a disposable PostgreSQL URL on 127.0.0.1');
  for (const field of ['host', 'hostaddr', 'port']) assert.ok(!url.searchParams.has(field));
  const pgPort = Number(url.port || 5432);
  const secret = randomBytes(32).toString('hex');
  const defaultRoom = 'test-' + randomUUID();
  const peers = new Map();
  for (const id of ids) peers.set(id, await relay(t));
  return async (id, { seed = 42, roomId = defaultRoom, project } = {}) => {
    const args = ['--node-id', id, '--room-id', roomId, '--seed', String(seed), '--game', game];
    if (project) args.push('--project', project);
    for (const [peer, endpoint] of peers) {
      if (peer !== id) args.push('--peer', peer + '=' + host + ':' + endpoint.port);
    }
    const pg = await relay(t, { host, port: pgPort });
    const local = new URL(url);
    local.port = String(pg.port);
    const node = await server(t, args, { EGS_SECRET: secret, EGS_DATABASE_URL: local.href });
    assert.equal(node.roomId, roomId);
    peers.get(id).route(node.port);
    const health = await (await fetch(node.url + '/healthz')).json();
    assert.equal(health.version, 1);
    assert.equal(health.nodeId.split('@')[0], id);
    return {
      ...node,
      settingsId: health.buildHash,
      disconnectDatabase: () => pg.route(null),
      reconnectDatabase: () => pg.route(pgPort),
      async crash() {
        const exit = once(node.child, 'exit');
        assert.equal(node.child.kill('SIGKILL'), true);
        await exit;
        peers.get(id).route(null);
      }
    };
  };
}

async function refused(t, node, seat) {
  const ws = new WebSocket(node.url.replace('http', 'ws') + '/v1/socket');
  t.after(() => ws.close());
  await once(ws, 'open');
  const response = new Promise(resolve => {
    ws.onmessage = event => resolve(JSON.parse(event.data));
    ws.onclose = () => resolve(null);
  });
  ws.send(JSON.stringify({
    version: 1, type: 'join', roomId: node.roomId, game: node.game, ticket: node.tickets[seat]
  }));
  const message = await response;
  if (message) assert.equal(message.error, 'ROOM_UNAVAILABLE');
  ws.close();
}

async function checkReplay(t, roomId, steps, game = 'buzzer') {
  const folder = await mkdtemp(join(tmpdir(), 'egs-export-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, 'match.egs');
  const args = ['export-replay', '--room-id', roomId, '--output', file, '--game', game];
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_DATABASE_URL: database };
  await assert.rejects(run(binary, [...args, '--seed', '100'], { env }), /room build mismatch/);
  await assert.rejects(access(file), { code: 'ENOENT' });
  await run(binary, args, { env });
  const [, ...events] = (await readFile(file, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(events.length, Number(steps));
  assert.equal(events.filter(row => row.input.type === 'start').length, 1);
  const replay = JSON.parse((await run(binary, ['replay', file])).stdout);
  assert.equal(replay.winner, game === 'dribble' ? 'team' : 'p1');
  assert.equal(replay.steps, events.length);
}

function answerFor(view) {
  const [, left, right] = /^(\d+) \+ (\d+) = \?$/.exec(view.question);
  return { choice: view.choices.indexOf(Number(left) + Number(right)) };
}

test('gateway crash preserves ownership, owner crash restores a live match and original receipts', options, async t => {
  const boot = await cluster(t, ['a', 'b', 'c']);
  const a = await boot('a');
  const b = await boot('b');
  const c = await boot('c');
  const p2 = await connect(t, b, 'p2');
  const first = await connect(t, a, 'p1', { ticket: b.tickets.p1 });
  const { matchId, epoch } = p2.current;
  const start = request(first, 'start');
  const started = await first.send(start);
  assert.ok(started.accepted);
  await p2.until(frame => frame.view.phase === 'playing');

  await a.crash();
  const gateway = await connect(t, c, 'p1', { ticket: a.tickets.p1 });
  assert.equal(gateway.current.matchId, matchId);
  assert.equal(gateway.current.epoch, epoch);
  assert.deepEqual(await gateway.send(start), started);
  const restoredA = await boot('a');
  const buzz = request(gateway, 'buzz');
  const held = await gateway.send(buzz);
  assert.ok(held.accepted);
  await p2.until(frame => frame.view.holder === 'p1');
  const disputed = request(p2, 'buzz');
  const denied = await p2.send(disputed);
  assert.equal(denied.error, 'BUZZ_TAKEN');
  assert.equal(denied.accepted, false);

  await b.crash();
  const restoredB = await boot('b');
  await refused(t, restoredB, 'p1');
  await wait(leaseExpiry);
  const p1 = await connect(t, restoredA, 'p1', { ticket: a.tickets.p1 });
  assert.equal(p1.current.matchId, matchId);
  assert.ok(BigInt(p1.current.epoch) > BigInt(epoch));
  assert.equal(p1.current.view.holder, 'p1');
  assert.deepEqual(await p1.send(buzz), held);
  assert.equal((await p1.send({ ...request(p1, 'answer', { choice: 0 }), epoch })).error, 'STALE_EPOCH');
  const spectator = await connect(t, restoredB, 'spectator');
  assert.equal(spectator.current.epoch, p1.current.epoch);
  const second = await connect(t, c, 'p2');

  for (let score = 1; score <= 5; score++) {
    if (score > 1) assert.ok((await p1.send(request(p1, 'buzz'))).accepted);
    const { view } = await p1.until(frame => frame.view.holder === 'p1');
    const answer = request(p1, 'answer', answerFor(view));
    const receipt = await p1.send(answer);
    assert.ok(receipt.accepted);
    assert.deepEqual(await p1.send(answer), receipt);
    await spectator.until(frame => frame.view.scores.p1 === score);
    if (score === 1) {
      // The new round is open, but the old refusal must stay bound to its original epoch.
      assert.deepEqual(await second.send(disputed), denied);
      assert.equal((await second.send({ ...disputed, epoch: p1.current.epoch })).error, 'COMMAND_CONFLICT');
    }
  }
  assert.equal(spectator.current.view.winner, 'p1');
  await checkReplay(t, a.roomId, spectator.current.seq);
});

test('accepted commands live outside the hot snapshot and remain idempotent across nodes',
  { ...options, skip: !database || !audit }, async t => {
    const boot = await cluster(t, ['a', 'b']);
    const a = await boot('a');
    const b = await boot('b');
    const first = await connect(t, a, 'p1');
    await connect(t, a, 'p2');
    const command = request(first, 'start');
    const receipt = await first.send(command);
    assert.ok(receipt.accepted);
    const stored = await readRoom(database, a.roomId);
    assert.equal(stored.snapshot.receiptCount, 1);
    assert.equal(Object.hasOwn(stored.snapshot, 'receipts'), false);
    assert.equal(JSON.stringify(stored.snapshot).includes(command.commandId), false);
    assert.equal(Object.keys(stored.receipts).length, 1);
    auditReceipts(stored, [['p1', command, receipt]], null);
    await a.crash();
    await wait(leaseExpiry);
    const resumed = await connect(t, b, 'p1');
    assert.deepEqual(await resumed.send(command), receipt);
    assert.equal((await resumed.send({ ...command, payload: { changed: true } })).error, 'COMMAND_CONFLICT');
    const recovered = await readRoom(database, a.roomId);
    assert.deepEqual(recovered.receipts, stored.receipts);
    assert.equal(recovered.snapshot.receiptCount, 1);
  });

test('database partition prevents acknowledgement, another owner can commit after expiry', options, async t => {
  const boot = await cluster(t, ['a', 'b', 'c']);
  const a = await boot('a');
  const b = await boot('b');
  const c = await boot('c');
  const p1 = await connect(t, a, 'p1');
  await connect(t, b, 'p2');
  const start = request(p1, 'start');
  const committed = p1.current.seq;
  const closed = once(p1.ws, 'close');
  a.disconnectDatabase();
  p1.ws.send(JSON.stringify(start));
  await closed;
  assert.equal(p1.current.error, 'ROOM_UNAVAILABLE');
  assert.ok(!p1.frames.some(row => row.commandId === start.commandId && row.accepted));
  await wait(leaseExpiry);
  const resumed = await connect(t, c, 'p1');
  assert.equal(resumed.current.matchId, start.matchId);
  assert.equal(resumed.current.seq, committed);
  assert.equal(resumed.current.view.phase, 'waiting');
  assert.ok(BigInt(resumed.current.epoch) > BigInt(start.epoch));
  a.reconnectDatabase();
  const throughOldOwner = await connect(t, a, 'p2');
  assert.equal(throughOldOwner.current.epoch, resumed.current.epoch);
  assert.equal((await resumed.send(start)).error, 'STALE_EPOCH');
  assert.ok((await resumed.send(request(resumed, 'start'))).accepted);
  await throughOldOwner.until(frame => frame.view.phase === 'playing');
});

test('a database partition at match point never publishes an uncommitted winner', options, async t => {
  const boot = await cluster(t, ['a', 'b', 'c']);
  const a = await boot('a');
  const b = await boot('b');
  const c = await boot('c');
  const player = await connect(t, a, 'p1');
  await connect(t, b, 'p2');
  const spectator = await connect(t, c, 'spectator');
  assert.ok((await player.send(request(player, 'start'))).accepted);
  for (let n = 1; n <= 4; n++) {
    assert.ok((await player.send(request(player, 'buzz'))).accepted);
    const answer = request(player, 'answer', answerFor(player.current.view));
    assert.ok((await player.send(answer)).accepted);
    await spectator.until(x => x.view.scores.p1 === n);
  }
  const held = await player.send(request(player, 'buzz'));
  assert.ok(held.accepted);
  const matchPoint = request(player, 'answer', answerFor(player.current.view));
  const closed = once(player.ws, 'close');
  a.disconnectDatabase();
  player.ws.send(JSON.stringify(matchPoint));
  await closed;
  assert.ok(!player.frames.some(row => row.commandId === matchPoint.commandId && row.accepted));
  assert.ok(!spectator.frames.some(row => row.view?.phase === 'finished'));
  await wait(leaseExpiry);
  const recovered = await connect(t, c, 'p1');
  assert.equal(recovered.current.seq, held.seq);
  assert.equal(recovered.current.view.scores.p1, 4);
  assert.equal(recovered.current.view.holder, 'p1');
  assert.equal((await recovered.send(matchPoint)).error, 'STALE_EPOCH');
  const final = request(recovered, 'answer', matchPoint.payload);
  const receipt = await recovered.send(final);
  assert.ok(receipt.accepted);
  assert.deepEqual(await recovered.send(final), receipt);
  assert.equal(recovered.current.view.winner, 'p1');
  await checkReplay(t, a.roomId, receipt.seq);
});

test('a room rejects changed settings and reopens with the original build and seed', options, async t => {
  const boot = await cluster(t, ['a']);
  const first = await boot('a');
  const original = (await connect(t, first, 'p1')).current;
  await first.crash();
  await wait(leaseExpiry);
  const changed = await boot('a', { seed: 100 });
  await refused(t, changed, 'p1');
  await changed.crash();
  const rollback = await boot('a');
  const recovered = (await connect(t, rollback, 'p1', { ticket: first.tickets.p1 })).current;
  assert.equal(recovered.matchId, original.matchId);
  assert.equal(recovered.seq, original.seq);
  assert.ok(BigInt(recovered.epoch) > BigInt(original.epoch));
  assert.deepEqual(recovered.view, original.view);
});

test('two project builds serve distinct rooms and roll new admissions back without changing old games', options, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'egs-rollout-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
  async function build(name, targetScore) {
    const source = join(temp, name);
    const project = join(temp, name + '-dist');
    await run(binary, ['new', source, '--template', 'buzzer'], { env });
    const path = join(source, 'game.json');
    const game = JSON.parse(await readFile(path, 'utf8'));
    Object.assign(game.config, { targetScore, questionMs: 60000, botDelayMs: 50000 });
    await writeFile(path, JSON.stringify(game) + '\n');
    const output = await run(binary, ['--project', source, 'build', '--output', project], { env });
    return { ...JSON.parse(output.stdout), project, config: game.config };
  }
  const stable = await build('stable', 5);
  const canary = await build('canary', 3);
  assert.equal(stable.rulesHash, canary.rulesHash);
  assert.notEqual(stable.buildHash, canary.buildHash);
  const boot = await cluster(t, ['a', 'b']);
  const original = await boot('a', { project: stable.project });
  const first = await connect(t, original, 'p1');
  const upgraded = await boot('b', { project: canary.project, roomId: randomUUID() });
  const second = await connect(t, upgraded, 'p1');
  assert.notEqual(original.settingsId, upgraded.settingsId);
  assert.equal(first.current.view.targetScore, 5);
  assert.equal(second.current.view.targetScore, 3);
  assert.notEqual(first.current.matchId, second.current.matchId);

  // A new gateway can forward to a live old owner without running that room on new rules.
  const oldViaNew = { ...original, url: upgraded.url };
  const teammate = await connect(t, oldViaNew, 'p2');
  assert.equal(teammate.current.view.targetScore, 5);
  assert.ok((await first.send(request(first, 'start'))).accepted);
  assert.ok((await first.send(request(first, 'buzz'))).accepted);
  const answer = request(first, 'answer', answerFor(first.current.view));
  const receipt = await first.send(answer);
  assert.ok(receipt.accepted);
  const checkpoint = await first.until(frame => frame.view.scores.p1 === 1);
  await original.crash();
  await wait(leaseExpiry);

  // Even after expiry the canary cannot claim or export the old room.
  await refused(t, oldViaNew, 'p1');
  const file = join(temp, 'original.egs');
  const exportArgs = ['export-replay', '--room-id', original.roomId, '--output', file];
  const db = { env: { ...env, EGS_DATABASE_URL: database } };
  await assert.rejects(run(binary, ['--project', canary.project, ...exportArgs], db), /room build mismatch/);
  await assert.rejects(access(file), { code: 'ENOENT' });

  const rollback = await boot('a', { project: stable.project, roomId: randomUUID() });
  const fresh = await connect(t, rollback, 'p1');
  assert.equal(rollback.settingsId, original.settingsId);
  assert.equal(fresh.current.view.targetScore, 5);
  assert.equal(fresh.current.view.scores.p1, 0);
  assert.notEqual(fresh.current.matchId, checkpoint.matchId);
  const existingCanary = await connect(t, { ...upgraded, url: rollback.url }, 'spectator');
  assert.equal(existingCanary.current.matchId, second.current.matchId);
  assert.equal(existingCanary.current.view.targetScore, 3);

  const resumed = await connect(t, { ...original, url: rollback.url }, 'p1');
  assert.equal(resumed.current.matchId, checkpoint.matchId);
  assert.ok(BigInt(resumed.current.epoch) > BigInt(checkpoint.epoch));
  assert.equal(resumed.current.view.targetScore, 5);
  assert.equal(resumed.current.view.scores.p1, 1);
  assert.deepEqual(await resumed.send(answer), receipt);
  await connect(t, oldViaNew, 'p2');
  assert.ok((await resumed.send(request(resumed, 'buzz'))).accepted);
  assert.ok((await resumed.send(request(resumed, 'answer', answerFor(resumed.current.view)))).accepted);
  await resumed.until(frame => frame.view.scores.p1 === 2);
  await run(binary, ['--project', stable.project, ...exportArgs], db);
  const { settings } = JSON.parse((await readFile(file, 'utf8')).split('\n')[0]);
  assert.equal(settings.buildHash, stable.rulesHash);
  assert.deepEqual(settings.config, stable.config);
});

test('verify each receipt through isolation, lost replies and two process failures', {
  ...options, skip: !audit && 'set EGS_PG_AUDIT=1 with a disposable loopback database and psql'
}, async t => {
  assert.ok(database, 'Set EGS_TEST_DATABASE_URL');
  const boot = await cluster(t, ['a', 'b', 'c']);
  const a = await boot('a');
  const b = await boot('b');
  const c = await boot('c');
  const player = await connect(t, a, 'p1');
  const other = await connect(t, b, 'p2');
  const observer = await connect(t, c, 'spectator');
  const receipts = [];
  async function submit(peer, command, reason) {
    const seat = peer.current.seat;
    const ack = await peer.send(command);
    assert.equal(ack.error, reason);
    assert.equal(ack.accepted, !reason);
    receipts.push([seat, command, ack]);
    return ack;
  }
  await submit(player, request(player, 'start'));
  for (let i = 1; i <= 5; i++) {
    await submit(player, request(player, 'buzz'));
    await other.until(row => row.view.round === i && row.view.holder === 'p1');
    await submit(other, request(other, 'buzz'), 'BUZZ_TAKEN');
    if (i < 5) await submit(player, request(player, 'answer', answerFor(player.current.view)));
  }
  const matchPoint = request(player, 'answer', answerFor(player.current.view));
  const checkpoint = await readRoom(database, a.roomId);
  auditReceipts(checkpoint, receipts, null);
  const closed = once(player.ws, 'close');
  a.disconnectDatabase();
  player.ws.send(JSON.stringify(matchPoint));
  await closed;
  assert.ok(!player.frames.some(row => row.commandId === matchPoint.commandId && row.accepted));
  assert.ok(!observer.frames.some(row => row.view?.phase === 'finished'));
  const isolated = await readRoom(database, a.roomId);
  auditReceipts(isolated, receipts, null);
  assert.equal(isolated.seq, checkpoint.seq);
  await wait(leaseExpiry);

  const owner = await connect(t, c, 'p1');
  assert.equal(owner.current.seq, String(checkpoint.seq));
  assert.equal((await owner.send(matchPoint)).error, 'STALE_EPOCH');
  a.reconnectDatabase();
  const watch = await connect(t, a, 'spectator');
  const gate = await relay(t, { host, port: b.port });
  const sender = await connect(t, { ...b, url: 'http://' + host + ':' + gate.port }, 'p1');
  const final = request(sender, 'answer', answerFor(sender.current.view));
  gate.blockReplies();
  sender.ws.send(JSON.stringify(final));
  await watch.until(frame => frame.view.winner === 'p1');
  for (let attempt = 0; attempt < 100 && !gate.droppedBytes; attempt++) await wait(10);
  assert.ok(gate.droppedBytes > 0);
  assert.ok(!sender.frames.some(row => row.commandId === final.commandId));

  // The observer saw a committed finish, but the player received no reply.
  // Kill both the gateway and the owner before resending the identical envelope.
  await b.crash();
  await c.crash();
  const committed = await readRoom(database, a.roomId);
  assert.equal(committed.seq, checkpoint.seq + 1);
  await wait(leaseExpiry);
  const resumed = await connect(t, a, 'p1');
  assert.ok(BigInt(resumed.current.epoch) > BigInt(final.epoch));
  assert.equal(resumed.current.matchId, matchPoint.matchId);
  const ack = await submit(resumed, final);
  assert.equal(ack.epoch, final.epoch);
  assert.deepEqual(await resumed.send(final), ack);
  const guest = await connect(t, a, 'p2');
  const [, race, denied] = receipts.find(([, , row]) => !row.accepted);
  assert.deepEqual(await guest.send(race), denied);
  const saved = await readRoom(database, a.roomId);
  auditReceipts(committed, receipts, 'p1');
  auditReceipts(saved, receipts, 'p1');
  // Counterexamples use private in-memory copies, leaving the database untouched.
  const wrongSeat = structuredClone(saved);
  wrongSeat.log.at(-1).event.input.seat = 'p2';
  assert.throws(() => auditReceipts(wrongSeat, receipts, 'p1'), /Wrong committed command/);
  const missing = structuredClone(saved);
  delete missing.receipts['p1:' + final.commandId];
  assert.throws(() => auditReceipts(missing, receipts, 'p1'), /Missing durable receipt/);
  const unexpected = { ...saved.refusals, unexpected: [] };
  assert.throws(() => auditReceipts({ ...saved, refusals: unexpected }, receipts, 'p1'), /Unaccounted refusal/);
  assert.throws(() => auditReceipts({ ...saved, awards: [['p1', 2]] }, receipts, 'p1'), /Award differs/);
  assert.equal(saved.seq, committed.seq);
  await checkReplay(t, a.roomId, saved.seq);
  t.diagnostic(JSON.stringify({ success: receipts.filter(([, , r]) => r.accepted).length,
    refused: receipts.filter(([, , r]) => !r.accepted).length, droppedBytes: gate.droppedBytes,
    before: checkpoint.seq, committed: committed.seq, recovered: saved.seq, points: saved.awards[0][1] }));
});

test('takeover audit accepts only commits visible by lease expiry from the retiring writer', () => {
  const cut = { epoch:'8', seq:1, log:[{seq:1,epoch:8}] };
  const expired = { expired:true, epoch:'8', seq:2, log:[...cut.log,{seq:2,epoch:8}] };
  const restored = { epoch:'9', seq:'2' };
  const saved = { epoch:'9', seq:3, log:[...expired.log,{seq:3,epoch:9}] };
  auditTakeover(cut, expired, restored, saved);
  assert.throws(() => auditTakeover(cut, {...expired,expired:false}, restored, saved), /Lease still live/);
  const late = {...saved,log:[...expired.log,{seq:3,epoch:8}]};
  assert.throws(() => auditTakeover(cut, expired, restored, late), /Old writer after takeover/);
  const changed = {...saved,log:[cut.log[0],{seq:2,epoch:9},saved.log[2]]};
  assert.throws(() => auditTakeover(cut, expired, restored, changed), /Expired log prefix changed/);
  assert.throws(() => auditTakeover(cut, expired, {...restored,seq:'1'}, saved), /Recovery skipped/);
});

test('20 Hz dribble keeps the ball and clock moving forward across a live takeover', options, async t => {
  const boot = await cluster(t, ['a', 'b', 'c'], 'dribble');
  const a = await boot('a');
  const b = await boot('b');
  const c = await boot('c');
  const first = await connect(t, a, 'p1');
  const second = await connect(t, b, 'p2');
  const receipts = [];
  async function submit(peer, command) {
    const seat = peer.current.seat;
    const ack = await peer.send(command);
    assert.ok(ack.accepted);
    receipts.push([seat, command, ack]);
    return ack;
  }
  await submit(first, request(first, 'start'));
  await second.until(frame => frame.view.phase === 'playing');
  const right = { x: 1, y: 0 };
  const move = request(first, 'move', right);
  const receipt = await submit(first, move);
  await submit(second, request(second, 'move', right));
  const direction = { ...request(first, 'move', right), commandId: '~'+first.current.connectionId+'-1' };
  const directionAck=await first.send(direction);
  assert.ok(directionAck.accepted);
  assert.deepEqual(await first.send(direction),directionAck);
  const checkpoint = await first.until(frame => frame.view.tick >= 8 && frame.view.ball.x >= 220);
  assert.equal(checkpoint.view.phase, 'playing');
  await a.crash();
  const cut = audit && await readRoom(database, a.roomId);
  if (cut) {
    auditReceipts(cut, receipts, null);
    assert.ok(cut.seq >= Number(checkpoint.seq));
    assert.ok(cut.snapshot.frame.state.tick >= checkpoint.view.tick);
  }
  await wait(leaseExpiry);
  // Capture the expired generation before any new owner can be admitted.
  const expired = audit && await readRoom(database, a.roomId);
  if (expired) auditReceipts(expired, receipts, null);

  const resumed = await connect(t, c, 'p1', { ticket: a.tickets.p1 });
  const recovered = resumed.current;
  assert.equal(recovered.matchId, checkpoint.matchId);
  assert.ok(BigInt(recovered.epoch) > BigInt(checkpoint.epoch));
  assert.ok(BigInt(recovered.seq) >= BigInt(checkpoint.seq));
  assert.equal(recovered.view.phase, 'playing');
  assert.deepEqual(await resumed.send(move), receipt);
  assert.equal((await resumed.send(direction)).error,'STALE_INPUT');
  const partner = await connect(t, b, 'p2');
  const watcher = await connect(t, b, 'spectator');
  await submit(resumed, request(resumed, 'move', right));
  await submit(partner, request(partner, 'move', right));
  const final = await resumed.until(frame => frame.view.winner === 'team');
  for (const peer of [partner, watcher]) {
    await peer.until(frame => frame.seq === final.seq);
    assert.equal(peer.current.view.winner, 'team');
    assert.deepEqual(peer.current.view.ball, final.view.ball);
    assert.equal(peer.current.view.tick, final.view.tick);
  }

  const views = [...first.frames, ...resumed.frames].filter(frame => frame.type === 'view');
  for (let i = 1; i < views.length; i++) {
    const previous = views[i - 1].view;
    const current = views[i].view;
    assert.ok(current.tick >= previous.tick);
    assert.ok(current.ball.x >= previous.ball.x);
    assert.equal(current.ball.y, previous.ball.y);
  }
  const { ball, goal, radius, tick } = final.view;
  assert.ok(tick > recovered.view.tick);
  assert.ok(Math.hypot(ball.x - goal.x, ball.y - goal.y) <= radius);
  const begun = views.find(frame => frame.view.phase === 'playing');
  assert.ok(final.view.nowMs - begun.view.nowMs >= tick * 50);
  const point = frame => ({ tick: frame.view.tick, x: frame.view.ball.x, y: frame.view.ball.y });
  t.diagnostic(JSON.stringify({ before: point(checkpoint), recovered: point(recovered), final: point(final) }));
  await checkReplay(t, a.roomId, final.seq, 'dribble');
  if (cut) {
    const saved = await readRoom(database, a.roomId);
    auditReceipts(saved, receipts, 'team');
    t.diagnostic(JSON.stringify(auditDribble(cut, saved, recovered, evaluate, expired)));
    const corrupt = structuredClone(cut);
    corrupt.snapshot.frame.state.ball.y++;
    assert.throws(() => auditDribble(corrupt, saved, recovered, evaluate, expired), /Projection mismatch/);
  }
});

async function measureRecovery(t) {
  // Every sample gets its own database room, processes and TCP connections.
  const ids = ['a', 'b', 'c'];
  const boot = await cluster(t, ids);
  const nodes = await Promise.all(ids.map(id => boot(id)));
  const index = randomInt(3);
  const owner = nodes[index];
  const gateway = nodes[(index + 1) % 3];
  const spare = nodes[(index + 2) % 3];
  await connect(t, owner, 'p2');
  const player = await connect(t, gateway, 'p1');
  assert.ok((await player.send(request(player, 'start'))).accepted);
  const buzz = request(player, 'buzz');
  const held = await player.send(buzz);
  assert.ok(held.accepted);
  const jitter = randomInt(1000);
  await wait(jitter);
  const start = performance.now();
  await owner.crash();
  // Include the failed rejoins, retry delay and first new durable command.
  for (let attempt = 1; performance.now() - start < 20000; attempt++) {
    const resumed = await connect(t, spare, 'p1', { ticket: gateway.tickets.p1 });
    if (resumed.current.type === 'error') {
      assert.equal(resumed.current.error, 'ROOM_UNAVAILABLE');
      resumed.ws.close();
      await wait(200);
      continue;
    }
    assert.equal(resumed.current.matchId, buzz.matchId);
    assert.ok(BigInt(resumed.current.epoch) > BigInt(held.epoch));
    assert.equal(resumed.current.view.holder, 'p1');
    assert.deepEqual(await resumed.send(buzz), held);
    const fresh = await resumed.send(request(resumed, 'answer', answerFor(resumed.current.view)));
    assert.ok(fresh.accepted);
    await resumed.until(frame => frame.view.scores.p1 === 1);
    const ms = Math.ceil(performance.now() - start);
    t.diagnostic(JSON.stringify({ owner: ids[index], jitter, attempt, ms }));
    return ms;
  }
  assert.fail('No usable node after 20 seconds');
}

if (process.env.EGS_RECOVERY_SAMPLES) {
  test('measure recovery after random owner crashes', { concurrency: 3 }, async t => {
    const count = Number(process.env.EGS_RECOVERY_SAMPLES);
    assert.ok(database, 'Set EGS_TEST_DATABASE_URL to a disposable loopback PostgreSQL database');
    assert.ok(Number.isInteger(count) && count >= 1 && count <= 1000);
    const samples = [];
    await Promise.all(Array.from({ length: count }, (_, index) =>
      t.test('recovery ' + (index + 1), { timeout: 35000 }, async child => {
        samples.push(await measureRecovery(child));
      })));
    assert.equal(samples.length, count, 'Every crash must recover successfully');
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.ceil(count * 0.95) - 1];
    const p99 = samples[Math.ceil(count * 0.99) - 1];
    t.diagnostic(JSON.stringify({ count, p95, p99, max: samples.at(-1), unit: 'ms' }));
    if (count >= 100) assert.ok(p95 <= 10000, 'P95 recovery exceeded ten seconds');
  });
}
