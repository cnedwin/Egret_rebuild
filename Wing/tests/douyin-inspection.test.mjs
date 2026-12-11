// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import * as cdn from '../server/weapp-cdn.mjs';
import * as inspection from '../server/weapp-inspection.mjs';

const json = value => strToU8(JSON.stringify(value));
const MiB = 1024 * 1024;
const project = { appid: 'tt0123456789abcdef01', setting: { urlCheck: false } };
const first = { name: 'boot', root: 'subpackages/first/' };
const later = { name: 'town', root: 'subpackages/town/' };
const game = { deviceOrientation: 'portrait', subPackages: [first, later] };
const parts = [
  { ...first, stage: 'startup' },
  { ...later, stage: 'map' }
];
const manifest = { version: 1, parts, cdnBaseUrl: 'https://cdn.example:8443/game/' };
const art = later.root + 'sky day.webp.png';
const files = {
  'project.config.json': json(project),
  'game.json': json(game),
  'game.js': strToU8('start()'),
  'wing-loading.json': json(manifest),
  [first.root + 'game.js']: strToU8('// boot'),
  [first.root + 'title.baked.png']: Uint8Array.of(1, 2),
  [later.root + 'game.js']: strToU8('// town'),
  [art]: Uint8Array.of(0, 255, 10),
  'subpackages/town-other/theme.flac': Uint8Array.of(4)
};
const archive = entries => zipSync(entries, { level: 0 });
const inspect = (entries, delivery = false) =>
  inspection.inspectWechatExport(archive(entries), { platform: 'douyin', delivery });
const codes = report => report.findings.map(f => f.code);

test('Douyin dispatch isolates package accounting, target, startup, conversions and deferred CDN objects', () => {
  const bytes = archive(files);
  const result = inspection.inspectWechatExport(bytes, { platform: 'douyin', delivery: true });
  assert.equal(result.canRequestPreview, true);
  assert.deepEqual(inspection.inspectDouyinExport(bytes, { delivery: true }), result);
  assert.equal(result.platform, 'douyin');
  assert.equal(result.target, 'tt…ef01');
  assert.ok(!JSON.stringify(result).includes(project.appid));
  assert.doesNotMatch(JSON.stringify(result), /微信|WeChat/i);
  assert.deepEqual(codes(result), ['URL_CHECK']);
  assert.equal(result.assetBytes, 19);
  assert.deepEqual(result.conversion, { svg: 1, webp: 1 });
  assert.equal(result.loading.startup.bytes, 9);
  assert.equal(result.loading.stages[0].bytes, 10);
  const plan = result.loading.cdn;
  assert.equal(plan.mode, 'plan-only');
  assert.equal(plan.bytes, 3);
  assert.deepEqual(
    plan.files.map(f => f.path),
    [art]
  );
  assert.equal(plan.files[0].sha256, createHash('sha256').update(files[art]).digest('hex'));
  assert.ok(plan.files[0].url.startsWith('https://cdn.example:8443/game/'));
  assert.equal(plan.whitelistOrigin, 'https://cdn.example');
  assert.match(plan.hints.whitelist, /抖音.*downloadFile/);
  assert.match(plan.hints.whitelist, /ICP/);
  assert.match(result.contentSha256, /^[a-f0-9]{64}$/);
  assert.equal(inspect(Object.fromEntries(Object.entries(files).reverse()), true).contentSha256, result.contentSha256);
  assert.notEqual(inspect({ ...files, [art]: Uint8Array.of(3, 2, 1) }, true).contentSha256, result.contentSha256);
});

test('Douyin checks its own config, entries, names, directory boundaries and upload formats', () => {
  for (const [patch, code] of [
    [{ 'project.config.json': json({ appid: 'wx0123456789abcdef', compileType: 'game' }) }, 'APP_ID'],
    [{ 'project.config.json': json({ appid: 'touristappid' }) }, 'APP_ID'],
    [{ 'project.config.json': json({ appid: 'testappid' }) }, 'APP_ID'],
    [{ 'project.config.json': json({ appid: 'tt0123456789abcdef0' }) }, 'APP_ID'],
    [{ 'project.config.json': json({ ...project, compileType: 'miniprogram' }) }, 'GAME_ENTRY'],
    [{ 'game.json': json({ subpackages: [first] }) }, 'PACKAGE_FIELD'],
    [{ 'game.json': json({ subPackages: [first, { ...later, name: first.name }] }) }, 'PACKAGE_NAME'],
    [{ 'game.json': json({ subPackages: [first, { ...later, root: first.root + 'nested/' }] }) }, 'PACKAGE_ROOT'],
    [{ 'game.json': json({ subPackages: [{ ...first, root: '../bad/' }] }) }, 'PACKAGE_ROOT'],
    [{ 'secret.exe': strToU8('ignored') }, 'UPLOAD_TYPE']
  ]) {
    const report = inspect({ ...files, ...patch });
    assert.equal(report.canRequestPreview, false, code);
    assert.ok(codes(report).includes(code), code);
    assert.doesNotMatch(JSON.stringify(report), /微信|WeChat/i);
  }
  const missing = { ...files };
  delete missing[later.root + 'game.js'];
  assert.ok(codes(inspect(missing)).includes('PACKAGE_ROOT'));
  assert.throws(
    () => inspect({ ...files, 'wing-loading.json': json({ ...manifest, parts: parts.toReversed() }) }, true),
    /Douyin/
  );
});

