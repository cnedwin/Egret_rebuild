// SPDX-License-Identifier: Apache-2.0
// Two real fleet routers and their managed children. Only use a disposable local
// PostgreSQL database. As in fleet.test.mjs, durable rows use fresh identities.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { isDeepStrictEqual as equal } from 'node:util';
import { binary, connect, request } from './support.mjs';
import { prepare } from './density/host.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;
const seats = ['p1', 'p2', 'p3', 'p4'];
const key = () => randomBytes(32).toString('hex');
const options = { timeout: 90000, skip: !database && 'requires disposable loopback PostgreSQL' };

async function until(label, probe, ms = 8000) {
  const deadline = performance.now() + ms;
  do {
    const result = await probe();
    if (result) return result;
    await wait(ms > 8000 ? 250 : 50);
  } while (performance.now() < deadline);
  assert.fail('Deadline waiting for ' + label);
}

async function launch(project, hostId, secret, stops) {
  const admin = key();
  const child = spawn(binary, ['--project', project.root, 'fleet', '--port', '0', '--game', 'quest',
    '--players', '4', '--min-players', '4', '--host-id', hostId, '--mesh', '127.0.0.1:0',
    '--rule-workers', '1', '--turn-tables', '8', '--turn-memory-mib', '16',
    '--stateless-rules-sha256', project.rulesHash], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      TMP: tmpdir(), TEMP: tmpdir(), TMPDIR: tmpdir(),
      EGS_DATABASE_URL: database, EGS_SECRET: secret, EGS_ADMIN_KEY: admin }
  });
  const exit = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  async function stop() {
    if (child.exitCode === null && !child.signalCode) child.kill();
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    try { await exit; }
    finally { clearTimeout(force); lines.close(); }
  }
  stops.push(stop);
  const [line] = await Promise.race([
    once(lines, 'line', { signal: AbortSignal.timeout(15000) }),
    exit.then(() => { throw new Error(hostId + ' exited before readiness'); })
  ]);
  assert.ok(![admin, secret, database].some(value => line.includes(value)), 'Credential in startup output');
  const { port } = JSON.parse(line);
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  return { hostId, admin, url: 'http://127.0.0.1:' + port, stop };
}

async function api(host, op, body, expected = 200, token = host.admin) {
  const path = op.startsWith('/') ? op : '/admin/matches/' + op;
  const response = await fetch(host.url + '/v1' + path, {
    method: op === '/admin/capacity' ? 'GET' : 'POST', redirect: 'error',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(6000)
  });
  const ok = Array.isArray(expected) ? expected.includes(response.status) : expected === response.status;
  if (!ok || response.status !== 200) {
    await response.body?.cancel();
    assert.ok(ok, host.hostId + ' ' + op + ' returned ' + response.status + ', expected ' + expected);
    return null;
  }
  const row = await response.json();
  assert.ok(row && typeof row === 'object' && !Array.isArray(row), op + ' must return an object');
  return row;
}

const capacity = host => api(host, '/admin/capacity');
async function settled(hosts, tables, sockets) {
  // Count actors on their owners only. A remote seat also uses an ingress relay.
  const reports = await until('local room, reservation and connection counts', async () => {
    const rows = await Promise.all(hosts.map(capacity));
    const sum = name => rows.reduce((n, r) => n + r[name], 0);
    if (sum('activeRooms') === tables && sum('connections') === sockets && sum('reservedRooms') === 0)
      return rows;
  });
  for (const row of reports) {
    assert.equal(row.nodes.length, 1);
    if (!tables) assert.equal(row.routeCapacity.used, 0);
    const [node] = row.nodes;
    assert.equal(node.ready, true);
    assert.equal(node.ruleWorkers, 1);
    assert.equal(node.turnTables.eventDriven, true);
    assert.equal(node.turnTables.requested, 8);
    assert.equal(node.turnTables.budgetMiB, 16);
    assert.equal(node.turnTables.perTableMiB, 4);
    assert.equal(node.turnTables.reservedMiB, 4 * row.activeRooms);
    assert.equal(node.roomLimit, 4);
    assert.equal(node.activeRooms, row.activeRooms);
    assert.equal(node.connections, row.connections);
    assert.equal(row.availableRooms, 4 - row.activeRooms);
    assert.equal(row.estimatedRooms, row.availableRooms);
  }
  return reports;
}

function identity(row, roomId) {
  assert.equal(row.roomId, roomId);
  assert.match(row.generation, /^[a-f0-9]{32}$/);
  assert.equal(row.playRoomId, row.generation);
  assert.notEqual(row.generation, roomId);
  return { roomId, generation: row.generation };
}

async function status(host, id, state, seq, used) {
  const row = await api(host, 'status', id);
  assert.deepEqual(identity(row, id.roomId), id);
  assert.equal(row.state, state);
  assert.equal(row.seq, seq);
  assert.equal(row.commandBudget.used, used);
}

