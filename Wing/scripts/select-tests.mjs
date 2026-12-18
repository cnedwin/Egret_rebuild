// SPDX-License-Identifier: Apache-2.0
/**
 * Picks the Wing tests that a change can affect, for feedback while developing:
 * `node scripts/select-tests.mjs [--base <ref>] [--run]` in `Wing/`. The changes are read from Git against the base,
 * committed, staged, unstaged and untracked alike; the base defaults to where HEAD left `origin/main`.
 *
 * A test file is picked when it reaches a changed file. A file reaches every file whose path it writes as a string,
 * relative to itself (an import, `new URL(...)`) or from Wing's folder or the repository's (a script it runs), and every
 * file those reach. A path put together at run time is not followed, so a Wing file that no test reaches picks every
 * test, and so do `package.json`, `package-lock.json` and `vendor/`. A Markdown file that no test reaches picks none. A
 * file outside Wing picks the tests that reach it and is otherwise left to the engine's own checks.
 *
 * `--run` runs the picked files one at a time, as `npm test` runs them all. The Egret Wing workflow still runs every
 * test for every change under `Wing/`.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const WING = path.resolve(import.meta.dirname, '..');
const USAGE = 'Usage: node scripts/select-tests.mjs [--base <ref>] [--run]';
// Every test depends on these: the installed packages and the code Wing carries as it was given.
const EVERY_TEST = [/^package\.json$/, /^package-lock\.json$/, /^vendor\//];
// The files whose text is followed. A path to any other file is still matched against the changes.
const READ = /\.(?:[cm]?js|[cm]?ts|tsx|json)$/;
// A path written as a string: relative to the file that writes it, or from Wing's folder or the repository's.
const RELATIVE = /(['"`])(\.{1,2}\/[^'"`\s]*)\1/g;
const ROOTED = /(['"`])((?:[\w.@-]+\/)+[\w.@-]+\.[A-Za-z0-9]+)\1/g;
// Names and statuses only, as Git stores them: no renames paired, no external diff or text conversion.
const DIFF = ['--no-ext-diff', '--no-textconv', '--no-renames', '--name-status', '-z'];

function git(repo, args) {
  const env = { ...process.env };
  // A hook or a parent Git names its own repository in these; the selector names the repository itself.
  for (const key of Object.keys(env))
    if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|PREFIX|COMMON_DIR|NAMESPACE|IMPLICIT_WORK_TREE)$/i.test(key)) delete env[key];
  const result = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0)
    throw new Error(`git ${args[0]} failed: ${(result.error?.message ?? result.stderr).trim()}`);
  return result.stdout;
}

/** The changed files, from the repository's root, in each Git layer: an edit undone in one layer still counts. */
export function changedFiles(repo, base) {
  const changes = [];
  for (const [layer, refs] of [
    ['committed', [base, 'HEAD']],
    ['staged', ['--cached', 'HEAD']],
    ['working', []]
  ]) {
    const fields = git(repo, ['diff', ...DIFF, ...refs, '--'])
      .split('\0')
      .filter(Boolean);
    for (let i = 0; i + 1 < fields.length; i += 2) changes.push({ layer, status: fields[i], path: fields[i + 1] });
  }
  for (const file of git(repo, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean))
    changes.push({ layer: 'untracked', status: '?', path: file });
  return changes;
}

/** Wing's test files, as `npm test` finds them. */
export function wingTests(wing) {
  return fs
    .readdirSync(path.join(wing, 'tests'))
    .filter(name => name.endsWith('.test.mjs'))
    .sort()
    .map(name => `tests/${name}`);
}

/** For every file that a test reaches, from the repository's root, the tests that reach it. */
export function reachingTests(repo, prefix, tests) {
  const written = new Map();
  function next(file) {
    if (written.has(file)) return written.get(file);
    let text = '';
    try {
      if (READ.test(file)) text = fs.readFileSync(path.join(repo, file), 'utf8');
    } catch {}
    const targets = [];
    for (const [, , spec] of text.matchAll(RELATIVE))
      targets.push(path.posix.join(path.posix.dirname(file), spec.replace(/[?#].*$/, '')));
    for (const [, , spec] of text.matchAll(ROOTED))
      targets.push(path.posix.join(prefix, spec), path.posix.normalize(spec));
    const kept = targets.filter(target => !target.startsWith('../') && !target.split('/').includes('node_modules'));
    written.set(file, kept);
    return kept;
  }
  const reaching = new Map();
  for (const test of tests) {
    const start = path.posix.join(prefix, test);
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length)
      for (const target of next(queue.pop()))
        if (!seen.has(target)) {
          seen.add(target);
          queue.push(target);
        }
    for (const file of seen) {
      if (!reaching.has(file)) reaching.set(file, new Set());
      reaching.get(file).add(test);
    }
  }
  return reaching;
}

/** The tests a change since `base` picks, with the reasons when it picks them all. */
export function selectTests({ repo, wing, base }) {
  const prefix = path.relative(fs.realpathSync(repo), fs.realpathSync(wing)).split(path.sep).join('/');
  const tests = wingTests(wing);
  const reaching = reachingTests(repo, prefix, tests);
  const changes = changedFiles(repo, base);
  const picked = new Set();
  const reasons = [];
  const outside = new Set();
  for (const { path: file } of changes) {
    const own = prefix === '' ? file : file.startsWith(`${prefix}/`) ? file.slice(prefix.length + 1) : undefined;
    if (own !== undefined && EVERY_TEST.some(pattern => pattern.test(own)))
      reasons.push(`${file}: every test depends on it`);
    else if (reaching.has(file)) for (const test of reaching.get(file)) picked.add(test);
    else if (own === undefined) outside.add(file);
    else if (!own.endsWith('.md')) reasons.push(`${file}: no test reaches it, so it may be read at run time`);
  }
  const all = reasons.length > 0;
  return {
    base,
    changes,
    all,
    reasons: [...new Set(reasons)],
    outside: [...outside].sort(),
    tests: all ? tests : [...picked].sort(),
    testCount: tests.length
  };
}

function main(args) {
  let base;
  let run = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--base' && base === undefined && /^[^-\s][^\s]*$/.test(args[i + 1] ?? '')) base = args[++i];
    else if (args[i] === '--run' && !run) run = true;
    else {
      console.error(USAGE);
      return 2;
    }
  }
  const repo = git(WING, ['rev-parse', '--show-toplevel']).trim();
  const find = base ? ['rev-parse', '--verify', `${base}^{commit}`] : ['merge-base', 'HEAD', 'origin/main'];
  const commit = git(repo, find).trim();
  try {
    git(repo, ['merge-base', '--is-ancestor', commit, 'HEAD']);
  } catch {
    console.error('The base must be an ancestor of HEAD.');
    return 2;
  }
  const plan = selectTests({ repo, wing: WING, base: commit });
  console.log(JSON.stringify(plan, null, 2));
  if (!run) return 0;
  if (!plan.tests.length) {
    console.log('No Wing test reaches the changed files.');
    return 0;
  }
  const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...plan.tests], {
    cwd: WING,
    stdio: 'inherit'
  });
  return result.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename))
  process.exitCode = main(process.argv.slice(2));
