// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test as nodeTest } from 'node:test';
import { binary, startService } from './support.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;
const test = process.env.EGS_TEST_LOBBY === '1' && database ? nodeTest : nodeTest.skip;
const executable = join(dirname(binary), 'examples', process.platform === 'win32' ? 'lobby.exe' : 'lobby');
const secret = () => randomBytes(32).toString('hex');
const identity = { provider: 'test', subject: 'subject' };

async function cluster(t) {
  const pg = new URL(database);
  assert.ok(pg.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => pg.searchParams.has(k)));
  const gateway = await startService(t, 'buzzer', secret(), {}, ['--players', '6']);
  const accounts = Array.from({ length: 8 }, (_, i) => ({ playerId: 'u' + i, credential: secret() }));
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    EGS_ADMIN_KEY: gateway.admin, EGS_PORT: new URL(gateway.url).port, EGS_LOBBY_PLAYERS: '6',
    EGS_LOBBY_DATABASE_URL: database, EGS_LOBBY_NAMESPACE: randomUUID(), EGS_LOBBY_SHARED: '1',
    EGS_LOBBY_IDENTITIES: JSON.stringify(accounts),
    EGS_LOBBY_PROVIDERS: JSON.stringify([{ ...identity, playerId: 'u0' }])
  };
  async function start(patch = {}, refuse = false) {
    const child = spawn(executable, [], { env: { ...env, ...patch }, stdio: ['ignore', 'pipe', 'pipe'] });
    const exit = once(child, 'exit');
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    async function stop() {
      if (child.exitCode === null && !child.signalCode) child.kill();
      await exit;
      assert.ok(![database, gateway.admin, ...accounts.map(a => a.credential)].some(s => stderr.includes(s)));
    }
    t.after(stop);
    const line = await Promise.race([
      once(createInterface({ input: child.stdout }), 'line').then(([value]) => value),
      exit.then(() => null)
    ]);
    if (refuse) {
      assert.equal(line, null, 'invalid shared settings must prevent startup');
      assert.equal((await exit)[0], 1);
      return;
    }
    assert.ok(line, 'expected a running shared lobby');
    const { port } = JSON.parse(line);
    async function post(token, route, body = {}, expected = 200) {
      const res = await fetch('http://127.0.0.1:' + port + '/lobby/' + route, {
        method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(body), redirect: 'error'
      });
      const text = await res.text();
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.ok([expected].flat().includes(res.status), route + ' returned ' + res.status);
      if (!res.ok) return assert.equal(text, '');
      assert.ok(![database, gateway.admin, token, ...accounts.map(a => a.credential)].some(s => text.includes(s)));
      return JSON.parse(text);
    }
    return { post, stop, login: i => post(accounts[i].credential, 'login') };
  }
  return { start, admin: gateway.admin, url: gateway.url, accounts };
}

test('shared sessions, login codes, linked rights and logout survive replacement and stay in one namespace',
  { timeout: 30000 }, async t => {
    const { start, admin } = await cluster(t);
    const [one, two] = await Promise.all([start(), start()]);
    const { session } = await one.login(0);
    const save = { slot: 1, version: '0', data: { stage: 3 } };
    await two.post(session, 'writeSave', save);
    const old = await one.post(admin, 'issueLogin', identity);
    const fresh = await two.post(admin, 'issueLogin', identity);
    await one.post(old.loginCode, 'claimLogin', {}, 401);
    const claims = await Promise.all([one, two].map(h => h.post(fresh.loginCode, 'claimLogin', {}, [200, 401])));
    assert.equal(claims.filter(Boolean).length, 1);
    const rotated = claims.find(Boolean).session;
    await one.post(session, 'readSave', { slot: 1 }, 401);
    await two.post(rotated, 'linkDevice', {}, 403);
    const restored = await one.post(rotated, 'readSave', { slot: 1 });
    assert.deepEqual(restored.data, save.data);
    const beforeRestart = await two.post(admin, 'issueLogin', identity);
    await one.stop();
    await two.stop();
    const next = await start();
    const foreign = await start({ EGS_LOBBY_NAMESPACE: randomUUID() });
    await foreign.post(rotated, 'readSave', { slot: 1 }, 401);
    await foreign.post(beforeRestart.loginCode, 'claimLogin', {}, 401);
    assert.deepEqual(await next.post(rotated, 'readSave', { slot: 1 }), restored);
    await next.post(fresh.loginCode, 'claimLogin', {}, 401);
    const { session: resumed } = await next.post(beforeRestart.loginCode, 'claimLogin');
    await next.post(rotated, 'readSave', { slot: 1 }, 401);
    const peer = await start();
    await peer.post(resumed, 'logout');
    await next.post(resumed, 'friends', {}, 401);
    const primary = (await peer.login(0)).session;
    const { linkCode } = await next.post(primary, 'linkDevice');
    const { credential, deviceId } = await peer.post(linkCode, 'claimDevice');
    const device = (await next.post(credential, 'login')).session;
    await peer.post(device, 'devices', {}, 403);
    assert.deepEqual(await peer.post(device, 'readSave', { slot: 1 }), restored);
    const replacement = (await peer.login(0)).session;
    await next.post(device, 'readSave', { slot: 1 }, 401);
    await next.post(replacement, 'revokeDevice', { deviceId });
    await peer.post(credential, 'login', {}, 401);
  });

