// SPDX-License-Identifier: Apache-2.0
// What tools/publish-registry.mjs --product publishes of an RSDK, EGS or Egret Migrate release: the archives its release
// record lists for the public registry, each held to the record, in the record's order. The archives here are real
// gzipped tarballs made by the test; nothing is published.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { PRODUCT_RELEASES, checkProductRelease, publishRegistry } from '../../tools/publish-registry.mjs';

const coded = code => error => error?.code === code;

/** A gzipped tarball holding package/package.json, as npm pack writes one. */
function tarball(manifest) {
  const body = Buffer.from(JSON.stringify(manifest));
  const header = Buffer.alloc(512);
  header.write('package/package.json', 0, 'utf8');
  header.write('0000644\0', 100);
  header.write('0000000\0', 108);
  header.write('0000000\0', 116);
  header.write(body.length.toString(8).padStart(11, '0') + '\0', 124);
  header.write('00000000000\0', 136);
  header.write('0', 156);
  header.write('ustar\0', 257);
  header.write('00', 263);
  header.fill(' ', 148, 156);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  const padded = Buffer.alloc(Math.ceil(body.length / 512) * 512);
  body.copy(padded);
  return zlib.gzipSync(Buffer.concat([header, padded, Buffer.alloc(1024)]));
}

const record = bytes => ({
  bytes: bytes.byteLength,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64')
});

/** A release directory of the product as its GitHub release attaches it: the record and the npm archives. */
function release(t, product, { version = '1.0.5', rows, manifests = {} } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-product-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const names = PRODUCT_RELEASES[product].packages;
  const packages = (rows ?? names).map(name => {
    const file = name.slice(1).replace('/', '-') + '-' + version + '.tgz';
    const bytes = tarball(manifests[name] ?? { name, version, license: 'Apache-2.0' });
    fs.writeFileSync(path.join(directory, file), bytes);
    return { name, registry: 'npm', file, ...record(bytes) };
  });
  // The GitHub Packages copy is listed too, and not attached here: it is not read.
  packages.push({ name: '@cnedwin/egret-' + product, registry: 'github', file: 'absent.tgz', bytes: 1, sha256: '0' });
  const index = { schemaVersion: 1, version, sourceCommit: 'a'.repeat(40), packages };
  fs.writeFileSync(path.join(directory, PRODUCT_RELEASES[product].manifest), JSON.stringify(index, null, 2));
  return { directory, index };
}

test('PR01 an RSDK release publishes the runtime SDK, then its build tools, under latest, held to the record', t => {
  const { directory, index } = release(t, 'rsdk');
  const packages = checkProductRelease(directory, 'rsdk');
  assert.deepEqual(
    packages.map(item => [item.name, item.version, item.tag, path.basename(item.file), item.integrity]),
    index.packages.slice(0, 2).map(row => [row.name, '1.0.5', 'latest', row.file, row.integrity])
  );
});

test('PR02 an Egret Migrate release publishes @egret/migrate; a candidate version goes under next', t => {
  const { directory } = release(t, 'migrate', { version: '1.1.0-rc.1' });
  assert.deepEqual(
    checkProductRelease(directory, 'migrate').map(item => [item.name, item.version, item.tag]),
    [['@egret/migrate', '1.1.0-rc.1', 'next']]
  );
});

test('EGS verifies both archives in order and refuses a partially changed distribution', t => {
  const { directory, index } = release(t, 'egs', { version: '0.4.1' });
  const packages = checkProductRelease(directory, 'egs');
  assert.deepEqual(
    packages.map(p => p.name),
    ['@egret/egs', '@egret/egs-client']
  );
  assert.ok(packages.every(p => p.tag === 'latest' && p.version === '0.4.1'));
  fs.appendFileSync(path.join(directory, index.packages[1].file), Buffer.from([0]));
  assert.throws(() => checkProductRelease(directory, 'egs'), coded('PRODUCT_DIGEST'));
  const { directory: partial } = release(t, 'egs', { rows: ['@egret/egs'] });
  assert.throws(() => checkProductRelease(partial, 'egs'), coded('PRODUCT_PACKAGES'));
});