async function credentials(issuer, exchange, id, seat) {
  const issued = await api(issuer, 'grant', { ...id, seat });
  assert.ok(typeof issued.grant === 'string' && issued.grant.length > 0);
  const session = await api(exchange, '/session', undefined, 200, issued.grant);
  for (const row of [issued, session]) {
    assert.equal(row.roomId, id.generation);
    assert.equal(row.game, 'quest');
    assert.equal(row.seat, seat);
  }
  assert.ok(typeof session.ticket === 'string' && session.ticket.length > 0);
  return { seat, grant: issued.grant, ticket: session.ticket };
}

async function join(t, host, id, { seat, ticket }, denied = false) {
  const p = await connect(t, { url: host.url, game: 'quest', roomId: id.generation,
    tickets: { [seat]: ticket } }, seat);
  if (denied) {
    assert.equal(p.current.type, 'error');
    assert.equal(p.current.error, 'INVALID_TICKET');
    assert.ok(!p.frames.some(row => row.type === 'view'));
    p.ws.close();
    return;
  }
  assert.equal(p.current.type, 'view');
  assert.equal(p.current.roomId, id.generation);
  assert.equal(p.current.seat, seat);
  assert.equal(p.current.game, 'quest');
  assert.ok(p.current.matchId && p.current.connectionId);
  assert.match(p.current.epoch, /^[1-9][0-9]*$/);
  return p;
}

async function revoked(t, host, id, prior) {
  await api(host, 'grant', { ...id, seat: prior.seat }, 409);
  await api(host, '/session', undefined, 401, prior.grant);
  // Check the original physical address too. Testing only a mismatched new
  // address would miss old tickets that can still resurrect a retired actor.
  await join(t, host, id, prior, true);
}

// Compare the referee projection with the four independent wire views. Keep
// private values out of assertion diffs and check intermediate frames as well.
async function board(host, id, players, markers, seq, rulings, pending = null) {
  const { views, ...read } = await api(host, 'referee', { ...id, action: { op: 'read' } });
  assert.equal(read.roomId, id.roomId);
  assert.equal(read.generation, id.generation);
  assert.equal(read.seq, seq);
  assert.deepEqual(read.referee.pending, pending);
  assert.equal(read.referee.timer, null);
  assert.equal(read.rulingBudget.limit - read.rulingBudget.remaining, rulings);
  assert.deepEqual(Object.keys(views).sort(), [...seats, 'spectator']);
  const { spectator } = views;
  assert.equal(spectator.seat, 'spectator');
  assert.ok(!('private' in spectator));
  assert.equal(spectator.round, rulings + 1);
  assert.equal(spectator.turn, seats[rulings % 4]);
  assert.equal(spectator.awaitingRuling, !!pending);
  await until('four matching player sequences', () => players.every(p => p.current.seq === seq));
  const cards = new Set();
  for (const [i, p] of players.entries()) {
    const seat = seats[i], view = views[seat], frame = p.current;
    assert.equal(frame.type, 'view');
    assert.equal(frame.roomId, id.generation);
    assert.equal(frame.matchId, players[0].current.matchId);
    assert.equal(frame.epoch, players[0].current.epoch);
    assert.equal(frame.seat, seat);
    assert.ok(equal(frame.view, view), 'Wire and operator views differ for ' + seat);
    assert.equal(view.seat, seat);
    assert.equal(view.phase, 'playing');
    assert.equal(view.round, spectator.round);
    assert.deepEqual(view.scores, spectator.scores);
    assert.equal(view.awaitingRuling, !!pending);
    assert.equal(view.private.submitted, pending?.seat === seat ? pending.choice : null);
    const marked = i < rulings + Number(!!pending);
    assert.ok(view.private.marker === (marked ? markers[i] : null), 'Wrong marker for ' + seat);
    assert.ok(Array.isArray(view.private.hand) && view.private.hand.length === 4);
    for (const card of view.private.hand) cards.add(card);
    const other = JSON.stringify([read, spectator, ...players.filter(q => q !== p).flatMap(q => q.frames)]);
    assert.ok(!other.includes(markers[i]), 'Private marker leaked from ' + seat);
  }
  assert.equal(cards.size, 16);
  return views;
}

function resolve(host, id, action, expected) {
  return api(host, 'referee', { ...id, action }, expected);
}