test('private invitations, queue cancellations, spectators and grants agree across processes and restarts',
  { timeout: 30000 }, async t => {
    const { start, url } = await cluster(t);
    const one = await start(), two = await start();
    const [a, b, c, d, viewer] = await Promise.all([0, 1, 2, 3, 4].map(async i => (await one.login(i)).session));
    const body = { requestId: 'new', room: { playerCount: 2 } };
    const pair = await Promise.all([one, two].map(h => h.post(a, 'create', body)));
    assert.deepEqual(pair[0], pair[1]);
    const { roomId, joinCode, watchCode } = pair[0];
    await two.post(a, 'create', { ...body, room: { playerCount: 4 } }, 409);
    await one.stop();
    const next = await start();
    assert.deepEqual(await next.post(a, 'create', body), pair[0]);
    const req = { requestId: 'enter', code: joinCode };
    const last = await Promise.all([two.post(b, 'join', req, [200, 409]), next.post(c, 'join', req, [200, 409])]);
    assert.equal(last.filter(Boolean).length, 1);
    assert.equal(last.find(Boolean).seat, 'p2');
    const [winner, loser] = last[0] ? [b, c] : [c, b];
    assert.deepEqual(await next.post(winner, 'join', req), last.find(Boolean));
    await two.post(loser, 'grant', { roomId }, 403);
    await two.post(viewer, 'watch', { requestId: 'view', code: watchCode });
    await next.post(viewer, 'join', req, 403);
    assert.equal((await next.post(viewer, 'grant', { roomId })).seat, 'spectator');
    const { grant } = await next.post(winner, 'grant', { roomId });
    const ticket = await fetch(url + '/v1/session', { method: 'POST', headers: { authorization: 'Bearer ' + grant } });
    assert.equal(ticket.status, 200);
    assert.equal((await ticket.json()).seat, 'p2');
    const queue = { ...body, requestId: 'match' };
    const queued = await retryOnBoth(two, next, a, 'match', queue);
    const cancel = { roomId: queued.roomId };
    await two.post(a, 'grant', cancel, 409);
    await next.post(a, 'cancel', cancel);
    assert.equal((await two.post(a, 'match', queue)).status, 'cancelled');
    const requests = await Promise.all([two.post(loser, 'match', queue), next.post(d, 'match', queue)]);
    assert.notEqual(requests[0].roomId, cancel.roomId);
    assert.equal(requests[0].roomId, requests[1].roomId);
    assert.deepEqual(requests.map(x => x.seat).sort(), ['p1', 'p2']);
    await next.stop();
    await two.stop();
    const final = await start();
    assert.equal((await final.post(d, 'match', queue)).status, 'matched');
    assert.equal((await final.post(winner, 'grant', { roomId })).seat, 'p2');
    await final.post(a, 'grant', cancel, 409);
  });

async function retryOnBoth(left, right, token, route, body) {
  const replies = await Promise.all([left, right].map(h => h.post(token, route, body)));
  assert.deepEqual(replies[0], replies[1]);
  return replies[0];
}

