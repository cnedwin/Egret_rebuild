// SPDX-License-Identifier: Apache-2.0
// Use a disposable private PostgreSQL database, just like the cluster suite.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { randomBytes } from 'node:crypto';
import { createServer, connect } from 'node:net';
import { once } from 'node:events';
import { forwardWorldResult } from '../extensions/worldRelay.mjs';
import { realmServer } from './world-fixture.mjs';

const postgres = { skip: !process.env.EGS_TEST_DATABASE_URL, timeout: 60000 };
const unique = () => randomBytes(8).toString('hex');

async function until(check) {
  for (let i = 0; i < 350; i++) {
    if (await check()) return;
    await wait(25);
  }
  assert.fail('Waiting for authoritative world state');
}

async function send(server, op, fields = {}, expected = 200) {
  const response = await server.post('durable', { op, ...fields });
  assert.equal(response.status, expected, op + ' returned ' + response.status);
  if (expected === 200) return response.json();
}

test('disconnected rules respect vision, combat timing and the new session', { timeout: 18000 }, async t => {
  const rules = [
    { hp_at_most: 20, action: { kind: 'returnHome' } },
    { hostile_within_meters: 5, action: { kind: 'engage', side: 'right' } },
    { action: { kind: 'guard', side: 'thrust' } },
  ];
  const world = await realmServer(t, 'patrol', false, ['--view-meters', '2', '--pilot', JSON.stringify({ every_ticks: 2, rules })]);
  const a = await world.connect(await world.invite(1, { entry: [100, 100] }));
  const b = await world.connect(await world.invite(2, { entry: [400, 100] }));
  a.close();
  await until(async () => (await world.status()).reserved === 1);
  await wait(500);
  assert.equal(b.actors.has(1), false);
  assert.equal(b.actors.get(2).hp, 100);
  b.send({ op: 'move', x: -1, y: 0 });
  await until(() => b.actors.has(1));
  b.send({ op: 'move', x: 0, y: 0 });
  await until(() => b.actors.get(2).hp < 100);
  const back = await world.connect(await world.invite(1));
  assert.equal(back.resumed, true);
  await wait(400);
  const hp = b.actors.get(2).hp;
  await wait(1100);
  assert.equal(b.actors.get(2).hp, hp);
});

test('one fenced map hands off to a different process, resumes and settles once after crashes', postgres, async t => {
  const realm = unique(), target = unique(), id = unique();
  const start = () => realmServer(t, realm, false, ['--durable']);
  const battle = () => realmServer(t, target, false, ['--durable', '--arena']);
  let world = await start(), arena = await battle();
  await assert.rejects(start, /process exited/);
  const a = await world.connect(await world.invite(1, { entry: [600, 600] }));
  await world.connect(await world.invite(2, { entry: [860, 600] }));
  assert.equal((await world.post('durable', { op: 'save' }, 'wrong')).status, 401);
  const stale = await world.invite(1);
  const offer = { id, target, players: [1, 2] };
  await send(world, 'offer', { ...offer, players: [1, 1] }, 400);
  assert.equal((await send(world, 'offer', offer)).phase, 'offered');
  await until(() => a.signal.aborted);
  await assert.rejects(world.connect(stale), /INVALID_TICKET/);
  await send(world, 'offer', { ...offer, target: 'wrong' }, 409);
  await world.shutdown();
  world = await start();
  assert.equal((await world.status()).away, 2);
  assert.equal((await send(world, 'offer', offer)).phase, 'offered');
  assert.equal((await world.post('tickets', { realm, player: 1 })).status, 400);
  await send(world, 'claim', { id }, 409);
  assert.equal((await send(arena, 'claim', { id })).phase, 'running');
  await send(world, 'cancel', { id }, 409);
  await send(arena, 'finish', { id }, 409);
  assert.equal((await arena.post('tickets', { realm: target, encounter: id, player: 3 })).status, 400);
  assert.equal((await arena.post('tickets', { realm: target, player: 2 })).status, 400);
  const connect = async player => arena.connect(await arena.invite(player, { encounter: id }));
  let hero = await connect(1);
  await connect(2);
  const strike = () => hero.send({ op: 'attack', target: 2, side: 'right' });
  strike();
  await until(() => hero.actors.get(1).swing);
  await send(arena, 'save');
  await arena.shutdown();
  arena = await battle();
  hero = await connect(1);
  await connect(2);
  await until(() => hero.actors.get(2).hp === 75);
  for (let hp = 50; hp >= 0; hp -= 25) {
    await until(() => hero.tick >= hero.actors.get(1).readyAt);
    strike();
    await until(() => hero.actors.get(2).hp === hp);
  }
  await send(arena, 'abort', { id }, 409);
  assert.equal((await send(arena, 'finish', { id })).phase, 'finished');
  await arena.shutdown();
  const returns = await Promise.all([send(world, 'return', { id }), send(world, 'return', { id })]);
  assert.deepEqual(returns.map(v => v.phase), ['returned', 'returned']);
  const restored = await world.connect(await world.invite(1));
  assert.deepEqual(restored.actors.get(1).pos, { x: 600, y: 600 });
  assert.equal(restored.actors.get(2).hp, 0);
  assert.equal((await send(world, 'rewards', { player: 1 })).wins, 1);
  assert.equal((await send(world, 'rewards', { player: 2 })).wins, 0);
  const first = await send(world, 'pull');
  assert.deepEqual(first.payload.winnerIds, [1]);
  assert.equal(await send(world, 'pull'), null);
  await world.shutdown();
  world = await start();
  await wait(5100);
  const retry = await send(world, 'pull');
  assert.equal(retry.id, id);
  assert.equal(retry.attempt, 2);
  await send(world, 'ack', { id, lease: first.lease }, 409);
  for (let n = 0; n < 2; n++) await send(world, 'ack', { id, lease: retry.lease });
  assert.equal(await send(world, 'pull'), null);
  assert.equal((await send(world, 'rewards', { player: 1 })).wins, 1);
});

