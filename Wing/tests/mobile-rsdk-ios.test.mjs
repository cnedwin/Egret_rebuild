// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildRsdkIos } from '../server/rsdk-ios.mjs';

function fixture(t) {
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'wing-rsdk-ios-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const icon = Buffer.from('test icon bytes verified before invoking the packager');
  writeFileSync(path.join(cwd, 'icon.png'), icon);
  const receipt = {
    appId: 'dev.sample.game',
    name: '山海·夺天',
    version: '1.1.2',
    versionCode: 42,
    orientation: 'landscape',
    iconSha256: createHash('sha256').update(icon).digest('hex')
  };
  const proof = {
    bundleIdentifier: receipt.appId,
    displayName: receipt.name,
    version: receipt.version,
    versionCode: 42,
    orientation: receipt.orientation,
    distribution: 'organizer',
    archive: 'Game.xcarchive',
    archivedApp: { developmentProfileVerified: true },
    distributionSigned: false
  };
  const calls = [];
  const options = {
    cwd,
    format: 'archive',
    env: {},
    rsdkRoot: path.join(cwd, 'sdk'),
    esbuild: 'bundler',
    receipt,
    async run(exe, args) {
      calls.push({ exe, args });
      mkdirSync(path.join(cwd, 'ios'));
      writeFileSync(path.join(cwd, 'ios', 'package-receipt.json'), JSON.stringify(proof));
    }
  };
  return { options, calls, proof };
}

test('Wing sends the complete release identity to the native iOS packager and keeps an offline archive', async t => {
  const { options, calls } = fixture(t);
  assert.equal(await buildRsdkIos(options), path.join(options.cwd, 'ios', 'Game.xcarchive'));
  const [{ exe, args }] = calls;
  assert.equal(exe, '/usr/bin/python3');
  for (const [flag, value] of Object.entries({
    '--project': path.join(options.cwd, 'game'),
    '--format': 'archive',
    '--bundle-id': 'dev.sample.game',
    '--orientation': 'landscape',
    '--app-icon': path.join(options.cwd, 'icon.png'),
    '--version': '1.1.2',
    '--build-number': '42'
  }))
    assert.equal(args[args.indexOf(flag) + 1], value);
  assert.ok(args.includes('--display-name=山海·夺天'));
  assert.ok(!args.includes('--network'));
});

test('Wing rejects an unexpected export or a mismatched identity in the Organizer receipt', async t => {
  for (const changed of [
    { distribution: 'debugging' },
    { distributionSigned: true },
    { ipa: 'export/Game.ipa' },
    { archive: '../Game.xcarchive' },
    { versionCode: 43 },
    { orientation: 'portrait' },
    { archivedApp: {} }
  ]) {
    const { options, proof } = fixture(t);
    Object.assign(proof, changed);
    await assert.rejects(buildRsdkIos(options), /回执/);
  }
});

test('the servers of a game reach the iOS packager, and a list of the project has to name them all', async t => {
  const { options, calls, proof } = fixture(t);
  options.receipt.servers = ['https://api.example.com', 'wss://game.example.com'];
  Object.assign(proof, {
    distribution: 'debugging',
    ipa: 'export/Game.ipa',
    exportedApp: { developmentProfileVerified: true }
  });
  options.format = 'ipa';
  await buildRsdkIos(options);
  const { args } = calls.pop();
  assert.equal(args[args.indexOf('--network') + 1], path.join(options.cwd, 'network.json'));
  const own = path.join(options.cwd, 'game', 'native', 'ios');
  mkdirSync(own, { recursive: true });
  const origins = ['https://api.example.com'];
  writeFileSync(
    path.join(own, 'network.json'),
    JSON.stringify({ schemaVersion: 2, origins, webSocketRedirects: 'reject' })
  );
  await assert.rejects(buildRsdkIos(options), /请将 wss:\/\/game\.example\.com 加入 native\/ios\/network\.json/);
  assert.equal(calls.length, 0);
});

test('Wing refuses unconfirmed artwork before running Xcode and passes only explicitly requested tuning', async t => {
  const { options, calls, proof } = fixture(t);
  const icon = options.receipt.iconSha256;
  options.receipt.iconSha256 = undefined;
  await assert.rejects(buildRsdkIos(options), /图标/);
  options.receipt.iconSha256 = '0'.repeat(64);
  await assert.rejects(buildRsdkIos(options), /图标/);
  assert.equal(calls.length, 0);
  options.receipt.iconSha256 = icon;
  options.receipt.tuning = {};
  options.format = 'ipa';
  Object.assign(proof, {
    distribution: 'debugging',
    ipa: 'export/Game.ipa',
    exportedApp: { developmentProfileVerified: true }
  });
  assert.equal(await buildRsdkIos(options), path.join(options.cwd, 'ios', 'export', 'Game.ipa'));
  const [{ args }] = calls;
  assert.equal(args[args.indexOf('--network') + 1], path.join(options.cwd, 'network.json'));
});
