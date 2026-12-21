// SPDX-License-Identifier: Apache-2.0
// Real Git changes prove conservative selection across all contributor states: package sources select by the import
// graph computed at run time, tests, helpers and tools by the tests that reach them, and the rest selects every test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as selector from '../../tools/check-incremental.mjs';
import { selectChecks } from '../../tools/check-incremental.mjs';
import { affectedSources, sourceGraph } from '../../tools/incremental-dependencies.mjs';
import { fixture, graphFixture, selectionFixture } from '../helpers/incremental-fixtures.mjs';

const repository = path.resolve(import.meta.dirname, '..', '..');
const commit = (f, message) =>
  f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message);
// Changes a file for the length of one check and puts back what was there.
function edited(f, file, text, check) {
  const full = path.join(f.root, file);
  const original = fs.existsSync(full) ? fs.readFileSync(full) : null;
  f.put(file, text);
  try {
    check();
  } finally {
    if (original) fs.writeFileSync(full, original);
    else fs.unlinkSync(full);
  }
}

test('existing reading edits alone select documentation feedback; no change still selects full', () => {
  const f = fixture();
  try {
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
    f.put('knowledge-base/en/docs/guide.md', '# Updated\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'documentation');
    f.git('add', '.');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'documentation');
    commit(f, 'docs');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'documentation');
    f.put('tools/example.mjs', 'throw Error("behavior changed");\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
  } finally {
    f.close();
  }
});

// Break caught: let configuration, the lockfile, CI, a new reading file or a path no test reaches run fewer tests.
test('configuration, metadata, new reading files, renames and unreached paths select every test', () => {
  const f = graphFixture();
  try {
    f.put('README.md', '# Updated\n');
    for (const [file, reason] of [
      ['unknown.txt', /no test reaches it/],
      ['knowledge-base/en/docs/new.md', /\? requires full checks/],
      ['source-origin.json', /no test reaches it/],
      ['AGENTS.md', /no test reaches it/],
      ['package.json', /a package manifest/],
      ['packages/engine/package.json', /a package manifest/],
      ['tsconfig.json', /a TypeScript configuration/],
      ['packages/engine/tsconfig.web.json', /a TypeScript configuration/],
      ['pnpm-lock.yaml', /the lockfile or workspace/],
      ['.github/workflows/check.yml', /CI configuration/],
      ['changes/notes.md', /no test reaches it/],
      ['contributions/Upper.json', /no test reaches it/],
      ['wing/server.mjs', /no test reaches it/]
    ])
      edited(f, file, 'changed\n', () => {
        const p = selectChecks(f.root, { base: f.base });
        assert.equal(p.profile, 'full', file);
        assert.match(p.reasons.join('\n'), reason, file);
      });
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
    commit(f, 'foreign');
    assert.throws(() => selectChecks(f.root, { base: f.base }), /ancestor/);
  } finally {
    f.close();
  }
});

test('opposing index/worktree and commit/index edits cannot cancel a risky change', () => {
  const f = graphFixture();
  try {
    f.put('tools/example.mjs', 'throw Error("staged behavior");\n');
    f.git('add', 'tools/example.mjs');
    f.put('tools/example.mjs', 'export {};\n');
    f.put('README.md', '# Reading edit\n');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
    commit(f, 'staged change');
    f.git('add', 'tools/example.mjs');
    assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
  } finally {
    f.close();
  }
});

// Break caught: select every test for a module few tests reach, miss a test that reaches it through an entry, an
// output path or a #import, or leave out a test whose use of the packages cannot be seen.
test('a leaf engine module selects only the tests that reach it, beside the shared tests', () => {
  const f = graphFixture();
  try {
    edited(f, 'packages/engine/src/video.ts', 'export const video = 2;\n', () => {
      const p = selectChecks(f.root, { base: f.base });
      assert.equal(p.profile, 'dependency');
      assert.deepEqual(p.changedSources, ['packages/engine/src/video.ts']);
      assert.deepEqual(p.affectedEntries, ['@egret/engine/video']);
      assert.deepEqual(p.selectedTests, ['tests/media/video.test.mjs', 'tests/repository/entries.test.mjs']);
      assert.deepEqual(p.sharedTests, {
        'tests/repository/entries.test.mjs': 'imports with a computed specifier (tests/repository/entries.test.mjs)'
      });
      assert.deepEqual([p.testCount, p.omittedTestCount], [7, 5]);
    });
    edited(f, 'packages/engine/src/input.ts', 'export const input = 2;\n', () => {
      const p = selectChecks(f.root, { base: f.base });
      assert.deepEqual(p.affectedEntries, ['@egret/engine/web']);
      assert.deepEqual(p.selectedTests, ['tests/repository/entries.test.mjs', 'tests/web/host.test.mjs']);
    });
  } finally {
    f.close();
  }
});