test('the durable map stops after database loss, then recovers the saved location', postgres, async t => {
  const realm = unique();
  const url = new URL(process.env.EGS_TEST_DATABASE_URL);
  const databasePort = Number(url.port || 5432);
  let link, sever;
  const proxy = createServer(socket => {
    link = socket;
    const upstream = connect(databasePort, '127.0.0.1');
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
    socket.pipe(upstream).pipe(socket);
    sever = async () => {
      socket.unpipe(upstream);
      upstream.unpipe(socket);
      const closed = once(upstream, 'close');
      upstream.destroy();
      await closed;
      // Leave the client side open but blackhole subsequent queries.
      socket.resume();
    };
  });
  proxy.listen(0, '127.0.0.1');
  t.after(() => { link?.destroy(); proxy.close(); });
  await once(proxy, 'listening');
  url.port = String(proxy.address().port);
  const old = await realmServer(t, realm, false, ['--durable'], 'world', undefined, url.href);
  const hero = await old.connect(await old.invite(7, { entry: [75, 75] }));
  hero.send({ op: 'move', x: 1, y: 0 });
  await until(() => hero.actors.get(7).pos.x > 120);
  const { epoch } = await send(old, 'save');
  await sever();
  await wait(200);
  let stopped = false;
  old.exit.then(() => { stopped = true; });
  const next = await realmServer(t, realm, false, ['--durable']);
  assert.ok(stopped, 'the half-open writer must stop before its successor accepts traffic');
  const [code] = await old.exit;
  assert.notEqual(code, 0);
  assert.equal((await send(next, 'save')).epoch, epoch + 1);
  const back = await next.connect(await next.invite(7));
  const x = back.actors.get(7).pos.x;
  assert.ok(x > 120);
  await wait(250);
  assert.equal(back.actors.get(7).pos.x, x);
});

test('repeated slow saves cannot starve a queued result query', postgres, async t => {
  const url = new URL(process.env.EGS_TEST_DATABASE_URL);
  const databasePort = Number(url.port || 5432);
  let saves = 0;
  let socket;
  const proxy = createServer(peer => {
    socket = peer;
    const upstream = connect(databasePort, '127.0.0.1');
    upstream.on('error', () => peer.destroy());
    peer.on('error', () => upstream.destroy());
    peer.on('close', () => upstream.destroy());
    upstream.pipe(peer);
    peer.on('data', data => {
      if (!data.includes('UPDATE egs_world_owner SET snapshot')) {
        upstream.write(data);
        return;
      }
      saves++;
      peer.pause();
      setTimeout(() => {
        if (peer.destroyed) return;
        upstream.write(data);
        peer.resume();
      }, 1100);
    });
  });
  proxy.listen(0, '127.0.0.1');
  t.after(() => { socket?.destroy(); proxy.close(); });
  await once(proxy, 'listening');
  url.port = String(proxy.address().port);
  const world = await realmServer(t, unique(), false, ['--durable'], 'world', undefined, url.href);
  await until(() => saves >= 3);
  const result = await send(world, 'rewards', { player: 1 });
  assert.equal(result.wins, 0);
  assert.ok((await world.status()).tick > 30);
});

