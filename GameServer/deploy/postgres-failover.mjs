// SPDX-License-Identifier: Apache-2.0
// Opt in with EGS_PG_BIN. No caller-provided database or service is used.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { binary, connect, request } from '../tests/support.mjs';

const bin = process.env.EGS_PG_BIN;
if (!bin || !isAbsolute(bin) || process.platform === 'win32' || process.getuid() === 0) {
  throw Error('Run as a non-root POSIX user with EGS_PG_BIN set to a PostgreSQL 16 bin directory');
}
const host = '127.0.0.1';
const root = await realpath(await mkdtemp(join(tmpdir(), 'egs-pg-ha-')));
const password = () => randomBytes(32).toString('hex');
const env = { PATH: process.env.PATH, TMPDIR: root, LC_ALL: 'C' };
const pg = { ...env, PGHOST: host, PGUSER: 'drill', PGDATABASE: 'postgres', PGCONNECT_TIMEOUT: '2', PGPASSWORD: password() };
const abort = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => abort.abort());
const cleanup = [];
let appGroup;
const t = { after: callback => cleanup.push(callback) };
let stage = 'check PostgreSQL';
const run = promisify(execFile);
async function tool(name, ...args) {
  const { stdout } = await run(join(bin, name), args, { env: pg, timeout: 30000, signal: abort.signal });
  return stdout.trim();
}
async function until(check, ms = 10000) {
  const end = performance.now() + ms;
  do {
    if (await check()) return;
    await wait(50, undefined, { signal: abort.signal });
  } while (performance.now() < end);
  throw Error('Deadline');
}

function launch(executable, args, environment) {
  const child = spawn(executable, args, {
    env: environment, detached: executable === binary, stdio: ['ignore', 'pipe', 'ignore']
  });
  if (executable === binary) appGroup = child.pid;
  const exit = new Promise(resolve => {
    child.once('error', () => resolve(-1));
    child.once('exit', code => resolve(code));
  });
  const running = () => child.pid && child.exitCode === null && !child.signalCode;
  async function stop() {
    if (running()) child.kill(executable === binary ? 'SIGTERM' : 'SIGINT');
    const timeout = setTimeout(() => { if (running()) child.kill('SIGKILL'); }, 10000);
    const code = await exit;
    clearTimeout(timeout);
    return code;
  }
  cleanup.push(stop);
  return { child, running, stop };
}

// EGS workers inherit the isolated application process group and close on EOF.
function appExited() {
  if (!appGroup) return true;
  try { process.kill(-appGroup, 0); } catch (error) { return error.code === 'ESRCH'; }
  return false;
}

const ports = new Set([Number(process.env.EGS_PG_SKIP_PORT)]);
async function listener(callback) {
  for (;;) {
    const server = createServer(callback);
    server.listen(0, host);
    await once(server, 'listening');
    const { port } = server.address();
    if (!ports.has(port)) {
      ports.add(port);
      return { server, port };
    }
    server.close();
  }
}
async function freePort() {
  const { server, port } = await listener();
  await new Promise(resolve => server.close(resolve));
  return port;
}

// The application endpoint remains stable. Never route to a recovering standby.
async function relay() {
  let target;
  const open = new Set();
  const { server, port } = await listener(client => {
    if (!target) return client.destroy();
    const upstream = createConnection({ host, port: target });
    for (const socket of [client, upstream]) {
      open.add(socket);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => {
        open.delete(socket);
        client.destroy();
        upstream.destroy();
      });
    }
    client.pipe(upstream).pipe(client);
  });
  function route(next) {
    target = next;
    for (const socket of open) socket.destroy();
  }
  cleanup.push(() => {
    route();
    return new Promise(resolve => server.close(resolve));
  });
  return { port, route };
}

async function database(name, primary) {
  const path = join(root, name);
  const port = String(await freePort());
  if (primary) {
    await tool('pg_basebackup', '-p', primary.port, '-D', path, '-c', 'fast', '-X', 'stream', '-R', '-w');
  } else {
    const file = join(root, 'password');
    await writeFile(file, pg.PGPASSWORD, { mode: 0o600 });
    await tool('initdb', '-D', path, '-U', pg.PGUSER, '-A', 'scram-sha-256', '--pwfile=' + file, '--no-locale', '-E', 'UTF8');
  }
  const service = launch(join(bin, 'postgres'), [
    '-D', path, '-h', host, '-p', port, '-k', '', '-c', 'synchronous_standby_names=' + (primary ? '' : '*')
  ], pg);
  service.child.stdout.resume();
  function sql(query) {
    return tool('psql', '-p', port, '-XAtqw', '-v', 'ON_ERROR_STOP=1', '-c', query);
  }
  await until(async () => {
    assert.ok(service.running());
    return await sql("SELECT current_setting('data_directory')").catch(() => '') === path;
  });
  assert.equal(await sql('SELECT pg_is_in_recovery()'), primary ? 't' : 'f');
  return { ...service, port, sql, path };
}

