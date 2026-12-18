// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mobileCli } from '../server/mobile-cli.mjs';
import { publishIosEvidence } from '../server/mobile/ios-evidence.mjs';
import { buildRsdkIos } from '../server/rsdk-ios.mjs';
import { iosInputs, releaseProject } from '../server/rsdk-project.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

const root = path.resolve(import.meta.dirname, '../..');
const input = 'native/ios/asset-packs.json';
const plan = {
  schemaVersion: 1,
  baseURL: 'https://cdn.example.org/season-one',
  budgetBytes: 67108864,
  packs: [{ id: 'chapter2', assets: ['assets/plate-06.png'] }]
};
const sha = data => createHash('sha256').update(data).digest('hex');
function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-packs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function write(dir, file, data) {
  const target = path.join(dir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
}

test('iOS export and sync preserve exact declarations, bind asset names, and leave Android unchanged', async t => {
  const dir = folder(t);
  const env = { EGRET_RSDK_ROOT: root, PATH: '' };
  const out = path.join(dir, 'output');
  const project = path.join(dir, 'game');
  fs.cpSync(path.join(root, 'Wing/games/tidelight'), project, { recursive: true });
  const run = (action, target = 'ios', into = out) => mobileCli([action, target, project, '--out', into], env);
  const read = () => releaseProject({ projectDir: out, portable: true }, 'ios', 'native', env);
  const config = JSON.stringify(plan, null, 4) + '\n';
  write(project, input, config);
  const first = await run('export');
  assert.equal(fs.readFileSync(path.join(out, 'game', input), 'utf8'), config);
  assert.equal((await read()).receipt.sha256, first.sha256);
  const android = path.join(dir, 'android');
  await run('export', 'android', android);
  assert.ok(!fs.existsSync(path.join(android, 'game', input)));
  write(project, input, JSON.stringify({ ...plan, budgetBytes: 1048576 }));
  assert.equal((await run('sync')).changed, true);
  assert.notEqual((await read()).receipt.sha256, first.sha256);
  write(out, 'game/' + input, config);
  await assert.rejects(run('sync'), /手工修改/);
  await assert.rejects(read(), /已改变/);
  write(out, 'game/' + input, JSON.stringify({ ...plan, budgetBytes: 1048576 }));
  write(project, input, JSON.stringify({ ...plan, packs: [{ id: 'wave', assets: ['assets/Plate-06.png'] }] }));
  await assert.rejects(run('sync'), /asset-packs/);
  fs.unlinkSync(path.join(project, input));
  assert.equal((await run('sync')).changed, true);
  assert.ok(!fs.existsSync(path.join(out, 'game', input)));
});

test('asset pack declarations reject ambiguous paths, unsafe hosts and unbounded plans', t => {
  const dir = folder(t);
  for (const change of [
    { schemaVersion: 2 },
    { other: 1 },
    { budgetBytes: 1048575 },
    { budgetBytes: 1073741825 },
    { budgetBytes: 1048576.5 },
    { packs: [] },
    { packs: [...plan.packs, ...plan.packs] },
    { packs: [...plan.packs, { id: 'other', assets: plan.packs[0].assets }] },
    { packs: [{ id: 'NOT-LOWER', assets: ['one.jpg'] }] },
    ...['a.js', 'a.gif', 'a.data', 'a.png/../b.jpg', 'x\\a.jpg', '/a.wav', 'aux.glb', 'a. /b.png'].map(asset => ({
      packs: [{ id: 'level', assets: [asset] }]
    })),
    ...[
      'http://cdn.example.org',
      'https://127.0.0.1',
      'https://cdn.test:443',
      'https://a@cdn.test',
      'https://cdn.test/',
      'https://cdn.test/a/..',
      'https://cdn.test/a?x',
      'https://cdn.test/#secret',
      'https://cdn.test/%2e',
      'https://cdn.test//sub',
      'https://abc.test\n'
    ].map(baseURL => ({ baseURL }))
  ]) {
    write(dir, input, JSON.stringify({ ...plan, ...change }));
    assert.throws(() => iosInputs(dir), /asset-packs/);
  }
  const text = JSON.stringify(plan);
  for (const raw of [
    text.replace('{"schemaVersion":1', '{"schemaVersion":2,"schemaVersion":1'),
    text.replace('67108864', '67108864.0'),
    '\uFEFF' + text
  ]) {
    write(dir, input, raw);
    assert.throws(() => iosInputs(dir), /asset-packs/);
  }
  write(dir, input, Buffer.alloc(1048577));
  assert.throws(() => iosInputs(dir), /native\/ios/);
  fs.unlinkSync(path.join(dir, input));
  write(dir, 'native/ios/Asset-Packs.json', JSON.stringify(plan));
  assert.throws(() => iosInputs(dir), /native\/ios/);
});

function simulator(t) {
  const cwd = folder(t);
  const ios = path.join(cwd, 'ios');
  const data = Buffer.from('stored bytes');
  const digest = sha(data);
  const name = 'asset-' + digest + '.data';
  const file = 'asset-packs/' + name;
  const manifest = {
    schemaVersion: 1,
    baseURL: plan.baseURL,
    budgetBytes: plan.budgetBytes,
    resources: { [name]: { pack: 'chapter2', bytes: data.length, sha256: digest } }
  };
  const result = {
    distribution: 'simulator',
    app: 'build/simulator/product/EgretPlayer.app',
    bundleIdentifier: 'com.example.test',
    displayName: 'Game',
    version: '1.0.0',
    versionCode: 1,
    orientation: 'portrait',
    assetPacks: {
      directory: 'asset-packs',
      manifestSha256: sha(JSON.stringify(manifest)),
      resourceCount: 1,
      packCount: 1,
      bytes: data.length
    }
  };
  function update() {
    const json = JSON.stringify(manifest);
    result.assetPacks.manifestSha256 = sha(json);
    write(ios, 'asset-packs/asset-packs.json', json);
    write(ios, 'scene/asset-packs.json', json);
  }
  let evidence;
  const options = {
    cwd,
    env: {},
    format: 'simulator',
    rsdkRoot: cwd,
    esbuild: 'bundler',
    receipt: {
      appId: result.bundleIdentifier,
      name: 'Game',
      version: '1.0.0',
      versionCode: 1,
      orientation: 'portrait'
    },
    async run() {
      write(ios, 'package-receipt.json', JSON.stringify(result));
    },
    onIosEvidence(value) {
      evidence = value;
    }
  };
  update();
  write(cwd, 'runtime-sdk/ios/ios_asset_packs.py', '# fixture');
  write(cwd, 'game/' + input, JSON.stringify(plan));
  write(ios, file, data);
  return {
    cwd,
    ios,
    options,
    update,
    manifest,
    file,
    data,
    name,
    result,
    async publish() {
      return publishIosEvidence(evidence, path.join(cwd, 'out'), { format: 'simulator' });
    }
  };
}

test('a simulator build retains only verified CDN resources and a separate private receipt', async t => {
  const f = simulator(t);
  await buildRsdkIos(f.options);
  const summary = await f.publish();
  assert.deepEqual(summary.assetPacks, {
    ...f.result.assetPacks,
    baseURL: plan.baseURL,
    budgetBytes: plan.budgetBytes,
    uploaded: false
  });
  assert.equal(fs.readFileSync(path.join(f.cwd, 'out', f.file)).compare(f.data), 0);
  assert.deepEqual(fs.readdirSync(path.join(f.cwd, 'out', 'asset-packs')).sort(), [f.name, 'asset-packs.json'].sort());
  assert.equal(summary.packageReceiptFile, 'package-receipt.json');
  assert.equal(Object.hasOwn(summary, 'distributionSigned'), false);
});

test('receipts cannot silently omit, inject, redirect, rename or alter a pack', async t => {
  for (const change of [
    f => {
      delete f.result.assetPacks;
    },
    f => fs.unlinkSync(path.join(f.cwd, 'game', input)),
    f => fs.unlinkSync(path.join(f.cwd, 'runtime-sdk/ios/ios_asset_packs.py')),
    f => {
      f.result.assetPacks.bytes++;
    },
    f => {
      f.result.assetPacks.directory = '../other';
    },
    f => {
      f.result.assetPacks.packCount++;
    },
    f => {
      f.result.assetPacks.resourceCount++;
    },
    f => {
      f.result.assetPacks.manifestSha256 = '0'.repeat(64);
    },
    f => {
      f.manifest.baseURL = 'https://other.example.org';
      f.update();
    },
    f => {
      f.manifest.resources[f.name].pack = 'foreign';
      f.update();
    },
    f => {
      f.manifest.resources[f.name].sha256 = 'a'.repeat(64);
      f.update();
    },
    f => {
      f.manifest.resources[f.name].bytes++;
      f.update();
    },
    f => write(f.ios, 'scene/asset-packs.json', '{}'),
    f => write(f.ios, 'asset-packs/unexpected.map', 'private'),
    f => write(f.ios, f.file, Buffer.alloc(f.data.length))
  ]) {
    const f = simulator(t);
    change(f);
    await assert.rejects(buildRsdkIos(f.options), /asset-packs|分包|资源包/);
  }
  const late = simulator(t);
  await buildRsdkIos(late.options);
  write(late.ios, late.file, Buffer.alloc(late.data.length));
  await assert.rejects(late.publish(), /asset-packs|分包|资源包/);
});

test('linked pack files are never published', { skip: process.platform === 'win32' }, async t => {
  for (const link of [fs.linkSync, fs.symlinkSync]) {
    const f = simulator(t);
    const dest = path.join(f.ios, f.file);
    fs.renameSync(dest, path.join(f.cwd, 'outside'));
    link(path.join(f.cwd, 'outside'), dest);
    await assert.rejects(buildRsdkIos(f.options), /asset-packs|分包|资源包/);
  }
});
