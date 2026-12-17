// SPDX-License-Identifier: Apache-2.0
// node Wing/scripts/public-registry.mjs <plan|wait> <archive-directory> <wing-vX.Y.Z> <source-commit>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { logicalPath } from '../../tools/lib/file-identity.mjs';

const name = '@egret/wing';
const registry = 'https://registry.npmjs.org';
const metadata = registry + '/@egret%2fwing/';
const stable = /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/;

async function readArchive(directory, tag, source) {
  const dir = fs.realpathSync(directory);
  function regularFile(relative) {
    const file = path.join(dir, logicalPath(relative));
    assert.ok(
      fs.readdirSync(dir).includes(relative) && fs.lstatSync(file).isFile(),
      'Expected regular file: ' + relative
    );
    return file;
  }
  const receipt = JSON.parse(fs.readFileSync(regularFile('wing-packages.json'), 'utf8'));
  const { version, payloadSha256 } = receipt;
  assert.match(version, stable);
  assert.equal(tag, 'wing-v' + version);
  assert.equal(receipt.tag, tag);
  assert.match(source, /^[0-9a-f]{40}$/);
  assert.equal(receipt.sourceCommit, source);
  assert.match(payloadSha256, /^[0-9a-f]{64}$/);
  const entries = receipt.packages.filter(item => item.name === name);
  assert.equal(entries.length, 1, 'Expected one canonical Wing package');
  const [entry] = entries;
  assert.equal(entry.registry, registry);
  assert.equal(entry.file, 'egret-wing-' + version + '.tgz');
  const file = regularFile(entry.file);
  assert.equal(fs.statSync(file).size, entry.bytes);
  const hash = createHash('sha512');
  for await (const bytes of fs.createReadStream(file)) hash.update(bytes);
  const integrity = 'sha512-' + hash.digest('base64');
  assert.equal(entry.integrity, integrity, 'Tarball sha512 differs from receipt');
  // GNU tar treats an archive argument containing a Windows drive colon as a remote host.
  const member = execFileSync('tar', ['-xOzf', entry.file, 'package/package.json'], { cwd: dir, encoding: 'utf8' });
  const manifest = JSON.parse(member);
  const wingRelease = { tag, payloadSha256 };
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, version);
  assert.equal(
    manifest.repository?.url,
    'git+https://github.com/cnedwin/Egret_rebuild.git',
    'Unexpected release repository URL'
  );
  assert.deepEqual(manifest.publishConfig, { registry, access: 'public' });
  assert.deepEqual(manifest.wingRelease, wingRelease);
  return { version, wingRelease, integrity, tarball: registry + '/' + name + '/-/wing-' + version + '.tgz' };
}

class Pending extends Error {}

// A range GET exercises the public download while leaving the full install to the consumer job.
async function readPublic(url, signal, probe = false) {
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'manual',
    cache: 'no-store',
    signal,
    headers: probe ? { range: 'bytes=0-0' } : { accept: 'application/json' }
  });
  if (response.status === 200 || (probe && response.status === 206)) {
    if (!probe) return response.json();
    for await (const chunk of response.body) {
      if (chunk.length) {
        assert.equal(chunk[0], 0x1f, 'Public tarball does not start with a gzip header');
        return true;
      }
    }
    throw new Pending('Empty public tarball response');
  }
  await response.body?.cancel();
  if (response.status === 404) return undefined;
  const message = url + ' returned HTTP ' + response.status;
  if ([408, 429].includes(response.status) || response.status >= 500) throw new Pending(message);
  throw new Error(message);
}

function checkExact(manifest, release) {
  assert.equal(manifest?.name, name, 'Unexpected public package');
  assert.equal(manifest.version, release.version, 'Unexpected public version');
  assert.equal(manifest.dist?.integrity, release.integrity, 'Public version integrity collision');
  assert.equal(manifest.dist.tarball, release.tarball, 'Unexpected public tarball URL');
  assert.deepEqual(manifest.wingRelease, release.wingRelease, 'Public release payload or tag collision');
}

async function inspect(mode, release, signal, observed) {
  const exact = await readPublic(metadata + release.version, signal);
  if (exact !== undefined) {
    checkExact(exact, release);
    observed.target = true;
  }
  const latest = await readPublic(metadata + 'latest', signal);
  if (latest === undefined) throw new Pending('Public latest is missing');
  assert.equal(latest?.name, name, 'Unexpected latest package');
  assert.match(latest.version, stable);
  if (latest.version !== release.version) {
    const target = release.version.split('.');
    const current = latest.version.split('.');
    const i = current.findIndex((part, index) => part !== target[index]);
    assert.ok(BigInt(current[i]) < BigInt(target[i]), 'Refusing to move latest backward from ' + latest.version);
    if (mode === 'plan' && !observed.target) return true;
    throw new Pending('Public latest still points to ' + latest.version);
  }
  checkExact(latest, release);
  observed.target = true;
  if (exact === undefined) throw new Pending('Public exact version is missing');
  if (mode === 'wait' && !(await readPublic(release.tarball, signal, true)))
    throw new Pending('Public tarball is missing');
  return false;
}

export async function runPublicRegistry(argv, { output = process.env.GITHUB_OUTPUT, pause = delay } = {}) {
  const [mode, directory, tag, source] = argv;
  assert.ok(
    argv.length === 4 && directory && ['plan', 'wait'].includes(mode),
    'Expected <plan|wait> <archive-directory> <stable-tag> <source-commit>'
  );
  const release = await readArchive(directory, tag, source);
  // Each attempt bounds all three requests together, including reading their bodies.
  // Registry metadata can reach the CDN several minutes before the archive.
  // Bound the verification window independently of publish authorization.
  const attempts = mode === 'plan' ? 3 : 100;
  const deadline = performance.now() + 17 * 60 * 1000;
  // A later cache miss cannot authorize publication after either endpoint has served this version.
  const observed = { target: false };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const signal = AbortSignal.timeout(15000);
    try {
      const publish = await inspect(mode, release, signal, observed);
      if (mode === 'plan') fs.appendFileSync(output, 'publish=' + publish + '\n');
      return;
    } catch (error) {
      const transient =
        error instanceof Pending || error === signal.reason || (error instanceof TypeError && error.cause);
      if (!transient || attempt === attempts || performance.now() + 10000 >= deadline) throw error;
      await pause(10000);
    }
  }
}

if (import.meta.main) await runPublicRegistry(process.argv.slice(2));