async function choose(host, id, players, markers, n) {
  const i = n % 4, choice = (n + 1) % 4;
  const p = players[i];
  assert.equal(p.current.view.turn, seats[i]);
  const points = 1 + p.current.view.private.hand[choice] % 8;
  const before = p.current.view.scores;
  const scores = { ...before };
  scores[seats[i]] += points;
  const move = request(p, 'choose', { choice, marker: markers[i] });
  const receipt = await p.send(move);
  assert.equal(receipt.accepted, true);
  assert.equal(receipt.seq, String(3 + 2 * n));
  const pending = { seat: seats[i], intentSeq: receipt.seq, choice };
  const views = await board(host, id, players, markers, receipt.seq, n, pending);
  assert.deepEqual(views.spectator.scores, before);
  // Deliberately share one ID across the distinct player and operator ledgers.
  const action = { op: 'resolve', requestId: move.commandId, expectedSeq: receipt.seq,
    intentSeq: receipt.seq, choice };
  return { move, receipt, action, pending, scores, views };
}

async function rule(hosts, id, players, markers, n, intent) {
  const { action, scores } = intent;
  const replies = await Promise.all(hosts.map(host => resolve(host, id, action)));
  const [ack] = replies;
  for (const reply of replies) assert.deepEqual(reply, ack);
  assert.equal(ack.roomId, id.roomId);
  assert.equal(ack.generation, id.generation);
  assert.equal(ack.requestId, action.requestId);
  assert.equal(ack.accepted, true);
  assert.equal(ack.seq, String(BigInt(action.expectedSeq) + 1n));
  const views = await board(hosts[0], id, players, markers, ack.seq, n + 1);
  assert.deepEqual(views.spectator.scores, scores);
  return ack;
}

