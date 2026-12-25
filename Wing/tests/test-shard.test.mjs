// SPDX-License-Identifier: Apache-2.0
// The parts CI runs Wing's tests in at once (`scripts/test-shard.mjs`): every test runs in one part and one only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { planParts, partRuns, REPORTERS, RUNNERS } from '../scripts/test-shard.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const files = fs.readdirSync(path.join(wingDir, 'tests')).filter(file => file.endsWith('.test.mjs'));
const STUDIO = 'game-studio.test.mjs';

/** What CI runs, read from its workflow: each runner with the number of parts its tests are shared out in. */
const workflow = fs.readFileSync(new URL('../../.github/workflows/wing.yml', import.meta.url), 'utf8');
const matrix = workflow.slice(workflow.indexOf('\n      matrix:'), workflow.indexOf('\n    runs-on: ${{ matrix.os }}'));
const ci = [...matrix.matchAll(/- os: (\S+)\s+total: (\d+)/g)].map(([, runner, total]) => [runner, Number(total)]);

test('CI starts every part of each runner’s plan, and names the runner whose times to share the tests out by', () => {
  assert.deepEqual(ci.map(([runner]) => runner).sort(), [...RUNNERS].sort());
  const listed = matrix
    .match(/part: \[([\d, ]+)\]/)[1]
    .split(',')
    .map(Number);
  for (const [runner, total] of ci) {
    const left = [...matrix.matchAll(/\{ os: (\S+), part: (\d+) \}/g)]
      .filter(([, os]) => os === runner)
      .map(([, , part]) => Number(part));
    assert.deepEqual(
      listed.filter(part => !left.includes(part)),
      Array.from({ length: total }, (_, at) => at + 1),
      runner
    );
  }
  assert.ok(
    workflow.includes('node scripts/test-shard.mjs ${{ matrix.part }}/${{ matrix.total }} --runner ${{ matrix.os }}')
  );
  const script = path.join(wingDir, 'scripts', 'test-shard.mjs');
  const plan = (...args) => spawnSync(process.execPath, [script, ...args, '--plan'], { encoding: 'utf8' });
  for (const [runner, total] of ci)
    for (const named of [['--runner', runner], [`--runner=${runner}`]])
      assert.deepEqual(
        JSON.parse(plan(`1/${total}`, ...named).stdout).map(part => part.units.map(unit => unit.name)),
        planParts(total, runner).map(part => part.units.map(unit => unit.name)),
        named.join(' ')
      );
  // A plan longer than a pipe holds at once is printed to its end.
  assert.equal(JSON.parse(plan('1/300').stdout).length, 300);
  // A runner without times of its own is refused, not planned by another's, and so is anything written wrong.
  for (const wrong of ['1/2 --runner macos-15', '1/2 --runner=macos-15', '1/2 --runner', '1/2 --runer x', '1-2', '3/2'])
    assert.equal(plan(...wrong.split(' ')).status, 2, wrong);
  assert.throws(() => planParts(2, 'macos-15'), /macos-15/);
});

for (const [runner, total] of ci)
  test(`${runner}: each test file runs in one of ${total} parts, and the studio file is shared out test by test`, () => {
    const parts = planParts(total, runner);
    assert.equal(parts.length, total);
    const units = parts.flatMap(part => part.units);
    for (const file of files.filter(file => file !== STUDIO)) {
      assert.equal(units.filter(unit => unit.file === file).length, 1, file);
    }
    const studio = units.filter(unit => unit.file === STUDIO);
    assert.equal(studio.filter(unit => unit.rest).length, 1);
    const patterns = studio.filter(unit => unit.pattern).map(unit => unit.pattern);
    assert.equal(new Set(patterns).size, patterns.length);
    // Every skeleton is a test of its own, and each is named in a part.
    const skeletons = fs
      .readdirSync(path.join(wingDir, 'server', 'skeletons'), { withFileTypes: true })
      .filter(entry => entry.isDirectory());
    assert.ok(skeletons.length >= 14);
    for (const { name } of skeletons) {
      const title = `a skeleton starts on the stage, plays itself and moves the values of its systems: ${name}`;
      assert.equal(patterns.filter(pattern => new RegExp(pattern).test(title)).length, 1, name);
    }
    // The parts end at about the same time.
    const seconds = parts.map(part => part.seconds);
    assert.ok(Math.max(...seconds) - Math.min(...seconds) <= 40, JSON.stringify(seconds));
  });

