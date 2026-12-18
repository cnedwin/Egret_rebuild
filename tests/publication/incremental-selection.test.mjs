// SPDX-License-Identifier: Apache-2.0
// Real Git changes prove conservative selection across all contributor states.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as selector from '../../tools/check-incremental.mjs';
import { selectChecks } from '../../tools/check-incremental.mjs';
import { dependencyFixture, fixture, selectionFixture } from '../helpers/incremental-fixtures.mjs';
test('existing reading edits alone select documentation feedback; no change still selects full', () => {
  const f = fixture();
  try {
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
    f.put('knowledge-base/en/docs/guide.md', '# Updated\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'documentation');
    f.git('add', '.');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'documentation');
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'docs');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'documentation');
    f.put('tools/example.mjs', 'throw Error("behavior changed");\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
  } finally {
    f.close();
  }
});
test('other untracked inputs, metadata, policy, deletion and rename never reduce checks', () => {
  const f = fixture();
  try {
    f.put('README.md', '# Updated\n');
    for (const file of [
      'unknown.txt',
      'knowledge-base/en/docs/new.md',
      'source-origin.json',
      'AGENTS.md',
      'package.json',
      'pnpm-lock.yaml',
      '.github/workflows/check.yml',
      'changes/notes.md',
      'contributions/Upper.json',
      'wing/server.mjs'
    ]) {
      f.put(file, 'changed\n');
      assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full', file);
      fs.unlinkSync(path.join(f.root, file));
    }
    f.git('mv', 'knowledge-base/en/docs/guide.md', 'knowledge-base/en/docs/renamed.md');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
  } finally {
    f.close();
  }
});
test('unrelated or malformed base cannot authorize reduced checks', () => {
  const f = fixture();
  try {
    assert.throws(() => selectChecks(f.root, { base: '--all' }));
    assert.throws(() => selectChecks(f.root, { base: 'missing' }));
    f.git('switch', '--orphan', 'foreign');
    f.put('foreign', 'x');
    f.git('add', '.');
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'foreign');
    assert.throws(() => selectChecks(f.root, { base: f.base }), /ancestor/);
  } finally {
    f.close();
  }
});