// Break caught: stop the reverse closure at a package boundary, or select a test that reaches none of it.
test('a contracts change reaches every package and nearly every test', () => {
  const f = graphFixture();
  try {
    f.put('packages/contracts/src/value.ts', 'export const value = 2;\n');
    const p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'dependency');
    assert.deepEqual(p.affectedPackages, ['contracts', 'engine', 'project', 'runtime']);
    assert.deepEqual(p.affectedEntries, [
      '@egret/contracts',
      '@egret/engine',
      '@egret/engine/web',
      '@egret/project',
      '@egret/runtime'
    ]);
    assert.deepEqual(p.selectedTests, [
      'tests/display/stage.test.mjs',
      'tests/project/project.test.mjs',
      'tests/repository/entries.test.mjs',
      'tests/time/clock.test.mjs',
      'tests/web/host.test.mjs'
    ]);
    assert.equal(p.omittedTestCount, 2);
  } finally {
    f.close();
  }
});

// Break caught: let a helper or a test edit run every test, or run without the tests that import it.
test('a helper or a test selects the tests that reach it, itself included', () => {
  const f = graphFixture();
  try {
    f.put('tests/helpers/clock.mjs', "import { clock } from '@egret/runtime';\nexport const ticks = clock + 1;\n");
    let p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.scopedTests, { 'tests/helpers/clock.mjs': ['tests/time/clock.test.mjs'] });
    assert.deepEqual([p.selectedTests, p.omittedTestCount], [['tests/time/clock.test.mjs'], 6]);
    f.put('tests/display/stage.test.mjs', "import { stage } from '@egret/engine';\nexport const edited = stage;\n");
    p = selectChecks(f.root, { base: f.base });
    assert.deepEqual(p.scopedTests['tests/display/stage.test.mjs'], ['tests/display/stage.test.mjs']);
    assert.deepEqual(p.selectedTests, ['tests/display/stage.test.mjs', 'tests/time/clock.test.mjs']);
    // Beside a package change, the tests they select join the package selection.
    f.put('packages/engine/src/video.ts', 'export const video = 2;\n');
    p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'dependency');
    assert.deepEqual(p.selectedTests, [
      'tests/display/stage.test.mjs',
      'tests/media/video.test.mjs',
      'tests/repository/entries.test.mjs',
      'tests/time/clock.test.mjs'
    ]);
  } finally {
    f.close();
  }
});

// Break caught: follow the paths a ledger lists, so that a test reaching it reaches every file it names, lose the files
// it lists, or leave unfollowed a file that a ledger lists before a module names it.
test('a JSON file is data: the paths it lists are reached, and not followed further', () => {
  const f = graphFixture();
  try {
    for (const [file, text] of [
      ['tests/repository/ledger.test.mjs', "export const ledger = 'tools/ledger.json';\n"],
      ['tools/ledger.json', '{ "tool": "tools/listed.mjs" }\n'],
      ['tools/listed.mjs', "export const helper = 'tests/helpers/listed.mjs';\n"],
      ['tests/helpers/listed.mjs', 'export {};\n']
    ])
      f.put(file, text);
    f.git('add', '.');
    commit(f, 'ledger');
    const base = f.git('rev-parse', 'HEAD');
    edited(f, 'tools/listed.mjs', "export const helper = 'tests/helpers/listed.mjs'; // Changed.\n", () => {
      const p = selectChecks(f.root, { base });
      assert.deepEqual([p.profile, p.selectedTests], ['selected', ['tests/repository/ledger.test.mjs']]);
    });
    edited(f, 'tests/helpers/listed.mjs', 'export const changed = true;\n', () => {
      const p = selectChecks(f.root, { base });
      assert.equal(p.profile, 'full');
      assert.match(p.reasons[0], /tests\/helpers\/listed\.mjs: no test reaches it/);
    });
    // A test that reaches the ledger first and then a module naming the same tool follows the tool.
    f.put(
      'tests/repository/both.test.mjs',
      "import '../helpers/via.mjs';\nexport const ledger = 'tools/ledger.json';\n"
    );
    f.put('tests/helpers/via.mjs', "export const tool = 'tools/listed.mjs';\n");
    f.git('add', '.');
    commit(f, 'both');
    f.put('tests/helpers/listed.mjs', 'export const changed = true;\n');
    const p = selectChecks(f.root, { base: f.git('rev-parse', 'HEAD') });
    assert.deepEqual(
      [p.profile, p.scopedTests],
      ['selected', { 'tests/helpers/listed.mjs': ['tests/repository/both.test.mjs'] }]
    );
  } finally {
    f.close();
  }
});