async function play(url, admin, roomId, finish) {
  const response = await fetch(url + '/v1/rooms', {
    method: 'POST', headers: { authorization: 'Bearer ' + admin }, body: JSON.stringify({ roomId }),
    signal: AbortSignal.timeout(5000), redirect: 'error'
  });
  assert.ok(response.ok);
  const room = { ...await response.json(), url };
  const player = await connect(t, room, 'p1');
  const other = await connect(t, room, 'p2');
  const receipts = [];
  async function submit(command) {
    const receipt = await player.send(command);
    assert.ok(receipt.accepted);
    receipts.push([command, receipt]);
    await player.until(row => row.seq === receipt.seq);
  }
  await submit(request(player, 'start'));
  for (let i = 1; i <= 5; i++) {
    await submit(request(player, 'buzz'));
    if (finish || i < 5) await submit(answer(player));
  }
  assert.equal(player.current.view.scores.p1, finish ? 5 : 4);
  const old = player.current;
  const second = await other.until(row => row.seq === old.seq);
  return { room, player, other, receipts, old, second };
}

function answer(player) {
  const { question, choices, holder } = player.current.view;
  assert.equal(holder, 'p1');
  const [, left, right] = /^(\d+) \+ (\d+) = \?$/.exec(question);
  const choice = choices.indexOf(Number(left) + Number(right));
  assert.ok(choice >= 0);
  return request(player, 'answer', { choice });
}

async function resume({ room, old, second, receipts }) {
  const next = await connect(t, room, 'p1');
  const peer = await connect(t, room, 'p2');
  assert.equal(next.current.matchId, old.matchId);
  assert.equal(next.current.seq, old.seq);
  assert.ok(BigInt(next.current.epoch) > BigInt(old.epoch));
  assert.equal(peer.current.epoch, next.current.epoch);
  assert.equal(peer.current.seat, 'p2');
  assert.equal(peer.current.matchId, old.matchId);
  assert.deepEqual(peer.current.view, second.view);
  assert.deepEqual(next.current.view, old.view);
  for (const [command, ack] of receipts) assert.deepEqual(await next.send(command), ack);
  assert.equal(next.current.seq, old.seq);
  return next;
}

const state = [
  'SELECT json_agg(json_build_array(room_id,seq,snapshot,winner,',
  '(SELECT json_agg(e ORDER BY e.seq) FROM egs_events e WHERE e.room_id=r.room_id),',
  '(SELECT json_agg(a ORDER BY a.command_key) FROM egs_receipts a WHERE a.room_id=r.room_id),',
  '(SELECT json_agg(f ORDER BY f.command_key) FROM egs_refusals f WHERE f.room_id=r.room_id),',
  '(SELECT json_agg(json_build_array(winner,points)) FROM egs_results WHERE room_id=r.room_id),',
  '(SELECT count(*) FROM egs_outbox WHERE room_id=r.room_id)) ORDER BY room_id) FROM egs_rooms r'
].join(' ');

