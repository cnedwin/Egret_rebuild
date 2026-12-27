// SPDX-License-Identifier: Apache-2.0
// From a full checkout with Wing's locked dependencies installed, run
// node GameServer/release/verify-studio.mjs <engine-release-directory>
// Supply release.json, egret-browser.zip and the three GitHub package archives.
// The reviewed EGS receipt pins the inputs. This offline check never updates it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fingerprintFile } from '../../tools/lib/file-identity.mjs';
import { PACKED_PACKAGES, PACKAGES_TSCONFIG, thirdPartyDependencies } from '../../Wing/server/engine-packer.mjs';
import { extractPackage } from '../../Wing/server/engine-versions.mjs';

assert.equal(process.argv.length, 3, 'Expected an engine release directory');
const input = realpathSync(process.argv[2]);
const root = realpathSync(resolve(import.meta.dirname, '../..'));
const wing = join(root, 'Wing');
const json = file => JSON.parse(readFileSync(file));
const studio = json(join(root, 'GameServer/vendor/studio-engine.json'));
const engine = json(join(root, 'GameServer/vendor/package.json'));
const { version, sourceCommit, bundler } = studio;
assert.equal(studio.profile, 'studio');
assert.equal(engine.name, '@egret/2d');
assert.equal(engine.version, version);
assert.match(version, /^7\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
assert.match(sourceCommit, /^[0-9a-f]{40}$/);
assert.equal(bundler, 'esbuild ' + json(join(wing, 'node_modules/esbuild/package.json')).version);
const modulePath = 'GameServer/vendor/egret2d.mjs';
const { sha256 } = fingerprintFile(root, modulePath);
assert.equal(sha256, studio.sha256['egret2d.mjs'], modulePath);

function checked(file, digest) {
  assert.equal(fingerprintFile(input, file).sha256, digest, file);
  // Bind the exact buffer passed to the extractor even if the download changes concurrently.
  const bytes = readFileSync(join(input, file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, file);
  return bytes;
}

const release = JSON.parse(checked('release.json', studio.releaseJsonSha256));
assert.equal(release.schemaVersion, 1);
assert.equal(release.version, version);
assert.equal(release.sourceCommit, sourceCommit);
function archive(rows, file, digest) {
  const matches = rows.filter(row => row.file === file);
  assert.equal(matches.length, 1, file);
  assert.equal(matches[0].sha256, digest, file);
  const bytes = checked(file, digest);
  assert.equal(bytes.length, matches[0].bytes, file);
  return bytes;
}

// Studio is built from the packages. The browser zip is a separate release asset.
archive(release.assets, 'egret-browser.zip', studio.browserZipSha256);
const archives = PACKED_PACKAGES.map(key => {
  const name = '@egret/' + key;
  const rows = release.packages.filter(row => row.name === name);
  assert.equal(rows.length, 1, name);
  return { key, name, bytes: archive(rows, 'egret-' + key + '-' + version + '.tgz', studio.packages[name]) };
});

// Verify every input before extraction. Only Wing's child process loads the engine modules.
const work = mkdtempSync(join(tmpdir(), 'egs-studio-'));
try {
  const packagesDir = join(work, 'packages'), out = join(work, 'out'), report = join(work, 'report.json');
  for (const { key, name, bytes } of archives) {
    const dest = join(packagesDir, key);
    extractPackage(bytes, dest, name);
    const manifest = json(join(dest, 'package.json'));
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, version);
  }
  const dependency = 'node_modules/robust-predicates';
  const installed = json(join(wing, dependency, 'package.json'));
  assert.deepEqual(thirdPartyDependencies(packagesDir), new Map([['robust-predicates', installed.version]]));
  cpSync(join(wing, dependency), join(packagesDir, dependency), { recursive: true });
  writeFileSync(join(packagesDir, 'tsconfig.json'), JSON.stringify(PACKAGES_TSCONFIG));
  const request = join(work, 'request.json');
  writeFileSync(request, JSON.stringify({ version, packagesDir, out, report }));
  execFileSync(process.execPath, [join(wing, 'server/engine-packer.mjs'), request], { stdio: 'inherit' });
  const built = json(report);
  assert.equal(built.version, version);
  assert.equal(built.bundler, bundler);
  assert.deepEqual(built.missingEntries, []);
  assert.deepEqual(built.missingExports.egret2d, []);
  assert.ok(readFileSync(join(out, 'egret2d/egret2d.mjs')).equals(readFileSync(join(root, modulePath))),
    'The rebuilt Studio module differs from the EGS module');
  assert.equal(built.files['egret2d/egret2d.mjs'].sha256, sha256);
  console.log(JSON.stringify({ version, sourceCommit, bundler, sha256 }));
} finally {
  rmSync(work, { recursive: true, force: true });
}