// Break caught: treat as seen a test that installs hooks, computes an import or a package path, or runs Node on the
// packages or on a tool that finds them, itself or in a file of the tests it imports or names; or share a test that
// only names such a tool, imports a tool that lists such a file, or runs Node without reaching the packages.
test('a test whose use of the packages cannot be seen is shared, and says why', () => {
  const f = graphFixture();
  try {
    for (const [file, text] of [
      ['tests/repository/hooks.test.mjs', "import { registerHooks } from 'node:module';\nregisterHooks({});\n"],
      [
        'tests/repository/sources.test.mjs',
        "import path from 'node:path';\nexport const folder = path.join('packages', 'engine', 'src');\n"
      ],
      [
        'tests/repository/child.test.mjs',
        "import { spawnSync } from 'node:child_process';\nimport '@egret/engine';\nspawnSync(process.execPath, ['-e', '0']);\n"
      ],
      [
        'tests/repository/git.test.mjs',
        "import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, ['-e', '0']);\n"
      ],
      ['tests/repository/loads.test.mjs', "import '../helpers/load.mjs';\n"],
      ['tests/repository/script.test.mjs', "export const script = new URL('./script.mjs', import.meta.url);\n"],
      ['tests/repository/script.mjs', 'export const load = name => import(name);\n'],
      ['tests/repository/lists.test.mjs', "import '../../tools/lists.mjs';\n"],
      [
        'tests/repository/walks.test.mjs',
        "import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, ['tools/walk.mjs']);\n"
      ],
      ['tools/walk.mjs', "import fs from 'node:fs';\nexport const names = fs.readdirSync('packages');\n"],
      ['tools/lists.mjs', "export const scripts = ['tests/repository/script.mjs'];\n"],
      ['tests/helpers/load.mjs', 'export const load = name => import(name);\n'],
      ['tests/repository/mention.test.mjs', "export const tool = 'tools/loader.mjs';\n"],
      ['tools/loader.mjs', 'export const load = name => import(name);\n']
    ])
      f.put(file, text);
    f.git('add', '.');
    commit(f, 'more tests');
    f.put('packages/engine/src/video.ts', 'export const video = 2;\n');
    const p = selectChecks(f.root, { base: f.git('rev-parse', 'HEAD') });
    assert.deepEqual(p.sharedTests, {
      'tests/repository/child.test.mjs': 'runs Node in a subprocess or worker (tests/repository/child.test.mjs)',
      'tests/repository/entries.test.mjs': 'imports with a computed specifier (tests/repository/entries.test.mjs)',
      'tests/repository/hooks.test.mjs': 'installs loader hooks (tests/repository/hooks.test.mjs)',
      'tests/repository/loads.test.mjs': 'imports with a computed specifier (tests/helpers/load.mjs)',
      'tests/repository/script.test.mjs': 'imports with a computed specifier (tests/repository/script.mjs)',
      'tests/repository/sources.test.mjs':
        'reads the packages through a computed path (tests/repository/sources.test.mjs)',
      'tests/repository/walks.test.mjs': 'runs Node in a subprocess or worker (tests/repository/walks.test.mjs)'
    });
    assert.deepEqual(p.selectedTests, ['tests/media/video.test.mjs', ...Object.keys(p.sharedTests)].sort());
  } finally {
    f.close();
  }
});