test('opposing index/worktree and commit/index edits cannot cancel a risky change', () => {
  const f = fixture();
  try {
    f.put('tools/example.mjs', 'throw Error("staged behavior");\n');
    f.git('add', 'tools/example.mjs');
    f.put('tools/example.mjs', 'export {};\n');
    f.put('README.md', '# Reading edit\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'staged change');
    f.git('add', 'tools/example.mjs');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
  } finally {
    f.close();
  }
});

test('package changes propagate to reverse dependents and retain shared tests', () => {
  const f = dependencyFixture();
  try {
    for (const [name, affected, wanted] of [
      ['engine', ['engine'], ['engine', 'shared']],
      ['runtime', ['engine', 'runtime'], ['engine', 'runtime', 'shared']],
      ['project', ['project'], ['project', 'shared']]
    ]) {
      const file = 'packages/' + name + '/src/value.ts',
        original = fs.readFileSync(path.join(f.root, file));
      f.put(file, 'export const value = 2;\n');
      const p = selectChecks(f.root, { base: f.base });
      assert.equal(p.profile, 'dependency');
      assert.deepEqual(p.affectedPackages, affected);
      assert.deepEqual(
        p.selectedTests,
        wanted.map(x => 'tests/' + x + '.test.mjs')
      );
      assert.ok(p.omittedTests.length > 0);
      fs.writeFileSync(path.join(f.root, file), original);
    }
    f.put('packages/contracts/src/value.ts', 'export const value = 2;\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full', 'shared contracts affect every package');
  } finally {
    f.close();
  }
});

test('dependency feedback refuses stale ownership, test bytes and incomplete membership', () => {
  const f = dependencyFixture();
  try {
    f.put('packages/project/src/value.ts', 'export const value = 2;\n');
    f.git('update-index', '--assume-unchanged', 'tests/engine.test.mjs');
    f.put('tests/engine.test.mjs', 'throw Error("changed omitted test");\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
    f.put('tests/engine.test.mjs', 'export {};\n');
    f.git('update-index', '--no-assume-unchanged', 'tests/engine.test.mjs');
    f.put('tests/new.test.mjs', 'export {};\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
    fs.unlinkSync(path.join(f.root, 'tests/new.test.mjs'));
    f.git('update-index', '--assume-unchanged', 'packages/engine/package.json');
    f.put(
      'packages/engine/package.json',
      JSON.stringify({ name: '@egret/engine', dependencies: { '@egret/project': 'workspace:*' } })
    );
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
  } finally {
    f.close();
  }
});

test('source selection includes all Git layers and rejects configuration and new source', () => {
  const f = dependencyFixture();
  try {
    f.put('packages/engine/src/value.ts', 'export const value = 2;\n');
    f.git('add', 'packages/engine/src/value.ts');
    f.put('packages/engine/src/value.ts', 'export const value = 3;\n');
    f.put('packages/project/src/value.ts', 'export const value = 2;\n');
    let p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'dependency');
    assert.deepEqual(p.affectedPackages, ['engine', 'project']);
    assert.ok(p.changes.some(x => x.layer === 'staged'));
    assert.ok(p.changes.some(x => x.layer === 'working'));
    f.put('packages/project/src/new.ts', 'export {};\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
    fs.unlinkSync(path.join(f.root, 'packages/project/src/new.ts'));
    f.put('tsconfig.json', '{}\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
  } finally {
    f.close();
  }
});

test('dependency feedback builds current code and checks boundaries before selected behavior', () => {
  const commands = selector.feedbackCommands({ profile: 'dependency', selectedTests: ['tests/project.test.mjs'] });
  const position = name => commands.findIndex(args => args.includes(name));
  for (const name of [
    'tools/doctor.mjs',
    'tools/check-repository-hygiene.mjs',
    'tools/build.mjs',
    'tools/check-boundaries.mjs',
    'tests/project.test.mjs'
  ])
    assert.notEqual(position(name), -1, name);
  assert.ok(position('tools/build.mjs') < position('tools/check-boundaries.mjs'));
  assert.ok(position('tools/check-boundaries.mjs') < position('tests/project.test.mjs'));
  assert.equal(position('tools/test.mjs'), -1);
  assert.equal(position('tools/prepush.mjs'), -1);
  assert.equal(position('tools/check-types.mjs'), -1, 'historical type admission belongs to merge checks');
});

test('hidden worktree and sparse-index flags cannot omit another changed package', () => {
  const f = dependencyFixture();
  try {
    f.put('packages/engine/src/value.ts', 'export const value = 2;\n');
    for (const [set, unset] of [
      ['--assume-unchanged', '--no-assume-unchanged'],
      ['--skip-worktree', '--no-skip-worktree']
    ]) {
      f.git('update-index', set, 'packages/project/src/value.ts');
      f.put('packages/project/src/value.ts', 'export const value = 3;\n');
      assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
      f.git('update-index', unset, 'packages/project/src/value.ts');
    }
  } finally {
    f.close();
  }
});

test('feedback identity binds raw worktree bytes and opposing index content', () => {
  const f = dependencyFixture();
  try {
    const a = selector.feedbackIdentity(f.root);
    f.put('packages/engine/src/value.ts', 'export const value = 2;\n');
    const b = selector.feedbackIdentity(f.root);
    assert.notEqual(a, b);
    f.git('add', 'packages/engine/src/value.ts');
    const c = selector.feedbackIdentity(f.root);
    assert.notEqual(b, c);
    f.put('packages/engine/src/value.ts', 'export const value = 1;\n'.replace('\\n', '\n'));
    assert.notEqual(a, selector.feedbackIdentity(f.root));
  } finally {
    f.close();
  }
});

test('accepted runner schedule changes invalidate the earlier dependency catalog', () => {
  const f = dependencyFixture();
  try {
    f.put('tools/verify.mjs', 'throw Error("new mandatory lane");\n');
    f.git('add', 'tools/verify.mjs');
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'new gate');
    const base = f.git('rev-parse', 'HEAD');
    f.put('packages/project/src/value.ts', 'export const value = 2;\n');
    assert.equal(selectChecks(f.root, { base }).profile, 'full');
  } finally {
    f.close();
  }
});

test('unbound example-import test closures remain shared in the current catalog', () => {
  const catalog = JSON.parse(fs.readFileSync(new URL('../../tools/incremental-test-catalog.json', import.meta.url)));
  for (const name of [
    'prepared-outfit-coordinator-heldout',
    'resource-scene-session',
    'resource-scene-session-heldout'
  ]) {
    const row = catalog.tests.find(x => x.file.path === 'tests/' + name + '.test.mjs');
    assert.equal(row.packages, null, name);
  }
});

test('execution binding refuses a package change after initial selection', () => {
  const f = dependencyFixture();
  try {
    f.put('packages/project/src/value.ts', 'export const value = 2;\n');
    const plan = selectChecks(f.root, { base: f.base });
    assert.equal(typeof selector.bindFeedback, 'function');
    assert.equal(typeof selector.bindFeedback(f.root, plan), 'string');
    f.put('packages/engine/src/value.ts', 'export const value = 3;\n');
    assert.throws(() => selector.bindFeedback(f.root, plan), /selection changed/i);
  } finally {
    f.close();
  }
});

test('conservative fallback runs all behavior without recursively invoking merge admission', () => {
  const commands = selector.feedbackCommands({ profile: 'full' });
  assert.ok(commands.some(args => args.includes('tools/test.mjs')));
  for (const name of [
    'tools/prepush.mjs',
    'tools/verify.mjs',
    'tools/evidence/spritesheet-boundary.mjs',
    'tools/check-types.mjs'
  ])
    assert.ok(!commands.some(args => args.includes(name)), name);
  assert.throws(() => selector.feedbackCommands({ profile: 'unknown' }));
  assert.throws(() => selector.feedbackCommands({ profile: 'dependency', selectedTests: [] }));
});

test('documentation feedback keeps publication and read-only knowledge-base checks without compilation', () => {
  const commands = selector.feedbackCommands({ profile: 'documentation' });
  assert.ok(commands.some(args => args.includes('tools/check-publication.mjs') && args.includes('--contribution')));
  assert.ok(commands.some(args => args.includes('tools/validate-knowledge-base.mjs') && args.includes('--check-only')));
  assert.ok(!commands.some(args => args.includes('tools/build.mjs') || args.includes('tools/test.mjs')));
});

// Break caught: let a waiting entry or a declaration run every test again, or run no test that reads the entries.
test('waiting entries and declarations select only the root tests that read them', () => {
  const f = selectionFixture();
  try {
    f.put('changes/faster-checks.json', '{}\n');
    f.put('contributions/faster-checks.json', '{}\n');
    let p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.scopedTests, { 'changes/': ['tests/repository/changelog.test.mjs'], 'contributions/': [] });
    assert.deepEqual(p.selectedTests, ['tests/repository/changelog.test.mjs']);
    assert.equal(p.omittedTestCount, 5);
    // An existing reading edit beside them adds no test; the publication checks of the profile read it.
    f.put('README.md', '# Updated\n');
    f.git('add', '.');
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'entry');
    p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.selectedTests, ['tests/repository/changelog.test.mjs']);
    // A waiting entry folded away still selects its reader, and a declaration alone runs no root test.
    f.git('rm', '-q', 'changes/faster-checks.json');
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'folded');
    p = selectChecks(f.root, { base: f.git('rev-parse', 'HEAD~1') });
    assert.deepEqual([p.profile, p.selectedTests], ['selected', ['tests/repository/changelog.test.mjs']]);
    fs.unlinkSync(path.join(f.root, 'contributions/faster-checks.json'));
    p = selectChecks(f.root, { base: f.git('rev-parse', 'HEAD') });
    assert.deepEqual([p.profile, p.selectedTests, p.scopedTests], ['selected', [], { 'contributions/': [] }]);
  } finally {
    f.close();
  }
});

