// SPDX-License-Identifier: Apache-2.0
// Temporary arithmetic controls only. These are never collected as developer measurements.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { captureRun, review } from '../release/study.mjs';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'egs-study-test-')));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  const put = (name, data) => writeFileSync(join(root, name), JSON.stringify(data));
  function evidence(name) {
    const data = randomBytes(32);
    writeFileSync(join(root, name), data);
    return digest(data);
  }
  const commit = randomBytes(20).toString('hex');
  const sha256 = evidence('source.tar.gz');
  put('kit.json', { format: 1, commit, sha256, files: 1, bytes: 32 });
  const participants = Array.from({ length: 5 }, (_, index) => {
    const id = randomBytes(8).toString('hex');
    return { id, downloadMs: 900000, firstGameMs: index ? 600000 : null, ruleTestMs: index ? 1800000 : null,
      record: evidence(id + '-timing.log') };
  });
  const id = participants.at(-1).id;
  const study = { format: 1, source: 'external-ts', commit, sha256, participants,
    deployments: [{ id, clean: true, create: true, edit: true, deploy: true, upgrade: true,
      recover: true, rollback: true, record: evidence(id + '-deployment.log') }],
    generation: { source: 'model-human', model: 'test/variant:1', modelSha256: digest(randomBytes(32)),
      suiteSha256: digest(readFileSync(new URL('./generation.test.mjs', import.meta.url))),
      budgetTokens: 160,
      results: Array.from({ length: 10 }, (_, i) => ({ brief: i + 1, repairs: i % 3, automated: i >= 2, intent: i > 0 })) } };
  const g = study.generation;
  const run = captureRun(join(root, 'generation'), g.model, g.modelSha256, commit);
  const project = join(root, 'source');
  run.record(project, 1, false);
  for (const name of ['game.json', 'play/board.mjs', 'rules/GameRules.ts', 'rules/input.ts', 'rules/index.ts',
    'rules/buzzer.ts', 'rules/dribble.ts', 'rules/firefly.ts', 'rules/fireflyCounts.ts', 'rules/agents/firefly.ts',
    'rules/tests/generated.test.mjs', 'private.env']) {
    mkdirSync(dirname(join(project, name)), { recursive: true });
    writeFileSync(join(project, name), name + '\r\n');
  }
  for (const row of g.results.slice(1)) run.record(project, row.brief, row.automated);
  run.finish(commit);
  g.record = digest(readFileSync(join(root, 'generation/manifest.json')));
  return { root, study, check(change = () => {}) {
    const data = structuredClone(study);
    change(data);
    put('study.json', data);
    return review(root);
  } };
}

test('study counts paired deadlines, completed deployments and human-checked briefs together', t => {
  const { root, check } = fixture(t);
  const result = check();
  assert.equal(result.onTime, 4);
  assert.equal(result.matched, 8);
  assert.equal(result.targetsMet, true);
  assert.equal(result.identityVerified, false);
  assert.equal(result.releaseAuthorized, false);
  for (const change of [
    s => s.participants[1].firstGameMs++, s => s.participants[2].ruleTestMs++,
    s => s.deployments = [], s => s.deployments[0].rollback = false,
    s => s.generation.results[9].intent = false, s => s.generation.results[0].intent = null
  ]) assert.equal(check(change).targetsMet, false);
  const split = check(s => {
    Object.assign(s.participants[0], { firstGameMs: 600001, ruleTestMs: 1200000 });
    s.participants[2].ruleTestMs++;
  });
  assert.equal(split.onTime, 3);
  const cli = fileURLToPath(new URL('../release/study.mjs', import.meta.url));
  const report = spawnSync(process.execPath, [cli, root], { encoding: 'utf8' });
  assert.equal(report.status, 1);
  assert.deepEqual(JSON.parse(report.stdout), split);
});

test('study refuses a different commit or archive paired with an earlier run', t => {
  const { root, study, check } = fixture(t);
  const kit = join(root, 'kit.json');
  const archive = join(root, 'source.tar.gz');
  const receipt = JSON.parse(readFileSync(kit));
  const anotherCommit = randomBytes(20).toString('hex');
  const start = head => captureRun(join(root, 'second'), undefined, undefined, head);
  assert.throws(() => start(anotherCommit), /checkout/);
  writeFileSync(kit, JSON.stringify({ ...receipt, commit: anotherCommit }));
  assert.throws(() => check(s => s.commit = anotherCommit), /generation package/);
  writeFileSync(kit, JSON.stringify(receipt));
  const bytes = randomBytes(32);
  writeFileSync(archive, bytes);
  assert.throws(() => start(study.commit), /package identity/);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(kit, JSON.stringify({ ...receipt, sha256 }));
  assert.throws(() => check(s => s.sha256 = sha256), /generation package/);
});

test('study rejects incomplete, duplicated, untrusted or inconsistent input without printing private data', t => {
  const { root, study, check } = fixture(t);
  for (const change of [
    s => s.format++, s => s.source = 'simulation', s => s.commit = '0'.repeat(40), s => s.participants.pop(),
    s => s.sha256 = 'f'.repeat(64), s => s.participants[0].record = s.participants[1].record,
    s => s.participants[1] = s.participants[2], s => s.participants[0].downloadMs = -1,
    s => s.participants[1].ruleTestMs = 300, s => s.deployments[0].clean = 1,
    s => s.generation.source = 'offline', s => s.generation.modelSha256 = 'latest',
    s => s.generation.suiteSha256 = s.sha256, s => s.generation.budgetTokens++,
    s => s.generation.results[9].brief = 1, s => s.generation.results[9].repairs = 3,
    s => s.generation.results[0].intent = true, s => s.generation.results[0].automated = true, s => s.generation.model = 'other',
    s => delete s.generation.results[0].intent, s => s.participants[1].name = 'private'
  ]) assert.throws(() => check(change));
  const manifest = join(root, 'generation/manifest.json');
  const original = readFileSync(manifest);
  for (const mutate of [
    run => run.source = 'offline', run => run.results[9].files.pop(),
    run => run.results[1].files[0].path = '../private', run => run.results[0].passed = true
  ]) {
    const run = JSON.parse(original);
    mutate(run);
    const bytes = JSON.stringify(run);
    writeFileSync(manifest, bytes);
    assert.throws(() => check(s => s.generation.record = createHash('sha256').update(bytes).digest('hex')));
  }
  writeFileSync(manifest, original);
  assert.equal(check().matched, 8);
  const raw = join(root, 'generation/2/game.json');
  assert.equal(readFileSync(raw, 'utf8'), 'game.json\r\n');
  assert.throws(() => readFileSync(join(root, 'generation/2/private.env')));
  assert.throws(() => captureRun(join(root, 'generation'), undefined, undefined, study.commit));
  assert.throws(() => captureRun('relative-dir'));
  writeFileSync(raw, 'private');
  assert.throws(() => check());
  const cli = fileURLToPath(new URL('../release/study.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, root], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  for (const value of [root, study.participants[0].id, 'private']) assert.ok(!result.stderr.includes(value));
});
