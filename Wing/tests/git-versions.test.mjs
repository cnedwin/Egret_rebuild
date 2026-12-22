// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { writeDesignFiles } from '../server/design-folder.mjs';
import { isolateGit } from './git-environment.mjs';
import { gitVersionFiles, listGitVersions, saveGitVersion } from '../server/project/git-versions.mjs';

// Real repositories, isolated from a contributor's credentials, filters, editor and global hook settings.
isolateGit();
process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Wing Local Test';
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'test@example.invalid';

function fixture(t, nested = false) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-git-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const folder = nested ? 'games/灯谜 [1]' : '';
  const dir = path.join(root, folder);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  const put = (relative, bytes) => {
    const file = path.join(dir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    return file;
  };
  put('wing.project.json', JSON.stringify({ id: 'game', title: '灯谜' }));
  put('tuning.json', '{"value":1}');
  put('src/main.ts', "export const id = 'game';");
  if (nested) git('init', '-q');
  return { root, dir, folder, git, put };
}

test('history is read-only until the explicit first save and returns the original bytes without checking them out', async t => {
  const { dir, git, put } = fixture(t);
  assert.deepEqual((await listGitVersions(dir)).versions, []);
  assert.ok(!fs.existsSync(path.join(dir, '.git')));
  const bytes = Buffer.from([0, 254, 128, 255, 42]);
  put('assets/灯笼 [1].png', bytes);
  put('src/vendor/a.js', 'module.exports = 1');
  put('.wing/bible.md', '灯谜节');
  // What was settled before the game was built is part of it; the pictures the creator gave stay on their computer.
  put('design/brief.md', '猜灯谜');
  put('design/look.png', 'drawn for this game');
  put('src/reference-1.png', 'a file of the game');
  for (const name of [
    'design/subject-1.png',
    'design/REFERENCE-2.PNG',
    '.wing/steps/01.md',
    'design/style-2.jpg',
    'design/layout-1.webp',
    'design/reference-1.PNG',
    'design/mood.png',
    '.env.local',
    'private/key.txt',
    'auth.json',
    'service-account.json',
    'project.private.config.json',
    'mini/project.private.config.json',
    'config/prod.env',
    'keys/serviceAccountKey.json',
    'client_secret.json',
    'client_secret_1234.apps.googleusercontent.com.json',
    'local-config.json',
    'signing.p12',
    'node_modules/lib/x.js',
    'build/a.apk',
    '.wing/backups/old.zip',
    '.wing/revisions.json',
    '.wing/chat.json',
    '.wing/pins.json',
    'workspace.db',
    'game.zip'
  ])
    put(name, 'private');
  const first = await saveGitVersion(dir);
  assert.equal(first.created, true);
  assert.equal(first.version.hash, git('rev-parse', 'HEAD'));
  assert.ok(Date.parse(first.version.date));
  assert.equal(git('log', '-1', '--format=%an'), 'Wing Local Test');
  assert.equal(git('remote'), '');
  assert.deepEqual(await saveGitVersion(dir), { created: false, version: first.version });
  put('tuning.json', '{"value":2}');
  const later = await saveGitVersion(dir);
  assert.match(later.version.summary, /数值/);
  assert.equal(git('rev-list', '--count', 'HEAD'), '2');
  assert.deepEqual((await listGitVersions(dir)).versions, [later.version, first.version]);
  const files = await gitVersionFiles(dir, first.version.hash);
  assert.deepEqual([...files.keys()].sort(), [
    '.wing/bible.md',
    'assets/灯笼 [1].png',
    'design/brief.md',
    'design/look.png',
    'src/main.ts',
    'src/reference-1.png',
    'src/vendor/a.js',
    'tuning.json',
    'wing.project.json'
  ]);
  assert.deepEqual(files.get('assets/灯笼 [1].png'), bytes);
  assert.equal(files.get('tuning.json').toString(), '{"value":1}');
  assert.equal(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8'), '{"value":2}');
  assert.equal(git('rev-parse', 'HEAD'), later.version.hash);
  assert.equal(git('diff', '--cached', '--name-only'), '');
});

test('a renamed copy of a reference never enters a Git version, even outside assets', async t => {
  const { dir, git, put } = fixture(t);
  put('design/layout-1.png', 'only for the layout');
  const first = await saveGitVersion(dir);
  put('tests/screens/title.png', 'only for the layout');
  await assert.rejects(saveGitVersion(dir), { code: 'REFERENCE_COPY' });
  assert.equal(git('rev-parse', 'HEAD'), first.version.hash);
  assert.equal(git('diff', '--cached', '--name-only'), '');
  put('tests/screens/title.png', 'the actual game');
  const original = put('design/asset-1.png', 'original requested');
  put('design/reference-1.png', 'original requested');
  await assert.rejects(saveGitVersion(dir), { code: 'REFERENCE_COPY' });
  writeDesignFiles(dir, [{ name: 'asset-1.png', file: original }]);
  put('assets/title.png', 'original requested');
  const saved = await saveGitVersion(dir);
  assert.equal(
    (await gitVersionFiles(dir, saved.version.hash)).get('assets/title.png').toString(),
    'original requested'
  );
});

test('a game in a parent repository never commits its sibling or discards its staged content', async t => {
  const { dir, folder, git, put } = fixture(t, true);
  const outside = 'games/灯谜 1/same.ts';
  put('../灯谜 1/same.ts', 'staged sibling');
  git('add', '--', outside);
  put('../灯谜 1/same.ts', 'unstaged sibling');
  const staged = git('diff', '--cached', '--binary');
  put('src/-a [1].ts', 'first');
  const saved = await saveGitVersion(dir, { message: '开始试玩' });
  assert.equal(saved.version.summary, '开始试玩');
  assert.equal(git('diff', '--cached', '--binary'), staged);
  assert.equal(git('show', ':' + outside), 'staged sibling');
  assert.equal(git('diff', '--name-only', '--', folder), '');
  git('commit', '-qm', 'sibling only');
  const foreign = git('rev-parse', 'HEAD');
  assert.deepEqual((await listGitVersions(dir)).versions, [saved.version]);
  assert.deepEqual(await saveGitVersion(dir), { created: false, version: saved.version });
  await assert.rejects(gitVersionFiles(dir, foreign), { code: 'GIT_VERSION_UNKNOWN' });
  await assert.rejects(gitVersionFiles(dir, 'HEAD'), { code: 'GIT_VERSION_UNKNOWN' });
  fs.rmSync(path.join(dir, 'src/-a [1].ts'));
  put('src/新 按钮.ts', 'next');
  const next = await saveGitVersion(dir);
  const files = await gitVersionFiles(dir, next.version.hash);
  assert.ok(!files.has('src/-a [1].ts'));
  assert.ok(files.has('src/新 按钮.ts'));
  assert.equal(git('status', '--porcelain', '--', folder), '');
  assert.equal(git('show', 'HEAD:' + outside), 'staged sibling');
});

test('a partial staged edit and a failed ownership check keep HEAD and index intact', async t => {
  const { dir, git, put } = fixture(t);
  const first = await saveGitVersion(dir);
  put('tuning.json', '{"value":2}');
  git('add', 'tuning.json');
  put('tuning.json', '{"value":3}');
  const before = git('diff', '--cached', '--binary');
  await assert.rejects(saveGitVersion(dir), { code: 'GIT_PARTIAL' });
  assert.equal(git('diff', '--cached', '--binary'), before);
  git('add', 'tuning.json');
  let checks = 0;
  await assert.rejects(
    saveGitVersion(dir, {
      verify() {
        if (++checks === 2) throw Error('Project changed');
      }
    }),
    /Project changed/
  );
  assert.equal(git('rev-parse', 'HEAD'), first.version.hash);
  assert.equal(git('show', ':tuning.json'), '{"value":3}');
  assert.equal(fs.existsSync(path.join(dir, '.git', 'index.lock')), false);
  assert.equal((await saveGitVersion(dir)).created, true);
  assert.equal(git('status', '--porcelain'), '');
});

test('repository hooks run and a rejected save does not stage new files or advance HEAD', async t => {
  const { dir, git, put } = fixture(t);
  const first = await saveGitVersion(dir);
  const hook = put('.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n');
  fs.chmodSync(hook, 0o755);
  put('src/new.ts', 'new file');
  await assert.rejects(saveGitVersion(dir), { code: 'GIT_COMMIT_FAILED' });
  assert.equal(git('status', '--porcelain'), '?? src/new.ts');
  assert.equal(git('rev-parse', 'HEAD'), first.version.hash);
  assert.ok(!fs.existsSync(path.join(dir, '.git/index.lock')));
});

test('pre-commit and commit-msg can enforce the real branch on first and subsequent versions', async t => {
  const { dir, git, put } = fixture(t);
  git('init', '-q', '-b', 'studio/review');
  const reject = async name => {
    const hook = put(
      '.git/hooks/' + name,
      '#!/bin/sh\nif [ "$(git branch --show-current)" = "studio/review" ]; then exit 1; fi\n'
    );
    fs.chmodSync(hook, 0o755);
    await assert.rejects(saveGitVersion(dir), { code: 'GIT_COMMIT_FAILED' });
    fs.rmSync(hook);
    assert.equal(git('branch', '--show-current'), 'studio/review');
  };
  await reject('pre-commit');
  assert.equal(git('for-each-ref', '--format=%(refname)'), '');
  const first = await saveGitVersion(dir);
  put('tuning.json', '{"value":2}');
  await reject('commit-msg');
  assert.equal(git('rev-parse', 'HEAD'), first.version.hash);
  assert.equal(git('diff', '--cached', '--name-only'), '');
  assert.equal(git('diff', '--name-only'), 'tuning.json');
});

test('ignored assets, links and nested game roots cannot silently enter a game snapshot', async t => {
  const { dir, put } = fixture(t);
  put('.gitignore', '*.png\n');
  const ignored = put('assets/important.png', 'artwork');
  await assert.rejects(saveGitVersion(dir), { code: 'GIT_IGNORED' });
  fs.rmSync(ignored);
  const link = path.join(dir, 'src/alias.ts');
  fs.linkSync(path.join(dir, 'src/main.ts'), link);
  await assert.rejects(saveGitVersion(dir), { code: 'GIT_FILE_UNSAFE' });
  fs.rmSync(link);
  put('nested/wing.project.json', '{}');
  await assert.rejects(saveGitVersion(dir), { code: 'GIT_FILE_UNSAFE' });
});

test('a foreign index lock is left untouched and later work during the hook stays in the working tree', async t => {
  const { dir, git, put } = fixture(t);
  const first = await saveGitVersion(dir);
  put('tuning.json', '{"value":2}');
  const lock = put('.git/index.lock', 'external writer');
  await assert.rejects(saveGitVersion(dir), { code: 'GIT_BUSY' });
  assert.equal(fs.readFileSync(lock, 'utf8'), 'external writer');
  assert.equal(git('rev-parse', 'HEAD'), first.version.hash);
  fs.rmSync(lock);
  const hook = put('.git/hooks/pre-commit', "#!/bin/sh\nprintf '%s' '{\"value\":3}' > tuning.json\n");
  fs.chmodSync(hook, 0o755);
  assert.ok((await saveGitVersion(dir)).created);
  assert.equal(git('show', 'HEAD:tuning.json'), '{"value":2}');
  assert.equal(git('show', ':tuning.json'), '{"value":2}');
  assert.equal(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8'), '{"value":3}');
  assert.equal(git('diff', '--name-only'), 'tuning.json');
  assert.equal(git('diff', '--cached', '--name-only'), '');
});

test('a hook staging a sibling cannot expand the first or a later commit, or consume the real index', async t => {
  const { root, dir, git, put } = fixture(t, true);
  put('../../notes.txt', 'sibling staged');
  git('add', 'notes.txt');
  put('../../notes.txt', 'sibling draft');
  const hook = path.join(root, '.git', 'hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  const reject = async () => {
    fs.writeFileSync(hook, '#!/bin/sh\ngit add -- notes.txt\n');
    fs.chmodSync(hook, 0o755);
    const before = fs.readFileSync(path.join(root, '.git', 'index'));
    await assert.rejects(saveGitVersion(dir), { code: 'GIT_HOOK_CHANGED' });
    assert.deepEqual(fs.readFileSync(path.join(root, '.git', 'index')), before);
    assert.equal(git('show', ':notes.txt'), 'sibling staged');
    assert.equal(fs.readFileSync(path.join(root, 'notes.txt'), 'utf8'), 'sibling draft');
    assert.ok(!fs.existsSync(path.join(root, '.git', 'index.lock')));
    assert.ok(!fs.readdirSync(path.join(root, '.git')).some(name => name.startsWith('wing-save-')));
    fs.rmSync(hook);
  };
  await reject();
  assert.equal(git('for-each-ref', '--format=%(refname)'), '');
  const first = await saveGitVersion(dir);
  put('tuning.json', '{"value":3}');
  await reject();
  assert.equal(git('rev-parse', 'HEAD'), first.version.hash);
  assert.equal(git('ls-tree', 'HEAD', 'notes.txt'), '');
  assert.equal(git('rev-list', '--count', '--all'), '1');
  assert.equal((await saveGitVersion(dir)).created, true);
  assert.equal(git('show', ':notes.txt'), 'sibling staged');
});

test('a linked worktree keeps its own identity, hook path, signing policy and checked out branch', async t => {
  const { root, dir, git } = fixture(t);
  const original = await saveGitVersion(dir);
  const linked = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-linked-')));
  t.after(() => fs.rmSync(linked, { recursive: true, force: true, maxRetries: 5 }));
  git('worktree', 'add', '-q', '-b', 'linked', linked);
  const run = (...args) => execFileSync('git', args, { cwd: linked, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('config', 'extensions.worktreeConfig', 'true');
  run('config', '--worktree', 'core.hooksPath', 'review-hooks');
  const hook = path.join(linked, 'review-hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(hook));
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  fs.writeFileSync(path.join(linked, 'tuning.json'), '{"value":4}');
  await assert.rejects(saveGitVersion(linked), { code: 'GIT_COMMIT_FAILED' });
  assert.equal(run('rev-parse', 'HEAD'), original.version.hash);
  fs.rmSync(hook);
  run('config', '--worktree', 'commit.gpgsign', 'true');
  run('config', '--worktree', 'gpg.program', path.join(linked, 'missing-signing-program'));
  await assert.rejects(saveGitVersion(linked), { code: 'GIT_COMMIT_FAILED' });
  assert.equal(run('rev-parse', 'HEAD'), original.version.hash);
  run('config', '--worktree', 'commit.gpgsign', 'false');
  const result = await saveGitVersion(linked);
  assert.equal(run('show', 'HEAD:tuning.json'), '{"value":4}');
  assert.equal(run('show', 'HEAD^:tuning.json'), '{"value":1}');
  assert.equal(run('rev-parse', 'HEAD'), result.version.hash);
  assert.equal(run('symbolic-ref', 'HEAD'), 'refs/heads/linked');
  assert.equal(run('status', '--porcelain'), '');
  assert.equal(git('rev-parse', 'HEAD'), original.version.hash);
});

test('a branch switch after the candidate commit leaves both branches and the index intact', async t => {
  const { dir, git, put } = fixture(t);
  const first = await saveGitVersion(dir);
  const branch = git('symbolic-ref', 'HEAD');
  const other = branch + '-other';
  git('update-ref', other, first.version.hash);
  put('tuning.json', '{"value":3}');
  const before = fs.readFileSync(path.join(dir, '.git', 'index'));
  let round = 0;
  await assert.rejects(
    saveGitVersion(dir, {
      verify() {
        if (++round === 3) git('symbolic-ref', 'HEAD', other);
      }
    }),
    { code: 'GIT_CHANGED' }
  );
  assert.equal(git('symbolic-ref', 'HEAD'), other);
  assert.equal(git('rev-parse', branch), first.version.hash);
  assert.equal(git('rev-parse', other), first.version.hash);
  assert.deepEqual(fs.readFileSync(path.join(dir, '.git', 'index')), before);
});

test('conditional signing configuration cannot disappear in an isolated candidate', async t => {
  const { dir, git, put } = fixture(t);
  const first = await saveGitVersion(dir);
  const branch = git('symbolic-ref', '--short', 'HEAD');
  put('.git/signing.cfg', '[commit]\n  gpgsign = true\n[gpg]\n  program = wing-no-test-key\n');
  git('config', 'includeIf.onbranch:' + branch + '.path', 'signing.cfg');
  assert.equal(git('config', '--get', 'commit.gpgsign'), 'true');
  put('tuning.json', '{"value":2}');
  await assert.rejects(saveGitVersion(dir), { code: 'GIT_CONFIG_CHANGED' });
  assert.equal(git('rev-parse', 'HEAD'), first.version.hash);
  assert.equal(git('diff', '--cached', '--name-only'), '');
});

test('a detached game can be inspected without creating a lost commit', async t => {
  const { dir, git, put } = fixture(t);
  const first = await saveGitVersion(dir);
  git('checkout', '--detach', '-q');
  put('src/next.ts', 'next');
  await assert.rejects(saveGitVersion(dir), { code: 'GIT_CONFLICT' });
  assert.deepEqual((await listGitVersions(dir)).versions, [first.version]);
  assert.equal(git('rev-parse', 'HEAD'), first.version.hash);
});

test('a copied gitdir pointer cannot grant access to an unrelated project index', async t => {
  const a = fixture(t),
    b = fixture(t);
  const first = await saveGitVersion(a.dir);
  b.put('.git', 'gitdir: ' + path.join(a.dir, '.git').split(path.sep).join('/') + '\n');
  b.put('tuning.json', '{"value":99}');
  await assert.rejects(saveGitVersion(b.dir));
  assert.equal(a.git('rev-parse', 'HEAD'), first.version.hash);
  assert.equal(a.git('status', '--porcelain'), '');
});
