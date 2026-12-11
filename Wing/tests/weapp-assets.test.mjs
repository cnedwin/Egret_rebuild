// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';

const wing = path.resolve(import.meta.dirname, '..');
const json = bytes => JSON.parse(strFromU8(bytes));
const png = encodeRgbaToPng(1, 1, new Uint8Array([12, 34, 56, 255]));

function fixture(t, large = false) {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-assets-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  function put(name, bytes) {
    const file = path.join(projectDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  put('wing.project.json', JSON.stringify({ id: 'split', title: 'Test', mode: '2d', aspect: '9:16' }));
  put(
    'src/main.ts',
    `import { wingPlay } from '@egret/wing/runtime';
    await wingPlay({ width: 360, height: 640, async setup(game, wing) {
      await game.image(wing.asset('tile'), { x: 100, y: 100, width: 60, height: 60 });
    } });`
  );
  const assets = {
    'art/Hero.webp': Buffer.from('source'),
    'art/Hero.png': png,
    'art/Tile.svg': '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#fff"/></svg>',
    'art/copy.png': png,
    'set.sheet.json': JSON.stringify({ frames: ['assets/art/Hero.webp', 'assets/art/Tile.svg'] })
  };
  if (large) {
    assets['audio/Bell.wav'] = Buffer.alloc(6 * 1024 * 1024, 1);
    assets['models/Tower.glb'] = Buffer.alloc(6 * 1024 * 1024, 2);
    assets['scene/back.jpg'] = Buffer.alloc(6 * 1024 * 1024, 3);
  }
  const slots = Object.entries(assets).map(([name, bytes]) => {
    put('assets/' + name, bytes);
    return { id: name === 'art/Tile.svg' ? 'tile' : name, file: 'assets/' + name, kind: 'sprite2d' };
  });
  put('slots.json', JSON.stringify({ slots }));
  return { projectDir, vendorDir: path.join(wing, 'vendor'), sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs') };
}

test('one small package keeps its public paths, handles exact-case WebP conversion and avoids duplicate payloads', t => {
  const options = fixture(t);
  const source = unzipSync(exportWechatMiniGameZip(options));
  const root = 'subpackages/assets/';
  assert.equal(strFromU8(source[root + 'art/Hero.webp']), 'source');
  assert.equal(json(source['project.config.json']).setting.urlCheck, false);
  assert.match(strFromU8(source['README-WECHAT.md']), /占位.*小游戏测试 AppID.*正式 AppID/);
  fs.writeFileSync(
    path.join(options.projectDir, 'release.json'),
    JSON.stringify({
      wechat: { appId: 'wx0123456789abcdef' },
      douyin: { appId: 'tt0123456789abcdef' }
    })
  );
  const convertedImages = new Map([
    ['art/Hero.webp', Buffer.from(png)],
    ['art/hero.webp', Buffer.from('wrong')]
  ]);
  const files = unzipSync(exportWechatMiniGameZip({ ...options, convertedImages }));
  assert.deepEqual(json(files['game.json']).subpackages, [{ name: 'assets_subpkg', root }]);
  assert.equal(json(files['project.config.json']).setting.urlCheck, true);
  assert.match(strFromU8(files['README-WECHAT.md']), /AppID：wx0123456789abcdef/);
  assert.ok(files[root + 'atlas-0.png']);
  assert.ok(!files[root + 'art/Hero.webp']);
  const slots = json(files['slots.weapp.json']).slots;
  assert.equal(slots.tile, root + 'art/Tile.baked.png');
  assert.equal(slots['art/Hero.webp'], root + 'art/Hero.webp.png');
  assert.equal(slots['art/Hero.png'], slots['art/copy.png']);
  assert.deepEqual(json(files[root + 'set.sheet.json']).frames, [slots['art/Hero.webp'], slots.tile]);
  assert.deepEqual(Buffer.from(files[slots['art/Hero.webp']]), Buffer.from(png));
  assert.equal(fs.readFileSync(path.join(options.projectDir, 'assets/art/Hero.webp'), 'utf8'), 'source');
});

test('large local resources partition deterministically, load by original name and execute every package entry', async t => {
  const options = { ...fixture(t, true), convertedImages: new Map([['art/Hero.webp', png]]) };
  const files = unzipSync(exportWechatMiniGameZip(options));
  const packages = json(files['game.json']).subpackages;
  assert.ok(packages.length >= 2);
  for (const part of packages) assert.ok(strFromU8(files['README-WECHAT.md']).includes(part.root));
  const slots = json(files['slots.weapp.json']).slots;
  const again = unzipSync(exportWechatMiniGameZip(options));
  assert.deepEqual(json(again['game.json']).subpackages, packages);
  assert.deepEqual(json(again['slots.weapp.json']).slots, slots);
  for (const part of packages) assert.ok(files[part.root + 'game.js']);
  for (const name of ['audio/Bell.wav', 'models/Tower.glb', 'scene/back.jpg']) {
    assert.equal(files[slots[name]].length, 6 * 1024 * 1024);
  }
  const entry = strFromU8(files['wing-bundle.js']);
  files['wing-bundle.js'] = strToU8(
    entry +
      `
    module.exports = Promise.resolve(module.exports).then(async () => {
      const {fetch,Image,Audio}=GameGlobal.__WING_WECHAT_HOST__;
      for (const [url, expected] of [['http://localhost/assets/models/Tower.glb?v=1', 2],
          ['./assets/audio/Bell.wav', 1], ['subpackages/assets/scene/back.jpg', 3]]) {
        const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
        if (bytes.length !== 6291456 || bytes[0] !== expected) throw Error('wrong file: ' + url);
      }
      const image = new Image();
      image.src = '/games-live/split/assets/art/Hero.webp?v=1';
      const audio = new Audio('assets/audio/Bell.wav');
      if (audio.src !== ${JSON.stringify(slots['audio/Bell.wav'])}) throw Error('wrong audio path');
    });`
  );
  const report = await verify(zipSync(files, { level: 0 }));
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.deepEqual(
    report.loadedSubpackages,
    packages.map(part => part.name)
  );
  files[packages.at(-1).root + 'game.js'] = strToU8('throw Error("last part failed")');
  const failed = await verify(zipSync(files, { level: 0 }));
  assert.equal(failed.ok, false);
  assert.equal(failed.subpackageLoaded, false);
  assert.match(failed.errors.join(), /last part failed/);

  // A declared entry on disk is not proof that game.js requested it.
  const extra = { name: 'unused_part', root: 'subpackages/extra/' };
  again['game.json'] = strToU8(JSON.stringify({ ...json(again['game.json']), subpackages: [...packages, extra] }));
  again[extra.root + 'game.js'] = strToU8('// never loaded');
  const skipped = await verify(zipSync(again, { level: 0 }));
  assert.equal(skipped.ok, false);
  assert.equal(skipped.subpackageLoaded, false);
  assert.match(skipped.errors.join(), /unused_part/);
});

test('the bounded loader ignores duplicate callbacks and never starts after a failed part', t => {
  const files = unzipSync(exportWechatMiniGameZip(fixture(t, true)));
  const packages = json(files['game.json']).subpackages;
  assert.ok(packages.length >= 3);
  let expire;
  const stalled = {
    wx: { loadSubpackage() {} },
    setTimeout(callback) {
      expire = callback;
      return 1;
    },
    clearTimeout() {},
    console: { error() {} },
    require: name => assert.notEqual(name, './wing-bundle.js')
  };
  vm.runInNewContext(strFromU8(files['game.js']), stalled);
  expire();
  assert.equal(stalled.__WING_WEAPP_BOOT__.phase, 'failed');
  assert.match(stalled.__WING_WEAPP_BOOT__.error, /timed out/);
  for (const fail of [true, false]) {
    const pending = [];
    let starts = 0;
    const ctx = {
      wx: { loadSubpackage: part => pending.push(part) },
      console: { error() {} },
      require: name => {
        if (name === './wing-bundle.js') starts++;
      }
    };
    vm.runInNewContext(strFromU8(files['game.js']), ctx);
    assert.ok(pending.length > 0 && pending.length <= 2);
    let count = 0;
    while (pending.length) {
      const part = pending.pop();
      if (fail && !count) part.fail({ errMsg: 'offline' });
      part.success();
      part.success();
      part.fail({ errMsg: 'late callback' });
      count++;
      if (count < packages.length) assert.equal(starts, 0);
    }
    assert.equal(starts, fail ? 0 : 1);
    if (fail) assert.match(ctx.__WING_WEAPP_BOOT__.error, /offline/);
    else assert.equal(count, packages.length);
  }
});