test('PR03 a release whose record or archives differ from what the product publishes is refused', t => {
  assert.throws(() => checkProductRelease(os.tmpdir(), 'engine'), coded('PRODUCT_UNKNOWN'));
  assert.throws(() => checkProductRelease(os.tmpdir(), 'toString'), coded('PRODUCT_UNKNOWN'));
  // A package missing, or the build tools before the runtime SDK.
  for (const rows of [['@egret/rsdk'], ['@egret/rsdk-build-tools', '@egret/rsdk']]) {
    const { directory } = release(t, 'rsdk', { rows });
    assert.throws(() => checkProductRelease(directory, 'rsdk'), coded('PRODUCT_PACKAGES'));
  }
  const { directory: version } = release(t, 'migrate', { version: '1.0' });
  assert.throws(() => checkProductRelease(version, 'migrate'), coded('PRODUCT_VERSION'));
  // Bytes changed after the record was written.
  const { directory, index } = release(t, 'migrate');
  fs.appendFileSync(path.join(directory, index.packages[0].file), Buffer.from([0]));
  assert.throws(() => checkProductRelease(directory, 'migrate'), coded('PRODUCT_DIGEST'));
  // An archive whose manifest is another package, another version or private.
  for (const manifest of [
    { name: '@egret/other', version: '1.0.5' },
    { name: '@egret/migrate', version: '1.0.4' },
    { name: '@egret/migrate', version: '1.0.5', private: true }
  ]) {
    const { directory: other } = release(t, 'migrate', { manifests: { '@egret/migrate': manifest } });
    assert.throws(() => checkProductRelease(other, 'migrate'), coded('PRODUCT_MANIFEST'));
  }
  // A recorded file name that leaves the release directory.
  const { directory: escape, index: listed } = release(t, 'migrate');
  listed.packages[0].file = '../egret-migrate-1.0.5.tgz';
  fs.writeFileSync(path.join(escape, 'migrate-release.json'), JSON.stringify(listed));
  assert.throws(() => checkProductRelease(escape, 'migrate'), coded('PRODUCT_RECORD'));
});

test('PR04 a product release is published alone, without browser packages', t => {
  const { directory } = release(t, 'rsdk');
  assert.throws(
    () => publishRegistry({ release: directory, product: 'rsdk', browser: directory, dryRun: true }),
    coded('REGISTRY_OPTIONS')
  );
});

test('PR05 tag-only verification refuses missing archives on npm without calling publish', t => {
  const { directory } = release(t, 'migrate');
  const calls = [];
  const options = {
    release: directory,
    product: 'migrate',
    verifyOnly: true,
    inspect: (_npm, name, version) => {
      calls.push([name, version]);
      return undefined;
    }
  };
  assert.throws(() => publishRegistry(options), coded('REGISTRY_UNPUBLISHED'));
  assert.deepEqual(calls, [['@egret/migrate', '1.0.5']]);
  const [pkg] = checkProductRelease(directory, 'migrate');
  assert.throws(() => publishRegistry({ ...options, inspect: () => 'different' }), coded('REGISTRY_TAKEN'));
  assert.equal(publishRegistry({ ...options, inspect: () => pkg.integrity })[0].state, 'already published');
});

test('Bones is independent of the editor and engine release channels', t => {
  const { directory } = release(t, 'bones', { version: '7.0.0' });
  assert.deepEqual(
    checkProductRelease(directory, 'bones').map(p => [p.name, p.version, p.tag]),
    [['@egret/bones', '7.0.0', 'latest']]
  );
  const { directory: invalid } = release(t, 'bones', { rows: ['@egret/wing'] });
  assert.throws(() => checkProductRelease(invalid, 'bones'), coded('PRODUCT_PACKAGES'));
});
