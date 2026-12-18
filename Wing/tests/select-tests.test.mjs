// SPDX-License-Identifier: Apache-2.0
// The Wing tests a change picks (`scripts/select-tests.mjs`): the tests that reach a changed file, every test for a
// change to the packages, to vendored code or to a file no test reaches, and none for a Markdown file no test reads.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isolateGit } from './git-environment.mjs';
import { selectTests } from '../scripts/select-tests.mjs';

isolateGit();
const script = path.resolve(import.meta.dirname, '..', 'scripts', 'select-tests.mjs');

/** A repository with Wing in its folder, its tests reaching files in each way the selector follows. */
function repository() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-select-'));
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  for (const [file, text] of [
    ['README.md', '# Engine\n'],
    ['tools/lib/identity.mjs', 'export const same = (a, b) => a === b;\n'],
    ['Wing/package.json', '{ "name": "wing-fixture" }\n'],
    ['Wing/package-lock.json', '{}\n'],
    ['Wing/vendor/lib.js', 'export {};\n'],
    ['Wing/server/a.mjs', "import { b } from './b.mjs';\nexport const a = b;\n"],
    ['Wing/server/b.mjs', 'export const b = 1;\n'],
    ['Wing/server/run.mjs', 'export {};\n'],
    ['Wing/server/loose.mjs', 'export {};\n'],
    ['Wing/docs/guide.md', '# Guide\n'],
    ['Wing/docs/read.md', '# Read\n'],
    // An import, through another module.
    ['Wing/tests/a.test.mjs', "import '../server/a.mjs';\n"],
    // A module of the engine, and a script named from Wing's folder.
    [
      'Wing/tests/run.test.mjs',
      "import { same } from '../../tools/lib/identity.mjs';\nexport const script = ['server/run.mjs', same];\n"
    ],
    // A page it reads.
    ['Wing/tests/docs.test.mjs', "export const page = new URL('../docs/read.md', import.meta.url);\n"]
  ])
    put(file, text);
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  return {
    put,
    git,
    remove: file => fs.rmSync(path.join(repo, file)),
    pick: () => selectTests({ repo, wing: path.join(repo, 'Wing'), base }),
    close: () => fs.rmSync(repo, { recursive: true, force: true })
  };
}

const every = ['tests/a.test.mjs', 'tests/docs.test.mjs', 'tests/run.test.mjs'];

test('a changed module picks the tests that reach it, in every Git layer', () => {
  const f = repository();
  try {
    f.put('Wing/server/b.mjs', 'export const b = 2;\n');
    let plan = f.pick();
    assert.equal(plan.all, false);
    assert.deepEqual(plan.tests, ['tests/a.test.mjs']);
    assert.equal(plan.testCount, 3);
    f.put('Wing/server/run.mjs', 'export const run = true;\n');
    assert.deepEqual(f.pick().tests, ['tests/a.test.mjs', 'tests/run.test.mjs']);
    f.git('add', '.');
    assert.deepEqual(f.pick().tests, ['tests/a.test.mjs', 'tests/run.test.mjs']);
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'edit');
    plan = f.pick();
    assert.deepEqual(plan.tests, ['tests/a.test.mjs', 'tests/run.test.mjs']);
    assert.ok(plan.changes.every(change => change.layer === 'committed'));
  } finally {
    f.close();
  }
});

test('a new test picks itself, and a file outside Wing picks only the tests that reach it', () => {
  const f = repository();
  try {
    f.put('Wing/tests/new.test.mjs', 'export {};\n');
    f.put('tools/lib/identity.mjs', 'export const same = Object.is;\n');
    f.put('README.md', '# Engine, changed\n');
    const plan = f.pick();
    assert.equal(plan.all, false);
    assert.deepEqual(plan.tests, ['tests/new.test.mjs', 'tests/run.test.mjs']);
    assert.deepEqual(plan.outside, ['README.md']);
    assert.equal(plan.testCount, 4);
  } finally {
    f.close();
  }
});

test('the packages, vendored code and a file no test reaches pick every test', () => {
  for (const [file, change] of [
    ['Wing/package.json', '{ "name": "wing-fixture", "version": "2.0.0" }\n'],
    ['Wing/package-lock.json', '{ "lockfileVersion": 3 }\n'],
    ['Wing/vendor/lib.js', 'export const changed = true;\n'],
    ['Wing/server/loose.mjs', 'export const changed = true;\n'],
    ['Wing/server/added.mjs', 'export {};\n'],
    ['Wing/server/loose.mjs', null]
  ]) {
    const f = repository();
    try {
      if (change === null) f.remove(file);
      else f.put(file, change);
      const plan = f.pick();
      assert.equal(plan.all, true, file);
      assert.deepEqual(plan.tests, every, file);
      assert.equal(plan.reasons.length, 1, file);
      assert.ok(plan.reasons[0].startsWith(file + ': '), plan.reasons[0]);
    } finally {
      f.close();
    }
  }
});

test('a Markdown page picks the tests that read it, and none when no test reads it', () => {
  const f = repository();
  try {
    f.put('Wing/docs/read.md', '# Read, changed\n');
    assert.deepEqual(f.pick().tests, ['tests/docs.test.mjs']);
    f.put('Wing/docs/read.md', '# Read\n');
    f.put('Wing/docs/guide.md', '# Guide, changed\n');
    const plan = f.pick();
    assert.deepEqual([plan.all, plan.tests, plan.reasons], [false, [], []]);
  } finally {
    f.close();
  }
});

test('the command refuses an option it does not know and a base that reads as an option', () => {
  for (const args of [['--bogus'], ['--base', '--run'], ['--base'], ['--run', '--run']]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.stderr, /Usage: node scripts\/select-tests\.mjs/);
  }
});
