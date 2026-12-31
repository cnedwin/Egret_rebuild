// SPDX-License-Identifier: Apache-2.0
// A rare second opinion for a reviewed restoration of closed, readonly numeric tables.
// Read the actual public declarations. Never install or run any of the downloaded packages.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readArchive } from '../verify-clean-consumer.mjs';
import { samePhysicalPath } from './file-identity.mjs';

const registry = 'https://registry.npmjs.org/@egret';
const compiler = fileURLToPath(new URL('../../node_modules/typescript/bin/tsc', import.meta.url));
const sorted = values => [...values].sort();
const versions = map => sorted(Object.keys(map));

// A review is made by a separate change to the base. It cannot be written, widened or reused by the
// change withdrawing the optional keys. No partial groups, other entries, other sides or parent removals.
export function matchesReview(base, request, removed) {
  if (base?.state !== 'pending' || request?.state !== 'applied' || !removed.length) return false;
  if (JSON.stringify({ ...base, state: 'applied' }) !== JSON.stringify(request)) return false;
  const keys = base.tables.flatMap(table =>
    table.withdraw.map(member => [base.entry, table.name, 'value', member].join('|'))
  );
  const actual = sorted(removed.map(item => item.key));
  return (
    new Set(keys).size === keys.length &&
    removed.length === keys.length &&
    removed.every(
      item =>
        item.optional === true &&
        item.access === 'public' &&
        item.deprecated === null &&
        !item.parentDeprecated &&
        item.side === 'value' &&
        item.entry === base.entry &&
        item.key === [item.entry, item.name, item.side, item.member].join('|')
    ) &&
    sorted(keys).every((key, index) => key === actual[index])
  );
}

// Check both release channels. Tags alone can miss a registry release. A dist-tag like "latest" can miss a
// backport, and timestamps can reveal a version that was unpublished. Never silently shorten the history.
export function checkInventory(releases, tags, metadata) {
  assert.equal(metadata.name, '@egret/engine');
  const expected = versions(releases);
  assert.deepEqual(versions(metadata.versions), expected, 'npm version list differs from the review');
  assert.deepEqual(
    versions(metadata.time).filter(v => v !== 'created' && v !== 'modified'),
    expected,
    'incomplete npm history'
  );
  const published = expected.filter(v => v !== '0.0.0-stage');
  assert(
    published.some(v => /^\d+\.\d+\.\d+$/.test(v)),
    'no stable release'
  );
  assert.deepEqual(versions(tags), published, 'missing or unreviewed engine tags');
  for (const version of expected) {
    assert(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version));
    const { integrity, commit } = releases[version];
    const record = metadata.versions[version];
    assert.equal(record.version, version);
    assert.equal(record.name, metadata.name);
    assert(/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity));
    assert.equal(record.dist.integrity, integrity, 'npm integrity changed at ' + version);
    if (version === '0.0.0-stage') {
      assert.equal(commit, null);
      assert.equal(record.stub, true);
    } else {
      assert(/^[a-f0-9]{40}$/.test(commit));
      assert.equal(tags[version], commit, 'release tag moved at ' + version);
    }
  }
}

function archiveEntry(directory, version, integrity, bytes, entry) {
  assert.equal(
    'sha512-' + createHash('sha512').update(bytes).digest('base64'),
    integrity,
    'wrong archive at ' + version
  );
  const files = readArchive(bytes);
  const manifest = JSON.parse(files.find(file => file.path === 'package/package.json').content);
  assert.equal(manifest.name, '@egret/engine');
  assert.equal(manifest.version, version);
  if (version === '0.0.0-stage') {
    assert.equal(manifest.stub, true);
    assert.deepEqual(sorted(files.map(file => file.path)), ['package/README.md', 'package/package.json']);
    return null;
  }
  const declaration = manifest.exports[entry.replace('@egret/engine', '.')].types;
  assert(/^\.\/dist\/[a-zA-Z0-9_/-]+\.d\.ts$/.test(declaration));
  for (const file of files) {
    if (!file.path.endsWith('.d.ts')) continue;
    assert(/^package\/dist\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.d\.ts$/.test(file.path));
    assert(!file.path.split('/').some(part => part === '..' || part === '.'));
    const dest = path.join(directory, version, file.path.slice(8));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, file.content, { flag: 'wx' });
  }
  return path.join(directory, version, declaration);
}

// Ask the installed compiler about the public entry, including re-exports, mapped keys, optionality,
// readonly modifiers and literal values. Do not compare source or emitted files with golden bytes.
export function checkTableTypes(directory, tables, entries) {
  assert(entries.length && tables.length);
  const lines = [
    'type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false',
    'type Expect<T extends true> = T'
  ];
  for (const [index, table] of tables.entries()) {
    assert(/^[a-zA-Z_]\w*$/.test(table.name) && Object.keys(table.published).length && table.withdraw.length);
    for (const member of table.withdraw) assert(!Object.hasOwn(table.published, member));
    const fields = Object.entries(table.published).map(([key, value]) => {
      assert(value === 'number' || Number.isSafeInteger(value));
      return 'readonly ' + JSON.stringify(key) + ': ' + value;
    });
    lines.push('type Expected' + index + ' = { ' + fields.join(', ') + ' }');
    for (const [id, file] of entries.entries()) {
      const source = JSON.stringify(file.replaceAll('\\', '/').replace(/\.d\.ts$/, '.js'));
      const key = index + '_' + id;
      lines.push(
        'import { ' + table.name + ' as value' + key + ' } from ' + source,
        'void value' + key,
        'type Check' + key + ' = Expect<Equal<typeof value' + key + ', Expected' + index + '>>'
      );
    }
  }
  const config = path.join(directory, 'tsconfig.json');
  fs.writeFileSync(path.join(directory, 'probe.ts'), lines.join('\n'));
  fs.writeFileSync(
    config,
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        types: [],
        noEmit: true,
        skipLibCheck: true
      },
      files: ['probe.ts']
    })
  );
  const result = spawnSync(process.execPath, [compiler, '-p', config, '--pretty', 'false'], {
    cwd: directory,
    encoding: 'utf8',
    windowsHide: true
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error('Table history or restored type does not match:\n' + result.stdout + result.stderr);
}

async function download(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('npm history unavailable: ' + response.status);
  return response;
}

async function verify({ review, tags, declaration }) {
  const { releases, tables, entry } = review;
  assert(/^@egret\/engine\/[a-z0-9/-]+$/.test(entry));
  checkInventory(releases, tags, await (await download(registry + '%2fengine')).json());
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-table-history-'));
  try {
    const files = [declaration];
    const versions = Object.keys(releases);
    for (let start = 0; start < versions.length; start += 4) {
      const batch = versions.slice(start, start + 4);
      const archives = await Promise.all(
        batch.map(async version => {
          const response = await download(registry + '/engine/-/engine-' + version + '.tgz');
          return Buffer.from(await response.arrayBuffer());
        })
      );
      for (const [index, version] of batch.entries()) {
        const file = archiveEntry(directory, version, releases[version].integrity, archives[index], entry);
        if (file) files.push(file);
      }
    }
    checkTableTypes(directory, tables, files);
    console.log('Verified ' + (files.length - 1) + ' published engine declarations and the proposed restoration.');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url)))
  await verify(JSON.parse(fs.readFileSync(0, 'utf8')));
