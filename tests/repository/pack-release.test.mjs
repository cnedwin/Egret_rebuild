// SPDX-License-Identifier: Apache-2.0
// The release archives: what each one's manifest says, what it holds, and what is refused. Nothing is installed here;
// tools/verify-release.mjs does that, with the network, in the release workflow.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { recordReleaseAssets } from '../../tools/record-release-assets.mjs';
import {
  archiveName,
  packRelease,
  registryArchiveName,
  registryTag,
  releaseBaseUrl,
  releaseManifest,
  RELEASE_PACKAGES,
  RELEASE_VERSION
} from '../../tools/pack-release.mjs';
import { archiveFiles, verifyRelease } from '../../tools/verify-release.mjs';
import { assertTrustedPublishing, checkRegistryRelease, readBack } from '../../tools/publish-registry.mjs';

const coded = code => error => error?.code === code;
const checkout = fs.existsSync(new URL('../../.git', import.meta.url));
const built = fs.existsSync(new URL('../../packages/engine/dist/index.js', import.meta.url));
function manifestOf(file) {
  const tar = zlib.gunzipSync(fs.readFileSync(file));
  for (let at = 0; at + 512 <= tar.length; ) {
    const name = tar
        .subarray(at, at + 100)
        .toString('utf8')
        .replace(/\0.*$/s, ''),
      size = parseInt(
        tar
          .subarray(at + 124, at + 136)
          .toString('utf8')
          .trim() || '0',
        8
      );
    if (name === 'package/package.json') return JSON.parse(tar.subarray(at + 512, at + 512 + size).toString('utf8'));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error('no manifest in ' + file);
}

test('RA01 a version, an archive name and a release address', () => {
  for (const good of ['0.1.0', '1.2.3', '0.1.0-preview.1', '10.20.30-rc.2']) assert.match(good, RELEASE_VERSION);
  for (const bad of ['', '1.2', 'v1.2.3', '01.2.3', '1.2.3-', '1.2.3+build', '1.2.3 ', 'latest', '1.2.3-a b'])
    assert.doesNotMatch(bad, RELEASE_VERSION);
  assert.equal(archiveName('@egret/engine', '0.1.0-preview.1'), 'egret-engine-0.1.0-preview.1.tgz');
  assert.equal(registryArchiveName('@egret/engine', '7.0.1-rc.3'), 'npm-egret-engine-7.0.1-rc.3.tgz');
  assert.equal(releaseBaseUrl('0.1.0'), 'https://github.com/cnedwin/Egret_rebuild/releases/download/v0.1.0/');
  // A candidate never becomes what `npm install @egret/engine` gives.
  assert.equal(registryTag('7.0.1-rc.3'), 'next');
  assert.equal(registryTag('7.0.1'), 'latest');
});

test('RA02 the manifest of an archive has the version, is not private, and names workspace packages by address', () => {
  const names = new Set(['@egret/contracts', '@egret/runtime', '@egret/engine']);
  const source = {
    name: '@egret/engine',
    version: '0.0.0',
    private: true,
    type: 'module',
    license: 'Apache-2.0',
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    imports: { '#x': './dist/x.js' },
    scripts: { prepare: 'x' },
    devDependencies: { y: '1' },
    dependencies: { '@egret/contracts': 'workspace:*', '@egret/runtime': 'workspace:*', 'robust-predicates': '3.0.3' }
  };
  const out = releaseManifest(source, '0.2.0', 'https://example.test/r/', names);
  assert.equal(out.version, '0.2.0');
  assert.equal('private' in out, false);
  assert.equal('scripts' in out, false);
  assert.equal('devDependencies' in out, false);
  assert.deepEqual(out.exports, source.exports);
  assert.deepEqual(out.imports, source.imports);
  assert.equal(out.license, 'Apache-2.0');
  assert.deepEqual(out.dependencies, {
    '@egret/contracts': 'https://example.test/r/egret-contracts-0.2.0.tgz',
    '@egret/runtime': 'https://example.test/r/egret-runtime-0.2.0.tgz',
    'robust-predicates': '3.0.3'
  });
  assert.deepEqual(out.files, [
    'dist',
    'README.md',
    'README.zh-CN.md',
    'LICENSE',
    'NOTICE',
    'llms.txt',
    'guide',
    'tools',
    'engine-version.json'
  ]);
  // For the registry the same packages are named by the version alone.
  assert.deepEqual(releaseManifest(source, '0.2.0', null, names).dependencies, {
    '@egret/contracts': '0.2.0',
    '@egret/runtime': '0.2.0',
    'robust-predicates': '3.0.3'
  });
  // A manifest that names no licence gets the first-party one; one that names its own keeps it.
  const { license, ...unlicensed } = source;
  assert.equal(license, 'Apache-2.0');
  assert.equal(releaseManifest({ ...unlicensed }, '0.2.0', null, names).license, 'Apache-2.0');
  assert.equal(releaseManifest({ ...unlicensed, license: 'MIT' }, '0.2.0', null, names).license, 'MIT');
  assert.equal(source.private, true);
  assert.equal(source.version, '0.0.0');
  // A workspace package that the release does not hold cannot be named by an address.
  assert.throws(
    () =>
      releaseManifest(
        { name: 'a', version: '0.0.0', dependencies: { '@egret/other': 'workspace:*' } },
        '0.2.0',
        'https://example.test/r/',
        names
      ),
    coded('RELEASE_DEPENDENCY')
  );
});

test('RA03 what is not a release is refused before anything is written', () => {
  const out = path.join(os.tmpdir(), 'egret-release-test-' + process.pid + '-refused');
  for (const version of ['v0.1.0', '0.1', '', undefined, 1])
    assert.throws(() => packRelease({ version, out }), coded('RELEASE_VERSION'));
  for (const baseUrl of ['http://example.test/r/', 'https://example.test/r', 'ftp://x/', 'relative/', ''])
    assert.throws(() => packRelease({ version: '0.1.0', out, baseUrl }), coded('RELEASE_BASE_URL'));
  assert.equal(fs.existsSync(out), false);
  const mismatch = { version: '0.1.0', out, sourceCommit: checkout ? '0'.repeat(40) : undefined };
  assert.throws(() => packRelease(mismatch), coded('SINGLE_FILE_GUIDE'));
  assert.throws(() => verifyRelease(mismatch), coded('SINGLE_FILE_GUIDE'));
  assert.throws(() => packRelease({ version: '0.1.0', out: os.tmpdir() }), coded('RELEASE_OUT'));
});

test('RA04 each archive holds the built files, the licence and the notice, and release.json records it', {
  skip: !built && 'the packages are not built'
}, () => {
  const out = path.join(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'egret-release-test-')), 'release');
  try {
    const record = packRelease({ version: '0.3.0-test.1', out, sourceCommit: checkout ? undefined : 'ba'.repeat(20) });
    assert.deepEqual(
      record.packages.map(item => item.name),
      RELEASE_PACKAGES.map(name => '@egret/' + name)
    );
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'release.json'), 'utf8')), record);
    assert.equal(record.baseUrl, releaseBaseUrl('0.3.0-test.1'));
    for (const item of record.packages) {
      const files = archiveFiles(path.join(out, item.file)),
        names = [...files.keys()],
        manifest = manifestOf(path.join(out, item.file));
      assert.equal(fs.statSync(path.join(out, item.file)).size, item.bytes);
      assert.equal(item.install, record.baseUrl + item.file);
      for (const required of [
        'package/package.json',
        'package/LICENSE',
        'package/NOTICE',
        'package/llms.txt',
        'package/dist/index.js',
        'package/dist/index.d.ts'
      ])
        assert.ok(files.has(required), item.file + ' lacks ' + required);
      assert.deepEqual(
        names.filter(name => {
          if (/^package\/(dist\/|package\.json$|LICENSE$|NOTICE$|llms\.txt$|README(\.zh-CN)?\.md$)/.test(name))
            return false;
          const kit = /^package\/(guide\/|tools\/(egret-guide|guide-cli|install)\.mjs$|engine-version\.json$)/;
          return item.name !== '@egret/engine' || !kit.test(name);
        }),
        [],
        item.file
      );
      assert.deepEqual(
        names.filter(name => /\.(map|tsbuildinfo|ts)$/.test(name) && !name.endsWith('.d.ts')),
        [],
        item.file
      );
      const rawTar = zlib.gunzipSync(fs.readFileSync(path.join(out, item.file))).toString('latin1');
      assert.equal(rawTar.includes('sourceMappingURL='), false, item.file + ' retains dangling sourceMappingURL');
      assert.equal(manifest.version, '0.3.0-test.1');
      assert.equal('private' in manifest, false);
      for (const [name, range] of Object.entries(manifest.dependencies ?? {}))
        if (name.startsWith('@egret/')) assert.equal(range, record.baseUrl + archiveName(name, '0.3.0-test.1'));
      // Every entry the manifest names is a file of the archive.
      const targets = [];
      const walk = value => {
        if (typeof value === 'string') targets.push(value);
        else if (value && typeof value === 'object') Object.values(value).forEach(walk);
      };
      walk(manifest.exports);
      walk(manifest.imports);
      for (const target of targets)
        assert.ok(files.has('package/' + target.replace(/^\.\//, '')), item.name + ' names ' + target);
      assert.ok(typeof manifest.license === 'string' && manifest.license.length > 0, item.name + ' names no licence');
      // The registry archive holds the same files; its manifest names the release's packages by version.
      const row = record.registry.find(entry => entry.name === item.name);
      assert.equal(row.file, registryArchiveName(item.name, '0.3.0-test.1'));
      assert.equal(row.tag, 'next');
      assert.equal(fs.statSync(path.join(out, row.file)).size, row.bytes);
      const registryFiles = archiveFiles(path.join(out, row.file)),
        registryManifest = manifestOf(path.join(out, row.file));
      files.delete('package/package.json');
      registryFiles.delete('package/package.json');
      assert.deepEqual([...registryFiles], [...files], row.file);
      for (const [name, range] of Object.entries(registryManifest.dependencies ?? {}))
        assert.equal(range, name.startsWith('@egret/') ? '0.3.0-test.1' : manifest.dependencies[name], row.file);
      assert.deepEqual({ ...registryManifest, dependencies: undefined }, { ...manifest, dependencies: undefined });
    }
    assert.deepEqual(
      record.registry.map(item => item.name),
      record.packages.map(item => item.name)
    );
    // What publishes the registry archives holds each to its record, and refuses one that is not.
    assert.deepEqual(
      checkRegistryRelease(out).map(item => item.name + '@' + item.version + ' ' + item.tag),
      record.packages.map(item => item.name + '@0.3.0-test.1 next')
    );
    assert.deepEqual(
      checkRegistryRelease(out, true)
        .slice(-2)
        .map(row => row.name),
      ['@egret/guide', 'create-egret']
    );
    const entry = archiveFiles(path.join(out, record.packages[0].file)).get('package/llms.txt');
    for (const item of [...record.agentTools, ...record.packages]) {
      const files = archiveFiles(path.join(out, item.file));
      assert.equal(files.get('package/llms.txt'), entry);
      if (['@egret/engine', '@egret/guide', 'create-egret'].includes(item.name)) {
        for (const file of [
          'guide/index.txt',
          'guide/cases.json',
          'tools/guide-cli.mjs',
          'guide/cards/input/play-touch-button.txt'
        ])
          assert.ok(files.has('package/' + file), item.name + ' lacks ' + file);
        assert.ok(![...files.keys()].some(name => name.startsWith('package/guide/studies/')));
      }
    }
    const guide = path.join(out, record.agentTools[0].file);
    const intact = fs.readFileSync(guide);
    fs.appendFileSync(guide, 'changed');
    assert.throws(() => checkRegistryRelease(out, true), coded('REGISTRY_DIGEST'));
    fs.writeFileSync(guide, intact);
    const engine = path.join(out, registryArchiveName('@egret/engine', '0.3.0-test.1'));
    const original = fs.readFileSync(engine);
    fs.copyFileSync(path.join(out, archiveName('@egret/engine', '0.3.0-test.1')), engine);
    assert.throws(() => checkRegistryRelease(out), coded('REGISTRY_DIGEST'));
    fs.writeFileSync(engine, original);
    checkRegistryRelease(out);
    // The release index binds the tagged package set and browser packer's verified bytes to the same commit.
    const version = record.version;
    const sourceCommit = record.guideCommit;
    const report = { version, files: {}, guide: { sourceCommit } };
    const reportFile = path.join(path.dirname(out), 'report.json');
    for (const name of ['egret2d.js', 'egret2d.mjs', 'egret3d.js', 'egret3d.mjs']) {
      const bytes = Buffer.from('/*! Egret engine ' + version + ', fixture */\n');
      fs.writeFileSync(path.join(out, name), bytes);
      report.files[name] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    }
    fs.writeFileSync(reportFile, JSON.stringify(report));
    for (const name of ['egret-browser.zip', 'egret-first-game.zip']) fs.writeFileSync(path.join(out, name), name);
    assert.throws(() => recordReleaseAssets(out, reportFile, version, '0'.repeat(40)), /llms.txt source/);
    recordReleaseAssets(out, reportFile, version, sourceCommit);
    const complete = JSON.parse(fs.readFileSync(path.join(out, 'release.json'), 'utf8'));
    assert.equal(complete.sourceCommit, sourceCommit);
    assert.deepEqual(complete.packages, record.packages);
    assert.deepEqual(
      complete.assets.map(row => row.file),
      [...Object.keys(report.files), 'egret-browser.zip', 'egret-first-game.zip']
    );
    for (const row of complete.assets) {
      const bytes = fs.readFileSync(path.join(out, row.file));
      assert.equal(row.bytes, bytes.length);
      assert.equal(row.sha256, createHash('sha256').update(bytes).digest('hex'));
    }
    assert.throws(() => recordReleaseAssets(out, reportFile, '1.0.0', sourceCommit));
    fs.appendFileSync(path.join(out, 'egret2d.js'), 'stale');
    assert.throws(() => recordReleaseAssets(out, reportFile, version, sourceCommit), /egret2d.js/);

    // The repository's own manifests are as they were.
    for (const name of RELEASE_PACKAGES) {
      const own = JSON.parse(
        fs.readFileSync(new URL('../../packages/' + name + '/package.json', import.meta.url), 'utf8')
      );
      assert.equal(own.private, true);
      assert.equal(own.version, '0.0.0');
    }
  } finally {
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }
});

