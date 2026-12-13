// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runGameTests } from '../server/game-tests.mjs';

function command(args, code) {
  const cli = path.resolve(import.meta.dirname, '../scripts/replay-guide-checks.mjs');
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.equal(result.status, code, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

test('each replay runs the named rule in its own Wing template', () => {
  for (const [id, game, file, phrase] of [
    ['polish-quick-tap', 'stitch-of-light', 'tests/input-edges.test.ts', '触屏快点先按后松'],
    ['polish-late-claim', 'lantern-bay-market', 'tests/offline.test.ts', 'reward replay and late callbacks'],
    ['polish-hint-after-undo', 'tidelight', 'tests/hints.test.ts', '从该盘面出发的最短下一手']
  ]) {
    const report = command([id], 0);
    assert.equal(report.status, 'passed');
    assert.equal(report.scope, 'template-rule');
    assert.deepEqual([report.id, report.game, report.file], [id, game, file]);
    assert.ok(report.name.includes(phrase));
  }
});

test('a replay accepts one listed id and no path or command', () => {
  for (const args of [[], ['polish-page-return'], ['../tidelight'], ['polish-quick-tap', '--folder', '.']]) {
    assert.equal(command(args, 2).status, 'refused');
  }
});

test('a different, skipped, todo, duplicated or failing rule cannot prove a replay', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-replay-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const only = { file: 'tests/rule.test.ts', name: 'tap (once)' };
  fs.mkdirSync(path.join(dir, 'tests'));
  const prefix = "import test from 'node:test';\n";
  const exact = "test('tap (once)', () => {});\n";
  fs.writeFileSync(path.join(dir, 'tests/other.test.ts'), prefix + exact);
  const run = () => runGameTests(dir, { only });
  assert.deepEqual((await run()).files, []);
  const write = body => fs.writeFileSync(path.join(dir, only.file), prefix + body);
  write(exact);
  assert.equal((await run()).matched, true);
  for (const body of [
    "test('tap (once) again', () => {});",
    "test.skip('tap (once)', () => {});",
    "test.todo('tap (once)');",
    exact + exact
  ]) {
    write(body);
    assert.ok(!(await run()).matched, body);
  }
  write("test('tap (once)', () => { throw Error('duplicate start'); });");
  const failure = await run();
  assert.equal(failure.matched, false);
  assert.equal(failure.failed[0].name, only.name);
  assert.match(failure.failed[0].detail, /duplicate start/);
});
