// SPDX-License-Identifier: Apache-2.0
// Opt-in loopback rehearsal. Use a disposable PostgreSQL database and fresh processes.
// EGS_CAPACITY_PORTS can repeat the same local fleet port for several lobby processes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { binary, connect, request } from '../tests/support.mjs';

const secret = () => randomBytes(32).toString('hex');
const lobby = join(dirname(binary), 'examples', process.platform === 'win32' ? 'lobby.exe' : 'lobby');
const local = port => 'http://127.0.0.1:' + port;
function number(value, min, max) {
  assert.ok(/^(0|[1-9]\d*)$/.test(value) && +value >= min && +value <= max, 'Invalid capacity parameter');
  return Number(value);
}

function settings() {
  const keys = ['nodes', 'rooms', 'players', 'waves', 'spectators', 'seconds', 'reconnect', 'out'];
  const { values } = parseArgs({ options: {
    ...Object.fromEntries(keys.map(k => [k, { type: 'string' }])),
    fleet: { type: 'boolean', default: false }, auto: { type: 'boolean', default: false },
    'reuse-sessions': { type: 'boolean', default: false }
  } });
  const { fleet, auto, 'reuse-sessions': reuseSessions } = values;
  assert.ok(!auto || fleet, '--auto requires --fleet');
  const ports = process.env.EGS_CAPACITY_PORTS?.split(',').map(p => number(p, 1, 65535));
  assert.ok(!fleet || !ports, 'Choose --fleet or EGS_CAPACITY_PORTS');
  const nodes = number(values.nodes ?? ports?.length ?? 4, 1, 16);
  if (ports) assert.equal(ports.length, nodes, 'Supply one port per lobby, repeating ports when needed');
  const rooms = number(values.rooms ?? 100, 1, 100);
  const players = values.players ?? 'mixed';
  const waves = number(values.waves ?? 2, 1, 5);
  const spectators = number(values.spectators ?? 1, 0, 1);
  const reconnect = number(values.reconnect ?? 1, 0, 1);
  const seconds = number(values.seconds ?? 0, 0, 35 * waves);
  const seats = Array.from({ length: rooms }, (_, i) => players === 'mixed'
    ? i === 99 ? 8 : 4 + i % 9 : number(players, 4, 12));
  const total = seats.reduce((a, b) => a + b);
  assert.ok(values.out, 'Supply --out <new report.json>');
  return { ports, seats, out: values.out,
    plan: { nodes, rooms, players, total, waves, spectators, reconnect, seconds, fleet, auto, reuseSessions, external: !!ports } };
}

function statistics(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const q = f => sorted.length ? +sorted[Math.ceil(f * sorted.length) - 1].toFixed(1) : null;
  return { completed: samples.length, p95Ms: q(0.95), p99Ms: q(0.99) };
}

async function all(items, fn) {
  // Let every in-flight request settle before the owner closes its resources.
  const rows = await Promise.allSettled(items.map(fn));
  const failed = rows.find(row => row.status === 'rejected');
  if (failed) throw failed.reason;
  return rows.map(row => row.value);
}