// Break caught: run fewer tests when the graph cannot be built, a source is deleted or no test reaches a change.
test('an unresolved import, a deleted source and a source no test reaches select every test', () => {
  const f = graphFixture();
  try {
    edited(
      f,
      'packages/engine/src/stage.ts',
      "import { gone } from './missing.js';\nexport const stage = gone;\n",
      () => {
        const p = selectChecks(f.root, { base: f.base });
        assert.equal(p.profile, 'full');
        assert.match(p.reasons[0], /Cannot resolve \.\/missing\.js from packages\/engine\/src\/stage\.ts/);
      }
    );
    fs.unlinkSync(path.join(f.root, 'packages/engine/src/video.ts'));
    assert.match(selectChecks(f.root, { base: f.base }).reasons.join('\n'), /video\.ts: a deleted package source/);
    f.git('checkout', '--', 'packages/engine/src/video.ts');
    // A new source that nothing imports runs the shared tests alone; with none shared, it runs every test.
    f.put('packages/project/src/added.ts', 'export const added = 1;\n');
    let p = selectChecks(f.root, { base: f.base });
    assert.deepEqual([p.profile, p.selectedTests], ['dependency', ['tests/repository/entries.test.mjs']]);
    f.git('rm', '-q', 'tests/repository/entries.test.mjs');
    commit(f, 'no shared test');
    p = selectChecks(f.root, { base: f.git('rev-parse', 'HEAD') });
    assert.equal(p.profile, 'full');
    assert.match(p.reasons[0], /No test reaches the changed package sources/);
  } finally {
    f.close();
  }
});

// Break caught: select from a list or a build that the change itself alters.
test('the build, what it runs, and the test runner select every test', () => {
  const f = graphFixture();
  try {
    for (const [file, reason] of [
      ['tools/build.mjs', /the build reaches it/],
      ['tools/generate.mjs', /the build reaches it/],
      ['tools/test.mjs', /the test runner reaches it/],
      ['tools/lib/evidence-lane.mjs', /the test runner reaches it/]
    ])
      edited(f, file, fs.readFileSync(path.join(f.root, file), 'utf8') + '// Changed.\n', () => {
        const p = selectChecks(f.root, { base: f.base });
        assert.equal(p.profile, 'full', file);
        assert.match(p.reasons.join('\n'), reason, file);
      });
  } finally {
    f.close();
  }
});

test('source selection includes all Git layers', () => {
  const f = graphFixture();
  try {
    f.put('packages/engine/src/video.ts', 'export const video = 2;\n');
    f.git('add', 'packages/engine/src/video.ts');
    f.put('packages/engine/src/video.ts', 'export const video = 3;\n');
    f.put('packages/project/src/index.ts', "import { value } from '@egret/contracts';\nexport const project = 2;\n");
    const p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'dependency');
    assert.deepEqual(p.changedSources, ['packages/engine/src/video.ts', 'packages/project/src/index.ts']);
    assert.deepEqual(p.changedPackages, ['engine', 'project']);
    assert.ok(p.changes.some(x => x.layer === 'staged'));
    assert.ok(p.changes.some(x => x.layer === 'working'));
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
  const f = graphFixture();
  try {
    f.put('packages/engine/src/video.ts', 'export const video = 2;\n');
    for (const [set, unset] of [
      ['--assume-unchanged', '--no-assume-unchanged'],
      ['--skip-worktree', '--no-skip-worktree']
    ]) {
      f.git('update-index', set, 'packages/project/src/index.ts');
      f.put('packages/project/src/index.ts', 'export const project = 3;\n');
      assert.equal(selectChecks(f.root, { base: f.base }).profile, 'full');
      f.git('update-index', unset, 'packages/project/src/index.ts');
    }
  } finally {
    f.close();
  }
});

test('feedback identity binds raw worktree bytes and opposing index content', () => {
  const f = graphFixture();
  try {
    const file = 'packages/engine/src/video.ts';
    const original = fs.readFileSync(path.join(f.root, file));
    const a = selector.feedbackIdentity(f.root);
    f.put(file, 'export const video = 2;\n');
    const b = selector.feedbackIdentity(f.root);
    assert.notEqual(a, b);
    f.git('add', file);
    const c = selector.feedbackIdentity(f.root);
    assert.notEqual(b, c);
    fs.writeFileSync(path.join(f.root, file), original);
    assert.notEqual(a, selector.feedbackIdentity(f.root));
  } finally {
    f.close();
  }
});