test('mesh turn tables keep one generation, four private views and durable rulings across owner loss',
  options, async t => {
    const target = URL.parse(database);
    assert.ok(target && ['postgres:', 'postgresql:'].includes(target.protocol) &&
      target.hostname === '127.0.0.1' && !target.searchParams.has('host') && !target.searchParams.has('hostaddr'),
      'Use a disposable database on 127.0.0.1');
    const project = await prepare();
    const stops = [];
    t.after(async () => {
      try { await Promise.all(stops.map(stop => stop())); }
      finally { await project.cleanup(); }
    });
    // Same reviewed public fixture as density/host.mjs. Never discover a production pin.
    assert.equal(project.rulesHash, 'd2c723f66b74b5281e6ec32f15088d35a5169115c97b35d0ff86e4ed1dab44f2');
    const secret = key();
    const east = await launch(project, 'east', secret, stops);
    const west = await launch(project, 'west', secret, stops);
    const hosts = [east, west];
    await Promise.all(hosts.map((host, i) => until('bidirectional mesh readiness', async () => {
      const { mesh } = await capacity(host);
      return mesh.hosts.some(h => h.hostId === hosts[1 - i].hostId && h.reachable && !h.warming);
    }, 15000)));
    await settled(hosts, 0, 0);

    // The same request must succeed twice with one generation. On the
    // second table two different request IDs must produce just one winner.
    const booking = { roomId: randomUUID(), requestId: randomUUID() };
    await api(east, 'open', booking, 401, west.admin);
    const [opened, retry] = await Promise.all(hosts.map(host => api(host, 'open', booking)));
    assert.deepEqual(retry, opened);
    const id = identity(opened, booking.roomId);
    assert.equal(opened.state, 'ready');
    assert.equal(opened.room.playerCount, 4);
    assert.equal(opened.room.minPlayers, 4);
    const neighbor = randomUUID();
    const race = await Promise.all(hosts.map(host =>
      api(host, 'open', { roomId: neighbor, requestId: randomUUID() }, [200, 409])));
    assert.equal(race.filter(Boolean).length, 1);
    const other = identity(race.find(Boolean), neighbor);
    assert.notEqual(other.generation, id.generation);

    const markers = seats.map(() => randomBytes(16).toString('hex'));
    const players = [], passes = [];
    for (const [i, seat] of seats.entries()) {
      const entry = hosts[i % 2];
      const pass = await credentials(entry, hosts[1 - i % 2], id, seat);
      passes.push(pass);
      players.push(await join(t, entry, id, pass));
    }
    const start = await players[0].send(request(players[0], 'start'));
    assert.equal(start.accepted, true);
    assert.equal(start.seq, '2');
    await api(west, 'referee', { ...id, action: { op: 'read' } }, 401, passes[0].grant);
    await board(west, id, players, markers, start.seq, 0);
    const adjacent = await join(t, west, other, await credentials(east, west, other, 'p1'));
    await settled(hosts, 2, 5);
    const opening = await choose(west, id, players, markers, 0);
    const first = await rule(hosts, id, players, markers, 0, opening);
    assert.equal(adjacent.current.seq, '1');
    assert.ok(!JSON.stringify(adjacent.frames).includes(markers[0]), 'Marker crossed tables');
    await status(east, other, 'active', '1', 0);
    const closed = await api(east, 'close', { ...other, reason: 'dissolved', expectedSeq: '1' });
    assert.equal(closed.state, 'closed');
    await until('neighbor disconnect', () => adjacent.ws.readyState === WebSocket.CLOSED);
    const reports = await settled(hosts, 1, 4);
    const owner = reports.findIndex(r => r.activeRooms === 1);
    assert.ok(owner >= 0);
    const live = hosts[1 - owner];
    assert.equal(reports[owner].connections, 4);
    await until('two remaining relays', async () => (await capacity(live)).mesh.routerConnections === 2);

    // Each seat chooses once. Race an identical ruling on both paths and
    // leave the next hand's first intent committed but unresolved at failure.
    for (let n = 1; n < 4; ++n) {
      const intent = await choose(hosts[1 - n % 2], id, players, markers, n);
      await rule(hosts, id, players, markers, n, intent);
    }
    await resolve(live, id, { ...opening.action, choice: 0 }, 409);
    const held = await choose(live, id, players, markers, 4);
    await status(live, id, 'active', held.receipt.seq, 6);
    const before = players.map(p => p.current);
    await hosts[owner].stop();
    await until('owner expiry and all original sockets closing', async () => {
      const { mesh } = await capacity(live);
      return !mesh.hosts.some(h => h.hostId === hosts[owner].hostId && h.online) &&
        players.every(p => p.ws.readyState === WebSocket.CLOSED);
    }, 15000);

    // Exchange three original grants before starting the vacancy clock.
    // Reuse p1's pre-failure socket ticket without issuing another grant.
    const renewed = [];
    for (const pass of passes.slice(1)) {
      const fresh = await api(live, '/session', undefined, 200, pass.grant);
      assert.equal(fresh.roomId, id.generation);
      assert.equal(fresh.seat, pass.seat);
      renewed.push(fresh);
    }
    const back = [await join(t, live, id, passes[0])];
    back.push(...await Promise.all(renewed.map(pass => join(t, live, id, pass))));
    for (const [i, p] of back.entries()) {
      assert.equal(p.current.matchId, before[i].matchId);
      assert.notEqual(p.current.connectionId, before[i].connectionId);
      assert.ok(BigInt(p.current.epoch) > BigInt(before[i].epoch));
    }
    // A slow rejoin may commit control changes. Keep the original intentSeq
    // and use the latest sequence only for the new compare-and-set.
    const resumed = await api(live, 'status', id);
    assert.ok(BigInt(resumed.seq) >= BigInt(held.receipt.seq));
    const restored = await board(live, id, back, markers, resumed.seq, 4, held.pending);
    for (const seat of [...seats, 'spectator']) {
      const { nowMs, ...saved } = held.views[seat];
      const { nowMs: current, ...actual } = restored[seat];
      assert.ok(current >= nowMs && equal(actual, saved), 'Changed projection on takeover for ' + seat);
    }
    assert.deepEqual(await back[0].send(held.move), held.receipt);
    assert.deepEqual(await resolve(live, id, opening.action), first);
    await resolve(live, id, { ...opening.action, choice: 0 }, 409);
    await status(live, id, 'active', resumed.seq, 6);
    const last = await rule([live], id, back, markers, 4,
      { ...held, action: { ...held.action, expectedSeq: resumed.seq } });
    await settled([live], 1, 4);

    const prior = await credentials(live, live, id, 'p1');
    const rotation = { ...id, expectedSeq: last.seq, reason: 'dissolved', requestId: randomUUID() };
    const rotated = await api(live, 'rotate', rotation);
    assert.deepEqual(await api(live, 'rotate', rotation), rotated);
    const next = identity(rotated, id.roomId);
    assert.notEqual(next.generation, id.generation);
    await until('rotated sockets closing', () => back.every(p => p.ws.readyState === WebSocket.CLOSED));
    await revoked(t, live, id, prior);
    await join(t, live, next, prior, true);

    const fresh = await credentials(live, live, next, 'p1');
    const player = await join(t, live, next, fresh);
    assert.notEqual(player.current.matchId, before[0].matchId);
    assert.equal(player.current.view.phase, 'waiting');
    assert.ok(player.current.view.private.marker === null);
    await resolve(live, id, opening.action, 409);
    await api(live, 'close', { ...id, reason: 'dissolved' }, 409);
    await status(live, next, 'active', '1', 0);
    await settled([live], 1, 1);
    const end = { ...next, reason: 'dissolved', expectedSeq: '1' };
    await api(live, 'close', { ...end, expectedSeq: '0' }, 409);
    const done = await api(live, 'close', end);
    assert.equal(done.state, 'closed');
    assert.deepEqual(await api(live, 'close', end), done);
    await until('closed player disconnect', () => player.ws.readyState === WebSocket.CLOSED);
    await revoked(t, live, next, fresh);
    await settled([live], 0, 0);
  });
