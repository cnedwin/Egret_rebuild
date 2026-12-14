// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, createHash, verify } from 'node:crypto';
import { appleCli, appleToken } from '../server/apple-release.mjs';

const ipaFixture = 'PK\x03\x04package';
const hash = data => createHash('sha256').update(data).digest('hex');
function sample(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-apple-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = {
    'export/Game.ipa': ipaFixture,
    'symbols/scene.js.map': 'map',
    'Game.xcarchive/dSYMs/EgretPlayer.app.dSYM/Contents/Resources/DWARF/EgretPlayer': 'dwarf'
  };
  const receipt = {
    archive: 'Game.xcarchive',
    displayName: 'Island',
    iosPlugins: [],
    privacyManifest: false,
    distribution: 'app-store-connect',
    uploaded: false,
    distributionSigned: true,
    archivedApp: {
      displayName: 'Island',
      developmentProfileVerified: true,
      signedArm64: true,
      sceneSha256: hash('game')
    },
    method: 'xcodebuild -exportArchive',
    destination: 'export',
    exportedApp: {
      displayName: 'Island',
      distributionProfileVerified: true,
      signedArm64: true,
      sceneSha256: hash('game')
    },
    version: '1.2.3',
    versionCode: 12,
    bundleIdentifier: 'com.example.island',
    ipa: 'export/Game.ipa',
    ipaBytes: Buffer.byteLength(ipaFixture),
    ipaSha256: hash(ipaFixture),
    releaseCheck: {
      privacy: { ok: true, status: 'pass', issues: [] },
      ok: true,
      artifact: 'exported-ipa',
      appleValidated: false,
      status: 'pass',
      issues: []
    },
    symbols: {
      dsym: 'Game.xcarchive/dSYMs/EgretPlayer.app.dSYM',
      sourceMap: 'symbols/scene.js.map',
      executableUUID: '2148C972-D815-44B1-A246-2A2BF8BA4A06',
      sceneSha256: hash('game'),
      sourceMapSha256: hash('map'),
      dsymSha256: hash('dwarf')
    }
  };
  function write(file, data) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof data === 'string' ? data : JSON.stringify(data));
  }
  for (const [file, data] of Object.entries(files)) write(file, data);
  write('symbols/source-map.json', { schemaVersion: 1, sceneSha256: hash('game'), sourceMapSha256: hash('map') });
  write('package-receipt.json', receipt);
  write('release-check.json', receipt.releaseCheck);
  const calls = [];
  const beta = { type: 'buildBetaDetails', id: 'beta', attributes: { internalBuildState: 'READY_FOR_BETA_TESTING' } };
  const group = {
    id: 'internal',
    type: 'betaGroups',
    attributes: { isInternalGroup: true, hasAccessToAllBuilds: false }
  };
  const app = { id: '12345', type: 'apps', attributes: { bundleId: receipt.bundleIdentifier } };
  const build = {
    type: 'builds',
    id: 'b1',
    attributes: { version: '12', processingState: 'VALID', expired: false },
    relationships: { buildBetaDetail: { data: { id: 'beta', type: beta.type } } }
  };
  const ports = {
    async tool(phase, file) {
      calls.push(phase);
      assert.equal(hash(fs.readFileSync(file)), receipt.ipaSha256);
    },
    async request(url, body) {
      calls.push(url);
      if (url.startsWith('apps?')) return { data: [app] };
      if (url.startsWith('builds?')) {
        const params = new URLSearchParams(url.split('?')[1]);
        for (const [key, value] of Object.entries({
          app: app.id,
          version: '12',
          'preReleaseVersion.platform': 'IOS',
          'preReleaseVersion.version': '1.2.3'
        }))
          assert.equal(params.get('filter[' + key + ']'), value);
        return { data: [build], included: [beta] };
      }
      if (url === 'betaGroups/internal/app') return { data: app };
      if (url === 'betaGroups/internal') return { data: group };
      assert.equal(url, 'betaGroups/internal/relationships/builds');
      assert.deepEqual(body, { data: [{ type: 'builds', id: 'b1' }] });
    }
  };
  const confirm = ['--confirm', receipt.ipaSha256];
  const run = (op, ...args) => appleCli([op, dir, ...args], {}, ports);
  return { dir, run, calls, confirm, group, beta, build, receipt, write, ports };
}

test('local inspection never transmits data and refuses substituted signatures, paths, IPA and maps', async t => {
  const { run, calls, write, receipt, dir } = sample(t);
  const check = await run('inspect');
  assert.equal(check.appleValidated, false);
  assert.equal(check.ipaSha256, receipt.ipaSha256);
  await assert.rejects(appleCli(['validate', dir], {}), /EGRET_ASC_/);
  for (const change of [
    { distributionSigned: false },
    { distribution: 'debugging' },
    { archive: 'Other.xcarchive' },
    { displayName: 'Other' },
    { releaseCheck: { ok: true, artifact: 'archive' } },
    { ipa: 'export/../Game.ipa' },
    { exportedApp: { signedArm64: true, developmentProfileVerified: true } },
    { ipaBytes: 1 }
  ]) {
    write('package-receipt.json', { ...receipt, ...change });
    await assert.rejects(run('validate'));
  }
  write('package-receipt.json', receipt);
  write('export/Game.ipa', 'mutated');
  await assert.rejects(run('validate'));
  write('export/Game.ipa', ipaFixture);
  write('symbols/scene.js.map', 'mutated');
  await assert.rejects(run('validate'));
  assert.deepEqual(calls, []);
});

test('upload validates the pinned package first, stops on denial and never starts testing', async t => {
  const { run, calls, confirm, ports } = sample(t);
  await assert.rejects(run('upload'), /confirm/);
  await assert.rejects(run('upload', '--confirm', 'x'), /confirm/);
  assert.deepEqual(calls, []);
  assert.equal((await run('upload', ...confirm)).uploaded, true);
  assert.deepEqual(calls, ['validate', 'upload']);
  ports.tool = async phase => {
    assert.equal(phase, 'validate');
    throw Error('refused');
  };
  await assert.rejects(run('upload', ...confirm), /refused/);
});

test('status separates processing, internal availability and App Review, with explicit internal group scope', async t => {
  const { run, calls, beta, confirm, group, build } = sample(t);
  assert.equal((await run('status')).internalBuildState, 'READY_FOR_BETA_TESTING');
  const distribute = () => run('distribute', '--internal-group', group.id, ...confirm);
  await assert.rejects(run('distribute', '--internal-group', group.id));
  group.attributes.isInternalGroup = false;
  await assert.rejects(distribute());
  group.attributes.isInternalGroup = true;
  beta.attributes.internalBuildState = 'MISSING_EXPORT_COMPLIANCE';
  await assert.rejects(distribute());
  beta.attributes.internalBuildState = 'READY_FOR_BETA_TESTING';
  build.attributes.expired = true;
  await assert.rejects(distribute());
  build.attributes.expired = false;
  assert.equal((await distribute()).groupAssigned, true);
  assert.equal(calls.filter(call => call.includes('/relationships/builds')).length, 1);
});

test('short-lived App Store Connect team tokens use ES256 and raw P-256 signatures', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const [head, data, signature] = appleToken('ABCD123456', 'issuer', privateKey).split('.');
  const payload = JSON.parse(Buffer.from(data, 'base64url'));
  assert.equal(payload.aud, 'appstoreconnect-v1');
  assert.equal(payload.iss, 'issuer');
  assert.ok(payload.exp - payload.iat <= 600);
  assert.ok(
    verify(
      'sha256',
      Buffer.from(head + '.' + data),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url')
    )
  );
});