export async function rehearse({ ports, seats, out, plan }) {
  const record = openSync(out, 'wx', 0o600);
  const report = { plan, waves: [], operations: {}, attempts: 0, failed: 0, contention: 0, sessionsReused: 0, ok: false };
  const samples = new Map(), errors = new Map(), started = performance.now();
  const children = [], peers = [], rooms = new Set(), matches = new Set();
  const abort = new AbortController();
  const stop = () => abort.abort();
  const { signal } = abort;
  let folder, stage = 'setup';
  const stopPeers = async () => {
    const active = peers.splice(0);
    await all(active, async ws => {
      if (ws.readyState === WebSocket.CLOSED) return;
      const closed = once(ws, 'close', { signal: AbortSignal.timeout(5000) });
      ws.close();
      await closed;
    });
  };
  async function measure(name, fn) {
    signal.throwIfAborted();
    const times = samples.get(name) ?? [];
    samples.set(name, times);
    report.attempts++;
    const start = performance.now();
    try {
      const value = await fn();
      times.push(performance.now() - start);
      return value;
    } catch (error) {
      report.failed++;
      errors.set(name, (errors.get(name) ?? 0) + 1);
      report.firstFailure ??= { operation: name, status: error.status, code: error.code };
      throw error;
    }
  }
  async function launch(program, args, env) {
    const child = spawn(program, args, { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      TOKIO_WORKER_THREADS: '2', ...env }, stdio: ['ignore', 'pipe', 'ignore'] });
    const exit = new Promise(resolve => child.once('close', resolve));
    child.once('error', () => abort.abort());
    children.push({ child, exit });
    const reader = createInterface({ input: child.stdout });
    const [line] = await Promise.race([once(reader, 'line', { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) }),
      exit.then(() => { throw Error('Startup failed'); })]);
    reader.close();
    return number(JSON.parse(line).port, 1, 65535);
  }
  async function post(url, token, body, expected = 200) {
    const response = await fetch(url, { method: 'POST', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
    if (response.status !== expected) {
      await response.body?.cancel();
      throw Object.assign(Error('Unexpected response'), { status: response.status });
    }
    if (expected === 200) return response.json();
    assert.equal(await response.text(), '');
  }
  const call = (node, token, action, body, expected) =>
    measure(action, () => post(node.url + '/lobby/' + action, token, body, expected));
  const command = (client, operation, payload) => measure(operation, async () => {
    const ack = await client.send(request(client, operation, payload));
    if (!ack.accepted && operation === 'buzz' && ack.error === 'BUZZ_TAKEN') report.contention++;
    else assert.equal(ack.accepted, true);
    return ack;
  });

  try {
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    const database = process.env.EGS_TEST_DATABASE_URL;
    const pg = new URL(database);
    assert.ok(/^postgres(ql)?:$/.test(pg.protocol) && pg.hostname === '127.0.0.1' && !pg.search && !pg.hash);
    const admin = ports ? process.env.EGS_ADMIN_KEY : secret();
    assert.ok(admin && admin.length >= 32);
    const key = secret(), namespace = randomUUID(), nodes = [];
    folder = mkdtempSync(join(tmpdir(), 'egs-room-run-'));
    const accounts = Array.from({ length: plan.total + plan.rooms * plan.spectators },
      (_, i) => ({ playerId: 'user' + i, credential: secret() }));
    const table = join(folder, 'players.json');
    writeFileSync(table, JSON.stringify(accounts), { mode: 0o600, flag: 'wx' });
    let offset = 0;
    const groups = seats.map(count => {
      const members = accounts.slice(offset, offset + count + plan.spectators);
      offset += members.length;
      return { count, members };
    });
    stage = 'startup';
    const hostArgs = ['--game', 'buzzer', '--port', '0', '--players', '12', '--min-players', '4', '--rule-workers', '2'];
    const hostEnv = { EGS_SECRET: key, EGS_ADMIN_KEY: admin, EGS_DATABASE_URL: database };
    const fleet = plan.fleet ? await launch(binary, ['fleet', ...hostArgs, '--max-nodes', String(plan.nodes),
      ...plan.auto ? ['--auto', '--nodes', '1'] : ['--nodes', String(plan.nodes)]], hostEnv) : undefined;
    // Sample at explicit barriers. Keep operator credentials, node IDs, ports and routes private.
    const sample = async () => {
      if (!fleet) return;
      const response = await fetch(local(fleet) + '/v1/admin/capacity', {
        redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        headers: { authorization: 'Bearer ' + admin }
      });
      assert.equal(response.status, 200);
      const snapshot = await response.json();
      const count = snapshot.nodes.length;
      assert.ok(count > 0 && count <= plan.nodes);
      const peak = report.peak ??= { initialNodes: count, nodes: 0, rooms: 0, connections: 0, samples: 0 };
      peak.nodes = Math.max(peak.nodes, count);
      peak.rooms = Math.max(peak.rooms, snapshot.activeRooms);
      peak.connections = Math.max(peak.connections, snapshot.connections);
      peak.samples++;
    };
    await sample();
    for (let i = 0; i < plan.nodes; i++) {
      const port = ports?.[i] ?? fleet ?? await launch(binary,
        ['serve', ...hostArgs, '--node-id', 'cap' + namespace.slice(0, 8) + i], hostEnv);
      const endpoint = await launch(lobby, [], { EGS_ADMIN_KEY: admin, EGS_PORT: String(port),
        EGS_LOBBY_DATABASE_URL: database, EGS_LOBBY_SHARED: '1', EGS_LOBBY_NAMESPACE: namespace,
        EGS_LOBBY_PLAYERS: '12', EGS_LOBBY_IDENTITIES_FILE: table, EGS_LOBBY_MAX_ACCOUNTS: String(accounts.length),
        EGS_LOBBY_MAX_ROOMS: String(plan.rooms), EGS_LOBBY_MAX_RECEIPTS: '8192' });
      nodes.push({ gateway: local(port), url: local(endpoint) });
    }

    async function enter(node, session, roomId, seat) {
      const { grant } = await call(node, session, 'grant', { roomId });
      const auth = await measure('ticket', () => post(node.gateway + '/v1/session', grant));
      return measure('connect', async () => {
        let close;
        const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
        const timed = Promise.withResolvers();
        const cancel = () => timed.reject(deadline.reason);
        deadline.addEventListener('abort', cancel, { once: true });
        try {
          deadline.throwIfAborted();
          const client = await Promise.race([timed.promise, connect({ after: fn => { close = fn; } }, {
            game: 'buzzer', roomId, url: node.gateway, tickets: { [seat]: auth.ticket }
          }, seat)]);
          peers.push(client.ws);
          assert.equal(client.current.seat, seat);
          assert.equal(client.current.roomId, roomId);
          return client;
        } catch (error) {
          close?.();
          throw error;
        } finally {
          deadline.removeEventListener('abort', cancel);
        }
      });
    }
    async function admit(index, wave) {
      const node = nodes[index % nodes.length], { count, members } = groups[index];
      // Reuse only the lobby session. Every admission and reconnect still
      // needs a fresh seat grant, gateway ticket and socket. Fail on expiry.
      const sessions = await all(members, async user => {
        if (plan.reuseSessions && wave > 0) {
          report.sessionsReused++;
          return user.session;
        }
        const { session } = await call(node, user.credential, 'login', {});
        if (plan.reuseSessions) user.session = session;
        return session;
      });
      const intent = { requestId: 'room-' + wave, room: { playerCount: count, minPlayers: count } };
      const created = await call(node, sessions[0], 'create', intent);
      const { roomId, joinCode, watchCode } = created;
      assert.ok(!rooms.has(roomId));
      rooms.add(roomId);
      const clients = await all(sessions, async (token, i) => {
        const viewer = i === count;
        let seat = 'p1';
        if (i) {
          const member = await call(node, token, viewer ? 'watch' : 'join',
            { code: viewer ? watchCode : joinCode, requestId: 'entry-' + wave });
          seat = member.seat;
          assert.ok(viewer ? seat === 'spectator' : /^p\d+$/.test(seat));
          assert.equal(member.roomId, roomId);
        }
        return enter(node, token, roomId, seat);
      });
      assert.equal(new Set(clients.map(p => p.current.seat)).size, clients.length);
      const matchId = clients[0].current.matchId;
      assert.ok(!matches.has(matchId));
      matches.add(matchId);
      if (plan.reconnect) {
        const old = clients[count - 1], close = once(old.ws, 'close', { signal: AbortSignal.timeout(5000) });
        old.ws.close();
        await close;
        clients[count - 1] = await enter(node, sessions[count - 1], roomId, old.current.seat);
      }
      assert.ok(clients.every(p => p.current.matchId === matchId));
      return { index, node, clients, count, sessions, query: { roomId, matchId } };
    }

    for (let wave = 0; wave < plan.waves; wave++) {
      signal.throwIfAborted();
      const begin = performance.now(), batch = [];
      stage = 'admission';
      for (let index = 0; index < plan.rooms; index += nodes.length) {
        batch.push(...await all(nodes.slice(0, plan.rooms - index), (_, j) => admit(index + j, wave)));
      }
      await sample();
      const ready = performance.now();
      stage = 'start';
      await all(batch, room => command(room.clients[0], 'start'));
      const users = batch.flatMap(room => room.clients);
      await all(users, p => p.until(f => f.view?.phase === 'playing'));
      stage = 'play';
      await sample();
      const active = performance.now();
      for (let turn = 0; turn < 5; turn++) {
        await wait(Math.max(100, plan.seconds * 1000 / plan.waves * (turn + 1) / 5 - (performance.now() - active)), undefined, { signal });
        await all(batch, async room => {
          const players = room.clients.slice(0, room.count);
          assert.ok(players.every(p => p.current.view.bots.length === 0));
          const contenders = room.scorer ? [room.scorer] : players;
          const replies = await all(contenders, p => command(p, 'buzz'));
          assert.equal(replies.filter(r => r.accepted).length, 1);
          room.scorer = contenders[replies.findIndex(r => r.accepted)];
          const { view } = await room.scorer.until(f => f.view?.holder === f.seat);
          const sum = view.question.match(/\d+/g).map(Number).reduce((a, b) => a + b);
          await command(room.scorer, 'answer', { choice: view.choices.indexOf(sum) });
          await all(room.clients, p => p.until(f => f.view?.round > turn + 1 || f.view?.phase === 'finished'));
        });
      }
      const played = performance.now();
      await sample();
      stage = 'settlement';
      for (let index = 0; index < batch.length; index += nodes.length) {
        await all(batch.slice(index, index + nodes.length), async room => {
          const { node, sessions, clients, query, scorer } = room;
          assert.ok(clients.every(p => p.ws.readyState === WebSocket.OPEN &&
            p.current.view.phase === 'finished' && p.current.view.winner === scorer.current.seat &&
            p.current.matchId === query.matchId));
          const result = await call(node, sessions[0], 'result', query);
          assert.equal(result.phase, 'finished');
          assert.equal(result.winner, scorer.current.seat);
          const peer = nodes[(room.index + 1) % nodes.length];
          assert.deepEqual(await call(peer, sessions.at(-1), 'result', query), result);
          await call(peer, sessions[0], 'grant', { roomId: query.roomId }, 409);
        });
      }
      await stopPeers();
      await sample();
      report.waves.push({ rooms: batch.length, clients: users.length, readyMs: Math.round(ready - begin),
        activeMs: Math.round(played - active), elapsedMs: Math.round(performance.now() - begin) });
    }
    report.ok = true;
  } catch (error) {
    report.failedStage = stage;
    report.firstFailure ??= { operation: stage, code: error.code };
  } finally {
    await stopPeers().catch(() => { report.socketCleanupFailed = true; });
    for (const { child } of children.reverse()) if (child.exitCode === null && !child.signalCode) child.kill();
    const kill = setTimeout(() => {
      for (const { child } of children) if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
    }, 4000);
    await Promise.allSettled(children.map(row => row.exit));
    clearTimeout(kill);
    try {
      if (folder) rmSync(folder, { recursive: true, force: true });
    } catch {
      report.fileCleanupFailed = true;
    }
    report.processesStopped = children.every(({ child }) => !child.pid || child.exitCode !== null || child.signalCode);
    report.ok &&= report.processesStopped && !report.socketCleanupFailed && !report.fileCleanupFailed && !signal.aborted;
    if (!report.ok) report.failedStage ??= 'cleanup';
    report.unfinishedWaves = plan.waves - report.waves.length;
    report.roomIds = rooms.size;
    report.matchIds = matches.size;
    report.elapsedMs = Math.round(performance.now() - started);
    for (const [name, data] of samples) report.operations[name] = { ...statistics(data), failed: errors.get(name) ?? 0 };
    report.failureRate = report.attempts ? report.failed / report.attempts : null;
    writeFileSync(record, JSON.stringify(report, null, 2) + '\n');
    closeSync(record);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
  return report;
}

if (import.meta.main) {
  const report = await rehearse(settings());
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
}