for (const [runner, total] of ci)
  test(`${runner}: the commands of the ${total} parts name every file and studio selection exactly once`, () => {
    const parts = planParts(total, runner);
    const runs = parts.flatMap((_, i) => partRuns(parts, i));
    for (const file of files.filter(file => file !== STUDIO)) {
      const entry = path.join('tests', file);
      assert.equal(runs.flat().filter(word => word === entry).length, 1, entry);
    }
    const studio = runs.filter(run => run.at(-1).endsWith(STUDIO));
    const patterns = prefix =>
      studio
        .flat()
        .filter(value => value.startsWith(prefix))
        .map(value => value.slice(prefix.length))
        .sort();
    const skipped = patterns('--test-skip-pattern=');
    const named = patterns('--test-name-pattern=');
    // The part with the rest of the studio file leaves out only the long tests of the other parts.
    assert.equal(studio.filter(run => run.some(word => word.startsWith('--test-skip-pattern='))).length, 1);
    assert.deepEqual(skipped, named);
    assert.equal(new Set(named).size, named.length);
    assert.ok(named.length > 0);
    // A test none of the long ones names, as one added later, runs with the rest.
    const added = 'a new studio test';
    assert.ok(!skipped.some(pattern => new RegExp(pattern).test(added)));
    // One part is all of them.
    assert.deepEqual(partRuns(planParts(1, runner), 0).at(-1), [path.join('tests', STUDIO)]);
  });

const journeys = [
  'replay-workbench.test.mjs',
  'douyin-panel.test.mjs',
  'wing-e2e.test.mjs',
  'asset-slots.test.mjs',
  'asset-window.test.mjs',
  'work-progress.test.mjs'
];

test('the long workbench browser journeys are kept apart, on as many runners as there are', () => {
  for (const runner of RUNNERS)
    for (const total of new Set([1, 2, 3, 4, ...ci.map(([, total]) => total)])) {
      const parts = planParts(total, runner);
      const owners = journeys.map(file => parts.findIndex(part => part.units.some(unit => unit.file === file)));
      assert.ok(owners.every(owner => owner >= 0));
      assert.equal(new Set(owners).size, Math.min(total, journeys.length), `${runner} ${JSON.stringify(owners)}`);
    }
});

test('the long tests the parts name are in the studio file', () => {
  const source = fs.readFileSync(path.join(wingDir, 'tests', STUDIO), 'utf8');
  const [{ units }] = planParts(1, 'ubuntu-latest');
  for (const unit of units.filter(unit => unit.pattern && !unit.name.startsWith('skeleton '))) {
    const words = unit.pattern.replace(/^\^/, '');
    assert.ok(source.includes(words), unit.name);
  }
  assert.ok(
    source.includes('a skeleton starts on the stage, plays itself and moves the values of its systems: ${name}')
  );
});

test('no other test of the studio file joins the long studio replay on Windows', () => {
  // Also with fewer parts than CI has, where the sums alone would put one beside it.
  for (const total of [2, 4, 6, ...ci.map(([, total]) => total)]) {
    const parts = planParts(total, 'windows-latest');
    const replay = parts.find(part => part.units.some(unit => unit.name === 'replays'));
    assert.ok(replay);
    assert.deepEqual(
      replay.units.filter(unit => unit.file === STUDIO).map(unit => unit.name),
      ['replays'],
      String(total)
    );
  }
});

test('a file the times do not name yet counts as an average new file, on either runner', () => {
  for (const runner of RUNNERS) {
    const [{ units }] = planParts(1, runner, ['a-new-journey.test.mjs', 'mac-start.test.mjs', 'templates.test.mjs']);
    const seconds = Object.fromEntries(units.map(unit => [unit.file, unit.seconds]));
    assert.ok(seconds['a-new-journey.test.mjs'] > 4 * seconds['mac-start.test.mjs'], runner);
    assert.ok(seconds['a-new-journey.test.mjs'] < seconds['templates.test.mjs'], runner);
  }
});

test('a part names the exit code of a test file whose process ended by itself, and only then', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-exit-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const files = {
    'ended.test.mjs': `import test from 'node:test'; test('one', () => {}); test('two', () => process.exit(9));`,
    'failed.test.mjs': `import test from 'node:test'; test('one', () => { throw new Error('no'); });`,
    'passed.test.mjs': `import test from 'node:test'; test('one', () => {});`
  };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), text);
  // Without this, the inner run takes itself for a file of the run that this test belongs to.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const run = spawnSync(process.execPath, ['--test', ...REPORTERS, ...Object.keys(files)], {
    cwd: folder,
    env,
    encoding: 'utf8'
  });
  assert.equal(run.status, 1, run.stderr);
  const lines = run.stdout.split('\n').filter(line => line.includes('ended by itself'));
  assert.equal(lines.length, 1, run.stdout);
  assert.match(lines[0], /ended\.test\.mjs ended by itself: exit code 9 \(0x9\)/);
  // Node's own report stays as it was.
  assert.match(run.stdout, /failing tests:/);
});
