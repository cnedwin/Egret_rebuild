// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';
import { binary, startService, connect, request } from './support.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;
const test = process.env.EGS_TEST_LOBBY === '1' && database ? nodeTest : nodeTest.skip;
const program = join(dirname(binary), 'examples', process.platform === 'win32' ? 'lobby.exe' : 'lobby');

async function setup(t, users = 3) {
  const pg = new URL(database);
  assert.ok(pg.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => pg.searchParams.has(k)));
  const host = await startService(t);
  const dir = mkdtempSync(join(tmpdir(), 'egs-capacity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const accounts = Array.from({ length: users }, (_, i) =>
    ({ playerId: 'p' + i, credential: randomBytes(32).toString('hex') }));
  const path = join(dir, 'users.json');
  writeFileSync(path, JSON.stringify(accounts), { flag: 'wx', mode: 0o600 });
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    EGS_ADMIN_KEY: host.admin, EGS_PORT: new URL(host.url).port,
    EGS_LOBBY_DATABASE_URL: database, EGS_LOBBY_NAMESPACE: randomUUID(), EGS_LOBBY_SHARED: '1',
    EGS_LOBBY_IDENTITIES_FILE: path, EGS_LOBBY_MAX_ACCOUNTS: String(users),
    EGS_LOBBY_MAX_ROOMS: '1', EGS_LOBBY_MAX_PARTIES: '2', EGS_LOBBY_MAX_RECEIPTS: '8'
  };
  async function start(patch = {}, refuse = false) {
    const child = spawn(program, [], { env: { ...env, ...patch }, stdio: ['ignore', 'pipe', 'pipe'] });
    const exit = once(child, 'exit');
    let errors = '';
    child.stderr.on('data', b => { errors += b; });
    const stop = async () => {
      if (child.exitCode === null && !child.signalCode) child.kill();
      await exit;
      assert.ok(![path, database, host.admin, ...accounts.map(a => a.credential)].some(s => errors.includes(s)));
    };
    t.after(stop);
    const line = await Promise.race([once(createInterface({ input: child.stdout }), 'line'),
      exit.then(() => null)]);
    if (refuse) {
      assert.equal(line, null, 'invalid or mismatched settings accepted');
      assert.equal((await exit)[0], 1);
      return;
    }
    assert.ok(line, 'failed to start lobby');
    const base = 'http://127.0.0.1:' + JSON.parse(line[0]).port + '/lobby/';
    async function post(session, action, body, status = 200) {
      const response = await fetch(base + action, { method: 'POST', redirect: 'error',
        headers: { authorization: 'Bearer ' + session }, body: JSON.stringify(body) });
      assert.equal(response.status, status, action);
      if (status === 200) return response.json();
      assert.equal(await response.text(), '');
    }
    async function enter(session, roomId) {
      const { grant, seat } = await post(session, 'grant', { roomId });
      const response = await fetch(host.url + '/v1/session', { method: 'POST', redirect: 'error',
        headers: { authorization: 'Bearer ' + grant } });
      assert.equal(response.status, 200);
      const tickets = { [seat]: (await response.json()).ticket };
      return connect(t, { ...host, roomId, tickets }, seat);
    }
    return { post, enter, stop, live: base.replace('http:', 'ws:') + 'live',
      login: i => post(accounts[i].credential, 'login', {}) };
  }
  return start;
}