async function drill() {
  const version = await tool('postgres', '--version');
  assert.match(version, /^postgres \(PostgreSQL\) 16\.\d+$/);
  stage = 'start primary';
  const primary = await database('primary');
  stage = 'stream physical backup';
  const standby = await database('standby', primary);
  const sync = "SELECT count(*) FROM pg_stat_replication WHERE state='streaming' AND sync_state='sync'";
  await until(async () => await primary.sql(sync) === '1');
  stage = 'start EGS';
  const link = await relay();
  link.route(primary.port);
  const admin = password();
  const clientPassword = password();
  const setup = join(root, 'role.sql');
  await writeFile(setup, "CREATE ROLE egs_app LOGIN PASSWORD '" + clientPassword +
    "'; GRANT CREATE ON SCHEMA public TO egs_app;", { mode: 0o600 });
  await tool('psql', '-p', primary.port, '-XAtqw', '-v', 'ON_ERROR_STOP=1', '-f', setup);
  await rm(setup);
  const service = launch(binary, ['serve', '--port', String(await freePort()), '--game', 'buzzer'], {
    ...env, EGS_ADMIN_KEY: admin, EGS_SECRET: password(),
    EGS_DATABASE_URL: 'postgresql://egs_app:' + clientPassword + '@' + host + ':' + link.port + '/postgres?application_name=egs_drill'
  });
  const output = createInterface({ input: service.child.stdout });
  let startup;
  output.once('line', line => { startup = line; });
  await until(() => { assert.ok(service.running()); return startup; });
  const info = JSON.parse(startup);
  const url = 'http://' + host + ':' + info.port;
  stage = 'play two rooms';
  const settled = await play(url, admin, 'completed', true);
  const pending = await play(url, admin, 'live', false);
  stage = 'verify synchronous WAL and standby replay';
  const connected = "SELECT count(*) > 0 FROM pg_stat_activity WHERE application_name='egs_drill' AND usename='egs_app'";
  assert.equal(await primary.sql(connected), 't');
  assert.equal(await primary.sql(sync), '1');
  const lsn = await primary.sql('SELECT pg_current_wal_flush_lsn()');
  assert.match(lsn, /^[0-9A-F]+\/[0-9A-F]+$/);
  await until(async () => await standby.sql("SELECT pg_last_wal_replay_lsn() >= '" + lsn + "'::pg_lsn") === 't');
  const before = JSON.parse(await primary.sql(state));
  assert.deepEqual(JSON.parse(await standby.sql(state)), before);
  assert.deepEqual(before.map(row => [row[0], row[1], row[5].length, row[6], ...row.slice(7)]), [
    ['completed', 12, 11, null, [['p1', 1]], 1], ['live', 11, 10, null, null, 0]
  ]);
  stage = 'stop primary and wait for all old sessions to close';
  assert.equal(await primary.stop(), 0);
  link.route();
  await until(() => [settled, pending].every(({ player, other }) =>
    [player, other].every(client => client.ws.readyState === WebSocket.CLOSED)));
  stage = 'promote standby';
  await tool('pg_ctl', '-D', standby.path, '-w', '-t', '15', 'promote');
  assert.equal(await standby.sql('SELECT pg_is_in_recovery()'), 'f');
  assert.deepEqual(JSON.parse(await standby.sql(state)), before);
  await until(async () => await standby.sql('SELECT bool_and(lease_until <= clock_timestamp()) FROM egs_rooms') === 't');
  stage = 'restore both rooms through the same EGS process';
  link.route(standby.port);
  const player = await resume(pending);
  await resume(settled);
  assert.ok(service.running());
  assert.equal(await standby.sql(connected), 't');
  assert.deepEqual(JSON.parse(await standby.sql(state)), before);
  stage = 'finish the recovered match and retry the final answer';
  const final = answer(player);
  const ack = await player.send(final);
  assert.ok(ack.accepted);
  assert.equal(ack.epoch, player.current.epoch);
  assert.deepEqual(await player.send(final), ack);
  await player.until(row => row.view.winner === 'p1');
  const after = JSON.parse(await standby.sql(state));
  assert.deepEqual(after[0], before[0]);
  assert.deepEqual(after[1][4].slice(0, -1), before[1][4]);
  const last = after[1][4].at(-1);
  assert.equal(last.epoch, Number(ack.epoch));
  assert.equal(last.seq, Number(ack.seq));
  assert.deepEqual(last.event.input, { seat: 'p1', type: 'answer', payload: final.payload });
  assert.equal(after[1][3], 'p1');
  assert.equal(after[1][1], 12);
  assert.deepEqual(after[1][5].filter(row => row.command_key !== 'p1:' + final.commandId), before[1][5]);
  assert.equal(after[1][5].length, 11);
  assert.deepEqual(after[1].slice(6), [null, [['p1', 1]], 1]);
  return { version, lsn, replayedReceipts: pending.receipts.length + settled.receipts.length,
    originalEpoch: pending.old.epoch, recoveredEpoch: ack.epoch,
    sequences: after.map(row => row[1]), points: after.map(row => row[7][0][1]), outbox: after.map(row => row[8]) };
}

try {
  const result = await drill();
  abort.signal.throwIfAborted();
  console.log(JSON.stringify(result));
} catch (error) {
  process.exitCode = 1;
  const line = error.stack?.match(/postgres-failover\.mjs:(\d+)/)?.[1];
  console.error('Drill failed during ' + stage + ' (' + error.name + ', line ' + line + ')');
} finally {
  for (const close of cleanup.reverse()) {
    try { await close(); } catch { process.exitCode = 1; }
  }
  for (let i = 0; i < 40 && !appExited(); i++) await wait(50);
  if (!appExited() || ['primary', 'standby'].some(name => existsSync(join(root, name, 'postmaster.pid')))) {
    console.error('Process shutdown unconfirmed. Retaining private directory.');
    process.exitCode = 1;
  } else {
    await rm(root, { recursive: true });
    console.log('EGS and temporary PostgreSQL servers stopped. Private directory removed.');
  }
}
