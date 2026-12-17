// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runPublicRegistry } from '../scripts/public-registry.mjs';

const name = '@egret/wing';
const registry = 'https://registry.npmjs.org';
const version = '1.10.0';
const tag = 'wing-v' + version;
const source = 'a'.repeat(40);
const file = 'egret-wing-' + version + '.tgz';
const tarball = registry + '/@egret/wing/-/wing-' + version + '.tgz';
const metadata = registry + '/@egret%2fwing/';

function fixture(t, changeManifest = () => {}) {
  const tmp = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'wing-registry-'));
  t.after(() => tmp.remove());
  const dir = tmp.path;
  const payloadSha256 = createHash('sha256')
    .update('README.md\0' + '4\0Wing')
    .digest('hex');
  const manifest = {
    name,
    version,
    repository: { url: 'git+https://github.com/cnedwin/Egret_rebuild.git' },
    wingRelease: { tag, payloadSha256 },
    publishConfig: { registry, access: 'public' }
  };
  changeManifest(manifest);
  fs.mkdirSync(path.join(dir, 'package'));
  fs.writeFileSync(path.join(dir, 'package', 'package.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(dir, 'package', 'README.md'), 'Wing');
  execFileSync('tar', ['-czf', file, 'package'], { cwd: dir });
  const bytes = fs.readFileSync(path.join(dir, file));
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  const entry = { name, registry, file, integrity, bytes: bytes.length, files: 2 };
  const receipt = { tag, sourceCommit: source, version, payloadSha256, packages: [entry] };
  const save = () => fs.writeFileSync(path.join(dir, 'wing-packages.json'), JSON.stringify(receipt));
  save();
  const exact = { ...manifest, dist: { integrity, tarball } };
  const output = path.join(dir, 'output');
  const run = (mode, pause = () => assert.fail('unexpected retry')) =>
    runPublicRegistry([mode, dir, tag, source], { output, pause });
  return { dir, receipt, entry, save, exact, output, run };
}

// Route requests by their complete public URL, including the independent metadata reads.
function serve(t, getLatest, getExact, getTar = () => assert.fail('unexpected tarball request')) {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    assert.equal(new Headers(options.headers).has('authorization'), false);
    if (url === tarball) {
      assert.equal(new Headers(options.headers).get('range'), 'bytes=0-0');
      return getTar();
    }
    assert.ok([metadata + 'latest', metadata + version].includes(url), url);
    const value = url.endsWith('/latest') ? getLatest() : getExact();
    return typeof value === 'number' ? new Response(null, { status: value }) : Response.json(value);
  });
}

test('plan permits an upgrade and skips identical latest without overwriting earlier step outputs', async t => {
  const { exact, output, run } = fixture(t);
  let latest = { name, version: '1.9.9' };
  let target = 404;
  serve(
    t,
    () => latest,
    () => target
  );
  fs.writeFileSync(output, 'previous=yes\n');
  await run('plan');
  latest = target = exact;
  await run('plan');
  assert.equal(fs.readFileSync(output, 'utf8'), 'previous=yes\npublish=true\npublish=false\n');
});

test('plan retries temporary metadata errors and waits for matching latest and exact', async t => {
  const { exact, output, run } = fixture(t);
  let round = 0;
  serve(
    t,
    () => exact,
    () => [503, 404, exact][round]
  );
  await run('plan', () => {
    round++;
  });
  assert.equal(round, 2);
  assert.equal(fs.readFileSync(output, 'utf8'), 'publish=false\n');
});

test('after seeing the target, plan cannot publish on a stale cache miss', async t => {
  const { exact, output, run } = fixture(t);
  let round = 0;
  serve(
    t,
    () => (round === 2 ? exact : { name, version: '1.9.0' }),
    () => (round === 1 ? 404 : exact)
  );
  await run('plan', () => {
    round++;
  });
  assert.equal(round, 2);
  assert.equal(fs.readFileSync(output, 'utf8'), 'publish=false\n');
});

test('plan refuses permanent registry conflicts on the first attempt', async t => {
  const { exact, output, run } = fixture(t);
  let latest, target, reason;
  serve(
    t,
    () => latest,
    () => target
  );
  for ([latest, target, reason] of [
    [{ name, version: '2.0.0' }, 404, /backward/],
    [{ name, version: '1.9.0-rc.1' }, 404, /stable|match/i],
    [exact, { ...exact, version: '1.9.0' }, /Unexpected public version/],
    [exact, { ...exact, dist: { ...exact.dist, integrity: 'wrong' } }, /integrity collision/],
    [
      { ...exact, wingRelease: { ...exact.wingRelease, payloadSha256: '0'.repeat(64) } },
      exact,
      /payload or tag collision/
    ],
    [exact, { ...exact, dist: { ...exact.dist, tarball: 'https://npm.pkg.github.com/wing.tgz' } }, /tarball URL/]
  ]) {
    await assert.rejects(run('plan'), reason);
    assert.equal(fs.existsSync(output), false);
  }
});

