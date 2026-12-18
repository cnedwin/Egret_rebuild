// SPDX-License-Identifier: Apache-2.0
import { iosPlugins as configuredPlugins } from '../server/rsdk-project.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildEnvironment } from '../server/mobile-build.mjs';
import { mobileCli } from '../server/mobile-cli.mjs';
import { releaseProject } from '../server/rsdk-project.mjs';
import { publishIosEvidence } from '../server/mobile/ios-evidence.mjs';
import { buildRsdkIos } from '../server/rsdk-ios.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

const root = path.resolve(import.meta.dirname, '../..');
const env = { EGRET_RSDK_ROOT: root, PATH: '' };
const sha = data => createHash('sha256').update(data).digest('hex');
const plugins = JSON.stringify({ schemaVersion: 1, gameCenter: { leaderboardIDs: ['daily'], achievementIDs: [] } });
const manifest = 'native/ios/PrivacyInfo.xcprivacy';
const config = 'native/ios/plugins.json';

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-native-ios-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function write(dir, name, value) {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value);
}

test('the store route is explicit, native-only and scoped to the signing team', async () => {
  const args = ['doctor', 'ios', '--format', 'app-store'];
  assert.match((await mobileCli(['--help'])).usage, /app-store/);
  const status = await mobileCli(args, env);
  assert.equal(status.runtime, 'native');
  assert.equal(status.ready, false);
  assert.ok(status.missing.some(message => /APPLE_TEAM_ID/.test(message)));
  assert.ok(status.missing.every(message => !/请选择 iOS 模拟器/.test(message)));
  assert.equal(status.diagnostics.status, 'blocked');
  await assert.rejects(mobileCli([...args, '--runtime', 'h5'], env), /格式/);
  await assert.rejects(mobileCli(['doctor', 'android', '--format', 'app-store'], env), /格式/);
  const scoped = buildEnvironment(
    {
      APPLE_TEAM_ID: 'TEAM012345',
      EGRET_ANDROID_KEY_ALIAS: 'hidden',
      EGRET_ASC_KEY_ID: 'unused',
      EGRET_ASC_ISSUER_ID: 'unused',
      EGRET_ASC_KEY_FILE: 'unused'
    },
    'app-store'
  );
  assert.deepEqual(scoped, { APPLE_TEAM_ID: 'TEAM012345' });
});

test('repeated native exports bind only owned iOS declarations and sync additions and removals', async t => {
  const dir = folder(t);
  const source = path.join(dir, 'source');
  const out = path.join(dir, 'portable');
  fs.cpSync(path.join(root, 'Wing/games/tidelight'), source, { recursive: true });
  const cli = (action, dest = out, target = 'ios') => mobileCli([action, target, source, '--out', dest], env);
  const portable = () => releaseProject({ projectDir: out, portable: true }, 'ios', 'native', env);
  write(source, manifest, 'plist bytes');
  write(source, 'native/ios/private.p12', 'private');
  const first = await cli('export');
  assert.equal((await cli('export', path.join(dir, 'second'))).sha256, first.sha256);
  assert.equal(fs.readFileSync(path.join(out, 'game', manifest), 'utf8'), 'plist bytes');
  assert.deepEqual(fs.readdirSync(path.join(out, 'game/native/ios')), ['PrivacyInfo.xcprivacy']);
  await cli('export', path.join(dir, 'android'), 'android');
  assert.ok(!fs.existsSync(path.join(dir, 'android/game/native')));
  assert.equal((await cli('sync')).changed, false);
  write(source, config, plugins);
  const network = JSON.stringify({
    schemaVersion: 2,
    origins: ['https://game.example.org'],
    webSocketRedirects: 'reject'
  });
  write(source, 'native/ios/network.json', network);
  fs.unlinkSync(path.join(source, manifest));
  const next = await cli('sync');
  assert.equal(next.changed, true);
  assert.notEqual(first.sha256, next.sha256);
  const { entries } = await portable();
  assert.equal(entries['game/' + config].toString(), plugins);
  assert.equal(entries['game/native/ios/network.json'].toString(), network);
  assert.equal(entries['game/' + manifest], undefined);
  write(out, 'game/' + config, plugins + '\n');
  await assert.rejects(portable(), /已改变/);
  await assert.rejects(cli('sync'), /手工修改/);
});