test('execution binding refuses a package change after initial selection', () => {
  const f = graphFixture();
  try {
    f.put('packages/engine/src/video.ts', 'export const video = 2;\n');
    const plan = selectChecks(f.root, { base: f.base });
    assert.equal(typeof selector.bindFeedback(f.root, plan), 'string');
    f.put('packages/project/src/index.ts', 'export const project = 3;\n');
    assert.throws(() => selector.bindFeedback(f.root, plan), /selection changed/i);
  } finally {
    f.close();
  }
});

// Break caught: let the graph of this repository fail on its own sources, so that every package edit runs every test.
test("the repository's own source graph resolves every import and every package entry", () => {
  const graph = sourceGraph(repository);
  assert.ok(graph.sources.size > 100);
  for (const item of graph.layout) {
    assert.ok(item.builds.length, item.name);
    for (const key of Object.keys(item.exports))
      assert.ok(graph.entries.has(item.name + key.slice(1)), item.name + key);
  }
  const contracts = affectedSources(graph, [graph.entries.get('@egret/contracts')]);
  for (const entry of ['@egret/runtime', '@egret/engine', '@egret/project'])
    assert.ok(contracts.has(graph.entries.get(entry)), entry);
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
    assert.deepEqual(p.scopedTests, {
      'changes/': ['tests/repository/agent-names.test.mjs', 'tests/repository/changelog.test.mjs'],
      'contributions/': []
    });
    assert.deepEqual(p.selectedTests, ['tests/repository/agent-names.test.mjs', 'tests/repository/changelog.test.mjs']);
    assert.deepEqual([p.testCount, p.omittedTestCount], [8, 6]);
    // An existing reading edit beside them adds no test; the publication checks of the profile read it.
    f.put('README.md', '# Updated\n');
    f.git('add', '.');
    commit(f, 'entry');
    p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.selectedTests, ['tests/repository/agent-names.test.mjs', 'tests/repository/changelog.test.mjs']);
    // A waiting entry folded away still selects its reader, and a declaration alone runs no root test.
    f.git('rm', '-q', 'changes/faster-checks.json');
    commit(f, 'folded');
    p = selectChecks(f.root, { base: f.git('rev-parse', 'HEAD~1') });
    assert.deepEqual(
      [p.profile, p.selectedTests],
      ['selected', ['tests/repository/agent-names.test.mjs', 'tests/repository/changelog.test.mjs']]
    );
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
    const wing = ['tests/cli/wing-import.test.mjs', 'tests/publication/repository.test.mjs'];
    assert.deepEqual(p.scopedTests, { 'Wing/': wing });
    assert.deepEqual(p.selectedTests, wing);
    fs.unlinkSync(path.join(f.root, 'GameServer/host.mjs'));
    f.put('runtime-sdk/kit/README.md', '# Kit, changed\n');
    f.put('Bones/README.md', '# Bones, changed\n');
    p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.scopedTests, {
      'Bones/': [],
      'GameServer/': ['tests/native/spawned.test.mjs'],
      'Wing/': wing,
      'runtime-sdk/': ['tests/cli/via-tool.test.mjs']
    });
    for (const file of ['tests/display/plain.test.mjs', 'tests/display/decoy.test.mjs'])
      assert.ok(!p.selectedTests.includes(file), file);
    assert.equal(p.omittedTestCount, 4);
    // A change to the tool that names a product selects the tests that reach the tool.
    f.put('tools/bridge.mjs', "export const kit = 'runtime-sdk/kit';\n");
    p = selectChecks(f.root, { base: f.base });
    assert.deepEqual([p.profile, p.scopedTests['tools/bridge.mjs']], ['selected', ['tests/cli/via-tool.test.mjs']]);
  } finally {
    f.close();
  }
});

