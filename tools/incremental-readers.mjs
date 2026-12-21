// SPDX-License-Identifier: Apache-2.0
// The test files a local selection chooses from, and the ones that read a path outside the packages. Local feedback
// only: the push hook and protected CI run every test whatever is selected here.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { EVIDENCE_TESTS } from './lib/evidence-lane.mjs';

/** The separately delivered products. Each has its own tests and workflow; root tests read some of their files. */
export const PRODUCTS = Object.freeze(['Bones', 'GameServer', 'Wing', 'runtime-sdk']);

/**
 * The root tests that read the waiting changelog entries and the contribution declarations of the repository. CL01 of
 * the changelog test reads every waiting entry. No root test reads the declarations: the publication check plans them.
 */
export const ENTRY_READERS = Object.freeze({
  changes: Object.freeze(['tests/repository/agent-names.test.mjs', 'tests/repository/changelog.test.mjs']),
  contributions: Object.freeze([])
});

/** The test files `node tools/test.mjs` runs, as it lists them. */
export function behaviorTests(root) {
  const r = spawnSync(process.execPath, ['tools/test.mjs', '--list'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024
  });
  if (r.error || r.status !== 0)
    throw Error('Cannot list the behavior tests: ' + (r.error?.message ?? r.stderr.trim().slice(0, 400)));
  const files = r.stdout.split('\n').filter(Boolean);
  if (!files.length || new Set(files).size !== files.length)
    throw Error('The behavior test list is empty or repeats a file');
  return files;
}

/**
 * The test files a selection chooses from: the behavior tests, and the repository checks in tests/publication that
 * tools/prepush.mjs runs by name, apart from the evidence lane.
 */
export function testFiles(root) {
  const behavior = behaviorTests(root);
  const folder = path.join(root, 'tests', 'publication');
  const publication = fs.existsSync(folder)
    ? fs
        .readdirSync(folder)
        .filter(name => name.endsWith('.test.mjs'))
        .sort()
        .map(name => 'tests/publication/' + name)
        .filter(file => !EVIDENCE_TESTS.includes(file) && !behavior.includes(file))
    : [];
  return [...behavior, ...publication];
}

// Files read by the scan: modules, type sources and JSON data. A path to another kind of file is not followed.
const SCANNED = /\.(?:[cm]?js|[cm]?ts|json)$/;
// A path written as a string: relative to the file that writes it, or from the repository root.
const RELATIVE = /(['"`])(\.{1,2}\/[^'"`\s]*)\1/g;
const ROOTED = /(['"`])((?:[\w.@-]+\/)+[\w.@-]+\.(?:[cm]?js|[cm]?ts|json))\1/g;

/**
 * For each product, the tests that read it: the test, or a file it reaches, lies inside the product's directory or
 * names it (`Wing/`, `'Wing'`). A test reaches every file whose path it writes as a string, relative to itself or from
 * the repository root, and every file those reach: an import, a `new URL(...)` or a script it runs. A JSON file is
 * data: the paths it lists are reached, but not followed further. A path put together at run time is not followed.
 * @param {string} root
 * @param {string[]} tests
 * @param {readonly string[]} [products]
 * @returns {Record<string, string[]>}
 */
export function productReaders(root, tests, products = PRODUCTS) {
  // A directory is named where it is written as a path or a path segment, never inside a longer name.
  const naming = name => new RegExp('(?:^|[^\\w.@-])' + name.replace(/-/g, '\\-') + '(?=[\\\\/\'"`])');
  const named = products.map(name => [name, naming(name)]);
  const scanned = new Map();
  function scan(file) {
    let entry = scanned.get(file);
    if (entry) return entry;
    let text = '';
    try {
      const full = path.join(root, file);
      if (fs.lstatSync(full).isFile()) text = fs.readFileSync(full, 'utf8');
    } catch {}
    const next = new Set();
    for (const [, , written] of text.matchAll(RELATIVE))
      next.add(path.posix.normalize(path.posix.join(path.posix.dirname(file), written.replace(/[?#].*$/, ''))));
    for (const [, , written] of text.matchAll(ROOTED)) next.add(path.posix.normalize(written));
    entry = {
      names: named.filter(([, pattern]) => pattern.test(text)).map(([name]) => name),
      next: [...next].filter(
        target => SCANNED.test(target) && !target.startsWith('../') && !target.split('/').includes('node_modules')
      )
    };
    scanned.set(file, entry);
    return entry;
  }
  const readers = Object.fromEntries(products.map(name => [name, []]));
  for (const test of tests) {
    const reached = new Set([test]),
      followed = new Set([test]),
      queue = [test],
      found = new Set();
    while (queue.length) {
      const file = queue.pop();
      const entry = scan(file);
      for (const name of entry.names) found.add(name);
      for (const target of entry.next) {
        reached.add(target);
        if (!file.endsWith('.json') && !followed.has(target)) {
          followed.add(target);
          queue.push(target);
        }
      }
    }
    for (const file of reached) for (const name of products) if (file.startsWith(name + '/')) found.add(name);
    for (const name of found) readers[name].push(test);
  }
  return readers;
}