test('custom RSDK source stays in place and invalid paths are rejected before signing', async t => {
  const projectDir = folder(t);
  const load = () => releaseProject({ projectDir, portable: true }, 'ios', 'native', env);
  write(projectDir, 'project.json', JSON.stringify({ name: '自有游戏', portableEntry: 'game.mjs' }));
  write(projectDir, config, plugins);
  assert.equal((await load()).directDir, projectDir);
  for (const [name, limit] of [
    [config, 65536],
    [manifest, 1048576]
  ]) {
    write(projectDir, name, Buffer.alloc(limit + 1));
    await assert.rejects(load(), /native\/ios/);
    fs.unlinkSync(path.join(projectDir, name));
  }
  write(projectDir, 'native/ios/Plugins.json', plugins);
  await assert.rejects(load(), /native\/ios/);
  fs.unlinkSync(path.join(projectDir, 'native/ios/Plugins.json'));
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(projectDir, 'project.json'), path.join(projectDir, config));
    await assert.rejects(load(), /native\/ios/);
    fs.rmSync(path.join(projectDir, 'native'), { recursive: true });
    fs.symlinkSync(projectDir, path.join(projectDir, 'native'));
    await assert.rejects(load(), /native\/ios/);
  }
});

function storeFixture(t) {
  const cwd = folder(t);
  const ios = path.join(cwd, 'ios');
  const dest = path.join(cwd, 'result');
  const ipa = 'export/测试.ipa';
  const artifact = 'PK\x03\x04test';
  const icon = 'icon';
  const symbols = {
    executableUUID: 'B18C1B9B-6B65-4641-A7B3-F124C73C2116',
    dsym: 'Game.xcarchive/dSYMs/EgretPlayer.app.dSYM',
    dsymSha256: sha('dwarf'),
    sourceMap: 'symbols/scene.js.map',
    sourceMapSha256: sha('map'),
    sceneSha256: sha('game')
  };
  const receipt = {
    name: '测试',
    appId: 'dev.egret.example',
    version: '1.2.3',
    versionCode: 7,
    orientation: 'portrait',
    iconSha256: sha(icon)
  };
  const releaseCheck = {
    artifact: 'exported-ipa',
    ok: true,
    status: 'pass',
    issues: [],
    appleValidated: false,
    privacy: { ok: true, status: 'pass', issues: [] },
    manualReview: ['content rights']
  };
  const signed = { signedArm64: true, sceneSha256: symbols.sceneSha256, displayName: receipt.name };
  const proof = {
    bundleIdentifier: receipt.appId,
    displayName: receipt.name,
    version: '1.2.3',
    versionCode: 7,
    orientation: 'portrait',
    archive: 'Game.xcarchive',
    distribution: 'app-store-connect',
    distributionSigned: true,
    uploaded: false,
    method: 'xcodebuild -exportArchive',
    destination: 'export',
    ipa,
    ipaSha256: sha(artifact),
    ipaBytes: Buffer.byteLength(artifact),
    archivedApp: { ...signed, developmentProfileVerified: true },
    exportedApp: { ...signed, distributionProfileVerified: true },
    iosPlugins: [],
    privacyManifest: false,
    symbols,
    releaseCheck
  };
  fs.mkdirSync(path.join(cwd, 'game'));
  write(cwd, 'icon.png', icon);
  write(ios, ipa, artifact);
  write(ios, symbols.sourceMap, 'map');
  write(
    ios,
    'symbols/source-map.json',
    JSON.stringify({
      schemaVersion: 1,
      sceneSha256: symbols.sceneSha256,
      sourceMapSha256: symbols.sourceMapSha256
    })
  );
  write(ios, symbols.dsym + '/Contents/Info.plist', 'plist');
  write(ios, symbols.dsym + '/Contents/Resources/DWARF/EgretPlayer', 'dwarf');
  write(ios, 'release-check.json', JSON.stringify(releaseCheck));
  const options = {
    cwd,
    format: 'app-store',
    env: {},
    rsdkRoot: cwd,
    esbuild: 'bundler',
    receipt,
    async run(exe, args) {
      assert.equal(exe, '/usr/bin/python3');
      assert.equal(args[args.indexOf('--format') + 1], options.format);
      write(ios, 'package-receipt.json', JSON.stringify(proof));
    }
  };
  return { options, proof, ipa, artifact, ios, dest };
}

