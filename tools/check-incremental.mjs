// SPDX-License-Identifier: Apache-2.0
// Local feedback only: protected merge CI retains the complete acceptance gate.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { sourcePackage, dependencySelection } from './incremental-dependencies.mjs';
import { PRODUCTS, ENTRY_READERS, behaviorTests, productReaders } from './incremental-readers.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { isolatedGitEnvironment } from './contribution-metadata.mjs';
import { samePhysicalPath, fingerprintFile } from './lib/file-identity.mjs';
const repository = fileURLToPath(new URL('..', import.meta.url));
const reading = p =>
  ['README.md', 'README.zh-CN.md', 'CONTRIBUTING.md', 'CONTRIBUTING.zh-CN.md'].includes(p) ||
  /^knowledge-base\/(en|Cns)\/docs\/[A-Za-z0-9_-]+\.md$/.test(p);
// A waiting changelog entry or a contribution declaration, as the two tools that read them name their files.
const entryKind = p => /^(changes|contributions)\/[a-z0-9-]+\.json$/.exec(p)?.[1];
export function selectChecks(root, { base } = {}) {
  const git = (...args) => {
    const r = spawnSync('git', args, {
      cwd: root,
      env: isolatedGitEnvironment(),
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024
    });
    if (r.error || r.status !== 0)
      throw Error('Cannot establish incremental inputs: ' + (r.error?.message ?? r.stderr));
    return r.stdout;
  };
  if (base !== undefined && (typeof base !== 'string' || !base || base.startsWith('-') || /[\s\0]/.test(base)))
    throw Error('Invalid base ref');
  const commit = base
    ? git('rev-parse', '--verify', base + '^{commit}').trim()
    : git('merge-base', 'HEAD', 'origin/main').trim();
  const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], {
    cwd: root,
    env: isolatedGitEnvironment()
  });
  if (ancestor.status !== 0) throw Error('Incremental base must be an ancestor of HEAD');
  const changes = [];
  // Keep each Git layer: a staged edit can be cancelled in the worktree but still committed.
  for (const [layer, refs] of [
    ['committed', [commit, 'HEAD']],
    ['staged', ['--cached', 'HEAD']],
    ['working', []]
  ]) {
    const fields = git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-status', '-z', ...refs, '--')
      .split('\0')
      .filter(Boolean);
    for (let i = 0; i < fields.length; i += 2) {
      if (!fields[i + 1]) throw Error('Malformed Git change record');
      changes.push({ layer, status: fields[i], path: fields[i + 1] });
    }
  }
  for (const file of git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean))
    changes.push({ layer: 'untracked', status: '?', path: file });
  const reasons = [];
  // Git may deliberately hide modified files under assume-unchanged or sparse flags.
  if (
    git('ls-files', '-v', '-z')
      .split('\0')
      .filter(Boolean)
      .some(row => !row.startsWith('H '))
  )
    reasons.push('Hidden or sparse index entries require complete checks');
  const changedPackages = [],
    products = new Set(),
    entries = new Set(),
    added = new Map();
  for (const row of changes) {
    // A product file, a waiting entry or a declaration selects the root tests that read it, whatever its status.
    const product = PRODUCTS.find(name => row.path.startsWith(name + '/'));
    const entry = entryKind(row.path);
    if (product) products.add(product);
    if (entry) entries.add(entry);
    if (product || entry) continue;
    let regular = false;
    try {
      fingerprintFile(root, row.path);
      regular = true;
    } catch {}
    // A test file that the base does not have selects itself once the runner is known to list it.
    if (
      regular &&
      row.status !== 'D' &&
      row.path.endsWith('.test.mjs') &&
      git('--literal-pathspecs', 'ls-tree', '-z', '--name-only', commit, '--', row.path) === ''
    ) {
      added.set(row.path, row.status);
      continue;
    }
    // Only existing reading/source edits qualify; other new names and deleted paths are full risk.
    const owner = sourcePackage(row.path);
    if (row.status !== 'M' || (!reading(row.path) && !owner) || !regular)
      reasons.push(row.path + ': ' + row.status + ' requires full checks');
    if (owner) changedPackages.push(owner);
  }
  if (!changes.length) reasons.push('No changed eligible files; no cached pass is assumed');
  let scoped, inventory;
  if (!reasons.length && (products.size || entries.size || added.size)) {
    try {
      if (products.size || entries.has('changes') || added.size) inventory = behaviorTests(root);
      for (const [file, status] of added)
        if (!inventory.includes(file)) reasons.push(file + ': ' + status + ' requires full checks');
      scoped = scopedSelection(root, inventory, { products, entries, added });
    } catch (error) {
      reasons.push('Test selection unavailable: ' + error.message);
    }
  }
  const extra = scoped ? [...new Set(Object.values(scoped).flat())].sort() : [];
  let dependency;
  if (!reasons.length && changedPackages.length) {
    try {
      dependency = dependencySelection(root, changedPackages);
      // Tests that read the other changed paths run beside the package owners.
      dependency.selectedTests = [...new Set([...dependency.selectedTests, ...extra])].sort();
      dependency.omittedTests = dependency.omittedTests.filter(file => !extra.includes(file));
    } catch (error) {
      reasons.push('Dependency selection unavailable: ' + error.message);
    }
  }
  const profile = reasons.length ? 'full' : dependency ? 'dependency' : scoped ? 'selected' : 'documentation';
  return {
    schemaVersion: 3,
    base: commit,
    profile,
    changes,
    reasons,
    ...(profile === 'full' || !scoped ? {} : { scopedTests: scoped }),
    ...(profile === 'selected'
      ? { selectedTests: extra, ...(inventory ? { omittedTestCount: inventory.length - extra.length } : {}) }
      : {}),
    ...dependency,
    mergeGate: 'complete prepush remains the manual merge check; protected CI is mandatory'
  };
}
// The root tests that read each changed path outside the packages, by the path or kind that selects them.
function scopedSelection(root, inventory, { products, entries, added }) {
  const scoped = {};
  for (const entry of [...entries].sort()) {
    for (const file of ENTRY_READERS[entry])
      if (!inventory.includes(file)) throw Error(file + ', which reads ' + entry + '/, is not a behavior test');
    scoped[entry + '/'] = [...ENTRY_READERS[entry]];
  }
  if (products.size)
    for (const [name, files] of Object.entries(productReaders(root, inventory, [...products].sort())))
      scoped[name + '/'] = files.sort();
  if (added.size) scoped['new tests'] = [...added.keys()].sort();
  return scoped;
}
export function runIncremental(args) {
  let base,
    explain = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--base' && base === undefined && args[i + 1]) base = args[++i];
    else if (args[i] === '--explain' && !explain) explain = true;
    else throw Error('Expected unique --base <ancestor-ref> and/or --explain');
  }
  const plan = selectChecks(repository, { base });
  console.log(JSON.stringify(plan, null, 2));
  if (explain) return plan;
  const before = ['dependency', 'selected'].includes(plan.profile) ? bindFeedback(repository, plan) : null;
  const commands = feedbackCommands(plan);
  for (const argv of commands) {
    const r = spawnSync(process.execPath, argv, {
      cwd: repository,
      stdio: 'inherit',
      env: { ...process.env, EGRET_METADATA_BASE: plan.base }
    });
    if (r.error) throw r.error;
    if (r.status !== 0) throw Error('Selected check failed: ' + process.execPath + ' ' + argv.join(' '));
  }
  if (before !== null && before !== feedbackIdentity(repository))
    throw Error('Inputs changed during local feedback; prepare a new selection');
  // This is feedback, never a reusable acceptance receipt; final gates re-read the tree.
  console.log('Selected local feedback PASS (' + plan.profile + '); complete merge checks remain required.');
  return plan;
}
// Development feedback checks current behavior without reopening historical evidence.
// Conservative selection still falls back to all behavior; it never grants merge acceptance.
export function feedbackCommands(plan) {
  const common = [['tools/doctor.mjs'], ['tools/check-repository-hygiene.mjs']];
  const publication = [
    ['tools/check-publication.mjs', '--contribution'],
    ['tools/validate-knowledge-base.mjs', '--check-only']
  ];
  if (plan.profile === 'documentation') return [...common, ...publication];
  // Paths outside the packages: the root tests that read them run against a fresh build, then the publication checks
  // read the entries and declarations.
  if (plan.profile === 'selected') {
    if (!Array.isArray(plan.selectedTests)) throw Error('Unknown feedback profile');
    const tests = plan.selectedTests.length ? [['tools/build.mjs'], ['--test', ...plan.selectedTests]] : [];
    return [...common, ...tests, ...publication];
  }
  if (
    plan.profile !== 'full' &&
    (plan.profile !== 'dependency' || !Array.isArray(plan.selectedTests) || !plan.selectedTests.length)
  )
    throw Error('Unknown feedback profile');
  const behavior = plan.profile === 'full' ? ['tools/test.mjs'] : ['--test', ...plan.selectedTests];
  return [
    ...common,
    ['tools/build.mjs'],
    ['tools/check-boundaries.mjs'],
    // Reads EGRET_METADATA_BASE, which runIncremental sets to the selection's base.
    ['tools/check-api-compatibility.mjs'],
    behavior,
    ['examples/headless.mjs'],
    ['examples/nine-slice-bitmap-headless.mjs']
  ];
}
// Capture inputs before reselecting: edits between planning and execution cannot hide.
export function bindFeedback(root, plan) {
  const before = feedbackIdentity(root);
  if (JSON.stringify(selectChecks(root, { base: plan.base })) !== JSON.stringify(plan))
    throw Error('Selection changed before execution; prepare a new selection');
  return before;
}
export function feedbackIdentity(root) {
  const git = (...args) => {
    const r = spawnSync('git', args, {
      cwd: root,
      env: isolatedGitEnvironment(),
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024
    });
    if (r.error || r.status !== 0) throw Error('Cannot bind feedback inputs');
    return r.stdout;
  };
  const hash = createHash('sha256');
  // Include index blobs as well as actual file bytes: opposite staged edits cannot disappear.
  hash.update(git('rev-parse', 'HEAD'));
  hash.update(git('ls-files', '--stage', '-z'));
  const files = git('ls-files', '-z').split('\0').filter(Boolean);
  hash.update(git('ls-files', '--others', '--exclude-standard', '-z'));
  for (const file of [...new Set(files)].sort()) hash.update(JSON.stringify(fingerprintFile(root, file)) + '\n');
  return hash.digest('hex');
}
if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url)))
  runIncremental(process.argv.slice(2));
