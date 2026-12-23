// SPDX-License-Identifier: Apache-2.0
// The parts CI runs Wing's tests in at once (`scripts/test-shard.mjs`): every test runs in one part and one only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { planParts, partRuns } from '../scripts/test-shard.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const files = fs.readdirSync(path.join(wingDir, 'tests')).filter(file => file.endsWith('.test.mjs'));

test('each test file runs in one part, and the studio file is shared out test by test with its rest in one', () => {
  const parts = planParts(4);
  assert.equal(parts.length, 4);
  const units = parts.flatMap(part => part.units);
  for (const file of files.filter(file => file !== 'game-studio.test.mjs')) {
    assert.equal(units.filter(unit => unit.file === file).length, 1, file);
  }
  const studio = units.filter(unit => unit.file === 'game-studio.test.mjs');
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

test('the Windows six-part plan runs every file and studio selection exactly once', () => {
  const parts = planParts(6);
  const runs = parts.flatMap((_, i) => partRuns(parts, i));
  for (const file of files.filter(file => file !== 'game-studio.test.mjs')) {
    const entry = path.join('tests', file);
    assert.equal(runs.flat().filter(word => word === entry).length, 1, entry);
  }
  const studio = runs.filter(run => run.at(-1).endsWith('game-studio.test.mjs'));
  const patterns = prefix =>
    studio
      .flat()
      .filter(value => value.startsWith(prefix))
      .map(value => value.slice(prefix.length))
      .sort();
  const skipped = patterns('--test-skip-pattern=');
  const named = patterns('--test-name-pattern=');
  assert.equal(studio.filter(run => run.some(word => word.startsWith('--test-skip-pattern='))).length, 1);
  assert.deepEqual(skipped, named);
  assert.equal(new Set(named).size, named.length);
  assert.ok(named.length > 0);
});

const journeys = ['replay-workbench.test.mjs', 'douyin-panel.test.mjs', 'wing-e2e.test.mjs', 'asset-slots.test.mjs'];

test('software rendering budgets separate the four long workbench browser journeys', () => {
  for (const total of [1, 2, 3, 4, 6]) {
    const parts = planParts(total);
    const owners = journeys.map(file => parts.findIndex(part => part.units.some(unit => unit.file === file)));
    assert.ok(owners.every(owner => owner >= 0));
    assert.equal(new Set(owners).size, Math.min(total, journeys.length), JSON.stringify(owners));
  }
});

test('the live asset list and download checks spread across the four and six CI runners', () => {
  const added = ['asset-window.test.mjs', 'work-progress.test.mjs'];
  const paths = [...new Set([...files, ...added])];
  for (const total of [4, 6]) {
    const parts = planParts(total, paths);
    const owners = [...journeys, ...added].map(file =>
      parts.findIndex(part => part.units.some(unit => unit.file === file))
    );
    assert.ok(owners.every(owner => owner >= 0));
    assert.notEqual(owners.at(-1), owners.at(-2), JSON.stringify(owners));
    if (total === 6) assert.equal(new Set(owners).size, 6, JSON.stringify(owners));
    for (const file of added) {
      const units = parts.flatMap(part => part.units.filter(unit => unit.file === file));
      assert.equal(units.length, 1);
      assert.ok(units[0].seconds > 4, file);
    }
  }
});

test('the part with the rest of the studio file leaves out only the long tests of the other parts', () => {
  const parts = planParts(4);
  const studioRuns = parts.map((_, index) =>
    partRuns(parts, index).find(run => run.at(-1).endsWith('game-studio.test.mjs'))
  );
  const withRest = parts.findIndex(part => part.units.some(unit => unit.rest));
  const skipped = studioRuns[withRest].filter(arg => arg.startsWith('--test-skip-pattern='));
  const named = studioRuns
    .filter((_, index) => index !== withRest)
    .flatMap(run => (run || []).filter(arg => arg.startsWith('--test-name-pattern=')));
  assert.deepEqual(
    skipped.map(arg => arg.slice('--test-skip-pattern='.length)).sort(),
    named.map(arg => arg.slice('--test-name-pattern='.length)).sort()
  );
  // A test none of the long ones names, as one added later, runs with the rest.
  const added = 'a new studio test';
  assert.ok(!skipped.some(arg => new RegExp(arg.slice('--test-skip-pattern='.length)).test(added)));
  // One part is all of them.
  assert.deepEqual(partRuns(planParts(1), 0).at(-1), [path.join('tests', 'game-studio.test.mjs')]);
});

test('the long tests the parts name are in the studio file', () => {
  const source = fs.readFileSync(path.join(wingDir, 'tests', 'game-studio.test.mjs'), 'utf8');
  for (const unit of planParts(1)[0].units.filter(unit => unit.pattern && !unit.name.startsWith('skeleton '))) {
    const words = unit.pattern.replace(/^\^/, '');
    assert.ok(source.includes(words), unit.name);
  }
  assert.ok(
    source.includes('a skeleton starts on the stage, plays itself and moves the values of its systems: ${name}')
  );
});

test('the six-part Windows plan runs the long studio replay without a second studio journey', () => {
  const parts = planParts(6);
  const replay = parts.find(part => part.units.some(unit => unit.name === 'replays'));
  assert.ok(replay);
  assert.deepEqual(
    replay.units.filter(unit => unit.file === 'game-studio.test.mjs').map(unit => unit.name),
    ['replays']
  );
});