test('explicit project origins reach legacy and current packagers and must be in the prepared scene', async t => {
  const { options, ios } = storeFixture(t);
  const config = path.join(options.cwd, 'game/native/ios/network.json');
  const profile = {
    schemaVersion: 2,
    origins: ['https://studio.example.org', 'wss://room.example.org'],
    webSocketRedirects: 'reject'
  };
  const run = options.run;
  let received;
  options.run = async (exe, args) => {
    received = args.filter((_, i) => args[i - 1] === '--network');
    await run(exe, args);
  };
  const build = () => buildRsdkIos(options);
  await build();
  assert.deepEqual(received, []);
  options.receipt.tuning = { url: 'https://studio.example.org/tuning.json' };
  await build();
  assert.deepEqual(received, [path.join(options.cwd, 'network.json')]);
  write(options.cwd, 'game/native/ios/network.json', JSON.stringify(profile));
  await assert.rejects(build(), /回执/);
  assert.deepEqual(received, [config]);
  write(ios, 'scene/network-profile.json', JSON.stringify({ ...profile, origins: [profile.origins[0]] }));
  await assert.rejects(build(), /回执/);
  write(ios, 'scene/network-profile.json', JSON.stringify(profile));
  await build();
  assert.deepEqual(received, [config]);
  options.receipt.tuning.url = 'https://another.example.org/tuning.json';
  await assert.rejects(build(), /数值更新/);
  delete options.receipt.tuning;
  await build();
  assert.deepEqual(received, [config]);
  write(
    options.cwd,
    'game/native/ios/network.json',
    '{"origins":["https://old.example.org"],' + JSON.stringify(profile).slice(1)
  );
  await assert.rejects(build(), /network.json/);
  write(options.cwd, 'game/native/ios/network.json', JSON.stringify({ schemaVersion: 1, origins: profile.origins }));
  await assert.rejects(build(), /network.json/);
});

test('store receipts bind the local export, both signing stages, IPA bytes and release check', async t => {
  const { options, proof, ios, ipa } = storeFixture(t);
  const original = structuredClone(proof);
  assert.equal(await buildRsdkIos(options), path.join(ios, ipa));
  for (const change of [
    { ipa: 'export/../Game.ipa' },
    { ipaBytes: 1000 },
    { ipaSha256: '0'.repeat(64) },
    { distribution: 'debugging' },
    { distributionSigned: false },
    { uploaded: true },
    { destination: 'upload' },
    { exportedApp: { ...proof.exportedApp, distributionProfileVerified: false } },
    { archivedApp: { ...proof.archivedApp, signedArm64: false } },
    { releaseCheck: { ...proof.releaseCheck, artifact: 'archive' } },
    { releaseCheck: { ...proof.releaseCheck, appleValidated: true } },
    { releaseCheck: { ...proof.releaseCheck, privacy: { ok: false } } },
    { symbols: { ...proof.symbols, sourceMap: '../.map' } },
    { symbols: undefined }
  ]) {
    Object.assign(proof, original, change);
    await assert.rejects(buildRsdkIos(options), /回执/);
  }
  Object.assign(proof, original);
  write(ios, 'release-check.json', '{}');
  await assert.rejects(buildRsdkIos(options), /回执/);
});