test('local validation binds the receipt and tarball before contacting npm', async t => {
  const { dir, receipt, entry, save, run } = fixture(t);
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  for (const [object, field, value] of [
    [receipt, 'sourceCommit', 'b'.repeat(40)],
    [receipt, 'tag', 'wing-v1.0.0'],
    [receipt, 'version', '1.0.0'],
    [receipt, 'payloadSha256', '0'.repeat(64)],
    [receipt, 'packages', [entry, entry]],
    [entry, 'name', '@cnedwin/egret-wing'],
    [entry, 'file', '../' + file],
    [entry, 'registry', 'https://npm.pkg.github.com']
  ]) {
    const original = object[field];
    object[field] = value;
    save();
    await assert.rejects(run('plan'));
    object[field] = original;
  }
  save();
  const archive = path.join(dir, file);
  const changed = fs.readFileSync(archive);
  changed[0] ^= 1;
  fs.writeFileSync(archive, changed);
  await assert.rejects(run('plan'), /integrity|sha512/i);
  assert.equal(network.mock.callCount(), 0);
});

test('a correctly hashed archive must itself declare the canonical name and publication settings', async t => {
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  for (const overrides of [{ name: '@cnedwin/egret-wing' }, { publishConfig: { registry, access: 'restricted' } }]) {
    const { run } = fixture(t, manifest => Object.assign(manifest, overrides));
    await assert.rejects(run('plan'));
  }
  assert.equal(network.mock.callCount(), 0);
});

test('OIDC repository URL must exactly match the release repository before contacting npm', async t => {
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  for (const repository of [undefined, { url: 'git+https://github.com/another-owner/Egret_rebuild.git' }]) {
    const { run } = fixture(t, manifest => {
      manifest.repository = repository;
    });
    await assert.rejects(run('plan'), /repository URL/);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('wait tolerates independent metadata lag and five minutes of tarball lag', async t => {
  const { exact, output, run } = fixture(t);
  let round = 0;
  serve(
    t,
    () => (round === 0 ? { name, version: '1.9.0' } : exact),
    () => (round === 1 ? 404 : exact),
    () =>
      round < 30
        ? new Response(null, { status: round === 2 ? 503 : 404 })
        : new Response(new Uint8Array([31]), { status: 206 })
  );
  await run('wait', ms => {
    assert.equal(ms, 10000);
    round++;
  });
  assert.equal(round, 30);
  assert.equal(fs.existsSync(output), false);
});

test('wait stops immediately on an immutable collision even while latest lags', async t => {
  const { exact, run } = fixture(t);
  serve(
    t,
    () => ({ name, version: '1.9.0' }),
    () => ({ ...exact, dist: { ...exact.dist, integrity: 'wrong' } })
  );
  let retries = 0;
  await assert.rejects(
    run('wait', () => {
      retries++;
    }),
    /integrity|collision/i
  );
  assert.equal(retries, 0);
});

test('slow metadata reads leave time for installation without authorizing a publish', async t => {
  const { run, output } = fixture(t);
  let now = 0;
  let pauses = 0;
  t.mock.method(performance, 'now', () => now);
  serve(
    t,
    () => 404,
    () => 404
  );
  await assert.rejects(
    run('wait', ms => {
      pauses++;
      now += 17 * 60 * 1000 - ms;
    }),
    /latest is missing/
  );
  assert.equal(pauses, 1);
  assert.equal(fs.existsSync(output), false);
});

test('persistent CDN misses exhaust each retry budget without setting publish', async t => {
  const { run, output } = fixture(t);
  let attempts;
  serve(
    t,
    () => {
      attempts++;
      return 404;
    },
    () => 404
  );
  for (const [mode, expected] of [
    ['plan', 3],
    ['wait', 100]
  ]) {
    let pauses = 0;
    attempts = 0;
    await assert.rejects(
      run(mode, ms => {
        assert.equal(ms, 10000);
        assert.ok(++pauses < expected);
      }),
      /latest is missing/
    );
    assert.equal(attempts, expected);
    assert.equal(pauses, expected - 1);
    assert.equal(fs.existsSync(output), false);
  }
});

test('wait rejects a redirected tarball without a retry or a second download URL', async t => {
  const { exact, run } = fixture(t);
  serve(
    t,
    () => exact,
    () => exact,
    () => Response.redirect('https://example.org/wing.tgz')
  );
  await assert.rejects(run('wait'), /HTTP 302/);
});