// Break caught: count as a product's reader a test that reaches only a ledger listing a file that names the product,
// or miss one that reaches a product file the ledger lists, or that a module names after the ledger lists it.
test('a JSON file names the product files it lists, and the files it lists are not followed further', () => {
  const f = selectionFixture();
  try {
    for (const [file, text] of [
      ['tests/repository/ledger.test.mjs', "export const ledger = 'tools/ledger.json';\n"],
      ['tests/repository/both.test.mjs', "import '../../tools/via.mjs';\nexport const ledger = 'tools/ledger.json';\n"],
      ['tools/ledger.json', '{ "files": ["GameServer/host.mjs", "tools/names-wing.mjs"] }\n'],
      ['tools/via.mjs', "export const tool = 'tools/names-wing.mjs';\n"],
      ['tools/names-wing.mjs', "export const folder = 'Wing/server';\n"]
    ])
      f.put(file, text);
    f.git('add', '.');
    commit(f, 'ledger');
    const base = f.git('rev-parse', 'HEAD');
    f.put('Wing/server/tool.mjs', 'export const changed = true;\n');
    f.put('GameServer/host.mjs', 'export const changed = true;\n');
    const p = selectChecks(f.root, { base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.scopedTests, {
      'GameServer/': [
        'tests/native/spawned.test.mjs',
        'tests/repository/both.test.mjs',
        'tests/repository/ledger.test.mjs'
      ],
      'Wing/': [
        'tests/cli/wing-import.test.mjs',
        'tests/publication/repository.test.mjs',
        'tests/repository/both.test.mjs'
      ]
    });
  } finally {
    f.close();
  }
});

// Break caught: let a new or changed test run every test or run without itself, or let a file no test reaches, or a
// test the runner does not list, select fewer than every test.
test('a new or changed test selects itself, and a file no test reaches selects every test', () => {
  const f = selectionFixture();
  try {
    f.put('tests/display/added.test.mjs', 'export {};\n');
    let p = selectChecks(f.root, { base: f.base });
    assert.deepEqual(
      [p.profile, p.scopedTests],
      ['selected', { 'tests/display/added.test.mjs': ['tests/display/added.test.mjs'] }]
    );
    f.git('add', '.');
    commit(f, 'new test');
    f.put('tests/display/added.test.mjs', 'export const edited = true;\n');
    f.put('Wing/server/tool.mjs', 'export const changed = true;\n');
    f.put('knowledge-base/en/docs/guide.md', '# Guide, changed\n');
    p = selectChecks(f.root, { base: f.base });
    assert.equal(p.profile, 'selected');
    assert.deepEqual(p.selectedTests, [
      'tests/cli/wing-import.test.mjs',
      'tests/display/added.test.mjs',
      'tests/publication/repository.test.mjs'
    ]);
    assert.ok(p.changes.some(row => row.layer === 'committed' && row.status === 'A'));
    assert.ok(p.changes.some(row => row.layer === 'working' && row.status === 'M'));
    for (const file of ['tests/display/plain.test.mjs', 'tests/publication/added.test.mjs'])
      edited(f, file, 'export const other = true;\n', () => {
        assert.deepEqual(selectChecks(f.root, { base: f.base }).scopedTests[file], [file]);
      });
    for (const file of ['tests/helpers/added.mjs', 'tests/added.test.mjs'])
      edited(f, file, 'export const other = true;\n', () => {
        const q = selectChecks(f.root, { base: f.base });
        assert.equal(q.profile, 'full', file);
        assert.match(q.reasons.join('\n'), /no test reaches it/, file);
      });
  } finally {
    f.close();
  }
});

// Break caught: reduce the selection when the runner cannot list the tests or no longer lists a named reader.
test('selection needs the runner list and the named readers', () => {
  const f = fixture();
  try {
    for (const file of ['Wing/server/tool.mjs', 'changes/faster-checks.json', 'tests/cli/added.test.mjs'])
      edited(f, file, 'export {};\n', () => {
        const p = selectChecks(f.root, { base: f.base });
        assert.equal(p.profile, 'full', file);
        assert.match(p.reasons.join('\n'), /Test selection unavailable: Cannot list the behavior tests/, file);
      });
  } finally {
    f.close();
  }
  const g = selectionFixture();
  try {
    g.git('rm', '-q', 'tests/repository/changelog.test.mjs');
    commit(g, 'moved');
    g.put('changes/faster-checks.json', '{}\n');
    const p = selectChecks(g.root, { base: g.git('rev-parse', 'HEAD') });
    assert.equal(p.profile, 'full');
    assert.match(p.reasons[0], /changelog\.test\.mjs, which reads changes\/, is not a listed test/);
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
