// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { binary, connect, request, server, startService } from './support.mjs';

const installTiles = join(import.meta.dirname, '../examples/tiles/install.mjs');

const design = {
  "title": "海岛邮差",
  "targetScore": 7,
  "turnLimit": 12,
  "energy": 2,
  "palette": "ocean",
  "strategy": "greedy",
  "scenes": [
    {
      "name": "灯塔",
      "moves": [
        {
          "label": "扬帆",
          "energy": -2,
          "points": 3,
          "next": 1
        },
        {
          "label": "补给",
          "energy": 2,
          "points": 1,
          "next": 0
        }
      ]
    },
    {
      "name": "礁湾",
      "moves": [
        {
          "label": "送信",
          "energy": 0,
          "points": 2,
          "next": 0
        },
        {
          "label": "抄近道",
          "energy": -1,
          "points": 4,
          "next": 1
        }
      ]
    }
  ]
};
const run = (...args) => JSON.parse(execFileSync(binary, args, {stdio:'pipe',
  env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}));
async function fresh(t) {
  const dir = await mkdtemp(join(tmpdir(),'egs-quest-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  return dir;
}
test('a private graph produces playable rules, a test and a forkable multiplayer project', async t => {
  const dir = await fresh(t);
  const root = join(dir,'project');
  const result = run('new',root,'--design',JSON.stringify(design),'--players','12','--min-players','2');
  assert.equal(result.game,'quest');
  assert.equal(result.room.playerCount,12);
  assert.equal(result.design.scenes,2);
  assert.doesNotMatch(JSON.stringify(result),/邮差/);
  const cli = (...args) => run('--project',root,...args);
  const before = cli('inspect');
  assert.throws(() => cli('plan', '--patch', '{"turnLimit":4}'), /Nearest legal total: 12/);
  const patch = '{"turnLimit":4,"fullRounds":false}';
  const plan = cli('plan','--patch',patch);
  assert.equal(plan.check.steps,12);
  cli('fork','--patch',patch,'--source-id',before.sourceId,'--output',join(dir,'edited'));
  assert.equal(run('--project',join(dir,'edited'),'test','--games','2').steps,12);
  const evidence = execFileSync(process.execPath,['--test','--test-reporter=tap','rules/tests/generated.test.mjs'],
    {cwd:root,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}});
  assert.match(String(evidence),/# pass 1/);
  const out = join(dir,'deploy');
  cli('build','--output',out);
  const deployment = run('--project',out,'inspect');
  assert.equal(deployment.capabilities.fork,false);
  assert.throws(()=>run('--project',out,'new',join(dir,'from-package')),/source kit/);
  assert.match(await readFile(join(root,'rules/questDesign.ts'),'utf8'),/海岛邮差/);
  for (const path of (await readdir(join(out,'public'),{recursive:true})).filter(s=>s.includes('.'))) {
    assert.doesNotMatch(await readFile(join(out,'public',path),'utf8'),/邮差|抄近道/);
  }
});
test('invalid graphs never create a partial tree',async t=>{
  const dir = await fresh(t);
  const [a,b] = design.scenes;
  for (const change of [{script:'x'},{energy:30},{palette:'blue'},{scenes:[]},
    {scenes:[a]},{scenes:[a,b,{...b,name:'isolated'}]},
    {scenes:[{...a,moves:[a.moves[0],{...a.moves[1],energy:-1}]},b]}]) {
    assert.throws(()=>run('new',join(dir,'bad'),'--design',JSON.stringify({...design,...change})),/Invalid quest/);
  }
  for (const bad of [
    '["t",2,7,12,"ocean","greedy",[["scene",[["a",1,0,0],["b",1,0,0]]]]]',
    JSON.stringify({...design,scenes:[['x',a.moves],b]}),
    JSON.stringify({...design,scenes:[{...a,moves:[['x',1,0,0],a.moves[0]]},b]}),
    JSON.stringify(design).replace('"energy":2','"energy":2,"energy":0'),
  ]) assert.throws(()=>run('new',join(dir,'bad'),'--design',bad),/Invalid quest/);
  assert.deepEqual(await readdir(dir),[]);
});

test('Quest previews the final layout, honours explicit totals and leaves unmarked games alone', async t => {
  const root = await fresh(t);
  const game = join(root, 'rounds');
  const cli = (...args) => run('--project', game, ...args);
  const report = run('new', game, '--template', 'quest', '--players', '16', '--min-players', '2');
  assert.deepEqual(report.turnBudget, { mode: 'automatic', turnLimit: 16, perSeat: Array(16).fill(1) });
  const baseline = cli('inspect');
  assert.deepEqual(baseline.turnBudget, report.turnBudget);
  assert.equal(baseline.config.turnLimit, undefined);
  assert.equal(baseline.effectiveConfig.turnLimit, 16);
  // The same config was legal on older binaries that ignored the marker.
  const prior = JSON.stringify({ game: 'quest', seed: 42, config: baseline.config, buildHash: baseline.rulesHash });
  assert.notEqual(baseline.sourceId, createHash('sha256').update(prior).digest('hex'));
  const plan = patch => cli('plan', '--patch', JSON.stringify(patch));
  assert.throws(() => plan({ turnLimit: 12 }), /Nearest legal total: 16/);
  assert.deepEqual(plan({ playerCount: 5 }).turnBudget.perSeat, [3, 3, 3, 3, 3]);
  assert.deepEqual(plan({ fullRounds: false, turnLimit: 12 }).turnBudget.perSeat,
    [...Array(12).fill(1), 0, 0, 0, 0]);
  assert.equal(plan({ turnLimit: 128 }).turnBudget.mode, 'explicit');
  assert.throws(() => plan({ playerCount: 12, turnLimit: 129 }), /Nearest legal total: 120/);
  assert.throws(() => plan({ teamCount: 2 }));
  assert.equal(cli('inspect').sourceId, baseline.sourceId);
  const short = join(root, 'sudden-death');
  const opening = run('new', short, '--players', '16', '--design', JSON.stringify({
    ...design, turnLimit: 16, targetScore: 1
  }));
  assert.equal(opening.check.steps, 3);
  assert.equal(opening.check.wins.p1, 1);
  const manifest = join(game, 'game.json');
  const old = { version: 1, game: 'quest', config: { playerCount: 3, minPlayers: 2, turnLimit: 4 } };
  const bytes = JSON.stringify(old);
  await writeFile(manifest, bytes);
  assert.deepEqual(cli('inspect').turnBudget, { mode: 'legacy', turnLimit: 4, perSeat: [2, 1, 1] });
  const trace = join(root, 'legacy.jsonl');
  cli('test', '--games', '1', '--record', trace);
  cli('replay', trace);
  const [header] = (await readFile(trace, 'utf8')).split('\n');
  assert.equal('questTurnsV1' in JSON.parse(header).settings, false);
  assert.equal(await readFile(manifest, 'utf8'), bytes);
});

test('auto budgets reach every seat when there is no early winner and replay at the recorded layout', async t => {
  const root = await fresh(t);
  const game = join(root, 'zero-score');
  const { turnLimit, ...noLimit } = design;
  const input = { ...noLimit, targetScore: 100, scenes: [{ name: 'Port', moves: [
    { label: 'Wait', energy: 0, points: 0, next: 0 }, { label: 'Wave', energy: 0, points: 0, next: 0 }
  ] }] };
  const create = (path, data) => run('new', path, '--design', JSON.stringify(data),
    '--players', '5', '--min-players', '2');
  for (const value of [null, 12, 128]) {
    const rejected = join(root, 'rejected');
    assert.throws(() => create(rejected, { ...input, turnLimit: value }));
    assert.equal((await readdir(root)).includes('rejected'), false);
  }
  assert.equal(create(game, input).turnBudget.turnLimit, 15);
  const cli = (...args) => run('--project', game, ...args);
  for (let players = 2; players <= 16; players++) {
    const path = join(root, players + '.jsonl');
    const expected = Math.ceil(12 / players) * players;
    const result = cli('test', '--games', '1', '--players', String(players), '--record', path);
    assert.equal(result.steps, expected + 2);
    const rows = (await readFile(path, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    assert.equal(rows[0].settings.questTurnsV1, expected);
    if (players === 5) {
      const wrong = join(root, 'wrong.jsonl');
      const changed = structuredClone(rows);
      changed[0].settings.questTurnsV1 = 12;
      await writeFile(wrong, changed.map(row => JSON.stringify(row)).join('\n') + '\n');
      assert.throws(() => cli('replay', wrong), /inconsistent Quest turn budget/);
    }
    const totals = Array(players).fill(0);
    for (const { input } of rows.slice(3)) totals[Number(input.seat.slice(1)) - 1]++;
    assert.deepEqual(totals, Array(players).fill(expected / players));
    cli('replay', path);
  }
});

// Use a fresh copy, never the repository's official rule tree.
const placement = { name: 'place', field: 'cell', minimum: 0, maximum: 15, counter: 'round', tickMs: 100 };

test('a versioned player action changes the public contract without enabling arbitrary commands', async t => {
  const root = join(await fresh(t), 'board');
  run('new', root, '--template', 'quest', '--players', '8');
  const path = join(root, 'game.json');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  const declare = turnActionV1 => writeFile(path, JSON.stringify({
    ...manifest, config: { ...manifest.config, turnActionV1 }
  }));
  const inspect = () => run('--project', root, 'inspect');
  assert.ok(inspect().publicContract.actions.choose);
  await declare(placement);
  const report = inspect();
  assert.deepEqual(report.turnActionV1, placement);
  assert.deepEqual(Object.keys(report.publicContract.actions).sort(), ['place', 'start']);
  assert.deepEqual(report.publicContract.actions.place.payload.cell, { type: 'integer', minimum: 0, maximum: 15 });
  assert.equal(report.capabilities.fork, false);
  // The declaration cannot make incompatible stock rules implement a new game.
  assert.throws(() => run('--project', root, 'test', '--games', '1'));
  for (const invalid of [
    { name: 'system' }, { name: 'tick' }, { name: 'control' }, { name: 'start' }, { name: 'bot' },
    { name: 'join' }, { name: 'choose' }, { name: 'constructor' }, { field: 'seat' }, { field: '__proto__' },
    { field: '' }, { maximum: 64 }, { minimum: -1 }, { minimum: 16 }, { minimum: 1.5 },
    { counter: 'tick' }, { tickMs: 1 }, { maxLag: 1 }, { version: 2 }
  ]) {
    await declare({ ...placement, ...invalid });
    assert.throws(inspect, /turnActionV1/);
  }
  await declare(undefined);
  assert.ok(inspect().publicContract.actions.choose);
});

// Copy the author's files into a separate project. The host and its installed
// templates stay unchanged throughout negative inputs, play and replay.
test('external placement rules keep cells private, reject illegal moves and replay the same game', async t => {
  const dir = await fresh(t);
  const seed = join(dir, 'seed'), board = join(dir, 'board'), trace = join(dir, 'record.egs');
  const install = () => execFileSync(process.execPath, [installTiles, seed, board], { stdio: 'pipe' });
  run('new', seed, '--template', 'quest', '--players', '8', '--min-players', '8');
  const previous = run('--project', seed, 'inspect');
  install();
  assert.throws(install);
  // A child inheriting Node's test context would skip the installed suite.
  const { PATH, SystemRoot } = process.env;
  const checked = execFileSync(process.execPath, ['--test', '--test-reporter=tap', 'rules/tests/rules.test.mjs'],
    { cwd: board, env: { PATH, SystemRoot }, encoding: 'utf8' });
  assert.match(checked, /^# pass 1$/m);
  const cli = (...args) => run('--project', board, ...args);
  const report = cli('inspect');
  assert.deepEqual(report.turnActionV1, placement);
  // Both four and eight divide 16. The declared roster, not the turn budget, rules out four.
  assert.throws(() => cli('test', '--players', '4', '--min-players', '4'), /project roster/);
  const node = await startService(t, 'quest', undefined, {}, ['--project', board]);
  const grant = count => fetch(node.url + '/v1/grants', {
    method: 'POST', headers: { Authorization: 'Bearer ' + node.admin, 'content-type': 'application/json' },
    body: JSON.stringify({ roomId: 'board', seat: 'p1', room: { playerCount: count, minPlayers: count } })
  });
  assert.equal((await grant(4)).status, 400);
  assert.equal((await grant(8)).status, 200);
  assert.notEqual(report.rulesHash, previous.rulesHash);
  assert.deepEqual(run('--project', seed, 'inspect'), previous);
  assert.equal(cli('test', '--games', '1', '--record', trace).steps, 18);
  const records = (await readFile(trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.ok(records.slice(3).every(step => step.input.type === 'place' && Object.keys(step.views).length === 9));
  assert.equal(cli('replay', trace).hash, records.at(-1).hash);
  records[0].settings.turnActionV1.maximum--;
  const changed = join(dir, 'changed.egs');
  await writeFile(changed, records.map(row => JSON.stringify(row)).join('\n'));
  assert.throws(() => cli('replay', changed), /inconsistent turn action/);

  const match = await server(t, ['--project', board]);
  const viewer = await connect(t, match, 'spectator');
  const players = [await connect(t, match, 'p1'), await connect(t, match, 'p2')];
  const [host, guest] = players;
  assert.equal((await host.send(request(host, 'start'))).error, 'NEED_PLAYERS');
  for (let n = 3; n <= 8; ++n) players.push(await connect(t, match, 'p' + n));
  assert.ok((await host.send(request(host, 'start'))).accepted);
  await host.until(row => row.view.turn === 'p1' && row.view.phase === 'playing');
  await viewer.until(row => row.view.phase === 'playing');
  assert.equal((await guest.send(request(guest, 'place', { cell: 0 }))).accepted, false);
  assert.equal((await viewer.send(request(viewer, 'place', { cell: 0 }))).accepted, false);
  for (const [action, payload] of [
    ['choose', { choice: 1 }], ['control', {}], ['place', { cell: -1 }],
    ['place', { cell: 16 }], ['place', { cell: 0, seat: 'p2' }], ['place', { cell: '1' }], ['place', {}]
  ]) assert.equal((await host.send(request(host, action, payload))).accepted, false);
  let original;
  for (let i = 0; i < 16; ++i) {
    const player = players[i % 8];
    const ready = await player.until(row => row.view.actions.includes('place'));
    if (i === 1) {
      assert.equal((await player.send(request(player, 'place', { cell: 0 }))).accepted, false);
      assert.equal((await host.send(original.move)).seq, original.seq);
    }
    assert.equal(ready.view.choices.length, 16 - i);
    const move = request(player, 'place', { cell: i });
    const accepted = await player.send(move);
    assert.ok(accepted.accepted);
    if (i === 0) original = { move, seq: accepted.seq };
    if (i === 6) {
      const before = players[7];
      await before.until(row => row.view.turn === 'p8');
      before.ws.close();
      const returning = players[7] = await connect(t, match, 'p8');
      await returning.until(row => row.view.actions.includes('place'));
      assert.equal(returning.current.matchId, ready.matchId);
    }
  }
  const result = await viewer.until(row => row.view.phase === 'finished');
  assert.match(result.view.winner, /^p[1-8]$/);
  for (const session of [...players, viewer]) {
    for (const { view, seat } of session.frames.filter(frame => frame.type === 'view')) {
      if (seat !== view.turn || view.phase !== 'playing') assert.deepEqual(view.choices, []);
      if (seat === 'spectator') {
        assert.deepEqual(view.actions, []);
        assert.equal(view.energy, null);
      }
    }
  }
});

test('a declared game cannot claim empty seats on invalid start or strand a turn outside its roster', async t => {
  const dir = await fresh(t);
  const seed = join(dir, 'seed'), board = join(dir, 'board');
  run('new', seed, '--template', 'quest', '--players', '8', '--min-players', '8');
  execFileSync(process.execPath, [installTiles, seed, board], { stdio: 'pipe' });
  const path = join(board, 'rules/quest.ts');
  const source = await readFile(path, 'utf8');
  // Simulate a faulty rule that agrees across projections but names no real player.
  await writeFile(path, source.replace(/const turn = seats\[.*?\];/, 'const turn = "p9";'));
  assert.throws(() => run('--project', board, 'test', '--games', '1'), /Turn must belong/);

  // With two players a valid start should delegate the other six. No handoff
  // is allowed for a malformed request, even when the minimum has been met.
  const file = join(board, 'game.json');
  const project = JSON.parse(await readFile(file, 'utf8'));
  project.config.minPlayers = 2;
  await writeFile(file, JSON.stringify(project));
  await writeFile(path, source.replace('config.minPlayers === 8', 'config.minPlayers === 2'));
  const match = await server(t, ['--project', board]);
  const host = await connect(t, match, 'p1');
  await connect(t, match, 'p2');
  const before = host.current.seq;
  const invalid = await host.send(request(host, 'start', null));
  assert.equal(invalid.error, 'INVALID_COMMAND');
  assert.equal(invalid.seq, before);
  assert.ok((await host.send(request(host, 'start'))).accepted);
  const after = await host.until(frame => frame.view.phase === 'playing');
  assert.equal(after.view.bots.length, 6);
});
