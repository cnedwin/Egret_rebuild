// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { canonicalTextBytes } from '../../../tools/lib/file-identity.mjs';
import { readHealthRecord } from '../../../Wing/server/game-health.mjs';
import { createGameClient } from '../../client/index.mjs';
import { binary } from '../../tests/support.mjs';
import { startLocalGame } from '../preview.mjs';
import { checkWingProject, runEgs, verifyPublicBuild } from '../health.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

async function fork(t, template, ...args) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'egs-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = join(dir, 'copy');
  const result = await runEgs({ binary, project: root }, ['new', project, '--template', template, ...args]);
  assert.equal(result.game, template);
  return { binary, project, dir };
}

for (const template of ['buzzer', 'dribble']) {
  test('Wing checks and independently builds a ' + template + ' copy', { timeout: 30000 }, async t => {
    const copy = await fork(t, template);
    const record = join(copy.dir, 'private.egs');
    const result = await checkWingProject({ ...copy, record });
    assert.ok(result.passed);
    assert.deepEqual(result.sessions, { players: 2, spectators: 1, newConnection: true, sameMatch: true });
    assert.equal(result.replay.steps, result.simulation.steps);
    const report = readHealthRecord(copy.project);
    assert.equal(report.tests.passed, 4);
    assert.deepEqual(report.tests.failed, []);
    assert.doesNotMatch(JSON.stringify([report, result]), /ticket|#ticket=|p1\.[0-9]+\./i);
    const output = join(copy.dir, 'dist');
    await runEgs(copy, ['build', '--output', output]);
    const standalone = await runEgs({ binary, project: output }, ['replay', record]);
    assert.deepEqual(standalone, result.replay);
    assert.equal(verifyPublicBuild(output).length, 8);
    copyFileSync(record, join(output, 'public', 'play', 'private.map'));
    assert.throws(() => verifyPublicBuild(output), /Unexpected public/);
    copyFileSync(join(copy.project, 'rules', 'buzzer.ts'), join(copy.project, 'play', 'main.mjs'));
    await assert.rejects(checkWingProject(copy), /Private data/);
    assert.equal(readHealthRecord(copy.project).tests.failed.length, 1);
  });
}

for (const key of ['lastChoice', 'grant', 'state', 'ticket']) test('Wing rejects nested ' + key + ' in a spectator projection', { timeout: 30000 }, async t => {
  const copy = await fork(t, 'buzzer');
  const path = join(copy.project, 'rules/buzzer.ts');
  const source = readFileSync(path, 'utf8');
  const broken = source.replace('seat === "spectator" ? {} : { lastChoice:',
    'seat === "spectator" ? { scoreboard: { ' + key + ': state.lastChoices.p2 } } : { lastChoice:');
  assert.notEqual(broken, source);
  writeFileSync(path, canonicalTextBytes(broken));
  await assert.rejects(checkWingProject(copy), /private field/);
  assert.deepEqual(readHealthRecord(copy.project).tests.failed.map(f => f.name), ['local sessions']);
});

test('Quest checks the deployed budget across live seats and keeps unmarked copies unchanged', { timeout: 30000 }, async t => {
  const copy = await fork(t, 'quest', '--players', '5', '--min-players', '2');
  const path = join(copy.project, 'game.json');
  const original = readFileSync(path);
  const report = await checkWingProject(copy);
  assert.deepEqual(report.turnBudget, { mode: 'automatic', turnLimit: 15, perSeat: [3, 3, 3, 3, 3] });
  assert.equal(report.sessions.players, 5);
  assert.deepEqual(readFileSync(path), original);

  const legacy = JSON.parse(original);
  delete legacy.config.fullRounds;
  legacy.config.turnLimit = 4;
  const bytes = canonicalTextBytes(JSON.stringify(legacy));
  writeFileSync(path, bytes);
  assert.deepEqual((await checkWingProject(copy)).turnBudget, { mode: 'legacy', turnLimit: 4, perSeat: [1, 1, 1, 1, 0] });
  assert.deepEqual(readFileSync(path), bytes);
});

test('Quest checks a legacy custom default against live views without imposing the template total', { timeout: 30000 }, async t => {
  const copy = await fork(t, 'quest', '--players', '5');
  const path = join(copy.project, 'game.json');
  const legacy = JSON.parse(readFileSync(path));
  delete legacy.config.fullRounds;
  legacy.config.targetScore = 100;
  const bytes = canonicalTextBytes(JSON.stringify(legacy));
  writeFileSync(path, bytes);
  const rules = join(copy.project, 'rules/quest.ts');
  const source = readFileSync(rules, 'utf8');
  const custom = source.replace('turnLimit = 12', 'turnLimit = 10');
  assert.notEqual(custom, source);
  writeFileSync(rules, canonicalTextBytes(custom));

  const report = await checkWingProject(copy);
  assert.equal(report.simulation.steps, 12); // Initialization, start and ten moves.
  assert.equal(report.sessions.sameMatch, true);
  assert.equal(report.sessions.newConnection, true);
  assert.equal(report.turnBudget, undefined);
  assert.deepEqual(readFileSync(path), bytes);

  const inconsistent = custom.replace('targetScore, turnLimit, energy:',
    'targetScore, turnLimit: seat === "spectator" ? 12 : turnLimit, energy:');
  assert.notEqual(inconsistent, custom);
  writeFileSync(rules, canonicalTextBytes(inconsistent));
  await assert.rejects(checkWingProject(copy), /Quest turn budget/);
});

test('Quest budget mismatches in a spectator view fail live checks', { timeout: 30000 }, async t => {
  const copy = await fork(t, 'quest');
  const path = join(copy.project, 'rules/quest.ts');
  const source = readFileSync(path, 'utf8');
  const broken = source.replace('targetScore, turnLimit, energy:',
    'targetScore, turnLimit: seat === "spectator" && state.phase === "waiting" ? 4 : turnLimit, energy:');
  assert.notEqual(broken, source);
  writeFileSync(path, canonicalTextBytes(broken));
  await assert.rejects(checkWingProject(copy), /Quest turn budget/);
  assert.deepEqual(readHealthRecord(copy.project).tests.failed.map(f => f.name), ['local sessions']);
});

test('Wing rejects energy nested in a quest spectator view', { timeout: 30000 }, async t => {
  const copy = await fork(t, 'quest');
  const path = join(copy.project, 'rules/quest.ts');
  const source = readFileSync(path, 'utf8');
  const broken = source.replace('game: "quest", seat, nowMs,', 'game: "quest", seat, nowMs, extra: { energy: state.energy.p1 },');
  assert.notEqual(broken, source);
  writeFileSync(path, canonicalTextBytes(broken));
  await assert.rejects(checkWingProject(copy), /private field/);
  assert.deepEqual(readHealthRecord(copy.project).tests.failed.map(f => f.name), ['local sessions']);
});

test('replay compares the same wrong answer with the edited lock rule in a project copy', { timeout: 30000 }, async t => {
  const copy = await fork(t, 'buzzer');
  const recordDir = join(copy.dir, 'private');
  const host = await startLocalGame({ ...copy, recordDir });
  t.after(() => host.dispose());
  const { roomId, game, tickets, port } = host.room;
  const client = createGameClient({ url: 'ws://127.0.0.1:' + port + '/v1/socket' });
  t.after(() => client.dispose());
  const room = await client.joinRoom({ roomId, game, ticket: tickets.p1 });
  await client.joinRoom({ roomId, game, ticket: tickets.p2 });
  assert.equal((await room.sendCommand('start')).accepted, true);
  assert.equal((await room.sendCommand('buzz')).accepted, true);
  const { question, choices } = room.snapshot.view;
  const [a, b] = question.match(/\d+/g).map(Number);
  const choice = choices.findIndex(value => value !== a + b);
  assert.equal((await room.sendCommand('answer', { choice })).accepted, true);
  assert.ok(room.snapshot.view.actions.includes('buzz'));
  const sequence = room.snapshot.seq;
  client.dispose();
  await host.dispose();
  const [file] = readdirSync(recordDir);
  const path = join(recordDir, file);
  await runEgs(copy, ['replay', path]);
  const config = join(copy.project, 'game.json');
  const editable = JSON.parse(readFileSync(config, 'utf8'));
  editable.config.lockOnWrong = true;
  writeFileSync(config, canonicalTextBytes(JSON.stringify(editable, null, 2)));
  await assert.rejects(runEgs(copy, ['replay', path, '--compare']), new RegExp('sequence ' + sequence + ' for p1'));
});

test('an unrelated directory never receives a Wing health record', async t => {
  const project = mkdtempSync(join(realpathSync(tmpdir()), 'egs-empty-'));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  await assert.rejects(checkWingProject({ binary, project }));
  assert.ok(!existsSync(join(project, '.wing')));
});