test('failed preflight diagnostics are readable without exposing build logs or returning archive success', async t => {
  const { options, ios } = storeFixture(t);
  options.run = async () => {
    write(
      ios,
      'release-check.json',
      JSON.stringify({
        artifact: 'archive',
        status: 'blocked',
        ok: false,
        issues: [{ code: 'privacy', message: 'Review privacy' }],
        privacy: { issues: [{ code: 'missing-reason', path: 'EgretPlayer', message: 'Review _fstat' }] }
      })
    );
    throw new Error('private build details');
  };
  await assert.rejects(buildRsdkIos(options), error => {
    assert.equal(error.diagnostics.status, 'blocked');
    assert.ok(error.diagnostics.issues.some(issue => issue.code === 'missing-reason'));
    assert.doesNotMatch(JSON.stringify(error.diagnostics), /private build details/);
    return true;
  });
});

test('local publication retains matching private evidence and fails closed on changed output', async t => {
  const { options, proof, ios, dest, ipa } = storeFixture(t);
  let evidence;
  options.onIosEvidence = value => {
    evidence = value;
  };
  await buildRsdkIos(options);
  const info = { format: 'app-store', artifactBytes: proof.ipaBytes, artifactSha256: proof.ipaSha256 };
  await assert.rejects(publishIosEvidence(evidence, dest, { ...info, artifactBytes: 1 }), /回执/);
  const result = await publishIosEvidence(evidence, dest, info);
  assert.equal(result.distributionSigned, true);
  assert.equal(result.uploaded, false);
  assert.equal(result.appleValidated, false);
  assert.equal(result.diagnostics.status, 'pass');
  for (const name of [
    result.packageReceiptFile,
    result.releaseCheckFile,
    result.symbols.sourceMap,
    'symbols/source-map.json',
    result.symbols.dsym + '/Contents/Resources/DWARF/EgretPlayer'
  ]) {
    assert.deepEqual(fs.readFileSync(path.join(dest, name)), fs.readFileSync(path.join(ios, name)));
  }
  assert.equal(ipa, proof.ipa);
  assert.ok(!fs.existsSync(path.join(dest, 'Game.xcarchive/Products')));
  write(ios, proof.symbols.sourceMap, 'changed map');
  await assert.rejects(buildRsdkIos(options), /回执/);
  write(ios, proof.symbols.sourceMap, 'map');
  write(ios, proof.symbols.dsym + '/Contents/Resources/DWARF/EgretPlayer', 'changed symbols');
  await assert.rejects(buildRsdkIos(options), /回执/);
});

test('a local store export keeps the CDN upload set separate from the IPA and private symbols', async t => {
  const { options, proof, ios, dest } = storeFixture(t);
  const { cwd } = options;
  const baseURL = 'https://cdn.example.org/game';
  const budgetBytes = 1048576;
  const item = 'stored-media';
  const name = 'asset-' + sha(item) + '.data';
  const data = JSON.stringify({
    schemaVersion: 1,
    baseURL,
    budgetBytes,
    resources: { [name]: { pack: 'map2', bytes: item.length, sha256: sha(item) } }
  });
  write(cwd, 'runtime-sdk/ios/ios_asset_packs.py', '# fixture');
  write(
    cwd,
    'game/native/ios/asset-packs.json',
    JSON.stringify({
      schemaVersion: 1,
      baseURL,
      budgetBytes,
      packs: [{ id: 'map2', assets: ['assets/plate.png', 'assets/alias.png'] }]
    })
  );
  write(ios, 'scene/asset-packs.json', data);
  write(ios, 'asset-packs/asset-packs.json', data);
  write(ios, 'asset-packs/' + name, item);
  proof.assetPacks = {
    directory: 'asset-packs',
    manifestSha256: sha(data),
    packCount: 1,
    resourceCount: 1,
    bytes: item.length
  };
  let evidence;
  options.onIosEvidence = value => {
    evidence = value;
  };
  await buildRsdkIos(options);
  const result = await publishIosEvidence(evidence, dest, {
    format: 'app-store',
    artifactBytes: proof.ipaBytes,
    artifactSha256: proof.ipaSha256
  });
  assert.equal(result.distributionSigned, true);
  assert.equal(result.assetPacks.uploaded, false);
  assert.equal(result.assetPacks.bytes, item.length);
  assert.ok(fs.existsSync(path.join(dest, result.symbols.sourceMap)));
  assert.deepEqual(
    fs.readdirSync(path.join(dest, result.assetPacks.directory)).sort(),
    [name, 'asset-packs.json'].sort()
  );
});