test('Douyin budgets distinguish unpartitioned games, main packages, single JS roots and total bytes', () => {
  const base = { 'project.config.json': json(project), 'game.js': files['game.js'] };
  const five = new Uint8Array(5 * MiB);
  const single = inspect({ ...base, 'game.json': json({}), 'image.bin': five });
  assert.equal(single.limits.main, 20 * MiB);
  assert.ok(!codes(single).includes('MAIN_SIZE'));
  const split = { ...base, 'game.json': json({ subPackages: [{ name: 'level', root: 'level.js' }] }) };
  const report = inspect({ ...split, 'main.bin': five, 'level.js': new Uint8Array(20 * MiB + 1) });
  assert.equal(report.limits.main, 4 * MiB);
  assert.equal(report.limits.subpackage, 20 * MiB);
  assert.equal(report.limits.total, 20 * MiB);
  assert.equal(report.assetBytes, 20 * MiB + 1);
  for (const code of ['MAIN_SIZE', 'SUBPACKAGE_SIZE', 'TOTAL_SIZE']) {
    assert.ok(
      report.findings.some(f => f.code === code && f.severity === 'warning'),
      code
    );
  }
  assert.match(report.qualificationHint, /虚拟支付/);
});

test('Douyin CDN rejects non-public hosts and unsafe destinations without echoing input', () => {
  for (const value of [
    'https://127.1',
    'https://[::1]',
    'https://localhost',
    'http://cdn.example',
    'https://user:secret@cdn.example',
    'https://cdn.example/path?token=secret',
    'https://cdn.example/%2e%2e'
  ]) {
    assert.throws(
      () => inspect({ ...files, 'wing-loading.json': json({ ...manifest, cdnBaseUrl: value }) }, true),
      e => /cdnBaseUrl/.test(e.message) && !/secret|WeChat/.test(e.message)
    );
  }
  const local = inspect({ ...files, 'wing-loading.json': json({ version: 1, parts }) }, true);
  assert.equal(local.loading.cdn.files[0].url, null);
  assert.equal(local.loading.cdn.whitelistOrigin, null);
  assert.equal(cdn.douyinCdnDestination('https://cdn.example/path').prefix, '/path');
  assert.equal(cdn.wechatCdnDestination('https://localhost').origin, 'https://localhost');
});

test('default WeChat rules retain their own package spelling, budgets and domain hints', () => {
  const entries = {
    ...files,
    'project.config.json': json({ appid: 'wx0123456789abcdef', compileType: 'game' }),
    'game.json': json({ subpackages: game.subPackages })
  };
  const report = inspection.inspectWechatExport(archive(entries), { delivery: true });
  assert.equal(report.limits.total, 30 * MiB);
  assert.equal(report.limits.independent, 4 * MiB);
  assert.ok(codes(report).includes('UPLOAD_TYPE'));
  assert.match(report.loading.cdn.hints.whitelist, /微信/);
  assert.equal(report.loading.cdn.whitelistOrigin, undefined);
});

test('a truncated ID never passes inspection or appears in the public target', () => {
  const report = inspect({ ...files, 'project.config.json': json({ appid: 'tt1' }) });
  assert.equal(report.canRequestPreview, false);
  assert.equal(report.target, undefined);
});

test('Douyin-only audio is planned only when deferred and independent', () => {
  const music = later.root + 'track.flac';
  const record = inspect(
    {
      ...files,
      'project.config.json': json({ compileType: 'game', appid: 'tt0123456789abcdef' }),
      'README-DOUYIN.md': strToU8('import notes'),
      [first.root + 'intro.flac']: Uint8Array.of(1),
      [first.root + 'run.sheet.json']: json({ title: '100%', frames: [art] }),
      [music]: Uint8Array.of(1, 2)
    },
    true
  );
  assert.equal(record.canRequestPreview, true);
  assert.deepEqual(
    record.loading.cdn.files.map(f => f.path),
    [music]
  );
  assert.equal(record.loading.cdn.bytes, 2);
});

test('exact main and total budget boundaries use decompressed bytes and no expanded entitlement', () => {
  const base = {
    'project.config.json': json(project),
    'game.json': json({ subPackages: [first] }),
    'game.js': files['game.js'],
    [first.root + 'game.js']: Uint8Array.of(1)
  };
  const main = 4 * MiB - inspect(base).mainBytes;
  const report = inspect({
    ...base,
    'main.bin': new Uint8Array(main),
    [first.root + 'data.bin']: new Uint8Array(16 * MiB - 1)
  });
  assert.equal(report.mainBytes, 4 * MiB);
  assert.equal(report.totalBytes, 20 * MiB);
  assert.deepEqual(codes(report), ['URL_CHECK']);
});