test('party receipts, code rotation and a simultaneous whole-team match persist across restarts',
  { timeout: 30000 }, async t => {
    const { start } = await cluster(t);
    const first = await start(), second = await start();
    const [a, b, c, d] = await Promise.all([0, 1, 2, 3].map(async i => (await first.login(i)).session));
    const left = await retryOnBoth(first, second, a, 'createParty', { requestId: 'create' });
    const join = { requestId: 'join', code: left.code };
    await second.post(b, 'joinParty', join);
    const queue = { requestId: 'q', partyId: left.partyId };
    await first.post(a, 'matchParty', queue);
    const reset = await second.post(a, 'cancelParty', { ...queue, requestId: 'cancel' });
    assert.equal((await first.post(a, 'matchParty', queue)).code, reset.code);
    assert.notEqual(reset.code, left.code);
    await first.stop();
    const third = await start();
    assert.equal((await third.post(a, 'partyStatus')).code, reset.code);
    await third.post(d, 'joinParty', join, 403);
    const right = await second.post(c, 'createParty', { requestId: 'other' });
    await third.post(d, 'joinParty', { requestId: 'join', code: right.code });
    const request = { requestId: 'next', region: 'ap', mode: 'casual' };
    await Promise.all([second.post(a, 'matchParty', { ...request, partyId: left.partyId }),
      third.post(c, 'matchParty', { ...request, partyId: right.partyId })]);
    await second.stop();
    await third.stop();
    const peer = await start();
    const parties = await Promise.all([a, b, c, d].map(token => peer.post(token, 'partyStatus')));
    assert.equal(new Set(parties.map(x => x.roomId)).size, 1);
    assert.deepEqual(parties.map(x => x.seat).sort(), ['p1', 'p2', 'p3', 'p4']);
    assert.deepEqual(await peer.post(a, 'matchParty', { ...request, partyId: left.partyId }), parties[0]);
    const { roomId } = parties[0];
    assert.equal((await peer.post(b, 'grant', { roomId })).seat, parties[1].seat);
    assert.equal((await peer.login(3)).rooms.length, 1);
  });

test('shared mode refuses incomplete settings and incompatible peers without invalidating the original lobby',
  { timeout: 30000 }, async t => {
    const { start, accounts } = await cluster(t);
    const active = await start();
    const who = (await active.login(0)).session;
    await start({ EGS_LOBBY_DATABASE_URL: undefined, EGS_LOBBY_NAMESPACE: undefined }, true);
    await start({ EGS_LOBBY_SHARED: 'true' }, true);
    await start({ EGS_LOBBY_IDENTITIES: JSON.stringify(accounts.slice(0, -1)) }, true);
    await start({ EGS_ADMIN_KEY: secret() }, true);
    await start({ EGS_LOBBY_PROVIDERS: undefined }, true);
    await start({ EGS_LOBBY_PLAYERS: undefined }, true);
    await active.post(who, 'partyStatus');
  });

test('even a fixed-size shared lobby must bind the actual game and build', {timeout:25000}, async t=>{
  const {start,admin} = await cluster(t);
  const one = await startService(t,'firefly',secret(),{},[],admin);
  const two = await startService(t,'buzzer',secret(),{},[],admin);
  const other = await startService(t,'firefly',secret(),{},['--seed','77'],admin);
  const settings = host => ({ EGS_PORT:new URL(host.url).port, EGS_LOBBY_PLAYERS:undefined });
  const original = await start(settings(one));
  const {session} = await original.login(0);
  await start(settings(two),true);
  await start(settings(other),true);
  const restored = await start(settings(one));
  await restored.post(session,'friends');
  const {roomId} = await restored.post(session,'create',{requestId:'room'});
  assert.equal((await restored.post(session,'grant',{roomId})).game,'firefly');
});

test('a remote login suppresses an in-flight grant and the shared miss budget survives rotation',
  { timeout: 20000 }, async t => {
    const { start, accounts } = await cluster(t);
    const pending = Promise.withResolvers();
    const gateway = createServer((req, res) => {
      if (req.url === '/healthz') {
        res.end(JSON.stringify({ version: 1, game: 'buzzer', buildHash:'a'.repeat(64), room: { playerCount: 6, minPlayers: 6, teamCount: 0 } }));
      } else if (req.url === '/v1/grants') {
        req.resume();
        pending.resolve(res);
      } else {
        res.writeHead(404).end();
      }
    });
    gateway.listen(0, '127.0.0.1');
    await once(gateway, 'listening');
    t.after(() => {
      gateway.closeAllConnections();
      gateway.close();
    });
    const config = { EGS_PORT: String(gateway.address().port) };
    const left = await start(config);
    const right = await start({ ...config, EGS_LOBBY_IDENTITIES: JSON.stringify(accounts.toReversed()) });
    const alice = (await left.login(0)).session;
    const bob = (await right.login(1)).session;
    const { roomId, joinCode } = await left.post(alice, 'create', { requestId: 'new' });
    const grant = left.post(alice, 'grant', { roomId }, 401);
    const res = await Promise.race([pending.promise, grant.then(() => { throw Error('Grant returned too soon'); })]);
    const replacement = await right.login(0);
    assert.equal(replacement.rooms[0].roomId, roomId);
    res.end(JSON.stringify({ game: 'buzzer', roomId, seat: 'p1', grant: 'late', expiresAt: 4102444800 }));
    await grant;
    const invalid = { requestId: 'join', code: 'wrong' };
    for (let i = 0; i < 5; i++) await (i % 2 ? left : right).post(bob, 'join', invalid, 403);
    const next = await left.login(1);
    await right.post(next.session, 'join', { ...invalid, code: joinCode }, 429);
  });