// Break caught: let a product change run every root test, select a test that only writes a longer name, or miss a
// test that reaches the product through a tool or a script it runs.
test('a product change selects only the root tests that read the product', () => {
  const f = selectionFixture();
  try {
    f.put('Wing/server/tool.mjs', 'export const changed = true;\n');
    f.put('Wing/tests/added.test.mjs', "import '../server/tool.mjs';\n");
    let p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.scopedTests, { 'Wing/': ['tests/cli/wing-import.test.mjs'] });
    assert.deepEqual(p.selectedTests, ['tests/cli/wing-import.test.mjs']);
    fs.unlinkSync(path.join(f.root, 'GameServer/host.mjs'));
    f.put('runtime-sdk/kit/README.md', '# Kit, changed\n');
    f.put('Bones/README.md', '# Bones, changed\n');
    p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.scopedTests, {
      'Bones/': [],
      'GameServer/': ['tests/native/spawned.test.mjs'],
      'Wing/': ['tests/cli/wing-import.test.mjs'],
      'runtime-sdk/': ['tests/cli/via-tool.test.mjs']
    });
    for (const file of ['tests/display/plain.test.mjs', 'tests/display/decoy.test.mjs'])
      assert.ok(!p.selectedTests.includes(file), file);
    assert.equal(p.omittedTestCount, 3);
    // A change to the tool that names a product is a tool change.
    f.put('tools/bridge.mjs', "export const kit = 'runtime-sdk/kit';\n");
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
  } finally {
    f.close();
  }
});