test('trusted publishing is refused outside a GitHub Actions job that may ask for an OIDC token', () => {
  const oidc = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://token.invalid/', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request' };
  assertTrustedPublishing(oidc);
  assert.throws(() => assertTrustedPublishing({}), coded('REGISTRY_TRUSTED'));
  assert.throws(
    () => assertTrustedPublishing({ ACTIONS_ID_TOKEN_REQUEST_URL: oidc.ACTIONS_ID_TOKEN_REQUEST_URL }),
    coded('REGISTRY_TRUSTED')
  );
  // A token setup-node writes for a registry would be sent in place of the one npm exchanges.
  assert.throws(() => assertTrustedPublishing({ ...oidc, NODE_AUTH_TOKEN: 'token' }), coded('REGISTRY_TRUSTED'));
});

test('a version the registry does not serve yet is read again until it does, and not for ever', () => {
  const answers = [undefined, undefined, 'sha512-served'];
  let asked = 0;
  assert.equal(
    readBack(() => answers[asked++], 5, 1),
    'sha512-served'
  );
  assert.equal(asked, 3);
  asked = 0;
  assert.equal(
    readBack(() => (asked++, undefined), 4, 1),
    undefined
  );
  assert.equal(asked, 4);
  // A successful publish can take more than five minutes to appear on the public endpoint.
  asked = 0;
  assert.equal(
    readBack(() => (++asked === 46 ? 'sha512-delayed' : undefined), undefined, 0),
    'sha512-delayed'
  );
  asked = 0;
  assert.equal(
    readBack(() => (asked++, 'sha512-at-once'), 4, 60_000),
    'sha512-at-once'
  );
  assert.equal(asked, 1);
});