test('arena waits for the roster, limits guard time and settles a 100-seat match', postgres, async t => {
  const realm = unique(), target = unique(), id = unique();
  const world = await realmServer(t, realm, false, ['--durable']);
  const arena = await realmServer(t, target, false,
    ['--durable', '--arena', '--grace-seconds', '1', '--auto-guard']);
  const players = Array.from({ length: 100 }, (_, i) => i + 1);
  const team = player => ({ party: player === 100 ? 2 : 1 });
  for (const player of players) await world.connect(await world.invite(player, team(player)));
  await send(world, 'offer', { id, target, players });
  await send(arena, 'claim', { id });
  const join = async player => arena.connect(await arena.invite(player, { ...team(player), encounter: id }));
  const hero = await join(1);
  const waitingTick = (await arena.status()).tick;
  const attack = () => hero.send({ op: 'attack', target: 100, side: 'right' });
  attack();
  await wait(500);
  assert.equal((await arena.status()).started, false);
  assert.equal((await arena.status()).tick, waitingTick);
  assert.equal(hero.actors.get(100).guard, null);
  assert.equal(hero.actors.get(100).hp, 100);
  for (const player of players.slice(1, 99)) await join(player);
  const last = await join(100);
  assert.equal((await arena.status()).started, true);
  last.close();
  await until(() => hero.actors.get(100).guard === 'thrust');
  await until(() => hero.actors.get(100).guard === null);
  for (let hp = 75; hp >= 0; hp -= 25) {
    await until(() => hero.tick >= hero.actors.get(1).readyAt);
    attack();
    await until(() => hero.actors.get(100).hp === hp);
  }
  await send(arena, 'finish', { id });
  const start = performance.now();
  await send(world, 'return', { id });
  const elapsed = performance.now() - start;
  const outcome = await send(world, 'pull');
  assert.deepEqual(outcome.payload.winnerIds, players.slice(0, 99));
  assert.equal((await send(world, 'rewards', { player: 99 })).wins, 1);
  console.log(JSON.stringify({ players: players.length, winners: 99, returnMs: elapsed, ownerStepUs: (await arena.status()).ownerStepUs }));
});

test('unconfirmed broker publish retries with the same key and never awards twice', postgres, async t => {
  const realm = unique(), target = unique(), id = unique();
  const world = await realmServer(t, realm, false, ['--durable']);
  const arena = await realmServer(t, target, false, ['--durable', '--arena']);
  for (const player of [1, 2]) await world.connect(await world.invite(player));
  await send(world, 'offer', { id, target, players: [1, 2] });
  await send(arena, 'claim', { id });
  await send(arena, 'abort', { id });
  await send(world, 'return', { id });
  const attempts = [];
  const publish = async ({ key, value, attempt }) => {
    assert.equal(value.aborted, true);
    assert.deepEqual(value.winnerIds, []);
    attempts.push(key);
    return attempt === 2;
  };
  const relay = () => forwardWorldResult({ ...world.backend, publish });
  await assert.rejects(relay, /PUBLISH_UNCONFIRMED/);
  await wait(5100);
  assert.equal(await relay(), true);
  assert.equal(await relay(), false);
  assert.deepEqual(attempts, [realm + '/' + id, realm + '/' + id]);
});

test('cancel races against claim and only the winning side may admit the roster', postgres, async t => {
  const realm = unique(), target = unique(), id = unique();
  const world = await realmServer(t, realm, false, ['--durable']);
  const arena = await realmServer(t, target, false, ['--durable', '--arena']);
  for (const player of [1, 2]) await world.connect(await world.invite(player));
  await send(world, 'offer', { id, target, players: [1, 2] });
  const [cancel, claim] = await Promise.all([
    world.post('durable', { op: 'cancel', id }),
    arena.post('durable', { op: 'claim', id }),
  ]);
  assert.deepEqual([cancel.status, claim.status].sort(), [200, 409]);
  if (claim.ok) {
    await send(arena, 'abort', { id });
    await send(world, 'return', { id });
  }
  assert.equal((await world.status()).away, 0);
  assert.equal((await arena.status()).reserved, 0);
  assert.equal((await world.connect(await world.invite(1))).resumed, true);
  assert.equal((await send(world, 'rewards', { player: 1 })).wins, 0);
});