test('two shared lobbies release a room once, keeping original admission, final score and save after replacement',
  { timeout: 45000 }, async t => {
    const start = await setup(t);
    const one = await start(), two = await start();
    const a = (await one.login(0)).session, b = (await two.login(1)).session, c = (await two.login(2)).session;
    await one.post(a, 'writeSave', { slot: 1, version: '0', data: { stage: 2 } });
    const create = { requestId: 'first' }, next = { requestId: 'next' };
    const both = fn => Promise.all([one, two].map(fn));
    const [room, retry] = await both(node => node.post(a, 'create', create));
    assert.deepEqual(retry, room);
    const { roomId, joinCode, watchCode } = room;
    const entry = { code: joinCode, requestId: 'seat' };
    const seats = await both(node => node.post(b, 'join', entry));
    assert.deepEqual(seats[0], seats[1]);
    assert.equal(seats[0].seat, 'p2');
    assert.deepEqual(await one.post(b, 'join', { ...entry, requestId: 'rejoin' }), seats[0]);
    await two.enter(b, roomId);
    const player = await one.enter(a, roomId);
    const query = { roomId, matchId: player.current.matchId };
    assert.equal((await two.post(b, 'result', query)).phase, 'waiting');
    await two.post(a, 'create', next, 429);
    const begin = request(player, 'start');
    const started = await player.send(begin);
    assert.ok(started.accepted);
    assert.deepEqual(await player.send(begin), started);
    assert.equal((await player.send(request(player, 'start'))).accepted, false);
    for (let turn = 0; turn < 5; ++turn) {
      await player.until(f => f.view?.round === turn + 1);
      assert.ok((await player.send(request(player, 'buzz'))).accepted);
      const { view } = await player.until(f => f.view?.holder === 'p1');
      const answer = view.question.match(/\d+/g).map(Number).reduce((x, y) => x + y);
      assert.ok((await player.send(request(player, 'answer', { choice: view.choices.indexOf(answer) }))).accepted);
    }
    await player.until(f => f.view?.phase === 'finished');
    await two.post(a, 'create', next, 429);
    await two.post(c, 'result', query, 403);
    const [final, again] = await both(node => node.post(a, 'result', query));
    assert.deepEqual(final, again);
    assert.equal(final.winner, 'p1');
    const summary = await two.post(b, 'roomDetails', { roomId });
    assert.equal(summary.phase, 'finished');
    assert.equal(summary.status, 'matched');
    assert.equal(summary.matchId, query.matchId);
    await one.post(c, 'roomDetails', { roomId }, 403);
    const [second, replay] = await both(node => node.post(a, 'create', next));
    assert.deepEqual(replay, second);
    assert.notEqual(second.roomId, roomId);
    await two.post(a, 'create', { requestId: 'third' }, 429);
    await one.post(c, 'watch', { code: watchCode, requestId: 'late' }, 403);
    await two.post(a, 'grant', { roomId }, 409);
    await one.stop();
    await two.stop();
    for (const key of ['ROOMS', 'PARTIES', 'RECEIPTS']) await start({ ['EGS_LOBBY_MAX_' + key]: '9' }, true);
    const replaced = await start();
    assert.deepEqual(await replaced.post(b, 'roomDetails', { roomId }), summary);
    const first = await replaced.post(a, 'create', create);
    assert.equal(first.roomId, roomId);
    assert.ok(!first.joinCode && !first.watchCode);
    assert.deepEqual(await replaced.post(b, 'join', entry), seats[0]);
    assert.deepEqual(await replaced.post(b, 'result', query), final);
    await replaced.post(b, 'result', { ...query, matchId: '0'.repeat(32) }, 409);
    assert.equal((await replaced.post(a, 'readSave', { slot: 1 })).data.stage, 2);
    assert.equal((await replaced.login(0)).rooms.length, 2);
  });

test('identity file and process stream limits support 129 subscriptions and release only closed slots',
  { timeout: 60000 }, async t => {
    const start = await setup(t, 130);
    for (const patch of [
      { EGS_LOBBY_IDENTITIES: '[]' }, { EGS_LOBBY_MAX_ACCOUNTS: '128' },
      { EGS_LOBBY_MAX_ACCOUNTS: '2049' }, { EGS_LOBBY_MAX_STREAMS: '2049' },
      { EGS_LOBBY_MAX_ROOMS: '0' }, { EGS_LOBBY_MAX_ROOMS: '513' },
      { EGS_LOBBY_MAX_PARTIES: '01' }, { EGS_LOBBY_MAX_RECEIPTS: '8193' }
    ]) await start(patch, true);
    const one = await start({ EGS_LOBBY_MAX_STREAMS: '129' });
    const peer = await start({ EGS_LOBBY_MAX_STREAMS: '1' });
    const sockets = [];
    t.after(() => { for (const ws of sockets) ws.close(); });
    async function open(i, refuse = false) {
      const session = (await peer.login(i)).session;
      const ws = new WebSocket(one.live);
      sockets.push(ws);
      const type = await Promise.race(['open', 'error'].map(name => once(ws, name).then(() => name)));
      assert.equal(type, refuse ? 'error' : 'open');
      if (refuse) return;
      const ready = once(ws, 'message');
      ws.send(JSON.stringify({ session }));
      assert.equal((await ready)[0].data, 'ready');
    }
    for (let i = 0; i < 128; i += 8) await Promise.all(Array.from({ length: 8 }, (_, j) => open(i + j)));
    await open(128);
    await open(129, true);
    const closed = once(sockets[0], 'close');
    sockets[0].close();
    await closed;
    await open(129);
    assert.equal(sockets.filter(ws => ws.readyState === WebSocket.OPEN).length, 129);
  });