// Break caught: let a new test run every test, run without itself, or let a new helper or a non-runner test ride along.
test('a new behavior test selects itself beside the rest of the selection', () => {
  const f = selectionFixture();
  try {
    f.put('tests/display/added.test.mjs', 'export {};\n');
    let p = selectChecks(f.root, { base: f.base });
    assert.deepEqual([p.profile, p.scopedTests], ['selected', { 'new tests': ['tests/display/added.test.mjs'] }]);
    f.git('add', '.');
    f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'new test');
    f.put('tests/display/added.test.mjs', 'export const edited = true;\n');
    f.put('Wing/server/tool.mjs', 'export const changed = true;\n');
    f.put('knowledge-base/en/docs/guide.md', '# Guide, changed\n');
    p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.selectedTests, ['tests/cli/wing-import.test.mjs', 'tests/display/added.test.mjs']);
    assert.ok(p.changes.some(row => row.layer === 'committed' && row.status === 'A'));
    assert.ok(p.changes.some(row => row.layer === 'working' && row.status === 'M'));
    // An existing test that changes, a test the runner does not list and a new helper still select every test.
    for (const file of [
      'tests/display/plain.test.mjs',
      'tests/publication/added.test.mjs',
      'tests/helpers/added.mjs',
      'tests/added.test.mjs'
    ]) {
      const existing = fs.existsSync(path.join(f.root, file)) && fs.readFileSync(path.join(f.root, file));
      f.put(file, 'export const other = true;\n');
      assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full', file);
      if (existing) fs.writeFileSync(path.join(f.root, file), existing);
      else fs.unlinkSync(path.join(f.root, file));
    }
  } finally {
    f.close();
  }
});

// Break caught: reduce the selection when the runner cannot list the tests or no longer lists a named reader.
test('selection outside the packages needs the runner list and the named readers', () => {
  const f = fixture();
  try {
    for (const file of ['Wing/server/tool.mjs', 'changes/faster-checks.json', 'tests/cli/added.test.mjs']) {
      f.put(file, 'export {};\n');
      const p = selectChecks(f.root, { base: f.base });
      assert.equal(p.profile, 'full', file);
      assert.match(p.reasons.join('\n'), /Test selection unavailable: Cannot list the behavior tests/, file);
      fs.unlinkSync(path.join(f.root, file));
    }
  } finally {
    f.close();
  }
  const g = selectionFixture();
  try {
    g.git('rm', '-q', 'tests/repository/changelog.test.mjs');
    g.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'moved');
    g.put('changes/faster-checks.json', '{}\n');
    const p = selectChecks(g.root, { base: g.git('rev-parse', 'HEAD') });
    assert.equal(p.profile, 'full');
    assert.match(p.reasons[0], /changelog\.test\.mjs, which reads changes\/, is not a behavior test/);
  } finally {
    g.close();
  }
});

test('selected feedback builds only for the tests it runs and keeps the publication checks', () => {
  const commands = selector.feedbackCommands({ profile: 'selected', selectedTests: ['tests/cli/a.test.mjs'] });
  const position = name => commands.findIndex(args => args.includes(name));
  for (const name of [
    'tools/doctor.mjs',
    'tools/check-repository-hygiene.mjs',
    'tools/build.mjs',
    'tests/cli/a.test.mjs',
    'tools/check-publication.mjs',
    'tools/validate-knowledge-base.mjs'
  ])
    assert.notEqual(position(name), -1, name);
  assert.ok(position('tools/build.mjs') < position('tests/cli/a.test.mjs'));
  for (const name of ['tools/test.mjs', 'tools/prepush.mjs', 'tools/verify.mjs', 'examples/headless.mjs'])
    assert.equal(position(name), -1, name);
  const none = selector.feedbackCommands({ profile: 'selected', selectedTests: [] });
  assert.ok(!none.some(args => args.includes('tools/build.mjs') || args.includes('--test')));
  assert.ok(none.some(args => args.includes('tools/check-publication.mjs')));
  assert.throws(() => selector.feedbackCommands({ profile: 'selected' }));
});

test('execution binding refuses a product change after a selected plan', () => {
  const f = selectionFixture();
  try {
    f.put('changes/faster-checks.json', '{}\n');
    const plan = selectChecks(f.root, { base: f.base });
    assert.equal(plan.profile, 'selected');
    assert.equal(typeof selector.bindFeedback(f.root, plan), 'string');
    f.put('Wing/server/tool.mjs', 'export const changed = true;\n');
    assert.throws(() => selector.bindFeedback(f.root, plan), /selection changed/i);
  } finally {
    f.close();
  }
});
