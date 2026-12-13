// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalTextBytes, logicalPath } from '../../tools/lib/file-identity.mjs';
import { harvestPolish } from '../../tools/harvest-polish.mjs';

function fixture(t, source = 'games') {
  const clone = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'egret-polish-'));
  t.after(() => fs.rmSync(clone, { recursive: true, force: true }));
  const env = { ...process.env };
  // A parent Git hook may export its own repository paths into this process.
  for (const key of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_NAMESPACE',
    'GIT_PREFIX',
    'GIT_SHALLOW_FILE'
  ])
    delete env[key];
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-C',
        clone,
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        '-c',
        'commit.gpgSign=false',
        ...args
      ],
      { env, encoding: 'utf8' }
    ).trim();
  git('init', '-q');
  const write = (file, text) => {
    const target = path.join(clone, logicalPath(file));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, canonicalTextBytes(text));
  };
  const commit = subject => {
    git('add', '.');
    git('commit', '-qm', subject);
    return git('rev-parse', 'HEAD');
  };
  const root = id => (source === 'wing' ? 'Wing/games/' + id : id);
  const edit = (id, value) => write(root(id) + '/src/input.ts', 'export const value = ' + value);
  const init = id => {
    write(root(id) + (source === 'wing' ? '/wing.game.json' : '/vendor/SOURCE.md'), '{}');
    edit(id, 0);
  };
  init('north');
  init('south');
  const from = commit('Initial templates');
  const run = (options = {}) => harvestPolish({ clone, source, from, to: 'HEAD', cards: [], ...options });
  return { clone, git, edit, init, commit, write, run, from };
}

const regression = "test('never lose the contact', () => {\n  assert.equal(read(), 1);\n});";

test('rank independent repairs first, count a shared change once and return anchors without project text', t => {
  const f = fixture(t);
  const testPath = 'north/test/input.test.mjs';
  f.edit('north', 1);
  f.write(testPath, regression);
  const first = f.commit('修复摇杆失效 private-message');
  f.edit('south', 2);
  f.write('south/tests/input.test.ts', regression.replace('  assert', '  const n = 1; assert'));
  f.commit('Fix touch after release');
  for (const id of ['north', 'south']) {
    f.edit(id, 3);
    f.write(id + '/test/save.test.mjs', "test('storage failed', () => {\n  assert.ok(saved);\n});");
  }
  const last = f.commit('Fix save after retry');
  f.write('north/src/input.ts', 'throw new Error("uncommitted failure");');
  const before = f.git('status', '--porcelain');
  const result = f.run();
  assert.equal(result.scanned, 3);
  assert.equal(result.privateReview, true);
  assert.equal(result.autoPublish, false);
  assert.equal(result.testsExecuted, false);
  const [contact, save] = result.review;
  assert.equal(contact.topic, 'contact');
  assert.equal(contact.repeated, true);
  assert.deepEqual(contact.games, ['north', 'south']);
  assert.equal(save.repeated, false);
  assert.equal(save.changes.length, 1);
  assert.equal(save.changes[0].entries.length, 2);
  const { edits, tests } = contact.changes.find(c => c.commit === first).entries[0];
  assert.deepEqual(tests, [
    { path: testPath, line: 1, assertion: 2, blob: f.git('rev-parse', first + ':' + testPath) }
  ]);
  assert.equal(edits[0].before, f.git('rev-parse', f.from + ':north/src/input.ts'));
  assert.equal(edits[0].line, 1);
  for (const text of ['private-message', 'never lose the contact', 'assert.equal', 'export const', f.clone])
    assert.ok(!JSON.stringify(result).includes(text));
  const script = fileURLToPath(new URL('../../tools/harvest-polish.mjs', import.meta.url));
  const cli = execFileSync(process.execPath, [script, '--games', f.clone, '--from', f.from, '--to', last], {
    encoding: 'utf8'
  });
  assert.deepEqual(JSON.parse(cli), result);
  const runWith = (base, extra = [], input = '') =>
    execFileSync(process.execPath, [script, '--games', f.clone, '--from', base, '--to', last, ...extra], {
      encoding: 'utf8',
      input,
      stdio: ['pipe', 'pipe', 'pipe']
    });
  const summary = runWith(f.from, ['--summary']);
  assert.match(summary, /3 candidates/);
  assert.match(summary, /contact/);
  for (const value of [
    'north',
    'south',
    'private-message',
    'input.ts',
    'assert.equal',
    'never lose the contact',
    f.clone
  ])
    assert.ok(!summary.includes(value));
  const next = JSON.parse(runWith('-', [], cli));
  assert.equal(next.base, last);
  assert.equal(next.scanned, 0);
  assert.deepEqual(next.review, []);
  assert.throws(() => runWith('-', [], JSON.stringify({ ...result, repo: 'cnedwin/Egret_rebuild' })));
  assert.throws(() => runWith('-', [], JSON.stringify({ ...result, tip: 'HEAD' })));
  assert.equal(f.git('status', '--porcelain'), before);
  assert.deepEqual(f.run({ from: last }).review, []);
  assert.throws(() => f.run({ from: last, to: first }));
  assert.throws(() => f.run({ to: '--help' }));
});

