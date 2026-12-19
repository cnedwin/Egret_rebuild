// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { binary, connect, request, server } from './support.mjs';

function invoke(args) {
  const result = spawnSync(binary, args, {
    encoding: 'utf8', timeout: 12_000,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      EGS_AUTHOR_URL: 'invalid', EGS_BOT_URL: 'invalid', EGS_SECRET: 'private-fixture' },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function run(...args) {
  const result = invoke(args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

async function project(t, game = 'buzzer') {
  const root = await mkdtemp(join(tmpdir(), 'egs-inspect-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'original');
  run('new', path, '--template', game);
  const args = ['--project', path];
  return {
    root, path,
    inspect: () => run(...args, 'inspect'),
    plan: patch => run(...args, 'plan', '--patch', JSON.stringify(patch)),
    reject: patch => {
      const result = invoke([...args, 'plan', '--patch', patch]);
      assert.notEqual(result.status, 0, patch);
      assert.equal(result.stdout, '');
      assert.ok(!result.stderr.includes('private-fixture'));
      assert.ok(!result.stderr.includes(path));
    },
  };
}

test('inspection reveals the Egret contract without reading out private project content', async t => {
  const game = await project(t);
  const first = game.inspect();
  assert.equal(first.version, 1);
  assert.equal(first.game, 'buzzer');
  assert.match(first.sourceId, /^[a-f0-9]{64}$/);
  assert.deepEqual(first.editableFiles, ['game.json']);
  assert.equal(first.commandCwd, 'projectRoot');
  assert.equal(first.publicContract.tickMs, 100);
  assert.equal(first.protocol.version, 1);
  assert.ok(first.protocol.viewFields.includes('connectionId'));
  assert.ok(first.protocol.viewFields.includes('serverNowMs'));
  assert.equal(first.egret.scene, 'joinGameRoom');
  assert.equal(first.egret.nativeTransport, 'createNativeGameTransport');
  assert.equal(first.egret.wing, 'wing_egs_check');
  const services = first.egret.services;
  assert.equal(services.optional, true);
  assert.equal(services.client, 'createGameCloud');
  assert.ok(services.social.includes('sendMessage'));
  assert.ok(services.party.includes('matchParty'));
  assert.deepEqual(services.rooms, ['createRoom', 'matchRoom', 'joinRoomByCode', 'watchRoom',
    'cancelMatch', 'getRoomDetails', 'getRoomResult']);
  assert.ok(services.competition.includes('leaderboard'));
  assert.ok(services.serverOnly.competition.includes('recordScore'));
  assert.ok(!services.competition.includes('recordScore'));
  assert.deepEqual(services.requiresDatabase, ['saves', 'devices', 'social', 'competition','live']);
  assert.deepEqual(services.live, ['watchSocial']);
  assert.equal(services.authProviders.github.claim, 'claimLogin');
  assert.equal(services.sharedLobby.optional,true);
  assert.equal(typeof first.capabilities.modelHttp, 'boolean');
  assert.equal(first.parameters.targetScore.maximum, 100);
  assert.equal(first.parameters.botDelayMs.lessThan, 'questionMs');
  assert.equal(first.publicContract.actions.answer.payload.choice.maximum, 3);
  assert.equal(first.publicContract.actions.answer.maxLag, 0);
  assert.ok(first.egret.events.includes('RoomEvent.CHANGE'));
  assert.ok(first.commands.fork.includes(first.sourceId));
  assert.deepEqual(first.commands.capacity,['egs','capacity','--port','<fleet-port>','--json']);
  assert.equal(first.egret.fleet.diagnostic,'wing_egs_inspect');
  assert.equal(first.egret.fleet.readOnly,true);
  assert.equal(Object.hasOwn(first.commands,'scale'),false);
  assert.equal(first.capabilities.plan, true);
  assert.ok(first.assertions.length > 0);
  assert.deepEqual(game.inspect(), first);
  // The catalog must not include arbitrary source paths, project text or other key names.
  await writeFile(join(game.path, 'rules', 'private-fixture.ts'), 'export const data = "private-fixture";\n');
  await writeFile(join(game.path, '.env'), 'EGS_BOT_KEY=private-fixture\n');
  const next = game.inspect();
  assert.notEqual(next.sourceId, first.sourceId);
  assert.notEqual(next.rulesHash, first.rulesHash);
  const text = JSON.stringify(next);
  assert.ok(!text.includes(game.root));
  assert.doesNotMatch(text, /private-fixture|\.env|export const|\.ts":\s*"import/);
  const manifest = join(game.path, 'game.json');
  const data = JSON.parse(await readFile(manifest));
  data.config.private = 'private-fixture';
  await writeFile(manifest, JSON.stringify(data));
  const safe = game.inspect();
  assert.equal(safe.capabilities.plan, false);
  assert.doesNotMatch(JSON.stringify(safe), /private-fixture/);
  game.reject('{"targetScore":4}');
});

async function fingerprints(root) {
  const files = await readdir(root, { recursive: true, withFileTypes: true });
  const results = [];
  for (const file of files.filter(item => item.isFile())) {
    const path = join(file.parentPath, file.name);
    results.push([path, createHash('sha256').update(await readFile(path)).digest('hex')]);
  }
  return results.sort(([a], [b]) => a.localeCompare(b));
}

test('the preview contains a reviewable manifest diff and independent gameplay results without writes', async t => {
  const game = await project(t);
  const original = await fingerprints(game.root);
  const before = JSON.parse(await readFile(join(game.path, 'game.json')));
  const patch = { targetScore: 3, lockOnWrong: true, questionMs: 3000, botDelayMs: 1200 };
  const result = game.plan(patch);
  assert.equal(result.version, 1);
  assert.equal(result.sourceId, game.inspect().sourceId);
  assert.deepEqual(result.before, before);
  assert.deepEqual(result.after, { ...before, config: { ...before.config, ...patch } });
  assert.deepEqual(result.diff, Object.keys(patch).sort().map(key => ({
    op: 'replace', path: '/config/' + key, value: patch[key],
  })));
  assert.deepEqual(result.check.wins, { p1: 1, p2: 1 });
  assert.equal(result.check.games, 2);
  assert.equal(result.check.steps, 16);
  assert.ok(result.check.assertions.includes('wrongAnswer'));
  assert.deepEqual(result.writes, []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(game.plan(patch), result);
  assert.deepEqual(await fingerprints(game.root), original);
  const manifest = join(game.path, 'game.json');
  await writeFile(manifest, JSON.stringify({ version: 1, game: 'buzzer', config: {} }));
  assert.notEqual(game.inspect().sourceId, result.sourceId);
  const added = game.plan({ targetScore: 1 });
  assert.deepEqual(added.diff, [{ op: 'add', path: '/config/targetScore', value: 1 }]);
  assert.equal(added.check.steps, 8);
});

test('a non-template manifest disables edits without revealing or dropping author metadata', async t => {
  const game = await project(t);
  const path = join(game.path, 'game.json');
  const manifest = JSON.parse(await readFile(path));
  manifest['private-fixture'] = { description: 'author-only-data' };
  await writeFile(path, JSON.stringify(manifest));
  const original = await fingerprints(game.root);
  const info = game.inspect();
  assert.equal(info.capabilities.plan, false);
  assert.equal(info.capabilities.fork, false);
  assert.deepEqual(info.editableFiles, []);
  assert.ok(!Object.hasOwn(info.commands, 'plan'));
  assert.ok(!Object.hasOwn(info.commands, 'fork'));
  assert.doesNotMatch(JSON.stringify(info), /private-fixture|author-only-data/);
  game.reject('{"targetScore":4}');
  assert.deepEqual(await fingerprints(game.root), original);
});

test('the host clock must leave separate ticks for a bot to buzz and answer', async t => {
  const game = await project(t);
  const warning = ['BOT_ANSWER_WINDOW_TOO_SHORT'];
  // The timer schema allows these bounds. The two simulated humans can still win.
  for (const [questionMs, botDelayMs] of [[100, 0], [120000, 119999], [500, 201]]) {
    const result = game.plan({ questionMs, botDelayMs });
    assert.equal(result.check.games, 2);
    assert.deepEqual(result.warnings, warning);
  }
  // With a 200 ms delay, buzz at 200 and answer at 400 before the deadline.
  assert.deepEqual(game.plan({ questionMs: 500, botDelayMs: 200 }).warnings, []);
  assert.deepEqual(game.plan({ questionMs: 201, botDelayMs: 0 }).warnings, []);
});

test('patch admission rejects unknown, invalid or empty changes', async t => {
  const game = await project(t);
  const original = await fingerprints(game.root);
  for (const patch of [
    '{}', '[]', 'null', '{"targetScore":5}',
    '{"targetScore":3,"private-fixture":true}', '{"targetScore":"private-fixture"}',
    '{"targetScore":0}', '{"targetScore":101}', '{"targetScore":1.5}',
    '{"lockOnWrong":null}', '{"lockOnWrong":1}', '{"botDelayMs":-1}',
    '{"questionMs":99}', '{"questionMs":120001}', '{"questionMs":4000}',
    '{"botDelayMs":10000}', '{"questionMs":3000,"botDelayMs":3000}',
    '{"game":"dribble"}', '{"config":{"targetScore":2}}', '{"__proto__":{}}',
  ]) game.reject(patch);
  assert.deepEqual(await fingerprints(game.root), original);
});

test('a scoring simulation alone cannot mask a broken lock-on-wrong rule', async t => {
  const game = await project(t);
  const rules = join(game.path, 'rules', 'buzzer.ts');
  const source = await readFile(rules, 'utf8');
  const changed = source.replace('return state.options.lockOnWrong &&', 'return false &&');
  assert.notEqual(source, changed);
  await writeFile(rules, changed);
  assert.equal(run('--project', game.path, 'test').wins.p1, 1);
  game.reject('{"lockOnWrong":true}');
});

test('dribble advertises its own commands and never pretends quiz parameters tune physics', async t => {
  const game = await project(t, 'dribble');
  const info = game.inspect();
  assert.equal(info.game, 'dribble');
  assert.deepEqual(info.parameters, {});
  assert.equal(info.capabilities.plan, false);
  assert.equal(info.commandCwd, 'projectRoot');
  assert.equal(info.publicContract.tickMs, 50);
  assert.equal(info.protocol.turnOrTick, 'tick');
  assert.equal(info.protocol.maxViewBytes,65536);
  assert.equal(info.protocol.directionInput.method,'GameRoom.setDirection');
  assert.equal(info.protocol.directionInput.receipts,32);
  assert.equal(info.publicContract.actions.move.payload.x.minimum, -1);
  assert.equal(info.publicContract.actions.move.maxLag, 8);
  assert.ok(!Object.hasOwn(info.publicContract.actions, 'answer'));
  assert.ok(!Object.hasOwn(info.commands, 'fork'));
  game.reject('{"targetScore":3}');
});

test('firefly exposes a bounded turn contract and validates exactly four scalar settings', async t => {
  const game = await project(t, 'firefly');
  const before = await fingerprints(game.root);
  const info = game.inspect();
  assert.equal(info.game, 'firefly');
  assert.deepEqual(info.effectiveConfig, { length: 7, maxStep: 3, noRepeat: false, misere: false });
  assert.deepEqual(Object.keys(info.parameters).sort(), ['length', 'maxStep', 'misere', 'noRepeat']);
  assert.deepEqual(info.parameters.length, { type: 'integer', minimum: 5, maximum: 48, default: 7 });
  assert.deepEqual(info.parameters.maxStep, { type: 'integer', minimum: 2, maximum: 4, default: 3 });
  assert.equal(info.publicContract.tickMs, 100);
  assert.equal(info.protocol.turnOrTick, 'round');
  assert.deepEqual(info.publicContract.bots, []);
  assert.deepEqual(Object.keys(info.publicContract.actions).sort(), ['light', 'start']);
  assert.equal(info.publicContract.actions.light.maxLag, 0);
  assert.equal(info.publicContract.actions.light.payload.count.maximum, 4);
  assert.deepEqual(JSON.parse(info.commands.plan.at(-1)), { noRepeat: true });
  assert.equal(info.capabilities.fork, true);
  assert.ok(info.assertions.includes('turnOrder'));
  const patch = { length: 48, maxStep: 4, noRepeat: true, misere: true };
  const result = game.plan(patch);
  assert.deepEqual(result.after, { version: 1, game: 'firefly', config: patch });
  assert.deepEqual(result.diff.map(row => row.path), Object.keys(patch).sort().map(key => '/config/' + key));
  assert.deepEqual(result.check.assertions, info.assertions);
  assert.deepEqual(result.warnings, []);
  assert.equal((result.check.wins.p1 ?? 0) + (result.check.wins.p2 ?? 0), 2);
  assert.ok(result.check.steps <= 100);
  assert.equal(game.plan({ length: 5, maxStep: 2 }).check.games, 2);
  for (const patch of ['{}', '{"length":4}', '{"length":49}', '{"maxStep":1}', '{"maxStep":5}',
    '{"length":6.5}', '{"misere":1}', '{"noRepeat":"true"}', '{"length":6,"length":7}',
    '{"targetScore":4}', '{"maxStep":4,"path":"private-fixture"}', '{"config":{"length":5}}']) {
    game.reject(patch);
  }
  assert.deepEqual(await fingerprints(game.root), before);
});

test('a broken repeat rule fails the firefly proposal even when a game can finish', async t => {
  const game = await project(t, 'firefly');
  const rules = join(game.path, 'rules', 'fireflyCounts.ts');
  const source = await readFile(rules, 'utf8');
  const changed = source.replace('!noRepeat ||', 'true ||');
  assert.notEqual(source, changed);
  await writeFile(rules, changed);
  game.reject('{"noRepeat":true}');
});

test('the registered action and turn limits also apply to live firefly commands', async t => {
  const game = await project(t, 'firefly');
  const host = await server(t, ['--project', game.path]);
  const [first, other, witness] = await Promise.all(
    ['p1', 'p2', 'spectator'].map(seat => connect(t, host, seat)));
  assert.ok((await first.send(request(first, 'start'))).accepted);
  await other.until(row => row.view.phase === 'playing');
  for (const type of ['system', 'control', 'tick', 'bot', 'init', 'buzz', 'answer', 'move']) {
    assert.equal((await first.send(request(first, type))).error, 'FORBIDDEN');
  }
  const light = player => request(player, 'light', { count: 1 });
  assert.equal((await witness.send(light(witness))).error, 'FORBIDDEN');
  assert.equal((await other.send(light(other))).error, 'NOT_YOUR_TURN');
  const late = light(other);
  const command = light(first);
  const receipt = await first.send(command);
  assert.ok(receipt.accepted);
  assert.deepEqual(await first.send(command), receipt);
  await other.until(row => row.view.turn === 'p2');
  assert.equal((await other.send(late)).error, 'STALE_TURN');
  assert.ok((await other.send(light(other))).accepted);
});

test('a generated firefly copy never substitutes stock defaults for missing manifest keys', async t => {
  const root = await mkdtemp(join(tmpdir(), 'egs-missing-key-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'generated');
  const generated = spawnSync(binary, ['new', path, '--description',
    'Firefly, 11 lights, 4 per turn, no repeats, last loses'], {
    encoding: 'utf8', timeout: 12000, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }
  });
  assert.equal(generated.status, 0, generated.stderr);
  const file = join(path, 'game.json');
  const manifest = JSON.parse(await readFile(file));
  const options = ['--project', path];
  assert.deepEqual(run(...options, 'inspect').effectiveConfig,
    { length: 11, maxStep: 4, noRepeat: true, misere: true });
  for (const missing of Object.keys(manifest.config)) {
    const config = { ...manifest.config };
    delete config[missing];
    const original = JSON.stringify({ ...manifest, config });
    await writeFile(file, original);
    for (const args of [['inspect'], ['plan', '--patch', '{"length":8}']]) {
      const result = invoke([...options, ...args]);
      assert.notEqual(result.status, 0, missing);
      assert.match(result.stderr, /length, maxStep, noRepeat and misere/);
      assert.equal(result.stdout, '');
    }
    assert.equal(await readFile(file, 'utf8'), original);
  }
});