test('explicit plugins and privacy manifests cannot be silently dropped or exchanged', async t => {
  const { options, proof } = storeFixture(t);
  write(options.cwd, 'game/' + config, '{"schemaVersion":1}');
  await buildRsdkIos(options);
  write(options.cwd, 'game/' + config, plugins);
  await assert.rejects(buildRsdkIos(options), /回执/);
  proof.iosPlugins = ['gameCenter'];
  write(options.cwd, 'game/' + manifest, 'test');
  await assert.rejects(buildRsdkIos(options), /回执/);
  proof.privacyManifest = true;
  await buildRsdkIos(options);
  proof.iosPlugins = ['other'];
  await assert.rejects(buildRsdkIos(options), /回执/);
  write(options.cwd, 'game/' + config, '{"schemaVersion":1,"exec":"example"}');
  await assert.rejects(buildRsdkIos(options), /plugins.json/);
});

test('a working preflight is not proof of a successful export', async t => {
  const { options, ios } = storeFixture(t);
  options.run = async () => {
    write(ios, 'distribution.log', 'private');
    throw new Error('private');
  };
  await assert.rejects(buildRsdkIos(options), error => {
    assert.equal(error.diagnostics.status, 'blocked');
    assert.equal(error.diagnostics.issues[0].code, 'distribution');
    return true;
  });
});

test('the packager cannot substitute symlinked IPA or source map evidence', {
  skip: process.platform === 'win32'
}, async t => {
  for (const key of ['ipa', 'sourceMap', 'receipt']) {
    const { options, ios, ipa, proof } = storeFixture(t);
    await buildRsdkIos(options);
    const src = path.join(
      ios,
      key === 'ipa' ? ipa : key === 'sourceMap' ? proof.symbols.sourceMap : 'package-receipt.json'
    );
    fs.renameSync(src, src + '.real');
    fs.symlinkSync(src + '.real', src);
    await assert.rejects(buildRsdkIos(options), /回执/);
  }
});

test('legacy development kits may omit the new reports, never the development grant', async t => {
  const { options, proof, ipa, ios } = storeFixture(t);
  options.format = 'ipa';
  proof.distribution = 'debugging';
  proof.exportedApp = { ...proof.archivedApp };
  for (const field of ['iosPlugins', 'privacyManifest', 'symbols', 'releaseCheck', 'uploaded', 'distributionSigned'])
    delete proof[field];
  fs.unlinkSync(path.join(ios, 'release-check.json'));
  assert.equal(await buildRsdkIos(options), path.join(ios, ipa));
  proof.distributionSigned = true;
  await assert.rejects(buildRsdkIos(options), /回执/);
  delete proof.distributionSigned;
  delete proof.exportedApp.developmentProfileVerified;
  await assert.rejects(buildRsdkIos(options), /回执/);
});

test('Apple services use the same bounded project vocabulary as the signed iOS target', () => {
  const parse = data => configuredPlugins(Buffer.from(JSON.stringify({ schemaVersion: 1, ...data })));
  assert.deepEqual(parse({ storeKit: { productIDs: ['island.coin'] }, signInWithApple: {} }), [
    'signInWithApple',
    'storeKit'
  ]);
  assert.throws(() => configuredPlugins(Buffer.from('{"schemaVersion":1,"signInWithApple":{},"signInWithApple":{}}')));
  for (const bad of [
    { storeKit: { productIDs: [] } },
    { storeKit: { productIDs: ['a', 'a'] } },
    { signInWithApple: null },
    { signInWithApple: { key: 'x' } },
    { constructor: {} }
  ])
    assert.throws(() => parse(bad));
});
