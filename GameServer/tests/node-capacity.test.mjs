// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createConnection, createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, request, server, startService } from './support.mjs';

const key = () => randomBytes(32).toString('hex');
const capacity = 'admin/capacity';
const drain = 'admin/drain';

async function api(node, action, body, status = 200, token = node.admin) {
  const response = await fetch(node.url + '/v1/' + action, {
    method: body === undefined ? 'GET' : 'POST',
    headers: token ? { authorization: 'Bearer ' + token } : {},
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  assert.equal(response.status, status, action);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  if (status === 200) return response.json();
}

test('capacity and drain require a separate operator key and reject ambiguous commands', async t => {
  const secret = key();
  const node = await startService(t, 'buzzer', secret);
  const preview = await server(t);
  for (const action of [capacity, drain]) {
    const body = action === drain ? { draining: true } : undefined;
    await api(node, action, body, 401, null);
    await api(node, action, body, 401, secret);
    await api(preview, action, body, 401, node.admin);
    await api(node, action + '?draining=true', body, 400);
  }
  for (const invalid of [null, {}, { draining: 'true' }, { draining: true, nodeId: 'other' }]) {
    await api(node, drain, invalid, 400);
  }
  const load = await api(node, capacity);
  assert.equal(load.draining, false);
  assert.equal(load.activeRooms, 0);
  assert.equal(load.connections, 0);
  assert.equal(load.availableRooms, 64);
  assert.equal(load.availableConnections, 512);
  assert.ok(!JSON.stringify(load).includes(secret) && !JSON.stringify(load).includes(node.admin));
  const health = await (await fetch(node.url + '/healthz')).json();
  assert.equal(health.buildHash, load.buildHash);
  assert.equal(health.activeRooms, undefined);
});

for (const workers of [0, 1]) test('drain protects live rooms, including reconnects, with ' + workers + ' shared workers', async t => {
  const args = ['--rule-workers', String(workers), '--node-id', 'test-node'];
  if (workers) args.push('--players', '12', '--min-players', '2');
  const node = await startService(t, 'buzzer', key(), {}, args);
  const issued = async roomId => ({ ...node, ...await api(node, 'rooms', { roomId }) });
  const live = await issued('live');
  const dormant = await issued('dormant');
  const dormantGrant = await api(node, 'grants', { roomId: 'dormant', seat: 'p1' });
  const before = await api(node, capacity);
  assert.equal(before.activeRooms, 0, 'tickets alone do not run rooms');
  const one = await connect(t, live, 'p1');
  assert.equal(one.current.type, 'view');
  const initial = one.current;
  const load = await api(node, capacity);
  assert.equal(load.nodeId, 'test-node');
  assert.equal(load.ruleWorkers, workers);
  assert.equal(load.room?.playerCount, workers ? 12 : undefined);
  assert.equal(load.activeRooms, 1);
  assert.equal(load.availableRooms, load.roomLimit - 1);
  assert.equal(load.connections, 1);
  assert.equal(load.availableConnections, load.connectionLimit - 1);
  assert.ok(load.ruleCalls > before.ruleCalls && load.ruleLatencyUs > 0);
  assert.ok(load.ruleMaxLatencyUs >= load.ruleLatencyUs);
  assert.equal(load.ruleFailures, 0);
  for (const field of ['rulesBusy', 'rulesQueued', 'queuedMessages', 'rejected']) assert.equal(load[field], 0);
  for (let i = 0; i < 2; ++i) {
    const stopped = await api(node, drain, { draining: true });
    assert.equal(stopped.draining, true);
    assert.equal(stopped.availableRooms, 0);
  }
  await api(node, 'rooms', { roomId: 'new' }, 503);
  await api(node, 'grants', { roomId: 'new', seat: 'p1' }, 503);
  await api(node, 'session', {}, 400, dormantGrant.grant);
  const exchange = grant => fetch(node.url + '/v1/session', {
    method: 'POST', headers: { authorization: 'Bearer ' + grant }
  });
  assert.equal((await exchange(dormantGrant.grant)).status, 503);
  for (const [seat, type] of [['p1', 'join'], ['spectator', 'observe']]) {
    const denied = await connect(t, dormant, seat, { type });
    assert.equal(denied.current.error, 'ROOM_UNAVAILABLE');
  }
  const old = await api(node, 'grants', { roomId: 'live', seat: 'p1' });
  assert.equal((await exchange(old.grant)).status, 200);
  const again = await connect(t, await issued('live'), 'p1');
  assert.equal(again.current.matchId, initial.matchId);
  await one.until(row => row.error === 'SESSION_REPLACED');
  const spectator = await connect(t, live, 'spectator', { type: 'observe' });
  assert.equal(spectator.current.matchId, initial.matchId);
  const partner = await connect(t, live, 'p2');
  assert.ok((await again.send(request(again, 'start'))).accepted);
  await partner.until(frame => frame.view.phase === 'playing');
  const stopped = await api(node, capacity);
  assert.equal(stopped.activeRooms, 1);
  assert.ok(stopped.rejected >= 5);
  const resumed = await api(node, drain, { draining: false });
  assert.equal(resumed.availableRooms, resumed.roomLimit - 1);
  const two = await connect(t, dormant, 'p1');
  assert.equal(two.current.type, 'view');
  assert.equal((await api(node, capacity)).activeRooms, 2);
  const closed = once(two.ws, 'close');
  two.ws.close();
  await closed;
  assert.equal((await api(node, capacity)).activeRooms, 2, 'idle grace period allows reconnects');
});

const database = process.env.EGS_TEST_DATABASE_URL;
function localDatabase() {
  const url = new URL(database);
  assert.equal(url.hostname, '127.0.0.1');
  for (const field of ['host', 'hostaddr', 'port']) assert.ok(!url.searchParams.has(field));
  return url;
}
test('optional signed loopback discovery routes existing rooms and expires stale registrations',
  { skip: !database && 'requires EGS_TEST_DATABASE_URL', timeout: 30000 }, async t => {
    localDatabase();
    const secret = key();
    const launch = (id, token = secret, args = []) => startService(t, 'buzzer', token,
      { EGS_DATABASE_URL: database }, ['--node-id', id, '--discover', '--players', '12', ...args]);
    const owner = await launch('a');
    const gateway = await launch('b');
    const foreign = await launch('c', key());
    const roomId = randomUUID();
    const ticket = await api(owner, 'rooms', { roomId });
    const first = await connect(t, { ...owner, ...ticket }, 'p1');
    assert.equal(first.current.type, 'view');
    assert.deepEqual((await api(gateway, capacity)).peers, [{ nodeId: 'a', port: Number(new URL(owner.url).port) }]);
    assert.deepEqual((await api(foreign, capacity)).peers, []);
    await api(gateway, drain, { draining: true });
    const fresh = await api(gateway, 'rooms', { roomId });
    const two = await connect(t, { ...gateway, ...fresh }, 'p2');
    assert.equal(two.current.matchId, first.current.matchId);
    assert.equal((await api(gateway, capacity)).activeRooms, 0);
    const explicit = await launch('d', secret, ['--peer', 'a=127.0.0.1:1']);
    const denied = await connect(t, { ...explicit, ...ticket }, 'p2');
    assert.equal(denied.current.error, 'ROOM_UNAVAILABLE');
    owner.child.kill();
    await owner.exit;
    await wait(6700);
    const peers = (await api(gateway, capacity)).peers;
    assert.deepEqual(peers.map(peer => peer.nodeId), ['d']);
  });

// Hold only replies to this test's own gateway. Do not change the shared
// database, its clocks, or another process's PostgreSQL connections.
async function slowLink(t) {
  const url = localDatabase();
  const port = Number(url.port || 5432);
  let stalled = false;
  const links = new Map();
  const listener = createServer(socket => {
    const upstream = createConnection(port, '127.0.0.1');
    links.set(socket, upstream);
    const close = () => {
      links.delete(socket);
      socket.destroy();
      upstream.destroy();
    };
    for (const stream of [socket, upstream]) {
      stream.on('error', close);
      stream.on('close', close);
    }
    socket.pipe(upstream);
    upstream.pipe(socket);
    if (stalled) upstream.pause();
  });
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const reset = () => {
    stalled = false;
    for (const [client, upstream] of links) {
      client.destroy();
      upstream.destroy();
    }
  };
  t.after(async () => {
    reset();
    await new Promise(resolve => listener.close(resolve));
  });
  url.port = String(listener.address().port);
  return {
    url: url.href, reset,
    stall() {
      stalled = true;
      for (const stream of links.values()) stream.pause();
    }
  };
}

test('a slow discovery link expires cached routes, recovers and supports takeover after an owner crash',
  { skip: !database && 'requires EGS_TEST_DATABASE_URL', timeout: 35000 }, async t => {
    const link = await slowLink(t);
    const secret = key();
    const launch = (id, url) => startService(t, 'buzzer', secret,
      { EGS_DATABASE_URL: url }, ['--node-id', id, '--discover', '--players', '4', '--min-players', '2']);
    const owner = await launch('primary', database);
    const gateway = await launch('secondary', link.url);
    const roomId = randomUUID();
    const tickets = await api(owner, 'rooms', { roomId });
    const one = await connect(t, { ...owner, ...tickets }, 'p1');
    const two = await connect(t, { ...gateway, ...tickets }, 'p2');
    const start = request(one, 'start');
    const receipt = await one.send(start);
    assert.ok(receipt.accepted);
    await two.until(frame => frame.view.phase === 'playing');
    const { matchId, epoch } = one.current;

    link.stall();
    const unavailable = api(gateway, 'rooms', { roomId }, 503);
    assert.equal((await api(gateway, capacity)).activeRooms, 0);
    await unavailable;
    for (let n = 0; n < 40 && (await api(gateway, capacity)).peers.length; n++) await wait(200);
    assert.deepEqual((await api(gateway, capacity)).peers, []);
    assert.equal((await api(gateway, capacity)).activeRooms, 0);
    link.reset();
    for (let n = 0; n < 50 && !(await api(gateway, capacity)).peers.length; n++) await wait(200);
    assert.equal((await api(gateway, capacity)).peers[0]?.nodeId, 'primary');
    const reconnected = await connect(t, { ...gateway, ...tickets }, 'p2');
    assert.equal(reconnected.current.matchId, matchId);

    owner.child.kill('SIGKILL');
    await owner.exit;
    await wait(4400);
    const resumed = await connect(t, { ...gateway, ...tickets }, 'p1');
    assert.equal(resumed.current.matchId, matchId);
    assert.ok(BigInt(resumed.current.epoch) > BigInt(epoch));
    assert.deepEqual(await resumed.send(start), receipt);
    assert.equal((await api(gateway, capacity)).activeRooms, 1);
  });

function memoryLayout(used, rejected = 0) {
  return { storage: 'memory', used, limit: 4096, remaining: 4096 - used, rejected,
    reason: used === 4096 ? 'layout_id_limit' : null, recommendation: 'use_postgresql' };
}

test('layout capacity counts allocations before any join and stays private', async t => {
  const node = await startService(t, 'buzzer', key(), {}, ['--players', '8']);
  const roomId = randomUUID(), room = { playerCount: 4 };
  await api(node, capacity, undefined, 401, null);
  await api(node, 'grants', { roomId, seat: 'p5', room }, 400);
  await api(node, 'rooms', { roomId, room: { playerCount: 9 } }, 400);
  assert.deepEqual((await api(node, capacity)).layoutCapacity, memoryLayout(0));
  const grant = await api(node, 'grants', { roomId, room, seat: 'p1' });
  const issued = await api(node, 'rooms', { roomId });
  assert.equal(issued.room.playerCount, 4);
  await api(node, 'rooms', { roomId, room: { playerCount: 3 } }, 409);
  const report = await api(node, drain, { draining: true });
  assert.equal(report.activeRooms, 0);
  assert.deepEqual(report.layoutCapacity, memoryLayout(1));
  for (const value of [roomId, grant.grant, issued.tickets.p1, node.admin]) {
    assert.ok(!JSON.stringify(report).includes(value));
  }
  await api(node, 'rooms', { roomId: randomUUID() }, 503);
  assert.deepEqual((await api(node, capacity)).layoutCapacity, memoryLayout(1));
  assert.deepEqual((await api(node, drain, { draining: false })).layoutCapacity, memoryLayout(1));
  const health = await (await fetch(node.url + '/healthz')).json();
  assert.ok(!Object.hasOwn(health, 'layoutCapacity'));
});

for (const storage of ['legacy', 'postgresql']) {
  test('layout capacity excludes ' + storage + ' allocations',
    { skip: storage === 'postgresql' && !database && 'requires EGS_TEST_DATABASE_URL' }, async t => {
      const persistent = storage === 'postgresql';
      if (persistent) localDatabase();
      const node = await startService(t, 'buzzer', key(), persistent ? { EGS_DATABASE_URL: database } : {},
        persistent ? ['--players', '8'] : []);
      const roomId = randomUUID();
      const issued = await api(node, 'rooms', { roomId });
      await api(node, 'grants', { roomId, seat: 'p1' });
      const player = await connect(t, { ...node, ...issued }, 'p1');
      assert.equal(player.current.type, 'view');
      const report = await api(node, capacity);
      assert.equal(report.activeRooms, 1);
      assert.deepEqual(report.layoutCapacity, { storage });
      assert.ok(!JSON.stringify(report).includes(roomId));
    });
}

test('layout capacity admits exactly 4096 IDs and preserves the original layout at the limit',
  { timeout: 120000 }, async t => {
    const node = await startService(t, 'buzzer', key(), {}, ['--players', '4']);
    const room = { playerCount: 2 }, seat = 'p2', prefix = randomUUID();
    const grant = index => api(node, 'grants', { roomId: prefix + '-' + index, room, seat });
    // Keep only a bounded batch in flight. No actors or sockets are needed to fill the table.
    for (let i = 0; i < 4095; i += 8) {
      await Promise.all(Array.from({ length: Math.min(8, 4095 - i) }, (_, j) => grant(i + j)));
    }
    assert.deepEqual((await api(node, capacity)).layoutCapacity, memoryLayout(4095));
    const contenders = [prefix + '-last', prefix + '-other'];
    const answers = await Promise.all(contenders.map(roomId => fetch(node.url + '/v1/rooms', {
      method: 'POST', headers: { authorization: 'Bearer ' + node.admin },
      body: JSON.stringify({ roomId, room })
    })));
    assert.deepEqual(answers.map(r => r.status).sort(), [200, 429]);
    const issued = await answers.find(r => r.status === 200).json();
    assert.equal((await answers.find(r => r.status === 429).text()).length, 0);
    const { roomId } = issued;
    await api(node, 'grants', { roomId: randomUUID(), room, seat }, 429);
    await api(node, 'rooms', { roomId: randomUUID() }, 429);
    await api(node, 'rooms', { roomId, room: { playerCount: 3 } }, 409);
    await api(node, 'grants', { roomId, room: { playerCount: 3 }, seat }, 409);
    await grant(0);
    await api(node, 'grants', { roomId, room, seat });
    assert.deepEqual((await api(node, 'rooms', { roomId })).room, issued.room);
    const full = await api(node, capacity);
    assert.equal(full.activeRooms, 0);
    assert.equal(full.rejected, 0);
    assert.deepEqual(full.layoutCapacity, memoryLayout(4096, 3));
    assert.ok(!JSON.stringify(full).includes(prefix));
    const player = await connect(t, { ...node, ...issued }, seat);
    assert.equal(player.current.seat, seat);
    assert.deepEqual((await api(node, capacity)).layoutCapacity, full.layoutCapacity);
  });