test('capacity rehearsal distinguishes renewed logins from session reuse without skipping admission',
  { timeout: 60000 }, async t => {
    const pg = new URL(database);
    assert.ok(pg.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => pg.searchParams.has(k)));
    pg.search = '';
    const dir = mkdtempSync(join(tmpdir(), 'egs-waves-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const script = fileURLToPath(new URL('../deploy/party-capacity.mjs', import.meta.url));
    for (const reuse of [false, true]) {
      const path = join(dir, reuse ? 'reuse.json' : 'login.json');
      const args = [script, '--fleet', '--nodes', '2', '--rooms', '1', '--players', '4',
        '--waves', '2', '--out', path];
      if (reuse) args.push('--reuse-sessions');
      const child = spawn(process.execPath, args, { stdio: 'ignore', env: {
        PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
        EGS_BIN: binary, EGS_TEST_DATABASE_URL: pg.href
      } });
      const done = once(child, 'exit');
      t.after(async () => {
        if (child.exitCode === null && !child.signalCode) child.kill();
        await done;
      });
      const [code] = await done;
      // A rehearsal that fails still writes its report: say where it stopped before checking the exit code.
      let raw = '';
      try {
        raw = readFileSync(path, 'utf8');
      } catch (error) {
        if (code === 0) throw error;
      }
      const stopped = raw ? JSON.parse(raw) : {};
      assert.equal(code, 0, `rehearsal stopped at ${stopped.failedStage} (${JSON.stringify(stopped.firstFailure)})`);
      assert.ok(!raw.includes(pg.href));
      const report = JSON.parse(raw);
      assert.ok(report.ok && report.processesStopped);
      assert.equal(report.plan.reuseSessions, reuse);
      assert.equal(report.sessionsReused, reuse ? 5 : 0);
      assert.equal(report.operations.login.completed, reuse ? 5 : 10);
      assert.equal(report.operations.ticket.completed, 12);
      assert.equal(report.operations.connect.completed, 12);
      assert.equal(report.roomIds, 2);
      assert.equal(report.matchIds, 2);
    }
  });

test('shared Quest replicas require the same admission limit even with an identical advertised build',
  { timeout: 30000 }, async t => {
    const start = await setup(t);
    const health = { version: 1, game: 'quest', buildHash: 'a'.repeat(64), fullRoundLimit: 12,
      room: { playerCount: 6, minPlayers: 2, teamCount: 0 } };
    const server = createServer((req, res) => {
      if (req.url === '/healthz') return res.end(JSON.stringify(health));
      res.writeHead(404).end();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const config = { EGS_PORT: String(server.address().port), EGS_LOBBY_PLAYERS: '6' };
    const one = await start(config);
    const { session } = await one.login(0);
    const requestId = 'queue';
    await one.post(session, 'match', { requestId, room: { playerCount: 5, minPlayers: 2 } }, 400);
    const entered = await one.post(session, 'match', { requestId, room: { playerCount: 4, minPlayers: 2 } });
    health.fullRoundLimit = 18;
    await start(config, true);
    delete health.fullRoundLimit;
    await start(config, true);
    health.fullRoundLimit = 12;
    const two = await start(config);
    const retry = await two.post(session, 'match', { requestId, room: { playerCount: 4, minPlayers: 2 } });
    assert.deepEqual(retry, entered);
  });