test('deduplicate an exact existing regression even after a move within its file, keeping a second case', t => {
  const f = fixture(t);
  const file = 'north/test/input.test.mjs';
  f.edit('north', 1);
  f.write(file, regression + "\ntest('also cancel', () => {\n  check(ok);\n});");
  const fix = f.commit('Fix pointer cancellation');
  f.write(file, '// moved\n' + f.git('show', fix + ':' + file));
  const later = f.commit('Refresh reference');
  const evidence = { repo: 'cnedwin/PortedGamesEgret', path: file, line: 2, commit: later };
  const result = f.run({
    cards: [
      { id: 'prior', evidence: [evidence] },
      { id: 'foreign', evidence: [{ ...evidence, repo: 'cnedwin/Egret_rebuild' }] },
      { id: 'wrong-case', evidence: [{ ...evidence, path: 'North/test/input.test.mjs' }] }
    ]
  });
  assert.equal(result.scanned, 1);
  assert.equal(result.covered.length, 1);
  assert.deepEqual(result.covered[0].cards, ['prior']);
  assert.equal(result.covered[0].commit, fix);
  assert.deepEqual(
    result.review[0].changes[0].entries[0].tests.map(a => a.line),
    [4]
  );
});

test('a Wing shared test requires an explicit template reference in the same added case', t => {
  const f = fixture(t, 'wing');
  f.edit('north', 1);
  f.edit('south', 1);
  f.write(
    'Wing/tests/models.test.mjs',
    "test('a figure is sound', () => {\n  const dir = path.join(root, 'games', 'north', 'src');\n  assert.ok(dir);\n});\n" +
      "test('unrelated', () => {\n  assert.ok(true);\n});"
  );
  f.commit('Make a model whole again');
  f.edit('south', 2);
  f.write(
    'Wing/games/south/tests/state.test.ts',
    "test('写盘失败不能退场', () => {\n  assert.equal(exit(), false);\n});"
  );
  f.commit('记录结算结果');
  const result = f.run();
  assert.equal(result.review.length, 2);
  const model = result.review.find(r => r.topic === 'model');
  assert.deepEqual(model.games, ['north']);
  assert.equal(model.changes[0].entries[0].tests[0].assertion, 3);
  assert.equal(result.review.find(r => r.topic === 'save').changes[0].signal, 'symptom');
});

test('ignore new projects, unrelated tests, comments, private paths and ordinary additions', t => {
  const f = fixture(t);
  f.init('new');
  f.write('new/tests/a.test.ts', regression);
  f.commit('Fix a new game');
  f.edit('north', 1);
  f.write('south/test/n.test.mjs', regression);
  f.write('north/test/private/n.test.mjs', regression);
  f.write('north/test/a.test.mjs', "// assert.fail('not a test');\ntest('empty', () => {});");
  f.write('north/test/unused.test.mjs', "/*\nassert.fail();\n*/\ntest.skip('unused', () => {\n  assert.ok(true);\n});");
  f.commit('Fix something without a check');
  f.edit('south', 2);
  f.write('south/test/new.test.mjs', regression.replace('never lose the contact', 'missing contact'));
  f.commit('Add a second mode');
  f.edit('north', 3);
  f.write('north/test/extra.test.mjs', "test('a new count', () => {\n  assert.equal(n, 4);\n});");
  f.commit('Count characters');
  const result = f.run();
  assert.deepEqual(result.review, []);
  assert.deepEqual(result.rejected.map(r => r.reason).sort(), [
    'no-existing-source-edit',
    'no-paired-assertion',
    'no-repair-signal',
    'no-repair-signal'
  ]);
});
