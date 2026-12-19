// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { binary, connect, request, startService } from './support.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;
const key = () => randomBytes(32).toString('hex');
const options = ['--players', '16'];
const game = 'buzzer';
const layout = { playerCount: 12, minPlayers: 2, teamCount: 2 };

async function post(host, action, data, expected = 200) {
  const res = await fetch(host.url + '/v1/' + action, {
    method: 'POST', headers: { authorization: 'Bearer ' + host.admin, 'content-type': 'application/json' },
    body: JSON.stringify(data)
  });
  const text = await res.text();
  assert.ok([expected].flat().includes(res.status), action + ' returned ' + res.status);
  if (res.status !== 200) {
    assert.equal(text, '');
    return res.status;
  }
  return JSON.parse(text);
}

function temporary(t) {
  const folder = mkdtempSync(join(tmpdir(), 'egs-seats-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

function cli(args, env = {}) {
  return JSON.parse(execFileSync(binary, args, {
    timeout: 20000, stdio: 'pipe', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env }
  }));
}

test('template settings, simulations, recordings and seat hashes agree', { timeout: 40000 }, t => {
  const root = temporary(t), project = join(root, 'project'), record = join(root, 'game.egs');
  const args = ['--project', project];
  const created = cli(['new', project, '--template', game, ...options, '--min-players', '8', '--teams', '2']);
  assert.deepEqual(created.room, { playerCount: 16, minPlayers: 8, teamCount: 2 });
  assert.deepEqual(cli([...args, 'test', '--games', '2']).wins, { teamA: 1, teamB: 1 });
  cli([...args, 'test', '--record', record]);
  assert.equal(cli([...args, 'replay', record]).winner, 'teamA');
  const rows = readFileSync(record, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(Object.keys(rows[1].views).length, 17);
  rows[1].views.p16 = '0'.repeat(64);
  const changed = join(root, 'changed.egs');
  writeFileSync(changed, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  assert.throws(() => cli([...args, 'replay', changed]), /View differs at sequence 1 for p16/);
  for (const flags of [['--players', '17'], ['--players', '1'], ['--players', '5', '--teams', '2'],
    ['--game', 'dribble', '--players', '10'], ['--min-players', '3']]) {
    assert.throws(() => cli(['test', ...flags]));
  }
});

test('quest refuses teams before reserving an ID and fills empty seats with deterministic bots',async t=>{
  const host = await startService(t,'quest',key(),{},options);
  const roomId = randomUUID();
  await post(host,'grants',{roomId,room:layout,seat:'p1'},400);
  await post(host,'rooms',{roomId,room:layout},400);
  const created = await post(host,'rooms',{roomId,room:{playerCount:12,minPlayers:2}});
  const run = {...created,url:host.url};
  const first = await connect(t,run,'p1');
  const last = await connect(t,run,'p12');
  const spectator = await connect(t,run,'spectator');
  assert.ok((await first.send(request(first,'start'))).accepted);
  await last.until(f=>f.view.phase==='playing');
  assert.equal(last.current.view.bots.length,10);
  assert.deepEqual(last.current.view.choices,[]);
  assert.ok((await first.send(request(first,'choose',{choice:0}))).accepted);
  await last.until(f=>f.view.round>=3);
  assert.equal(last.current.view.scores.p2,4);
  assert.deepEqual(spectator.current.view.choices,[]);
});

test('one deployment isolates room sizes and pins the first valid allocation', { timeout: 25000 }, async t => {
  const secret = key();
  const host = await startService(t, game, secret, {}, options);
  const roomId = randomUUID();
  for (const room of [null, {}, { playerCount: 17 }, { playerCount: 10, minPlayers: null },
    { playerCount: 5, teamCount: 2 }, { playerCount: 5, minPlayers: 6 }, { playerCount: 3, extra: true }]) {
    await post(host, 'rooms', { roomId, room }, 400);
  }
  await post(host, 'grants', { roomId, seat: 'p12', room: { playerCount: 4 } }, 400);
  const created = await post(host, 'rooms', { roomId, room: layout });
  assert.deepEqual(created.room, layout);
  assert.equal(Object.keys(created.tickets).length, 13);
  assert.ok(!('p13' in created.tickets));
  await post(host, 'rooms', { roomId, room: { playerCount: 4 } }, 409);
  assert.deepEqual((await post(host, 'rooms', { roomId })).room, layout);
  await post(host, 'grants', { roomId, seat: 'p13' }, 400);
  const other = await post(host, 'rooms', { roomId: randomUUID(), room: { playerCount: 4 } });
  assert.equal(Object.keys(other.tickets).length, 5);
  const run = { ...created, url: host.url };
  const first = await connect(t, run, 'p1');
  const denied = await first.send(request(first, 'start'));
  assert.equal(denied.error, 'NEED_PLAYERS');
  const last = await connect(t, run, 'p12');
  const seq = first.current.seq;
  assert.equal((await first.send(request(first, 'start', { wrong: 1 }))).accepted, false);
  assert.equal(first.current.seq, seq);
  assert.deepEqual(first.current.view.bots, []);
  assert.ok((await first.send(request(first, 'start'))).accepted);
  await last.until(frame => frame.view.phase === 'playing');
  assert.equal(last.current.view.bots.length, 10);
  const member = await connect(t, run, 'p10');
  assert.ok(!member.current.view.bots.includes('p10'));
  assert.equal(member.current.view.teams.p10, 'teamB');
  assert.equal(member.current.view.teams.p1, 'teamA');
  const old = await startService(t, game, secret);
  await post(old, 'rooms', { roomId, room: layout }, 400);
  const cross = await connect(t, { ...run, url: old.url }, 'p1');
  assert.equal(cross.current.error, 'INVALID_TICKET');
});

test('a replacement node restores seat twelve, its original receipt and the committed team layout',
  { timeout: 40000, skip: !database && 'requires EGS_TEST_DATABASE_URL' }, async t => {
    const address = new URL(database);
    assert.ok(address.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => address.searchParams.has(k)));
    const secret = key(), roomId = randomUUID(), root = temporary(t);
    const boot = id => startService(t, game, secret, { EGS_DATABASE_URL: database },
      ['--players', id === 'first' ? '16' : '12', '--node-id', id]);
    const a = await boot('first'), b = await boot('second');
    const race = randomUUID();
    const contenders = await Promise.all([a, b].map((host, i) => post(host, 'rooms',
      { roomId: race, room: { playerCount: 6 + i } }, [200, 409])));
    assert.equal(contenders.filter(r => r === 409).length, 1);
    const defaults = await post(b, 'rooms', { roomId: randomUUID() });
    const shared = await post(a, 'rooms', { roomId: defaults.roomId });
    const delegated = await connect(t, { ...defaults, url: a.url }, 'p12');
    assert.equal(delegated.current.seat, 'p12');
    assert.deepEqual(defaults.room, shared.room);
    cli(['export-replay', '--room-id', defaults.roomId, '--output', join(root, 'default.egs')],
      { EGS_DATABASE_URL: database });
    const created = await post(a, 'rooms', { roomId, room: layout });
    const before = { ...created, url: a.url };
    const first = await connect(t, before, 'p1');
    const last = await connect(t, before, 'p12');
    assert.ok((await first.send(request(first, 'start'))).accepted);
    await last.until(frame => frame.view.phase === 'playing');
    const buzz = request(last, 'buzz');
    const receipt = await last.send(buzz);
    assert.ok(receipt.accepted);
    a.child.kill('SIGKILL');
    await a.exit;
    await wait(4350);
    const reopened = await post(b, 'rooms', { roomId });
    assert.deepEqual(reopened.room, layout);
    await post(b, 'grants', { roomId, seat: 'p16' }, 400);
    const restored = await connect(t, { ...created, url: b.url }, 'p12');
    assert.equal(restored.current.matchId, buzz.matchId);
    assert.notEqual(restored.current.epoch, buzz.epoch);
    assert.equal(restored.current.view.holder, 'p12');
    assert.deepEqual(await restored.send(buzz), receipt);
    const { question, choices } = restored.current.view;
    const choice = choices.indexOf(question.match(/\d+/g).map(Number).reduce((a, b) => a + b));
    assert.ok((await restored.send(request(restored, 'answer', { choice }))).accepted);
    assert.deepEqual(restored.current.view.teamScores, { teamA: 0, teamB: 1 });
    const file = join(root, 'after.egs');
    cli(['export-replay', '--room-id', roomId, '--output', file], { EGS_DATABASE_URL: database });
    const lines = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(lines[0].settings.config.playerCount, 12);
    assert.equal(lines.filter(r => r.input?.type === 'buzz' && r.input.seat === 'p12').length, 1);
    assert.ok(lines.at(-1).views.p12);
  });

test('only a compatible build or a gateway with a live owner route issues multiplayer credentials',
  { timeout: 30000, skip: !database && 'requires EGS_TEST_DATABASE_URL' }, async t => {
    const address = new URL(database);
    assert.ok(address.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => address.searchParams.has(k)));
    const secret = key(), roomId = randomUUID(), env = { EGS_DATABASE_URL: database };
    const stable = await startService(t, game, secret, env, [...options, '--node-id', 'stable']);
    const route = 'stable=' + new URL(stable.url).host;
    const replacement = ['--players', '12', '--seed', '43'];
    const canary = await startService(t, game, secret, env, [...replacement, '--node-id', 'canary', '--peer', route]);
    const small = await startService(t, game, secret, env, ['--players','8','--node-id','small','--peer',route]);
    const isolated = await startService(t, game, secret, env, [...replacement, '--node-id', 'isolated']);
    const same = await startService(t, game, secret, env, [...options, '--node-id', 'same']);
    const reboot = await startService(t, game, secret, env, [...options, '--node-id', 'stable']);
    const grantBody = { roomId, seat: 'p12' };
    const grant = await post(stable, 'grants', { ...grantBody, room: layout });
    const exchange = (token, host = canary) => fetch(host.url + '/v1/session', {
      method: 'POST', headers: { authorization: 'Bearer ' + token }
    });

    // Reservation alone does not establish a lease. Changing just the seed
    // must prevent both implicit and explicit allocation on an incompatible node.
    await post(canary, 'rooms', { roomId }, 409);
    await post(canary, 'grants', { ...grantBody, room: layout }, 409);
    assert.equal((await exchange(grant.grant)).status, 503);
    assert.equal((await exchange(grant.grant + 'x')).status, 401);

    const original = await post(stable, 'rooms', { roomId });
    const owner = await connect(t, { ...original, url: stable.url }, 'p1');
    assert.equal(owner.current.seat, 'p1');
    await post(isolated, 'grants', grantBody, 409);
    // The correct build is insufficient while another node holds the lease.
    await post(reboot, 'grants', grantBody, 409);
    await post(same, 'grants', grantBody, 409);
    await post(same, 'rooms', { roomId }, 409);
    assert.equal((await exchange(grant.grant, same)).status, 503);
    assert.equal((await exchange(grant.grant + 'x', same)).status, 401);
    const routed = await post(canary, 'rooms', { roomId });
    assert.deepEqual(routed.room, layout);
    const forwarded = await post(canary, 'grants', grantBody);
    const response = await exchange(forwarded.grant);
    assert.equal(response.status, 200);
    const { ticket } = await response.json();
    // A small gateway can authenticate and relay an existing allocation, never take it over.
    assert.equal((await exchange(grant.grant,small)).status,200);
    assert.equal((await exchange(grant.grant+'x',small)).status,401);
    const relayed = await connect(t,{...original,url:small.url},'p12');
    assert.equal(relayed.current.matchId,owner.current.matchId);
    const read = await connect(t, { ...original, url: small.url }, 'spectator', { type: 'observe' });
    assert.equal(read.current.seat, 'spectator');
    assert.equal(read.current.matchId, owner.current.matchId);
    await post(small,'rooms',{roomId},409);
    const guest = await connect(t, { ...routed, tickets: { p12: ticket }, url: canary.url }, 'p12');
    assert.equal(guest.current.seat, 'p12');
    assert.equal(guest.current.matchId, owner.current.matchId);

    stable.child.kill('SIGKILL');
    await stable.exit;
    await wait(4350);
    await post(canary, 'grants', grantBody, 409);
    assert.equal((await exchange(forwarded.grant)).status, 503);
    assert.equal((await exchange(grant.grant,small)).status,503);
    assert.equal((await connect(t,{...original,url:small.url},'p12')).current.error,'ROOM_UNAVAILABLE');
    const unavailable = await connect(t, { ...routed, url: canary.url }, 'p12');
    assert.equal(unavailable.current.error, 'ROOM_UNAVAILABLE');
    const recovered = await post(same, 'grants', grantBody);
    assert.equal((await exchange(recovered.grant, same)).status, 200);
    const local = await connect(t, { ...original, url: same.url }, 'p12');
    assert.equal(local.current.matchId, owner.current.matchId);
  });

test('automatic Quest rooms derive their own budget while legacy and fixed totals stay unchanged',
  { timeout: 30000 }, async t => {
    const root = temporary(t), automatic = join(root, 'automatic'), fixed = join(root, 'fixed');
    cli(['new', automatic, '--template', 'quest', ...options]);
    const { sourceId } = cli(['--project', automatic, 'inspect']);
    cli(['--project', automatic, 'fork', '--patch', '{"fullRounds":false,"turnLimit":12}',
      '--source-id', sourceId, '--output', fixed]);
    for (const [args, total] of [[options, 12], [['--project', fixed], 12], [['--project', automatic], 15]]) {
      const host = await startService(t, 'quest', key(), {}, args);
      const health = await (await fetch(host.url + '/healthz')).json();
      assert.ok(!Object.hasOwn(health, 'fullRoundLimit'));
      const roomId = randomUUID();
      const issued = await post(host, 'rooms', { roomId, room: { playerCount: 5, minPlayers: 2 } });
      const run = { ...issued, url: host.url };
      const seat = await connect(t, run, 'p5');
      assert.equal(seat.current.view.turnLimit, total);
      const restored = await post(host, 'rooms', { roomId });
      assert.deepEqual(restored.room, issued.room);
      const observer = await connect(t, { ...restored, url: host.url }, 'spectator');
      assert.equal(observer.current.view.turnLimit, total);
    }
  });

for (const persistent of [false, true]) {
  test('explicit Quest budgets reject invalid layouts before reserving a ' + (persistent ? 'PostgreSQL' : 'local') + ' ID',
    { timeout: 30000, skip: persistent && !database && 'requires EGS_TEST_DATABASE_URL' }, async t => {
      if (persistent) {
        const address = new URL(database);
        assert.ok(address.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => address.searchParams.has(k)));
      }
      const project = join(temporary(t), 'quest');
      const design = { title: 'Island', energy: 1, targetScore: 7, turnLimit: 128, palette: 'ocean', strategy: 'greedy',
        scenes: [{ name: 'Port', moves: [
          { label: 'Rest', points: 0, energy: 1, next: 0 }, { label: 'Sail', points: 1, energy: 0, next: 0 }
        ] }] };
      cli(['new', project, '--design', JSON.stringify(design), ...options]);
      const env = persistent ? { EGS_DATABASE_URL: database } : {};
      const host = await startService(t, 'quest', key(), env, ['--project', project]);
      assert.equal((await (await fetch(host.url + '/healthz')).json()).fullRoundLimit, 128);
      const roomId = randomUUID();
      for (const playerCount of [3, 5, 6, 12, 15]) {
        const room = { playerCount, minPlayers: 2 };
        await post(host, 'rooms', { roomId, room }, 400);
        await post(host, 'grants', { roomId, room, seat: 'spectator' }, 400);
      }
      const room = { playerCount: 8, minPlayers: 3, teamCount: 0 };
      const issued = await post(host, 'rooms', { roomId, room });
      assert.deepEqual(issued.room, room);
      await post(host, 'rooms', { roomId, room: { playerCount: 4 } }, 409);
      assert.deepEqual((await post(host, 'rooms', { roomId })).room, room);
      const seat = await connect(t, { ...issued, url: host.url }, 'p8');
      assert.equal(seat.current.view.turnLimit, 128);
    });
}

test('a 16-turn Quest gateway renews five-seat grants only through the live original owner',
  { timeout: 40000, skip: !database && 'requires EGS_TEST_DATABASE_URL' }, async t => {
    const address = new URL(database);
    assert.ok(address.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => address.searchParams.has(k)));
    const root = temporary(t), base = join(root, 'base'), project = join(root, 'explicit');
    cli(['new', base, '--template', 'quest', ...options]);
    const { sourceId } = cli(['--project', base, 'inspect']);
    cli(['--project', base, 'fork', '--patch', '{"turnLimit":16}', '--source-id', sourceId, '--output', project]);

    const secret = key(), env = { EGS_DATABASE_URL: database };
    const stable = await startService(t, 'quest', secret, env, [...options, '--node-id', 'old-quest']);
    const args = ['--project', project];
    const canary = await startService(t, 'quest', secret, env,
      [...args, '--node-id', 'new-quest', '--peer', 'old-quest=' + new URL(stable.url).host]);
    const isolated = await startService(t, 'quest', secret, env, [...args, '--node-id', 'isolated']);
    assert.equal((await (await fetch(canary.url + '/healthz')).json()).fullRoundLimit, 16);
    const roomId = randomUUID(), room = { playerCount: 5, minPlayers: 2, teamCount: 0 };
    const grant = { roomId, room, seat: 'p5' };
    const exchange = token => fetch(canary.url + '/v1/session', {
      method: 'POST', headers: { authorization: 'Bearer ' + token }
    });

    // A failed first request must leave the ID free for the original build.
    await post(canary, 'grants', grant, 400);
    await post(canary, 'rooms', { roomId, room }, 400);
    const original = await post(stable, 'rooms', { roomId, room });
    const previous = await post(stable, 'grants', grant);
    await post(canary, 'grants', grant, 409);
    assert.equal((await exchange(previous.grant)).status, 503);

    const owner = await connect(t, { ...original, url: stable.url }, 'p1');
    assert.equal(owner.current.view.turnLimit, 12);
    await post(isolated, 'grants', grant, 409);
    await post({ ...canary, admin: key() }, 'grants', grant, 401);
    await post(canary, 'grants', { ...grant, seat: 'p6' }, 400);
    await post(canary, 'grants', { ...grant, room: { ...room, minPlayers: 3 } }, 409);
    assert.equal((await exchange(previous.grant + 'x')).status, 401);
    assert.equal((await exchange(previous.grant)).status, 200);

    for (const fields of [{ room }, {}]) {
      const issued = await post(canary, 'rooms', { roomId, ...fields });
      assert.deepEqual(issued.room, room);
      const renewed = await post(canary, 'grants', { roomId, seat: 'p5', ...fields });
      const response = await exchange(renewed.grant);
      assert.equal(response.status, 200);
      const { ticket } = await response.json();
      const guest = await connect(t, { ...issued, url: canary.url, tickets: { p5: ticket } }, 'p5');
      assert.equal(guest.current.seat, 'p5');
      assert.equal(guest.current.matchId, owner.current.matchId);
      assert.equal(guest.current.view.turnLimit, 12);
      guest.ws.close();
    }
  });
